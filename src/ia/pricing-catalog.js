/*
 * Catálogo de preços das chaves pagas (0.11.18, item 34): US$ por 1 milhão de tokens, com as viradas de preço que o
 * provedor já anunciou. Serve para o teto local e para o simulador; não é a fatura. Puro: sem rede e sem relógio próprio
 * (quem chama passa a hora).
 *
 * Conferido em 22/12/2026 nas páginas oficiais: Google (ai.google.dev/gemini-api/docs/pricing), OpenAI
 * (developers.openai.com/api/docs/pricing) e Anthropic (platform.claude.com). O gemini-3.8-flash dobra em 01/01/2027.
 *
 * Cada modelo: in, out e lido (entrada que veio do cache). Sem "lido", o cache conta como entrada cheia: na dúvida, o
 * teto erra para cima. longo: { acima, in, out } vale para o pedido inteiro quando a entrada passa de "acima" tokens.
 * viradas: [{ em, in, out, lido }] em ordem de data. tokens: quanto o separador de texto do modelo rende a mais que a
 * conta comum (os Claude 5 contam ~30% mais para o mesmo texto).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoIaPrecos = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DIA = 86400000;
  const MARGEM = 1.3; // o pré-voo soma 30%: tokens e preço são estimativas
  const ESCRITA = 1.25; // gravar no cache custa 25% a mais que a entrada (Anthropic, 5 min)
  const AVISO_VIRADA = 45 * DIA;

  const congelar = (m) => Object.freeze({ ...m, viradas: Object.freeze((m.viradas || []).map((v) => Object.freeze({ ...v }))) });
  const MODELOS = Object.freeze([
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', in: 2, out: 10, lido: 0.1 },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', in: 1, out: 5, lido: 0.05 },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', in: 0.1, out: 0.5, lido: 0.01 },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', in: 0.75, out: 3.75, lido: 0.075, viradas: [{ em: Date.UTC(2027, 0, 1), in: 1.5, out: 7.5, lido: 0.15 }] },
    { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', in: 1.5, out: 9 },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', in: 1.25, out: 10, longo: { acima: 200000, in: 2.5, out: 15 } },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', in: 0.3, out: 2.5 },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', in: 0.1, out: 0.5, lido: 0.01, longo: { acima: 100000, in: 0.5, out: 2.5 }, tokens: 1.3 },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', in: 2, out: 10, lido: 0.1, tokens: 1.3 },
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', in: 4, out: 20, lido: 0.2, tokens: 1.3 }
  ].map((m) => congelar(m)));

  const modelo = (id) => MODELOS.find((m) => m.id === id) || null;
  const achar = (m) => (typeof m === 'string' ? modelo(m) : m) || null;

  /** O preço que vale na hora t para uma entrada desse tamanho. -> { in, out, lido, escrito } | null */
  function precoEm(qual, t, inTokens = 0) {
    const m = achar(qual);
    if (!m) return null;
    let p = m;
    for (const v of m.viradas || []) if (t >= v.em) p = v;
    if (m.longo && inTokens > m.longo.acima) p = m.longo;
    return { in: p.in, out: p.out, lido: Number.isFinite(p.lido) ? p.lido : p.in, escrito: p.in * ESCRITA };
  }

  /** A próxima virada anunciada, dentro da janela de aviso. -> { em, antes, depois, vezes } | null */
  function proximaVirada(qual, t, janela = AVISO_VIRADA) {
    const m = achar(qual);
    const v = ((m && m.viradas) || []).find((x) => x.em > t && x.em - t <= janela);
    if (!v) return null;
    const antes = precoEm(m, t);
    return { em: v.em, antes: { in: antes.in, out: antes.out }, depois: { in: v.in, out: v.out }, vezes: Math.round((v.in / antes.in) * 100) / 100 };
  }

  const LARGAS = /[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff66-\uff9d]/g;
  /** Tokens de um texto, sem o separador do provedor: ~4 letras por token; chinês, japonês e coreano, 1 por letra. */
  function estimarTokens(texto, qual) {
    const s = String(texto || '');
    const largas = (s.match(LARGAS) || []).length;
    const m = achar(qual);
    return Math.ceil((largas + (s.length - largas) / 4) * ((m && m.tokens) || 1));
  }

  /** Custo em US$ de um uso: { inTokens (tudo o que entrou), lidos, escritos (as partes do cache), outTokens }. */
  function custo(qual, { inTokens = 0, outTokens = 0, lidos = 0, escritos = 0 } = {}, t = 0) {
    const p = precoEm(qual, t, inTokens);
    if (!p) return 0;
    const cheios = Math.max(0, inTokens - lidos - escritos);
    return (cheios * p.in + lidos * p.lido + escritos * p.escrito + outTokens * p.out) / 1e6;
  }

  /** O pior caso de um pedido, antes de mandar: o texto que vai, o limite de saída e +30%. -> { inTokens, outTokens, usd } */
  function preVoo(qual, { texto = '', maxTokens = 0 }, t) {
    const inTokens = Math.ceil(estimarTokens(texto, qual) * MARGEM);
    const outTokens = Math.ceil(maxTokens);
    // A entrada pode ir toda para o cache (escrita custa mais): o pior caso conta assim.
    return { inTokens, outTokens, usd: custo(qual, { inTokens, outTokens, escritos: inTokens }, t) };
  }

  return { MARGEM, MODELOS, modelo, precoEm, proximaVirada, estimarTokens, custo, preVoo };
});
