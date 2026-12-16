/*
 * Guardião dos bancos SQLite (0.11.18, A14). Peças genéricas, sem política: quem decide quando usar cada uma é o
 * curador de cada banco (src/cortex/memory-healer.cjs para a memória do Cortex).
 *
 *  - snapshot(db, destino): cópia consistente pela API de backup do SQLite (nunca fs.copyFile com o WAL aberto),
 *    gravada num .parcial, conferida por PRAGMA integrity_check e só então renomeada.
 *  - snapshotSync(db, destino): o mesmo com VACUUM INTO, para quando não dá para esperar (antes de uma migração,
 *    que acontece na abertura síncrona).
 *  - reter(pasta, padrao, max): guarda só as `max` cópias mais novas (pelo nome, que leva a data).
 *  - validar(arquivo): abre só leitura e roda integrity_check (true/false, nunca lança).
 *  - isolar(arquivo, rotulo): tira o -wal e o -shm do caminho (renomeia; nada é apagado).
 *  - extrair(origem, destino, { tabelas }): resgate. Lê cada tabela por faixas de rowid e copia o que ainda dá para
 *    ler para um banco novo (a faixa que estoura é dividida até sobrar só a página ruim). Devolve quantas linhas
 *    salvou e quantas faixas perdeu.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const FAIXA = 4096; // linhas por leitura no resgate
const FAIXA_MIN = 16; // abaixo disso a faixa ruim é dada como perdida

function sqlite() { return require('node:sqlite'); }

function apagar(arquivo) {
  for (const ext of ['', '-wal', '-shm', '-journal']) fs.rmSync(arquivo + ext, { force: true });
}

/** O banco abre e o integrity_check diz "ok"? (só leitura; nunca lança) */
function validar(arquivo) {
  let db = null;
  try {
    db = new (sqlite().DatabaseSync)(arquivo, { readOnly: true });
    const linha = db.prepare('PRAGMA integrity_check').get();
    return Boolean(linha) && Object.values(linha)[0] === 'ok';
  } catch { return false; } finally { try { db?.close(); } catch { /* já estava fechado */ } }
}

function confirmar(tmp, destino) {
  if (!validar(tmp)) { apagar(tmp); throw new Error('a cópia não passou no integrity_check'); }
  for (const ext of ['-wal', '-shm']) fs.rmSync(tmp + ext, { force: true });
  fs.renameSync(tmp, destino);
  return destino;
}

/** Cópia consistente e conferida (API de backup). -> destino */
async function snapshot(db, destino) {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = `${destino}.parcial`;
  apagar(tmp);
  try { await sqlite().backup(db, tmp); } catch (e) { apagar(tmp); throw e; }
  return confirmar(tmp, destino);
}

/** Cópia consistente e conferida, síncrona (VACUUM INTO). -> destino */
function snapshotSync(db, destino) {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = `${destino}.parcial`;
  apagar(tmp);
  try { db.prepare('VACUUM INTO ?').run(tmp); } catch (e) { apagar(tmp); throw e; }
  return confirmar(tmp, destino);
}

/** Guarda só as `max` cópias mais novas que casam com `padrao`. -> nomes apagados */
function reter(pasta, padrao, max) {
  if (!fs.existsSync(pasta)) return [];
  const todos = fs.readdirSync(pasta).filter((f) => padrao.test(f)).sort();
  const velhos = todos.slice(0, Math.max(0, todos.length - max));
  for (const velho of velhos) apagar(path.join(pasta, velho));
  return velhos;
}

/** As cópias que casam com `padrao`, da mais nova para a mais velha (caminhos completos). */
function copias(pasta, padrao) {
  if (!fs.existsSync(pasta)) return [];
  return fs.readdirSync(pasta).filter((f) => padrao.test(f)).sort().reverse().map((f) => path.join(pasta, f));
}

/** Tira o -wal e o -shm do caminho do banco. -> lista dos arquivos guardados */
function isolar(arquivo, rotulo) {
  const guardados = [];
  for (const ext of ['-wal', '-shm']) {
    if (!fs.existsSync(arquivo + ext)) continue;
    const alvo = `${arquivo}${ext}.${rotulo}`;
    fs.renameSync(arquivo + ext, alvo);
    guardados.push(alvo);
  }
  return guardados;
}

function limites(origem, tabela) {
  try {
    const r = origem.prepare(`SELECT min(rowid) AS a, max(rowid) AS b FROM "${tabela}"`).get();
    return r && Number.isFinite(Number(r.a)) && Number.isFinite(Number(r.b)) && r.a !== null ? [Number(r.a), Number(r.b)] : null;
  } catch { return null; }
}

/** Copia uma faixa de rowid; se a leitura estoura, divide a faixa ao meio até FAIXA_MIN. */
function copiarFaixa(origem, inserir, tabela, a, b, conta) {
  let linhas;
  try { linhas = origem.prepare(`SELECT * FROM "${tabela}" WHERE rowid BETWEEN ? AND ?`).all(a, b); } catch {
    if (b - a + 1 <= FAIXA_MIN) { conta.perdidas += 1; return; }
    const meio = Math.floor((a + b) / 2);
    copiarFaixa(origem, inserir, tabela, a, meio, conta);
    copiarFaixa(origem, inserir, tabela, meio + 1, b, conta);
    return;
  }
  for (const linha of linhas) {
    try { inserir(linha); conta.salvas += 1; } catch { conta.recusadas += 1; }
  }
}

/**
 * Resgate de um banco estragado: `tabelas` = { nome: 'CREATE TABLE ...' } (o esquema vem de quem chama, porque o
 * sqlite_master do arquivo ruim pode estar entre as páginas perdidas). -> { salvas, perdidas, recusadas }
 */
function extrair(origem, destino, { tabelas }) {
  const { DatabaseSync } = sqlite();
  apagar(destino);
  const conta = { salvas: 0, perdidas: 0, recusadas: 0 };
  const ruim = new DatabaseSync(origem, { readOnly: true });
  const novo = new DatabaseSync(destino);
  try {
    novo.exec('PRAGMA journal_mode = DELETE');
    for (const [nome, criar] of Object.entries(tabelas)) {
      novo.exec(criar);
      const faixa = limites(ruim, nome);
      if (!faixa) continue;
      const colunas = novo.prepare(`PRAGMA table_info("${nome}")`).all().map((c) => c.name);
      const sql = novo.prepare(`INSERT OR IGNORE INTO "${nome}" (${colunas.map((c) => `"${c}"`).join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})`);
      const inserir = (linha) => sql.run(...colunas.map((c) => (linha[c] === undefined ? null : linha[c])));
      novo.exec('BEGIN');
      for (let a = faixa[0]; a <= faixa[1]; a += FAIXA) copiarFaixa(ruim, inserir, nome, a, Math.min(faixa[1], a + FAIXA - 1), conta);
      novo.exec('COMMIT');
    }
  } finally {
    try { ruim.close(); } catch { /* estragado */ }
    try { novo.close(); } catch { /* fechado */ }
  }
  return conta;
}

module.exports = { apagar, copias, extrair, isolar, reter, snapshot, snapshotSync, validar };
