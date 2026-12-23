/*
 * Processo principal · o vigia de travadas (v0.11.20, fatia 20.1): com um jogo na frente, o que o sistema fez em cada
 * instante vira marca, e a Caixa-Preta junta à travada só o que caiu na hora dela (src/cortex/marcas.cjs).
 *
 *   nx.travadas.foco(jogo)   o primeiro plano mudou (ou continua): quem já leu isso avisa, nada aqui pergunta de novo
 *   nx.travadas.perto(inc)   as marcas da hora de um incidente
 *   nx.travadas.marcar(m)    uma marca que vem de fora (electron/ipc/pecas-linux.cjs)
 *   nx.travadas.colher()     no Windows, traz as marcas que ainda estão no serviço: chamar antes de perto()
 *   nx.travadas.doIncidente(inc, placa)   as marcas do quadro, do pulso do PC e da placa (src/cortex/quadro.cjs)
 *                              se o PC inteiro parou sem driver culpado num Ryzen com BIOS antiga, o TPM vira suspeito
 *   nx.travadas.gasto(cpu)   no Windows, quanto o coletor gasta: acima do teto, o vigia fica mais leve
 *   nx.travadas.quadros(n)   no Windows, quantos quadros o medidor de FPS já contou: parados, o jogo travou agora
 *
 * A flag telemetry.etwStutterRing desliga tudo na hora: a Caixa-Preta volta a ter só as leituras de sempre.
 */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { criarMarcas } = require('../../src/cortex/marcas.cjs');
const { doIncidente } = require('../../src/cortex/quadro.cjs');
const { createEspera } = require('../linux/espera.cjs');
const { createNucleos } = require('../linux/nucleos.cjs');
const { createPsi } = require('../linux/psi.cjs');
const { createVigiaSom } = require('../linux/pipewire.cjs');
const { createVigiaLinux } = require('../linux/vigia.cjs');
const { createRede } = require('../linux/rede.cjs');
const { linuxTool } = require('../system-path.cjs');
const { createEtwRam } = require('../windows/etw-ram.cjs');
const { createFtpm } = require('../windows/ftpm.cjs');
const { createPulso100 } = require('../windows/pulso-100hz.cjs');

const ABRIR_MS = 60000; // a abertura do app não é travada de ninguém
const SAI_DEPOIS_MS = 90000; // um Alt+Tab não desliga: só quando ninguém vê o jogo na frente há um tempo
const LIGADO_CADA_MS = 60000;
const SONDA_VALE_MS = 15000; // a sonda fala a cada 4 a 10 s
const DE_DRIVER = new Set(['irq', 'driver-soma', 'whea']);
const APP_DIR = path.join(__dirname, '..', '..');

module.exports = function instalar(nx) {
  const { IS_LINUX, linux } = nx;
  const marcas = criarMarcas();
  nx.ftpm = createFtpm({ run: (exe, args) => nx.execFileAsync(exe, args, { windowsHide: true, timeout: 8000 }) });
  const ligada = () => nx.flags?.valor('telemetry.etwStutterRing') !== false;

  function doLinux() {
    const peca = app.isPackaged ? path.join(process.resourcesPath, 'psi', 'nexo_psi.node') : path.join(APP_DIR, 'native', 'psi', 'dist', 'nexo_psi.node');
    return createVigiaLinux({
      marcas, anel: nx.anel, nucleos: createNucleos({ ler: (arquivo) => fs.promises.readFile(arquivo, 'utf8') }), espera: createEspera({ fs: fs.promises }), rede: createRede({ fs: fs.promises }), psi: createPsi({ fs, carregar: () => require(peca) }),
      som: createVigiaSom({ exe: () => linuxTool('pw-top'), aoFalhar: ({ nome, vezes }) => marcas.marcar({ tipo: 'som', de: Date.now() - 1000, valor: vezes, quem: nome }) })
    });
  }
  const pulso = process.platform === 'win32' ? createPulso100({ eventos: () => nx.winEvents, carregar: () => require(nx.pecaDoAnel) }) : null;
  const doWindows = () => createEtwRam({
    marcas, pulso, eventos: () => nx.winEvents,
    pedir: async (args) => {
      if (!nx.broker) throw new Error('ESEMSERVICO');
      return nx.broker.pedir('stutter-watch', args, { timeout: 8000, guardada: true });
    }
  });
  const vigia = IS_LINUX ? doLinux() : process.platform === 'win32' ? doWindows() : null;
  /** O processo do jogo: o que a sonda acabou de ler ou, sem ela, uma pergunta só. */
  async function quemJoga() {
    if (IS_LINUX) return (await linux.foreground())?.pid;
    const { at, sample } = nx.lastProbeSample || {};
    if (Date.now() - at < SONDA_VALE_MS && sample?.fg?.isGame) return sample.fg.pid;
    return vigia.ligado() ? null : (await nx.winEvents.primeiroPlano())?.fg?.pid;
  }
  let sair = null;
  let armado = false;

  function parar() { clearTimeout(sair); sair = null; vigia.sair(); }
  function foco(jogo) {
    if (jogo === true) nx.pecasLinux?.jogo(); // o agendador de jogo não depende da flag das marcas
    if (!vigia || jogo !== true || !ligada()) return;
    clearTimeout(sair);
    sair = setTimeout(parar, SAI_DEPOIS_MS);
    sair.unref?.();
    // No Windows, de novo a cada aviso: trocar de jogo sem passar pela área de trabalho muda o processo.
    if (!vigia.ligado() || !IS_LINUX) void quemJoga().catch(() => null).then((pid) => { if (sair) vigia.entrar(pid); });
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
  /** perto: o que as marcas já disseram daquele instante. */
  async function doQuadro(inc, placa) {
    const dele = doIncidente(inc, { perto: inc.marcas, pulso, amostra: nx.lastProbeSample?.sample, nosso: nx.fpsRunner?.pid?.(), placa });
    const parou = inc.marcas?.find((m) => m.tipo === 'pc-parou' && m.comum !== true);
    if (!parou || inc.marcas.some((m) => DE_DRIVER.has(m.tipo) && m.comum !== true)) return dele;
    const { suspeito } = await nx.ftpm.ler();
    return suspeito === true ? [...dele, { ...parou, tipo: 'ftpm' }] : dele;
  }
  nx.travadas = {
    foco, perto: marcas.perto, marcar: marcas.marcar, doIncidente: doQuadro,
    colher: async () => vigia?.colher?.(), quadros: (total) => vigia?.quadros?.(total), gasto: (cpu) => vigia?.gasto?.(cpu)
  };
};
