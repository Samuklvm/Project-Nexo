// O comum de deep-analysis.test.cjs e das partes deep-analysis-N.test.cjs: preparação, dublês e ajudantes.
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const H = require('../src/hardware-kb.js');
const D = require('../src/deep-analysis.js');
const Scan = require('../electron/deep-scan.cjs');
const { createDeepAnalysis } = require('../electron/deep-run.cjs');
const Session = require('../src/session.js');

const GB = 1024 ** 3;

function observationTicks() {
  return Array.from({ length: 11 }, (_, i) => ({ kind: 'tick', i, t: 1000 + i * 3000,
    procs: [{ pid: 2, cpu: 35, io: 0, mem: 2e9 }, { pid: 7, cpu: 2, io: 0, mem: 4e8 }, { pid: 10, cpu: 3, io: 0, mem: 3e8 }, { pid: 20, cpu: i % 3 ? 2 : 16, io: 0, mem: 1e9 }, { pid: 500, cpu: 4, io: 9e6, mem: 1e8 }, { pid: 21, cpu: 0.3, io: 0, mem: 1e8 }],
    gpu: [{ pid: 2, util: 85, engine: '3D', d3: 85 }], cpu: { total: 50, dpc: 0.5, irq: 0.1, maxFreq: 100 }, mem: { availMB: 5000, hardFaults: 10, commit: 1e10, limit: 2e10 }, disk: { busy: 20 }, sys: {} }));
}

const baseInventory = (over = {}) => ({
  cpu: { name: 'AMD Ryzen 5 5600G with Radeon Graphics', cores: 6, threads: 12 }, board: { manufacturer: 'ASUSTeK COMPUTER INC.', product: 'TUF GAMING B550M-PLUS' }, bios: { date: '2024-01-01' }, system: { chassis: [3] },
  memory: { modules: [{ capacity: 8 * GB, speed: 2133, configured: 2133, part: 'F4-3200C16-8GVKB', type: 26, formFactor: 8, locator: 'DIMM_A2' }, { capacity: 8 * GB, speed: 2133, configured: 2133, part: 'F4-3200C16-8GVKB', type: 26, formFactor: 8, locator: 'DIMM_B2' }], slots: 4 },
  gpus: [{ name: 'NVIDIA GeForce RTX 3060', vendorId: '10DE', vramBytes: 12 * GB, link: { curSpeed: 1, maxSpeed: 4, curWidth: 16, maxWidth: 16 } }, { name: 'AMD Radeon(TM) Graphics', vendorId: '1002' }],
  displays: [{ adapter: 'NVIDIA GeForce RTX 3060', name: 'VG27AQ', width: 2560, height: 1440, hz: 165, maxHz: 165 }],
  disks: [{ model: 'Samsung SSD 980', media: 'SSD', bus: 'NVMe', size: 1e12, system: true, health: 'Healthy' }], os: { build: 26100 }, ...over
});
const ids = (findings) => findings.map((item) => item.id);

