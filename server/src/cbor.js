/*
 * Leitor de CBOR (RFC 8949) para o POST /v1/ingest: só o que o app manda (números, textos, listas, mapas com chave de
 * texto, verdadeiro/falso e nulo). Tudo tem teto, e o que foge disso é recusado: tamanho indefinido, etiquetas, bytes
 * crus, chave repetida, texto que não é UTF-8 e sobra no fim. O servidor não instala pacotes no deploy, por isso mora aqui.
 */
const MAX_DEPTH = 12;
const MAX_ITEMS = 40000;

const bad = (message) => Object.assign(new Error(message), { code: 'cbor' });
const SIMPLE = new Map([[20, false], [21, true], [22, null]]);

/** Número de meia precisão (16 bits): o DataView do Worker ainda não lê esse formato em todo lugar. */
function half(bits) {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 0x1f;
  const fraction = bits & 0x3ff;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

/** Lê UM valor CBOR que ocupa todos os bytes. Erro com code 'cbor' em qualquer coisa fora do combinado. */
export function decodeCbor(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let at = 0;
  let items = 0;

  /** Avança n bytes e devolve onde eles começam. */
  function take(n) {
    if (n > bytes.length - at) throw bad('CBOR cortado.');
    const start = at;
    at += n;
    return start;
  }
  /** O número que vem no cabeçalho de cada item (tamanho ou valor). */
  function argument(info) {
    if (info < 24) return info;
    if (info === 24) return view.getUint8(take(1));
    if (info === 25) return view.getUint16(take(2));
    if (info === 26) return view.getUint32(take(4));
    if (info !== 27) throw bad('CBOR com tamanho indefinido.');
    const value = Number(view.getBigUint64(take(8)));
    if (!Number.isSafeInteger(value)) throw bad('CBOR com número grande demais.');
    return value;
  }
  function readText(length) {
    const start = take(length);
    try { return utf8.decode(bytes.subarray(start, start + length)); } catch { throw bad('CBOR com texto inválido.'); }
  }
  function readMap(length, depth) {
    const out = Object.create(null);
    for (let i = 0; i < length; i += 1) {
      const key = read(depth + 1);
      if (typeof key !== 'string') throw bad('CBOR com chave que não é texto.');
      if (key in out) throw bad('CBOR com chave repetida.');
      out[key] = read(depth + 1);
    }
    return out;
  }
  function readArray(length, depth) {
    const out = [];
    for (let i = 0; i < length; i += 1) out.push(read(depth + 1));
    return out;
  }
  function readSimple(info) {
    if (info === 25) return half(view.getUint16(take(2)));
    if (info === 26) return view.getFloat32(take(4));
    if (info === 27) return view.getFloat64(take(8));
    if (!SIMPLE.has(info)) throw bad('CBOR com valor desconhecido.');
    return SIMPLE.get(info);
  }
  function read(depth) {
    items += 1;
    if (depth > MAX_DEPTH || items > MAX_ITEMS) throw bad('CBOR grande demais.');
    const head = view.getUint8(take(1));
    const info = head & 0x1f;
    switch (head >> 5) {
      case 0: return argument(info);
      case 1: return -1 - argument(info);
      case 3: return readText(argument(info));
      case 4: return readArray(argument(info), depth);
      case 5: return readMap(argument(info), depth);
      case 7: return readSimple(info);
      default: throw bad('CBOR com tipo não aceito.');
    }
  }

  const value = read(0);
  if (at !== bytes.length) throw bad('CBOR com sobra no fim.');
  return value;
}
