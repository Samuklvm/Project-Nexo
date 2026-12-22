/*
 * O que cada modelo recusa com HTTP 400 (0.11.18, item 35), para o pedido já sair limpo:
 *  - supportsPrefill: aceitar que a última mensagem seja da própria IA, para ela continuar dali. Os Claude recusam desde
 *    o Opus/Sonnet 4.6, o Haiku 5.5 e toda a linha Fable;
 *  - supportsSampling: aceitar temperature, top_p e top_k. Os Claude recusam desde o Opus 4.7, o Sonnet 5 e o Haiku 5.5;
 *    os GPT que raciocinam (5 em diante) e a série o também.
 * Vale para o ID direto do provedor e para o do OpenRouter ("anthropic/claude-opus-4.6"). Um Claude que o Nexo ainda
 * não conhece conta como novo: recusar o campo não quebra nada, mandar quebra.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoIaCapacidades = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const CONTINUE = 'Continue exatamente de onde a resposta acima parou, sem repetir nada.';
  const AMOSTRAGEM = ['temperature', 'top_p', 'top_k'];
  const PREFILL_ATE = { opus: 4.6, sonnet: 4.6, haiku: 5 }; // a partir desta versão, recusa
  const AMOSTRAGEM_ATE = { opus: 4.7, sonnet: 5, haiku: 5 };

  /** "claude-opus-4-6" ou "anthropic/claude-opus-4.6" -> { familia, versao }; os Claude 3 ("claude-3-5-sonnet") -> versão 3. */
  function claude(id) {
    const s = String(id || '').toLowerCase();
    if (!/(?:^|\/)claude-/.test(s)) return null;
    if (/claude-(?:instant|[123](?:[.-]|$))/.test(s)) return { familia: 'antigo', versao: 3 };
    const m = /claude-([a-z]+)-(\d+)(?:[.-](\d)(?!\d))?/.exec(s);
    return m ? { familia: m[1], versao: Number(`${m[2]}.${m[3] || 0}`) } : { familia: 'novo', versao: 99 };
  }
  function aceita(id, ate) {
    const c = claude(id);
    if (!c) return true;
    if (c.familia === 'antigo') return true;
    return c.familia in ate ? c.versao < ate[c.familia] : false; // Fable, Mythos e o que vier
  }
  const supportsPrefill = (id) => aceita(id, PREFILL_ATE);
  const supportsSampling = (id) => aceita(id, AMOSTRAGEM_ATE) && !/(?:^|\/)(?:gpt-(?:[5-9]|\d\d)|o[1-9])(?:[.-]|$)/i.test(String(id || ''));

  /** O pedido sem o que o modelo recusa. Não muda o objeto recebido; devolve ele mesmo quando não há o que tirar. */
  function sanear(body) {
    let out = body;
    if (!supportsSampling(body.model) && AMOSTRAGEM.some((k) => k in body)) {
      out = { ...out };
      for (const k of AMOSTRAGEM) delete out[k];
    }
    const ultima = Array.isArray(body.messages) ? body.messages[body.messages.length - 1] : null;
    if (ultima && ultima.role === 'assistant' && !supportsPrefill(body.model)) out = { ...out, messages: [...body.messages, { role: 'user', content: CONTINUE }] };
    return out;
  }
  return { CONTINUE, supportsPrefill, supportsSampling, sanear };
});
