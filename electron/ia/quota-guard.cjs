/*
 * Failover preditivo Zero-429 (A3-p1, fatia 17.5): ler a cota a cada resposta e desviar ANTES do 429.
 *
 *  - Cada resposta traz (às vezes) x-ratelimit-*: OpenRouter (limit/remaining/reset em ms), Groq (…-requests do dia e
 *    …-tokens do minuto, reset em "2m59.5s"), Mistral (…-tokens-minute). Guardamos a menor fração que sobra.
 *  - Abaixo de 15% da cota, o trabalho de FUNDO (Cortex pensando em repouso, perfilador) não usa aquele modelo/provedor:
 *    a folga fica para a Conversa, que a pessoa está olhando.
 *  - 429/402 do OpenRouter: error.metadata.limit_source diz de quem é o limite.
 *      openrouter_key_limit, openrouter_credits e os orçamentos -> quarentena da chave até a data que o erro traz
 *        (resets_at), no máximo até a próxima meia-noite UTC (nada de insistir);
 *      openrouter_in_flight_budget         -> pedidos demais ao mesmo tempo: espera um minuto;
 *      upstream_provider_shared_pool       -> o pool do provedor por trás do modelo: troca de modelo na hora.
 *  - Retry-After (Groq e outros) vira o tempo de quarentena do modelo.
 * A quarentena é gravada (com o roteamento), para reabrir o app não gastar uma pergunta à toa; a cota de minuto, não.
 */
const FOLGA = 0.15;
const DAY = 86400000;
const QUARENTENA = new Set(['openrouter_key_limit', 'openrouter_guardrail_budget', 'openrouter_workspace_budget', 'openrouter_credits', 'credits']);
/** Falta de crédito (o resto é limite que a pessoa pôs na chave ou na conta). */
const ehCredito = (fonte) => /credits$/.test(String(fonte || ''));
const UNIDADE = { h: 3600000, m: 60000, s: 1000, ms: 1 };

const nextUtcMidnight = (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };

function header(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const k = Object.keys(headers).find((x) => x.toLowerCase() === name);
  return k === undefined ? null : headers[k];
}
function headerNames(headers) {
  if (!headers) return [];
  if (typeof headers.keys === 'function') return [...headers.keys()].map((k) => k.toLowerCase());
  return Object.keys(headers).map((k) => k.toLowerCase());
}

/** "2m59.56s", "7.66s", "120ms", "1h2m" ou um número (s, ou ms de época quando é grande). -> ms a partir de agora, ou 0. */
function duracaoMs(valor, now) {
  const v = String(valor ?? '').trim();
  if (!v) return 0;
  if (/^\d+(\.\d+)?$/.test(v)) {
    const n = Number(v);
    if (n > 1e12) return Math.max(0, n - now); // época em ms (OpenRouter)
    if (n > 1e9) return Math.max(0, n * 1000 - now); // época em s
    return Math.round(n * 1000);
  }
  let total = 0;
  let achou = false;
  for (const m of v.matchAll(/(\d{1,15}(?:\.\d{1,20})?)(ms|h|m|s)/g)) {
    achou = true;
    total += Number(m[1]) * UNIDADE[m[2]];
  }
  return achou ? Math.round(total) : 0;
}

/**
 * A cota que sobrou, lida dos cabeçalhos. -> { frac, pares: [{ nome, resta, limite }], resetMs } | null
 * Junta cada x-ratelimit-limit<sufixo> com o x-ratelimit-remaining<sufixo> do mesmo sufixo.
 */
function lerCota(headers, now = Date.now()) {
  const nomes = headerNames(headers).filter((n) => n.startsWith('x-ratelimit-limit'));
  const pares = [];
  let resetMs = 0;
  for (const nome of nomes) {
    const sufixo = nome.slice('x-ratelimit-limit'.length);
    const limite = Number(header(headers, nome));
    const resta = Number(header(headers, `x-ratelimit-remaining${sufixo}`));
    if (!(limite > 0) || !Number.isFinite(resta)) continue;
    pares.push({ nome: sufixo.replace(/^-/, '') || 'pedidos', resta: Math.max(0, resta), limite });
    resetMs = Math.max(resetMs, duracaoMs(header(headers, `x-ratelimit-reset${sufixo}`), now));
  }
  if (!pares.length) return null;
  const frac = Math.min(...pares.map((p) => p.resta / p.limite));
  return { frac: Math.round(frac * 1000) / 1000, pares, resetMs };
}

/**
 * O que um erro do OpenRouter diz sobre de quem é o limite. -> { fonte, acao: 'quarentena'|'trocar', ate } | null
 */
