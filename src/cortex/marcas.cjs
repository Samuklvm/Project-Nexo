/*
 * Cortex · as marcas da Caixa-Preta (v0.11.20, itens 11, 12 e 15). A Caixa-Preta guarda números de segundo em segundo;
 * uma travada dura centésimos. As marcas são o que aconteceu num instante: o som falhou, o disco segurou o jogo, a placa
 * repetiu um pacote. Na hora da travada, só interessa o que caiu nela: de 250 ms antes a 30 ms depois do quadro ruim.
 *
 * Estar junto não prova nada. Uma marca que também aparece o tempo todo FORA da travada é o jeito deste PC, não a causa:
 * ela sai marcada como "comum" e não vira sinal.
 *
 *   criarMarcas({ now }) → { marcar({ tipo, de, at, valor, quem }), perto(incidente), limpar(), tamanho() }
 *   sinais(perto) → os sinais do incidente, no formato de caixapreta.js
 */
'use strict';

const { fmtNumber, t: txt } = require('../i18n.js');

const VAGAS = 2048; // dois minutos cheios, mesmo num PC que marca o tempo todo
const ANTES_MS = 250;
const DEPOIS_MS = 30;
const FUNDO_MS = 120000; // o "o tempo todo" com que a travada é comparada
const COMUM = 0.25; // presente em um quarto dos segundos, já é o normal
// Sem a hora exata do quadro, a janela é o tempo que o medidor leva para perceber.
const FOLGA_MS = Object.freeze({ fps: 5000, travadinha: 2000, manual: 10000, congelou: 0 });
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

