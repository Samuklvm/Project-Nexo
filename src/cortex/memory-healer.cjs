/*
 * Auto-cura da memória do Cortex (0.11.18, A14). Quando memoria.db não abre por corrupção, três estágios, do que perde
 * menos para o que perde mais. Nada é apagado: o que estava estragado vai para memoria.corrompido-<t>.db*.
 *
 *  1. Isolar o -wal e o -shm danificados e abrir só o arquivo principal (perde só o que ainda não tinha ido do WAL
 *     para o arquivo, alguns segundos ou minutos).
 *  2. Restaurar a cópia de segurança mais nova que passa no integrity_check, sem o -wal/-shm antigos, e marcar o
 *     "re-pull" E2EE: o sync devolve à memória os registros que ele já tinha copiado depois daquela cópia.
 *  3. Resgatar do arquivo estragado as linhas que ainda dá para ler (faixa por faixa) para um banco novo.
 *
 * Também guarda a cópia diária e a de antes de uma migração (só as 3 mais novas de cada tipo, todas conferidas).
 * Sem Electron: o curador recebe a função que abre o banco (a mesma de memory.cjs) e o relógio.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Guard = require('../../electron/db/db-guardian.cjs');

const RETER = 3;
const DIARIA = /^memoria-\d{4}-\d{2}-\d{2}\.db$/;
const PRE = /^memoria-pre-v\d+-.*\.db$/;
const TODAS = /^memoria-.*\.db$/;
const MARCA = 'cura.json';
// O que a memória sabe de uma cópia restaurada para o sync: os registros copiados depois dela voltam (re-pull).
const SINCRONIZADOS = ['lembranca', 'reflexao', 'conclusao', 'relacao', 'proposta', 'retificacao', 'ajuste'];

const dia = (t) => new Date(t).toISOString().slice(0, 10);

/** As tabelas de um esquema ({ nome: 'CREATE TABLE ...' }), lidas de um banco na memória com o esquema aplicado. */
function tabelasDe(schema) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(schema);
    return Object.fromEntries(db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => [r.name, r.sql]));
  } finally { db.close(); }
}

/** O arquivo começa com o cabeçalho do SQLite? */
function ehSqlite(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(16);
    return fs.readSync(fd, b, 0, 16, 0) === 16 && b.toString('latin1') === 'SQLite format 3\u0000';
  } catch { return false; } finally { if (fd !== null) fs.closeSync(fd); }
}

function maxId(db) {
  try { return Number(db.prepare('SELECT max(id) AS m FROM registros').get().m) || 0; } catch { return 0; }
}

function marcar(dir, dados) {
  try { fs.writeFileSync(path.join(dir, MARCA), JSON.stringify(dados)); } catch { /* sem marca, só não há re-pull */ }
}

