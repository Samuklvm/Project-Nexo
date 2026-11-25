/*
 * Cortex — habilidades que vieram da Análise e otimização. Regras puras (sem disco nem relógio) que o cortex.cjs usa
 * para transformar o que a análise profunda, a análise rápida e o plano do otimizador acham em memória e evidência:
 *
 *  - achados da análise profunda → evento 'analise-profunda' (só o id, a área, a gravidade e a confiança de cada um,
 *    mais os sinais do mapa que eles indicam) e relações: o achado põe a ligação no mapa deste PC (nova, como
 *    "driver antigo → travadas", ou da semente) com um evento 'visto' (degrau "observada"; só experimento prova);
 *  - lembrar de um sinal da análise (driver_antigo, inicio_pesado): o sinal estava presente na análise mais recente
 *    antes de cada lentidão (até 30 dias antes)?;
 *  - "quem mais atrapalha": o programa que mais aparece nas lentidões (fora jogos), que vira evidência de
 *    programa_pesado com o nome dele;
 *  - "sua rotina na semana": a grade dia × hora dos minutos guardados (média de processador ou memória), e a rotina
 *    como evidência quando há pouco histórico de lentidões: o sintoma costuma estar alto neste horário da semana?;
 *  - visões da página (lentidões recentes, quem mais atrapalha, rotina, o que aprendeu) a partir da memória eterna;
 *  - propostas: os itens do plano do otimizador com a evidência que o Cortex tem deles neste PC.
 */
'use strict';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const text = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : null);

/* ---------- Análise profunda ---------- */

/** Sinais novos que só a análise profunda enxerga (não estão nos minutos). */
const DEEP_SIGNALS = new Set(['driver_antigo', 'inicio_pesado']);

/*
 * Achado → o que ele indica no mapa. `signal`: o sinal presente neste PC; `edges`: ligações que o achado traz para o
 * mapa deste PC (só entram quando a análise acha, então a semente geral e o simulador não mudam); `seen`: ligações
 * da semente que o achado deixa "observadas".
 */
const DRIVER = { signal: 'driver_antigo', edges: [['driver_antigo', 'travadas', 'causa', 0.4], ['driver_antigo', 'quadros_ruins', 'causa', 0.3]] };
const FINDINGS = {
  'driver-chipset-antigo': DRIVER, 'driver-audio-antigo': DRIVER, 'driver-sem-assinatura': DRIVER, 'crash-driver-video': DRIVER,
  'driver-video-travou': DRIVER, 'gpu-sem-driver': DRIVER, 'x3d-driver': DRIVER, dpc: DRIVER,
  inicializacao: { signal: 'inicio_pesado', edges: [['inicio_pesado', 'programa_pesado', 'causa', 0.5]] },
  'pc-ocupado': { signal: 'programa_pesado', seen: ['programa_pesado>cpu'] },
  'gravacao-fundo': { signal: 'programa_pesado', seen: ['programa_pesado>cpu'] },
  'cpu-quente': { signal: 'temp_cpu', seen: ['temp_cpu>clock_queda'] },
  'cpu-freio-calor': { signal: 'clock_queda', seen: ['temp_cpu>clock_queda'] },
  'gpu-quente': { signal: 'temp', seen: ['temp>quadros_ruins'] },
  'gpu-calor': { signal: 'temp', seen: ['temp>quadros_ruins'] },
  'mem-pouca': { signal: 'mem', seen: ['mem>page_faults'] },
  'memoria-acabando': { signal: 'mem', seen: ['mem>page_faults'] },
  'memoria-esgotou': { signal: 'mem', seen: ['mem>page_faults'] },
  'mem-8gb': { signal: 'mem', seen: ['mem>page_faults'] },
  'disco-lento': { signal: 'disk', seen: ['disk>travadas'] },
  'disco-engasgos': { signal: 'disk', seen: ['disk>travadas'] },
  'disco-hd-sistema': { signal: 'disk', seen: ['disk>travadas'] },
  'disco-ocupado': { signal: 'disk', seen: ['disk>travadas'] }
};
const PROBLEM = new Set(['alta', 'media', 'baixa']); // 'info' e 'ok' não indicam problema
const findingRule = (id) => (typeof id === 'string' && Object.hasOwn(FINDINGS, id) ? FINDINGS[id] : null);

