/*
 * IA na nuvem — provedores grátis além do OpenRouter (fase 2, fatia 5: o primeiro é o Groq). A parte pura: o endereço,
 * o formato da chave, quais modelos do provedor servem para conversar (e em que ordem) e como ler uma falha. Sem rede.
 *
 * Fila do plano (Provedores IA, "retomada cirúrgica"): os grátis do OpenRouter primeiro; se estiverem ocupados ou a cota
 * acabar, o próximo provedor saudável (Groq), continuando da mesma frase se o anterior caiu no meio.
 *
 * Groq (conferido na documentação em 08/12/2026): API compatível com a da OpenAI em api.groq.com/openai/v1, chave
 * "gsk_…" criada no console (sem cartão). O limite grátis é POR MODELO (pedidos por minuto e por dia), então um modelo
 * no limite não impede o próximo. retry-after (segundos) só vem no 429; x-ratelimit-*-requests é o do dia. Por
 * padrão, o Groq não guarda o que é enviado nas respostas (só registros de problema/abuso, até 30 dias).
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
    keysUrl: 'https://console.groq.com/keys'
  });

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
      .sort((a, b) => b.size - a.size || b.context - a.context || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(({ size, ...m }) => m);
  }

  /*
   * Falha no Groq. -> { kind, retryOther, stop, waitMs }
   *  - 'limite-modelo' (429): o limite grátis DESTE modelo (por minuto ou do dia): passa para o próximo modelo do Groq e
   *    deixa este de lado até o retry-after.
   *  - 'chave' (401/403): para o Groq (os outros provedores seguem).
   *  - 'modelo' (404, 400 de modelo): tenta outro e atualiza a lista.
   *  - 'ocupado' (5xx, 498 de capacidade, 413 grande demais, timeout): tenta outro.
   */
  function classifyGroq({ status, headers, body, timeout } = {}) {
    const h = (name) => {
      if (!headers) return null;
      if (typeof headers.get === 'function') return headers.get(name);
      return headers[name] ?? headers[name.toLowerCase()] ?? null;
    };
    const err = (body && body.error) || {};
    const code = Number(status || err.code) || 0;
    if (timeout || code === 0) return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0 };
    if (code === 401 || code === 403) return { kind: 'chave', retryOther: false, stop: true, waitMs: 0 };
    if (code === 429) {
      const retry = Number(h('retry-after'));
      const left = Number(h('x-ratelimit-remaining-requests'));
      // Sem retry-after: se o do dia zerou, espera 1 h (o reinício exato varia); senão, 1 min.
      const waitMs = Number.isFinite(retry) && retry > 0 ? Math.min(86400, retry) * 1000 : (h('x-ratelimit-remaining-requests') != null && left === 0 ? 3600000 : 60000);
      return { kind: 'limite-modelo', retryOther: true, stop: false, waitMs };
    }
    if (code === 404 || (code === 400 && /model/i.test(String(err.message || '')))) return { kind: 'modelo', retryOther: true, stop: false, waitMs: 0 };
    if (code === 413 || code === 498 || code >= 500) return { kind: 'ocupado', retryOther: true, stop: false, waitMs: 0 };
    return { kind: 'erro', retryOther: false, stop: true, waitMs: 0 };
  }

  return { GROQ, rankGroq, classifyGroq };
});
