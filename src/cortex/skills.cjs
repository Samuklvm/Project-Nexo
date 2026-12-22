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
 *  - "sua rotina na semana": a grade dia × hora dos minutos guardados (blocos de 15 min agregados no SQL), e a rotina
 *    como evidência quando há pouco histórico de lentidões: o sintoma costuma estar alto neste horário da semana?;
 *  - visões da página (lentidões recentes, quem mais atrapalha, rotina, o que aprendeu) a partir da memória eterna;
 *  - propostas: os itens do plano do otimizador com a evidência que o Cortex tem deles neste PC.
 */
'use strict';

const { t } = require('../i18n.js');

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
  const signals = [...new Set(findings.filter((f) => PROBLEM.has(f.severity)).map((f) => findingRule(f.id)?.signal).filter(Boolean))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); // mesma ordem do sort() padrão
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

/*
 * Blocos de minutos: a rotina e a grade da semana leem a memória agregada (memory.minuteBuckets, GROUP BY no SQL) em
 * blocos de BUCKET_MS = 15 min, em vez de 40 mil linhas na thread principal. Todo fuso real é múltiplo de 15 min, então
 * cada bloco cai inteiro numa hora local. Bloco: { t (início), n: { coluna: minutos }, s: { coluna: soma } }.
 */
const BUCKET_MS = 15 * MIN;
const BUCKET_COLS = ['cpu', 'mem', 'temp', 'cpuTemp'];
/** Os mesmos blocos a partir de minutos soltos (testes, e os minutos de lentidão que saem da média). */
function bucketsOf(rows, bucketMs = BUCKET_MS) {
  const by = new Map();
  for (const r of rows || []) {
    if (!r || !finite(r.t)) continue;
    const k = Math.floor(r.t / bucketMs);
    let bk = by.get(k);
    if (!bk) { bk = { t: k * bucketMs, n: {}, s: {} }; for (const c of BUCKET_COLS) { bk.n[c] = 0; bk.s[c] = null; } by.set(k, bk); }
    for (const c of BUCKET_COLS) if (finite(r[c])) { bk.n[c] += 1; bk.s[c] = (bk.s[c] || 0) + r[c]; }
  }
  return [...by.values()].sort((x, y) => x.t - y.t);
}
/** Tira dos blocos os minutos dados (os de dentro de uma lentidão, para ela não virar "normal"). */
function withoutRows(buckets, rows, bucketMs = BUCKET_MS) {
  const out = new Map((buckets || []).map((bk) => [Math.floor(bk.t / bucketMs), { t: bk.t, n: { ...bk.n }, s: { ...bk.s } }]));
  for (const r of rows || []) {
    const bk = r && finite(r.t) ? out.get(Math.floor(r.t / bucketMs)) : null;
    if (!bk) continue;
    for (const c of BUCKET_COLS) if (finite(r[c]) && bk.n[c] > 0) { bk.n[c] -= 1; bk.s[c] -= r[c]; }
  }
  return [...out.values()];
}

