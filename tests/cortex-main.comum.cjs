'use strict';
// O comum de cortex-main.test.cjs e das partes cortex-main-N.test.cjs: preparação, dublês e ajudantes.
const assert = require('node:assert/strict');
// Cortex no processo principal (src/cortex/cortex.cjs): memória de verdade numa pasta temporária, ritmo de verdade,
// e lab/benchmark/ociosidade/primeiro plano falsos. O node:sqlite ainda avisa "experimental" no Node 22: só esse aviso
// é silenciado.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(w);
});
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Lab = require('../src/lab.js');
const Cortex = require('../src/cortex/cortex.cjs');
const { joined } = require('./helpers/fontes.cjs');
const MIN = 60000;
const DAY = 1440 * MIN;
const T0 = new Date(2026, 10, 24, 15, 0, 0).getTime(); // 24/11/2026 15:00, hora local

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cortex-main-')); }

function labResult(verdict = 'melhorou', status = 'completed') {
  const arm = { key: 'minstate=100', knob: 'minstate', value: 100, benches: ['burst'], verdict, compositeDelta: verdict === 'melhorou' ? 6 : 0,
    results: { burst: { verdict, confidence: 'alta', deltaPct: verdict === 'melhorou' ? 6 : 0 } } };
  return { status, reason: status === 'aborted' ? 'O processador chegou a 90 °C.' : null, arms: status === 'completed' ? [arm] : [], combos: [], combination: null, adopted: null };
}

function setup({ dir = tmp(), clock = { t: T0 }, memory, labReturn, platform = 'win32', restorePoint, isGame, iaConnected, viver } = {}) {
  const opened = memory || createMemory({ dir, now: () => clock.t });
  const env = { idle: 0, game: false, battery: false, busy: false, bench: [], lab: [], cancels: 0, logs: [], emits: [], gameCalls: 0, onBench: null, score: () => 100,
    tempC: 50, points: 0, point: { ok: true, created: true, note: 'criado' } };
  const cortex = Cortex.createCortex({
    memory: opened,
    platform,
    isGame,
    iaConnected,
    viver,
    sample: async () => ({ tempC: env.tempC, onBattery: env.battery, cpuLoad: 5 }),
    restorePoint: restorePoint || (async () => { env.points += 1; return env.point; }),
    rhythm: createRhythm(),
    now: () => clock.t,
    idleSec: () => env.idle,
    gameInForeground: async () => { env.gameCalls += 1; if (env.game instanceof Error) throw env.game; return env.game; },
    onBattery: () => env.battery,
    busy: () => env.busy,
    bench: async (mode) => { env.bench.push(mode); const n = env.bench.length; if (env.onBench) await env.onBench(n); return env.score(n); },
    quiet: async () => env.quiet || { ok: true },
    labRun: async (opts) => { env.lab.push(opts); return labReturn ? labReturn(opts) : labResult(); },
    labCancel: () => { env.cancels += 1; },
    emit: (channel, payload) => env.emits.push({ channel, payload }),
    log: (entry) => env.logs.push(entry)
  });
  return { cortex, memory: opened.memory, clock, env, dir };
}

const lentidao = (at, kind = 'cpu') => ({ kind: 'lentidao', at, data: { kind, start: at - 10 * MIN, end: at, peak: 97, minutes: 10, culprit: null } });

async function goDeep(t) {
  t.env.idle = 700;
  t.env.game = false;
  await t.cortex.checkRhythm();
  await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

/** Tiques até a condição valer (ou o limite). */
async function tickUntil(t, cond, max = 40) {
  for (let i = 0; i < max; i++) {
    if (cond()) return true;
    await t.cortex.tick();
  }
  return cond();
}

const experiments = (memory) => memory.list('experimento', { limit: 1000 });

/** Leva uma investigação de cpu até o próximo passo ser medir: lembra, espera a repetição, repete e entra no profundo. */
async function toMedir(t) {
  t.cortex.observeEvent(lentidao(T0));
  assert.ok(await tickUntil(t, () => experiments(t.memory).some((e) => e.data.status === 'esperando')), 'não chegou a esperar a repetição');
  t.clock.t = T0 + 40 * MIN;
  t.cortex.observeEvent(lentidao(t.clock.t));
  await t.cortex.tick();
  await t.cortex.tick();
  assert.deepEqual(t.env.bench, [], 'mediu no leve');
  await goDeep(t);
  // As referências dos outros testes entram no profundo; só a medição da investigação interessa daqui em diante.
  for (const b of ['disk', 'memory', 'frames']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], at: t.clock.t }));
}

// O executável de jogo de exemplo (o Cortex só recebe o nome do processo, como no culprit dos minutos).
const GAME_EXE = 'JogoDeTiro-Win64-Shipping';
const isGameName = (name) => name === GAME_EXE;

/** 3 dias de minutos: 2 h por noite de carga alta (`culprit`), com carga, memória, placa, calor e clock subindo juntos. */
function heavyNights(t, culprit, { hotC = 88 } = {}) {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 3 * 1440; i > 0; i--) {
    const at = T0 - i * MIN;
    const h = new Date(at).getHours();
    const on = h >= 20 && h < 22;
    t.cortex.observeMinute({ t: at, cpu: (on ? 75 : 10) + rnd() * 10, mem: (on ? 70 : 40) + rnd() * 5, disk: 60, gpu: (on ? 95 : 5) + rnd() * 5,
      temp: (on ? hotC : 45) + rnd() * 4, cpuTemp: (on ? hotC : 45) + rnd() * 4, clock: on ? 3000 : 4000, clockRatio: (on ? 0.7 : 0.98) - rnd() * 0.02,
      culprit: on ? culprit : null });
  }
}
const curiosities = (t) => t.memory.list('investigacao', { limit: 1000 }).filter((r) => r.data.anomaly && r.data.anomaly.kind === 'curiosidade');

// ---- F1: investigações abertas antes do v0.1 que as regras novas (P4/P5) recusariam são arquivadas uma vez ----

/** Uma investigação aberta como a versão anterior abria (investigacao + crenca inicial, sem conclusão). */
function seedOpen(memory, anomaly) {
  const inv = memory.record('investigacao', { data: { anomaly, symptom: anomaly.symptom } });
  memory.record('crenca', { inv, data: { beliefs: {} } });
  return inv;
}
const concl = (memory, inv) => memory.latest('conclusao', { inv });

// ---- Correções da revisão (I1..I4, M-a..M-d) ----

const gameSlowAnomaly = (symptom, culprit, at = T0 - DAY) => ({ kind: 'lentidao', symptom, at, window: { from: at - 10 * MIN, to: at }, data: { culprit } });

module.exports = { fs, path, createMemory, createRhythm, Lab, Cortex, joined, MIN, DAY, T0, tmp, labResult, setup, lentidao, goDeep, tickUntil, experiments, toMedir, GAME_EXE, isGameName, heavyNights, curiosities, seedOpen, concl, gameSlowAnomaly };
