/*
 * IA na nuvem — provedores grátis além do OpenRouter (fase 2, item 5: um provedor por vez). A parte pura: o endereço,
 * o formato da chave, quais modelos do provedor servem para conversar (e em que ordem) e como ler uma falha. Sem rede.
 *
 * Fila do plano (Provedores IA, "retomada cirúrgica"): os grátis do OpenRouter primeiro; se estiverem ocupados ou a cota
 * acabar, o próximo provedor saudável, continuando da mesma frase se o anterior caiu no meio. A ordem é a do plano:
 * Groq → NVIDIA NIM → os que usam o que é enviado para treinar (Google AI Studio fora da UE/Reino Unido/EEE e o plano
 * Experiment da Mistral) por último. O anel sem treino (OpenRouter, Groq, NVIDIA) vem primeiro.
 *
 * Groq (conferido na documentação em 08/12/2026): API compatível com a da OpenAI em api.groq.com/openai/v1, chave
 * "gsk_…" criada no console (sem cartão). O limite grátis é POR MODELO (pedidos por minuto e por dia), então um modelo
 * no limite não impede o próximo. retry-after (segundos) só vem no 429; x-ratelimit-*-requests é o do dia. Por
 * padrão, o Groq não guarda o que é enviado nas respostas (só registros de problema/abuso, até 30 dias).
 *
 * NVIDIA NIM (conferido em 09/12/2026): integrate.api.nvidia.com/v1, compatível com a OpenAI, chave "nvapi-…" criada em
 * build.nvidia.com (sem cartão). O limite grátis é da CONTA (~40 pedidos por minuto somando todos os modelos): um 429
 * pausa o provedor inteiro, não só o modelo. Sem treino com o que é enviado.
 *
 * Google AI Studio / Gemini (conferido em 09/12/2026): a camada compatível com a OpenAI em
 * generativelanguage.googleapis.com/v1beta/openai, chave "AIza…" (Authorization: Bearer). O limite grátis é por modelo
 * e o do dia volta à meia-noite do Pacífico. O 429 do Gemini NÃO traz Retry-After: o tempo vem (às vezes) no corpo, em
 * RetryInfo.retryDelay ("37s") ou no texto ("Please retry in 37.2s"); sem nada disso, espera 1 min. No grátis, fora da
 * UE/Reino Unido/EEE, o Google pode usar o que é enviado para melhorar os produtos (por isso vai no fim da fila).
 *
 * Mistral (conferido em 09/12/2026): api.mistral.ai/v1, compatível com a OpenAI. O plano grátis (Experiment) pede
 * número de telefone e aceita que o uso treine os modelos da Mistral; limites por espaço de trabalho (1 pedido/s e uma
 * cota de tokens por mês). Um 429 pausa o provedor.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./models.js'));
  else root.NexoIaProviders = factory(root.NexoIaModels);
})(typeof self !== 'undefined' ? self : this, function (Models) {
  const GROQ = Object.freeze({
    id: 'groq',
    name: 'Groq',
    api: 'https://api.groq.com/openai/v1',
    keyRe: /^gsk_[A-Za-z0-9]{20,200}$/,
    keyHint: 'começa com “gsk_”',
    keysUrl: 'https://console.groq.com/keys',
    trains: false,
    limitScope: 'modelo',
    tries: 2
  });
  const NVIDIA = Object.freeze({
    id: 'nvidia',
    name: 'NVIDIA NIM',
    api: 'https://integrate.api.nvidia.com/v1',
    keyRe: /^nvapi-[A-Za-z0-9_-]{20,200}$/,
    keyHint: 'começa com “nvapi-”',
    keysUrl: 'https://build.nvidia.com/settings/api-keys',
    trains: false,
    limitScope: 'provedor',
    tries: 2
  });
  const GEMINI = Object.freeze({
    id: 'gemini',
    name: 'Google AI Studio',
    api: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyRe: /^AIza[A-Za-z0-9_-]{30,60}$/,
    keyHint: 'começa com “AIza”',
    keysUrl: 'https://aistudio.google.com/apikey',
    trains: true,
    limitScope: 'modelo',
    tries: 2
  });
  const MISTRAL = Object.freeze({
    id: 'mistral',
    name: 'Mistral',
    api: 'https://api.mistral.ai/v1',
    keyRe: /^[A-Za-z0-9]{32}$/,
    keyHint: '32 letras e números',
    keysUrl: 'https://console.mistral.ai/api-keys',
    trains: true,
    limitScope: 'provedor',
    tries: 1
  });
  /** A fila depois do OpenRouter, na ordem do plano. */
  const QUEUE = Object.freeze([GROQ, NVIDIA, GEMINI, MISTRAL]);
  const byId = (id) => QUEUE.find((p) => p.id === id) || null;

  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  // ---------- Groq ----------

  // Modelos do Groq que não são de conversa: voz, transcrição, guardas de segurança e os "compound" (que buscam na web
  // por conta própria: o texto do Cortex não sai para buscadores).
  const NOT_CHAT = /whisper|orpheus|playai|tts|guard|safeguard|compound|distil-whisper/i;

  /** Os modelos de conversa do Groq, do melhor para o pior: [{ id, name, context, reasons }]. */
  function rankGroq(models) {
    return (Array.isArray(models) ? models : [])
      .filter((m) => m && typeof m.id === 'string' && m.id && m.active !== false && !NOT_CHAT.test(m.id))
      .map((m) => {
        const size = Models.sizeB({ id: m.id });
        const context = Number(m.context_window) || 0;
        const reasons = [];
        if (size) reasons.push(`${String(size).replace('.', ',')} bilhões de parâmetros`);
        if (context >= 8000) reasons.push(`contexto de ${Math.round(context / 1000)} mil tokens`);
        reasons.push('muito rápido (hardware próprio do Groq)');
        return { id: m.id, name: m.id, size, context, reasons };
      })
      .sort((a, b) => b.size - a.size || b.context - a.context || cmp(a.id, b.id))
      .map(({ size, ...m }) => m);
  }

  // ---------- NVIDIA NIM ----------

  // O catálogo da NVIDIA mistura conversa com embeddings, reranqueadores, visão, fala, guardas e modelos de ciência.
  // Entram só os de conversa: os "instruct"/"chat" e as famílias de conversa conhecidas.
  const NV_CHAT = /instruct|chat|nemotron|gpt-oss|deepseek|qwen3|kimi|glm-4|minimax|mistral-(?:large|medium|small)/i;
  const NV_NOT = /embed|rerank|retriev|guard|safety|reward|vision|vlm|-vl\b|-vl-|nano-vl|clip|parse|ocr|audio|asr|tts|riva|translat|code|coder|starcoder|deplot|kosmos|neva|fuyu|paligemma|cosmos|content-safety|topic-control|jailbreak|pii|math|chatqa|nemoretriever|bge|e5-/i;
  const NV_UNKNOWN_SIZE = 50; // família grande sem o tamanho no nome (DeepSeek, Kimi, GLM): no meio da lista

  function rankNvidia(models) {
    return (Array.isArray(models) ? models : [])
      .filter((m) => m && typeof m.id === 'string' && m.id && NV_CHAT.test(m.id) && !NV_NOT.test(m.id))
      .map((m) => {
        const size = Models.sizeB({ id: m.id });
        const reasons = [];
        if (size) reasons.push(`${String(size).replace('.', ',')} bilhões de parâmetros`);
        reasons.push('roda nos servidores da NVIDIA');
        reasons.push('a NVIDIA não treina com o que você manda');
        return { id: m.id, name: m.id, size: size || NV_UNKNOWN_SIZE, reasons };
      })
      .sort((a, b) => b.size - a.size || cmp(a.id, b.id))
      .map(({ size, ...m }) => m);
  }

  // ---------- Google AI Studio (Gemini) ----------

  const GEM_NOT = /embed|image|imagen|tts|audio|live|veo|aqa|learnlm|computer-use|robotics|banana|lyria/i;

  function rankGemini(models) {
    const seen = new Set();
    return (Array.isArray(models) ? models : [])
      .map((m) => (m && typeof m.id === 'string' ? m.id.replace(/^models\//, '') : ''))
      .filter((id) => id && /^(?:gemini|gemma)-/i.test(id) && !GEM_NOT.test(id) && !seen.has(id) && seen.add(id))
      .map((id) => {
        const reasons = [];
        let score;
        if (/^gemma-/i.test(id)) {
          const size = Models.sizeB({ id });
          score = size / 10; // o Gemma (aberto) fica depois de qualquer Gemini
          if (size) reasons.push(`${String(size).replace('.', ',')} bilhões de parâmetros`);
          reasons.push('modelo aberto do Google');
        } else {
          const v = Number((id.match(/^gemini-(\d+(?:\.\d+)?)/i) || [])[1]) || 0;
          const tier = /flash-lite/i.test(id) ? 1 : /flash/i.test(id) ? 3 : /pro/i.test(id) ? 2 : 0;
          score = v * 10 + tier - (/preview|exp/i.test(id) ? 2 : 0);
          reasons.push(tier === 3 ? 'rápido e com cota grátis maior (Flash)' : tier === 2 ? 'o mais capaz do Google (cota grátis pequena)' : 'leve e rápido');
          reasons.push('contexto de até 1 milhão de tokens');
        }
        return { id, name: id, score, reasons };
      })
      .sort((a, b) => b.score - a.score || cmp(a.id, b.id))
      .map(({ score, ...m }) => m);
  }

  // ---------- Mistral ----------

  const MI_NOT = /embed|ocr|moderation|transcribe|voxtral|codestral|devstral|-tts/i;
  const miTier = (id) => (/large/i.test(id) ? 5 : /medium/i.test(id) ? 4 : /magistral/i.test(id) ? 3.5 : /small/i.test(id) ? 3 : /nemo/i.test(id) ? 2 : /ministral/i.test(id) ? 1.5 : /pixtral/i.test(id) ? 1 : 0.5);

  function rankMistral(models) {
    const list = (Array.isArray(models) ? models : [])
      .filter((m) => m && typeof m.id === 'string' && m.id && !MI_NOT.test(m.id) && !(m.capabilities && m.capabilities.completion_chat === false) && !m.deprecation);
    // Uma entrada por família: o apelido "-latest" quando existe (ele acompanha a versão nova sozinho).
    const family = (id) => id.replace(/-(?:latest|\d{4})$/i, '');
    const pick = new Map();
    for (const m of list) {
      const f = family(m.id);
      const cur = pick.get(f);
      if (!cur || /-latest$/i.test(m.id) || (!/-latest$/i.test(cur.id) && m.id > cur.id)) pick.set(f, m);
    }
    return [...pick.values()]
      .map((m) => {
        const context = Number(m.max_context_length) || 0;
        const reasons = [];
        if (context >= 8000) reasons.push(`contexto de ${Math.round(context / 1000)} mil tokens`);
        if (m.capabilities && m.capabilities.function_calling) reasons.push('usa ferramentas');
        reasons.push('modelo europeu da Mistral');
        return { id: m.id, name: m.id, tier: miTier(m.id), context, reasons };
      })
      .sort((a, b) => b.tier - a.tier || b.context - a.context || cmp(a.id, b.id))
      .map(({ tier, ...m }) => m);
  }

  const RANKERS = { groq: rankGroq, nvidia: rankNvidia, gemini: rankGemini, mistral: rankMistral };
  /** Os modelos de conversa de um provedor, do melhor para o pior. */
  function rank(provider, models) {
    const f = RANKERS[provider && provider.id ? provider.id : provider];
    return f ? f(models) : [];
  }

  // ---------- falhas ----------

  const header = (headers, name) => {
    if (!headers) return null;
    if (typeof headers.get === 'function') return headers.get(name);
    return headers[name] ?? headers[name.toLowerCase()] ?? null;
  };
  /** O erro do corpo: { error } da OpenAI, ou [{ error }] (a camada compatível do Gemini às vezes manda uma lista). */
  const bodyError = (body) => {
    const b = Array.isArray(body) ? body[0] : body;
    return (b && typeof b === 'object' && b.error && typeof b.error === 'object') ? b.error : {};
  };

  /*
   * Falha no Groq. -> { kind, retryOther, stop, waitMs, scope }
   *  - 'limite-modelo' (429): o limite grátis DESTE modelo (por minuto ou do dia): passa para o próximo modelo do Groq e
   *    deixa este de lado até o retry-after.
   *  - 'chave' (401/403): para o Groq (os outros provedores seguem).
   *  - 'modelo' (404, 400 de modelo): tenta outro e atualiza a lista.
   *  - 'ocupado' (5xx, 498 de capacidade, 413 grande demais, timeout): tenta outro.
   */
  function classifyGroq({ status, headers, body, timeout } = {}) {
    const err = bodyError(body);
    const code = Number(status || err.code) || 0;
    if (timeout || code === 0) return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0, scope: 'modelo' };
    if (code === 401 || code === 403) return { kind: 'chave', retryOther: false, stop: true, waitMs: 0, scope: 'provedor' };
    if (code === 429) {
      const retry = Number(header(headers, 'retry-after'));
      const left = Number(header(headers, 'x-ratelimit-remaining-requests'));
      // Sem retry-after: se o do dia zerou, espera 1 h (o reinício exato varia); senão, 1 min.
      const waitMs = Number.isFinite(retry) && retry > 0 ? Math.min(86400, retry) * 1000 : (header(headers, 'x-ratelimit-remaining-requests') != null && left === 0 ? 3600000 : 60000);
      return { kind: 'limite-modelo', retryOther: true, stop: false, waitMs, scope: 'modelo' };
    }
    if (code === 404 || (code === 400 && /model/i.test(String(err.message || '')))) return { kind: 'modelo', retryOther: true, stop: false, waitMs: 0, scope: 'modelo' };
    if (code === 413 || code === 498 || code >= 500) return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0, scope: 'modelo' };
    return { kind: 'erro', retryOther: false, stop: true, waitMs: 0, scope: 'provedor' };
  }

  /** A próxima meia-noite no horário do Pacífico (quando a cota do dia do Gemini volta). */
  function nextPacificMidnight(t) {
    let off = -480; // PST; o horário de verão (PDT) vem do Intl quando ele conhece o fuso
    try {
      const at = Math.floor(t / 60000) * 60000;
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(at));
      const g = (k) => Number(parts.find((p) => p.type === k).value);
      off = Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - at) / 60000);
    } catch { /* sem o fuso: PST */ }
    const local = new Date(t + off * 60000);
    return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1) - off * 60000;
  }

  /** O tempo de espera que o Gemini manda no corpo do 429 (ms), ou 0. */
  function geminiRetryMs(err) {
    const details = Array.isArray(err.details) ? err.details : [];
    const info = details.find((d) => d && /RetryInfo$/.test(String(d['@type'] || '')));
    const fromInfo = info && /^(\d+(?:\.\d+)?)s$/.exec(String(info.retryDelay || ''));
    if (fromInfo) return Math.ceil(Number(fromInfo[1]) * 1000);
    const fromText = /retry in (\d+(?:\.\d+)?)\s*s/i.exec(String(err.message || ''));
    return fromText ? Math.ceil(Number(fromText[1]) * 1000) : 0;
  }
  const geminiDaily = (err) => {
    const details = Array.isArray(err.details) ? err.details : [];
    const quota = details.find((d) => d && /QuotaFailure$/.test(String(d['@type'] || '')));
    const ids = quota && Array.isArray(quota.violations) ? quota.violations.map((v) => `${v.quotaId || ''} ${v.quotaMetric || ''}`).join(' ') : '';
    return /PerDay/i.test(ids) || /per day|daily/i.test(String(err.message || ''));
  };

  /*
   * Falha num provedor da fila. -> { kind, retryOther, stop, waitMs, scope }
   *  scope 'modelo': deixa só aquele modelo de lado (Groq e Gemini: cada modelo tem o próprio limite grátis);
   *  scope 'provedor': pausa o provedor inteiro (NVIDIA e Mistral: o limite é da conta) ou para nele (chave recusada).
   */
  function classify(provider, input = {}, now = Date.now()) {
    const p = provider && provider.id ? provider : byId(provider);
    if (!p || p.id === 'groq') return classifyGroq(input);
    const { status, headers, body, timeout } = input;
    const err = bodyError(body);
    const code = Number(status || err.code) || 0;
    const msg = String(err.message || '');
    const busy = { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0, scope: 'modelo' };
    if (timeout || code === 0) return busy;
    // O Gemini responde 400 (INVALID_ARGUMENT) para chave inválida.
    if (code === 401 || code === 403 || (p.id === 'gemini' && code === 400 && /api key|API_KEY_INVALID/i.test(`${msg} ${JSON.stringify(err.details || '')}`))) {
      return { kind: 'chave', retryOther: false, stop: true, waitMs: 0, scope: 'provedor' };
    }
    if (code === 429) {
      const retry = Number(header(headers, 'retry-after'));
      let waitMs = Number.isFinite(retry) && retry > 0 ? Math.min(86400, retry) * 1000 : 0;
      if (p.id === 'gemini') {
        if (!waitMs) waitMs = geminiRetryMs(err);
        if (geminiDaily(err)) waitMs = Math.max(waitMs, nextPacificMidnight(now) - now);
      }
      if (p.id === 'mistral' && /month/i.test(msg)) waitMs = Math.max(waitMs, 86400000);
      return { kind: p.limitScope === 'modelo' ? 'limite-modelo' : 'limite', retryOther: true, stop: false, waitMs: waitMs || 60000, scope: p.limitScope };
    }
    if (code === 404 || code === 400 || code === 422) return { kind: 'modelo', retryOther: true, stop: false, waitMs: 0, scope: 'modelo' };
    if (code === 413 || code >= 500) return busy;
    return { kind: 'erro', retryOther: false, stop: true, waitMs: 0, scope: 'provedor' };
  }

  /** Campos a mais no pedido de conversa de cada provedor. */
  function extraBody(provider, model, maxTokens) {
    const id = provider && provider.id ? provider.id : provider;
    // Os Gemini "pensam" por padrão e o pensamento conta no limite de saída: pensar pouco e dar folga ao limite.
    if (id === 'gemini' && /^gemini-/i.test(String(model || ''))) return { reasoning_effort: 'low', max_tokens: Math.min(8000, maxTokens + 1536) };
    return {};
  }

  return { GROQ, NVIDIA, GEMINI, MISTRAL, QUEUE, byId, rank, rankGroq, rankNvidia, rankGemini, rankMistral, classify, classifyGroq, nextPacificMidnight, extraBody };
});