/** Grade da rotina: média por dia da semana (0 = domingo) e hora, de uma coluna. -> { grid[7][24] (null sem dado), counts, max, coverage } */
function habitGrid(buckets, col) {
  const sum = Array.from({ length: 7 }, () => Array(24).fill(0));
  const n = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const bk of buckets || []) {
    const c = bk && bk.n ? bk.n[col] : 0;
    if (!(c > 0) || !finite(bk.s[col])) continue;
    const d = new Date(bk.t);
    sum[d.getDay()][d.getHours()] += bk.s[col];
    n[d.getDay()][d.getHours()] += c;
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
function routineFromHabit(symptom, at, buckets) {
  const col = ROUTINE_COL[symptom];
  if (!col || !finite(at)) return null;
  const day = new Date(at); day.setHours(0, 0, 0, 0);
  const past = (buckets || []).filter((bk) => bk && finite(bk.t) && bk.n && bk.n[col] > 0 && finite(bk.s[col]) && bk.t < day.getTime());
  const minutes = (list) => list.reduce((acc, bk) => acc + bk.n[col], 0);
  if (minutes(past) < 60) return null;
  const when = new Date(at);
  const slot = past.filter((bk) => { const d = new Date(bk.t); return d.getDay() === when.getDay() && d.getHours() === when.getHours(); });
  const weeks = new Set(slot.map((bk) => Math.floor((day.getTime() - bk.t) / (7 * DAY))));
  if (minutes(slot) < 6 || weeks.size < 2) return null;
  const mean = (list) => list.reduce((acc, bk) => acc + bk.s[col], 0) / minutes(list);
  const all = mean(past);
  const here = mean(slot);
  if (!(all > 0)) return null;
  const ratio = here / all;
  if (ratio >= 1.3) return { observed: 'presente', significant: weeks.size >= 3 && ratio >= 1.6 };
  if (ratio <= 1.05) return { observed: 'ausente', significant: weeks.size >= 3 && ratio <= 0.9 };
  return { observed: 'ausente', significant: false };
}

/* ---------- Calor durante a verificação do Cortex ---------- */

/*
 * 80 °C é só a trava para COMEÇAR (a mesma do laboratório). No meio da verificação, a etapa de carga existe para ver
 * calor e queda de clock, e hardware trabalhando normal passa disso. Lá só corta o que não é normal, e só se durar
 * HEAT_SUSTAIN_MS (15 s; um pico não corta):
 *  - placa de vídeo: o NÚCLEO a 95 °C ou mais. O ponto quente ("Hot Spot") e a junção da memória ("Memory Junction",
 *    GDDR6X) trabalham normalmente entre 95 e 105 °C (limite de projeto ~110 °C): eles só cortam a 110 °C ou mais;
 *  - processador: estar NO Tj máx. é normal (Ryzen 7000/9000 vão a 95 °C, Intel 13ª/14ª a 100 °C de propósito). Corta
 *    acima dele (Tj máx. + 1), ou no Tj máx. com o clock abaixo da metade da base (emergência de calor). Tj máx.: o do
 *    sensor; senão a tabela do modelo (cpuTjMax); senão 100 °C.
 */
const GPU_CORE_SAFE_C = 95;
const GPU_HOT_SAFE_C = 110;
const CPU_DEFAULT_TJ = 100;
const CLOCK_COLLAPSE = 0.5; // clock abaixo da metade da base, no Tj máx.: emergência
const HEAT_SUSTAIN_MS = 15000;
const LIMIT_NAME = /t\s*j\s*max|distance|warning|critical|limit|threshold|shutdown/i;
const GPU_HOT_NAME = /hot\s*spot|junction|memory/i;
/** Tj máx. pelo nome do processador, só para os que trabalham no limite por projeto (sem o modelo na lista: null). */
function cpuTjMax(model) {
  const name = String(model || '');
  // Ryzen 7000 e 9000 de desktop (sufixo X, X3D ou nenhum): 95 °C. Os de notebook (H, HS, HX, U) ficam no padrão de 100.
  const ryzen = name.match(/\bRyzen\b.*?\b[79]\d{3}([A-Z0-9]*)\b/i);
  if (ryzen) return /^(H|U)/i.test(ryzen[1]) ? null : 95;
  if (/\bi[3579]-1[34]\d{3}/i.test(name)) return 100; // Intel Core 13ª e 14ª geração
  return null;
}
/** { cpu, cpuTjMax, cpuClock, gpu (núcleo), gpuHot (ponto quente / junção da memória) } de uma leitura do LibreHardwareMonitor. */
function heatOf(snapshot) {
  const devices = snapshot && Array.isArray(snapshot.devices) ? snapshot.devices : [];
  const sensorsOf = (re) => devices.filter((d) => d && re.test(String(d.type))).flatMap((d) => d.sensors || []).filter((x) => x && finite(x.value));
  const temps = (list) => list.filter((x) => x.type === 'Temperature' && !LIMIT_NAME.test(String(x.name || '')) && x.value > 5 && x.value < 125);
  const maxOf = (list) => (list.length ? Math.max(...list.map((x) => x.value)) : null);
  const cpuAll = sensorsOf(/cpu/i);
  const tj = cpuAll.find((x) => x.type === 'Temperature' && /t\s*j\s*max/i.test(String(x.name || '')) && !/distance/i.test(String(x.name || '')) && x.value > 40 && x.value < 130);
  const clocks = cpuAll.filter((x) => x.type === 'Clock' && /core #?\d+|p-core|e-core/i.test(String(x.name || '')) && x.value > 100).map((x) => x.value);
  const gpuTemps = temps(sensorsOf(/^gpu/i));
  const hot = gpuTemps.filter((x) => GPU_HOT_NAME.test(String(x.name || '')));
  const rest = gpuTemps.filter((x) => !GPU_HOT_NAME.test(String(x.name || '')));
  const core = rest.filter((x) => /(?:core)|(?:gpu$)/i.test(String(x.name || '')));
  return { cpu: maxOf(temps(cpuAll)), cpuTjMax: tj ? tj.value : null, cpuClock: clocks.length ? Math.round(clocks.reduce((a, v) => a + v, 0) / clocks.length) : null,
    gpu: maxOf(core.length ? core : rest), gpuHot: maxOf(hot) };
}
/**
 * O calor desta leitura passa do que é normal? (a vigia ainda exige HEAT_SUSTAIN_MS). h também pode trazer cpuModel e
 * baseMHz (clock de base). -> null | { kind: 'gpu' | 'gpuHot' | 'cpu' | 'cpu-clock', tempC, limit, clockMHz? }
 */
function heatCut(h) {
  if (!h || typeof h !== 'object') return null;
  const t = (v) => Math.round(v);
  if (finite(h.gpu) && h.gpu >= GPU_CORE_SAFE_C) return { kind: 'gpu', tempC: t(h.gpu), limit: GPU_CORE_SAFE_C };
  if (finite(h.gpuHot) && h.gpuHot >= GPU_HOT_SAFE_C) return { kind: 'gpuHot', tempC: t(h.gpuHot), limit: GPU_HOT_SAFE_C };
  if (finite(h.cpu)) {
    const tj = finite(h.cpuTjMax) && h.cpuTjMax > 40 ? h.cpuTjMax : cpuTjMax(h.cpuModel) ?? CPU_DEFAULT_TJ;
    if (h.cpu >= tj + 1) return { kind: 'cpu', tempC: t(h.cpu), limit: tj };
    if (h.cpu >= tj && finite(h.cpuClock) && finite(h.baseMHz) && h.baseMHz > 0 && h.cpuClock < h.baseMHz * CLOCK_COLLAPSE) return { kind: 'cpu-clock', tempC: t(h.cpu), limit: tj, clockMHz: t(h.cpuClock) };
  }
  return null;
}
/** A frase da parada por calor: honesta, sem soar como defeito (a verificação volta amanhã). */
function heatText(cut) {
  const { tempC, limit, clockMHz } = cut;
  if (cut.kind === 'gpu') return t('cortex.calor.gpu', { tempC, limit });
  if (cut.kind === 'gpuHot') return t('cortex.calor.gpuHot', { tempC, limit });
  if (cut.kind === 'cpu-clock') return t('cortex.calor.cpuClock', { limit, clockMHz });
  return t('cortex.calor.cpu', { tempC, limit });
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

/**
 * O texto do plano sem nome de jogo, de executável nem de placa de rede (o plano fica para sempre na memória): o jogo
 * vira "o seu jogo", o executável "executável do jogo" e a placa de rede (step.placa) sai das dicas de rede.
 */
// Nomes de jogo que também são palavras comuns no texto do plano: só saem do começo do título ("Nome: …").
const COMMON = new Set(['rede', 'jogo', 'jogos', 'game', 'control', 'windows', 'sistema', 'disco', 'memória', 'memoria', 'energia', 'início', 'inicio', 'placa', 'vídeo', 'video', 'plano', 'prioridade', 'processador']);
const escapeRe = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Troca o nome só como palavra inteira (letra ou número dos dois lados não conta). */
const swapToken = (text, name, by) => text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, 'gu'), by);
function scrub(value, game, { title = false, placa = '' } = {}) {
  if (typeof value !== 'string') return value;
  let out = value;
  const exe = game && typeof game.exeName === 'string' ? game.exeName.trim() : '';
  const name = game && typeof game.name === 'string' ? game.name.trim() : '';
  if (exe.length >= 4) out = swapToken(out, exe, t('cortex.plano.executavelDoJogo'));
  // o título do otimizador ("Nome: …"; em chinês e japonês os dois-pontos são outros)
  const depois = name && title && out.startsWith(name) ? /^\s?[:：]\s?/.exec(out.slice(name.length)) : null;
  if (depois) out = t('cortex.plano.tituloDoJogo', { resto: out.slice(name.length + depois[0].length) });
  if (name.length >= 4 && !COMMON.has(name.toLowerCase())) out = swapToken(out, name, t('cortex.plano.oSeuJogo'));
  if (placa) out = out.replaceAll(t('cortex.plano.placa', { name: placa }), '').replaceAll(placa, '').trimEnd();
  { // plano de versão antiga: tira o " Placa: …" da última linha (com os espaços antes) sem regex com retrocesso
    const at = out.indexOf('Placa: ', out.lastIndexOf('\n') + 1);
    if (at >= 0) out = out.slice(0, at).trimEnd();
  }
  return out.charAt(0).toUpperCase() + out.slice(1);
}
/** O plano do otimizador reduzido ao que a memória guarda: ids, títulos, categoria, método, risco e ajustes do lab. */
function planEvent(plan) {
  const game = plan && plan.game && typeof plan.game === 'object' ? plan.game : null;
  const steps = (plan && Array.isArray(plan.steps) ? plan.steps : []).slice(0, 120).filter((s) => s && typeof s.id === 'string').map((s) => ({
    id: s.id.slice(0, 80), title: text(scrub(s.title, game, { title: true }), 140), why: text(scrub(s.why, game, { placa: typeof s.placa === 'string' ? s.placa.trim() : '' }), 300), category: text(s.category, 20), method: text(s.method, 12), risk: text(s.risk, 10) || 'baixo',
    evidence: text(s.evidence, 14), kind: text(s.kind, 20),
    knobs: s.change && Array.isArray(s.change.knobs) ? s.change.knobs.filter((k) => typeof k === 'string').slice(0, 40) : (Array.isArray(s.knobs) ? s.knobs.filter((k) => typeof k === 'string').slice(0, 40) : [])
  }));
  return { steps };
}

module.exports = { DEEP_SIGNALS, FINDINGS, KIND_SYMPTOM, BUCKET_MS, HEAT_SUSTAIN_MS, cpuTjMax, heatOf, heatCut, heatText, deepEvent, deepRelations, lookDeep, ledger, topCulprit, bucketsOf, withoutRows, habitGrid, routineFromHabit, quickEvent, planEvent };
