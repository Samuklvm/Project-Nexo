/*
 * O catálogo de IAs da CDN (0.11.19, item 54). A lista pública de modelos do OpenRouter é grande e muda pouco: o fluxo
 * .github/workflows/cdn.yml a lê uma vez por todos e publica ai-catalog.json, já enxuta. O PC só confere a ETag (304 sem
 * corpo). O mesmo leitor serve aos dois lados: quem publica (scripts/cdn-build.mjs) e quem precisa ir direto à fonte.
 *
 *  - Preço muda: a lista leva a janela de 6 h em que foi lida (em) e, com mais de 12 h, o app não a usa e pergunta ao
 *    OpenRouter como antes. Assim um fluxo parado nunca segura no "grátis" um modelo que virou pago.
 *  - A lista não traz chave nem ordem nenhuma: só o que cada modelo é. Quem decide o que é grátis continua no app
 *    (src/ia/models.js).
 */
'use strict';

const JANELA = 6 * 3600 * 1000;
const VALE = 12 * 3600 * 1000;
const MAX_PAGINAS = 6;
const API = 'https://openrouter.ai/api/v1';
const PARAMS = ['tools', 'structured_outputs', 'response_format', 'reasoning', 'include_reasoning'];

/** Só os campos que a escolha usa. */
const enxuto = (m) => ({
  id: m.id, name: m.name, created: m.created, context_length: m.context_length, expiration_date: m.expiration_date || null,
  pricing: m.pricing ? { prompt: m.pricing.prompt, completion: m.pricing.completion, request: m.pricing.request } : null,
  architecture: m.architecture ? { input_modalities: m.architecture.input_modalities, output_modalities: m.architecture.output_modalities } : null,
  supported_parameters: Array.isArray(m.supported_parameters) ? m.supported_parameters.filter((p) => PARAMS.includes(p)) : []
});

/** O endereço da próxima página, só dentro da API do OpenRouter. */
function proxima(link) {
  if (typeof link !== 'string') return null;
  if (link.startsWith(`${API}/models`)) return link.slice(API.length);
  return link.startsWith('/models') ? link : null;
}

/** Todas as páginas da lista. pedir(caminho) → o JSON, ou null se falhou. completo: false quando parou no meio. */
async function lerOpenRouter(pedir, maxPaginas = MAX_PAGINAS) {
  const lista = [];
  let caminho = '/models';
  for (let pagina = 0; caminho && pagina < maxPaginas; pagina += 1) {
    // eslint-disable-next-line no-await-in-loop -- páginas em sequência (o "próximo" vem na resposta)
    const json = await pedir(caminho);
    if (!Array.isArray(json?.data)) return { lista, completo: false };
    for (const m of json.data) if (typeof m?.id === 'string' && !m.id.startsWith('~') && !m.alias_target) lista.push(enxuto(m));
    caminho = proxima(json.links?.next);
  }
  return { lista, completo: !caminho };
}

/** A forma do arquivo publicado. */
const formato = (doc) => doc?.v === 1 && Number.isInteger(doc.em) && Array.isArray(doc.openrouter)
  && doc.openrouter.every((m) => typeof m?.id === 'string' && Array.isArray(m.supported_parameters));

/** A lista ainda serve? Vazia, velha ou com data do futuro (relógio errado aqui ou lá), não. */
const vale = (doc, agora) => formato(doc) && doc.openrouter.length > 0 && Math.abs(agora - doc.em) <= VALE;

const janelaDe = (agora) => Math.floor(agora / JANELA) * JANELA;

module.exports = { API, JANELA, VALE, enxuto, formato, janelaDe, lerOpenRouter, vale };