/* ---------------- Orquestração num relógio virtual ---------------- */
function harness({ cancelAt = null, hang = null, inventory = {}, overrides = null } = {}) {
  let clock = Date.parse('2026-11-11T12:00:00Z');
  const now = () => clock;
  const sleep = (ms) => new Promise((resolve) => { setImmediate(() => { clock += Math.max(1, ms); resolve(); }); });
  const emitted = [];
  const saved = [];
  let state = null;
  const fakeChild = (lines) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => { child.killed = true; child.stdout.end(); setImmediate(() => child.emit('exit', 0)); };
    void (async () => {
      for (const line of lines) {
        if (child.killed) return;
        await new Promise((resolve) => { setImmediate(resolve); });
        clock += 300;
        child.stdout.write(`${line}\n`);
      }
      child.stdout.end();
      setImmediate(() => child.emit('exit', 0));
    })();
    return child;
  };
  const spawnFn = (_file, args) => {
    const script = args[args.length - 1];
    if (script === Scan.OBSERVE_SCRIPT) {
      const procs = { 2: { name: 'RobloxPlayerBeta', path: null, window: true }, 20: { name: 'chrome', path: 'C:\\x\\chrome.exe', window: true }, 10: { name: 'Nexo Device Care' } };
      return fakeChild([JSON.stringify({ kind: 'meta', self: 99, cores: 12, services: {}, procs }), ...observationTicks().map((tick) => JSON.stringify({ ...tick, i: tick.i, procs: tick.procs.filter((row) => [2, 10, 20].includes(row.pid)), fresh: {} })), ...Array.from({ length: 10 }, (_, i) => JSON.stringify({ ...observationTicks()[1], i: 11 + i, procs: [], fresh: {} })), JSON.stringify({ kind: 'end' })]);
    }
    if (script === Scan.LOAD_SCRIPT) return fakeChild(Array.from({ length: 25 }, (_, i) => JSON.stringify({ kind: 'tick', i, t: clock + i * 1000, mhz: 3700, perf: 120, maxFreq: 100, limit: 0, busy: 100, cores: [{ perf: 120, busy: 100 }, { perf: 118, busy: 100 }] })));
    if (script === Scan.DURING_SCRIPT) return fakeChild([JSON.stringify({ whea: 0, tdr: 0, disk: 0, gpu: 0 })]);
    return fakeChild([]);
  };
  const runPowerShellCode = async (script) => {
    if (hang && script === Scan[hang]) return new Promise(() => { /* nunca responde: simula um script travado */ });
    if (script === Scan.INVENTORY_SCRIPT) return { code: 0, stdout: JSON.stringify({ ...baseInventory(inventory), memory: { modules: baseInventory().memory.modules, slots: 4 } }) };
    if (script === Scan.HEALTH_SCRIPT) return { code: 0, stdout: JSON.stringify({ events: { bugcheck: { count: 0 } }, rebootPending: { update: true }, fastStartup: 1, lastBoot: new Date(clock - 2 * 86400e3).toISOString() }) };
    if (script === Scan.LINK_SCRIPT) return { code: 0, stdout: JSON.stringify([{ name: 'NVIDIA GeForce RTX 3060', link: { curSpeed: 3, maxSpeed: 4, curWidth: 16, maxWidth: 16 } }]) };
    if (script === Scan.DRIVERS_SCRIPT) return { code: 0, stdout: JSON.stringify([{ name: 'NVIDIA GeForce RTX 3060', cls: 'DISPLAY', provider: 'NVIDIA', version: '32.0.15.6094', date: '2026-08-01', ids: '10DE:2503', signed: true }, { name: 'Realtek PCIe GbE Family Controller', cls: 'NET', provider: 'Realtek', maker: 'Realtek', version: '10.38', date: '2019-05-02', ids: '10EC:8168', signed: true }]) };
    return { code: 1, stdout: '' };
  };
  const tests = { memtest: 0, disk: 0, net: 0 };
  const analysis = createDeepAnalysis({
    platform: 'win32', now, sleep, runPowerShellCode, spawnFn,
    sensors: async () => ({ devices: [{ type: 'Cpu', sensors: [{ name: 'CPU Package', type: 'Temperature', value: 72 }] }] }),
    nvidia: async () => [{ pcieGen: 3, pcieGenMax: 4, pcieGenHostMax: 3, pcieWidth: 16, bar1MB: 256 }],
    bench: async (mode, ms) => { await sleep(ms); return { mopsPerSec: mode === 'multi' ? 900 : 150, threads: 11 }; },
    facts: async () => ({ hags: 2, gameMode: 1, historical: 0 }), startup: async () => [], drives: async () => [{ driveLetter: 'C', sizeBytes: 1e12, freeBytes: 5e11 }],
    selfPids: () => new Set([10]), classify: Session.classifyForeground, memoryTotal: () => 16 * GB, freeMemory: () => 8 * GB,
    memtest: async ({ totalMB, ms, onProgress }) => { tests.memtest += 1; onProgress({ pass: 1, pattern: 'xadrez', errors: 0, testedMB: totalMB }); await sleep(ms); return { testedMB: totalMB, passes: 12, errors: 0, samples: [], bandwidthMBs: 9000 }; },
    diskTest: async ({ onProgress }) => { tests.disk += 1; onProgress({ phase: 'seq', mb: 64 }); await sleep(8000); return { ok: true, sizeMB: 256, seqWriteMBs: 1900, latency: { p50Ms: 0.4, p99Ms: 2, maxMs: 6 } }; },
    netQuality: async ({ onProgress }) => { tests.net += 1; onProgress({ text: 'medindo a rede…' }); await sleep(40000); return { gateway: D.summarizePings([1, 1.2, 1.1, 0.9], 0), internet: D.summarizePings([14, 15, 16, 14, 15], 0), doctor: null }; },
    emit: (progress) => { emitted.push(progress); if (cancelAt !== null && progress.stageIndex >= cancelAt && state) state.cancel(); },
    store: { load: async () => ({ runs: [] }), save: async (data) => { saved.push(data); } },
    ...(overrides ? overrides({ sleep }) : {})
  });
  state = analysis;
  return { analysis, emitted, saved, now, tests, sleep };
}

/* ---------- R-1: a vigia do Cortex com o createBusy de verdade, numa verificação inteira (com a etapa de carga) ---------- */
function cortexOver(analysis, busy, deepCancel) {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { createMemory } = require('../src/cortex/memory.cjs');
  const { createRhythm } = require('../src/cortex/rhythm.js');
  const Cortex = require('../src/cortex/cortex.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-deep-cortex-'));
  const t = Date.parse('2026-11-11T12:00:00Z');
  const opened = createMemory({ dir, now: () => t });
  const cortex = Cortex.createCortex({ memory: opened, platform: 'win32', rhythm: createRhythm(), now: () => t, idleSec: () => 700, gameInForeground: async () => false, onBattery: () => false,
    busy, sample: async () => ({ tempC: 60 }), bench: async () => 100, quiet: async () => ({ ok: true }), labRun: async () => ({ status: 'completed', arms: [] }), labCancel: () => {},
    watchMs: 1, deepRun: () => analysis.run({ origem: 'cortex' }), deepCancel, emit: () => {}, log: () => {} });
  cortex.setSettings({ permission: 'sozinho', maxRisk: 'baixo' });
  for (const b of ['single', 'multi', 'burst', 'memory', 'latency', 'timer', 'disk']) opened.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], median: 100, at: t }));
  const close = () => { opened.memory.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { cortex, memory: opened.memory, close };
}
const waitUntil = (cond) => new Promise((resolve) => { const loop = () => (cond() ? resolve() : setTimeout(loop, 1)); loop(); });

module.exports = { H, D, Scan, Session, GB, observationTicks, baseInventory, ids, harness, cortexOver, waitUntil };
