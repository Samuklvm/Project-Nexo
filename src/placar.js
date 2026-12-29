/*
 * O placar do Diário (v0.11.21, item 34): quantas mudanças foram feitas, quantas têm ganho medido, quantas voltaram e
 * quanto espaço foi liberado. Os ganhos nunca são somados: cada um foi medido sozinho, e dois de 3% não dão 6%.
 * O Diário guarda as últimas 100 linhas; o que sai dele entra numa conta à parte (`somar`), para o total não encolher.
 *
 *   ganhosLimpos(lista) → [{ tipo, antes, depois } | { tipo, pct }]     o que o Diário aceita guardar
 *   ganhosDe(entrada) → idem, também das medições da troca de plano de energia
 *   contar(entradas) → { feitas, medidas, voltaram, liberado, desde } · somar(a, b)
 *   valendo(entradas, limite) → [{ id, at, titulo, ganho }]            um por assunto, o mais novo primeiro
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoPlacar = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const finito = (n) => typeof n === 'number' && Number.isFinite(n);
  const TIPO = /^[a-zA-Z]{2,20}$/;
  const MAX = 9;

  function ganhosLimpos(lista) {
    return (Array.isArray(lista) ? lista : []).flatMap((g) => {
      if (typeof g?.tipo !== 'string' || !TIPO.test(g.tipo)) return [];
      if (finito(g.antes) && finito(g.depois)) return [{ tipo: g.tipo, antes: g.antes, depois: g.depois }];
      return finito(g.pct) ? [{ tipo: g.tipo, pct: g.pct }] : [];
    }).slice(0, MAX);
  }
  function ganhosDe(entrada) {
    const daTroca = ['single', 'multi'].filter((nucleos) => entrada.measure?.[nucleos]?.verdict === 'melhorou').map((tipo) => ({ tipo, pct: entrada.measure[tipo].deltaPct }));
    return ganhosLimpos([...(entrada.ganhos || []), ...daTroca]);
  }
  /** O que a otimização anotou como melhora além do ruído. */
  const daComparacao = (comparacao) => ganhosLimpos(Object.entries(comparacao || {}).filter(([, c]) => c?.verdict === 'melhorou')
    .map(([tipo, c]) => (tipo.startsWith('gateway') || tipo.startsWith('internet') ? { tipo, antes: c.before, depois: c.after } : { tipo, pct: c.deltaPct })));

  const vazio = () => ({ feitas: 0, medidas: 0, voltaram: 0, liberado: 0, desde: 0 });
  /** Limpeza conta espaço; mudança é o que tem volta (as placas, linha por linha, já estão dentro da otimização delas). */
  function contar(entradas) {
    const total = vazio();
    for (const e of entradas) {
      if (e.status === 'failed' || e.actionId === 'opt-irq') continue;
      const bytes = e.after?.bytesFreed;
      if (finito(bytes)) total.liberado += Math.max(0, bytes);
      else if (e.reversible === true) {
        total.feitas += 1;
        if (e.status === 'reverted') total.voltaram += 1;
        else if (ganhosDe(e).length) total.medidas += 1;
      } else continue;
      if (e.at > 0) total.desde = Math.min(total.desde || e.at, e.at);
    }
    return total;
  }
  function somar(a, b) {
    const [x, y] = [a, b].map((v) => Object.fromEntries(Object.keys(vazio()).map((chave) => [chave, finito(v?.[chave]) ? Math.max(0, v[chave]) : 0])));
    return { feitas: x.feitas + y.feitas, medidas: x.medidas + y.medidas, voltaram: x.voltaram + y.voltaram, liberado: x.liberado + y.liberado, desde: Math.min(x.desde || y.desde, y.desde || x.desde) };
  }

  function valendo(entradas, limite = 6) {
    const vistos = new Set();
    return entradas.filter((e) => e.status === 'applied').sort((a, b) => b.at - a.at)
      .flatMap((e) => ganhosDe(e).map((ganho) => ({ id: e.id, at: e.at, titulo: e.title, ganho })))
      .filter(({ ganho }) => !vistos.has(ganho.tipo) && vistos.add(ganho.tipo)).slice(0, limite);
  }

  return { contar, daComparacao, ganhosDe, ganhosLimpos, somar, valendo };
});
