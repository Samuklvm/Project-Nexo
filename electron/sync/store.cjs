/*
 * Sync 2.0: o banco local do sync (sync.db, SQLite em modo WAL). Guarda a versão mais nova de cada registro de todos
 * os PCs, o que falta mandar, os cursores e os eventos já aplicados.
 *
 * Anti-eco (item 75): um gatilho do SQLite põe na lista `pending` todo registro gravado AQUI, mas só quando a
 * bandeira `is_pulling` está em 0. Ao aplicar o que veio de outro PC, a bandeira vai a 1 dentro da mesma transação:
 * o que chegou nunca volta para a fila de envio.
 */
'use strict';
const crypto = require('node:crypto');
const { compare, isHlc } = require('./crdt.cjs');
const { afinar } = require('../db/sqlite-tuning.cjs');

/** Ordem por unidade de código (igual em qualquer idioma do sistema: a mesma do servidor e da assinatura). */
const byCodeUnit = (a, b) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, section TEXT NOT NULL, hlc TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, value TEXT, hash TEXT NOT NULL, origin TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'dados');
CREATE INDEX IF NOT EXISTS records_section ON records (section, id);
CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS applied (event TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS outbox (batch TEXT PRIMARY KEY, created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, deltas TEXT NOT NULL, last_error TEXT);
CREATE TABLE IF NOT EXISTS cursors (name TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS flags (one INTEGER PRIMARY KEY CHECK (one = 1), is_pulling INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO flags (one, is_pulling) VALUES (1, 0);
CREATE TRIGGER IF NOT EXISTS records_local_ins AFTER INSERT ON records WHEN (SELECT is_pulling FROM flags WHERE one = 1) = 0
BEGIN INSERT OR IGNORE INTO pending (id) VALUES (NEW.id); END;
CREATE TRIGGER IF NOT EXISTS records_local_upd AFTER UPDATE ON records WHEN (SELECT is_pulling FROM flags WHERE one = 1) = 0
BEGIN INSERT OR IGNORE INTO pending (id) VALUES (NEW.id); END;
`;

/** Texto canônico (chaves em ordem): o mesmo valor sempre dá o mesmo hash. */
function canonical(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort(byCodeUnit).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}
const hashOf = (value, deleted = false) => crypto.createHash('sha256').update(deleted ? '\u0000apagado' : canonical(value)).digest('hex');

function openStore({ file, DatabaseSync = require('node:sqlite').DatabaseSync, now = Date.now }) {
  const db = new DatabaseSync(file);
  afinar(db, { arquivo: file, sincrono: 'FULL' }); // WAL com gravação completa: o que vai para os outros PCs não se perde
  db.exec(SCHEMA);
  const q = {
    get: db.prepare('SELECT id, section, hlc, deleted, value, hash, origin, kind FROM records WHERE id = ?'),
    put: db.prepare('INSERT INTO records (id, section, hlc, deleted, value, hash, origin, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET section = excluded.section, hlc = excluded.hlc, deleted = excluded.deleted, value = excluded.value, hash = excluded.hash, origin = excluded.origin, kind = excluded.kind'),
    section: db.prepare('SELECT id, hlc, deleted, value, origin FROM records WHERE section = ? ORDER BY id'),
    sectionsAll: db.prepare('SELECT section, COUNT(*) AS n FROM records GROUP BY section'),
    pending: db.prepare('SELECT p.id, r.section, r.hlc, r.deleted, r.value, r.kind FROM pending p JOIN records r ON r.id = p.id ORDER BY p.id LIMIT ?'),
    pendingCount: db.prepare('SELECT COUNT(*) AS n FROM pending'),
    unpend: db.prepare('DELETE FROM pending WHERE id = ?'),
    pendingHas: db.prepare('SELECT 1 AS ok FROM pending WHERE id = ?'),
    applied: db.prepare('SELECT 1 AS ok FROM applied WHERE event = ?'),
    markApplied: db.prepare('INSERT OR IGNORE INTO applied (event, at) VALUES (?, ?)'),
    pruneApplied: db.prepare('DELETE FROM applied WHERE at < ?'),
    cursor: db.prepare('SELECT value FROM cursors WHERE name = ?'),
    setCursor: db.prepare('INSERT INTO cursors (name, value, at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, at = excluded.at'),
    cursorsAll: db.prepare('SELECT name, value, at FROM cursors ORDER BY name'),
    meta: db.prepare('SELECT value FROM meta WHERE key = ?'),
    setMeta: db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    pulling: db.prepare('UPDATE flags SET is_pulling = ? WHERE one = 1'),
    all: db.prepare('SELECT id, section, hlc, deleted, value, kind FROM records ORDER BY id'),
    since: db.prepare('SELECT id, section, hlc, deleted, value, kind, origin FROM records WHERE hlc > ? ORDER BY hlc LIMIT ?'),
    remove: db.prepare('DELETE FROM records WHERE section = ?'),
    lowerHlc: db.prepare('UPDATE records SET hlc = ? WHERE id = ? AND hlc = ?')
  };
  const parse = (row) => (row ? { ...row, deleted: Boolean(row.deleted), value: row.value == null ? null : JSON.parse(row.value) } : null);
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const out = fn(); db.exec('COMMIT'); return out; } catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  return {
    db, tx,
    get: (id) => parse(q.get.get(id)),
    /** Mudança feita neste PC: só grava (e entra na fila) se o valor mudou de verdade. `hlc` pode ser uma função. */
    putLocal(record, { origin }) {
      const hash = hashOf(record.value, record.deleted);
      const current = q.get.get(record.id);
      if (current && current.hash === hash && Boolean(current.deleted) === Boolean(record.deleted)) return false;
      const hlc = typeof record.hlc === 'function' ? record.hlc() : record.hlc; // carimbo só para o que mudou
      q.put.run(record.id, record.section, hlc, record.deleted ? 1 : 0, record.deleted ? null : JSON.stringify(record.value ?? null), hash, origin, record.kind || 'dados');
      return true;
    },
    /**
     * Aplica registros que vieram de fora (LWW pelo HLC), com is_pulling = 1 na mesma transação.
     * Devolve { applied, ignored, conflicts } (conflito = os dois PCs mudaram; o mais novo venceu).
     */
    applyRemote(records, { at = now() } = {}) {
      return tx(() => {
        q.pulling.run(1);
        let applied = 0; let ignored = 0; let conflicts = 0;
        try {
          for (const record of records) {
            if (!record || !isHlc(record.hlc) || (record.event && q.applied.get(record.event))) { ignored += 1; continue; }
            const current = q.get.get(record.id);
            if (current && compare(record.hlc, current.hlc) <= 0) {
              if (current.hlc !== record.hlc && q.pendingHas.get(record.id)) conflicts += 1;
              ignored += 1;
            } else {
              if (current && q.pendingHas.get(record.id)) conflicts += 1;
              q.put.run(record.id, record.section, record.hlc, record.deleted ? 1 : 0, record.deleted ? null : JSON.stringify(record.value ?? null), hashOf(record.value, record.deleted), String(record.origin || 'remoto'), record.kind || 'dados');
              q.unpend.run(record.id); // o mais novo veio de fora: a versão local que esperava envio perdeu
              applied += 1;
            }
            if (record.event) q.markApplied.run(record.event, at);
          }
        } finally { q.pulling.run(0); }
        return { applied, ignored, conflicts };
      });
    },
    /** A trava do servidor baixou o HLC de registros daqui: corrige sem voltar para a fila (só se nada mudou depois). */
    lowerHlc(changes) {
      return tx(() => {
        q.pulling.run(1);
        let n = 0;
        try { for (const { id, from, to } of changes) if (isHlc(to) && compare(to, from) < 0) n += Number(q.lowerHlc.run(to, id, from).changes) || 0; } finally { q.pulling.run(0); }
        return n;
      });
    },
    section: (name) => q.section.all(name).map(parse),
    sections: () => Object.fromEntries(q.sectionsAll.all().map((row) => [row.section, Number(row.n)])),
    all: () => q.all.all().map(parse),
    /** Registros com carimbo maior que `hlc` (Sync LAN: o que o outro PC ainda não viu daqui). */
    since: (hlc, limit = 5000) => q.since.all(String(hlc || ''), limit).map(parse),
    pending: (limit = 500) => q.pending.all(limit).map(parse),
    pendingCount: () => Number(q.pendingCount.get().n),
    unpend: (ids) => tx(() => { for (const id of ids) q.unpend.run(id); }),
    isApplied: (event) => Boolean(q.applied.get(event)),
    markApplied: (event, at = now()) => q.markApplied.run(event, at),
    pruneApplied: (olderThan) => q.pruneApplied.run(olderThan),
    cursor: (name, fallback = null) => { const row = q.cursor.get(name); return row ? row.value : fallback; },
    setCursor: (name, value, at = now()) => q.setCursor.run(name, String(value), at),
    cursors: () => q.cursorsAll.all().map((row) => ({ ...row })),
    meta: (key, fallback = null) => { const row = q.meta.get(key); return row ? JSON.parse(row.value) : fallback; },
    setMeta: (key, value) => q.setMeta.run(key, JSON.stringify(value)),
    /** Esquece uma seção inteira neste PC (sem eco: não vira apagamento nos outros). */
    dropSection: (name) => tx(() => { q.pulling.run(1); try { q.remove.run(name); } finally { q.pulling.run(0); } }),
    close: () => { try { db.close(); } catch { /* já fechado */ } }
  };
}

module.exports = { openStore, canonical, hashOf };
