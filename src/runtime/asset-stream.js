/*
 * AssetStream com pilhas por domínio (v0.11.18, item 7 do Motor RAGE).
 *
 * Cada domínio tem o seu teto de memória, independente dos outros, e despeja os itens menos usados (LRU) quando
 * passa dele: uma busca enorme nunca empurra para fora os desenhos do céu, e vice-versa.
 *   sprites  50 MiB  (desenhos pré-compostos, capas, ícones)
 *   busca    20 MiB  (resultados e miniaturas de busca)
 *   sessao    5 MiB  (o que só vale enquanto a tela está aberta)
 *
 * get(dominio, chave, carregar) → Promise do item. Duas chamadas iguais ao mesmo tempo dividem o mesmo carregamento.
 * carregar() devolve { valor, bytes } ou só o valor (os bytes são estimados: ArrayBuffer/TypedArray/Blob/ImageBitmap/
 * texto). Ao sair do cache, descartar(valor) é chamado (ImageBitmap.close, URL.revokeObjectURL...).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoAssetStream = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const MIB = 1024 * 1024;
  const TETOS = Object.freeze({ sprites: 50 * MIB, busca: 20 * MIB, sessao: 5 * MIB });

  /** Tamanho aproximado de um valor em bytes (o que não dá para medir conta 1 KiB). */
  function estimar(v) {
    if (v == null) return 0;
    if (typeof v === 'string') return v.length * 2;
    if (v instanceof ArrayBuffer) return v.byteLength;
    if (ArrayBuffer.isView(v)) return v.byteLength;
    if (typeof v.size === 'number' && typeof v.type === 'string') return v.size; // Blob
    if (typeof v.width === 'number' && typeof v.height === 'number') return v.width * v.height * 4; // bitmap/canvas
    return 1024;
  }

  function createAssetStream({ tetos = TETOS, descartar = null } = {}) {
    const dominios = new Map();
    for (const [nome, teto] of Object.entries(tetos)) dominios.set(nome, { teto, bytes: 0, itens: new Map(), carregando: new Map(), despejos: 0 });

    function dominio(nome) {
      const d = dominios.get(nome);
      if (!d) throw new Error(`domínio de asset desconhecido: ${nome}`);
      return d;
    }

    function soltar(d, chave) {
      const item = d.itens.get(chave);
      if (!item) return;
      d.itens.delete(chave);
      d.bytes -= item.bytes;
      if (typeof descartar === 'function') { try { descartar(item.valor); } catch { /* descartar nunca derruba */ } }
    }

    /** Despeja os mais antigos até caber (a Map guarda a ordem de uso: o primeiro é o menos usado). */
    function caber(d, extra) {
      for (const chave of d.itens.keys()) {
        if (d.bytes + extra <= d.teto) break;
        soltar(d, chave);
        d.despejos += 1;
      }
    }

    function guardar(nome, chave, valor, bytes) {
      const d = dominio(nome);
      const b = Number.isFinite(bytes) && bytes >= 0 ? bytes : estimar(valor);
      if (d.itens.has(chave)) soltar(d, chave);
      if (b > d.teto) return false; // maior que o domínio inteiro: usa e não guarda
      caber(d, b);
      d.itens.set(chave, { valor, bytes: b });
      d.bytes += b;
      return true;
    }

    function peek(nome, chave) {
      const d = dominio(nome);
      const item = d.itens.get(chave);
      if (!item) return undefined;
      d.itens.delete(chave); // volta para o fim: o mais usado
      d.itens.set(chave, item);
      return item.valor;
    }

    async function get(nome, chave, carregar) {
      const d = dominio(nome);
      const pronto = peek(nome, chave);
      if (pronto !== undefined) return pronto;
      if (d.carregando.has(chave)) return d.carregando.get(chave);
      const p = (async () => {
        const r = await carregar();
        const temBytes = r && typeof r === 'object' && 'valor' in r && 'bytes' in r;
        const valor = temBytes ? r.valor : r;
        guardar(nome, chave, valor, temBytes ? Number(r.bytes) : undefined);
        return valor;
      })();
      d.carregando.set(chave, p);
      try { return await p; } finally { d.carregando.delete(chave); }
    }

    function limpar(nome) {
      const nomes = nome ? [nome] : [...dominios.keys()];
      for (const n of nomes) { const d = dominio(n); for (const chave of [...d.itens.keys()]) soltar(d, chave); }
    }

    function stats() {
      const out = {};
      for (const [nome, d] of dominios) out[nome] = { bytes: d.bytes, teto: d.teto, itens: d.itens.size, despejos: d.despejos };
      return out;
    }

    return { get, peek, guardar, limpar, stats, soltar: (nome, chave) => soltar(dominio(nome), chave) };
  }

  return { TETOS, MIB, estimar, createAssetStream };
});
