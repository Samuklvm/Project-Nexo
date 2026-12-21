/*
 * 0.11.18 (A14): auto-cura da memória do Cortex. Testes de caos com arquivos de verdade: o -wal estragado (estágio 1),
 * o arquivo principal ilegível com cópia boa (estágio 2, com re-pull do sync), uma página do meio estragada sem
 * cópia (estágio 3, resgate), as cópias conferidas por integrity_check e a cópia de antes da migração.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createMemory } = require('../src/cortex/memory.cjs');
const Healer = require('../src/cortex/memory-healer.cjs');
const Guard = require('../electron/db/db-guardian.cjs');

const T0 = Date.UTC(2026, 11, 16, 12);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cura-'));
const abrirMem = (dir, now = () => T0) => { const r = createMemory({ dir, now }); assert.equal(r.ok, true, r.error); return r.memory; };
const arquivos = (dir) => fs.readdirSync(dir);

test('estágio 1: o -wal estragado sai de lado e o arquivo principal abre', () => {
  const dir = tmp();
  const file = path.join(dir, 'memoria.db');
  const m = abrirMem(dir);
  m.record('conclusao', { data: { texto: 'antes do WAL' } });
  m.close();
  fs.writeFileSync(`${file}-wal`, 'quadros quebrados');
  fs.writeFileSync(`${file}-shm`, 'memória compartilhada quebrada');
  // o SQLite costuma descartar quadros ruins sozinho; aqui o "abrir" acusa corrupção enquanto o -wal existir
  let tentativas = 0;
  const real = (f) => new DatabaseSync(f);
  const abrir = (f) => { tentativas += 1; if (fs.existsSync(`${f}-wal`)) { const e = new Error('database disk image is malformed'); e.corrompido = true; throw e; } return real(f); };
  const r = Healer.abrirCurando({ file, pastaBackup: path.join(dir, 'backups'), abrir, ehCorrupcao: (e) => Boolean(e.corrompido), schema: '', now: () => T0 });
  assert.equal(r.estagio, 1);
  assert.equal(tentativas, 2);
  assert.equal(r.db.prepare("SELECT count(*) AS n FROM registros WHERE kind = 'conclusao'").get().n, 1);
  r.db.close();
  assert.ok(arquivos(dir).some((f) => f === `memoria.db-wal.isolado-${T0}`), 'o -wal estragado fica guardado, não apagado');
  assert.equal(Healer.lerMarca(dir).estagio, 1);
  assert.equal(Healer.lerMarca(dir).repull, undefined, 'estágio 1 não perde registros copiados: sem re-pull');
});

test('estágio 2: arquivo ilegível volta da cópia boa mais nova, e o sync devolve o que veio depois (re-pull E2EE)', async () => {
  const dir = tmp();
  const file = path.join(dir, 'memoria.db');
  const m = abrirMem(dir);
  m.record('conclusao', { data: { texto: 'na cópia' } });
  await m.backupDaily();
  const depois = [m.record('lembranca', { data: { texto: 'depois da cópia 1' } }), m.record('reflexao', { data: { texto: 'depois da cópia 2' } })];
  // o que o sync já tinha copiado (seção 'memoria', com o id e a hora originais)
  const rows = m.list('lembranca', {}).concat(m.list('reflexao', {}));
  m.close();
  fs.writeFileSync(file, 'lixo '.repeat(2000));
  for (const ext of ['-wal', '-shm']) fs.rmSync(file + ext, { force: true });

  const m2 = abrirMem(dir);
  assert.equal(m2.cura().estagio, 2);
  assert.equal(m2.list('lembranca', {}).length, 0, 'a cópia era de antes');
  const marca = Healer.lerMarca(dir);
  assert.equal(marca.repull, true);
  assert.ok(arquivos(dir).some((f) => /^memoria\.corrompido-\d+\.db$/.test(f)));

  const store = { cursores: {}, section: () => rows.map((r) => ({ value: { ...r, pc: 'pc1' } })).concat([{ value: { id: 999, at: T0, kind: 'lembranca', data: {}, pc: 'outro' } }]), setCursor(n, v) { this.cursores[n] = v; } };
  assert.equal(await Healer.repullDoSync({ dir, store, memory: m2, deviceId: 'pc1' }), 2);
  assert.deepEqual(m2.list('lembranca', {}).map((r) => r.id), [depois[0]], 'volta com o mesmo id');
  assert.equal(m2.list('reflexao', {})[0].data.texto, 'depois da cópia 2');
  assert.equal(store.cursores['memoria:registros'], depois[1], 'o cursor do sync acompanha o maior id');
  assert.equal(Healer.lerMarca(dir), null, 'a marca sai depois do re-pull');
  assert.equal(await Healer.repullDoSync({ dir, store, memory: m2, deviceId: 'pc1' }), null, 'sem marca, nada acontece');
  m2.close();
});

test('estágio 3: página do meio estragada e nenhuma cópia: resgata as linhas legíveis', () => {
  const dir = tmp();
  const file = path.join(dir, 'memoria.db');
  const m = abrirMem(dir);
  for (let i = 0; i < 3000; i += 1) m.record('pensamento', { data: { text: `pensamento ${i} `.padEnd(160, '.') } });
  m.close();
  const db = new DatabaseSync(file);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const tamanho = db.prepare('PRAGMA page_size').get().page_size;
  const folhas = db.prepare("SELECT pageno FROM dbstat WHERE name = 'registros' AND pagetype = 'leaf' ORDER BY pageno").all().map((r) => r.pageno);
  db.close();
  for (const ext of ['-wal', '-shm']) fs.rmSync(file + ext, { force: true });
  // estraga uma folha da tabela de registros no meio (pageno começa em 1)
  const fd = fs.openSync(file, 'r+');
  const pagina = folhas[Math.floor(folhas.length * 0.6)];
  fs.writeSync(fd, Buffer.alloc(tamanho, 0xa5), 0, tamanho, (pagina - 1) * tamanho);
  fs.closeSync(fd);

  const r = createMemory({ dir, now: () => T0 });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.memory.cura().estagio, 3);
  const n = r.memory.list('pensamento', { limit: 5000 }).length;
  assert.ok(n > 2500 && n < 3000, `resgatou ${n} de 3000`);
  const marca = Healer.lerMarca(dir);
  assert.ok(marca.salvas > 2500 && marca.perdidas >= 1);
  assert.ok(arquivos(dir).some((f) => /^memoria\.corrompido-\d+\.db$/.test(f)), 'o estragado fica guardado');
  r.memory.record('pensamento', { data: { text: 'a vida segue' } });
  r.memory.close();
});

test('as cópias são conferidas por integrity_check; cópia estragada não é usada para restaurar', async () => {
  const dir = tmp();
  const pasta = path.join(dir, 'backups');
  const m = abrirMem(dir);
  m.record('conclusao', { data: { texto: 'x' } });
  const destino = await m.backupDaily();
  assert.ok(Guard.validar(destino));
  m.close();
  fs.writeFileSync(destino, 'lixo '.repeat(500));
  assert.equal(Guard.validar(destino), false);
  fs.writeFileSync(path.join(dir, 'memoria.db'), 'lixo '.repeat(500));
  const r = createMemory({ dir, now: () => T0 });
  assert.equal(r.ok, false, 'sem cópia boa e sem SQLite para resgatar: não troca nada');
  assert.ok(!arquivos(dir).some((f) => /corrompido|restaurando|resgate/.test(f)));
  assert.ok(fs.existsSync(pasta));
});

test('antes de migrar o esquema (v1 → v2) fica uma cópia conferida do jeito que estava', () => {
  const dir = tmp();
  const file = path.join(dir, 'memoria.db');
  const velho = new DatabaseSync(file);
  velho.exec("CREATE TABLE registros (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, inv INTEGER, ref INTEGER, prev INTEGER, data TEXT NOT NULL); INSERT INTO registros (at, kind, data) VALUES (1, 'conclusao', '{}'); PRAGMA user_version = 1;");
  velho.close();
  const m = abrirMem(dir);
  const pre = arquivos(path.join(dir, 'backups')).filter((f) => /^memoria-pre-v2-2026-12-16\.db$/.test(f));
  assert.equal(pre.length, 1);
  const copia = new DatabaseSync(path.join(dir, 'backups', pre[0]), { readOnly: true });
  assert.equal(copia.prepare('PRAGMA user_version').get().user_version, 1, 'a cópia é de antes da migração');
  copia.close();
  assert.equal(m.canonico.versao(), 2);
  m.close();
  // memória nova (vazia) não ganha cópia de pré-migração
  const vazio = tmp();
  abrirMem(vazio).close();
  assert.ok(!fs.existsSync(path.join(vazio, 'backups')) || !arquivos(path.join(vazio, 'backups')).some((f) => /pre-v2/.test(f)));
});

test('guardião: extrair divide a faixa ruim e reter guarda só as mais novas', () => {
  const dir = tmp();
  for (const d of ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']) fs.writeFileSync(path.join(dir, `memoria-${d}.db`), 'x');
  assert.deepEqual(Guard.reter(dir, /^memoria-\d{4}-\d{2}-\d{2}\.db$/, 3), ['memoria-2026-12-10.db']);
  assert.equal(arquivos(dir).length, 3);
  assert.deepEqual(Healer.tabelasDe('CREATE TABLE a (x); CREATE TABLE b (y);'), { a: 'CREATE TABLE a (x)', b: 'CREATE TABLE b (y)' });
});
