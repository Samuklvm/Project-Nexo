/*
 * Processo principal · o PC arrumado para o jogo aberto (0.11.20, item 62; regras em electron/perf/jogo-aberto.cjs). O
 * observador de jogos avisa quando um jogo, ou um programa de criação (perf/tipos-de-app.cjs), abre e fecha. No Windows, com
 * o coletor do Nexo: sem ele, seria preciso um PowerShell ligado o tempo todo. No Linux, com os grupos do systemd da pessoa.
 */
const fs = require('node:fs/promises');
const { app, BrowserWindow } = require('electron');
const { createCgroups } = require('../linux/cgroups-v2.cjs');
const { createGameMode } = require('../linux/gamemode.cjs');
const { pecasDoNexo } = require('../perf/ecoqos.cjs');
const { createJogoAberto } = require('../perf/jogo-aberto.cjs');
const { createJogoAbertoLinux } = require('../perf/jogo-aberto-linux.cjs');

const CHAVE = 'jogo-aberto.ultimo';
const CHAVE_GRUPOS = 'jogo-aberto.grupos';
const LINUX = process.platform === 'linux';

module.exports = function instalar(nx) {
  const { abrirEstado, crumb, labState, optState, registerIpcHandler, sendToWindow } = nx;
  const cgroups = LINUX ? createCgroups({ fs, run: nx.runCode, anotar: (lista) => abrirEstado().save(CHAVE_GRUPOS, lista) }) : null;
  let temGrupos = false;
  const disponivel = () => (LINUX ? temGrupos : process.platform === 'win32' && nx.winEvents?.disponivel() === true);
  const quer = () => disponivel() && nx.settings.arrumarJogo;
  const estado = (ultimo) => ({ disponivel: disponivel(), servico: Boolean(nx.broker), ultimo });
  const cuidado = (LINUX ? createJogoAbertoLinux : createJogoAberto)({
    eventos: nx.winEvents, cgroups, ligado: quer,
    // Com o Nexo na frente, a pessoa espera por ele: aí as peças dele andam normal.
    pecasDoNexo: () => (BrowserWindow.getFocusedWindow() ? [] : pecasDoNexo(app.getAppMetrics())),
    ocupado: () => Boolean(labState.running || optState.running || nx.rebootTest?.active()),
    memoria: nx.memoriaDoPc.espera,
    aoMudar(resumo) {
      crumb('jogo-aberto', resumo.aberto ? 'arrumado' : 'devolvido', `${resumo.nucleos} ${resumo.fundo} ${resumo.energia} ${Math.round(resumo.memoria / 1048576)}`);
      abrirEstado().save(CHAVE, resumo);
      sendToWindow('jogo-aberto:mudou', estado(resumo));
    }
  });
  /** Nada daqui pode atrapalhar o jogo nem a gravação da sessão. */
  const tentar = (promessa) => promessa.catch((error) => { crumb('jogo-aberto', 'falhou', String(error?.message || error).slice(0, 120)); return null; });

  for (const evento of ['browser-window-focus', 'browser-window-blur']) app.on(evento, () => { void tentar(cuidado.pecas()); });
  /** Devolve o que uma queda do Nexo deixou e só então liga o observador, que depende da resposta. */
  async function abrirGrupos() {
    temGrupos = await cgroups.disponivel();
    if (!temGrupos) return;
    await cgroups.devolver(abrirEstado().load(CHAVE_GRUPOS)?.value);
    if (quer()) await nx.vigiarJogos();
  }
  if (LINUX) void app.whenReady().then(() => tentar(abrirGrupos()));

  registerIpcHandler('jogo-aberto:ver', async () => {
    const guardado = cuidado.ultimo() || abrirEstado().load(CHAVE)?.value;
    return estado(guardado ? { ...guardado, aberto: cuidado.ultimo()?.aberto === true } : null);
  });

  // Linux: o GameMode, para quem pediu em Ajustes ou adotou no laboratório. Só jogos; programas de criação, não.
  const gamemode = LINUX ? createGameMode({ run: nx.runCode }) : null;
  const pedir = () => Boolean(gamemode) && nx.settings.pedirGameMode === true;
  nx.modoDeJogo = {
    quer: pedir,
    comecou: async (jogo) => (pedir() && jogo ? tentar(gamemode.comecou(jogo.pid)) : false),
    terminou: async () => (gamemode ? tentar(gamemode.terminou()) : null),
    conferir: (jogo) => (pedir() ? nx.modoDeJogo.comecou(jogo) : nx.modoDeJogo.terminou())
  };

  nx.jogoAberto = {
    quer,
    comecou: (jogo) => tentar(cuidado.comecou(jogo)),
    terminou: () => tentar(cuidado.terminou()),
    aoSair: cuidado.aoSair,
    /** A pessoa mexeu no ajuste: com um jogo aberto, vale na hora. */
    conferir: (jogo) => (quer() && jogo ? tentar(cuidado.comecou(jogo)) : tentar(cuidado.terminou()))
  };
};
