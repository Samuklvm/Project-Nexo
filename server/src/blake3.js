/*
 * BLAKE3 (só o hash de 32 bytes, sem chave nem derivação), copiado à mão da especificação de referência
 * (github.com/BLAKE3-team/BLAKE3, reference_impl). O servidor não instala pacotes no deploy, então o hash que o app
 * calcula com @noble/hashes é conferido aqui com esta cópia; tests/server-test-library.test.cjs compara as duas em
 * entradas de vários tamanhos (vazia, um bloco, um pedaço de 1024 bytes, árvores de vários pedaços).
 */
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const PERM = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];
const CHUNK_START = 1;
const CHUNK_END = 2;
const PARENT = 4;
const ROOT = 8;
const BLOCK = 64;
const CHUNK = 1024;

const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

function g(s, a, b, c, d, mx, my) {
  s[a] = (s[a] + s[b] + mx) >>> 0; s[d] = rotr(s[d] ^ s[a], 16);
  s[c] = (s[c] + s[d]) >>> 0; s[b] = rotr(s[b] ^ s[c], 12);
  s[a] = (s[a] + s[b] + my) >>> 0; s[d] = rotr(s[d] ^ s[a], 8);
  s[c] = (s[c] + s[d]) >>> 0; s[b] = rotr(s[b] ^ s[c], 7);
}

/** A função de compressão: 7 rodadas; devolve as 16 palavras de saída. */
function compress(cv, m, counter, len, flags) {
  const s = [...cv, IV[0], IV[1], IV[2], IV[3], counter >>> 0, Math.floor(counter / 0x100000000) >>> 0, len, flags];
  let w = m.slice();
  for (let r = 0; r < 7; r++) {
    g(s, 0, 4, 8, 12, w[0], w[1]); g(s, 1, 5, 9, 13, w[2], w[3]); g(s, 2, 6, 10, 14, w[4], w[5]); g(s, 3, 7, 11, 15, w[6], w[7]);
    g(s, 0, 5, 10, 15, w[8], w[9]); g(s, 1, 6, 11, 12, w[10], w[11]); g(s, 2, 7, 8, 13, w[12], w[13]); g(s, 3, 4, 9, 14, w[14], w[15]);
    w = PERM.map((i) => w[i]);
  }
  for (let i = 0; i < 8; i++) { s[i] = (s[i] ^ s[i + 8]) >>> 0; s[i + 8] = (s[i + 8] ^ cv[i]) >>> 0; }
  return s;
}

/** Um bloco de até 64 bytes em 16 palavras little-endian (o resto é zero). */
function words(bytes, at, len) {
  const w = new Array(16).fill(0);
  for (let i = 0; i < len; i++) w[i >> 2] |= bytes[at + i] << (8 * (i & 3));
  return w.map((x) => x >>> 0);
}

/** O nó de saída de um pedaço (até 1024 bytes): as entradas da última compressão, ainda sem ROOT. */
function chunkOutput(bytes, at, len, counter) {
  let cv = IV.slice();
  const blocks = Math.max(1, Math.ceil(len / BLOCK));
  for (let b = 0; b < blocks; b++) {
    const off = b * BLOCK;
    const blen = Math.min(BLOCK, len - off);
    const flags = (b === 0 ? CHUNK_START : 0) | (b === blocks - 1 ? CHUNK_END : 0);
    const m = words(bytes, at + off, Math.max(0, blen));
    if (b === blocks - 1) return { cv, m, counter, len: Math.max(0, blen), flags };
    cv = compress(cv, m, counter, BLOCK, flags).slice(0, 8);
  }
  return null; // inalcançável: sempre há pelo menos um bloco
}
const chaining = (o) => compress(o.cv, o.m, o.counter, o.len, o.flags).slice(0, 8);
const parentOutput = (left, right) => ({ cv: IV.slice(), m: [...left, ...right], counter: 0, len: BLOCK, flags: PARENT });

/** BLAKE3 de 32 bytes, em hexadecimal. Aceita texto (UTF-8) ou Uint8Array. */
export function blake3Hex(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const chunks = Math.max(1, Math.ceil(bytes.length / CHUNK));
  const stack = [];
  for (let c = 0; c < chunks - 1; c++) {
    let cv = chaining(chunkOutput(bytes, c * CHUNK, CHUNK, c));
    let total = c + 1;
    while ((total & 1) === 0) { cv = chaining(parentOutput(stack.pop(), cv)); total >>= 1; }
    stack.push(cv);
  }
  let out = chunkOutput(bytes, (chunks - 1) * CHUNK, bytes.length - (chunks - 1) * CHUNK, chunks - 1);
  while (stack.length) out = parentOutput(stack.pop(), chaining(out));
  const s = compress(out.cv, out.m, out.counter, out.len, out.flags | ROOT);
  let hex = '';
  for (let i = 0; i < 8; i++) for (let k = 0; k < 4; k++) hex += ((s[i] >>> (8 * k)) & 0xff).toString(16).padStart(2, '0');
  return hex;
}
