/*
 * Persistência do estado entre reinícios (v0.11.17, item 7).
 *
 * Guarda num SQLite próprio (state.db, WAL, gravação síncrona completa) os modos ativos que a pessoa ligou: o "testar
 * mesmo com o PC em uso" (emUso), a permissão do Cortex, o "Sem interrupções", e o que mais precisar voltar (filas e
 * metas entram pela mesma porta: save(chave, valor)). Cada gravação é uma transação: ou entra inteira, ou nada muda.
 *
 * Fica fora da memória do Cortex de propósito: se a memória dele precisar ser refeita (arquivo corrompido), os modos
 * que a pessoa escolheu continuam aqui e voltam sozinhos (electron/runtime/resume-modes.cjs).
 *
 * Intenções idempotentes: intent(id, tipo, dados) grava uma vez só (o mesmo id de novo não repete), done(id) marca
 * como feita, pending() lista o que ficou pela metade quando o PC desligou. Assim a retomada nunca roda duas vezes.
 */

const fs = require('node:fs');
const path = require('node:path');
const { afinar } = require('../db/sqlite-tuning.cjs');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS intents (id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT, at INTEGER NOT NULL, done_at INTEGER);
CREATE TABLE IF NOT EXISTS checkpoints (at INTEGER NOT NULL, reason TEXT NOT NULL);
`;
const KEY_RE = /^[a-z0-9][a-z0-9._:-]{0,79}$/i;
const MAX_VALUE = 256 * 1024;
const KEEP_CHECKPOINTS = 50;

/**
 * createStatePersist({ file, now?, DatabaseSync? }) -> { ok, error?, save, saveAll, load, snapshot, remove, intent,
 * done, pending, checkpoint, lastCheckpoint, close }. Sem conseguir abrir: { ok: false } e métodos que não fazem nada.
 */
function createStatePersist({ file, now = Date.now, DatabaseSync = null } = {}) {
  let db;
  try {
    const Sqlite = DatabaseSync || require('node:sqlite').DatabaseSync;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    db = new Sqlite(file);
    afinar(db, { arquivo: file, sincrono: 'FULL' }); // WAL, gravação completa: o estado não pode perder nada
    db.exec(SCHEMA);
  } catch (e) {
    try { db?.close(); } catch { /* nem abriu */ }
    return offline(String((e && e.message) || e));
  }
  const q = {
    put: db.prepare('INSERT INTO state (key, value, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at'),
    get: db.prepare('SELECT value, at FROM state WHERE key = ?'),
    all: db.prepare('SELECT key, value, at FROM state ORDER BY key'),
    del: db.prepare('DELETE FROM state WHERE key = ?'),
    intent: db.prepare('INSERT OR IGNORE INTO intents (id, kind, data, at) VALUES (?, ?, ?, ?)'),
    done: db.prepare('UPDATE intents SET done_at = ? WHERE id = ? AND done_at IS NULL'),
    pending: db.prepare('SELECT id, kind, data, at FROM intents WHERE done_at IS NULL ORDER BY at, id'),
    check: db.prepare('INSERT INTO checkpoints (at, reason) VALUES (?, ?)'),
    trim: db.prepare('DELETE FROM checkpoints WHERE rowid NOT IN (SELECT rowid FROM checkpoints ORDER BY at DESC LIMIT ?)'),
    last: db.prepare('SELECT at, reason FROM checkpoints ORDER BY at DESC, rowid DESC LIMIT 1')
  };
  let closed = false;
  const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
  const encode = (key, value) => {
    if (!KEY_RE.test(String(key))) throw new Error(`Chave inválida: ${String(key).slice(0, 40)}.`);
    const text = JSON.stringify(value);
    if (text === undefined) throw new Error('Valor sem JSON.');
    if (text.length > MAX_VALUE) throw new Error('Valor grande demais.');
    return text;
  };
  /** Tudo ou nada: BEGIN IMMEDIATE segura a escrita, e qualquer erro desfaz o lote inteiro. */
  function tx(fn) {
    if (closed) return false;
    db.exec('BEGIN IMMEDIATE');
    try { fn(); db.exec('COMMIT'); return true; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* já desfeito */ } throw e; }
  }

  const api = {
    ok: true,
    file,
    save: (key, value) => { const text = encode(key, value); return tx(() => q.put.run(String(key), text, now())); },
    /** Várias chaves numa transação só (ex.: o checkpoint antes de reiniciar). entries: [[chave, valor], ...]. */
    saveAll(entries, reason = null) {
      const list = (Array.isArray(entries) ? entries : Object.entries(entries || {})).map(([k, v]) => [String(k), encode(k, v)]);
      const at = now();
      return tx(() => {
        for (const [k, text] of list) q.put.run(k, text, at);
        if (reason) { q.check.run(at, String(reason).slice(0, 60)); q.trim.run(KEEP_CHECKPOINTS); }
      });
    },
    load: (key) => { if (closed) return null; const row = q.get.get(String(key)); return row ? { value: parse(row.value), at: Number(row.at) } : null; },
    snapshot: () => (closed ? {} : Object.fromEntries(q.all.all().map((r) => [r.key, { value: parse(r.value), at: Number(r.at) }]))),
    remove: (key) => tx(() => q.del.run(String(key))),
    /** Grava a intenção uma vez só. -> true quando é nova, false quando o mesmo id já existia (não repete). */
    intent(id, kind, data = null) {
      let fresh = false;
      tx(() => { fresh = Number(q.intent.run(String(id).slice(0, 120), String(kind).slice(0, 40), data == null ? null : JSON.stringify(data), now()).changes) > 0; });
      return fresh;
    },
    done: (id) => { let changed = false; tx(() => { changed = Number(q.done.run(now(), String(id)).changes) > 0; }); return changed; },
    pending: () => (closed ? [] : q.pending.all().map((r) => ({ id: r.id, kind: r.kind, data: r.data == null ? null : parse(r.data), at: Number(r.at) }))),
    /** Marca um ponto de retomada (antes de fechar, de reiniciar, de o PC desligar) gravando as chaves junto. */
    checkpoint: (reason, entries = []) => api.saveAll(entries, String(reason || 'checkpoint')),
    lastCheckpoint: () => { if (closed) return null; const row = q.last.get(); return row ? { at: Number(row.at), reason: row.reason } : null; },
    close: () => { if (closed) return; closed = true; try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* fecha mesmo assim */ } db.close(); }
  };
  return api;
}

function offline(error) {
  const nothing = () => false;
  return { ok: false, error, save: nothing, saveAll: nothing, load: () => null, snapshot: () => ({}), remove: nothing, intent: nothing, done: nothing, pending: () => [], checkpoint: nothing, lastCheckpoint: () => null, close: () => {} };
}

module.exports = { createStatePersist };
