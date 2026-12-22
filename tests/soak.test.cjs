/*
 * 0.11.18, item 49: 24 h simuladas do cérebro num processo separado (com --expose-gc) e a memória plana no fim. A corrida
 * longa (48 h, com a tabela hora a hora) é `node --expose-gc scripts/soak.cjs`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { analisar, inclinacao } = require('../scripts/soak.cjs');

const hora = (h, heap, rss = 70) => ({ h, heap, rss });

test('a conta acha vazamento e não confunde aquecimento com vazamento', () => {
  assert.equal(inclinacao([[0, 1], [1, 3], [2, 5]]), 2);
  const aquecendo = Array.from({ length: 48 }, (_, h) => hora(h + 1, h < 10 ? 5 + h : 15));
  assert.equal(analisar(aquecendo).plano, true);
  const vazando = Array.from({ length: 48 }, (_, h) => hora(h + 1, 10 + h * 0.5)); // 12 MiB por dia
  assert.equal(analisar(vazando).plano, false);
  const inchando = Array.from({ length: 48 }, (_, h) => hora(h + 1, 10, 70 + h * 4)); // fora do heap do V8
  assert.equal(analisar(inchando).plano, false);
});

test('24 h simuladas: heap e RSS ficam planos', { timeout: 120000 }, () => {
  const saida = execFileSync(process.execPath, ['--no-warnings', '--expose-gc', path.join(__dirname, '..', 'scripts', 'soak.cjs'), '--horas', '24', '--json'], { encoding: 'utf8' });
  const r = JSON.parse(saida.trim().split('\n').at(-1));
  assert.equal(r.plano, true, saida);
  assert.equal(r.perguntas, 144);
  assert.ok(r.falhas < r.perguntas / 2, 'a IA falsa tem de responder na maioria das vezes, senão o teste não exercita nada');
  assert.ok(r.iaJsonBytes < 64 * 1024, 'o ia.json não pode crescer com o uso');
});
