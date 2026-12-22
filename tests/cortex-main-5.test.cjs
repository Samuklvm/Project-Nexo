// Parte 5 de 5 de cortex-main.test.cjs (dividido pela guarda de tamanho).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRhythm, Cortex, joined, MIN, T0, setup, goDeep, tickUntil, experiments, toMedir, GAME_EXE, isGameName, heavyNights, seedOpen, concl, gameSlowAnomaly } = require('./cortex-main.comum.cjs');

test('I1: a consulta do primeiro plano do próprio Cortex ensina o jogo (foregroundIsGame chama learn com o nome)', () => {
  const { foregroundIsGame } = require('../electron/probe.cjs');
  const learned = [];
  const raw = { fg: { name: 'JogoComAnticheat', title: 'x', fullscreen: true } };
  const match = (p) => (/jogocomanticheat/i.test(String(p)) ? { kind: 'game' } : null);
  const verdict = foregroundIsGame(raw, match, (n) => learned.push(n));
  if (verdict === true) assert.deepEqual(learned, ['JogoComAnticheat']);
  assert.deepEqual(foregroundIsGame({ fg: { name: 'chrome', title: 'c', fullscreen: false } }, () => null, (n) => learned.push(n)), false);
  assert.equal(learned.length, verdict === true ? 1 : 0);
});

test('I2: investigação com prova de lentidão de programa que não é jogo nunca é arquivada (curiosidade nem lentidão de jogo)', async () => {
  const t = setup({ isGame: isGameName });
  const curio = seedOpen(t.memory, { kind: 'curiosidade', symptom: 'cpu', at: T0, window: { from: 0, to: 1 }, data: {} });
  t.memory.record('prova', { inv: curio, data: { kind: 'repeticao', anomaly: gameSlowAnomaly('cpu', 'compilador.exe', T0) } });
  const slow = seedOpen(t.memory, gameSlowAnomaly('mem', GAME_EXE));
  t.memory.record('prova', { inv: slow, data: { outcome: { observed: 'sobe' }, anomaly: gameSlowAnomaly('mem', 'render.exe', T0) } });
  const onlyGame = seedOpen(t.memory, gameSlowAnomaly('cpu', GAME_EXE));
  t.memory.record('prova', { inv: onlyGame, data: { kind: 'repeticao', anomaly: gameSlowAnomaly('cpu', GAME_EXE, T0) } });
  await t.cortex.start({ timers: false });
  assert.equal(concl(t.memory, curio), null);
  assert.equal(concl(t.memory, slow), null);
  assert.ok(concl(t.memory, onlyGame), 'prova só de jogo: pode arquivar');
});

test('I3: 8 h no profundo com a medição sempre recusada (outro programa usando o processador): poucas linhas, não 48 interrompidos', async () => {
  const t = setup();
  await toMedir(t);
  for (const b of ['single', 'multi']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 101, 100, 101, 100], at: t.clock.t }));
  t.env.quiet = { ok: false };
  const inv = t.memory.list('investigacao', { limit: 10 })[0].id;
  const before = t.memory.list('pensamento', { inv, limit: 1000 }).length;
  for (let i = 0; i < 8 * 60; i++) { t.clock.t += MIN; await t.cortex.tick(); }
  const cut = experiments(t.memory).filter((e) => e.data.status === 'interrompido');
  assert.ok(cut.length >= 1 && cut.length <= 3, `interrompidos: ${cut.length}`);
  const added = t.memory.list('pensamento', { inv, limit: 1000 }).length - before;
  assert.ok(added <= 5, `pensamentos novos: ${added}`);
  assert.deepEqual(t.env.bench, [], 'mediu mesmo recusado');
  // No dia seguinte a ação volta a tentar (e mede, com o PC livre).
  t.env.quiet = null;
  t.clock.t += 20 * 60 * MIN;
  await tickUntil(t, () => t.env.bench.length > 0, 20);
  assert.ok(t.env.bench.length > 0, 'a pausa do dia nunca acabou');
});

test('I4: primeiro plano "não sei" (null) não deixa copiar com a pessoa por perto: só com o PC parado há 10 min ou mais', async () => {
  const t = setup();
  const s = { idle: 5 };
  let copies = 0;
  const spy = { ...t.memory, backupDaily: async () => { copies += 1; return null; } };
  const c = Cortex.createCortex({ memory: { ok: true, memory: spy }, rhythm: createRhythm(), now: () => t.clock.t, platform: 'win32', backupDelayMs: 5, backupRetryMs: 10,
    busy: () => false, gameInForeground: async () => null, idleSec: () => s.idle, log: (e) => t.env.logs.push(e) });
  await c.start();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(80);
  assert.equal(copies, 0, 'copiou com o primeiro plano desconhecido e a pessoa por perto');
  s.idle = 600;
  const end = performance.now() + 2000;
  const esperando = () => copies === 0 && performance.now() < end;
  while (esperando()) await wait(10);
  c.stop();
  assert.equal(copies, 1);
});

test('M-b: medir sem referência cuja referência não pôde ser guardada falha (gasta o orçamento) em vez de medir para sempre', async () => {
  const t = setup();
  await goDeep(t);
  const real = t.memory.setMeta;
  t.memory.setMeta = (k, v) => (String(k).startsWith('cortex.ref.') ? false : real(k, v));
  await assert.rejects(() => t.cortex._act({ type: 'medir', target: 'bench:single', cost: 2, risk: 'baixo' }, { inv: 1, symptom: 'cpu' }), /referência/);
  assert.equal(t.cortex.stats().ativosHoje, 1);
  t.memory.setMeta = real;
});

test('M-c: temp e temp_cpu iguais (Windows: temp == cpuTemp) não geram relação nem curiosidade', async () => {
  const t = setup({ isGame: isGameName });
  heavyNights(t, 'render-noturno.exe');
  await goDeep(t);
  await t.cortex.tick();
  await t.cortex.tick();
  const pairs = t.memory.list('relacao', { limit: 1000 }).filter((r) => r.data.kind === 'correlacao').map((r) => [r.data.edge.from, r.data.edge.to].sort().join('|'));
  assert.ok(pairs.length > 0);
  assert.ok(!pairs.includes('temp|temp_cpu'), `${pairs}`);
});

test('M-d: a página mostra o motivo de uma investigação arquivada (pensamento do tipo arquivada)', () => {
  const src = joined('src/view-cortex.js');
  assert.match(src, /'conclusao'\s*\|\|\s*t\.type === 'arquivada'|\['conclusao', 'arquivada'\]/);
});
