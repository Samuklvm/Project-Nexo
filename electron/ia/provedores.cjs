/*
 * Provedores e modelos da fila: parte de electron/ia.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { validarIds } = require('./discovery-api.cjs');

module.exports = function instalar(ctx) {
  const {
    API, KEY_INFO_TTL, MAX_PAGES, MODELS_TTL, Models, Providers, anthropicClient, falha, invalidOf, keys, load,
    now, provPub, request, savePublic, saveSecret, sdkFailure
  } = ctx;
  // ---------- provedores da fila (Groq, NVIDIA, Gemini, Mistral) ----------

  const providerOf = (id) => {
    const p = Providers.byId(id);
    if (!p) throw falha('provedor');
    return p;
  };

  /** A lista de modelos do provedor (1 h). Cada provedor manda campos diferentes: guarda só o que o ranking usa. */
  async function refreshProviderModels(p, force = false, key = keys[p.id] && keys[p.id].key) {
    const g = provPub(p.id);
    if (!key) return g.models;
    if (keys[p.id] && keys[p.id].auto && key === keys[p.id].key) return g.models; // a lista veio da sonda (local-discovery.cjs)
    if (!force && g.models && now() - g.models.at < MODELS_TTL) return g.models;
    if (p.gratis) {
      // Lista fixa: nada a baixar. Só ao conectar, um pedido de uma palavra ao modelo grátis diz se a chave vale.
      if (force) {
        const r = await request('/chat/completions', { method: 'POST', key, to: p, ms: 20000, body: { model: p.gratis.at(-1), messages: [{ role: 'user', content: 'ok' }], max_tokens: 1, ...Providers.extraBody(p) } });
        const f = r.ok ? null : Providers.classify(p, { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout }, now());
        if (f && f.kind === 'chave') invalidOf[p.id] = true;
        if (f && f.kind !== 'limite-modelo' && r.status !== 429) return { ...(g.models || {}), failure: f.kind }; // no limite: a chave é boa
      }
      invalidOf[p.id] = false;
      g.models = { at: now(), list: p.gratis.map((id) => ({ id })) };
      return g.models;
    }
    if (p.sdk === 'anthropic') {
      // A lista fixa de modelos pagos já está no Nexo: aqui confere a chave e quais IDs dela a Anthropic lista (item 68).
      let ids = [];
      try {
        const page = await anthropicClient(key).models.list({ limit: 100 }, { timeout: 20000 });
        ids = (page && Array.isArray(page.data) ? page.data : []).map((m) => m && m.id).filter((x) => typeof x === 'string');
      } catch (e) {
        const r = sdkFailure(e);
        const f = Providers.classify(p, { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout }, now());
        if (f.kind === 'chave') invalidOf[p.id] = true;
        return { ...(g.models || {}), failure: f.kind };
      }
      invalidOf[p.id] = false;
      g.models = { at: now(), list: ids.map((id) => ({ id })) };
      return g.models;
    }
    const r = await request('/models', { key, ms: p.local ? 5000 : 20000, to: p, url: Providers.modelsUrl(p, key) });
    if (!r.ok) {
      const f = Providers.classify(p, { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout }, now());
      if (f.kind === 'chave') invalidOf[p.id] = true;
      return { ...(g.models || {}), failure: f.kind };
    }
    const list = r.json ? Providers.modelsFrom(r.json).filter((m) => m && typeof m.id === 'string').slice(0, 600).map((m) => ({
      id: m.id,
      active: m.active !== false,
      context_window: Number(m.context_window) || 0,
      ...(Number(m.max_context_length) ? { max_context_length: Number(m.max_context_length) } : {}),
      ...(m.capabilities && typeof m.capabilities === 'object' ? { capabilities: { completion_chat: m.capabilities.completion_chat !== false, function_calling: m.capabilities.function_calling === true } } : {}),
      ...(m.deprecation ? { deprecation: String(m.deprecation) } : {}),
      ...(m.task && typeof m.task === 'object' && m.task.name ? { task: { name: String(m.task.name) } } : {})
    })) : [];
    invalidOf[p.id] = false;
    g.models = { at: now(), list };
    return g.models;
  }
  const rankedOf = (p) => { const lista = Providers.rank(p, provPub(p.id).models ? provPub(p.id).models.list : []); return p.local ? ctx.ordemLocal(lista) : lista; };
  const freeOf = (p) => {
    const g = provPub(p.id);
    if (g.pausedUntil > now()) return [];
    return rankedOf(p).filter((m) => !(Number(g.limited[m.id]) > now()));
  };

  // ---------- chave e modelos ----------

  function readKeyInfo(json) {
    const d = (json && json.data) || {};
    const daily = d.free_model_daily_requests && typeof d.free_model_daily_requests === 'object' ? d.free_model_daily_requests : null;
    const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)); // null = sem limite
    return {
      freeTier: d.is_free_tier === true,
      daily: daily ? { used: num(daily.used), limit: num(daily.limit), remaining: num(daily.remaining) } : null,
      usageMonthly: num(d.usage_monthly),
      limitRemaining: num(d.limit_remaining)
    };
  }

  // ---------- conexão ----------

  async function adopt(key, source) {
    const r = await request('/key', { key, ms: 20000 });
    if (!r.ok) {
      const f = Models.classifyFailure({ status: r.status, headers: r.headers, body: r.json, timeout: r.timeout });
      if (f.kind === 'chave') throw falha('chaveNaoAceita', { name: 'OpenRouter' }, 'chave');
      throw falha('semContato', { name: 'OpenRouter' }, f.kind);
    }
    ctx.secret = { key, source, connectedAt: now() };
    ctx.keyInfo = { at: now(), ...readKeyInfo(r.json) };
    ctx.pub.exhaustedUntil = 0;
    ctx.liberar('openrouter');
    await saveSecret();
    await savePublic();
  }
  async function refreshKeyInfo(force = false) {
    if (!ctx.secret) return null;
    if (!force && ctx.keyInfo && now() - ctx.keyInfo.at < KEY_INFO_TTL) return ctx.keyInfo;
    const r = await request('/key', { ms: 20000 });
    if (r.ok) ctx.keyInfo = { at: now(), ...readKeyInfo(r.json) };
    else if (Models.classifyFailure({ status: r.status, body: r.json, timeout: r.timeout }).kind === 'chave') ctx.keyInfo = { at: now(), invalid: true };
    return ctx.keyInfo;
  }

  const slim = (m) => ({
    id: m.id, name: m.name, created: m.created, context_length: m.context_length, expiration_date: m.expiration_date || null,
    pricing: m.pricing ? { prompt: m.pricing.prompt, completion: m.pricing.completion, request: m.pricing.request } : null,
    architecture: m.architecture ? { input_modalities: m.architecture.input_modalities, output_modalities: m.architecture.output_modalities } : null,
    supported_parameters: Array.isArray(m.supported_parameters) ? m.supported_parameters.filter((p) => ['tools', 'structured_outputs', 'response_format', 'reasoning', 'include_reasoning'].includes(p)) : []
  });

  /** Recalcula o recomendado; se o anterior deixou de ser grátis (ou sumiu), guarda o aviso da troca. */
  function recommend() {
    const ranked = Models.rankFree(ctx.pub.models ? ctx.pub.models.list : [], now());
    const top = ranked[0] || null;
    const before = ctx.pub.recommended;
    if (before && top && before.id !== top.id && !ranked.some((m) => m.id === before.id)) ctx.pub.changed = { from: before.name, to: top.name, at: now() };
    ctx.pub.recommended = top ? { id: top.id, name: top.name, reasons: top.reasons.slice(0, 4) } : null;
    return ranked;
  }

  async function refreshModels(force = false) {
    await load();
    if (!force && ctx.pub.models && now() - ctx.pub.models.at < MODELS_TTL) return ctx.pub.models;
    const all = [];
    let next = '/models';
    for (let page = 0; next && page < MAX_PAGES; page += 1) {
      // eslint-disable-next-line no-await-in-loop -- páginas em sequência (o "próximo" vem na resposta)
      const r = await request(next, { key: null, ms: 30000 });
      if (!r.ok || !r.json || !Array.isArray(r.json.data)) break;
      for (const m of r.json.data) if (m && typeof m.id === 'string' && !m.id.startsWith('~') && !m.alias_target) all.push(slim(m));
      const link = r.json.links && r.json.links.next;
      next = typeof link === 'string' && link.startsWith(`${API}/models`) ? link.slice(API.length) : typeof link === 'string' && link.startsWith('/models') ? link : null;
    }
    if (!all.length) return ctx.pub.models; // sem rede: fica a lista antiga
    ctx.pub.models = { at: now(), list: all };
    recommend();
    await savePublic();
    return ctx.pub.models;
  }

  // ---------- perguntar ----------

  const utcDay = (t) => new Date(t).toISOString().slice(0, 10);
  function countUse(to) {
    const day = utcDay(now());
    if (to) { const g = provPub(to.id); g.count = g.count.day === day ? { day, n: g.count.n + 1 } : { day, n: 1 }; return; }
    ctx.pub.count = ctx.pub.count && ctx.pub.count.day === day ? { day, n: ctx.pub.count.n + 1 } : { day, n: 1 };
  }

  /** pior: o pior caso do pedido em US$; ele precisa caber no que sobra do teto e do limite da chave. */
  async function paidAllowed(pior = 0) {
    if (!ctx.pub.paid.on || !(ctx.pub.paid.capUsd > 0)) return false;
    const info = await refreshKeyInfo(true);
    if (!info || info.invalid || info.usageMonthly === null) return false;
    return info.usageMonthly + pior < ctx.pub.paid.capUsd && (info.limitRemaining === null || info.limitRemaining > pior);
  }
  /** Os modelos pagos do catálogo que o provedor realmente lista no /models (item 68); sem lista, o catálogo todo. */
  const pagosValidos = (p) => validarIds(p.models || [], ((provPub(p.id).models || {}).list || []).map((m) => m.id));
  /** O modelo pago escolhido, se o provedor ainda o lista; senão, o primeiro que ele lista. */
  const pagoEscolhido = (p, id) => { const v = pagosValidos(p); return v.find((m) => m.id === id) || v[0] || null; };
  Object.assign(ctx, {
    pagosValidos, pagoEscolhido,
    adopt, countUse, freeOf, paidAllowed, providerOf, rankedOf, recommend, refreshKeyInfo, refreshModels,
    refreshProviderModels, utcDay
  });
};
