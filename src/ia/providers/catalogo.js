/*
 * Catálogo dos provedores: parte de src/ia/providers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['providers/catalogo'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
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
  const CLOUDFLARE = Object.freeze({
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    api: 'https://api.cloudflare.com/client/v4/accounts',
    // A "chave" guardada junta o ID da conta e o token: "<conta>:<token>".
    keyRe: /^[a-f0-9]{32}:[A-Za-z0-9_-]{35,80}$/,
    keyHint: 'o ID da conta e um token de API',
    keysUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    trains: false,
    limitScope: 'provedor',
    tries: 2
  });
  const LOCAL = Object.freeze({
    id: 'llamacpp',
    name: 'llama.cpp no seu PC',
    api: 'http://127.0.0.1:8080',
    // A "chave" é o endereço do llama-server, só no próprio PC.
    keyRe: /^http:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}$/,
    keyHint: 'o endereço do llama-server, como http://127.0.0.1:8080',
    keysUrl: 'https://github.com/ggml-org/llama.cpp',
    trains: false,
    local: true,
    limitScope: 'provedor',
    tries: 1
  });
  /** A fila depois do OpenRouter, na ordem do plano: os que não treinam (Groq, NVIDIA, Cloudflare), os que podem treinar
   *  (Gemini, Mistral) e o llama.cpp local por último (sem cota, mas o mais lento). */
  const QUEUE = Object.freeze([GROQ, NVIDIA, CLOUDFLARE, GEMINI, MISTRAL, LOCAL]);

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
   * entram depois de todos os grátis. Preços por 1 milhão de tokens (entrada/saída), conferidos em 09/12/2026 nas páginas
   * de preço da OpenAI e do Google: servem para o teto, não são a fatura.
   * A Anthropic (Claude) não fala o formato da OpenAI: vai pelo SDK oficial dela (@anthropic-ai/sdk, no electron/ia.cjs).
   * Preços conferidos em 09/12/2026 no catálogo de modelos da Anthropic (o Haiku 5.5 custa isso com até 100 mil tokens
   * de entrada, sempre o caso aqui: a conversa vai com no máximo 30 mensagens). A Anthropic não treina com o que vai
   * pela API.
   */
  const OPENAI = Object.freeze({
    id: 'openai',
    name: 'OpenAI',
    api: 'https://api.openai.com/v1',
    keyRe: /^sk-(?!or-|ant-)[A-Za-z0-9_-]{20,300}$/,
    keyHint: 'começa com “sk-”',
    keysUrl: 'https://platform.openai.com/api-keys',
    paid: true,
    trains: false,
    limitScope: 'provedor',
    tries: 1,
    models: Object.freeze([
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', in: 2, out: 10 },
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', in: 1, out: 5 },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', in: 0.1, out: 0.5 }
    ])
  });
  const GOOGLE_PAID = Object.freeze({
    id: 'googlepago',
    name: 'Google (chave paga)',
    api: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyRe: /^AIza[A-Za-z0-9_-]{30,60}$/,
    keyHint: 'começa com “AIza”, de um projeto com faturamento',
    keysUrl: 'https://aistudio.google.com/apikey',
    paid: true,
    trains: false, // no plano pago, o Google não usa o que é enviado para treinar
    limitScope: 'modelo',
    tries: 1,
    models: Object.freeze([
      { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', in: 1.5, out: 9 },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', in: 1.25, out: 10 },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', in: 0.3, out: 2.5 }
    ])
  });
  const ANTHROPIC = Object.freeze({
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    api: 'https://api.anthropic.com',
    sdk: 'anthropic',
    keyRe: /^sk-ant-(?!oat)[A-Za-z0-9_-]{20,300}$/,
    keyHint: 'começa com “sk-ant-”',
    keysUrl: 'https://platform.claude.com/docs/pt-BR/get-api-key',
    paid: true,
    trains: false,
    limitScope: 'provedor',
    tries: 1,
    // thinking: o que vai no pedido. O Haiku e o Sonnet respondem direto (sem pensar: a resposta da conversa é curta e o
    // pensamento contaria no teto); o Opus 5.5 sempre pensa, então pensa pouco (effort low) e ganha folga no limite.
    models: Object.freeze([
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', in: 0.1, out: 0.5, thinking: { type: 'disabled' } },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', in: 2, out: 10, thinking: { type: 'between_tools' } },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', in: 4, out: 20, effort: 'low' }
    ])
  });
  const PAID = Object.freeze([OPENAI, GOOGLE_PAID, ANTHROPIC]);
  const byId = (id) => QUEUE.find((p) => p.id === id) || PAID.find((p) => p.id === id) || null;

  /** O modelo pago escolhido (ou o primeiro da lista). */
  const paidModel = (provider, id) => (provider.models || []).find((m) => m.id === id) || (provider.models || [])[0] || null;
  /** Custo em US$ de uma resposta: pelos tokens do provedor; sem eles, ~4 caracteres por token. */
  function costUsd(provider, modelId, { inTokens, outTokens, inChars = 0, outChars = 0 } = {}) {
    const m = paidModel(provider, modelId);
    if (!m) return 0;
    const i = Number.isFinite(inTokens) ? inTokens : Math.ceil(inChars / 4);
    const o = Number.isFinite(outTokens) ? outTokens : Math.ceil(outChars / 4);
    return (i * m.in + o * m.out) / 1e6;
  }

  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  Object.assign(ctx, {
    ANTHROPIC, CLOUDFLARE, GEMINI, GOOGLE_PAID, GROQ, LOCAL, MISTRAL, NVIDIA, OPENAI, PAID, QUEUE, apiOf, byId,
    cmp, costUsd, modelsFrom, modelsUrl, paidModel, tokenOf
  });
});
