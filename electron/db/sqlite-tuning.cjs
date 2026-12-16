/*
 * Afinação única dos bancos SQLite do Nexo (v0.11.18, itens 17 e 18).
 *
 *   afinar(db, { arquivo, sincrono, busyMs, rede }) aplica e devolve o que ficou valendo:
 *     WAL, busy_timeout=5000, temp_store=MEMORY, cache_size=-64000 (64 MB), mmap_size=268435456 (256 MB) e
 *     synchronous=NORMAL. NORMAL só é seguro com WAL num disco local: se o WAL não pegar (pasta de rede, disco sem
 *     memória compartilhada), o banco volta para DELETE com synchronous=FULL e sem mmap. Quem não pode perder nem a
 *     última gravação (state.db, sync.db) pede sincrono: 'FULL'.
 *   checkpoint(db, modo)       PRAGMA wal_checkpoint(TRUNCATE) por padrão; devolve { ocupado, paginas, copiadas }
 *   escreverJa(db, fn)         BEGIN IMMEDIATE ... COMMIT (ou ROLLBACK): a trava de escrita vem no começo, não no meio
 *   ehCaminhoDeRede(arquivo)   \\servidor\pasta e \\?\UNC\ no Windows (WAL não funciona em pasta de rede)
 */
'use strict';

const PADRAO = Object.freeze({ busyMs: 5000, cacheKb: 64000, mmapBytes: 268435456 });

function ehCaminhoDeRede(arquivo) {
  const a = String(arquivo || '');
  return /^\\\\\?\\UNC\\/i.test(a) || /^\\\\[^\\?.]/.test(a) || /^\/\/[^/]/.test(a);
}

const valor = (db, pragma) => {
  const linha = db.prepare(`PRAGMA ${pragma}`).get();
  return linha ? Object.values(linha)[0] : null;
};

function afinar(db, { arquivo = '', sincrono = 'NORMAL', busyMs = PADRAO.busyMs, rede = ehCaminhoDeRede(arquivo) } = {}) {
  const espera = Math.max(0, Math.floor(Number(busyMs) || 0));
  db.exec(`PRAGMA busy_timeout=${espera}`);
  let wal = false;
  if (!rede) {
    try { wal = String(valor(db, 'journal_mode=WAL')).toLowerCase() === 'wal'; } catch { wal = false; }
  }
  if (!wal) db.exec('PRAGMA journal_mode=DELETE');
  // NORMAL perde no máximo a última transação num apagão, e só é seguro com WAL; fora dele, FULL sempre
  const sync = wal && String(sincrono).toUpperCase() === 'NORMAL' ? 'NORMAL' : 'FULL';
  db.exec(`PRAGMA synchronous=${sync}`);
  db.exec('PRAGMA temp_store=MEMORY');
  db.exec(`PRAGMA cache_size=-${PADRAO.cacheKb}`);
  db.exec(`PRAGMA mmap_size=${wal ? PADRAO.mmapBytes : 0}`);
  return {
    journal: String(valor(db, 'journal_mode')).toLowerCase(),
    synchronous: Number(valor(db, 'synchronous')), // 1 = NORMAL, 2 = FULL
    busyMs: Number(valor(db, 'busy_timeout')),
    tempStore: Number(valor(db, 'temp_store')), // 2 = MEMORY
    cacheSize: Number(valor(db, 'cache_size')),
    mmapSize: Number(valor(db, 'mmap_size')),
    rede
  };
}

const MODOS = new Set(['PASSIVE', 'FULL', 'RESTART', 'TRUNCATE']);

function checkpoint(db, modo = 'TRUNCATE') {
  const m = MODOS.has(String(modo).toUpperCase()) ? String(modo).toUpperCase() : 'TRUNCATE';
  const r = db.prepare(`PRAGMA wal_checkpoint(${m})`).get() || {};
  return { ocupado: Number(r.busy) === 1, paginas: Number(r.log), copiadas: Number(r.checkpointed) };
}

function escreverJa(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* a transação já tinha sido desfeita */ }
    throw e;
  }
}

module.exports = { PADRAO, afinar, checkpoint, escreverJa, ehCaminhoDeRede };
