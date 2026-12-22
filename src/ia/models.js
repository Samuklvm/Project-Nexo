/*
 * IA na nuvem (fatia 1: OpenRouter) — a parte pura: quais modelos são grátis de verdade, o que cada um sabe fazer, qual
 * recomendar e como ler uma falha da API. Sem rede e sem timers: quem chama entrega a lista de /api/v1/models e as
 * respostas.
 *
 * "Grátis" = preço zero em entrada, saída e por pedido, e com data de validade (se houver) no futuro. O roteador
 * aleatório "openrouter/free" e o "auto" ficam de fora: o Nexo escolhe o modelo e sabe o que ele aceita.
 *
 * A recomendação é uma nota simples e explicada (sem chute): ferramentas (tools) pesam mais, depois saída em JSON
 * estrito, tamanho do contexto, tamanho do modelo (bilhões de parâmetros no nome) e se é recente. Cada nota vem com os
 * motivos, para a tela dizer por que aquele modelo.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoIaModels = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAY = 86400000;
  const ROUTERS = new Set(['openrouter/free', 'openrouter/auto']);

  const zero = (v) => v === undefined || v === null || v === '' || (Number.isFinite(Number(v)) && Number(v) === 0);
  const list = (v) => (Array.isArray(v) ? v.map(String) : []);

  /** Grátis de verdade agora (preço zero e não vencido). */
  function isFree(model, now = Date.now()) {
    if (!model || typeof model !== 'object' || typeof model.id !== 'string' || ROUTERS.has(model.id)) return false;
    if (model.id.startsWith('~') || model.alias_target) return false; // apelido de outro modelo: conta o original
    const p = model.pricing || {};
    if (!('prompt' in p) || !('completion' in p)) return false;
    if (!zero(p.prompt) || !zero(p.completion) || !zero(p.request)) return false;
    if (model.expiration_date) {
      const end = Date.parse(model.expiration_date);
      if (Number.isFinite(end) && end <= now) return false;
    }
    // Só modelos de conversa (saída só em texto): os de música/imagem grátis não servem para o Cortex.
    const out = list(model.architecture && model.architecture.output_modalities);
    return out.length === 0 || (out.length === 1 && out[0] === 'text');
  }

  /** O que o modelo aceita, pelos parâmetros declarados. */
  function capabilities(model) {
    const params = list(model && model.supported_parameters);
    const input = list(model && model.architecture && model.architecture.input_modalities);
    return {
      tools: params.includes('tools'),
      json: params.includes('structured_outputs') || params.includes('response_format'),
      reasoning: params.includes('reasoning') || params.includes('include_reasoning'),
      vision: input.includes('image'),
      context: Number(model && (model.context_length || (model.top_provider && model.top_provider.context_length))) || 0
    };
  }

  /** Bilhões de parâmetros pelo id/nome ("120b", "70B", "a12b" = ativos; usa o total). */
  function sizeB(model) {
    const text = `${(model && model.id) || ''} ${(model && model.name) || ''}`.toLowerCase();
    let best = 0;
    for (const m of text.matchAll(/(?:^|[^a-z0-9.])(\d{1,4}(?:\.\d)?)b(?![a-z])/g)) best = Math.max(best, Number(m[1]) || 0);
    return best;
  }

  /** O tamanho do contexto como motivo: em milhares ou em milhões de tokens. */
  const contexto = (n) => (n >= 1000000 ? { c: 'contextM', n: Math.round(n / 100000) / 10 } : { c: 'contextK', n: Math.round(n / 1000) });

  /** -> { score, reasons } — reasons: [{ c: código, n?: número }]; a frase é da tela (settings.ia.why.<código>). */
  function score(model, now = Date.now()) {
    const c = capabilities(model);
    const reasons = [];
    let s = 0;
    if (c.tools) { s += 3; reasons.push({ c: 'tools' }); }
    if (c.json) { s += 1.5; reasons.push({ c: 'json' }); }
    if (c.context >= 8000) {
      s += Math.min(3, Math.log2(c.context / 8000) * 0.6);
      reasons.push(contexto(c.context));
    }
    const b = sizeB(model);
    if (b >= 8) { s += Math.min(4, b / 30); reasons.push({ c: 'params', n: b }); }
    else if (b > 0) { s -= 3; reasons.push({ c: 'small', n: b }); } // rápido, mas raciocina pouco
    const created = Number(model && model.created) * 1000;
    if (Number.isFinite(created) && created > 0 && now - created < 180 * DAY) { s += 1; reasons.push({ c: 'recent' }); }
    if (c.reasoning) { s += 0.5; reasons.push({ c: 'thinks' }); }
    return { score: Math.round(s * 100) / 100, reasons };
  }

  /** Modelos grátis em ordem de recomendação: [{ id, name, score, reasons, caps }]. Empate: id em ordem alfabética. */
  function rankFree(models, now = Date.now()) {
    return (Array.isArray(models) ? models : [])
      .filter((m) => isFree(m, now))
      .map((m) => { const r = score(m, now); return { id: m.id, name: String(m.name || m.id).slice(0, 120), score: r.score, reasons: r.reasons, caps: capabilities(m) }; })
      .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** A versão paga do mesmo modelo (sem ":free"), se existir e tiver preço. */
  function paidTwin(models, freeId) {
    const base = String(freeId || '').replace(/:free$/, '');
    if (base === freeId) return null;
    const m = (Array.isArray(models) ? models : []).find((x) => x && x.id === base);
    if (!m || !m.pricing || (zero(m.pricing.prompt) && zero(m.pricing.completion))) return null;
    return { id: m.id, prompt: Number(m.pricing.prompt) || 0, completion: Number(m.pricing.completion) || 0 };
  }

  /*
   * Como ler uma falha. -> { kind, retryOther, stop, waitMs }
   *  - 'cota-diaria': o limite grátis do dia da conta (429 do próprio OpenRouter, com X-RateLimit-*): para tudo até amanhã.
   *  - 'ocupado': 429 do provedor por trás do modelo (pool compartilhado) ou 5xx/timeout: tenta OUTRO modelo, sem
   *    repetir o mesmo (repetir queima a cota do dia).
   *  - 'sem-credito' (402): créditos negativos bloqueiam até os grátis: para e avisa.
   *  - 'chave' (401/403): chave inválida ou revogada: para e pede para conectar de novo.
   *  - 'modelo' (404/400 de modelo): o modelo sumiu ou não aceita o pedido: tenta outro e manda atualizar a lista.
   */
  function classifyFailure({ status, headers, body, timeout } = {}) {
    const h = (name) => {
      if (!headers) return null;
      if (typeof headers.get === 'function') return headers.get(name);
      return headers[name] ?? headers[name.toLowerCase()] ?? null;
    };
    const err = (body && body.error) || {};
    const meta = err.metadata || {};
    const code = Number(status || err.code) || 0;
    if (timeout || code === 0) return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0 };
    if (code === 401 || code === 403) return { kind: 'chave', retryOther: false, stop: true, waitMs: 0 };
    if (code === 402) return { kind: 'sem-credito', retryOther: false, stop: true, waitMs: 0 };
    if (code === 429) {
      const upstream = Boolean(meta.provider_code || meta.provider_name || /upstream|provider/i.test(String(meta.raw || err.message || '')))
        && h('x-ratelimit-limit') == null;
      if (upstream) return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0 };
      const reset = Number(h('x-ratelimit-reset'));
      const retry = Number(h('retry-after'));
      const waitMs = Number.isFinite(retry) && retry > 0 ? retry * 1000 : Number.isFinite(reset) && reset > 0 ? Math.max(0, reset - Date.now()) : 0;
      // Limite por minuto (20/min) se volta em menos de 2 min; senão é o do dia.
      if (waitMs > 0 && waitMs <= 120000) return { kind: 'por-minuto', retryOther: false, stop: true, waitMs };
      // incerto: sem cabeçalhos, não dá para saber se é o do dia ou o do minuto (quem chama confere no /key).
      return { kind: 'cota-diaria', retryOther: false, stop: true, waitMs, ...(waitMs === 0 && h('x-ratelimit-limit') == null ? { incerto: true } : {}) };
    }
    if (code === 404 || (code === 400 && /model/i.test(String(err.message || '')))) return { kind: 'modelo', retryOther: true, stop: false, waitMs: 0 };
    if (code >= 500) return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0 };
    return { kind: 'erro', retryOther: false, stop: true, waitMs: 0 };
  }

  /** Próxima meia-noite UTC (quando a cota grátis diária do OpenRouter volta). */
  function nextUtcMidnight(now = Date.now()) {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  }

  return { isFree, capabilities, contexto, sizeB, score, rankFree, paidTwin, classifyFailure, nextUtcMidnight };
});
