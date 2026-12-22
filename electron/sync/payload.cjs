/*
 * Sync 2.0: embalagem dos dados que viajam (itens 13 e 66 do roteiro).
 *
 *  - Guardar (disco local, Google Drive, OneDrive, arquivo .nexoseed): Brotli + BLAKE3. Cabeçalho fixo "NXB1", o hash
 *    BLAKE3 (32 bytes) do conteúdo original e o conteúdo comprimido. Quem abre confere o hash antes de usar.
 *  - Mandar ao servidor (POST/PUT): Gzip + cabeçalho `X-Payload-BLAKE3` com o hash do corpo original. Corpo pequeno
 *    (< 1 KB) vai em JSON puro, sem compressão (comprimir pouca coisa só aumenta). Isso desvia do bug do Node com
 *    corpos Brotli em fetch (nodejs/node#66465) e do WAF que recusa Brotli em POST (CVE-2026-111497).
 *  - Abrir tem teto: nada descomprime para mais de `maxBytes` (contra "bomba de zip").
 */
'use strict';
const zlib = require('node:zlib');
const { blake3 } = require('@noble/hashes/blake3');
const { t } = require('../../src/i18n.js');

const MAGIC = Buffer.from('NXB1');
const HASH_BYTES = 32;
const SMALL_BYTES = 1024;
const MAX_BYTES = 32 * 1024 * 1024;

const toBuffer = (value) => (Buffer.isBuffer(value) ? value : value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value), 'utf8'));
/** BLAKE3 em hexadecimal (64 caracteres). */
const blake3Hex = (data) => Buffer.from(blake3(toBuffer(data))).toString('hex');
const isHash = (value) => /^[0-9a-f]{64}$/.test(String(value || ''));
/** Comparação em tempo constante (não vaza quantos bytes bateram). */
function sameHash(a, b) {
  if (!isHash(a) || !isHash(b)) return false;
  return require('node:crypto').timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/** Embala para guardar: NXB1 + BLAKE3 + Brotli. */
function pack(data, { quality = 9 } = {}) {
  const raw = toBuffer(data);
  const compressed = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
  return Buffer.concat([MAGIC, Buffer.from(blake3(raw)), compressed]);
}

/** Abre o que `pack` fez; recusa cabeçalho errado, conteúdo grande demais ou hash que não bate. Devolve Buffer. */
function unpack(blob, { maxBytes = MAX_BYTES } = {}) {
  const buffer = toBuffer(blob);
  if (buffer.length < MAGIC.length + HASH_BYTES || !buffer.subarray(0, MAGIC.length).equals(MAGIC)) throw Object.assign(new Error(t('sincronia.arquivoSyncFormatoDesconhecido')), { code: 'formato' });
  const expected = buffer.subarray(MAGIC.length, MAGIC.length + HASH_BYTES);
  let raw;
  try { raw = zlib.brotliDecompressSync(buffer.subarray(MAGIC.length + HASH_BYTES), { maxOutputLength: maxBytes }); }
  catch (error) { throw Object.assign(new Error(error?.code === 'ERR_BUFFER_TOO_LARGE' ? t('sincronia.arquivoSyncGrandeDemais') : t('sincronia.arquivoSyncEstragadoNaoDescomprime')), { code: 'estragado' }); }
  if (!Buffer.from(blake3(raw)).equals(expected)) throw Object.assign(new Error(t('sincronia.arquivoSyncEstragadoBlake3Nao')), { code: 'hash' });
  return raw;
}
const unpackJson = (blob, options) => JSON.parse(unpack(blob, options).toString('utf8'));

/**
 * Corpo de um pedido ao servidor: { body, headers }. JSON < 1 KB vai puro; maior vai em Gzip. Sempre com
 * X-Payload-BLAKE3 do JSON original (o servidor guarda e quem baixa confere).
 */
function forRequest(value) {
  const raw = toBuffer(value);
  const headers = { 'content-type': 'application/json', 'x-payload-blake3': blake3Hex(raw) };
  if (raw.length < SMALL_BYTES) return { body: raw, headers, compressed: false, bytes: raw.length };
  const gz = zlib.gzipSync(raw, { level: 6 });
  return { body: gz, headers: { ...headers, 'content-encoding': 'gzip' }, compressed: true, bytes: gz.length };
}

/** Lê um corpo recebido (Gzip ou puro) e confere o X-Payload-BLAKE3, se veio. Devolve o JSON. */
function fromResponse(buffer, { encoding = '', hash = '', maxBytes = MAX_BYTES } = {}) {
  let raw = toBuffer(buffer);
  if (/gzip/i.test(encoding)) {
    try { raw = zlib.gunzipSync(raw, { maxOutputLength: maxBytes }); } catch { throw Object.assign(new Error(t('sincronia.respostaSyncEstragadaGzip')), { code: 'estragado' }); }
  }
  if (hash && !sameHash(blake3Hex(raw), String(hash).toLowerCase())) throw Object.assign(new Error(t('sincronia.respostaSyncEstragadaBlake3Nao')), { code: 'hash' });
  return JSON.parse(raw.toString('utf8'));
}

module.exports = { MAGIC, SMALL_BYTES, MAX_BYTES, blake3Hex, isHash, sameHash, pack, unpack, unpackJson, forRequest, fromResponse };