/** O relatório da análise profunda reduzido ao que a memória guarda (nada de caminho, nome do PC ou texto livre). */
function deepEvent(report, origem) {
  const r = report && typeof report === 'object' ? report : {};
  const findings = (Array.isArray(r.findings) ? r.findings : []).slice(0, 120)
    .filter((f) => f && typeof f.id === 'string' && /^[a-z0-9-]{1,60}$/.test(f.id))
    .map((f) => ({ id: f.id, area: text(f.area, 30), severity: text(f.severity, 10), confidence: text(f.confidence, 10) }));
  const signals = [...new Set(findings.filter((f) => PROBLEM.has(f.severity)).map((f) => findingRule(f.id)?.signal).filter(Boolean))].sort();
  return { origem: origem === 'cortex' ? 'cortex' : 'pessoa', reportAt: finite(r.at) ? r.at : null, findings, signals };
}

/**
 * Registros 'relacao' que um evento de análise traz: a aresta nova (só se o mapa ainda não a tem) e um 'visto' em
 * cada ligação que o achado indica. Nunca 'experimento-*': ver não prova.
 */
function deepRelations(event, knownEdges, at) {
  const known = new Set((knownEdges || []).map((e) => e && e.id));
  const out = [];
  const seen = new Set();
  for (const f of (event && event.findings) || []) {
    if (!PROBLEM.has(f.severity)) continue;
    const rule = findingRule(f.id);
    if (!rule) continue;
    for (const [from, to, type, weight] of rule.edges || []) {
      const id = `${from}>${to}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const rec = { edgeId: id, kind: 'visto', at, origem: 'analise-profunda', achado: f.id };
      if (!known.has(id)) { rec.edge = { id, from, to, type, weight, origem: 'analise' }; known.add(id); }
      out.push(rec);
    }
    for (const id of rule.seen || []) {
      if (seen.has(id) || !known.has(id)) continue;
      seen.add(id);
      out.push({ edgeId: id, kind: 'visto', at, origem: 'analise-profunda', achado: f.id });
    }
  }
  return out;
}

/**
 * Lembrar um sinal da análise em cada lentidão: a análise mais recente antes do fim dela (até 30 dias antes) tinha o
 * sinal? null = nenhuma análise perto dessa lentidão.
 */
function lookDeep(signal, episode, analyses) {
  const before = (analyses || []).filter((a) => finite(a.at) && a.at <= episode.to + 5 * MIN && episode.to - a.at <= 30 * DAY);
  if (!before.length) return null;
  const last = before.reduce((x, y) => (y.at > x.at ? y : x));
  const sigs = (last.data && Array.isArray(last.data.signals)) ? last.data.signals : [];
  return { present: sigs.includes(signal), before: null };
}

/* ---------- Quem mais atrapalha, lentidões recentes e rotina ---------- */

const KIND_SYMPTOM = { cpu: 'cpu', memory: 'mem', thermal: 'temp', throttle: 'clock_queda' };

/** Programas que mais aparecem nas lentidões (fora os jogos): [{ name, events, minutes }], do maior para o menor. */
function ledger(slowdowns, isGame = () => false) {
  const by = new Map();
  for (const e of slowdowns || []) {
    const d = e && e.data;
    const name = d && text(d.culprit, 80);
    if (!name || isGame(name)) continue;
    const key = name.toLowerCase();
    const row = by.get(key) || { name, events: 0, minutes: 0 };
    row.events += 1;
    row.minutes += finite(d.minutes) ? d.minutes : finite(d.start) && finite(d.end) ? Math.round((d.end - d.start) / MIN) : 0;
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => b.minutes - a.minutes || b.events - a.events || a.name.localeCompare(b.name));
}

/** O nome que mais aparece entre os culpados de uma lista de episódios (ou null). */
function topCulprit(names) {
  const count = new Map();
  for (const n of names || []) { if (typeof n === 'string' && n) count.set(n, (count.get(n) || 0) + 1); }
  let best = null;
  for (const [name, c] of count) if (!best || c > best.c || (c === best.c && name < best.name)) best = { name, c };
  return best ? best.name : null;
}

/**
 * Grade da rotina: média por dia da semana (0 = domingo) e hora, de uma coluna dos minutos. Minutos dentro de uma
 * lentidão não entram (para a lentidão não virar "normal"). -> { grid[7][24] (null sem dado), counts, max, coverage }
 */
function habitGrid(rows, col, slowdowns = []) {
  const sum = Array.from({ length: 7 }, () => Array(24).fill(0));
  const n = Array.from({ length: 7 }, () => Array(24).fill(0));
  const windows = (slowdowns || []).map((e) => e && e.data).filter((d) => d && finite(d.start) && finite(d.end));
  const inside = (t) => windows.some((w) => t >= w.start && t <= w.end);
  for (const r of rows || []) {
    if (!r || !finite(r.t) || !finite(r[col])) continue;
    if (windows.length && inside(r.t)) continue;
    const d = new Date(r.t);
    sum[d.getDay()][d.getHours()] += r[col];
    n[d.getDay()][d.getHours()] += 1;
  }
  let max = 0; let filled = 0;
  const grid = sum.map((row, day) => row.map((s, hour) => {
    const c = n[day][hour];
    if (c < 3) return null; // menos de 3 minutos na hora: ainda não diz nada
    filled += 1;
    const v = s / c;
    if (v > max) max = v;
    return v;
  }));
  return { grid, counts: n, max, coverage: Math.round((filled / 168) * 100) };
}

const ROUTINE_COL = { cpu: 'cpu', mem: 'mem', temp: 'temp', temp_cpu: 'cpuTemp' };
/**
 * A rotina pela grade (quando há pouco histórico de lentidões): neste dia da semana e hora o sintoma costuma estar
 * alto? Compara a média dessa hora (das semanas anteriores, sem o dia da anomalia) com a média de todas as horas.
 * -> { observed: 'presente'|'ausente', significant } ou null (sem dado bastante: pelo menos 2 semanas na hora).
 */
function routineFromHabit(symptom, at, rows) {
  const col = ROUTINE_COL[symptom];
  if (!col || !finite(at)) return null;
  const day = new Date(at); day.setHours(0, 0, 0, 0);
  const past = (rows || []).filter((r) => r && finite(r.t) && finite(r[col]) && r.t < day.getTime());
  if (past.length < 60) return null;
  const when = new Date(at);
  const slot = past.filter((r) => { const d = new Date(r.t); return d.getDay() === when.getDay() && d.getHours() === when.getHours(); });
  const weeks = new Set(slot.map((r) => Math.floor((day.getTime() - r.t) / (7 * DAY))));
  if (slot.length < 6 || weeks.size < 2) return null;
  const mean = (list) => list.reduce((s, r) => s + r[col], 0) / list.length;
  const all = mean(past);
  const here = mean(slot);
  if (!(all > 0)) return null;
  const ratio = here / all;
  if (ratio >= 1.3) return { observed: 'presente', significant: weeks.size >= 3 && ratio >= 1.6 };
  if (ratio <= 1.05) return { observed: 'ausente', significant: weeks.size >= 3 && ratio <= 0.9 };
  return { observed: 'ausente', significant: false };
}

/* ---------- Análise rápida ---------- */

/** A análise rápida reduzida: as observações (categoria e gravidade) e os programas mais pesados agora. */
function quickEvent(input) {
  const d = input && typeof input === 'object' ? input : {};
  const insights = (Array.isArray(d.insights) ? d.insights : []).slice(0, 20).map((i) => ({ id: text(i && i.id, 60), category: text(i && i.category, 30), severity: text(i && i.severity, 10) })).filter((i) => i.id || i.category);
  const programs = (Array.isArray(d.programs) ? d.programs : []).slice(0, 8).map((p) => ({ name: text(p && p.name, 80), cpu: finite(p && p.cpu) ? Math.round(p.cpu * 10) / 10 : null, memPct: finite(p && p.memPct) ? Math.round(p.memPct * 10) / 10 : null })).filter((p) => p.name);
  const num = (v) => (finite(v) ? Math.round(v * 10) / 10 : null);
  return { insights, programs, cpu: num(d.cpu), mem: num(d.mem), cpuTemp: num(d.cpuTemp), clockRatio: num(d.clockRatio) };
}

/* ---------- Propostas (plano do otimizador) ---------- */

/** O plano do otimizador reduzido ao que a memória guarda: ids, títulos, categoria, método, risco e ajustes do lab. */
function planEvent(plan) {
  const steps = (plan && Array.isArray(plan.steps) ? plan.steps : []).slice(0, 120).filter((s) => s && typeof s.id === 'string').map((s) => ({
    id: s.id.slice(0, 80), title: text(s.title, 140), why: text(s.why, 300), category: text(s.category, 20), method: text(s.method, 12), risk: text(s.risk, 10) || 'baixo',
    evidence: text(s.evidence, 14), kind: text(s.kind, 20),
    knobs: s.change && Array.isArray(s.change.knobs) ? s.change.knobs.filter((k) => typeof k === 'string').slice(0, 40) : (Array.isArray(s.knobs) ? s.knobs.filter((k) => typeof k === 'string').slice(0, 40) : [])
  }));
  return { steps };
}

module.exports = { DEEP_SIGNALS, FINDINGS, KIND_SYMPTOM, deepEvent, deepRelations, lookDeep, ledger, topCulprit, habitGrid, routineFromHabit, quickEvent, planEvent };
