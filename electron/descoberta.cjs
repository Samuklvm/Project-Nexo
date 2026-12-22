/*
 * Descobertas na internet (rodada 0.11.14): a parte com rede. Busca na API aberta do Stack Exchange (Super User) com
 * o nome do sistema e do processador, e pede para a IA conectada (OpenRouter ou Groq, a mesma fila da Conversa) ler os
 * resultados. As regras do que vale ficam em src/cortex/descoberta.js; quem decide quando rodar é o Cortex.
 */
const D = require('../src/cortex/descoberta.js');
const { t } = require('../src/i18n.js');

function createDescoberta({ fetch, ia, context = async () => ({}), log = () => {}, timeoutMs = 20000 }) {
  async function search(q, signal) {
    const url = `${D.SOURCE.api}?${new URLSearchParams({ order: 'desc', sort: 'relevance', q, site: D.SOURCE.site, pagesize: '6' })}`;
    const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: sig });
    if (!r || !r.ok) throw new Error(t('descoberta.buscaRespondeu', { status: r?.status ?? '-' }));
    return D.parseResults(await r.json());
  }

  /** -> { ok, ideas, results, reason? } */
  async function run({ knobs = [], signal } = {}) {
    const pc = (await context().catch(() => ({}))) || {};
    const results = [];
    for (const q of D.queries(pc)) {
      try {
        // eslint-disable-next-line no-await-in-loop -- poucas buscas, uma de cada vez (a API pede calma)
        for (const r of await search(q, signal)) if (!results.some((x) => x.id === r.id)) results.push(r);
      } catch (e) {
        if (signal && signal.aborted) return { ok: false, ideas: [], results, reason: 'cancelado' };
        log('descoberta', `busca "${q}": ${(e && e.message) || e}`);
      }
    }
    if (!results.length) return { ok: false, ideas: [], results, reason: t('descoberta.semNada') };
    let out;
    try {
      out = await ia.ask(D.prompt(pc, results.slice(0, 14), knobs), { signal, maxTokens: 900, freeOnly: true, origem: 'cortex', esquema: D.RESPOSTA });
    } catch (e) {
      return { ok: false, ideas: [], results, reason: (e && e.message) || t('descoberta.iaNaoRespondeu') };
    }
    const ideas = D.parseIdeas(out && out.text, { results, knobs });
    return { ok: true, ideas, results, model: out && out.model, via: out && out.via };
  }

  return { run };
}

module.exports = { createDescoberta };
