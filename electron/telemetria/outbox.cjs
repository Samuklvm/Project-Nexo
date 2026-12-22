/*
 * telemetry_outbox (0.11.18, item 56): a fila do que vai para o servidor, num SQLite próprio (envio.db, WAL). O que entra
 * aqui sobrevive a queda de energia, falta de internet e app fechado; só sai quando o servidor confirma ou quando a
 * pessoa desliga aquele envio.
 *
 *  - `chave` é única: guardar de novo o mesmo dia de telemetria troca o resumo em vez de criar outro.
 *  - `envelope` é o id do envio em que o item já foi: uma nova tentativa repete o MESMO id com os MESMOS itens, e o
 *    servidor reconhece a repetição. Trocar o conteúdo de um item solta ele do envelope antigo.
 *  - O e-mail nunca é gravado aqui: ele é decidido na hora de mandar.
 *
 * O mesmo arquivo guarda as medidas do dia (electron/telemetria/medidas.cjs). Sem SQLite: { ok: false }.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { afinar, escreverJa } = require('../db/sqlite-tuning.cjs');

const DAY = 24 * 3600 * 1000;
const SCHEMA = `
CREATE TABLE IF NOT EXISTS telemetry_outbox (
  chave TEXT PRIMARY KEY, tipo TEXT NOT NULL, prio INTEGER NOT NULL, corpo TEXT NOT NULL, criado INTEGER NOT NULL,
  proximo INTEGER NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0, envelope TEXT);
CREATE INDEX IF NOT EXISTS telemetry_outbox_proximo ON telemetry_outbox (proximo);
CREATE TABLE IF NOT EXISTS medidas (dia TEXT NOT NULL, nome TEXT NOT NULL, valor TEXT NOT NULL, PRIMARY KEY (dia, nome)) WITHOUT ROWID;
`;
/** Quanto cada tipo pode esperar na fila e o teto de itens (um PC sem internet por meses não enche o disco). */
const GUARDA = { errors: 14 * DAY, telemetry: 7 * DAY };
const MAX_ITENS = 300;
/** ~24 KB por envelope: a conta do servidor (BLAKE3 e limpeza) cabe com folga no tempo dele. */
const LOTE = { bytes: 24 * 1024, itens: 5 };

