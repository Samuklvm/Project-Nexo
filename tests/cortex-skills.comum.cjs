'use strict';
// O comum de cortex-skills.test.cjs e das partes cortex-skills-N.test.cjs: preparação, dublês e ajudantes.
const test = require('node:test');
const assert = require('node:assert/strict');
// Habilidades do Cortex que vieram da Análise e otimização (src/cortex/skills.cjs e o que o cortex.cjs faz com elas):
// memória de verdade numa pasta temporária, ritmo de verdade, e análise/lab/benchmark/ociosidade falsos.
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
const Cortex = require('../src/cortex/cortex.cjs');
const Skills = require('../src/cortex/skills.cjs');

const MIN = 60000;
const DAY = 1440 * MIN;
const T0 = new Date(2026, 10, 24, 15, 0, 0).getTime();

const opened = [];
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cortex-skills-')); }
test.after(() => {
  for (const { mem, dir } of opened) {
    try { mem.close(); } catch { /* já fechada */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const REPORT = (at, ids = ['driver-chipset-antigo', 'inicializacao', 'mem-canais-ok']) => ({
  at, profile: {}, findings: ids.map((id) => ({ id, area: 'windows', severity: id.endsWith('-ok') ? 'ok' : 'media', confidence: 'alta', title: 'título livre que não vai para a memória', detail: 'C:\\Users\\pessoa' }))
});

function setup({ clock = { t: T0 }, permission = 'sozinho', deepRun, labReturn, isGame, extra = {} } = {}) {
  const dir = tmp();
  const result = createMemory({ dir, now: () => clock.t });
  opened.push({ mem: result.memory, dir });
  const env = { idle: 0, game: false, battery: false, busy: false, tempC: 50, deepRuns: 0, deepCancels: 0, lab: [], logs: [], emits: [], bench: [] };
  const cortex = Cortex.createCortex({
    memory: result, platform: 'win32', isGame,
    sample: async () => ({ tempC: env.tempC, onBattery: env.battery }),
    rhythm: createRhythm(), now: () => clock.t,
    idleSec: () => env.idle, gameInForeground: async () => env.game,
    onBattery: () => env.battery, busy: () => env.busy,
    bench: async (mode) => { env.bench.push(mode); return 100; }, quiet: async () => ({ ok: true }),
    labRun: async (opts) => { env.lab.push(opts); return labReturn ? labReturn(opts) : { status: 'completed', arms: [], combos: [] }; },
    labCancel: () => {},
    deepRun: async () => { env.deepRuns += 1; return deepRun ? deepRun(env) : REPORT(clock.t); },
    deepCancel: () => { env.deepCancels += 1; if (env.onDeepCancel) env.onDeepCancel(); },
    emit: (channel, payload) => env.emits.push({ channel, payload }), log: (entry) => env.logs.push(entry),
    ...(typeof extra === 'function' ? extra(env) : extra)
  });
  if (permission) assert.equal(cortex.setSettings({ permission, maxRisk: 'baixo' }).ok, true);
  // Referências já feitas: o tique ocioso não fica ocupado com elas.
  for (const b of ['single', 'multi', 'burst', 'memory', 'latency', 'timer', 'disk']) result.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], median: 100, at: clock.t }));
  return { cortex, memory: result.memory, clock, env };
}
async function goDeep(t) {
  t.env.idle = 700; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

/* ---------- análise rápida e vistas da memória ---------- */

const minute = (t, extra = {}) => ({ t, cpu: 20, mem: 40, disk: 50, gpu: 10, temp: 50, cpuTemp: 50, clock: 4000, clockRatio: 0.95, culprit: null, ...extra });

/* ---------- propostas: o plano do otimizador com a evidência do Cortex ---------- */

const PLAN = { steps: [
  { id: 'energia-laboratorio', category: 'energia', kind: 'lab', method: 'medir', risk: 'moderado', evidence: 'medido', title: 'Laboratório: 3 ajustes de energia medidos neste PC', why: 'EPP, turbo e piso.', change: { kind: 'lab', knobs: ['perfepp', 'boostmode', 'minstate'] } },
  { id: 'inicio-chrome', category: 'inicio', kind: 'startup', method: 'aplicar', title: 'Tirar o chrome do início', why: 'Abre com o Windows e pesa por trás.' },
  { id: 'manual-cabo', category: 'manual', kind: 'manual', method: 'manual', title: 'Trocar o cabo', why: 'Link caiu.' }
] };
const labWin = (opts) => ({ status: 'completed', baseline: 100, arms: [{ knob: opts.onlyKnobs[0], verdict: 'melhorou', compositeDelta: 4.2, results: { single: { verdict: 'melhorou', confidence: 'alta', deltaPct: 4.2 } } }], combos: [], combination: null });

/* ---------- rodada de correção (revisão da fusão) ---------- */

/** Verificação do Cortex que só termina quando é cortada (espera a condição, sem tempo fixo). */
const untilCut = (before) => (env) => new Promise((resolve) => { env.onDeepCancel = () => resolve({ cancelled: true }); before(env); });
const pauses = (memory) => memory.list('pensamento', { limit: 100 }).filter((r) => r.inv == null && r.data.step && r.data.step.type === 'pausa');

/** Verificação que termina sozinha depois de a vigia olhar `n` vezes sem cortar (ou é cortada antes). */
const afterChecks = (n, counter) => (env) => new Promise((resolve) => {
  let done = false; // cortada antes: o laço de espera para junto (senão segura o processo de teste)
  env.onDeepCancel = () => { done = true; resolve({ cancelled: true }); };
  const wait = () => { if (done) return; if (counter.n >= n) { done = true; resolve(REPORT(T0)); } else setImmediate(wait); };
  wait();
});

/**
 * Verificação com a vigia lendo `read(n)` (a n-ésima leitura dos sensores); cada leitura anda 5 s no relógio do Cortex.
 * Termina sozinha depois de `max` leituras, ou é cortada antes.
 */
async function heatRun(read, max = 8) {
  const clock = { t: T0 };
  const seen = { n: 0 };
  const t = setup({ clock, deepRun: afterChecks(max, seen), extra: { watchMs: 1, sample: async () => null, deepHeat: async () => { const h = read(seen.n); seen.n += 1; clock.t += 5000; return h; } } });
  await goDeep(t);
  await t.cortex.tick();
  return { cut: t.env.deepCancels > 0, pause: pauses(t.memory)[0], saved: t.memory.events({ kind: 'analise-profunda' }).length, checks: seen.n };
}
const RYZEN = 'AMD Ryzen 9 7950X 16-Core Processor';
const INTEL = '13th Gen Intel(R) Core(TM) i9-13900K';
const heat = (x) => () => ({ cpu: 70, cpuTjMax: null, cpuClock: 4800, baseMHz: 4500, cpuModel: RYZEN, gpu: 70, gpuHot: 80, ...x });
const NOT_DEFECT = /defeito|superaquec|problema|quebr/i;

/* ---------- descobertas na internet (0.11.14, "versão segura"): o Cortex só agenda o que o Laboratório sabe testar ---------- */

const IDEAS = (at) => [
  { key: 'ajuste:perfcheck', titulo: 'Checar o desempenho mais vezes', porque: 'p', ajuste: 'perfcheck', como: '', fonte: 'https://superuser.com/q/111', at },
  { key: 'ajuste:boostmode', titulo: 'Turbo agressivo', porque: 'p', ajuste: 'boostmode', como: '', fonte: 'https://superuser.com/q/222', at },
  { key: 'ideia:cache de shaders', titulo: 'Cache de shaders', porque: 'p', ajuste: null, como: 'aumentar no driver', fonte: 'https://superuser.com/q/333', at }
];
function discoverySetup({ ia = true, labReturn = labWin } = {}) {
  const calls = [];
  const t = setup({ permission: null, labReturn, extra: (env) => ({
    iaConnected: () => ia,
    restorePoint: async () => { env.points = (env.points || 0) + 1; return { ok: true, created: true }; },
    discover: async (o) => { calls.push(o); return { ok: true, ideas: IDEAS(T0), via: 'groq' }; }
  }) });
  t.calls = calls;
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa'); // a verificação completa não entra no caminho
  return t;
}

module.exports = { Skills, MIN, DAY, T0, REPORT, setup, goDeep, minute, PLAN, labWin, untilCut, pauses, afterChecks, heatRun, RYZEN, INTEL, heat, NOT_DEFECT, IDEAS, discoverySetup };
