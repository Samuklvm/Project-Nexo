/*
 * Leitor do anel de sensores (0.11.18, item 53): abre a memória que o coletor compartilha (sensor-host/ShmRing.cs) só
 * para leitura e devolve uma CÓPIA (320 bytes; o pulso, sensor-host/Pulso.cs, diz o tamanho dele). O Electron guarda a memória do JavaScript numa área fechada (V8 Memory
 * Cage) e derruba o app se um ArrayBuffer apontar para fora dela: por isso nunca napi_create_external_arraybuffer.
 *
 *   abrir(nome, tamanho = 320) → alça | null (o anel não existe)      ler(alça) → ArrayBuffer(tamanho) | null (escrita no meio)
 *   fechar(alça)
 *   guardar(pid) → true se o Windows tirou da RAM o que esse processo do Nexo não está usando (só no Windows; o que ele
 *                  voltar a usar o Windows devolve na hora). Quem escolhe os processos é electron/lifecycle/faxina.cjs.
 */
#ifndef _WIN32
#define _GNU_SOURCE
#endif
#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
#define BARREIRA() MemoryBarrier()
#else
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#define BARREIRA() __atomic_thread_fence(__ATOMIC_SEQ_CST)
#endif

#define TAMANHO 320
#define POS_SEQUENCIA 8
#define TAMANHO_MAX 65536
#define NOME_MAX 128
#define TENTATIVAS 1000

typedef struct {
  const volatile uint8_t* vista;
  uint32_t tamanho;
#ifdef _WIN32
  HANDLE mapa;
#endif
} Anel;

static const napi_type_tag ANEL_TAG = { 0x4e65786f416e656cULL, 0x2d73686d2d333230ULL };

static void soltar(Anel* anel) {
  if (!anel->vista) return;
#ifdef _WIN32
  UnmapViewOfFile((const void*)anel->vista);
  CloseHandle(anel->mapa);
#else
  munmap((void*)anel->vista, anel->tamanho);
#endif
  anel->vista = NULL;
}

static void finalizar(napi_env env, void* dados, void* dica) {
  (void)env; (void)dica;
  soltar((Anel*)dados);
  free(dados);
}

static int mapear(Anel* anel, const char* nome) {
#ifdef _WIN32
  anel->mapa = OpenFileMappingA(FILE_MAP_READ, FALSE, nome);
  if (!anel->mapa) return 0;
  anel->vista = (const volatile uint8_t*)MapViewOfFile(anel->mapa, FILE_MAP_READ, 0, 0, anel->tamanho);
  if (!anel->vista) CloseHandle(anel->mapa);
#else
  struct stat info;
  int arquivo = shm_open(nome, O_RDONLY, 0);
  if (arquivo < 0) return 0;
  /* Menor que o anel: ler depois do fim derrubaria o processo (SIGBUS). */
  if (fstat(arquivo, &info) == 0 && info.st_size >= (off_t)anel->tamanho) {
    void* vista = mmap(NULL, anel->tamanho, PROT_READ, MAP_SHARED, arquivo, 0);
    anel->vista = vista == MAP_FAILED ? NULL : (const volatile uint8_t*)vista;
  }
  close(arquivo);
#endif
  return anel->vista != NULL;
}

static napi_value nulo(napi_env env) {
  napi_value valor = NULL;
  napi_get_null(env, &valor);
  return valor;
}

static Anel* alca(napi_env env, napi_callback_info info) {
  napi_value argumento[1];
  size_t quantos = 1;
  bool nossa = false;
  Anel* anel = NULL;
  if (napi_get_cb_info(env, info, &quantos, argumento, NULL, NULL) != napi_ok || quantos < 1
      || napi_check_object_type_tag(env, argumento[0], &ANEL_TAG, &nossa) != napi_ok || !nossa
      || napi_unwrap(env, argumento[0], (void**)&anel) != napi_ok) {
    bool pendente = false;
    napi_is_exception_pending(env, &pendente);
    if (!pendente) napi_throw_type_error(env, NULL, "alca invalida");
    return NULL;
  }
  return anel;
}