function createOutbox({ file, DatabaseSync = null } = {}) {
  let db;
  try {
    const Sqlite = DatabaseSync || require('node:sqlite').DatabaseSync;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    db = new Sqlite(file);
    afinar(db, { arquivo: file });
    db.exec(SCHEMA);
  } catch (error) {
    try { db?.close(); } catch { /* nem abriu */ }
    return { ok: false, error: String(error?.message || error) };
  }
  const q = {
    put: db.prepare(`INSERT INTO telemetry_outbox (chave, tipo, prio, corpo, criado, proximo) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(chave) DO UPDATE SET corpo = excluded.corpo, criado = excluded.criado, proximo = excluded.proximo, tentativas = 0, envelope = NULL`),
    first: db.prepare('SELECT * FROM telemetry_outbox WHERE proximo <= ? ORDER BY prio, criado, rowid LIMIT 1'),
    same: db.prepare('SELECT * FROM telemetry_outbox WHERE envelope = ? ORDER BY criado, rowid'),
    free: db.prepare('SELECT * FROM telemetry_outbox WHERE tipo = ? AND envelope IS NULL AND proximo <= ? ORDER BY criado, rowid LIMIT ?'),
    bind: db.prepare('UPDATE telemetry_outbox SET envelope = ? WHERE chave = ?'),
    done: db.prepare('DELETE FROM telemetry_outbox WHERE envelope = ?'),
    doneOne: db.prepare('DELETE FROM telemetry_outbox WHERE envelope = ? AND chave = ?'),
    later: db.prepare('UPDATE telemetry_outbox SET proximo = ?, tentativas = tentativas + 1 WHERE envelope = ?'),
    purge: db.prepare('DELETE FROM telemetry_outbox WHERE tipo = ?'),
    old: db.prepare('DELETE FROM telemetry_outbox WHERE tipo = ? AND criado < ?'),
    extra: db.prepare('DELETE FROM telemetry_outbox WHERE rowid NOT IN (SELECT rowid FROM telemetry_outbox ORDER BY criado DESC, rowid DESC LIMIT ?)'),
    next: db.prepare('SELECT MIN(proximo) AS proximo, COUNT(*) AS total FROM telemetry_outbox'),
    measure: db.prepare('INSERT INTO medidas (dia, nome, valor) VALUES (?, ?, ?) ON CONFLICT(dia, nome) DO UPDATE SET valor = excluded.valor'),
    measures: db.prepare('SELECT nome, valor FROM medidas WHERE dia = ?'),
    oldMeasures: db.prepare('DELETE FROM medidas WHERE dia < ?')
  };
  let closed = false;
  const parse = (row) => ({ chave: row.chave, corpo: JSON.parse(row.corpo) });

  return {
    ok: true,
    /** Guarda um item: errors = P0, telemetry = P1. */
    guardar({ chave, tipo, corpo, agora }) {
      if (closed) return false;
      escreverJa(db, () => {
        for (const [kind, ms] of Object.entries(GUARDA)) q.old.run(kind, agora - ms);
        q.put.run(chave, tipo, tipo === 'errors' ? 0 : 1, JSON.stringify(corpo), agora, agora);
        q.extra.run(MAX_ITENS);
      });
      return true;
    },
    /** O próximo envio pronto: { envelope, tipo, tentativas, itens: [{ chave, corpo }] } ou null. Um tipo por envelope. */
    lote(agora) {
      const first = closed ? null : q.first.get(agora);
      if (!first) return null;
      if (first.envelope) return { envelope: first.envelope, tipo: first.tipo, tentativas: Number(first.tentativas), itens: q.same.all(first.envelope).map(parse) };
      const envelope = randomUUID();
      const rows = [];
      let bytes = 0;
      for (const row of q.free.all(first.tipo, agora, LOTE.itens)) {
        bytes += Buffer.byteLength(row.corpo, 'utf8');
        if (rows.length && bytes > LOTE.bytes) break;
        rows.push(row);
      }
      escreverJa(db, () => { for (const row of rows) q.bind.run(envelope, row.chave); });
      return { envelope, tipo: first.tipo, tentativas: 0, itens: rows.map(parse) };
    },
    /** O servidor confirmou (ou recusou de vez): sai da fila. Com `chave`, só aquele item do envelope. */
    tirar(envelope, chave = null) { if (closed) return; if (chave === null) q.done.run(envelope); else q.doneOne.run(envelope, chave); },
    adiar(envelope, proximo) { if (!closed) q.later.run(proximo, envelope); },
    /** A pessoa desligou aquele envio: nada do que estava esperando sai. */
    limpar(tipo) { if (!closed) q.purge.run(tipo); },
    /** { proximo, total }: quando o próximo item fica pronto (null com a fila vazia). */
    estado() { const row = closed ? {} : q.next.get(); return { proximo: row.proximo == null ? null : Number(row.proximo), total: Number(row.total) || 0 }; },
    guardarMedidas(dia, medidas, antesDe) {
      if (closed) return;
      escreverJa(db, () => { for (const [nome, valor] of Object.entries(medidas)) q.measure.run(dia, nome, JSON.stringify(valor)); q.oldMeasures.run(antesDe); });
    },
    medidas(dia) { return closed ? {} : Object.fromEntries(q.measures.all(dia).map((row) => [row.nome, JSON.parse(row.valor)])); },
    limparMedidas() { if (!closed) db.exec('DELETE FROM medidas'); },
    close() { if (closed) return; closed = true; try { db.close(); } catch { /* o WAL termina na próxima abertura */ } }
  };
}

module.exports = { createOutbox, LOTE, MAX_ITENS };
