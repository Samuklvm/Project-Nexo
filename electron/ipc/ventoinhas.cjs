/*
 * Processo principal · a placa de vídeo mais fria com o jogo aberto (0.11.20, item 64; regras em electron/perf/ventoinhas.cjs
 * e no serviço de ajustes). Só com o ajuste ligado, no Windows, com o serviço instalado; hoje, só placas NVIDIA.
 */
const { createVentoinhas } = require('../perf/ventoinhas.cjs');

const CHAVE = 'ventoinhas.ultimo';

module.exports = function instalar(nx) {
  const { abrirEstado, broker, crumb, labState, optState, registerIpcHandler, sendToWindow } = nx;
  const quer = () => Boolean(broker) && nx.settings.placaFria === true;
  const estado = (ultimo) => ({ servico: Boolean(broker), ultimo });
  let dito = '';
  const cuidado = createVentoinhas({
    ligado: quer, ocupado: () => Boolean(labState.running || optState.running || nx.rebootTest?.active()),
    pedir: (on) => broker.pedir('gpu-fans', { on }, { timeout: 8000, guardada: true }),
    aoMudar(resumo) {
      const agora = `${resumo.aberto} ${resumo.motivo}`;
      if (agora !== dito) { dito = agora; crumb('ventoinhas', resumo.aberto ? 'cuidando' : 'devolvidas', resumo.motivo || `${resumo.pico}%`); abrirEstado().save(CHAVE, resumo); }
      sendToWindow('ventoinhas:mudou', estado(resumo));
    }
  });
  const tentar = (promessa) => promessa.catch((error) => { crumb('ventoinhas', 'falhou', String(error?.message || error).slice(0, 120)); return null; });

  registerIpcHandler('ventoinhas:ver', async () => {
    const guardado = cuidado.ultimo() || abrirEstado().load(CHAVE)?.value;
    return estado(guardado ? { ...guardado, aberto: cuidado.ultimo()?.aberto === true } : null);
  });

  nx.ventoinhas = {
    quer,
    comecou: (jogo) => tentar(cuidado.comecou(jogo)),
    terminou: () => tentar(cuidado.terminou()),
    /** A pessoa mexeu no ajuste: com um jogo aberto, vale na hora. */
    conferir: (jogo) => (quer() && jogo ? tentar(cuidado.comecou(jogo)) : tentar(cuidado.terminou()))
  };
};
