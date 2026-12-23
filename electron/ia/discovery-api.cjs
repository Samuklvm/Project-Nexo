/*
 * API de descoberta multi-plataforma (itens 32 e 68, fatia 17.5).
 *
 * O mapa das plataformas de IA grátis e como ver os modelos de cada uma. Só endpoints oficiais de lista de modelos
 * (Zero-Scraping, item 41: nada de páginas web, cookies ou sessões de navegador). Uma plataforma sem chave conectada só
 * é lida quando a lista dela é pública; as outras aparecem como "precisa de chave".
 *
 * Higienização do catálogo (68, dez/2026):
 *  - Hugging Face (camada grátis) sai: a rota grátis passou a responder 402 (pagamento) e fica fora do Nexo.
 *  - Cerebras desce para o fim (o grátis virou um crédito de 30 dias que pede forma de pagamento).
 *  - Os IDs dos modelos pagos (OpenAI, Google, Anthropic) são conferidos contra o /models do próprio provedor quando a
 *    chave está conectada: um ID que o provedor não lista não é usado (validarIds).
 *  - Relidos em 22/12/2026, na página de cada um (item 45). Entra a Z.ai, só com os modelos que ela chama de "Free". Ficam
 *    de fora: GitHub Models (encerrado em 30/07/2026), Chutes (só planos pagos), Vercel AI Gateway (o crédito grátis exige
 *    forma de pagamento), Cohere (os termos proíbem uso pessoal ou doméstico), Puter (os termos proíbem apps de terceiros
 *    sobre o serviço) e Pollinations (a chave gasta saldo e nada garante que só o grátis seja usado).
 */
const { ZAI } = require('../../src/ia/providers.js');

const LOCAL_MS = 250;
const REMOTO_MS = 8000;

/** formato: como ler a lista. fixos: os modelos quando não há endereço de lista. publico: dá para listar sem chave. conectavel: o Nexo já conversa com ela (fila). */
const PLATAFORMAS = Object.freeze([
  { id: 'openrouter', nome: 'OpenRouter', modelos: 'https://openrouter.ai/api/v1/models', formato: 'openai', publico: true, conectavel: true, treina: false },
  { id: 'groq', nome: 'Groq', modelos: 'https://api.groq.com/openai/v1/models', formato: 'openai', publico: false, conectavel: true, treina: false },
  { id: 'nvidia', nome: 'NVIDIA NIM', modelos: 'https://integrate.api.nvidia.com/v1/models', formato: 'openai', publico: true, conectavel: true, treina: false },
  { id: 'gemini', nome: 'Google AI Studio', modelos: 'https://generativelanguage.googleapis.com/v1beta/openai/models', formato: 'openai', publico: false, conectavel: true, treina: true },
  { id: 'cloudflare', nome: 'Cloudflare Workers AI', modelos: null, formato: 'cloudflare', publico: false, conectavel: true, treina: false },
  { id: 'mistral', nome: 'Mistral', modelos: 'https://api.mistral.ai/v1/models', formato: 'openai', publico: false, conectavel: true, treina: true },
  { id: 'zai', nome: 'Z.ai', modelos: null, fixos: ZAI.gratis, formato: 'openai', publico: false, conectavel: true, treina: false },
  { id: 'cerebras', nome: 'Cerebras', modelos: 'https://api.cerebras.ai/v1/models', formato: 'openai', publico: false, conectavel: false, treina: false, rebaixado: 'teste de 30 dias' },
  { id: 'llamacpp', nome: 'llama.cpp (neste PC)', modelos: 'http://127.0.0.1:8080/v1/models', formato: 'openai', publico: true, conectavel: true, treina: false, local: true },
  { id: 'ollama', nome: 'Ollama (neste PC)', modelos: 'http://127.0.0.1:11434/api/tags', formato: 'ollama', publico: true, conectavel: true, treina: false, local: true },
  { id: 'lmstudio', nome: 'LM Studio (neste PC)', modelos: 'http://127.0.0.1:1234/v1/models', formato: 'openai', publico: true, conectavel: true, treina: false, local: true },
  { id: 'jan', nome: 'Jan (neste PC)', modelos: 'http://127.0.0.1:1337/v1/models', formato: 'openai', publico: true, conectavel: true, treina: false, local: true },
  { id: 'koboldcpp', nome: 'KoboldCpp (neste PC)', modelos: 'http://127.0.0.1:5001/v1/models', formato: 'openai', publico: true, conectavel: true, treina: false, local: true },
  { id: 'gpt4all', nome: 'GPT4All (neste PC)', modelos: 'http://127.0.0.1:4891/v1/models', formato: 'openai', publico: true, conectavel: true, treina: false, local: true }
]);
const REMOVIDOS = Object.freeze([
  { id: 'huggingface', nome: 'Hugging Face (grátis)', motivo: '402' },
  { id: 'puter', nome: 'Puter', motivo: 'termos' },
  { id: 'github', nome: 'GitHub Models', motivo: 'encerrado' },
  { id: 'chutes', nome: 'Chutes', motivo: 'pago' },
  { id: 'vercel', nome: 'Vercel AI Gateway', motivo: 'forma-de-pagamento' },
  { id: 'cohere', nome: 'Cohere', motivo: 'termos' },
  { id: 'pollinations', nome: 'Pollinations', motivo: 'sem-garantia-de-gratis' }
]);

