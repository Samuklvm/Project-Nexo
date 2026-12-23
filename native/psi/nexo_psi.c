/*
 * Aviso de pressão do Linux (0.11.20, item 11): o sistema avisa na hora em que programas ficam parados esperando
 * processador, disco ou memória. Quem espera é o epoll do próprio app (uv_poll): nenhum fio a mais e nenhuma conta
 * enquanto nada acontece. O Node não sabe pedir POLLPRI num arquivo, por isso esta peça.
 *
 *   vigiar(arquivo, gatilho, avisar) → alça     avisar(true) = o gatilho disparou; avisar(false) = o aviso acabou
 *   parar(alça)
 *
 * Erro ao abrir ou ao armar vira exceção com o nome do sistema em .code (EPERM, EINVAL, ENOENT…).
 */
#include <node_api.h>
#include <uv.h>
#include <errno.h>
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define ARQUIVO_MAX 64
#define GATILHO_MAX 64
#define PASTA "/proc/pressure/"

typedef struct {
  uv_poll_t espera;
  napi_env env;
  napi_ref avisar;
  napi_async_context contexto;
  napi_async_cleanup_hook_handle saida;
  int fd;
  int largada; /* a alça do JavaScript já foi embora */
  int fechada;
} Vigia;

static const napi_type_tag VIGIA_TAG = { 0x4e65786f50736956ULL, 0x2d7073692d706f6cULL };

static void liberar(Vigia* v) { if (v->fechada && v->largada) free(v); }

static void depois_de_fechar(uv_handle_t* h) {
  Vigia* v = (Vigia*)h->data;
  close(v->fd);
  v->fechada = 1;
  if (v->saida) { napi_remove_async_cleanup_hook(v->saida); v->saida = NULL; }
  liberar(v);
}

static void soltar(Vigia* v) {
  if (uv_is_closing((uv_handle_t*)&v->espera)) return;
  uv_poll_stop(&v->espera);
  napi_delete_reference(v->env, v->avisar);
  napi_async_destroy(v->env, v->contexto);
  uv_close((uv_handle_t*)&v->espera, depois_de_fechar);
}

static void ao_sair(napi_async_cleanup_hook_handle h, void* dados) { (void)h; soltar((Vigia*)dados); }

static void ao_largar(napi_env env, void* dados, void* dica) {
  Vigia* v = (Vigia*)dados;
  (void)env; (void)dica;
  v->largada = 1;
  if (!v->fechada) soltar(v);
  liberar(v);
}

static void chegou(uv_poll_t* espera, int estado, int eventos) {
  Vigia* v = (Vigia*)espera->data;
  napi_env env = v->env;
  napi_handle_scope escopo;
  napi_value disparou, funcao, alvo, erro;
  int vale = estado == 0 && (eventos & UV_PRIORITIZED);
  if (napi_open_handle_scope(env, &escopo) != napi_ok) return;
  napi_get_boolean(env, vale, &disparou);
  napi_get_reference_value(env, v->avisar, &funcao);
  napi_get_global(env, &alvo);
  if (!vale) uv_poll_stop(espera); /* o gatilho morreu: sem isto o epoll avisaria sem parar */
  if (napi_make_callback(env, v->contexto, alvo, funcao, 1, &disparou, NULL) == napi_pending_exception
    && napi_get_and_clear_last_exception(env, &erro) == napi_ok) napi_fatal_exception(env, erro);
  napi_close_handle_scope(env, escopo);
}

static napi_value lancar(napi_env env, int erro) {
  napi_throw_error(env, uv_err_name(-erro), uv_strerror(-erro));
  return NULL;
}

static napi_value vigiar(napi_env env, napi_callback_info info) {
  size_t n = 3, tamanho = 0;
  napi_value args[3], nome, alca;
  napi_valuetype tipo = napi_undefined;
  uv_loop_t* laco = NULL;
  char arquivo[ARQUIVO_MAX], gatilho[GATILHO_MAX];
  int fd, erro;
  Vigia* v;

  napi_get_cb_info(env, info, &n, args, NULL, NULL);
  if (n < 3 || napi_get_value_string_utf8(env, args[0], arquivo, sizeof arquivo, NULL) != napi_ok
    || napi_get_value_string_utf8(env, args[1], gatilho, sizeof gatilho, &tamanho) != napi_ok
    || napi_typeof(env, args[2], &tipo) != napi_ok || tipo != napi_function
    || strncmp(arquivo, PASTA, sizeof PASTA - 1) != 0 || strstr(arquivo, "..")) return lancar(env, EINVAL);

  fd = open(arquivo, O_RDWR | O_NONBLOCK | O_CLOEXEC);
  if (fd < 0) return lancar(env, errno);
  if (write(fd, gatilho, tamanho + 1) < 0) { erro = errno; close(fd); return lancar(env, erro); }

  v = calloc(1, sizeof *v);
  if (!v) { close(fd); return lancar(env, ENOMEM); }
  v->env = env;
  v->fd = fd;
  napi_get_uv_event_loop(env, &laco);
  erro = uv_poll_init(laco, &v->espera, fd);
  if (erro) { close(fd); free(v); return lancar(env, -erro); }
  v->espera.data = v;
  napi_create_reference(env, args[2], 1, &v->avisar);
  napi_create_string_utf8(env, "NexoPsi", NAPI_AUTO_LENGTH, &nome);
  napi_async_init(env, NULL, nome, &v->contexto);
  napi_add_async_cleanup_hook(env, ao_sair, v, &v->saida);
  uv_unref((uv_handle_t*)&v->espera); /* o aviso não segura o app aberto */
  uv_poll_start(&v->espera, UV_PRIORITIZED, chegou);

  napi_create_external(env, v, ao_largar, NULL, &alca);
  napi_type_tag_object(env, alca, &VIGIA_TAG);
  return alca;
}

static napi_value parar(napi_env env, napi_callback_info info) {
  size_t n = 1;
  napi_value arg;
  bool dela = false;
  void* dados = NULL;
  napi_get_cb_info(env, info, &n, &arg, NULL, NULL);
  if (n < 1 || napi_check_object_type_tag(env, arg, &VIGIA_TAG, &dela) != napi_ok || !dela
    || napi_get_value_external(env, arg, &dados) != napi_ok) return lancar(env, EINVAL);
  if (!((Vigia*)dados)->fechada) soltar((Vigia*)dados);
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_property_descriptor funcoes[] = {
    { "vigiar", NULL, vigiar, NULL, NULL, NULL, napi_enumerable, NULL },
    { "parar", NULL, parar, NULL, NULL, NULL, napi_enumerable, NULL }
  };
  napi_define_properties(env, exports, sizeof funcoes / sizeof *funcoes, funcoes);
  return exports;
}
