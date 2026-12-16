/*
 * Filtros de saída antecipada (v0.11.18, item 14 do Motor RAGE): respostas baratas ANTES de uma varredura cara.
 *
 *   criarBloom({ itens, erro })  filtro de Bloom: "com certeza não tem" (sem falso negativo) ou "talvez tenha".
 *                                Dimensionado pela fórmula clássica: m = -n·ln(p)/ln(2)², k = (m/n)·ln(2).
 *   criarBitmap(tamanho)         um bit por id (0..tamanho-1): conjunto denso e sem alocação por item.
 *   etag(conteudo)               ETag fraca (W/"...") pelo conteúdo: igual à anterior = nada mudou, pula o trabalho.
 *   mudou(anterior, conteudo)    { mudou, etag } para quem guarda a última ETag.
 *
 * Hash: FNV-1a de 32 bits em duas sementes (dupla dispersão de Kirsch–Mitzenmacher para os k índices).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoEarlyOut = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const LN2 = Math.LN2;

  function fnv1a(texto, semente = 0x811c9dc5) {
    let h = semente >>> 0;
    const s = String(texto);
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function criarBloom({ itens = 1000, erro = 0.01 } = {}) {
    const n = Math.max(1, Math.floor(itens));
    const p = Math.min(0.5, Math.max(1e-6, Number(erro) || 0.01));
    const m = Math.max(32, Math.ceil((-n * Math.log(p)) / (LN2 * LN2)));
    const k = Math.max(1, Math.round((m / n) * LN2));
    const bits = new Uint32Array(Math.ceil(m / 32));
    let contagem = 0;

    function indices(chave, fn) {
      const h1 = fnv1a(chave);
      const h2 = fnv1a(chave, 0x9747b28c) | 1; // ímpar: percorre todos os bits
      for (let i = 0; i < k; i += 1) fn(((h1 + Math.imul(i, h2)) >>> 0) % m);
    }
    function add(chave) {
      indices(chave, (pos) => { bits[pos >>> 5] |= 1 << (pos & 31); });
      contagem += 1;
    }
    function talvezTenha(chave) {
      let todos = true;
      indices(chave, (pos) => { if (!(bits[pos >>> 5] & (1 << (pos & 31)))) todos = false; });
      return todos;
    }
    return { add, talvezTenha, comCertezaNao: (chave) => !talvezTenha(chave), bits: m, hashes: k, contagem: () => contagem };
  }

  function criarBitmap(tamanho) {
    const n = Math.max(1, Math.floor(tamanho));
    const bits = new Uint32Array(Math.ceil(n / 32));
    const dentro = (i) => Number.isInteger(i) && i >= 0 && i < n;
    return {
      set(i) { if (dentro(i)) bits[i >>> 5] |= 1 << (i & 31); },
      clear(i) { if (dentro(i)) bits[i >>> 5] &= ~(1 << (i & 31)); },
      has: (i) => dentro(i) && (bits[i >>> 5] & (1 << (i & 31))) !== 0,
      count() { let c = 0; for (const w of bits) { let x = w; while (x) { x &= x - 1; c += 1; } } return c; },
      tamanho: n
    };
  }

  /** ETag fraca do conteúdo (texto, ou objeto serializado em JSON). */
  function etag(conteudo) {
    const s = typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo === undefined ? null : conteudo);
    return `W/"${fnv1a(s).toString(16).padStart(8, '0')}${fnv1a(s, 0x9747b28c).toString(16).padStart(8, '0')}-${s.length.toString(16)}"`;
  }
  function mudou(anterior, conteudo) {
    const atual = etag(conteudo);
    return { mudou: atual !== anterior, etag: atual };
  }

  return { fnv1a, criarBloom, criarBitmap, etag, mudou };
});
