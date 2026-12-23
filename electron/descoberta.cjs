/*
 * Descobertas na internet (rodada 0.11.14; várias fontes desde a 0.11.19): junta o que cada fonte achou
 * (descoberta-fontes.cjs) e pede para a IA conectada, a mesma fila da Conversa, ler os resultados. As regras do que vale
 * ficam em src/cortex/descoberta.js; quem decide quando rodar é o Cortex.
 */
const D = require('../src/cortex/descoberta.js');
const F = require('../src/cortex/fontes-descoberta.js');
const { fontesDo } = require('./descoberta-fontes.cjs');
const { t } = require('../src/i18n.js');

const RESULTADOS = 14; // o que cabe no pedido junto com o catálogo do Laboratório

function createDescoberta({ fetch, ia, context = async () => ({}), log = () => {}, timeoutMs = 20000, now = Date.now, versao, sdk }) {
  /** -> { ok, ideas, results, reason? } */
  async function run({ knobs = [], signal } = {}) {
    const pc = (await context().catch(() => ({}))) || {};
    const fontes = fontesDo(pc, { fetch, timeoutMs, now, versao, sdk });
    const listas = await Promise.all(fontes.map((f) => f.buscar(signal).catch((e) => {
      if (!signal?.aborted) log('descoberta', `${f.id}: ${(e && e.message) || e}`);
      return [];
    })));
    const results = F.intercalar(listas, RESULTADOS);
    if (signal?.aborted) return { ok: false, ideas: [], results, reason: 'cancelado' };
    if (!results.length) return { ok: false, ideas: [], results, reason: t('descoberta.semNada') };
    let out;
    try {
      out = await ia.duasEtapas(D.prompt(pc, results, knobs), { signal, maxTokens: 900, freeOnly: true, origem: 'cortex', esquema: D.RESPOSTA });
    } catch (e) {
      return { ok: false, ideas: [], results, reason: (e && e.message) || t('descoberta.iaNaoRespondeu') };
    }
    const ideas = D.parseIdeas(out && out.text, { results, knobs });
    return { ok: true, ideas, results, model: out && out.model, via: out && out.via };
  }

  return { run };
}

module.exports = { createDescoberta };
