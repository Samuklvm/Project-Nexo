/*
 * Grafo grosseiro do Gêmeo Digital (v0.11.18, item 15 do Motor RAGE; ideia de US11684855B2).
 *
 * O mapa de relações (src/cortex/relations.js) cresce em cadeias: temp_cpu → clock_queda → cpu → travadas. Para desenhar
 * e para sincronizar, uma cadeia linear (nós do meio com exatamente uma entrada e uma saída) vira uma aresta só, que
 * lembra por onde passa (via) e as arestas originais que resume. Nada se perde: expandir(id) devolve as originais.
 *
 * engrossar(arestas, { manter }) → { arestas, nos, mapa, expandir }
 *   arestas: [{ id, from, to, weight?, ... }] (as do relations.createMap().edges()).
 *   manter:  nós que nunca somem no meio de uma cadeia (os sintomas que a pessoa está vendo, por exemplo).
 *   peso da aresta grossa = o produto dos pesos (a força de uma cadeia causal é a do elo inteiro).
 * Ciclos puros (a → b → a) ficam como estão: não há por onde começar a cadeia.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoCoarseGraph = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const peso = (e) => (typeof e.weight === 'number' && Number.isFinite(e.weight) ? e.weight : 1);

  function engrossar(arestas, { manter = [] } = {}) {
    const lista = (Array.isArray(arestas) ? arestas : []).filter((e) => e && e.from != null && e.to != null && e.from !== e.to);
    const fixos = new Set(manter);
    const entra = new Map();
    const sai = new Map();
    for (const e of lista) {
      if (!sai.has(e.from)) sai.set(e.from, []);
      if (!entra.has(e.to)) entra.set(e.to, []);
      sai.get(e.from).push(e);
      entra.get(e.to).push(e);
    }
    const nos = new Set(lista.flatMap((e) => [e.from, e.to]));
    // nó de passagem: uma entrada, uma saída, não é fixo e não volta para si mesmo
    const passagem = (no) => !fixos.has(no) && (entra.get(no) || []).length === 1 && (sai.get(no) || []).length === 1
      && entra.get(no)[0].from !== sai.get(no)[0].to;

    const usadas = new Set();
    const grossas = [];
    const mapa = new Map(); // id original → id grosso
    for (const e of lista) {
      if (usadas.has(e.id) || passagem(e.from)) continue; // a cadeia começa num nó que não é de passagem
      const cadeia = [e];
      let atual = e;
      while (passagem(atual.to) && !usadas.has(sai.get(atual.to)[0].id) && !cadeia.includes(sai.get(atual.to)[0])) {
        atual = sai.get(atual.to)[0];
        cadeia.push(atual);
      }
      for (const c of cadeia) usadas.add(c.id);
      const id = cadeia.length === 1 ? e.id : cadeia.map((c) => c.id).join('|');
      const via = cadeia.slice(0, -1).map((c) => c.to);
      grossas.push({ ...e, id, to: atual.to, via, weight: cadeia.reduce((p, c) => p * peso(c), 1), originais: cadeia.map((c) => c.id) });
      for (const c of cadeia) mapa.set(c.id, id);
    }
    // o que sobrou é ciclo puro de nós de passagem: fica como está
    for (const e of lista) {
      if (usadas.has(e.id)) continue;
      grossas.push({ ...e, via: [], originais: [e.id] });
      mapa.set(e.id, e.id);
    }
    const restantes = new Set(grossas.flatMap((g) => [g.from, g.to]));
    const porId = new Map(grossas.map((g) => [g.id, g]));
    return {
      arestas: grossas,
      nos: [...restantes],
      escondidos: [...nos].filter((no) => !restantes.has(no)),
      mapa,
      expandir: (id) => (porId.get(id) ? porId.get(id).originais.slice() : [])
    };
  }

  return { engrossar };
});