/** Os IDs de uma resposta de lista de modelos, em qualquer um dos formatos conhecidos. */
function idsDe(formato, json) {
  if (!json) return [];
  let lista = [];
  if (formato === 'ollama') lista = (json.models || []).filter((m) => m && !m.remote_host && !m.remote_model).map((m) => m.name || m.model); // só os que rodam aqui
  else if (formato === 'cohere') lista = (json.models || []).map((m) => m && m.name);
  else if (formato === 'cloudflare') lista = (json.result || []).map((m) => m && m.name);
  else if (Array.isArray(json)) lista = json.map((m) => (typeof m === 'string' ? m : m && (m.id || m.name)));
  else lista = (json.data || []).map((m) => m && (m.id || m.name));
  return [...new Set(lista.filter((x) => typeof x === 'string' && x.length > 0 && x.length < 200))];
}

/** Os modelos pagos do catálogo que o provedor realmente lista. Sem lista (não deu para ler), devolve todos. */
function validarIds(catalogo, idsReais) {
  if (!Array.isArray(idsReais) || !idsReais.length) return [...catalogo];
  const reais = new Set(idsReais.map((x) => String(x).replace(/^models\//, '')));
  return catalogo.filter((m) => reais.has(m.id));
}

/**
 * createDiscovery({ fetch, chaves(id) -> { url?, headers? } | null, now })
 *  varrer({ locais }) -> [{ id, nome, estado: 'ok'|'precisa-chave'|'indisponivel', modelos: [ids], ms, rebaixado? }]
 */
function createDiscovery({ fetch, chaves = () => null, now = Date.now } = {}) {
  async function ler(p) {
    const extra = chaves(p.id);
    const url = (extra && extra.url) || p.modelos;
    if (p.fixos && extra) return { estado: 'ok', modelos: [...p.fixos], ms: 0 };
    if (!url) return { estado: extra ? 'indisponivel' : 'precisa-chave', modelos: [] };
    if (!extra && !p.publico) return { estado: 'precisa-chave', modelos: [] };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), p.local ? LOCAL_MS : REMOTO_MS);
    if (t.unref) t.unref();
    const t0 = now();
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: (extra && extra.headers) || {} });
      if (!r.ok) return { estado: r.status === 401 || r.status === 403 ? 'precisa-chave' : 'indisponivel', modelos: [], ms: now() - t0 };
      const json = await r.json().catch(() => null);
      return { estado: 'ok', modelos: idsDe(p.formato, json).slice(0, 400), ms: now() - t0 };
    } catch {
      return { estado: 'indisponivel', modelos: [], ms: now() - t0 };
    } finally { clearTimeout(t); }
  }
  async function varrer({ locais = true } = {}) {
    const alvo = PLATAFORMAS.filter((p) => locais || !p.local);
    const res = await Promise.all(alvo.map((p) => ler(p)));
    return alvo.map((p, i) => ({ id: p.id, nome: p.nome, conectavel: p.conectavel, treina: p.treina, local: Boolean(p.local), ...(p.rebaixado ? { rebaixado: p.rebaixado } : {}), ...res[i] }))
      .sort((a, b) => Number(Boolean(a.rebaixado)) - Number(Boolean(b.rebaixado)));
  }
  return { varrer, ler };
}

module.exports = { createDiscovery, idsDe, validarIds, PLATAFORMAS, REMOVIDOS };
