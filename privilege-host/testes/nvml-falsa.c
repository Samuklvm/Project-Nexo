/*
 * Um driver de mentira da NVIDIA, só para o CI (.github/workflows/privilege-host.yml). Como no de verdade, o giro posto à mão
 * continua valendo depois que o programa morre: ele fica em C:\nexo-nvml\estado.txt. A temperatura vem de calor.txt.
 */
#include <stdio.h>
#include <string.h>
#include <windows.h>

#define API __declspec(dllexport) int
#define ESTADO "C:\\nexo-nvml\\estado.txt"
#define CALOR "C:\\nexo-nvml\\calor.txt"
enum { OK = 0, INVALIDO = 2, SEM_DADO = 21, VENTOINHAS = 2 };
typedef struct { unsigned modo[VENTOINHAS], giro[VENTOINHAS]; } Estado;
static int placa;

/* O teste pode estar com o arquivo aberto neste instante. */
static FILE *abrir(const char *nome, const char *como) {
  for (int i = 0; i < 50; i++) { FILE *f = fopen(nome, como); if (f) return f; Sleep(10); }
  return NULL;
}
static int ler(Estado *e) {
  FILE *f = abrir(ESTADO, "r");
  if (!f) return SEM_DADO;
  int n = fscanf(f, "%u %u %u %u", &e->modo[0], &e->giro[0], &e->modo[1], &e->giro[1]);
  fclose(f);
  return n == 4 ? OK : SEM_DADO;
}
static int gravar(const Estado *e) {
  FILE *f = abrir(ESTADO, "w");
  if (!f) return SEM_DADO;
  fprintf(f, "%u %u %u %u", e->modo[0], e->giro[0], e->modo[1], e->giro[1]);
  fclose(f);
  return OK;
}

API nvmlInit_v2(void) { return OK; }
API nvmlShutdown(void) { return OK; }
API nvmlSystemGetDriverVersion(char *texto, unsigned tamanho) { if (tamanho < 8) return INVALIDO; strcpy(texto, "591.44"); return OK; }
API nvmlDeviceGetCount_v2(unsigned *total) { *total = 1; return OK; }
API nvmlDeviceGetHandleByIndex_v2(unsigned i, void **qual) { if (i) return INVALIDO; *qual = &placa; return OK; }
API nvmlDeviceGetNumFans(void *p, unsigned *n) { if (p != &placa) return INVALIDO; *n = VENTOINHAS; return OK; }
API nvmlDeviceGetMinMaxFanSpeed(void *p, unsigned *min, unsigned *max) { if (p != &placa) return INVALIDO; *min = 30; *max = 100; return OK; }
API nvmlDeviceGetTemperature(void *p, unsigned sensor, unsigned *graus) {
  FILE *f = p == &placa && !sensor ? abrir(CALOR, "r") : NULL;
  if (!f) return INVALIDO;
  int n = fscanf(f, "%u", graus);
  fclose(f);
  return n == 1 ? OK : SEM_DADO;
}
API nvmlDeviceGetTargetFanSpeed(void *p, unsigned v, unsigned *giro) { Estado e; if (p != &placa || v >= VENTOINHAS) return INVALIDO; int r = ler(&e); if (!r) *giro = e.giro[v]; return r; }
API nvmlDeviceGetFanControlPolicy_v2(void *p, unsigned v, unsigned *modo) { Estado e; if (p != &placa || v >= VENTOINHAS) return INVALIDO; int r = ler(&e); if (!r) *modo = e.modo[v]; return r; }
API nvmlDeviceSetFanSpeed_v2(void *p, unsigned v, unsigned giro) {
  Estado e;
  if (p != &placa || v >= VENTOINHAS || giro > 100) return INVALIDO;
  int r = ler(&e);
  if (r) return r;
  e.modo[v] = 1; e.giro[v] = giro;
  return gravar(&e);
}
API nvmlDeviceSetFanControlPolicy(void *p, unsigned v, unsigned modo) {
  Estado e;
  if (p != &placa || v >= VENTOINHAS || modo > 1) return INVALIDO;
  int r = ler(&e);
  if (r) return r;
  e.modo[v] = modo;
  return gravar(&e);
}
API nvmlDeviceSetDefaultFanSpeed_v2(void *p, unsigned v) { return nvmlDeviceSetFanControlPolicy(p, v, 0); }