static napi_value abrir(napi_env env, napi_callback_info info) {
  napi_value argumento[2], objeto;
  size_t quantos = 2, tamanho = 0;
  uint32_t bytes = TAMANHO;
  char nome[NOME_MAX];
  if (napi_get_cb_info(env, info, &quantos, argumento, NULL, NULL) != napi_ok || quantos < 1
      || napi_get_value_string_utf8(env, argumento[0], NULL, 0, &tamanho) != napi_ok || tamanho == 0 || tamanho >= NOME_MAX
      || napi_get_value_string_utf8(env, argumento[0], nome, NOME_MAX, &tamanho) != napi_ok
      || (quantos > 1 && (napi_get_value_uint32(env, argumento[1], &bytes) != napi_ok || bytes < TAMANHO || bytes > TAMANHO_MAX))) {
    bool pendente = false;
    napi_is_exception_pending(env, &pendente);
    if (!pendente) napi_throw_type_error(env, NULL, "nome ou tamanho invalido");
    return NULL;
  }
  Anel* anel = (Anel*)calloc(1, sizeof(Anel));
  if (!anel) return nulo(env);
  anel->tamanho = bytes;
  if (!mapear(anel, nome)) { free(anel); return nulo(env); }
  if (napi_create_object(env, &objeto) != napi_ok || napi_wrap(env, objeto, anel, finalizar, NULL, NULL) != napi_ok) {
    soltar(anel);
    free(anel);
    return nulo(env);
  }
  napi_type_tag_object(env, objeto, &ANEL_TAG);
  return objeto;
}

/* Seqlock: a sequência fica ímpar enquanto o coletor escreve; só vale a cópia com a mesma sequência par dos dois lados. */
static napi_value ler(napi_env env, napi_callback_info info) {
  uint8_t copia[TAMANHO_MAX];
  Anel* anel = alca(env, info);
  if (!anel) return NULL;
  if (!anel->vista) return nulo(env);
  const volatile uint32_t* sequencia = (const volatile uint32_t*)(anel->vista + POS_SEQUENCIA);
  for (int tentativa = 0; tentativa < TENTATIVAS; tentativa++) {
    uint32_t antes = *sequencia;
    BARREIRA();
    if (antes == 0 || (antes & 1)) continue;
    memcpy(copia, (const void*)anel->vista, anel->tamanho);
    BARREIRA();
    if (*sequencia != antes) continue;
    void* destino = NULL;
    napi_value resultado;
    if (napi_create_arraybuffer(env, anel->tamanho, &destino, &resultado) != napi_ok) return NULL;
    memcpy(destino, copia, anel->tamanho);
    return resultado;
  }
  return nulo(env);
}

static napi_value fechar(napi_env env, napi_callback_info info) {
  Anel* anel = alca(env, info);
  if (anel) soltar(anel);
  return NULL;
}

static napi_value guardar(napi_env env, napi_callback_info info) {
  napi_value argumento[1], resposta;
  size_t quantos = 1;
  uint32_t pid = 0;
  bool feito = false;
  if (napi_get_cb_info(env, info, &quantos, argumento, NULL, NULL) != napi_ok || quantos < 1
      || napi_get_value_uint32(env, argumento[0], &pid) != napi_ok || pid == 0) {
    bool pendente = false;
    napi_is_exception_pending(env, &pendente);
    if (!pendente) napi_throw_type_error(env, NULL, "pid invalido");
    return NULL;
  }
#ifdef _WIN32
  HANDLE processo = OpenProcess(PROCESS_SET_QUOTA, FALSE, (DWORD)pid);
  if (processo) {
    /* (-1, -1) é o pedido documentado para o Windows esvaziar o conjunto de trabalho; nenhum limite novo fica valendo. */
    feito = SetProcessWorkingSetSize(processo, (SIZE_T)-1, (SIZE_T)-1) != 0;
    CloseHandle(processo);
  }
#endif
  napi_get_boolean(env, feito, &resposta);
  return resposta;
}

static napi_value iniciar(napi_env env, napi_value exports) {
  const napi_property_descriptor funcoes[] = {
    { "abrir", NULL, abrir, NULL, NULL, NULL, napi_enumerable, NULL },
    { "ler", NULL, ler, NULL, NULL, NULL, napi_enumerable, NULL },
    { "fechar", NULL, fechar, NULL, NULL, NULL, napi_enumerable, NULL },
    { "guardar", NULL, guardar, NULL, NULL, NULL, napi_enumerable, NULL }
  };
  napi_define_properties(env, exports, sizeof(funcoes) / sizeof(funcoes[0]), funcoes);
  return exports;
}

NAPI_MODULE(nexo_shm, iniciar)
