/*
 * Cortex · as contas da noite (0.11.19, item 42): o retrato do que é normal neste PC, feito só com matemática. Nenhuma
 * IA entra aqui, então ele fica pronto também sem internet, sem chave e sem cota. Puro: recebe linhas, devolve números.
 *
 *  - normais(minutos): p50, p95 e p99 de cada medida em 14 dias (t-digest). As medidas são as do cientista.cjs, com a
 *    temperatura separada por carga.
 *  - juntarDias(guardados, minutos, hoje): a mediana de cada dia inteiro, guardada por até 400 dias. É a série longa.
 *  - viradas(dias, hoje): o dia em que uma medida mudou de patamar (CUSUM sobre essas medianas). O cientista compara
 *    duas semanas; isto acha a mudança lenta e a de semanas atrás. Só conta a que continua valendo nos últimos 7 dias.
 *  - ligacoes(arestas): o que mais sobe e desce junto. Correlação, nunca causa: quem escreve a frase diz isso.
 *
 * O CUSUM aqui é mais exigente que o padrão (base de 28 dias, limiar 10): as medianas são poucas e um dia puxa o outro.
 */
'use strict';

const { MEDIDAS, diaDe, medianasPorDia } = require('./cientista.cjs');
const { DAY, finite } = require('./ciclos/comum.cjs');
const { createCusum, createDigest } = require('./raciocinio.js');

const MINUTOS_MIN = 300; // 5 h de uso: menos que isso não diz o que é normal
const DIAS_MAX = 400;
const BASE_DIAS = 28;
const LIMIAR = 10;
const RECENTE = 60 * DAY;
const FIM = 7; // os últimos dias que precisam confirmar a mudança
const DESVIOS = 1.5;
const R_MIN = 0.7;

const um = (v) => Math.round(v * 10) / 10;
const media = (vs) => vs.reduce((s, v) => s + v, 0) / vs.length;
/** 20261223 -> meio-dia daquele dia, no fuso do PC. */
const horaDoDia = (dia) => new Date(Math.floor(dia / 10000), Math.floor(dia / 100) % 100 - 1, dia % 100, 12).getTime();

/** -> [{ id, un, p50, p95, p99, n }]; medida com pouco uso fica de fora. */
function normais(minutos) {
  const out = [];
  for (const m of MEDIDAS) {
    const digest = createDigest();
    for (const r of minutos) if (finite(r[m.campo]) && (!m.serve || m.serve(r))) digest.add(r[m.campo]);
    if (digest.count() < MINUTOS_MIN) continue;
    out.push({ id: m.id, un: m.un, p50: um(digest.quantile(0.5)), p95: um(digest.quantile(0.95)), p99: um(digest.quantile(0.99)), n: digest.count() });
  }
  return out;
}

/** O que veio do disco, só com o que serve: { medida: [[dia, mediana], ...] } em ordem. */
function lerDias(texto) {
  let salvo = null;
  try { salvo = JSON.parse(texto || 'null'); } catch { /* estragado: recomeça das leituras */ }
  const dias = {};
  for (const m of MEDIDAS) {
    const serie = Array.isArray(salvo?.[m.id]) ? salvo[m.id] : [];
    dias[m.id] = serie.filter((p) => Array.isArray(p) && Number.isInteger(p[0]) && finite(p[1])).sort((a, b) => a[0] - b[0]);
  }
  return dias;
}
/** Junta os dias novos. O dia de hoje ainda não acabou, então espera a próxima noite; o já guardado não muda. */
function juntarDias(guardados, minutos, hoje) {
  const dias = {};
  for (const m of MEDIDAS) {
    const serie = guardados[m.id] || [];
    const tem = new Set(serie.map(([d]) => d));
    const novos = [...medianasPorDia(minutos, m)].filter(([d]) => d < diaDe(hoje) && !tem.has(d)).map(([d, v]) => [d, um(v)]);
    dias[m.id] = [...serie, ...novos].sort((a, b) => a[0] - b[0]).slice(-DIAS_MAX);
  }
  return dias;
}
/** De quando reler os minutos: o dia seguinte ao último guardado, no mínimo 14 e no máximo 30 dias atrás. */
function relerDesde(dias, agora) {
  const ultimos = Object.values(dias).filter((s) => s.length).map((s) => horaDoDia(s.at(-1)[0]));
  const falta = ultimos.length ? Math.max(...ultimos) : 0;
  const inicio = new Date(Math.max(agora - 30 * DAY, Math.min(agora - 14 * DAY, falta)));
  return inicio.setHours(0, 0, 0, 0); // meia-noite: a mediana de um dia pela metade ficaria guardada para sempre
}

/** -> [{ id, un, desde, antes, depois }]: a última mudança de cada medida, se for recente e continuar de pé. */
function viradas(dias, agora) {
  const out = [];
  for (const m of MEDIDAS) {
    const serie = dias[m.id] || [];
    const cusum = createCusum({ warmup: BASE_DIAS, h: LIMIAR });
    let ultima = null;
    for (const [dia, v] of serie) { const alarme = cusum.push(v); if (alarme) ultima = { ...alarme, dia }; }
    if (!ultima || agora - horaDoDia(ultima.dia) > RECENTE) continue;
    const fim = serie.slice(-FIM).map(([, v]) => v);
    const efeito = media(fim) - ultima.antes;
    const segue = ultima.dir === 'sobe' ? efeito > 0 : efeito < 0;
    if (fim.length < FIM || !segue || Math.abs(efeito) < Math.max(m.minimo, DESVIOS * ultima.desvio)) continue;
    out.push({ id: m.id, un: m.un, desde: horaDoDia(ultima.dia), antes: um(ultima.antes), depois: um(media(fim)) });
  }
  return out;
}

/** arestas do mapa -> [{ de, para, r }], as mais fortes entre as descobertas neste PC. */
function ligacoes(arestas, max = 2) {
  return arestas.filter((e) => e?.origem === 'correlacao' && finite(e.weight) && e.weight >= R_MIN)
    .sort((a, b) => b.weight - a.weight).slice(0, max).map((e) => ({ de: e.from, para: e.to, r: Math.round(e.weight * 100) / 100 }));
}

module.exports = { BASE_DIAS, DIAS_MAX, juntarDias, lerDias, ligacoes, normais, relerDesde, viradas };
