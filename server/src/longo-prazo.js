/*
 * O que fica depois que a telemetria de 120 dias é apagada: por dia, quantos PCs diferentes (HyperLogLog, no total e por
 * versão) e a distribuição das medidas (t-digest). Cada dia é resumido uma vez, quando não pode mais mudar: o servidor
 * recusa telemetria com mais de 7 dias, então o dia de 8 dias atrás está fechado.
 */
import { DAY } from './http.js';
import { dayOf } from './validate.js';
import { createHll, digestWeight, hllAdd, hllCount, hllFromText, hllMerge, hllToText, mergeDigests, quantile } from './sketch.js';

const FECHA_EM = 8;
const GUARDA_DIAS = 760;
const MAX_ROWS = 5000;

const round = (value) => Math.round(value * 100) / 100;
const parse = (value) => { try { return JSON.parse(value) || {}; } catch { return {}; } };

/** Resumo de um digest para leitura: mediana, p90, p99, extremos e quantas leituras entraram. */
export function describe(digest) {
  return { p50: round(quantile(digest, 0.5)), p90: round(quantile(digest, 0.9)), p99: round(quantile(digest, 0.99)), min: round(digest.min), max: round(digest.max), n: Math.round(digestWeight(digest)) };
}

/** Junta as distribuições de várias linhas de telemetria: nome da medida → resumo. */
export function distributions(datas) {
  const byName = new Map();
  for (const data of datas) for (const [name, digest] of Object.entries(data?.sketches || {})) byName.set(name, [...(byName.get(name) || []), digest]);
  return [...byName].map(([key, list]) => [key, mergeDigests(list)]).filter(([, digest]) => digest).map(([key, digest]) => ({ key, ...describe(digest) }));
}

export function createLongoPrazo({ now }) {
  /** Resume o dia que acabou de fechar, se ainda não foi. Devolve o dia resumido ou null. */
  async function resumir(env) {
    const dia = dayOf(now() - FECHA_EM * DAY);
    if (await env.DB.prepare("SELECT 1 AS n FROM sketch_daily WHERE dia = ? AND nome = 'pcs'").bind(dia).first()) return null;
    const { results = [] } = await env.DB.prepare(`SELECT install_id, version, data FROM telemetry WHERE day = ? LIMIT ${MAX_ROWS}`).bind(dia).all();
    const hlls = new Map([['pcs', createHll()]]);
    const digests = new Map();
    for (const row of results) {
      const versao = `versao:${row.version}`;
      if (!hlls.has(versao)) hlls.set(versao, createHll());
      hllAdd(hlls.get('pcs'), row.install_id);
      hllAdd(hlls.get(versao), row.install_id);
      for (const [name, digest] of Object.entries(parse(row.data).sketches || {})) digests.set(name, [...(digests.get(name) || []), digest]);
    }
    const save = (nome, tipo, dados) => env.DB.prepare('INSERT OR REPLACE INTO sketch_daily (dia, nome, tipo, dados) VALUES (?, ?, ?, ?)').bind(dia, nome, tipo, dados);
    const merged = [...digests].map(([name, list]) => [name, mergeDigests(list)]).filter(([, digest]) => digest);
    await env.DB.batch([
      ...[...hlls].map(([name, registers]) => save(name, 'hll', hllToText(registers))),
      ...merged.map(([name, digest]) => save(`medida:${name}`, 'tdigest', JSON.stringify(digest)))
    ]);
    return dia;
  }

  /** Mês a mês: PCs diferentes (aproximado, uns 3% de erro), por versão, e a distribuição de cada medida. */
  async function porMes(env, meses) {
    const { results = [] } = await env.DB.prepare('SELECT dia, nome, tipo, dados FROM sketch_daily WHERE dia >= ? ORDER BY dia').bind(dayOf(now() - meses * 31 * DAY)).all();
    const byMonth = new Map();
    for (const row of results) {
      const mes = row.dia.slice(0, 7);
      if (!byMonth.has(mes)) byMonth.set(mes, new Map());
      const names = byMonth.get(mes);
      names.set(row.nome, [...(names.get(row.nome) || []), row.tipo === 'hll' ? hllFromText(row.dados) : parse(row.dados)]);
    }
    return [...byMonth].map(([mes, names]) => {
      const out = { mes, pcs: 0, versoes: [], medidas: [] };
      for (const [name, list] of names) {
        if (name === 'pcs') out.pcs = hllCount(hllMerge(list));
        else if (name.startsWith('versao:')) out.versoes.push({ versao: name.slice(7), pcs: hllCount(hllMerge(list)) });
        else { const digest = mergeDigests(list); if (digest) out.medidas.push({ medida: name.slice(7), ...describe(digest) }); }
      }
      out.versoes.sort((a, b) => b.pcs - a.pcs);
      return out;
    });
  }

  const limpeza = (env, at) => [env.DB.prepare('DELETE FROM sketch_daily WHERE dia < ?').bind(dayOf(at - GUARDA_DIAS * DAY))];
  return { resumir, porMes, limpeza };
}