const inteiro = (v) => fmtNumber(v, { maximumFractionDigits: 0 });
const ms = (v) => fmtNumber(v, { maximumFractionDigits: 1 });
const atraso = (de) => ({ nivel: 'aviso', texto: (m) => txt(`cortex.marcas.placas.${de}`, { quem: m.quem, valor: ms(m.valor) }) });
const parado = (lugar) => ({ nivel: 'aviso', texto: (m) => txt(`cortex.marcas.espera.${lugar}`, { quem: m.quem }) });
/** tipo → { nivel, texto }. A ordem é a da resposta: do que mais explica uma travada ao que menos explica. */
const TIPOS = {
  whea: { nivel: 'aviso', texto: () => txt('cortex.marcas.win.whea') },
  'travado-por': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.travadoPor', { quem: m.quem }) },
  impasse: { nivel: 'aviso', texto: () => txt('cortex.marcas.win.impasse') },
  pcie: { nivel: 'aviso', texto: (m) => txt('cortex.marcas.pcie', { vezes: inteiro(m.valor) }) },
  'conexao-lenta': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.conexaoLenta', { valor: inteiro(m.valor), quem: m.quem }) },
  irq: atraso('driver'),
  'driver-soma': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.driverSoma', { quem: m.quem, valor: inteiro(m.valor) }) },
  ftpm: { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.ftpm', { valor: inteiro(m.valor) }) },
  'pc-parou': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.pcParou', { valor: inteiro(m.valor) }) },
  'medidor-alheio': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.medidorAlheio', { quem: m.quem, valor: inteiro(m.valor) }) },
  freio: { nivel: 'aviso', texto: () => txt('cortex.marcas.win.freio') },
  pagina: { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.pagina', { valor: inteiro(m.valor) }) },
  'vram-saiu': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.vramSaiu', { valor: inteiro(m.valor) }) },
  'shader-novo': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.win.shaderNovo', { valor: inteiro(m.valor) }) },
  'disco-lento': { nivel: 'aviso', texto: (m) => txt(m.quem ? 'cortex.marcas.win.discoLento' : 'cortex.marcas.win.discoLentoSemNome', { quem: m.quem, valor: inteiro(m.valor) }) },
  'softirq-disco': atraso('disco'),
  'softirq-rede': atraso('rede'),
  'softirq-outro': atraso('outro'),
  'irq-nucleo': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.placas.nucleo', { quem: m.quem, valor: inteiro(m.valor) }) },
  'espera-memoria': parado('memoria'),
  'espera-disco': parado('disco'),
  'espera-video': parado('video'),
  'psi-memory': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.psiMemoria', { valor: inteiro(m.valor) }) },
  'psi-io': { nivel: 'aviso', texto: (m) => txt('cortex.marcas.psiDisco', { valor: inteiro(m.valor) }) },
  som: { nivel: 'aviso', texto: (m) => txt('cortex.marcas.som', { quem: m.quem, vezes: inteiro(m.valor) }) },
  desvio: { nivel: 'aviso', texto: () => txt('cortex.marcas.win.desvio') },
  compositor: { nivel: 'info', texto: (m) => txt('cortex.marcas.win.compositor', { vezes: inteiro(m.valor) }) },
  programa: { nivel: 'info', texto: (m) => txt('cortex.marcas.win.programa', { quem: m.quem }) },
  'usb-lento': { nivel: 'info', texto: (m) => txt('cortex.marcas.win.usbLento', { quem: m.quem, valor: ms(m.valor) }) },
  'psi-cpu': { nivel: 'info', texto: (m) => txt('cortex.marcas.psiProcessador', { valor: inteiro(m.valor) }) },
  'quadro-gpu': { nivel: 'info', texto: (m) => txt('cortex.marcas.win.quadroGpu', { valor: inteiro(m.valor) }) },
  'quadro-jogo': { nivel: 'info', texto: (m) => txt('cortex.marcas.win.quadroJogo', { valor: inteiro(m.valor) }) },
  'rede-perdeu': { nivel: 'info', texto: (m) => txt('cortex.marcas.rede.perdeu', { valor: inteiro(m.valor) }) },
  'rede-presa': { nivel: 'info', texto: (m) => txt('cortex.marcas.rede.presa', { valor: inteiro(m.valor) }) },
  'rede-descarte': { nivel: 'info', texto: (m) => txt('cortex.marcas.rede.descarte', { valor: inteiro(m.valor) }) },
  'rede-nao-lida': { nivel: 'info', texto: (m) => txt('cortex.marcas.rede.naoLida', { valor: inteiro(m.valor) }) },
  'so-do-jogo': { nivel: 'info', texto: () => txt('cortex.marcas.win.soDoJogo') }
};
/** Quem diz quem ficou parado, ou quem atrasou, vale no lugar da medida geral do mesmo assunto. */
const NO_LUGAR_DE = {
  'rede-descarte': 'rede-nao-lida', ftpm: 'pc-parou',
  'espera-memoria': 'psi-memory', 'espera-disco': 'psi-io',
  irq: ['irq-nucleo', 'driver-soma'], 'softirq-disco': 'irq-nucleo', 'softirq-rede': 'irq-nucleo', 'softirq-outro': 'irq-nucleo'
};

/** De quando a quando olhar. exata = sabemos a hora do quadro ruim. */
function janela(inc) {
  if (finite(inc.quadroEm) && finite(inc.quadroMs)) return { de: inc.quadroEm - inc.quadroMs - ANTES_MS, ate: inc.quadroEm + DEPOIS_MS, exata: true };
  const durou = (finite(inc.quadroMs) ? inc.quadroMs : 0) + (finite(inc.silencioMs) ? inc.silencioMs : 0);
  return { de: inc.at - durou - (FOLGA_MS[inc.motivo] ?? 0) - ANTES_MS, ate: inc.at + DEPOIS_MS, exata: false };
}

function criarMarcas({ now = Date.now, vagas = VAGAS } = {}) {
  const anel = new Array(vagas);
  let gravadas = 0;
  let desde = null; // quando alguém começou a olhar: sem isso, dois segundos de jogo pareceriam dois minutos
  const todas = () => anel.slice(0, Math.min(gravadas, vagas)).filter(Boolean);

  function marcar({ tipo, at = now(), de = at, valor = null, quem = null }) {
    if (!Object.hasOwn(TIPOS, tipo)) return;
    anel[gravadas % vagas] = { tipo, de, at, valor, quem: quem === null ? null : String(quem).slice(0, 60) };
    gravadas += 1;
  }
  /** Quantos dos segundos de fora da janela têm este tipo de marca (0 a 1). */
  function fora(lista, { de, ate }, inicio) {
    const segundos = new Set();
    for (const m of lista) {
      if (m.at >= de && m.de <= ate) continue;
      for (let s = Math.floor(Math.max(m.de, inicio) / 1000); s <= Math.floor(m.at / 1000); s += 1) segundos.add(s);
    }
    return segundos.size / Math.max(10, (de - inicio) / 1000);
  }
  /** O que caiu na hora do incidente, um por tipo: { tipo, vezes, valor, quem, antesMs, comum, exata }. */
  function perto(inc) {
    const w = janela(inc);
    const inicio = Math.max(w.de - FUNDO_MS, desde ?? -Infinity);
    const recentes = todas().filter((m) => m.at >= inicio && m.de <= w.ate);
    const out = [];
    for (const tipo of Object.keys(TIPOS)) {
      const doTipo = recentes.filter((m) => m.tipo === tipo);
      const dentro = doTipo.filter((m) => m.at >= w.de);
      if (!dentro.length) continue;
      const pior = dentro.reduce((a, m) => ((m.valor ?? 0) > (a.valor ?? 0) ? m : a), dentro[0]);
      out.push({ tipo, vezes: dentro.length, valor: pior.valor, quem: pior.quem, antesMs: Math.max(0, Math.round(w.ate - DEPOIS_MS - pior.at)), comum: fora(doTipo, w, inicio) >= COMUM, exata: w.exata });
    }
    return out;
  }
  return {
    marcar, perto,
    comecar() { desde = now(); },
    limpar() { gravadas = 0; anel.fill(undefined); desde = null; },
    tamanho: () => Math.min(gravadas, vagas)
  };
}

/** As marcas de um incidente viram sinais, na ordem de TIPOS. */
function sinais(marcas) {
  const valem = new Map((Array.isArray(marcas) ? marcas : []).filter((m) => m && Object.hasOwn(TIPOS, m.tipo) && m.comum !== true).map((m) => [m.tipo, m]));
  for (const [quem, geral] of Object.entries(NO_LUGAR_DE)) if (valem.has(quem)) for (const tipo of [geral].flat()) valem.delete(tipo);
  return Object.entries(TIPOS).filter(([tipo]) => valem.has(tipo)).map(([tipo, { nivel, texto }]) => {
    const m = valem.get(tipo);
    return { id: tipo, nivel, texto: texto(m), valor: finite(m.valor) ? Math.round(m.valor) : null };
  });
}

module.exports = { criarMarcas, sinais, janela, TIPOS, ANTES_MS, DEPOIS_MS };
