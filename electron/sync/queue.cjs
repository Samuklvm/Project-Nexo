/*
 * Sync 2.0: fila offline persistente (item 11). O que mudou aqui é selado em lotes (cifrados, com batch_id UUIDv7)
 * dentro do sync.db, na mesma transação que tira os registros da lista `pending`: fechar o app no meio não perde nem
 * duplica nada. Cada lote é tentado de novo com espera exponencial (2 s, 4 s, 8 s... até 15 min, com variação
 * aleatória para vários PCs não baterem juntos). O servidor reconhece o batch_id: mandar o mesmo lote duas vezes não
 * grava duas vezes.
 */
'use strict';
const { uuidv7 } = require('./crdt.cjs');
const E2EE = require('./e2ee.cjs');
const { blake3Hex } = require('./payload.cjs');

const BASE_MS = 2000;
const MAX_MS = 15 * 60 * 1000;
const BATCH = 200;

/** Espera antes da tentativa número `attempts` (1, 2, 3...). `random` ∈ [0, 1). */
const backoff = (attempts, random = Math.random()) => Math.round(Math.min(MAX_MS, BASE_MS * 2 ** Math.max(0, attempts - 1)) * (0.5 + random / 2));

/** Um registro vira um delta cifrado: o servidor vê só a etiqueta opaca, o HLC e o tamanho. */
function sealRecord(record, keys, { now = Date.now } = {}) {
  const kind = record.kind === 'cofre' ? 'cofre' : 'dados';
  const tag = E2EE.tagOf(keys.tag, record.id);
  const blob = E2EE.encryptJson(kind === 'cofre' ? keys.cofre : keys.dados, { id: record.id, section: record.section, value: record.deleted ? null : record.value, deleted: Boolean(record.deleted) }, tag);
  return { event: uuidv7(now()), tag, hlc: record.hlc, deleted: Boolean(record.deleted), kind, blob, b3: blake3Hex(blob) };
}

/** Abre um delta que chegou: confere BLAKE3 e GCM. Delta estragado volta null (e é contado). */
function openDelta(delta, keys) {
  if (!delta || typeof delta.blob !== 'string' || blake3Hex(delta.blob) !== delta.b3) return null;
  try {
    const plain = E2EE.decryptJson(delta.kind === 'cofre' ? keys.cofre : keys.dados, delta.blob, delta.tag);
    if (!plain || typeof plain.id !== 'string' || E2EE.tagOf(keys.tag, plain.id) !== delta.tag) return null;
    return { id: plain.id, section: plain.section, value: plain.value, deleted: Boolean(plain.deleted), hlc: delta.hlc, event: delta.event, origin: delta.device || 'remoto', kind: delta.kind === 'cofre' ? 'cofre' : 'dados' };
  } catch { return null; }
}

function createQueue({ store, keys, now = Date.now, random = Math.random, batchSize = BATCH }) {
  const db = store.db;
  const q = {
    insert: db.prepare('INSERT INTO outbox (batch, created_at, attempts, next_at, deltas) VALUES (?, ?, 0, ?, ?)'),
    due: db.prepare('SELECT batch, created_at, attempts, deltas FROM outbox WHERE next_at <= ? ORDER BY created_at, batch LIMIT ?'),
    remove: db.prepare('DELETE FROM outbox WHERE batch = ?'),
    fail: db.prepare('UPDATE outbox SET attempts = attempts + 1, next_at = ?, last_error = ? WHERE batch = ?'),
    stats: db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(json_array_length(deltas)), 0) AS records, MIN(created_at) AS oldest, MIN(next_at) AS next_at, MAX(attempts) AS attempts FROM outbox'),
    lastError: db.prepare('SELECT last_error FROM outbox WHERE last_error IS NOT NULL ORDER BY next_at DESC LIMIT 1'),
    count: db.prepare('SELECT COUNT(*) AS n FROM outbox'),
    unpend: db.prepare('DELETE FROM pending WHERE id = ?')
  };
  return {
    /** Sela o que está pendente em lotes. Devolve quantos lotes novos. */
    seal() {
      let batches = 0;
      for (;;) {
        const records = store.pending(batchSize);
        if (!records.length) break;
        const deltas = records.map((record) => sealRecord(record, keys, { now }));
        store.tx(() => {
          q.insert.run(uuidv7(now()), now(), now(), JSON.stringify(deltas));
          for (const record of records) q.unpend.run(record.id);
        });
        batches += 1;
        if (records.length < batchSize) break;
      }
      return batches;
    },
    /** Lotes prontos para tentar agora. */
    due: (limit = 10) => q.due.all(now(), limit).map((row) => ({ batch: row.batch, createdAt: row.created_at, attempts: row.attempts, deltas: JSON.parse(row.deltas) })),
    ack: (batch) => q.remove.run(batch),
    /** Falhou: tenta de novo mais tarde (a espera cresce). Recusa definitiva (4xx) também espera, mas o máximo. */
    fail(batch, error, { attempts = 0, permanent = false } = {}) {
      const wait = permanent ? MAX_MS : backoff(attempts + 1, random());
      q.fail.run(now() + wait, String(error?.message || error || 'falhou').slice(0, 200), batch);
      return wait;
    },
    size: () => Number(q.count.get().n),
    stats() {
      const row = q.stats.get();
      return { batches: Number(row.n) || 0, batchedRecords: Number(row.records) || 0, oldestAt: row.oldest ?? null, nextAt: row.next_at ?? null, attempts: Number(row.attempts) || 0, pendingRecords: store.pendingCount(), lastError: q.lastError.get()?.last_error || null };
    }
  };
}

module.exports = { BASE_MS, MAX_MS, backoff, sealRecord, openDelta, createQueue };
