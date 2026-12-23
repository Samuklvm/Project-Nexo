/*
 * Processo principal · o PC arrumado para o jogo aberto (0.11.20, item 62; regras em electron/perf/jogo-aberto.cjs). O
 * observador de jogos avisa quando um jogo abre e fecha. Só no Windows e com o coletor do Nexo: sem ele, seria preciso um
 * PowerShell ligado o tempo todo.
 */
const { createJogoAberto } = require('../perf/jogo-aberto.cjs');

const CHAVE = 'jogo-aberto.ultimo';

module.exports = function instalar(nx) {
  const { abrirEstado, crumb, labState, optState, registerIpcHandler, sendToWindow } = nx;
  const disponivel = () => process.platform === 'win32' && nx.winEvents?.disponivel() === true;
  const quer = () => disponivel() && nx.settings.arrumarJogo;
  const estado = (ultimo) => ({ disponivel: disponivel(), servico: Boolean(nx.broker), ultimo });
  const cuidado = createJogoAberto({
    eventos: nx.winEvents, ligado: quer, ocupado: () => Boolean(labState.running || optState.running || nx.rebootTest?.active()),
    memoria: nx.memoriaDoPc.espera,
    aoMudar(resumo) {
      crumb('jogo-aberto', resumo.aberto ? 'arrumado' : 'devolvido', `${resumo.nucleos} ${resumo.fundo} ${resumo.energia} ${Math.round(resumo.memoria / 1048576)}`);
      abrirEstado().save(CHAVE, resumo);
      sendToWindow('jogo-aberto:mudou', estado(resumo));
    }
  });
  /** Nada daqui pode atrapalhar o jogo nem a gravação da sessão. */
  const tentar = (promessa) => promessa.catch((error) => { crumb('jogo-aberto', 'falhou', String(error?.message || error).slice(0, 120)); return null; });

  registerIpcHandler('jogo-aberto:ver', async () => {
    const guardado = cuidado.ultimo() || abrirEstado().load(CHAVE)?.value;
    return estado(guardado ? { ...guardado, aberto: cuidado.ultimo()?.aberto === true } : null);
  });

  nx.jogoAberto = {
    quer,
    comecou: (jogo) => tentar(cuidado.comecou(jogo)),
    terminou: () => tentar(cuidado.terminou()),
    aoSair: cuidado.aoSair,
    /** A pessoa mexeu no ajuste: com um jogo aberto, vale na hora. */
    conferir: (jogo) => (quer() && jogo ? tentar(cuidado.comecou(jogo)) : tentar(cuidado.terminou()))
  };
};