function limitSource(body, now = Date.now()) {
  const meta = (body && body.error && body.error.metadata) || {};
  const fonte = String(meta.limit_source || '');
  if (!fonte) return null;
  if (QUARENTENA.has(fonte)) {
    const volta = Date.parse(meta.resets_at);
    return { fonte, acao: 'quarentena', ate: volta > now ? Math.min(volta, nextUtcMidnight(now)) : nextUtcMidnight(now) };
  }
  if (fonte === 'openrouter_in_flight_budget') return { fonte, acao: 'esperar', ate: now + 60000 };
  if (fonte === 'upstream_provider_shared_pool') return { fonte, acao: 'trocar', ate: 0 };
  return { fonte, acao: 'trocar', ate: 0 };
}

function createQuotaGuard({ now = Date.now, folga = FOLGA } = {}) {
  const cotas = new Map(); // chave -> { frac, ate, at }
  const quarentena = new Map(); // chave -> até quando
  const fontes = new Map(); // chave -> de quem é o limite (limit_source)
  const chaveDe = (provedor, modelo) => (modelo ? `${provedor}|${modelo}` : String(provedor));

  /** Depois de cada resposta (boa ou não): guarda a fração que sobra no modelo e no provedor. */
  function observar(provedor, modelo, headers) {
    const c = lerCota(headers, now());
    if (!c) return null;
    const reg = { frac: c.frac, ate: now() + (c.resetMs || 60000), at: now() };
    cotas.set(chaveDe(provedor, modelo), reg);
    cotas.set(chaveDe(provedor), reg);
    return c;
  }
  const vale = (reg) => reg && reg.ate > now();
  function fracDe(provedor, modelo) {
    const a = cotas.get(chaveDe(provedor, modelo));
    const b = cotas.get(chaveDe(provedor));
    const fr = [a, b].filter(vale).map((r) => r.frac);
    return fr.length ? Math.min(...fr) : null;
  }
  const emQuarentena = (provedor, modelo) => [chaveDe(provedor, modelo), chaveDe(provedor)].some((k) => (quarentena.get(k) || 0) > now());
  /** O trabalho de fundo pode usar? Não com menos de 15% da cota ou em quarentena. A Conversa só respeita a quarentena. */
  function pode(provedor, modelo, { fundo = false } = {}) {
    if (emQuarentena(provedor, modelo)) return false;
    if (!fundo) return true;
    const f = fracDe(provedor, modelo);
    return f === null || f >= folga;
  }
  /** Um erro: aplica limit_source e Retry-After. -> o que fazer ({ acao, ate, fonte }) ou null. */
  function falhou(provedor, modelo, { status, headers, body } = {}) {
    const ls = limitSource(body, now());
    if (ls && ls.acao === 'quarentena') { quarentena.set(chaveDe(provedor), ls.ate); fontes.set(chaveDe(provedor), ls.fonte); return ls; }
    if (ls) return ls;
    if (Number(status) === 402) {
      const ate = nextUtcMidnight(now());
      quarentena.set(chaveDe(provedor), ate);
      fontes.set(chaveDe(provedor), 'credits');
      return { fonte: 'credits', acao: 'quarentena', ate };
    }
    if (Number(status) === 429) {
      const espera = duracaoMs(header(headers, 'retry-after'), now());
      if (espera > 0) { const ate = now() + Math.min(DAY, espera); quarentena.set(chaveDe(provedor, modelo), ate); return { fonte: 'retry-after', acao: 'trocar', ate }; }
    }
    return null;
  }
  /** Por que a conta inteira está em quarentena agora. -> { ate, fonte } | null */
  function quarentenaDa(provedor) {
    const ate = quarentena.get(chaveDe(provedor)) || 0;
    return ate > now() ? { ate, fonte: fontes.get(chaveDe(provedor)) || null } : null;
  }
  /** Chave nova, ou a pessoa pediu um teste: a conta sai da quarentena. */
  function liberar(provedor) {
    for (const k of [...quarentena.keys()]) if (k === String(provedor) || k.startsWith(`${provedor}|`)) quarentena.delete(k);
  }
  const snapshot = () => Object.fromEntries([...quarentena].filter(([, ate]) => ate > now()).map(([k, ate]) => [k, { ate, fonte: fontes.get(k) || null }]));
  function carregar(obj) {
    for (const [k, q] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
      const ate = Math.min(Number(q && q.ate) || 0, now() + DAY);
      if (ate > now()) { quarentena.set(k, ate); if (typeof q.fonte === 'string') fontes.set(k, q.fonte); }
    }
  }
  function estado() {
    const out = {};
    for (const [k, r] of cotas) if (vale(r) && k.includes('|')) out[k] = { frac: r.frac };
    for (const [k, ate] of quarentena) if (ate > now()) out[k] = { ...(out[k] || {}), quarentenaAte: ate };
    return out;
  }
  return { observar, pode, falhou, fracDe, emQuarentena, quarentenaDa, liberar, snapshot, carregar, estado };
}

module.exports = { createQuotaGuard, ehCredito, lerCota, limitSource, duracaoMs, FOLGA };