/** A marca da última cura (ou null). */
function lerMarca(dir) {
  try { const v = JSON.parse(fs.readFileSync(path.join(dir, MARCA), 'utf8')); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

function apagarMarca(dir) { fs.rmSync(path.join(dir, MARCA), { force: true }); }

function quarentena(file, now) {
  const guardado = file.replace(/\.db$/, `.corrompido-${now()}.db`);
  for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(file + ext)) fs.renameSync(file + ext, guardado + ext);
  return guardado;
}

/**
 * Abre memoria.db curando se preciso. -> { db, estagio (0 = abriu direto), guardado?, perdidas? }
 * Lança o erro original se nenhum estágio der certo (quem chama devolve { ok: false } e não toca em nada).
 */
function abrirCurando({ file, pastaBackup, abrir, ehCorrupcao, schema, now = Date.now, log = () => {} }) {
  const dir = path.dirname(file);
  let erro;
  try { return { db: abrir(file), estagio: 0 }; } catch (e) { erro = e; }
  if (!ehCorrupcao(erro)) throw erro;
  const t = now();

  // 1: sem o -wal/-shm
  const isolados = Guard.isolar(file, `isolado-${t}`);
  if (isolados.length) {
    try {
      const db = abrir(file);
      marcar(dir, { estagio: 1, at: t, motivo: String(erro.message || erro).slice(0, 200) });
      log('memoria', `curada no estágio 1 (WAL isolado): ${erro.message}`, 'aviso');
      return { db, estagio: 1, isolados };
    } catch (e) { if (!ehCorrupcao(e)) throw e; }
  }

  // 2: a cópia boa mais nova
  const restaurando = `${file}.restaurando`;
  const idade = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  for (const copia of Guard.copias(pastaBackup, TODAS).sort((a, b) => idade(b) - idade(a))) {
    Guard.apagar(restaurando);
    if (!Guard.validar(copia)) continue;
    try {
      fs.copyFileSync(copia, restaurando);
      abrir(restaurando).close();
      for (const ext of ['-wal', '-shm']) fs.rmSync(restaurando + ext, { force: true });
    } catch { Guard.apagar(restaurando); continue; }
    const guardado = quarentena(file, () => t);
    fs.renameSync(restaurando, file);
    const db = abrir(file);
    marcar(dir, { estagio: 2, at: t, repull: true, maxId: maxId(db), copia: path.basename(copia), motivo: String(erro.message || erro).slice(0, 200) });
    log('memoria', `curada no estágio 2 (cópia ${path.basename(copia)}): ${erro.message}`, 'aviso');
    return { db, estagio: 2, guardado, copia };
  }

  // 3: resgatar o que ainda dá para ler
  const resgate = `${file}.resgate`;
  try {
    // só resgata de um SQLite de verdade, e só troca o arquivo se alguma linha voltou (senão fica como estava)
    if (!ehSqlite(file)) throw new Error('não é um arquivo SQLite');
    const conta = Guard.extrair(file, resgate, { tabelas: tabelasDe(schema) });
    if (!conta.salvas) throw new Error('nenhuma linha legível');
    abrir(resgate).close();
    for (const ext of ['-wal', '-shm']) fs.rmSync(resgate + ext, { force: true });
    const guardado = quarentena(file, () => t);
    fs.renameSync(resgate, file);
    const db = abrir(file);
    try { db.exec("DELETE FROM meta WHERE key = 'canonico_v'"); } catch { /* as tabelas canônicas se refazem na próxima abertura */ }
    marcar(dir, { estagio: 3, at: t, repull: true, maxId: maxId(db), ...conta, motivo: String(erro.message || erro).slice(0, 200) });
    log('memoria', `curada no estágio 3 (resgate: ${conta.salvas} linhas, ${conta.perdidas} faixas perdidas): ${erro.message}`, 'aviso');
    return { db, estagio: 3, guardado, ...conta };
  } catch (e) {
    Guard.apagar(resgate);
    log('memoria', `nenhum estágio curou a memória: ${e.message}`, 'erro');
    throw erro;
  }
}

/** Cópia diária conferida (uma por dia); guarda as 3 mais novas. -> destino ou null (já existia) */
async function copiaDiaria(db, pastaBackup, now = Date.now) {
  const destino = path.join(pastaBackup, `memoria-${dia(now())}.db`);
  if (fs.existsSync(destino)) return null;
  await Guard.snapshot(db, destino);
  Guard.reter(pastaBackup, DIARIA, RETER);
  return destino;
}

/** Cópia síncrona antes de migrar o esquema (só se a memória já tem algo). -> destino ou null */
function copiaPreMigracao(db, pastaBackup, versao, now = Date.now) {
  const tem = (() => { try { return Boolean(db.prepare('SELECT 1 FROM registros LIMIT 1').get() || db.prepare('SELECT 1 FROM minutos LIMIT 1').get()); } catch { return false; } })();
  if (!tem) return null;
  const destino = path.join(pastaBackup, `memoria-pre-v${versao}-${dia(now())}.db`);
  if (fs.existsSync(destino)) return destino;
  Guard.snapshotSync(db, destino);
  Guard.reter(pastaBackup, PRE, RETER);
  return destino;
}

/**
 * Re-pull E2EE: devolve à memória restaurada os registros que o sync já tinha copiado depois da cópia (com o mesmo
 * id e a mesma hora). `linhas` = valores da seção 'memoria' do sync deste PC. -> quantos voltaram
 */
function reimportar(db, linhas, { desde = 0, fts = null } = {}) {
  const inserir = db.prepare('INSERT OR IGNORE INTO registros (id, at, kind, inv, ref, prev, data) VALUES (?, ?, ?, ?, ?, ?, ?)');
  let voltaram = 0;
  const boas = (Array.isArray(linhas) ? linhas : []).filter((r) => r && Number(r.id) > desde && SINCRONIZADOS.includes(r.kind) && Number.isFinite(Number(r.at)))
    .sort((a, b) => Number(a.id) - Number(b.id));
  db.exec('BEGIN');
  try {
    for (const r of boas) {
      const res = inserir.run(Number(r.id), Number(r.at), r.kind, r.inv ?? null, r.ref ?? null, r.prev ?? null, JSON.stringify(r.data ?? {}));
      if (res.changes) { voltaram += 1; if (fts) { try { fts(Number(r.id), r.kind, r.data); } catch { /* o índice se refaz */ } } }
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* nada aberto */ } throw e; }
  return voltaram;
}

/**
 * O re-pull na abertura do sync: se a última cura restaurou uma cópia (estágios 2 e 3), os registros deste PC que o
 * sync guardou depois dela voltam para a memória, e o cursor do sync acompanha o maior id. -> quantos voltaram ou null
 */
async function repullDoSync({ dir, store, memory, deviceId }) {
  const marca = lerMarca(dir);
  if (!marca || !marca.repull || !store || !memory || typeof memory.reimportar !== 'function') return null;
  const desde = Number(marca.maxId) || 0;
  const linhas = store.section('memoria').map((r) => r && r.value).filter((v) => v && v.pc === deviceId);
  const voltaram = await memory.reimportar(linhas, desde);
  const maior = linhas.reduce((m, v) => Math.max(m, Number(v.id) || 0), desde);
  store.setCursor('memoria:registros', maior);
  apagarMarca(dir);
  return voltaram;
}

module.exports = { RETER, SINCRONIZADOS, abrirCurando, apagarMarca, copiaDiaria, copiaPreMigracao, lerMarca, reimportar, repullDoSync, tabelasDe };
