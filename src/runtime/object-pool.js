/*
 * ObjectPool<T> (v0.11.18, item 6 do Motor RAGE): reaproveita objetos de vida curta (partículas do céu, eventos de
 * interface, buffers binários) em vez de criar um novo a cada quadro e deixar o velho para o coletor de lixo.
 *
 * createPool({ create, reset, max, prealloc }):
 *   acquire()      → um objeto livre (ou novo, se acabou)
 *   release(obj)   → devolve; reset(obj) limpa antes de guardar. Acima de `max` livres, o objeto é largado.
 *                    Devolver duas vezes o mesmo objeto é ignorado (senão dois donos dividiriam o mesmo objeto).
 *   stats()        → { criados, reusados, largados, livres, emUso }
 *
 * createBufferPool(bytes, max): o caso dos buffers binários (Uint8Array do mesmo tamanho, zerados ao devolver).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoObjectPool = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const MAX_PADRAO = 256;

  function createPool({ create, reset = null, max = MAX_PADRAO, prealloc = 0 } = {}) {
    if (typeof create !== 'function') throw new TypeError('createPool precisa de create()');
    const teto = Math.max(1, Math.floor(Number(max)) || MAX_PADRAO);
    const livres = [];
    const guardados = new WeakSet(); // os que estão em `livres` (detecta devolução repetida)
    let criados = 0;
    let reusados = 0;
    let largados = 0;
    let emUso = 0;

    function novo() { criados += 1; return create(); }
    for (let i = 0; i < Math.min(teto, Math.max(0, Math.floor(Number(prealloc)) || 0)); i += 1) {
      const o = novo();
      livres.push(o);
      if (o !== null && typeof o === 'object') guardados.add(o);
    }

    function acquire() {
      emUso += 1;
      if (livres.length) {
        const o = livres.pop();
        if (o !== null && typeof o === 'object') guardados.delete(o);
        reusados += 1;
        return o;
      }
      return novo();
    }

    function release(o) {
      if (o === null || typeof o !== 'object') return false;
      if (guardados.has(o)) return false; // já devolvido
      emUso = Math.max(0, emUso - 1);
      if (livres.length >= teto) { largados += 1; return false; }
      if (reset) reset(o);
      livres.push(o);
      guardados.add(o);
      return true;
    }

    /** Larga todos os livres (a tela foi fechada, o modo leve ligou). */
    function drain() {
      for (const o of livres) if (o !== null && typeof o === 'object') guardados.delete(o);
      largados += livres.length;
      livres.length = 0;
    }

    const stats = () => ({ criados, reusados, largados, livres: livres.length, emUso });
    return { acquire, release, drain, stats, max: teto };
  }

  function createBufferPool(bytes, max = 32) {
    const n = Math.max(1, Math.floor(Number(bytes)) || 1);
    return createPool({ create: () => new Uint8Array(n), reset: (b) => b.fill(0), max });
  }

  return { createPool, createBufferPool, MAX_PADRAO };
});
