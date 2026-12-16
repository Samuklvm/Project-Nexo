/*
 * Sync 2.0: identidade universal e relógio lógico híbrido (HLC) para juntar dados de vários PCs sem perda nem eco.
 *
 *  - UUIDv7 (RFC 9562): cada mudança ganha um event_uuid que já vem em ordem de tempo; aplicar o mesmo evento duas
 *    vezes não muda nada (idempotente).
 *  - HLC: relógio que anda junto com o relógio do PC, mas nunca para trás e nunca empata entre PCs
 *    (`parede-contador-dispositivo`, comparável como texto). Junta dois registros pela regra "o mais novo vence" (LWW).
 *  - Trava contra relógio adiantado: carimbo que chega com mais de 5 s à frente da hora do servidor é puxado para
 *    `hora_do_servidor + 5 s`. Um PC com o relógio 2 h adiantado não "congela" os outros no futuro.
 *  - Sem eco: o que veio de outro PC é gravado com is_pulling=1 e nunca volta para a fila de envio.
 */
'use strict';
const crypto = require('node:crypto');

const SKEW_MAX_MS = 5000; // tolerância de relógio à frente do servidor
const WALL_DIGITS = 9;    // ms em base 36: cabe até o ano 5188
const COUNT_DIGITS = 4;   // até 1.679.615 eventos no mesmo milissegundo
const COUNT_MAX = 36 ** COUNT_DIGITS - 1;
const DEVICE_RE = /^[A-Za-z0-9_-]{4,64}$/;
const HLC_RE = /^([0-9a-z]{9})-([0-9a-z]{4})-([A-Za-z0-9_-]{4,64})$/;
const UUID7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** UUIDv7: 48 bits de milissegundos + 74 bits aleatórios (versão 7, variante RFC). */
function uuidv7(now = Date.now(), randomBytes = crypto.randomBytes) {
  const bytes = Buffer.alloc(16);
  bytes.writeUIntBE(Math.max(0, Math.floor(now)) % 2 ** 48, 0, 6);
  randomBytes(10).copy(bytes, 6);
  bytes[6] = 0x70 | (bytes[6] & 0x0f);
  bytes[8] = 0x80 | (bytes[8] & 0x3f);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const isUuidv7 = (value) => UUID7_RE.test(String(value || ''));
/** Milissegundos guardados num UUIDv7 (para ordenar e para saber de quando é). */
const uuidTime = (value) => (isUuidv7(value) ? Number.parseInt(String(value).replace(/-/g, '').slice(0, 12), 16) : null);

function encode({ wall, count, device }) {
  return `${Math.max(0, Math.floor(wall)).toString(36).padStart(WALL_DIGITS, '0')}-${Math.max(0, count).toString(36).padStart(COUNT_DIGITS, '0')}-${device}`;
}
function decode(value) {
  const match = HLC_RE.exec(String(value || ''));
  return match ? { wall: Number.parseInt(match[1], 36), count: Number.parseInt(match[2], 36), device: match[3] } : null;
}
const isHlc = (value) => Boolean(decode(value));
/** Ordem total: parede, contador e, no empate, o dispositivo (texto). */
const compare = (a, b) => (a === b ? 0 : (String(a) < String(b) ? -1 : 1));

/** Carimbo puxado para no máximo `hora_do_servidor + 5 s` (mantém contador e dispositivo). */
function clamp(value, serverNow, maxAhead = SKEW_MAX_MS) {
  const parsed = decode(value);
  if (!parsed || !Number.isFinite(serverNow)) return parsed ? value : null;
  const limit = Math.floor(serverNow) + maxAhead;
  return parsed.wall > limit ? encode({ ...parsed, wall: limit }) : value;
}

/**
 * Relógio de um dispositivo. `now`: relógio do PC; `serverOffset()`: diferença conhecida para a hora do servidor
 * (atualizada a cada resposta). Offline, vale o relógio do PC; a trava protege quem recebe.
 */
function createHlc({ deviceId, now = Date.now, last = null } = {}) {
  if (!DEVICE_RE.test(String(deviceId || ''))) throw new Error('HLC: dispositivo inválido.');
  let offset = 0;
  let state = decode(last) || { wall: 0, count: 0, device: deviceId };
  state = { ...state, device: deviceId };
  const physical = () => Math.floor(now() + offset);
  const bump = (wall) => {
    if (wall > state.wall) state = { wall, count: 0, device: deviceId };
    else if (state.count >= COUNT_MAX) state = { wall: state.wall + 1, count: 0, device: deviceId };
    else state = { ...state, count: state.count + 1, device: deviceId };
    return encode(state);
  };
  return {
    /** Carimbo para uma mudança feita aqui. */
    tick: () => bump(physical()),
    /** Ajusta o relógio com o carimbo que chegou de outro PC (já travado pela hora do servidor). */
    receive(remote, serverNow = physical()) {
      const parsed = decode(clamp(remote, serverNow));
      if (!parsed) return encode(state);
      const pt = physical();
      const wall = Math.max(state.wall, parsed.wall, pt);
      if (wall === state.wall && wall === parsed.wall) state = { wall, count: Math.min(COUNT_MAX, Math.max(state.count, parsed.count) + 1), device: deviceId };
      else if (wall === state.wall) state = { wall, count: Math.min(COUNT_MAX, state.count + 1), device: deviceId };
      else if (wall === parsed.wall) state = { wall, count: Math.min(COUNT_MAX, parsed.count + 1), device: deviceId };
      else state = { wall, count: 0, device: deviceId };
      return encode(state);
    },
    /** Hora do servidor vista numa resposta: passa a valer para os próximos carimbos. */
    setServerTime(serverNow, localAt = now()) { if (Number.isFinite(serverNow)) offset = serverNow - localAt; },
    serverNow: () => physical(),
    offset: () => offset,
    last: () => encode(state)
  };
}

/**
 * Junta um registro que chegou com o que já existe (Last-Writer-Wins pelo HLC). Registro: { id, hlc, deleted, value }.
 * Devolve { winner, changed }. O mesmo carimbo é o mesmo evento: não muda nada (idempotente).
 */
function mergeLww(current, incoming) {
  if (!incoming || !isHlc(incoming.hlc)) return { winner: current || null, changed: false };
  if (!current || !isHlc(current.hlc)) return { winner: incoming, changed: true };
  return compare(incoming.hlc, current.hlc) > 0 ? { winner: incoming, changed: true } : { winner: current, changed: false };
}

module.exports = { SKEW_MAX_MS, uuidv7, isUuidv7, uuidTime, encode, decode, isHlc, compare, clamp, createHlc, mergeLww };
