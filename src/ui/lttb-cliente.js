/*
 * Lado da tela do LTTB em worker (v0.11.18, item 10).
 *
 * criarCliente({ url, criarWorker }) → { reduzir(pontos, limite) → Promise<[[x, y], ...]>, fechar() }.
 *   - Até NexoLttb.LIMIAR_WORKER pontos, reduz na hora (é rápido e evita a ida e volta).
 *   - Acima, manda xs/ys em Float64Array transferidos ao worker e remonta os pontos pelos índices.
 *   - Sem worker (o navegador não deixou abrir, ou ele caiu), reduz aqui mesmo: nunca deixa o gráfico sem desenho.
 * Séries com buracos (y null) passam pelo caminho com trechos (NexoLttb.lttb), que já é rápido o bastante na tela.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lttb.js'));
  else root.NexoLttbCliente = factory(root.NexoLttb);
})(typeof self !== 'undefined' ? self : this, (Lttb) => {
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);

  function criarCliente({ url = 'src/ui/lttb-worker.js', criarWorker = null } = {}) {
    let worker = null;
    let falhou = false;
    let seq = 0;
    const pendentes = new Map();

    function abrir() {
      if (worker || falhou) return worker;
      try {
        worker = typeof criarWorker === 'function' ? criarWorker(url) : new Worker(url);
        worker.onmessage = (event) => {
          const { id, indices, erro } = event.data || {};
          const p = pendentes.get(id);
          if (!p) return;
          pendentes.delete(id);
          if (erro || !indices) p.resolve(Lttb.lttb(p.pontos, p.limite));
          else p.resolve(Array.from(indices, (i) => p.pontos[i]));
        };
        worker.onerror = () => {
          falhou = true;
          worker = null;
          for (const p of pendentes.values()) p.resolve(Lttb.lttb(p.pontos, p.limite));
          pendentes.clear();
        };
      } catch {
        falhou = true;
        worker = null;
      }
      return worker;
    }

    function reduzir(pontos, limite) {
      if (!Array.isArray(pontos) || pontos.length <= limite) return Promise.resolve(pontos);
      const semBuraco = pontos.every((p) => finite(p[1]));
      if (!semBuraco || !Lttb.precisaWorker(pontos.length) || !abrir()) return Promise.resolve(Lttb.lttb(pontos, limite));
      const xs = new Float64Array(pontos.length);
      const ys = new Float64Array(pontos.length);
      for (let i = 0; i < pontos.length; i += 1) { xs[i] = pontos[i][0]; ys[i] = pontos[i][1]; }
      seq += 1;
      const id = seq;
      return new Promise((resolve) => {
        pendentes.set(id, { resolve, pontos, limite });
        worker.postMessage({ id, xs, ys, limite }, [xs.buffer, ys.buffer]);
      });
    }

    function fechar() {
      if (worker) { try { worker.terminate(); } catch { /* já fechado */ } }
      worker = null;
      for (const p of pendentes.values()) p.resolve(Lttb.lttb(p.pontos, p.limite));
      pendentes.clear();
    }

    return { reduzir, fechar, pendentes: () => pendentes.size };
  }

  return { criarCliente };
});
