/*
 * Escolha de modelos: parte de src/ia/providers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['providers/escolha-de-modelos'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { GEMINI, Models, ZAI, byId, cmp } = ctx;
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
        if (size) reasons.push({ c: 'params', n: size });
        if (context >= 8000) reasons.push(Models.contexto(context));
        reasons.push({ c: 'groqFast' });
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
        if (size) reasons.push({ c: 'params', n: size });
        reasons.push({ c: 'nvidiaHost' });
        reasons.push({ c: 'nvidiaNoTrain' });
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
          if (size) reasons.push({ c: 'params', n: size });
          reasons.push({ c: 'googleOpen' });
        } else {
          const v = Number((id.match(/^gemini-(\d+(?:\.\d+)?)/i) || [])[1]) || 0;
          const tier = /flash-lite/i.test(id) ? 1 : /flash/i.test(id) ? 3 : /pro/i.test(id) ? 2 : 0;
          score = v * 10 + tier - (/preview|exp/i.test(id) ? 2 : 0);
          reasons.push({ c: tier === 3 ? 'flash' : tier === 2 ? 'pro' : 'light' });
          reasons.push({ c: 'contextM', n: 1 });
        }
        return { id, name: id, score, reasons };
      })
      .sort((a, b) => b.score - a.score || cmp(a.id, b.id))
      .map(({ score, ...m }) => m);
  }

  // ---------- Cloudflare Workers AI ----------

  const CF_NOT = /embed|whisper|tts|melotts|image|vision|llava|uform|detr|resnet|bge|m2m|translat|guard|distilbert|sqlcoder|coder|lora|aura|flux|stable-diffusion|deepgram|nova-|smart-turn/i;
  function rankCloudflare(models) {
    return (Array.isArray(models) ? models : [])
      .filter((m) => m && typeof m.id === 'string' && m.id.startsWith('@cf/') && !CF_NOT.test(m.id) && !(m.task && m.task.name && !/text generation/i.test(m.task.name)))
      .map((m) => {
        const size = Models.sizeB({ id: m.id });
        const reasons = [];
        if (size) reasons.push({ c: 'params', n: size });
        reasons.push({ c: 'cfHost' });
        reasons.push({ c: 'cfNoTrain' });
        return { id: m.id, name: m.id.replace(/^@cf\//, ''), size: size || NV_UNKNOWN_SIZE, reasons };
      })
      .sort((a, b) => b.size - a.size || cmp(a.id, b.id))
      .map(({ size, ...m }) => m);
  }

  // ---------- llama.cpp local ----------

  /** Os modelos ":cloud" do Ollama rodam nos servidores dele, não neste PC: ficam de fora. */
  function rankLocal(models) {
    return (Array.isArray(models) ? models : [])
      .filter((m) => m && typeof m.id === 'string' && m.id && !/embed|rerank|(?:[:-]cloud$)/i.test(m.id))
      .map((m) => ({ id: m.id, name: m.id.split(/[\\/]/).pop(), reasons: [{ c: 'local' }, { c: 'noQuota' }] }));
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
        if (context >= 8000) reasons.push(Models.contexto(context));
        if (m.capabilities && m.capabilities.function_calling) reasons.push({ c: 'tools' });
        reasons.push({ c: 'mistralEu' });
        return { id: m.id, name: m.id, tier: miTier(m.id), context, reasons };
      })
      .sort((a, b) => b.tier - a.tier || b.context - a.context || cmp(a.id, b.id))
      .map(({ tier, ...m }) => m);
  }

  // ---------- Z.ai ----------

  /** A lista é a fixa do catálogo, já do melhor para o pior. */
  function rankZai(models) {
    return (Array.isArray(models) ? models : [])
      .filter((m) => m && ZAI.gratis.includes(m.id))
      .map((m) => ({ id: m.id, name: m.id, reasons: [{ c: 'zaiFree' }, { c: 'zaiNoTrain' }] }));
  }
  /*
   * A Z.ai põe o motivo num código próprio dentro do erro: 1113 (sem saldo: o modelo deixou de ser grátis), 1302 (pedidos
   * ao mesmo tempo), 1305 (modelo cheio), 1308 e 1310 (acabou a cota do período), 1211 (o modelo não existe) e 1301 (o
   * filtro de conteúdo dela recusou: outro provedor tenta).
   */
  function classifyZai(err) {
    const doModelo = (waitMs) => ({ kind: 'limite-modelo', retryOther: true, stop: false, waitMs, scope: 'modelo' });
    switch (String(err.code || '')) {
      case '1113': return doModelo(86400000);
      case '1302': return doModelo(60000);
      case '1305': return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0, scope: 'modelo' };
      case '1308': case '1310': return doModelo(3600000);
      case '1301': return { kind: 'erro', retryOther: false, stop: true, waitMs: 0, scope: 'provedor' };
      default: return null;
    }
  }

  const RANKERS = { groq: rankGroq, nvidia: rankNvidia, cloudflare: rankCloudflare, zai: rankZai, gemini: rankGemini, mistral: rankMistral, llamacpp: rankLocal };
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
    if (b && typeof b === 'object' && b.error && typeof b.error === 'object') return b.error;
    // Cloudflare: { success: false, errors: [{ code, message }] }.
    if (b && typeof b === 'object' && Array.isArray(b.errors) && b.errors[0]) return { message: String(b.errors[0].message || ''), code: 0 };
    return {};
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
    let p = provider && provider.id ? provider : byId(provider);
    if (!p || p.id === 'groq') return classifyGroq(input);
    if (p.id === 'googlepago') p = { ...GEMINI, limitScope: 'modelo' };
    const { status, headers, body, timeout } = input;
    const err = bodyError(body);
    const code = Number(status || err.code) || 0;
    const msg = String(err.message || '');
    const busy = { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0, scope: 'modelo' };
    if (timeout || code === 0) return busy;
    const proprio = p.id === 'zai' ? classifyZai(err) : null;
    if (proprio) return proprio;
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
      // Cloudflare: a cota do dia (neurons) volta à meia-noite UTC.
      if (p.id === 'cloudflare' && /neuron|daily|quota/i.test(msg)) waitMs = Math.max(waitMs, Models.nextUtcMidnight(now) - now);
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
    const gem = id === 'gemini' || id === 'googlepago';
    const usage = provider && provider.paid ? { stream_options: { include_usage: true } } : {}; // o custo vem no fim do fluxo
    if (gem && /^gemini-/i.test(String(model || ''))) return { reasoning_effort: 'low', max_tokens: Math.min(8000, maxTokens + 1536), ...usage };
    if (id === 'zai') return { thinking: { type: 'disabled' } }; // ele pensa por padrão, e o pensamento gastaria a resposta
    return usage;
  }
  Object.assign(ctx, {
    classify, classifyGroq, extraBody, nextPacificMidnight, rank, rankCloudflare, rankGemini, rankGroq, rankLocal,
    rankMistral, rankNvidia, rankZai
  });
});
