/*
 * Catálogo dos provedores: parte de src/ia/providers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['providers/catalogo'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { Precos } = ctx;
  const GROQ = Object.freeze({
    id: 'groq',
    name: 'Groq',
    api: 'https://api.groq.com/openai/v1',
    keyRe: /^gsk_[A-Za-z0-9]{20,200}$/,
    inicio: 'gsk_',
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
    inicio: 'nvapi-',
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
    inicio: 'AIza',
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
    keysUrl: 'https://console.mistral.ai/api-keys',
    trains: true,
    limitScope: 'provedor',
    tries: 1
  });
  const CLOUDFLARE = Object.freeze({
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    api: 'https://api.cloudflare.com/client/v4/accounts',
    // A "chave" guardada junta o ID da conta e o token: "<conta>:<token>".
    keyRe: /^[a-f0-9]{32}:[A-Za-z0-9_-]{35,80}$/,
    keysUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    trains: false,
    limitScope: 'provedor',
    tries: 2
  });
  // Z.ai: não tem lista de modelos documentada e cobra por quase todos, então só entram os que a tabela de preços dela
  // chama de "Free". A chave é conferida com um pedido de uma palavra (electron/ia/provedores.cjs).
  const ZAI = Object.freeze({
    id: 'zai',
    name: 'Z.ai',
    api: 'https://api.z.ai/api/paas/v4',
    keyRe: /^(?!gsk_|nvapi-|AIza|sk-)[A-Za-z0-9][A-Za-z0-9._-]{23,199}$/, // o formato não está na documentação dela
    keysUrl: 'https://z.ai/manage-apikey/apikey-list',
    trains: false,
    limitScope: 'modelo',
    tries: 2,
    gratis: Object.freeze(['glm-4.7-flash', 'glm-4.5-flash'])
  });
  const LOCAL = Object.freeze({
    id: 'llamacpp',
    name: 'llama.cpp',
    api: 'http://127.0.0.1:8080',
    // A "chave" é o endereço do llama-server, só no próprio PC.
    keyRe: /^http:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}$/,
    keysUrl: 'https://github.com/ggml-org/llama.cpp',
    trains: false,
    local: true,
    limitScope: 'provedor',
    tries: 1
  });
  /** A fila depois do OpenRouter, na ordem do plano: os que não treinam (Groq, NVIDIA, Cloudflare, Z.ai), os que podem treinar
   *  (Gemini, Mistral) e o llama.cpp local por último (sem cota, mas o mais lento). */
  const QUEUE = Object.freeze([GROQ, NVIDIA, CLOUDFLARE, ZAI, GEMINI, MISTRAL, LOCAL]);

  /** O endereço da API do provedor com a chave dada (Cloudflare tem a conta no caminho; o local é o próprio endereço). */
  function apiOf(provider, key) {
    if (provider.id === 'cloudflare') return `${provider.api}/${String(key || '').split(':')[0]}/ai/v1`;
    if (provider.local) { let base = String(key || provider.api); while (base.endsWith('/')) base = base.slice(0, -1); return `${base}/v1`; }
    return provider.api;
  }
  /** O que vai no "Authorization: Bearer" (o local não usa). */
  function tokenOf(provider, key) {
    if (provider.id === 'cloudflare') return String(key || '').split(':').slice(1).join(':');
    if (provider.local) return null;
    return key;
  }
  /** Onde fica a lista de modelos. */
  function modelsUrl(provider, key) {
    if (provider.id === 'cloudflare') return `${provider.api}/${String(key || '').split(':')[0]}/ai/models/search?task=${encodeURIComponent('Text Generation')}&per_page=100`;
    return `${apiOf(provider, key)}/models`;
  }
  /** A lista de modelos da resposta: { data } da OpenAI ou { result } da Cloudflare (com "name" no lugar de "id"). */
  function modelsFrom(json) {
    const list = json && Array.isArray(json.data) ? json.data : json && Array.isArray(json.result) ? json.result : [];
    return list.map((m) => (m && typeof m === 'object' && typeof m.id !== 'string' && typeof m.name === 'string' && m.name.startsWith('@') ? { ...m, id: m.name } : m));
  }

  /*
   * Chaves pagas de outros provedores (fase 2, item 5), com teto local: o Nexo soma o custo de cada resposta (pelos tokens
   * que o provedor devolve, ou uma estimativa por caracteres) e para de usar quando o gasto do mês chega no teto. Só
   * entram depois de todos os grátis. Os preços ficam em src/ia/pricing-catalog.js.
   * A Anthropic (Claude) não fala o formato da OpenAI: vai pelo SDK oficial dela (@anthropic-ai/sdk, no electron/ia.cjs).
   * Ela não treina com o que vai pela API.
   */
  const pago = (id, mais = {}) => Object.freeze({ ...Precos.modelo(id), ...mais });
  const OPENAI = Object.freeze({
    id: 'openai',
    name: 'OpenAI',
    api: 'https://api.openai.com/v1',
    keyRe: /^sk-(?!or-|ant-)[A-Za-z0-9_-]{20,300}$/,
    inicio: 'sk-',
    keysUrl: 'https://platform.openai.com/api-keys',
    paid: true,
    trains: false,
    limitScope: 'provedor',
    tries: 1,
    models: Object.freeze(['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'].map((id) => pago(id)))
  });
  const GOOGLE_PAID = Object.freeze({
    id: 'googlepago',
    name: 'Google Gemini API',
    api: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyRe: /^AIza[A-Za-z0-9_-]{30,60}$/,
    inicio: 'AIza',
    keysUrl: 'https://aistudio.google.com/apikey',
    paid: true,
    trains: false, // no plano pago, o Google não usa o que é enviado para treinar
    limitScope: 'modelo',
    tries: 1,
    models: Object.freeze(['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash'].map((id) => pago(id, { pensa: true })))
  });
  const ANTHROPIC = Object.freeze({
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    api: 'https://api.anthropic.com',
    sdk: 'anthropic',
    keyRe: /^sk-ant-(?!oat)[A-Za-z0-9_-]{20,300}$/,
    inicio: 'sk-ant-',
    keysUrl: 'https://platform.claude.com/docs/pt-BR/get-api-key',
    paid: true,
    trains: false,
    limitScope: 'provedor',
    tries: 1,
    // thinking: o que vai no pedido. O Haiku e o Sonnet respondem direto (sem pensar: a resposta da conversa é curta e o
    // pensamento contaria no teto); o Opus 5.5 sempre pensa, então pensa pouco (effort low) e ganha folga no limite.
    models: Object.freeze([
      pago('claude-haiku-5-5', { thinking: { type: 'disabled' }, gravaCache: true }),
      pago('claude-sonnet-5-5', { thinking: { type: 'between_tools' }, gravaCache: true }),
      pago('claude-opus-5-5', { effort: 'low', pensa: true, gravaCache: true })
    ])
  });
  const PAID = Object.freeze([OPENAI, GOOGLE_PAID, ANTHROPIC]);
  const byId = (id) => QUEUE.find((p) => p.id === id) || PAID.find((p) => p.id === id) || null;

  /** O modelo pago escolhido (ou o primeiro da lista). */
  const paidModel = (provider, id) => (provider.models || []).find((m) => m.id === id) || (provider.models || [])[0] || null;
  /**
   * Custo em US$ de uma resposta na hora t: pelos tokens do provedor (lidos e escritos são as partes do cache); sem eles,
   * pelo texto (in/out) ou por ~4 letras por token.
   */
  function costUsd(provider, modelId, { inTokens, outTokens, lidos = 0, escritos = 0, inTexto = '', outTexto = '' } = {}, t = 0) {
    const m = paidModel(provider, modelId);
    if (!m) return 0;
    const i = Number.isFinite(inTokens) ? inTokens : Precos.estimarTokens(inTexto, m);
    const o = Number.isFinite(outTokens) ? outTokens : Precos.estimarTokens(outTexto, m);
    return Precos.custo(m, { inTokens: i, outTokens: o, lidos, escritos }, t);
  }

  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  Object.assign(ctx, {
    ANTHROPIC, CLOUDFLARE, GEMINI, GOOGLE_PAID, GROQ, LOCAL, MISTRAL, NVIDIA, OPENAI, PAID, QUEUE, ZAI, apiOf, byId,
    cmp, costUsd, modelsFrom, modelsUrl, paidModel, tokenOf
  });
});
