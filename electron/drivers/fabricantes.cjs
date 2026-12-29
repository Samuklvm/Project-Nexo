/*
 * As listas dos próprios fabricantes das peças (v0.11.21, item 53): a da Intel (drivers/intel.cjs) e as páginas da AMD
 * (drivers/amd.cjs). A da NVIDIA responde na hora e fica em electron/drivers.cjs.
 *
 * createFabricantes({ fetchBytes, now }) → { lookup({ aparelhos, build, linhasAmd, force }), settled() }
 *   lookup() responde na hora, com o que já se sabe:
 *   { pending, intel: null|{ at, erro, drivers }, amd: { rdna|polaris|chipset: { at, erro, version, date, size } } }
 *   Só pergunta ao fabricante que tem peça neste PC. Cada endereço vale por 6 h; se falhar, tenta de novo em 30 min.
 */
'use strict';
const Intel = require('./intel.cjs');
const Amd = require('./amd.cjs');

const TTL = 6 * 3600 * 1000;
const FALHA_TTL = 30 * 60 * 1000;
const DE_NOVO_MS = 60 * 1000;
const MB = 1024 * 1024;

/** Uma pergunta que corre em segundo plano e guarda a última resposta. */
function criarPergunta(fazer, now) {
  let ultima = null; // { at, erro, valor }
  let emCurso = null;
  const validade = (force) => { if (force) return DE_NOVO_MS; return ultima.erro ? FALHA_TTL : TTL; };
  return {
    ver(force) {
      if (!emCurso && (!ultima || now() - ultima.at >= validade(force))) {
        // Uma falha não apaga o que já se sabia: a lista de ontem ainda serve.
        emCurso = fazer().then((valor) => { ultima = { at: now(), erro: !valor, valor: valor || ultima?.valor || null }; }, () => { ultima = { at: now(), erro: true, valor: ultima?.valor || null }; })
          .finally(() => { emCurso = null; });
      }
      return { pending: emCurso !== null, at: ultima?.at ?? null, erro: ultima?.erro === true, valor: ultima?.valor ?? null };
    },
    fim: () => Promise.resolve(emCurso)
  };
}

function createFabricantes({ fetchBytes, now = () => Date.now() }) {
  const perguntas = new Map();
  function perguntar(chave, fazer, force) {
    if (!perguntas.has(chave)) perguntas.set(chave, criarPergunta(fazer, now));
    return perguntas.get(chave).ver(force);
  }
  function intel(aparelhos, build, force) {
    if (!Intel.windowsDe(build) || !Intel.temIntel(aparelhos)) return null;
    const r = perguntar(`intel-${build}`, async () => Intel.doFeed(await fetchBytes(Intel.FEED, { domains: Intel.FEED_HOSTS, maxBytes: 8 * MB, timeoutMs: 45000 }), build), force);
    return { pending: r.pending, at: r.at, erro: r.erro, drivers: r.valor ? Intel.paraPecas(r.valor, aparelhos) : [] };
  }
  function amd(linha, build, force) {
    const win11 = build >= 22000;
    const r = perguntar(`amd-${linha}-${win11}`, async () => Amd.daPagina((await fetchBytes(Amd.PAGINAS[linha], { domains: Amd.HOSTS, maxBytes: 3 * MB, timeoutMs: 30000 })).toString('utf8'), linha, { win11 }), force);
    return { pending: r.pending, at: r.at, erro: r.erro, ...r.valor };
  }
  return {
    lookup({ aparelhos, build, linhasAmd = [], force = false }) {
      const daIntel = intel(aparelhos, build, force);
      const daAmd = Object.fromEntries(linhasAmd.map((linha) => [linha, amd(linha, build, force)]));
      return { pending: [daIntel, ...Object.values(daAmd)].some((r) => r?.pending), intel: daIntel, amd: daAmd };
    },
    settled: () => Promise.all([...perguntas.values()].map((p) => p.fim()))
  };
}

module.exports = { createFabricantes };
