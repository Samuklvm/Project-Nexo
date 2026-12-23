/*
 * Cortex · a linha do tempo de uma travada (v0.11.20, item 30): os 2 minutos guardados, o que saiu do normal antes dela, o
 * que as marcas viram no instante, a leitura da placa logo depois e o que o PC já vinha contando (aviso de hardware,
 * ajuste, driver, surpresa), tudo na mesma régua de segundos. O zero é a travada.
 *
 *   linhaDoTempo(id) → { ...resumo, linhas, momentos: [{ s, tipo, nivel, texto }], investigacao, cru } ou null
 *
 * A ordem é pista, não prova: quem diz a causa é a investigação. Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Forense = require('../rlm/forense.cjs');
const Marcas = require('../marcas.cjs');
const { fmtBytes, fmtNumber, t: txt } = require('../../i18n.js');
const { MIN, finite } = require('./comum.cjs');

const ANTES = 10 * MIN;
const DEPOIS = 2 * MIN;
const MB = 1048576;
const UNIDADE = Object.freeze({ cpu: '%', gpu: '%', dwmCpu: '%', dwmGpu: '%', dpc: '%', intr: '%', mem: '%', worstMs: ' ms', temp: ' °C', cpuTemp: ' °C', tempGpu: ' °C', clockRatio: '×' });
const EM_MB = new Set(['vramDed', 'vramShr', 'nexoMem']);
const lista = (v) => (Array.isArray(v) ? v : []);
const segundos = (ms) => Math.round(ms / 100) / 10;

function valor(campo, v) {
  if (EM_MB.has(campo)) return fmtBytes(v * MB);
  return `${fmtNumber(v, { maximumFractionDigits: Math.abs(v) < 10 ? 1 : 0 })}${UNIDADE[campo] || ''}`;
}
const mudou = (campo, de, para) => txt('cortex.linha.mudou', { medida: txt(`cortex.medida.${campo}`), de: valor(campo, de), para: valor(campo, para) });

/** O que o PC contou perto dali, fora da Caixa-Preta: tipo → o texto (null = não vale uma linha). */
const EVENTO = {
  whea: () => txt('cortex.marcas.win.whea'),
  diario: (d) => (d.title ? txt('cortex.linha.ajuste', { titulo: String(d.title).slice(0, 90) }) : null),
  driver: () => txt('cortex.linha.driver'),
  lentidao: (d) => (d.culprit ? txt('cortex.linha.lentidao', { programa: String(d.culprit).slice(0, 60) }) : null),
  surpresa: (d) => { const m = lista(d.medidas).find((x) => finite(x?.antes) && finite(x?.agora)); return m ? mudou(m.campo, m.antes, m.agora) : null; }
};

function instalarLinhaDoTempo(cerebro) {
  const { memory, resumoDoIncidente, safe, statusOf } = cerebro;

  /** O instante de cada marca: a janela dela termina no quadro ruim, quando a hora dele é conhecida. */
  function dasMarcas(e, quadroS) {
    const porTipo = new Map(lista(e.data.marcas).map((m) => [m.tipo, m]));
    return Marcas.sinais(e.data.marcas).map((g) => { const m = porTipo.get(g.id); return { s: segundos(-(m.antesMs || 0)) + (m.exata ? quadroS : 0), tipo: 'marca', nivel: g.nivel, texto: g.texto }; });
  }
  function daPlaca(placa) {
    if (!placa || !finite(placa.temp) || !finite(placa.uso)) return [];
    return [{ s: segundos(placa.atrasoMs || 0), tipo: 'placa', nivel: 'info', texto: txt('cortex.linha.placa', { temp: valor('temp', placa.temp), uso: valor('gpu', placa.uso) }) }];
  }
  function dosEventos(e) {
    return memory.events({ from: e.at - ANTES, to: e.at + DEPOIS, limit: 200 }).filter((x) => Object.hasOwn(EVENTO, x.kind))
      .map((x) => ({ s: segundos(x.at - e.at), tipo: x.kind, nivel: x.kind === 'whea' ? 'aviso' : 'info', texto: safe('linha', () => EVENTO[x.kind](x.data || {}), null) })).filter((m) => m.texto);
  }
  function investigacaoDe(e) {
    const inv = memory.list('investigacao', { since: e.at - MIN, limit: 500 }).find((r) => r.data?.anomaly?.data?.eventId === e.id);
    return inv ? { inv: inv.id, status: statusOf(inv.id).status } : null;
  }

  function linhaDoTempo(id) {
    return safe('linha', () => {
      const e = memory.evento(Number(id));
      if (e?.kind !== 'incidente') return null;
      const d = e.data;
      const amostras = memory.camera.get(`incidente:${e.id}`, { limit: 1200 });
      const linhas = Forense.juntar(amostras, e.at);
      const passos = Forense.cadeia(amostras, e.at);
      const quadroS = finite(d.quadroHaMs) ? segundos(-d.quadroHaMs) : 0;
      const resumo = resumoDoIncidente(e);
      const momentos = [
        ...passos.map((p) => ({ s: p.s, tipo: 'medida', nivel: 'info', texto: mudou(p.campo, p.normal, p.chegou) })),
        ...dasMarcas(e, quadroS), ...dosEventos(e),
        ...(finite(d.quadroMs) ? [{ s: quadroS, tipo: 'quadro', nivel: 'aviso', texto: txt('cortex.linha.quadro', { ms: fmtNumber(d.quadroMs, { maximumFractionDigits: 0 }) }) }] : []),
        { s: 0, tipo: 'travada', nivel: 'aviso', texto: resumo.porque }, ...daPlaca(d.placa)
      ].map((m, i) => [m, i]).sort(([a, i], [b, k]) => a.s - b.s || i - k).map(([m]) => m);
      return { ...resumo, linhas, momentos, investigacao: investigacaoDe(e), cru: { dados: d, passos } };
    }, null);
  }
  Object.assign(cerebro, { linhaDoTempo });
}

module.exports = { instalarLinhaDoTempo };
