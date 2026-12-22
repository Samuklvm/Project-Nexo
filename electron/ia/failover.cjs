/*
 * Blindagem contra as armadilhas das APIs grátis (item 39, fatia 17.5). Recebe a falha já classificada
 * (src/ia/models.js e src/ia/providers) e acerta o que a fila faz com ela:
 *
 *  - Nunca repetir às cegas o mesmo modelo (retrySame sempre false): repetir queima a cota do dia.
 *  - 402 e 403: nada de tentar de novo nesse provedor; 402 vira "sem crédito" até a meia-noite UTC. Com limit_source, o
 *    403 é um limite de gasto (a chave está boa); com flagged_input, é a moderação daquele modelo: outro modelo tenta.
 *  - 429 da plataforma (a cota da sua conta/chave) é diferente do 429 do pool compartilhado do provedor por trás
 *    (upstream): o primeiro para o provedor; o segundo só troca de modelo, na hora. O limit_source do OpenRouter manda.
 *  - Esperas (Retry-After, o RetryInfo do Gemini no corpo) ganham jitter de até 20% + 1 s, para vários Nexos não
 *    voltarem todos no mesmo segundo.
 *  - Sem status (ReadTimeout, conexão cortada, 5xx sem corpo; LiteLLM #27967): é "ocupado", troca de modelo.
 */
const { ehCredito, limitSource } = require('./quota-guard.cjs');

const nextUtcMidnight = (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };

/** Espera com jitter (só quando há espera). */
function comJitter(ms, random = Math.random) {
  if (!(ms > 0)) return 0;
  return Math.round(ms * (1 + 0.2 * random()) + 1000 * random());
}

/**
 * refinar(falha, { status, body, timeout }, { plataforma: 'openrouter'|id, now, random }) -> falha ajustada
 * Campos a mais: retrySame (sempre false), limitSource, upstream, semStatus, quarentenaAte.
 */
function refinar(falha, entrada = {}, { plataforma = 'openrouter', now = Date.now(), random = Math.random } = {}) {
  const f = { ...falha, retrySame: false };
  const st = Number(entrada.status) || 0;
  if (entrada.timeout || st === 0) return { ...f, kind: f.kind === 'chave' ? f.kind : 'ocupado', retryOther: true, stop: false, semStatus: true, waitMs: 0 };
  const ls = limitSource(entrada.body, now);
  if (ls && ls.acao === 'quarentena') return { ...f, kind: ehCredito(ls.fonte) ? 'sem-credito' : 'cota-diaria', stop: true, retryOther: false, limitSource: ls.fonte, quarentenaAte: ls.ate, waitMs: ls.ate - now };
  if (ls && ls.acao === 'esperar') return { ...f, kind: 'por-minuto', stop: true, retryOther: false, limitSource: ls.fonte, waitMs: ls.ate - now };
  if (st === 402) return { ...f, kind: 'sem-credito', retryOther: plataforma !== 'openrouter', stop: true, quarentenaAte: nextUtcMidnight(now), waitMs: 0 };
  const meta = (entrada.body && entrada.body.error && entrada.body.error.metadata) || {};
  if (st === 403 && (meta.flagged_input || Array.isArray(meta.reasons))) return { ...f, kind: 'ocupado', retryOther: true, stop: false, waitMs: 0 };
  if (st === 403) return { ...f, kind: 'chave', retryOther: false, stop: true, waitMs: 0 };
  if (st === 429 && ls) return { ...f, kind: 'ocupado', stop: false, retryOther: true, upstream: true, limitSource: ls.fonte, waitMs: 0 };
  if (st === 429 && f.kind === 'ocupado') return { ...f, upstream: true, waitMs: 0 };
  if (f.waitMs > 0) return { ...f, waitMs: comJitter(f.waitMs, random) };
  return f;
}

module.exports = { refinar, comJitter };
