/*
 * Downsampling LTTB (Largest-Triangle-Three-Buckets, Steinarsson 2013) — v0.11.18, item 10 do Motor RAGE.
 *
 * Reduz uma série a `limite` pontos mantendo o desenho: em cada balde fica o ponto que forma o maior triângulo com o
 * escolhido do balde anterior e a média do próximo. Diferente da média por balde, os picos e os vales sobrevivem (um
 * pico de 100% de processador não vira 40% no gráfico).
 *
 *   lttbIndices(xs, ys, limite) → Uint32Array com os índices escolhidos (o caminho rápido, sem objetos: é o que roda
 *                                 no worker sobre milhões de pontos, com xs/ys em Float64Array transferidos).
 *   lttb(pontos, limite)        → [[x, y], ...] para os gráficos da tela. Buracos (y null ou NaN) ficam: a série é
 *                                 dividida nos buracos, cada trecho recebe pontos na proporção do tamanho e um [x, null]
 *                                 marca o buraco entre eles (a curva não liga dois trechos que não se tocam).
 *   precisaWorker(n)            → true acima de LIMIAR_WORKER pontos (aí a tela manda para src/ui/lttb-worker.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoLttb = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const LIMIAR_WORKER = 50000;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);

  function lttbIndices(xs, ys, limite) {
    const n = Math.min(xs.length, ys.length);
    const alvo = Math.max(0, Math.floor(limite));
    if (alvo >= n) return Uint32Array.from({ length: n }, (_, i) => i);
    if (alvo === 0) return new Uint32Array(0);
    if (alvo === 1) return Uint32Array.of(0);
    if (alvo === 2) return Uint32Array.of(0, n - 1);
    const out = new Uint32Array(alvo);
    const balde = (n - 2) / (alvo - 2);
    let a = 0;
    out[0] = 0;
    for (let b = 0; b < alvo - 2; b += 1) {
      // média do próximo balde (o último usa o ponto final)
      const ini = Math.floor((b + 1) * balde) + 1;
      const fim = Math.min(n, Math.floor((b + 2) * balde) + 1);
      let mx = 0;
      let my = 0;
      const cont = Math.max(1, fim - ini);
      for (let i = ini; i < fim; i += 1) { mx += xs[i]; my += ys[i]; }
      if (fim <= ini) { mx = xs[n - 1]; my = ys[n - 1]; } else { mx /= cont; my /= cont; }
      // o ponto deste balde com o maior triângulo
      const de = Math.floor(b * balde) + 1;
      const ate = Math.floor((b + 1) * balde) + 1;
      const ax = xs[a];
      const ay = ys[a];
      let maior = -1;
      let escolhido = de;
      for (let i = de; i < ate; i += 1) {
        const area = Math.abs((ax - mx) * (ys[i] - ay) - (ax - xs[i]) * (my - ay));
        if (area > maior) { maior = area; escolhido = i; }
      }
      out[b + 1] = escolhido;
      a = escolhido;
    }
    out[alvo - 1] = n - 1;
    return out;
  }

  /** Divide a série nos buracos: [[inicio, fim), ...] dos trechos com y finito. */
  function trechos(pontos) {
    const out = [];
    let ini = -1;
    for (let i = 0; i < pontos.length; i += 1) {
      const ok = finite(pontos[i][1]);
      if (ok && ini < 0) ini = i;
      if (!ok && ini >= 0) { out.push([ini, i]); ini = -1; }
    }
    if (ini >= 0) out.push([ini, pontos.length]);
    return out;
  }

  function lttb(pontos, limite) {
    if (!Array.isArray(pontos) || pontos.length <= limite) return pontos;
    const partes = trechos(pontos);
    const validos = partes.reduce((s, [a, b]) => s + (b - a), 0);
    if (!validos) return [];
    const resto = Math.max(3, limite - Math.max(0, partes.length - 1)); // um ponto de buraco entre trechos
    const out = [];
    partes.forEach(([a, b], k) => {
      if (k > 0) out.push([pontos[a - 1][0], null]);
      const n = b - a;
      const cota = Math.max(Math.min(n, 2), Math.round((n / validos) * resto));
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      for (let i = 0; i < n; i += 1) { xs[i] = pontos[a + i][0]; ys[i] = pontos[a + i][1]; }
      for (const i of lttbIndices(xs, ys, cota)) out.push(pontos[a + i]);
    });
    return out;
  }

  const precisaWorker = (n) => n > LIMIAR_WORKER;

  return { LIMIAR_WORKER, lttbIndices, lttb, trechos, precisaWorker };
});
