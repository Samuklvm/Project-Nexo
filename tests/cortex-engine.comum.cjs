'use strict';
// O comum de cortex-engine.test.cjs e das partes cortex-engine-N.test.cjs: preparação, dublês e ajudantes.
const E = require('../src/cortex/engine.js');
const M = require('../src/cortex/mind.js');
const R = require('../src/cortex/relations.js');
const { memoryStore, T0 } = require('./fixtures/pcs-simulados/index.cjs');

const edge = (from, to, weight = 0.8, type = 'causa') => ({ id: `${from}>${to}`, from, to, type, weight, origem: 'semente' });
// Calor derruba o clock; calor também derruba dois testes do lab (o que permite provar por experimento).
const heatMap = () => R.createMap([edge('temp_cpu', 'clock_queda'), edge('temp_cpu', 'bench:single', 0.6, 'afeta'), edge('temp_cpu', 'bench:multi', 0.6, 'afeta')]);
const anomaly = (symptom = 'clock_queda', extra = {}) => ({ kind: 'lentidao', symptom, at: T0, window: { from: T0 - 60000, to: T0 }, data: { value: 0.6 }, ...extra });
const deep = (extra = {}) => () => ({ permission: 'sozinho', maxRisk: 'alto', activeToday: 0, deep: true, onBattery: false, done: [], ...extra });

/** act falso de uma máquina com calor de verdade; `override` troca a resposta de ações específicas. */
function heatAct(override = {}) {
  const calls = [];
  const truth = {
    'lembrar:temp_cpu': ['antes', true], 'lembrar:rotina': ['ausente', true], 'esperar:clock_queda': ['sobe', true],
    'medir:bench:single': ['desce', true], 'medir:bench:multi': ['desce', true]
  };
  const fn = async (action) => {
    const id = `${action.type}:${action.target}`;
    calls.push(id);
    if (override[id] !== undefined) {
      const o = typeof override[id] === 'function' ? override[id](calls) : override[id];
      if (o === null || (o && o.observed === 'interrompido')) return o;
      return { action: action.type, target: action.target, ...o };
    }
    const [observed, significant] = truth[id] || ['igual', false];
    return { action: action.type, target: action.target, observed, significant };
  };
  fn.calls = calls;
  return fn;
}

async function untilDone(engine, inv, max = 40) {
  const seen = [];
  for (let i = 0; i < max; i++) {
    const r = await engine.step(inv);
    seen.push(r);
    if (r !== 'continua') return seen;
  }
  return seen;
}
const kinds = (store, kind, inv) => store.rows.filter((r) => r.kind === kind && (inv == null || r.inv === inv));

// ---------- gravação que falha e app que morre entre gravações ----------

/** Loja que devolve -1 (como memory.record com disco cheio) quando `fails(kind, data, opts, n)` diz que sim. */
function flaky(fails) {
  const store = memoryStore();
  let n = 0;
  let on = true;
  const record = store.record;
  store.record = (kind, opts = {}) => {
    n++;
    if (on && fails(kind, opts.data || {}, opts, n)) return -1;
    return record(kind, opts);
  };
  store.heal = () => { on = false; };
  return store;
}

async function reference() {
  const store = memoryStore();
  const act = heatAct();
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  await untilDone(engine, inv);
  return { calls: act.calls, verdict: kinds(store, 'conclusao', inv)[0].data.verdict };
}

module.exports = { E, M, R, memoryStore, T0, edge, heatMap, anomaly, deep, heatAct, untilDone, kinds, flaky, reference };
