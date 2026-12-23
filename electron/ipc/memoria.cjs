/*
 * Processo principal · a memória do PC (0.11.20, item 65): uma leitura leve a cada dez minutos para achar programa que
 * incha (electron/memoria/vazamentos.cjs), e a limpeza da memória de espera, que só o serviço de ajustes consegue fazer e só
 * acontece com o ajuste ligado (electron/perf/memoria-de-espera.cjs; quem decide a hora é o jogo-aberto.cjs).
 *
 *   nx.memoriaDoPc.inchando()  os achados de agora, para a Análise profunda e a IA
 *   nx.memoriaDoPc.espera      { ligada, cuidar } para o PC arrumado durante o jogo
 */
const fs = require('fs').promises;
const { createLinux, doColetor } = require('../memoria/leitura.cjs');
const { PASSO_MS, createVazamentos } = require('../memoria/vazamentos.cjs');
const { createEspera } = require('../perf/memoria-de-espera.cjs');

const PRIMEIRA_MS = 4 * 60000; // depois da abertura do Nexo e do Windows assentar
const PRAZO_MS = 15000;

module.exports = function instalar(nx) {
  const { IS_LINUX, broker, crumb, labState, optState, registerIpcHandler, runCode } = nx;
  const vazamentos = createVazamentos();
  const doLinux = IS_LINUX ? createLinux({ fs }) : null;
  const jogando = () => nx.emJogo?.() === true;
  // Com um jogo na frente, o coletor não pergunta nada a programa nenhum: só a lista do Windows.
  const doWindows = async () => doColetor((await runCode(nx.coletor, ['--memory-map', ...(jogando() ? ['sem-janelas'] : [])], PRAZO_MS)).stdout);

  async function anotar() {
    if (labState.running || optState.running) return; // um teste está medindo o PC
    vazamentos.anotar(await (doLinux ? doLinux() : doWindows()));
  }
  function rodar(espera) {
    setTimeout(async () => {
      try { await anotar(); } catch (error) { crumb('memoria', 'sem leitura', String(error?.message || error).slice(0, 120)); }
      rodar(PASSO_MS);
    }, espera).unref();
  }
  if (IS_LINUX || process.platform === 'win32') rodar(PRIMEIRA_MS);

  registerIpcHandler('memoria:ver', async () => ({ ...vazamentos.leitura(), inchando: vazamentos.achados() }));

  nx.memoriaDoPc = {
    inchando: vazamentos.achados,
    espera: createEspera({ ligada: () => Boolean(broker) && nx.settings.limparEspera, jogoNaFrente: () => nx.emJogo?.() ?? null, limpar: () => broker.pedir('memory-standby') })
  };
};
