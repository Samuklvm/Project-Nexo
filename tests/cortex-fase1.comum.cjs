'use strict';
// O comum de cortex-fase1.test.cjs e das partes cortex-fase1-N.test.cjs: preparação, dublês e ajudantes.
const test = require('node:test');
const assert = require('node:assert/strict');
// Fase 1 do cérebro: as salas Sessões, Laboratório e Saúde ligadas na memória eterna (src/cortex/salas.cjs e o que o
// cortex.cjs faz com elas). Memória de verdade numa pasta temporária (fechada e apagada no fim), ritmo de verdade e
// sistema falso; nenhuma espera por tempo fixo.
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
const Salas = require('../src/cortex/salas.cjs');

const MIN = 60000;
const DAY = 1440 * MIN;
const T0 = new Date(2026, 11, 1, 15, 0, 0).getTime();
const { joined: read } = require('./helpers/fontes.cjs'); // antigos monólitos: as partes juntas

const opened = [];
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cortex-fase1-')); }
test.after(() => {
  for (const { mem, dir } of opened) {
    try { mem.close(); } catch { /* já fechada */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
function openMemory(clock) {
  const dir = tmp();
  const result = createMemory({ dir, now: () => clock.t });
  opened.push({ mem: result.memory, dir });
  return result;
}

function setup({ clock = { t: T0 }, permission = 'sozinho', isGame, extra = {} } = {}) {
  const result = openMemory(clock);
  const env = { idle: 0, game: false, battery: false, busy: false, tempC: 50, lab: [], logs: [], emits: [] };
  const cortex = Cortex.createCortex({
    memory: result, platform: 'win32', isGame,
    sample: async () => ({ tempC: env.tempC, onBattery: env.battery }),
    rhythm: createRhythm(), now: () => clock.t,
    idleSec: () => env.idle, gameInForeground: async () => env.game,
    onBattery: () => env.battery, busy: () => env.busy,
    bench: async () => 100, quiet: async () => ({ ok: true }),
    labRun: async (opts) => { env.lab.push(opts); return { status: 'completed', arms: [], combos: [] }; }, labCancel: () => {},
    emit: (channel, payload) => env.emits.push({ channel, payload }), log: (entry) => env.logs.push(entry),
    ...(typeof extra === 'function' ? extra(env) : extra)
  });
  if (permission) assert.equal(cortex.setSettings({ permission, maxRisk: 'baixo' }).ok, true);
  for (const b of ['single', 'multi', 'burst', 'memory', 'latency', 'timer', 'disk']) result.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], median: 100, at: clock.t }));
  return { cortex, memory: result.memory, clock, env };
}
async function goDeep(t) {
  t.env.idle = 1300; t.env.game = false; // 20 min parado: a manutenção sozinha só começa assim (correção I-2)
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

/* ======================= Sessões ======================= */

/** Uma sessão como a sala grava no armazenamento local (o mesmo formato do view-sessions.js). */
function sessionRecord(i, { at = T0 - i * DAY, game = 'Aurora Drift', verdict = 'gpu', findings = [], fps = { avgFps: 92, p1LowFps: 61, p01LowFps: 40, stutterCount: 3, frames: 9000, frameMs: { p50: 10, p99: 22 } } } = {}) {
  const startedAt = at - 40 * MIN;
  return {
    id: `s-${i}`, name: game ? `${game}` : `Sessão ${i}`, startedAt, endedAt: at, profile: 'jogos', auto: i % 2 === 0, gameId: game ? 'steam-1' : null,
    report: {
      meta: { name: '', profile: 'jogos', startedAt, endedAt: at, durationS: 2400, samples: 2400, probes: 480, hasGpuSensor: true, hasFps: Boolean(fps), activeSeconds: 2300 },
      summary: { cpu: { n: 2400, avg: 41.2, min: 3, max: 97, p50: 40, p95: 80, p99: 92 }, maxCore: { n: 2400, avg: 70, max: 100 }, mem: { avg: 55, max: 70 }, gpu: { avg: 88, max: 99 }, temp: { avg: 71, max: 84 }, gpuTemp: { avg: 68, max: 77 } },
      game: game ? { name: game, seconds: 2300 } : null,
      foreground: [{ name: 'AuroraDrift.exe', seconds: 2300, isGame: true }, { name: 'discord.exe', seconds: 60, isGame: false }],
      findings: [...findings, { id: 'ok', severity: 'info', title: 'Nenhum gargalo evidente', detail: 'x'.repeat(5000), evidence: Array.from({ length: 30 }, (_, k) => `prova ${k}`), limits: [], confidence: 70 }],
      bottleneck: { verdict, label: 'Placa de vídeo no limite', explain: 'a placa trabalhou no máximo', limiter: 'gpu', gpu: { clockRatioP50: 0.98 }, cpu: { coreP95: 80 } },
      background: { cpu: { name: 'chrome.exe', avg: 9, presence: 0.5 }, gpu: null },
      fps, overhead: { cpuAvg: 0.8, cpuMax: 2, memMB: 180, note: 'Inclui o Nexo.' },
      conclusion: 'A placa de vídeo ficou no limite.', limits: 'Medições de sistema a 1 Hz.'
    },
    timeline: Array.from({ length: 480 }, (_, k) => ({ s: k * 5, cpu: 40, maxCore: 70, mem: 55, gpu: 88, temp: 71, fps: 92 })),
    fpsSeries: Array.from({ length: 2000 }, () => 92)
  };
}
const payloadOf = (record, samples = [{ t: record.endedAt - MIN, cpu: 40 }]) => ({
  id: record.id, summary: { game: record.report.game?.name || null, meta: record.report.meta, findings: record.report.findings, bottleneck: record.report.bottleneck, fps: record.report.fps }, record, samples
});

/* ======================= Laboratório ======================= */

const ev = (n, mean, extra = {}) => ({ n, mean, wins: mean > 0 ? n : 0, losses: mean < 0 ? n : 0, guards: 0, lastAt: T0, lastVerdict: mean > 0 ? 'melhorou' : 'piorou', ...extra });
function labResult({ status = 'completed', evidence = {}, tabu = [], arms = null, startedAt = T0 - 10 * MIN, combination = null, restoreFailed = false, adopted = null } = {}) {
  return { status, reason: status === 'aborted' ? 'O processador chegou a 90 °C.' : null, startedAt, endedAt: startedAt + 9 * MIN, autonomy: 'assistido', goal: 'jogos', restoreFailed, adopted,
    arms: arms || [{ key: 'minstate=100', knob: 'minstate', value: 100, label: 'Estado mínimo', verdict: 'melhorou', compositeDelta: 4.2, results: { burst: { verdict: 'melhorou', confidence: 'alta', deltaPct: 4.2, noisePct: 1 } } }],
    combos: [], combination, evidence, tabu, log: [] };
}

/* ======================= Saúde ======================= */

const H = (skill, target, at, extra = {}) => ({ at, data: { skill, target, origem: 'cortex', ok: true, ...extra } });

/** Saúde falsa: unidades, o que o Windows fez, se dá para elevar sem perguntar e a execução (que pode ser cortada). */
function healthEnv(env, { silent = true, drives = [{ letter: 'C', media: 'SSD' }], windowsLast = {}, platform = 'win32' } = {}) {
  env.health = { runs: [], cancels: 0, hold: null, result: { ok: true, code: 0, resumo: 'concluído' } };
  return {
    health: {
      platform,
      drives: async () => drives,
      windowsLast: async () => windowsLast,
      canElevateSilently: async () => silent,
      run: async (skill, target) => {
        env.health.runs.push([skill, target]);
        if (env.health.hold) await env.health.hold;
        return env.health.result;
      },
      cancel: () => { env.health.cancels += 1; if (env.health.release) env.health.release(); },
      verifyStopped: async () => true // o Windows parou mesmo (o caso contrário está no teste da correção I-2)
    },
    watchMs: 5
  };
}
async function deepTicks(t, n = 4) { for (let i = 0; i < n; i += 1) await t.cortex.tick(); }
/** Espera a condição (sem tempo fixo: olha de novo a cada volta do laço de eventos, com um teto de voltas). */
async function until(cond, max = 2000) { for (let i = 0; i < max && !cond(); i += 1) await new Promise((r) => setTimeout(r, 1)); return cond(); }
/** O trabalho de uma vez por dia (correlações e cópia de segurança) já feito hoje: o tique vai direto ao que interessa. */
function dailyDone(t) { const d = new Date(t.clock.t); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; t.memory.setMeta('cortex.correlacoes', day); t.memory.setMeta('cortex.manutencao', day); }

module.exports = { Cortex, Salas, MIN, DAY, T0, read, openMemory, setup, goDeep, sessionRecord, payloadOf, ev, labResult, H, healthEnv, deepTicks, until, dailyDone };
