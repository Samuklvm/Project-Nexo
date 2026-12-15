// Guarda de tamanho (v0.11.17, item 1): arquivo novo acima de 450 falha, legado não cresce, aviso acima de 350.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Size = require('../scripts/check-size.cjs');

test('check-size: novo acima de 450 falha, acima de 350 só avisa', () => {
  const r = Size.check({ 'a.js': 451, 'b.js': 351, 'c.js': 200 }, {});
  assert.deepEqual(r.errors.map((e) => [e.file, e.reason]), [['a.js', 'novo-acima-do-teto']]);
  assert.deepEqual(r.warnings.map((w) => w.file), ['b.js']);
});

test('check-size: legado não pode crescer; dividido abaixo do teto sai da lista', () => {
  const r = Size.check({ 'main.cjs': 3976, 'velho.js': 600, 'pronto.js': 300 }, { 'main.cjs': 3975, 'velho.js': 700, 'pronto.js': 900, 'sumiu.js': 800 });
  assert.deepEqual(r.errors.map((e) => [e.file, e.reason]), [['main.cjs', 'cresceu']]);
  assert.deepEqual(r.stale, ['pronto.js', 'sumiu.js']);
  assert.deepEqual(Size.nextBaseline({ 'velho.js': 600, 'novo.js': 500, 'ok.js': 10 }, { 'velho.js': 700 }), { 'novo.js': 500, 'velho.js': 600 });
  assert.deepEqual(Size.nextBaseline({ 'velho.js': 800 }, { 'velho.js': 700 }), { 'velho.js': 700 }, '--update nunca aceita crescer');
});

test('check-size: conta linhas como o wc -l (LF e CRLF) e o projeto de hoje passa', () => {
  assert.equal(Size.countLines(''), 0);
  assert.equal(Size.countLines('a\nb\n'), 2);
  assert.equal(Size.countLines('a\r\nb'), 2);
  const files = Size.listCode();
  assert.ok(files.includes('main.cjs') && files.includes('scripts/check-size.cjs'));
  assert.ok(!files.some((f) => f.startsWith('node_modules/') || f.startsWith('third-party/')));
  const result = Size.check(Size.measure(files), Size.readBaseline());
  assert.deepEqual(result.errors, [], result.errors.map((e) => `${e.file}: ${e.lines}`).join(', '));
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.match(pkg.scripts.test, /^node scripts\/check-size\.cjs && node --test /, 'roda antes da suíte no npm test');
});
