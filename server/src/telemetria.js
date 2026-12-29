/*
 * Telemetria agregada para o painel do criador: soma os pacotes diários anônimos em listas, médias e percentis.
 */
import { distributions } from './longo-prazo.js';
import { AGE_BANDS, DAY_METRICS, RAM_BANDS, SKY_FLAGS, SYSTEM_FLAGS, band, num } from './cruzar.js';

/** Ajustes contados como estão: campo do resumo → lista no painel. */
const SETTING_LISTS = [['effects', 'effects'], ['accent', 'accents'], ['skyDensity', 'skyDensity'], ['profile', 'profiles'], ['liveRate', 'liveRates']];
/** Listas que o painel mostra, na ordem da resposta. */
const TOP_LISTS = ['imunidade', 'imunidadeUrgente', 'limiter', 'sessionLimiter', 'updatedFrom', 'ageDays', 'ipcFails', 'events', 'featsEmpty', 'featsCrashed', 'sourceFails', 'versions', 'platforms', 'cpus', 'cpuModels', 'ram', 'cores', 'gpus', 'gpuModels', 'monitors', 'resolutions', 'refresh', 'scales', 'locales', 'channels', 'appFlags', 'sensors', 'effects', 'accents', 'skyDensity', 'skyFlags', 'profiles', 'liveRates', 'stores', 'views', 'viewTime', 'actions', 'ui', 'features'];

/** Contadores por lista (nome → chave → soma), mais o maior valor visto por chave. */
function createTally() {
  const maps = {};
  const mapOf = (name) => { maps[name] ??= new Map(); return maps[name]; };
  return {
    maps,
    count(name, key, n = 1) {
      if (key === null || key === undefined || key === '') return;
      const map = mapOf(name);
      map.set(String(key), (map.get(String(key)) || 0) + n);
    },
    max(name, key, value) {
      const map = mapOf(name);
      map.set(key, Math.max(map.get(key) || 0, value));
    }
  };
}

/** Lê cada resumo guardado (JSON); um resumo estragado vira vazio em vez de derrubar o painel. */
function parseTelemetryRows(rows) {
  return rows.map((row) => {
    let data = {};
    try { data = JSON.parse(row.data) || {}; } catch { data = {}; }
    return { ...row, data };
  });
}

/** Processador, memória, placa de vídeo e monitores de um PC. */
function tallyHardware(count, hw) {
  if (hw.cpuVendor) count('cpus', hw.cpuVendor);
  if (hw.cpuModel) count('cpuModels', hw.cpuModel);
  if (num(hw.ramGB) !== null) count('ram', band(hw.ramGB, RAM_BANDS));
  if (num(hw.cores) !== null) count('cores', `${hw.cores} threads`);
  if (hw.gpuVendor) count('gpus', hw.gpuVendor);
  for (const model of Array.isArray(hw.gpuModels) ? hw.gpuModels : []) count('gpuModels', model);
  const displays = Array.isArray(hw.displays) ? hw.displays : [];
  const plural = displays.length > 1 ? 'es' : '';
  if (displays.length) count('monitors', `${displays.length} monitor${plural}`);
  for (const display of displays) {
    if (num(display.w) && num(display.h)) count('resolutions', `${display.w}×${display.h}`);
    if (num(display.hz)) count('refresh', `${display.hz} Hz`);
    if (num(display.scale)) count('scales', `${Math.round(display.scale * 100)}%`);
  }
}

/** Sistema, sensores, ajustes do céu e da aparência, lojas e de qual versão o PC veio. */
function tallySetup(count, row) {
  const { data } = row;
  if (data.system?.locale) count('locales', data.system.locale);
  if (data.system?.channel) count('channels', data.system.channel);
  for (const flag of SYSTEM_FLAGS) if (data.system?.[flag] === true) count('appFlags', flag);
  const withTemp = data.sensors?.cpuTemp ? ' · com temperatura do processador' : '';
  if (data.sensors?.status) count('sensors', `${data.sensors.status}${withTemp}`);
  const set = data.settings || {};
  for (const [field, list] of SETTING_LISTS) if (set[field]) count(list, set[field]);
  for (const flag of SKY_FLAGS) if (set[flag] === true) count('skyFlags', flag);
  for (const [store, n] of Object.entries(data.library?.stores || {})) if (num(n)) count('stores', store, n);
  if (data.app?.previous) count('updatedFrom', `${data.app.previous} → ${row.version}`);
  if (num(data.app?.ageDays) !== null) count('ageDays', band(data.app.ageDays, AGE_BANDS));
}

/** Uso das telas e dos recursos, canais do app (falhas, chamadas, tempo e pico) e eventos de um resumo. */
function tallyUsage({ count, max }, data) {
  for (const [name, source] of [['views', data.usage?.views], ['viewTime', data.usage?.viewTime], ['actions', data.usage?.actions], ['ui', data.usage?.ui], ['features', data.features]]) {
    for (const [key, value] of Object.entries(source || {})) if (num(value) !== null) count(name, key, value);
  }
  // Diagnóstico: canais que falham e os mais lentos (média de ms ponderada pelas chamadas), quedas e travadas.
  for (const [channel, row] of Object.entries(data.diag?.ipc || {})) {
    if (num(row?.e)) count('ipcFails', channel, row.e);
    if (num(row?.n)) count('ipcCalls', channel, row.n);
    if (num(row?.n) && num(row?.ms)) count('ipcMsSum', channel, row.ms * row.n);
    if (num(row?.max)) max('ipcMax', channel, row.max);
  }
  for (const [event, n] of Object.entries(data.diag?.events || {})) if (num(n)) count('events', event, n);
}

