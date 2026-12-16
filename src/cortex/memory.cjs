/*
 * Memória eterna do Cortex: um arquivo SQLite (memoria.db) onde nada do que importa é apagado nem reescrito.
 * Minutos, eventos, retratos da máquina e registros (hipóteses, crenças, provas...) só aceitam INSERT: gatilhos
 * recusam UPDATE e DELETE. Só a "câmera" (amostras de alta resolução, descartáveis) e o "meta" mudam.
 * Sem Electron aqui: quem chama injeta a pasta (`dir`) e o relógio (`now`).
 *
 * Arquivo estragado: tenta os backups do mais novo ao mais antigo, cada um copiado antes para memoria.db.restaurando e
 * conferido; só com uma cópia boa o estragado (com o -wal e o -shm) vira memoria.corrompido-<t>.db*, e a cópia toma o
 * lugar. Sem backup bom, nada é renomeado.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { afinar, checkpoint } = require('../../electron/db/sqlite-tuning.cjs');

const MIN = 60000;
const FUTURO_MAX = 5 * MIN; // minuto mais de 5 min à frente do relógio é relógio errado: não entra
const BACKUPS_MAX = 3;
const DESDE = Date.UTC(2020, 0, 1); // minuto antes disso é hora quebrada (null, '' e 0 viram a época 0): não entra
const CAMERA_MAX_BYTES = 50 * 1024 * 1024; // a câmera vai junto de cada cópia de segurança: pequena de propósito
const CAMERA_MAX_AGE_MS = 7 * 24 * 60 * MIN; // sessão inteira com mais de 7 dias sai da câmera (o trecho citado fica)
// 'proposta': o teste que o Cortex fez de um item do plano do otimizador (o que provou, antes de recomendar aplicar).
// 'laboratorio': o que uma rodada do laboratório mudou na memória dele (evidência por ajuste, valores recusados) ou um
// recomeço; 'rodada': a linha do histórico de cada rodada da sala Laboratório (fase 1).
// 0.11.16 (fase 3, memória v2): 'lembranca' (o que o Cortex guarda com importância 1 a 10), 'reflexao' (o que ele
// concluiu juntando lembranças, no repouso ou quando a importância somada passa do limiar), 'replay' (reinvestigar a
// própria previsão errada), 'retificacao' (o que dependia de uma conclusão errada) e 'colateral' (o que um ajuste
// pode prejudicar, medido ou respondido pela pessoa).
const KINDS = ['investigacao', 'hipotese', 'crenca', 'experimento', 'prova', 'conclusao', 'relacao', 'pensamento', 'necessidade', 'trecho', 'pedido', 'ajuste', 'proposta', 'laboratorio', 'rodada', 'descoberta', 'previsao',
  'lembranca', 'reflexao', 'replay', 'retificacao', 'colateral'];
/*
 * Memória v2: busca de texto completo (SQLite FTS5) sobre o que tem texto. O índice `busca` usa o id do registro como
 * rowid; ele não faz parte da memória eterna (pode ser refeito a qualquer hora a partir dos registros). Sem FTS5 no
 * SQLite, a busca cai para LIKE.
 */
