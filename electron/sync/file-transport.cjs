/*
 * Sync 2.0, Plano 1 (itens 64 e 65): sync sem o servidor do Nexo, numa pasta privada do próprio app no Google Drive
 * (appDataFolder) ou no OneDrive (approot). Os dois só sabem guardar arquivos; este módulo faz deles um transporte
 * igual ao do servidor (push, pull, pullBucket, merkle, vault).
 *
 *  - Cada envio vira um arquivo `lote-<UUIDv7>-<pc>.nxb` (Brotli + BLAKE3, deltas já cifrados ponta a ponta).
 *    O UUIDv7 começa pela hora: a ordem dele é a ordem de chegada, e o cursor é o UUIDv7 do último arquivo lido.
 *  - Com mais de 200 lotes, um PC junta tudo num `estado-<UUIDv7>-<pc>.nxb` (a versão mais nova de cada registro)
 *    e apaga os lotes que entraram nele. Quem estava no meio baixa o estado e o LWW descarta o repetido.
 *  - A trava de relógio (hora + 5 s) e o nome do lote usam a hora que o próprio Drive/OneDrive informa (Date). Como
 *    essa hora tem resolução de segundo, cada leitura relê os últimos 15 min (o sync.db ignora evento repetido).
 *
 * files: { name, list() → [{ id, name, size }], put(name, buffer), get(id) → Buffer, remove(id), serverTime() }.
 */
'use strict';
const Payload = require('./payload.cjs');
const { uuidv7, uuidTime, clamp, compare, isHlc } = require('./crdt.cjs');
const { merkle, BUCKETS } = require('./integrity.cjs');

const COMPACT_AFTER = 200;
/** Releitura de segurança: lotes de PCs com relógio torto (ou do mesmo segundo do Date) podem cair antes do cursor. */
const LOOKBACK_MS = 15 * 60 * 1000;
const NAME_RE = /^(lote|estado)-([0-9a-f-]{36})-([A-Za-z0-9_-]{4,64})\.nxb$/;

function createFileTransport({ files, deviceId, now = Date.now }) {
  const api = { name: files.name, onServerTime: null };
  const parse = (file) => { const m = NAME_RE.exec(String(file.name || '')); return m ? { ...file, kind: m[1], order: m[2], device: m[3] } : null; };
  async function listed() { return (await files.list()).map(parse).filter(Boolean).sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0)); }
  async function read(file) {
    const content = Payload.unpackJson(await files.get(file.id));
    return (Array.isArray(content.deltas) ? content.deltas : []).map((delta) => ({ ...delta, device: delta.device || file.device }));
  }
  const tick = async () => { const t = await files.serverTime?.().catch?.(() => null); const at = Number.isFinite(t) ? t : now(); api.onServerTime?.(at); return at; };
  /** A versão mais nova de cada etiqueta, juntando os arquivos dados (mesma regra do servidor). */
  function latest(deltas) {
    const byTag = new Map();
    for (const delta of deltas) {
      if (!delta || !isHlc(delta.hlc)) continue;
      const current = byTag.get(delta.tag);
      if (!current || compare(delta.hlc, current.hlc) > 0) byTag.set(delta.tag, delta);
    }
    return [...byTag.values()];
  }
  async function everything() {
    const all = [];
    for (const file of await listed()) all.push(...await read(file)); // eslint-disable-line no-await-in-loop
    return latest(all);
  }

  return Object.assign(api, {
    async push(deltas) {
      await files.list(); // atualiza a hora do serviço (cabeçalho Date) antes de dar nome ao lote
      const serverNow = await tick();
      const clean = deltas.map((delta) => ({ ...delta, hlc: clamp(delta.hlc, serverNow), device: deviceId }));
      await files.put(`lote-${uuidv7(serverNow)}-${deviceId}.nxb`, Payload.pack({ deltas: clean }));
      const count = (await listed()).length;
      if (count > COMPACT_AFTER) await api.compact().catch(() => {});
      const adjusted = Object.fromEntries(clean.filter((delta, i) => delta.hlc !== deltas[i].hlc).map((delta) => [delta.event, delta.hlc]));
      return { ok: true, accepted: clean.length, adjusted, serverTime: serverNow };
    },
    /** Tudo o que chegou depois do cursor (os lotes deste PC são pulados; os estados entram sempre). */
    async pull(cursor) {
      await tick();
      const after = /^[0-9a-f-]{36}$/.test(String(cursor || '')) ? String(cursor) : '';
      const since = after ? uuidTime(after) : null;
      // O que já foi lido volta de novo dentro da janela; reaplicar é inofensivo (o sync.db pula evento repetido).
      const fresh = (await listed()).filter((file) => file.order > after || (since !== null && uuidTime(file.order) >= since - LOOKBACK_MS));
      const deltas = [];
      let last = after;
      for (const file of fresh) {
        // eslint-disable-next-line no-await-in-loop -- um arquivo por vez
        if (file.device !== deviceId || file.kind === 'estado') deltas.push(...await read(file));
        if (file.order > last) last = file.order;
      }
      return { deltas: latest(deltas).filter((delta) => delta.kind !== 'cofre'), cursor: last || after, more: false };
    },
    async vault() { return { deltas: (await everything()).filter((delta) => delta.kind === 'cofre'), cursor: null, more: false }; },
    async pullBucket(bucket) { return (await everything()).filter((delta) => delta.kind !== 'cofre' && delta.tag[0] === bucket); },
    async merkle() { const view = (await everything()).filter((delta) => delta.kind !== 'cofre'); return { ...merkle(view), records: view.length }; },
    /** Junta todos os lotes num arquivo de estado e apaga os lotes que entraram nele. */
    async compact() {
      const files0 = await listed();
      if (files0.length <= 1) return { compacted: 0 };
      const all = [];
      for (const file of files0) all.push(...await read(file)); // eslint-disable-line no-await-in-loop
      const serverNow = await tick();
      await files.put(`estado-${uuidv7(serverNow)}-${deviceId}.nxb`, Payload.pack({ deltas: latest(all) }));
      for (const file of files0) await files.remove(file.id).catch(() => {}); // eslint-disable-line no-await-in-loop
      return { compacted: files0.length };
    },
    BUCKETS
  });
}

module.exports = { createFileTransport, NAME_RE, COMPACT_AFTER, LOOKBACK_MS };
