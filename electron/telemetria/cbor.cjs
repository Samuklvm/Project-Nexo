/*
 * Escritor de CBOR (RFC 8949) para o envio único ao servidor: números, textos, listas, objetos simples, verdadeiro/falso
 * e nulo, sempre no menor tamanho e sem tamanho indefinido. Quem lê é server/src/cbor.js. Campo undefined não é escrito;
 * qualquer outro tipo é erro, para nada sair do PC por engano.
 */
'use strict';

const MAX_DEPTH = 12;

/** Cabeçalho de um item: o tipo (3 bits) e um número no menor formato que couber. */
function head(type, value) {
  const top = type << 5;
  if (value < 24) return Buffer.from([top | value]);
  if (value < 0x100) return Buffer.from([top | 24, value]);
  if (value < 0x10000) { const out = Buffer.alloc(3); out[0] = top | 25; out.writeUInt16BE(value, 1); return out; }
  if (value < 0x100000000) { const out = Buffer.alloc(5); out[0] = top | 26; out.writeUInt32BE(value, 1); return out; }
  const out = Buffer.alloc(9);
  out[0] = top | 27;
  out.writeBigUInt64BE(BigInt(value), 1);
  return out;
}

function writeNumber(value) {
  if (!Number.isFinite(value)) throw new TypeError('CBOR: número que não é finito.');
  if (Number.isSafeInteger(value) && !Object.is(value, -0)) return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (Math.fround(value) === value) { const out = Buffer.alloc(5); out[0] = 0xfa; out.writeFloatBE(value, 1); return out; }
  const out = Buffer.alloc(9);
  out[0] = 0xfb;
  out.writeDoubleBE(value, 1);
  return out;
}

function write(value, parts, depth) {
  if (depth > MAX_DEPTH) throw new TypeError('CBOR: objeto fundo demais.');
  if (value === null) { parts.push(Buffer.from([0xf6])); return; }
  switch (typeof value) {
    case 'boolean': parts.push(Buffer.from([value ? 0xf5 : 0xf4])); return;
    case 'number': parts.push(writeNumber(value)); return;
    case 'string': {
      const bytes = Buffer.from(value, 'utf8');
      parts.push(head(3, bytes.length), bytes);
      return;
    }
    case 'object': break;
    default: throw new TypeError(`CBOR: tipo não aceito (${typeof value}).`);
  }
  if (Array.isArray(value)) {
    parts.push(head(4, value.length));
    for (const item of value) write(item === undefined ? null : item, parts, depth + 1);
    return;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new TypeError('CBOR: só objetos simples.');
  const entries = Object.entries(value).filter(([, item]) => item !== undefined);
  parts.push(head(5, entries.length));
  for (const [key, item] of entries) { write(key, parts, depth + 1); write(item, parts, depth + 1); }
}

/** Um valor em CBOR (Buffer). */
function encodeCbor(value) {
  const parts = [];
  write(value, parts, 0);
  return Buffer.concat(parts);
}

module.exports = { encodeCbor };
