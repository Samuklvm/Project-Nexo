/* O corte do resumo do dia: o que passa do limite do servidor sai do menos para o mais importante. */
'use strict';

/**
 * Faz o resumo do dia caber no limite do servidor (TELEMETRY_BUDGET bytes). Corta do menos para o mais importante:
 * listas longas primeiro, depois partes inteiras de diagnóstico. Devolve o que cortou (vai para o registro se falhar).
 */
const TELEMETRY_BUDGET = 30000;
function fitTelemetry(input, budget = TELEMETRY_BUDGET) {
  const data = JSON.parse(JSON.stringify(input || {}));
  const bytes = () => Buffer.byteLength(JSON.stringify(data), 'utf8');
  const trimmed = [];
  const topN = (map, n) => (map && typeof map === 'object' ? Object.fromEntries(Object.entries(map).sort((a, b) => (Number(b[1]?.n ?? b[1]) || 0) - (Number(a[1]?.n ?? a[1]) || 0)).slice(0, n)) : map);
  const steps = [
    ['diag.ipc', () => { if (data.diag?.ipc) data.diag.ipc = topN(data.diag.ipc, 20); }],
    ['feats.listas', () => { if (data.feats) { data.feats.empty = (data.feats.empty || []).slice(0, 15); data.feats.crashed = (data.feats.crashed || []).slice(0, 15); } }],
    ['usage.actions', () => { if (data.usage?.actions) data.usage.actions = topN(data.usage.actions, 15); }],
    ['feats.sources', () => { if (data.feats?.sources) data.feats.sources = topN(data.feats.sources, 15); }],
    ['features', () => { if (data.features) data.features = topN(data.features, 15); }],
    ['diag', () => { delete data.diag; }],
    ['feats', () => { delete data.feats; }],
    ['library', () => { delete data.library; }],
    ['usage', () => { if (data.usage) data.usage = { views: data.usage.views }; }]
  ];
  for (const [name, step] of steps) {
    if (bytes() <= budget) break;
    step();
    trimmed.push(name);
  }
  return { data, bytes: bytes(), trimmed };
}

module.exports = { fitTelemetry, TELEMETRY_BUDGET };