/** Telas vazias ou que quebraram, fontes de dados (ok, falha e tempo) e o que limitou o PC. */
function tallyHealth(count, data) {
  for (const id of Array.isArray(data.feats?.empty) ? data.feats.empty : []) count('featsEmpty', id);
  for (const id of Array.isArray(data.feats?.crashed) ? data.feats.crashed : []) count('featsCrashed', id);
  for (const [name, row] of Object.entries(data.feats?.sources || {})) {
    if (num(row?.fail)) count('sourceFails', name, row.fail);
    if (num(row?.ok)) count('sourceOk', name, row.ok);
    if (num(row?.ms) && num(row?.ok) && num(row?.fail)) count('sourceMsSum', name, row.ms * (row.ok + row.fail));
  }
  // Minutos com carga por classe e o veredito das sessões de jogo.
  for (const [kind, n] of Object.entries(data.bottleneck?.limiter || {})) if (num(n)) count('limiter', kind, n);
  for (const [kind, n] of Object.entries(data.bottleneck?.sessionLimiter || {})) if (num(n)) count('sessionLimiter', kind, n);
}

/** Avisos da Imunidade: cada PC conta uma vez por área no período, pelo pior nível que teve. */
function tallyImmunity(count, parsed) {
  const pcs = new Map();
  for (const { install_id: pc, data } of parsed) {
    if (!data.imunidade) continue;
    if (!pcs.has(pc)) pcs.set(pc, new Map());
    const areas = pcs.get(pc);
    for (const [area, nivel] of Object.entries(data.imunidade.avisos || {})) if (num(nivel)) areas.set(area, Math.max(areas.get(area) || 0, nivel));
  }
  for (const areas of pcs.values()) {
    count('imunidade', areas.size ? 'com-aviso' : 'sem-aviso');
    for (const [area, nivel] of areas) {
      count('imunidade', area);
      if (nivel >= 2) count('imunidadeUrgente', area);
    }
  }
}

/** Valor da posição p (0–1) numa lista ordenada. */
const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
const round1 = (value) => Math.round(value * 10) / 10;

/** Mediana e p90 de cada número do dia. */
function dayNumbers(metrics) {
  return [...metrics].map(([label, values]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return { key: label, median: round1(percentile(sorted, 0.5)), p90: round1(percentile(sorted, 0.9)), n: sorted.length };
  });
}

/** Tempo médio por chave (soma de ms ÷ chamadas), os mais lentos primeiro. */
function slowest(maps, sumName, callNames) {
  return [...(maps[sumName] || new Map())].map(([key, total]) => {
    const calls = callNames.reduce((sum, name) => sum + (maps[name]?.get(key) || 0), 0);
    return { key, n: calls ? Math.round(total / calls) : 0 };
  }).sort((a, b) => b.n - a.n);
}

/**
 * Agregados para o painel: instalações ativas por dia, versões, sistemas, hardware, monitores, ajustes, uso das telas
 * e dos recursos, e os números do dia (mediana e p90 entre os resumos diários). Tudo vem de dados anônimos.
 */
export function aggregateTelemetry(rows) {
  const perDay = new Map();
  const latest = new Map();
  const parsed = parseTelemetryRows(rows);
  for (const row of parsed) {
    if (!perDay.has(row.day)) perDay.set(row.day, new Set());
    perDay.get(row.day).add(row.install_id);
    const previous = latest.get(row.install_id);
    if (!previous || previous.day <= row.day) latest.set(row.install_id, row);
  }
  const tally = createTally();
  const { count, maps } = tally;
  // Um voto por PC: o resumo mais recente de cada instalação.
  for (const row of latest.values()) {
    count('versions', row.version);
    count('platforms', row.platform);
    tallyHardware(count, row.data.hw || {});
    tallySetup(count, row);
  }
  tallyImmunity(count, parsed);
  // Somas de uso e números do dia: todos os resumos do período.
  const metrics = new Map();
  for (const { data } of parsed) {
    tallyUsage(tally, data);
    tallyHealth(count, data);
    for (const [label, , read] of DAY_METRICS) {
      const value = num(read(data));
      if (value === null) continue;
      if (!metrics.has(label)) metrics.set(label, []);
      metrics.get(label).push(value);
    }
  }
  const top = (name) => [...(maps[name] || new Map())].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n: round1(n) }));
  const ipcMax = [...(maps.ipcMax || new Map())].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n }));
  return {
    activeByDay: [...perDay].sort((a, b) => a[0].localeCompare(b[0])).map(([day, set]) => ({ day, n: set.size })),
    installs: latest.size,
    reports: parsed.length,
    numbers: dayNumbers(metrics),
    distribuicoes: distributions(parsed.map((row) => row.data)),
    ipcSlow: slowest(maps, 'ipcMsSum', ['ipcCalls']),
    ipcMax,
    sourceSlow: slowest(maps, 'sourceMsSum', ['sourceOk', 'sourceFails']),
    ...Object.fromEntries(TOP_LISTS.map((name) => [name, top(name)]))
  };
}
