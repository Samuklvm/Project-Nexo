'use strict';
// Fatia 18.2a (v0.11.18, itens 17 a 19 e 21): SQLite afinado, resumo por hora, schema canônico e índice CJK.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(w);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { afinar, checkpoint, escreverJa, ehCaminhoDeRede } = require('../electron/db/sqlite-tuning.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');

const MIN = 60000;
const H = 60 * MIN;
const DAY = 24 * H;
const T0 = Date.UTC(2026, 10, 24, 12, 0, 0);
const DIAS = Number(process.env.NEXO_DIAS_TESTE) || 365;
const pastas = [];
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-182a-')); pastas.push(d); return d; }
test.after(() => { for (const d of pastas) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
function abrirMemoria(dir = tmp()) {
  const clock = { t: T0 };
  const r = createMemory({ dir, now: () => clock.t });
  assert.equal(r.ok, true, r.error);
  return { memory: r.memory, dir, clock };
}

test('afinação: WAL + NORMAL, 5 s de espera, temp na RAM, 64 MB de cache e 256 MB de mmap', () => {
  const dir = tmp();
  const db = new DatabaseSync(path.join(dir, 'a.db'));
  const r = afinar(db, { arquivo: path.join(dir, 'a.db') });
  assert.deepEqual(r, { journal: 'wal', synchronous: 1, busyMs: 5000, tempStore: 2, cacheSize: -64000, mmapSize: 268435456, rede: false });
  assert.equal(afinar(db, { arquivo: path.join(dir, 'a.db'), sincrono: 'FULL' }).synchronous, 2);
  db.close();
  const rede = new DatabaseSync(path.join(dir, 'b.db'));
  const r2 = afinar(rede, { arquivo: path.join(dir, 'b.db'), rede: true });
  assert.equal(r2.journal, 'delete'); // WAL não funciona em pasta de rede
  assert.equal(r2.synchronous, 2); // e sem WAL, NORMAL não é seguro
  assert.equal(r2.mmapSize, 0);
  rede.close();
  assert.equal(ehCaminhoDeRede('\\\\servidor\\pasta\\memoria.db'), true);
  assert.equal(ehCaminhoDeRede('\\\\?\\UNC\\servidor\\pasta\\memoria.db'), true);
  assert.equal(ehCaminhoDeRede('//servidor/pasta/memoria.db'), true);
  assert.equal(ehCaminhoDeRede('\\\\?\\C:\\Users\\a\\memoria.db'), false);
  assert.equal(ehCaminhoDeRede('C:\\Users\\a\\memoria.db'), false);
  assert.equal(ehCaminhoDeRede('/home/a/.config/memoria.db'), false);
});

test('checkpoint TRUNCATE zera o -wal; BEGIN IMMEDIATE grava tudo ou nada', () => {
  const dir = tmp();
  const arquivo = path.join(dir, 'c.db');
  const db = new DatabaseSync(arquivo);
  afinar(db, { arquivo });
  db.exec('CREATE TABLE t (x INTEGER)');
  escreverJa(db, () => { for (let i = 0; i < 2000; i += 1) db.prepare('INSERT INTO t VALUES (?)').run(i); });
  assert.ok(fs.statSync(`${arquivo}-wal`).size > 0);
  const r = checkpoint(db);
  assert.equal(r.ocupado, false);
  assert.equal(fs.statSync(`${arquivo}-wal`).size, 0);
  assert.throws(() => escreverJa(db, () => { db.prepare('INSERT INTO t VALUES (?)').run(-1); throw new Error('no meio'); }), /no meio/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM t WHERE x = -1').get().n, 0);
  db.close();
});

test('a memória do Cortex abre afinada (WAL, NORMAL, 5 s) e no schema 2', () => {
  const { memory } = abrirMemoria();
  const g = (p) => Object.values(memory._db.prepare(`PRAGMA ${p}`).get())[0];
  assert.equal(String(g('journal_mode')).toLowerCase(), 'wal');
  assert.equal(g('synchronous'), 1);
  assert.equal(g('busy_timeout'), 5000);
  assert.equal(g('user_version'), 2);
  const tabelas = new Set(memory._db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").all().map((r) => r.name));
  for (const t of ['digital_twin_nodes', 'digital_twin_edges', 'memory_blocks', 'episodic_events', 'blackbox_incidents', 'lab_experiments', 'calibration_predictions', 'forge_artifacts', 'model_pool_quotas', 'ai_budget_ledger', 'episodic_cjk', 'minutos_hora']) {
    assert.ok(tabelas.has(t), t);
  }
  memory.close();
});

test('resumo por hora: um ano de minutos dá o mesmo gráfico, muito mais rápido; minuto atrasado é refeito', () => {
  const { memory, clock } = abrirMemoria();
  const db = memory._db;
  const inicio = T0 - DIAS * DAY;
  const ins = db.prepare("INSERT INTO minutos (t, cpu, mem, temp, cpuTemp, origem) VALUES (?, ?, ?, ?, ?, 'vivo')");
  db.exec('BEGIN');
  for (let t = inicio; t < T0; t += MIN) {
    const i = (t - inicio) / MIN;
    ins.run(t, i % 97, 30 + (i % 41), i % 7 === 0 ? null : 40 + (i % 13), 50 + (i % 29));
  }
  db.exec('COMMIT');
  const consulta = { from: inicio, to: T0, bucketMs: DAY };
  let t1 = process.hrtime.bigint();
  const cru = memory.minuteBuckets(consulta);
  const msCru = Number(process.hrtime.bigint() - t1) / 1e6;
  let r;
  do { r = memory.manutencao({ maxHoras: 24 * 120 }).resumo; } while (r && r.falta > 0);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM minutos_hora").get().n >= DIAS * 24 - 1);
  t1 = process.hrtime.bigint();
  const rapido = memory.minuteBuckets(consulta);
  const msRapido = Number(process.hrtime.bigint() - t1) / 1e6;
  assert.deepEqual(rapido, cru); // os valores são inteiros: a soma é exata nos dois caminhos
  assert.ok(msRapido < msCru, `resumo ${msRapido.toFixed(1)} ms x cru ${msCru.toFixed(1)} ms`);
  assert.ok(msRapido < 40, `um ano em ${msRapido.toFixed(1)} ms`); // a meta é < 15 ms; folga para o CI
  // baldes menores que 1 hora continuam nos minutos crus
  assert.equal(memory.minuteBuckets({ from: T0 - 2 * H, to: T0, bucketMs: 15 * MIN }).length, 8);

  // um minuto de meses atrás (importação, relógio que voltou): a hora fica suja e o gráfico não mente
  const velho = inicio + Math.floor(DIAS / 2) * DAY + 30 * 1000; // 30 s depois de um minuto que já existe: linha nova
  ins.run(velho, 1000, null, null, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM minutos_hora_sujas').get().n, 1);
  const comVelho = memory.minuteBuckets(consulta);
  const dia100 = comVelho.find((b) => b.t <= velho && velho < b.t + DAY);
  const antes = cru.find((b) => b.t === dia100.t);
  assert.equal(dia100.s.cpu, antes.s.cpu + 1000);
  clock.t = T0 + H;
  memory.manutencao();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM minutos_hora_sujas').get().n, 0);
  assert.deepEqual(memory.minuteBuckets(consulta), comVelho);
  memory.close();
});

test('schema canônico: previsão com Brier pelo banco, incidente, laboratório, livro-caixa e blocos imutáveis', () => {
  const { memory } = abrirMemoria();
  const db = memory._db;
  assert.ok(memory.record('previsao', { data: { p: 0.8, y: 1, action: 'plano' } }) > 0);
  assert.ok(memory.record('previsao', { data: { p: 0.3, y: 1 } }) > 0);
  const brier = db.prepare('SELECT p, y, brier FROM calibration_predictions ORDER BY id').all();
  assert.deepEqual(brier.map((r) => Math.round(r.brier * 1000) / 1000), [0.04, 0.49]);
  assert.throws(() => db.prepare('UPDATE calibration_predictions SET y = 0 WHERE id = 1').run(), /previsao ja resolvida/);
  db.prepare('INSERT INTO calibration_predictions (at, p) VALUES (?, ?)').run(T0, 0.9);
  db.prepare('UPDATE calibration_predictions SET y = 0 WHERE y IS NULL').run();
  assert.equal(Math.round(db.prepare('SELECT brier FROM calibration_predictions WHERE id = 3').get().brier * 100) / 100, 0.81);
  assert.equal(memory.canonico.calibracao().n, 3);

  const idInc = memory.addEvent({ kind: 'incidente', at: T0 - MIN, data: { motivo: 'fps', jogo: true, sinais: [{ id: 'vram' }], n: 120 } });
  const inc = db.prepare('SELECT evento, motivo, jogo, sinais FROM blackbox_incidents').get();
  assert.deepEqual({ ...inc }, { evento: idInc, motivo: 'fps', jogo: 1, sinais: '[{"id":"vram"}]' });
  memory.addEvent({ kind: 'outro', data: {} });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM blackbox_incidents').get().n, 1);

  memory.record('rodada', { data: { ganho: 3 } });
  memory.record('laboratorio', { data: { recomeco: true } });
  assert.deepEqual(db.prepare('SELECT kind FROM lab_experiments ORDER BY id').all().map((r) => r.kind), ['rodada', 'laboratorio']);

  memory.canonico.gasto({ provedor: 'openrouter', modelo: 'x', tokensIn: 100, custoMicro: 250 });
  memory.canonico.gasto({ provedor: 'openrouter', custoMicro: 50 });
  assert.equal(memory.canonico.gastoDesde(0), 300);
  assert.throws(() => db.prepare('UPDATE ai_budget_ledger SET custo_micro = 0').run(), /livro-caixa eterno/);
  assert.throws(() => db.prepare('DELETE FROM ai_budget_ledger').run(), /livro-caixa eterno/);

  const hash = 'a'.repeat(64);
  assert.equal(memory.canonico.bloco(hash, 'trecho', 'conteudo'), true);
  assert.equal(memory.canonico.bloco(hash, 'trecho', 'conteudo'), false); // o mesmo conteúdo é uma linha só
  assert.throws(() => db.prepare("UPDATE memory_blocks SET kind = 'x'").run(), /bloco imutavel/);
  assert.equal(memory.canonico.lerBloco(hash).bytes, 8);

  memory.canonico.no('gpu0', { kind: 'gpu', label: 'Placa' });
  memory.canonico.aresta('gpu0', 'driver', { kind: 'usa', weight: 0.7 });
  memory.canonico.aresta('gpu0', 'driver', { kind: 'usa', weight: 0.9 });
  assert.equal(db.prepare('SELECT weight FROM digital_twin_edges').get().weight, 0.9);
  memory.canonico.cota('groq', 'llama', 'dia', { usado: 10, limite: 1000 });
  memory.canonico.artefato('m1', { kind: 'metodo', status: 'aprovado' });
  assert.equal(db.prepare('SELECT status FROM forge_artifacts').get().status, 'aprovado');
  assert.equal(memory.canonico.falhas(), 0);
  memory.close();
});

test('cópia de abertura: o que existia antes do schema canônico entra uma vez', () => {
  const dir = tmp();
  let { memory } = abrirMemoria(dir);
  memory.record('previsao', { data: { p: 0.5, y: 0 } });
  memory.addEvent({ kind: 'incidente', data: { motivo: 'congelou', jogo: false, sinais: [] } });
  memory.record('lembranca', { data: { texto: '温度が高いとき' } });
  // simula um banco antigo: tabelas novas vazias e sem a marca da cópia
  memory._db.exec("DELETE FROM calibration_predictions; DELETE FROM blackbox_incidents; DELETE FROM episodic_cjk; DELETE FROM meta WHERE key = 'canonico_v'; PRAGMA user_version = 1;");
  memory.close();
  ({ memory } = abrirMemoria(dir));
  const n = (t) => memory._db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  assert.equal(n('calibration_predictions'), 1);
  assert.equal(n('blackbox_incidents'), 1);
  assert.ok(n('episodic_cjk') > 0);
  assert.equal(memory.canonico.versao(), 2);
  memory.close();
  ({ memory } = abrirMemoria(dir)); // abrir de novo não duplica
  assert.equal(memory._db.prepare('SELECT COUNT(*) AS n FROM calibration_predictions').get().n, 1);
  memory.close();
});

test('busca em japonês, chinês e coreano (antes não achava nada) e a visão episodic_events', () => {
  const { memory } = abrirMemoria();
  const ja = memory.record('lembranca', { data: { texto: 'ゲームが重い時はドライバーを確認する' } });
  const zh = memory.record('lembranca', { data: { texto: '显卡驱动太旧了，需要更新' } });
  const ko = memory.record('lembranca', { data: { texto: '그래픽 드라이버 업데이트 필요' } });
  const pt = memory.record('lembranca', { data: { texto: 'driver de vídeo antigo' } });
  const ids = (q) => memory.buscar(q).map((r) => r.id);
  assert.deepEqual(ids('重い'), [ja]);
  assert.deepEqual(ids('確認'), [ja]);
  assert.deepEqual(ids('驱动'), [zh]);
  assert.deepEqual(ids('드라이버'), [ko]);
  assert.deepEqual(ids('重い driver'), [ja, pt]); // CJK pelo índice auxiliar, latim pelo FTS5
  assert.deepEqual(ids('不存在'), []);
  assert.deepEqual(ids('driver'), [pt]);
  if (memory.temBusca()) {
    const ep = memory._db.prepare('SELECT id, texto FROM episodic_events ORDER BY id').all();
    assert.deepEqual(ep.map((r) => r.id), [ja, zh, ko, pt]);
    assert.equal(ep[3].texto, 'driver de vídeo antigo');
  }
  memory.close();
});

test('fiação: os três bancos afinados, manutenção diária e o schema no pacote', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(ler('src/cortex/memory.cjs'), /afinar\(db, \{ arquivo: file, busyMs \}\)/);
  assert.match(ler('electron/runtime/state-persist.cjs'), /afinar\(db, \{ arquivo: file, sincrono: 'FULL' \}\)/);
  assert.match(ler('electron/sync/store.cjs'), /afinar\(db, \{ arquivo: file, sincrono: 'FULL' \}\)/);
  assert.match(ler('src/cortex/ciclos/tique.cjs'), /memory\.manutencao\(\)/);
  const pkg = require('../package.json');
  assert.ok(pkg.build.files.includes('electron/**/*')); // schema.sql vai junto
  assert.match(pkg.scripts.test, /tests\/sqlite-canonico\.test\.cjs/);
});
