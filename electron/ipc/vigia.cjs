/*
 * Processo principal · o vigia de travadas (v0.11.20, fatia 20.1): com um jogo na frente, o que o sistema fez em cada
 * instante vira marca, e a Caixa-Preta junta à travada só o que caiu na hora dela (src/cortex/marcas.cjs).
 *
 *   nx.travadas.foco(jogo)   o primeiro plano mudou (ou continua): quem já leu isso avisa, nada aqui pergunta de novo
 *   nx.travadas.perto(inc)   as marcas da hora de um incidente
 *   nx.travadas.marcar(m)    uma marca que vem de fora (electron/ipc/pecas-linux.cjs)
 *
 * A flag telemetry.etwStutterRing desliga tudo na hora: a Caixa-Preta volta a ter só as leituras de sempre.
 */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { criarMarcas } = require('../../src/cortex/marcas.cjs');
const { createEspera } = require('../linux/espera.cjs');
const { createNucleos } = require('../linux/nucleos.cjs');
const { createPsi } = require('../linux/psi.cjs');
const { createVigiaSom } = require('../linux/pipewire.cjs');
const { createVigiaLinux } = require('../linux/vigia.cjs');
const { linuxTool } = require('../system-path.cjs');

const ABRIR_MS = 60000; // a abertura do app não é travada de ninguém
const SAI_DEPOIS_MS = 90000; // um Alt+Tab não desliga: só quando ninguém vê o jogo na frente há um tempo
const LIGADO_CADA_MS = 60000;
const APP_DIR = path.join(__dirname, '..', '..');

module.exports = function instalar(nx) {
  const { IS_LINUX, linux } = nx;
  const marcas = criarMarcas();
  const ligada = () => nx.flags?.valor('telemetry.etwStutterRing') !== false;

  function doLinux() {
    const peca = app.isPackaged ? path.join(process.resourcesPath, 'psi', 'nexo_psi.node') : path.join(APP_DIR, 'native', 'psi', 'dist', 'nexo_psi.node');
    return createVigiaLinux({
      marcas, anel: nx.anel, nucleos: createNucleos({ ler: (arquivo) => fs.promises.readFile(arquivo, 'utf8') }), espera: createEspera({ fs: fs.promises }), psi: createPsi({ fs, carregar: () => require(peca) }),
      som: createVigiaSom({ exe: () => linuxTool('pw-top'), aoFalhar: ({ nome, vezes }) => marcas.marcar({ tipo: 'som', de: Date.now() - 1000, valor: vezes, quem: nome }) })
    });
  }
  const vigia = IS_LINUX ? doLinux() : null;
  let sair = null;
  let armado = false;

  function parar() { clearTimeout(sair); sair = null; vigia.sair(); }
  function foco(jogo) {
    if (jogo === true) nx.pecasLinux?.jogo(); // o agendador de jogo não depende da flag das marcas
    if (!vigia || jogo !== true || !ligada()) return;
    clearTimeout(sair);
    sair = setTimeout(parar, SAI_DEPOIS_MS);
    sair.unref?.();
    if (!vigia.ligado()) void linux.foreground().then((fg) => { if (sair) vigia.entrar(fg?.pid); }).catch(() => vigia.entrar(null));
  }
  /** Acompanha a flag: ligada arma o aviso do sistema, desligada fecha tudo. */
  function conferir() {
    if (ligada() === armado) return;
    armado = !armado;
    if (armado) vigia.armar();
    else { clearTimeout(sair); sair = null; vigia.fechar(); marcas.limpar(); }
  }
  if (vigia) {
    app.whenReady().then(() => {
      setTimeout(conferir, ABRIR_MS).unref?.();
      setInterval(conferir, LIGADO_CADA_MS).unref?.();
    }).catch(() => {});
    app.on('will-quit', () => vigia.fechar());
  }
  nx.travadas = { foco, perto: marcas.perto, marcar: marcas.marcar };
};