const TEXTO_DE = {
  lembranca: (d) => d.texto, reflexao: (d) => d.texto, replay: (d) => d.texto, retificacao: (d) => d.texto, colateral: (d) => d.texto,
  pensamento: (d) => d.text,
  descoberta: (d) => (Array.isArray(d.ideias) ? d.ideias.map((i) => `${i.titulo || ''} ${i.ajuste || ''}`).join('. ') : '')
};
function textoDe(kind, data) {
  const f = TEXTO_DE[kind];
  if (!f || !data || typeof data !== 'object') return '';
  const t = f(data);
  return typeof t === 'string' ? t.slice(0, 4000) : '';
}
/** A pergunta em termos do FTS5: palavras soltas (letras e números), cada uma entre aspas e com prefixo, unidas por OR. */
function consultaFts(texto) {
  const palavras = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{2,}/g) || [];
  const unicas = [...new Set(palavras)].slice(0, 24);
  return unicas.length ? unicas.map((w) => `"${w}"*`).join(' OR ') : '';
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS minutos (t INTEGER PRIMARY KEY, cpu, mem, disk, gpu, temp, cpuTemp, clock, clockRatio, culprit, origem TEXT DEFAULT 'vivo');
CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT);
CREATE TABLE IF NOT EXISTS maquina (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS registros (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, inv INTEGER, ref INTEGER, prev INTEGER, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS camera (session TEXT NOT NULL, t INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS idx_registros ON registros (kind, inv, id);
CREATE INDEX IF NOT EXISTS idx_eventos ON eventos (at);
CREATE INDEX IF NOT EXISTS idx_eventos_kind ON eventos (kind, at, id);
CREATE INDEX IF NOT EXISTS idx_camera ON camera (session, t);
`;

function trigger(tabela, op) {
  return `CREATE TRIGGER IF NOT EXISTS eterno_${op.toLowerCase()}_${tabela} BEFORE ${op} ON ${tabela} BEGIN SELECT RAISE(ABORT, 'memoria eterna'); END;`;
}
const TRIGGERS = ['minutos', 'eventos', 'maquina', 'registros'].flatMap((t) => [trigger(t, 'UPDATE'), trigger(t, 'DELETE')]).join('\n');

/* Ordem por código de caractere (a mesma do sort() padrão). Não usar localeCompare: a ordem mudaria com o idioma do
   PC, e o texto canônico dos retratos já gravados na memória eterna deixaria de bater. */
const porCodigo = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** JSON com chaves em ordem fixa: dois retratos iguais dão o mesmo texto. */
function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort(porCodigo).filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}

function dia(ms) { return new Date(ms).toISOString().slice(0, 10); }
function parse(txt) { try { return JSON.parse(txt); } catch { return null; } }
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? Number(v) : null);

function rowOf(r) {
  return r ? { id: r.id, at: r.at, kind: r.kind, inv: r.inv, ref: r.ref, prev: r.prev, data: parse(r.data) } : null;
}

/** Corrupção de verdade (SQLITE_CORRUPT=11, SQLITE_NOTADB=26). Trava, disco cheio ou permissão NÃO são corrupção. */
function ehCorrupcao(e) {
  if (!e) return false;
  if (e.corrompido || e.errcode === 11 || e.errcode === 26) return true;
  return /not a database|malformed|disk image is malformed|file is encrypted/i.test(String(e.message || ''));
}

function abrir(file, busyMs) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { timeout: busyMs });
  try {
    afinar(db, { arquivo: file, busyMs }); // WAL + NORMAL, 64 MB de cache, 256 MB de mmap (0.11.18, item 17)
    db.exec(SCHEMA);
    db.exec(TRIGGERS);
    if (db.prepare('PRAGMA user_version').get().user_version < 1) db.exec('PRAGMA user_version = 1');
    try { db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS busca USING fts5(texto, tokenize='unicode61 remove_diacritics 2')"); } catch { /* SQLite sem FTS5: a busca usa LIKE */ }
    const qc = db.prepare('PRAGMA quick_check').get();
    if (qc && Object.values(qc)[0] !== 'ok') { const err = new Error(`quick_check falhou: ${Object.values(qc)[0]}`); err.corrompido = true; throw err; }
  } catch (e) { try { db.close(); } catch { /* já estava ruim */ } throw e; }
  return db;
}

/** Algum backup abre e passa no quick_check? Copia para `alvo` e devolve true; senão apaga a cópia e devolve false. */
function copiaBoa(origem, alvo, busyMs) {
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(alvo + ext, { force: true });
  try {
    fs.copyFileSync(origem, alvo);
    abrir(alvo, busyMs).close();
    for (const ext of ['-wal', '-shm']) fs.rmSync(alvo + ext, { force: true });
    return true;
  } catch {
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(alvo + ext, { force: true });
    return false;
  }
}

// As partes de createMemory (src/cortex/memory/), instaladas na ordem do código original.
const PARTES = [require('./memory/gravacao-e-leitura.cjs'), require('./memory/rollup.cjs'), require('./memory/canonico.cjs')];

function createMemory({ dir, now = Date.now, flushMs = 4000, cameraMaxBytes = CAMERA_MAX_BYTES, cameraMaxAgeMs = CAMERA_MAX_AGE_MS, busyMs = 5000 } = {}) {
  const ctx = {}; // as partes (src/cortex/memory/) leem e escrevem aqui
  if (!dir) return { ok: false, error: 'sem pasta' };
  const file = path.join(dir, 'memoria.db');
  const pastaBackup = path.join(dir, 'backups');
  ctx.db = undefined;
  try {
    fs.mkdirSync(dir, { recursive: true });
    try { ctx.db = abrir(file, busyMs); } catch (e) {
      // só corrupção de verdade vai para a quarentena; trava/disco cheio/permissão devolvem erro e deixam o arquivo quieto
      if (!ehCorrupcao(e)) return { ok: false, error: `memória não abriu: ${e.message}` };
      // arquivo estragado: a cópia boa do backup mais novo vem primeiro; só então o estragado (e o -wal/-shm) sai de lado
      const backups = fs.existsSync(pastaBackup) ? fs.readdirSync(pastaBackup).filter((f) => /^memoria-.*\.db$/.test(f)).sort().reverse() : [];
      const restaurando = `${file}.restaurando`;
      if (!backups.some((b) => copiaBoa(path.join(pastaBackup, b), restaurando, busyMs))) return { ok: false, error: `memória ilegível: ${e.message}` };
      const guardado = path.join(dir, `memoria.corrompido-${now()}.db`);
      for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(file + ext)) fs.renameSync(file + ext, guardado + ext);
      fs.renameSync(restaurando, file);
      ctx.db = abrir(file, busyMs);
    }
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }

  Object.assign(ctx, {
    DESDE, FUTURO_MAX, KINDS, MIN, TEXTO_DE, cameraMaxAgeMs, cameraMaxBytes, canonico, consultaFts, flushMs, now,
    num, parse, rowOf, textoDe
  });
  PARTES.forEach((instalar) => instalar(ctx)); // gravacao-e-leitura, rollup (resumo por hora), canonico (9 tabelas)
  const {
    addEvent, addMachine, addMinute, batch, buscar, camera, countEvents, events, findEvent, flush, horaBoa,
    inserirMinuto, latest, leitura, list, minuteBuckets, minutes, record, saude, seguro, sql, transacao
  } = ctx;

  /** Cópia consistente (API de backup do SQLite) uma vez por dia; guarda só as 3 últimas. */
  async function backupDaily() {
    flush();
    fs.mkdirSync(pastaBackup, { recursive: true });
    const destino = path.join(pastaBackup, `memoria-${dia(now())}.db`);
    if (fs.existsSync(destino)) return null;
    const tmp = `${destino}.parcial`;
    try {
      await require('node:sqlite').backup(ctx.db, tmp);
      fs.renameSync(tmp, destino);
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    seguro(() => sql.setMeta.run('backup_ultimo', String(now())), null);
    const todos = fs.readdirSync(pastaBackup).filter((f) => /^memoria-.*\.db$/.test(f)).sort();
    for (const velho of todos.slice(0, Math.max(0, todos.length - BACKUPS_MAX))) fs.rmSync(path.join(pastaBackup, velho), { force: true });
    return destino;
  }

  /** Quando foi a última cópia de segurança diária (ms), ou null. */
  function lastBackupAt() {
    const v = Number(leitura(() => (sql.getMeta.get('backup_ultimo') || {}).value, null));
    return Number.isFinite(v) && v > 0 ? v : null;
  }

  /**
   * Cópia consistente da memória viva para `destino` (a pessoa escolhe). Grava num arquivo parcial e só então troca o
   * nome, então um erro no meio não deixa meia cópia nem estraga uma cópia antiga. Nunca escreve na própria memória.
   */
  async function backup(destino) {
    const alvo = path.resolve(String(destino || ''));
    if (!destino || path.resolve(file) === alvo || path.resolve(pastaBackup) === path.dirname(alvo) && /^memoria-.*\.db$/.test(path.basename(alvo))) throw new Error('esse é o arquivo da memória viva; escolha outro lugar');
    flush();
    const tmp = `${alvo}.parcial`;
    try {
      await require('node:sqlite').backup(ctx.db, tmp);
      fs.renameSync(tmp, alvo);
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    return alvo;
  }

  /** Traz o histórico do formato antigo (history.json / brain.json). Roda uma vez só: o resto vira 0. */
  function importLegacy({ history, brain } = {}) {
    flush();
    return seguro(() => {
    if (sql.getMeta.get('legado_importado')) return { ok: true, imported: 0 };
    let imported = 0;
    transacao(() => {
      for (const m of Array.isArray(history) ? history : []) {
        if (m && horaBoa(m.t)) imported += inserirMinuto({ ...m, t: Math.floor(Number(m.t)) }, 'importado');
      }
      // O cérebro antigo que não grava desfaz tudo: sem ele, a importação não pode ficar marcada como feita.
      if (brain && typeof brain === 'object' && !(record('ajuste', { data: { origem: 'legado', brain } }) > 0)) throw new Error('o cérebro antigo não gravou');
      sql.setMeta.run('legado_importado', String(now()));
    });
    if (imported) ctx.rollupInvalidar(); // minutos antigos entraram: o resumo por hora é refeito na próxima manutenção
    return { ok: true, imported };
    }, { ok: false, imported: 0 });
  }

  /**
   * Manutenção do repouso (0.11.18, item 18): resume as horas completas dos minutos e esvazia o -wal com um
   * checkpoint TRUNCATE (o arquivo -wal volta a zero em vez de crescer para sempre). Nunca lança.
   */
  function manutencao({ maxHoras } = {}) {
    const resumo = seguro(() => ctx.rollup(maxHoras ? { maxHoras } : {}), null);
    const wal = seguro(() => checkpoint(ctx.db, 'TRUNCATE'), null);
    return { resumo, wal };
  }

  function sizeBytes() {
    const g = (p) => ctx.db.prepare(`PRAGMA ${p}`).get()[p];
    return g('page_count') * g('page_size');
  }

  /** Uso total em disco: o arquivo vivo, o -wal, o -shm e as cópias de segurança. */
  function diskBytes() {
    const tam = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
    let n = tam(file) + tam(`${file}-wal`) + tam(`${file}-shm`);
    try { for (const f of fs.readdirSync(pastaBackup)) n += tam(path.join(pastaBackup, f)); } catch { /* sem cópias ainda */ }
    return n;
  }

  return {
    ok: true,
    memory: {
      addMinute, addEvent, addMachine, record, latest, list, buscar, temBusca: () => Boolean(ctx.fts), minutes, minuteBuckets, events, countEvents, findEvent, batch, camera, backupDaily, lastBackupAt, backup, file, importLegacy, sizeBytes, diskBytes, flush, manutencao, canonico: ctx.canonico,
      setFlushMs(ms) { ctx.flushAtual = Math.max(1, Number(ms) || ctx.flushAtual); },
      getMeta(key) { const r = sql.getMeta.get(String(key)); return r ? r.value : null; },
      /** false se a gravação falhou (veja health()). */
      setMeta(key, value) { return seguro(() => { sql.setMeta.run(String(key), value == null ? null : String(value)); return true; }, false); },
      /** Estado de saúde: { ok, lastError, lastErrorAt, failures, queued }. ok=false enquanto a última escrita falhou. */
      health() { return { ...saude, queued: ctx.filaMinutos.length + ctx.filaMaquina.length }; },
      close() {
        if (ctx.fechado) return;
        try { flush(); } finally { ctx.fechado = true; if (ctx.timer) clearTimeout(ctx.timer); ctx.db.close(); }
      },
      _db: ctx.db,
    },
  };
}

module.exports = { createMemory, KINDS, CAMERA_MAX_BYTES, CAMERA_MAX_AGE_MS, consultaFts, textoDe };
