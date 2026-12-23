/*
 * Cortex · quem mexe em quem neste PC (v0.11.20, itens 21 a 24). Uma vez por noite, no ritmo profundo e na tomada, os
 * minutos dos últimos 14 dias passam pelo PCMCI+ (src/cortex/motores/pcmci.js) num worker: sobra só a ligação que
 * continua de pé depois de descontar os outros sinais, com quantos minutos uma vem depois da outra.
 *
 *  - Toda ligação achada vai para digital_twin_edges (kind 'pcmci') com lag_ms, e a que não apareceu mais sai de lá.
 *  - As fortes entram no mapa de relações como correlação. Continua não provando nada: só experimento promove.
 *  - O que o Pearson do dia (mine, em tique.cjs) achar só fica se o PCMCI+ também ligar o par: o resto era eco de um
 *    terceiro sinal.
 *  - Minutos perto de um teste do laboratório não contam: ali quem mexeu no PC foi o Nexo.
 *
 * Sem o worker (processo auxiliar desligado ou fora do ar), não roda: são segundos de conta que travariam o app.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Relations = require('../relations.js');
const { grade } = require('../motores/pcmci.js');
const { t: txt, tp: txp } = require('../../i18n.js');
const { DAY, MIN, MINE_DAYS, finite } = require('./comum.cjs');

const META = 'cortex.causal'; // { em, nomes, pares }
const MINUTOS_MIN = 1000;
const FORTE = 0.2; // abaixo disso a ligação é real, mas não explica nada que a pessoa sinta
const VALE = 3 * DAY; // por quanto tempo a última conta julga as correlações do dia
const JA_CONTEI = 30 * DAY;
const LAB_ANTES = 15 * MIN;
const LAB_DEPOIS = 2 * MIN;

function instalarCausal(cerebro) {
  const { deps, log, map, memory, now, onBattery, rotulo, safe, syncMap, today } = cerebro;
  const chaveDe = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  function ultimo() { try { return JSON.parse(memory.getMeta(META) || 'null') || {}; } catch { return {}; } }

  /** O PCMCI+ mediu os dois sinais há pouco e não viu ligação direta? Então a correlação do dia era eco. */
  function soEco(edge) {
    const u = ultimo();
    if (!finite(u.em) || now() - u.em > VALE || !Array.isArray(u.nomes) || !Array.isArray(u.pares)) return false;
    return u.nomes.includes(edge.from) && u.nomes.includes(edge.to) && !u.pares.includes(chaveDe(edge.from, edge.to));
  }

  function paraOGemeo(ligacoes, em) {
    for (const nome of new Set(ligacoes.flatMap((l) => [l.de, l.para]))) memory.canonico.no(`sinal:${nome}`, { kind: 'sinal' });
    for (const l of ligacoes) memory.canonico.aresta(`sinal:${l.de}`, `sinal:${l.para}`, { kind: 'pcmci', weight: l.r, data: { lag_ms: l.lag * MIN, marca: l.marca, p: l.p, q: l.q, n: l.n, ...(l.limiar ? { limiar: true } : {}) } });
    memory.canonico.esquecerArestas('pcmci', em);
  }

  /** A ligação forte, com direção e sem causa escondida, sobe a do mapa (ou cria) para "correlacionada". */
  function paraOMapa(l, em) {
    if (!(l.r >= FORTE) || (l.marca !== '-->' && l.marca !== 'o->')) return;
    const nova = Relations.makeEdge(l.de, l.para, 'afeta', l.r, 'correlacao', { lag: l.lag, lag_ms: l.lag * MIN, n: l.n });
    const arestas = map.edges();
    const existe = arestas.some((e) => e.id === nova.id);
    if (existe && !['semente', 'observada'].includes(map.state(nova.id))) return;
    if (!existe && arestas.some((e) => e.from === l.para && e.to === l.de)) return; // o mapa já diz o contrário: não abre um círculo
    if (!(memory.record('relacao', { data: { edgeId: nova.id, kind: 'correlacao', at: em, lag_ms: l.lag * MIN, ...(existe ? {} : { edge: nova }) } }) > 0)) log('causal', 'a ligação não gravou', 'aviso');
  }

  /** O que vale a pessoa saber: a ligação forte com atraso, e o par que mexe junto por algo que ninguém mede. */
  function lembrar(l) {
    if (!(l.r >= FORTE)) return;
    const nomes = { de: rotulo(l.de), para: rotulo(l.para) };
    let texto = null;
    if (l.marca === '<->') texto = txt('cortex.causal.escondida', nomes);
    else if (l.lag > 0) texto = txp('cortex.causal.depois', l.lag, nomes);
    if (!texto) return;
    const assinatura = `causal:${l.marca === '<->' ? '<->' : '>'}:${l.de}>${l.para}`;
    if (memory.list('lembranca', { since: now() - JA_CONTEI, limit: 5000 }).some((r) => r.data?.assinatura === assinatura)) return;
    memory.record('lembranca', { data: { tipo: 'consolidado', assinatura, texto, importancia: 5 } });
  }

  let rodando = false;
  async function causalInstrument() {
    if (rodando || typeof deps.causal !== 'function' || onBattery()) return null;
    if (ultimo().dia === today()) return null;
    const t = now();
    const linhas = memory.minutes({ from: t - MINE_DAYS * DAY, to: t, limit: MINE_DAYS * 1440 });
    if (linhas.length < MINUTOS_MIN) return null;
    const testes = memory.events({ kind: 'lab', from: t - MINE_DAYS * DAY, to: t, limit: 2000 }).map((e) => [e.at - LAB_ANTES, e.at + LAB_DEPOIS]);
    const { nomes, series, usar } = grade(linhas, Relations.COLUMNS.map((c) => ({ col: c.col, nome: c.signal, inverter: c.invert === true })), { fora: testes });
    // O dia é marcado antes: se der errado, tenta amanhã, não a cada tique.
    memory.setMeta(META, JSON.stringify({ ...ultimo(), dia: today() }));
    if (nomes.length < 2) return null;
    rodando = true;
    let r;
    try { r = await deps.causal({ nomes, series, usar, limiar: true }); } catch (e) { log('causal', e, 'aviso'); return null; } finally { rodando = false; }
    if (!Array.isArray(r?.ligacoes) || !(r.n > 0)) return null;
    return safe('causal', () => {
      memory.batch(() => {
        paraOGemeo(r.ligacoes, t);
        for (const l of r.ligacoes) { paraOMapa(l, t); lembrar(l); }
      });
      syncMap();
      memory.setMeta(META, JSON.stringify({ dia: today(), em: t, nomes, pares: [...new Set(r.ligacoes.map((l) => chaveDe(l.de, l.para)))] }));
      return r.ligacoes.length;
    }, null);
  }

  Object.assign(cerebro, { causalInstrument, causalRodando: () => rodando, soEco });
}

module.exports = { instalarCausal };
