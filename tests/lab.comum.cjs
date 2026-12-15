// O comum de lab.test.cjs e das partes lab-N.test.cjs: preparação, dublês e ajudantes.
const Lab = require('../src/lab.js');

const CONSENT = { acknowledged: true, phrase: 'entendo o risco' };

/** PC simulado: o ganho depende só da configuração aplicada; ruído pequeno e determinístico. */
function fakeSystem(overrides = {}) {
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.01; };
  const original = { perfepp: 33, boostmode: 1, minstate: 5, mincores: 10, incpol: 0, boostpol: 60, cooling: 1 };
  const state = { config: { ...original }, applied: [], begun: false, restored: false, finished: false, adopted: null, temp: 50, t: 0 };
  const effect = (bench) => {
    const c = state.config;
    let gain = 1;
    if (bench === 'burst' && c.minstate === 100) gain *= 1.08;
    if (bench === 'burst' && c.perfepp === 0) gain *= 1.06;
    if (c.boostmode === 0) gain *= 0.8;
    return gain;
  };
  const system = {
    now: () => state.t,
    sleep: async (ms) => { state.t += ms; },
    preflight: async () => ({ platform: 'win32', onBattery: false, tempC: 50, cpuLoad: 8, pending: false, knobs: Object.fromEntries(Object.keys(original).map((id) => [id, { available: true, current: original[id] }])) }),
    createRestorePoint: async () => ({ ok: true, created: true }),
    begin: async () => { state.begun = true; },
    readConfig: async () => ({ ...original }),
    apply: async (changes) => { for (const change of changes) { state.config[change.id] = change.value; state.applied.push(`${change.setting}=${change.value}`); } },
    bench: async (bench) => { state.t += 1200; return 100 * effect(bench) * (1 + noise()); },
    sample: async () => ({ tempC: state.temp, onBattery: false, cpuLoad: 10 }),
    errorEventsSince: async () => 0,
    restore: async () => { state.restored = true; state.config = { ...original }; return { ok: true }; },
    adopt: async (config) => { state.adopted = config; return { guid: 'g-new', name: 'Nexo — Ajustado (teste)' }; },
    finish: async () => { state.finished = true; },
    ...overrides
  };
  return { system, state, original };
}

module.exports = { Lab, CONSENT, fakeSystem };
