'use strict';
// Modo extremo dentro do Cortex (fase 1.5, o organismo): uma chave que libera os ajustes de risco moderado e alto, com
// a pessoa escolhendo entre "testar sozinho com o PC parado" e "só quando eu apertar" (Testar agora). As travas de
// sempre continuam; o Cortex nunca cria ponto de restauração (nem abre o UAC) sozinho.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(w);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Lab = require('../src/lab.js');
const Planner = require('../src/cortex/planner.js');
const Cortex = require('../src/cortex/cortex.cjs');

const MIN = 60000;
const T0 = new Date(2026, 11, 3, 15, 0, 0).getTime();
const PHRASE = Lab.CONSENT_PHRASE;

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cortex-extremo-')); }

function labResult() {
  const arm = { key: 'boostmode=2', knob: 'boostmode', value: 2, benches: ['burst'], verdict: 'melhorou', compositeDelta: 5,
    results: { burst: { verdict: 'melhorou', confidence: 'alta', deltaPct: 5 } } };
  return { status: 'completed', arms: [arm], combos: [], combination: null, adopted: null, baseline: 1 };
}

function setup({ memory, watchMs } = {}) {
  const clock = { t: T0 };
  const opened = memory || createMemory({ dir: tmp(), now: () => clock.t });
  const env = { idle: 0, game: false, battery: false, busy: false, lab: [], cancels: 0, logs: [], emits: [], points: 0, point: { ok: true, created: true, note: 'criado' }, onLab: null };
  const cortex = Cortex.createCortex({
    memory: opened, platform: 'win32', watchMs,
    sample: async () => ({ tempC: 50, onBattery: env.battery, cpuLoad: 5 }),
    restorePoint: async () => { env.points += 1; return env.point; },
    rhythm: createRhythm(), now: () => clock.t, idleSec: () => env.idle,
    gameInForeground: async () => env.game, onBattery: () => env.battery, busy: () => env.busy,
    bench: async () => 100, quiet: async () => ({ ok: true }),
    labRun: async (opts) => { env.lab.push(opts); if (env.onLab) await env.onLab(opts); return labResult(); },
    labCancel: () => { env.cancels += 1; },
    emit: (channel, payload) => env.emits.push({ channel, payload }),
    log: (entry) => env.logs.push(entry)
  });
  return { cortex, memory: opened.memory, clock, env };
}

async function goDeep(t) {
  t.env.idle = 1500; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

const moderado = { type: 'intervir', target: 'ajuste:boostmode', cost: 3, risk: 'moderado' };

/** Investigação cujo próximo passo é o ajuste moderado, já pedindo a pessoa (o que o motor grava no "só no botão"). */
function askingInvestigation(t) {
  const inv = t.memory.record('investigacao', { data: { symptom: 'bench:burst', anomaly: { kind: 'teste', symptom: 'bench:burst', at: T0 } } });
  const pred = (expect) => [{ action: 'intervir', target: 'ajuste:boostmode', expect }];
  t.memory.record('hipotese', { inv, data: { key: 'a', cause: 'ajuste:boostmode', prior: 0.5, predictions: pred('sobe') } });
  t.memory.record('hipotese', { inv, data: { key: 'b', cause: 'rotina', prior: 0.5, predictions: pred('igual') } });
  t.memory.record('crenca', { inv, data: { beliefs: { a: 0.5, b: 0.5 } } });
  t.memory.record('pedido', { inv, data: { action: moderado, status: 'pendente' } });
  return inv;
}

test('planner: sem o modo extremo, nada acima do risco baixo; com ele, moderado e alto entram', () => {
  // Duas hipóteses que só um teste do ajuste moderado separa.
  const pred = (expect) => [{ action: 'intervir', target: 'ajuste:boostmode', expect }];
  const hyps = [{ key: 'a', cause: 'ajuste:boostmode', prior: 0.5, predictions: pred('sobe') }, { key: 'b', cause: 'rotina', prior: 0.5, predictions: pred('igual') }];
  const base = { permission: 'sozinho', deep: true, types: ['intervir'], knobs: ['boostmode'] };
  assert.equal(Planner.actionsFor(hyps)[0].risk, 'moderado');
  const off = Planner.choose(hyps, {}, { ...base, maxRisk: 'baixo' });
  assert.equal(off.action, undefined, JSON.stringify(off));
  const alone = Planner.choose(hyps, {}, { ...base, maxRisk: 'alto', extremo: { on: true, modo: 'sozinho' } });
  assert.equal(alone.action.target, 'ajuste:boostmode');
  assert.equal(alone.needsApproval, false, 'sozinho: o arriscado não pede (sem ponto é o Cortex que volta a pedir)');
  const button = Planner.choose(hyps, {}, { ...base, maxRisk: 'alto', extremo: { on: true, modo: 'botao' } });
  assert.equal(button.needsApproval, true, 'só no botão: todo arriscado espera a pessoa');
  // Ajuste que pede reinício (ou sem volta garantida) espera a pessoa até no "sozinho".
  const reboot = Planner.choose(hyps, {}, { ...base, maxRisk: 'alto', extremo: { on: true, modo: 'sozinho' }, confirmKnobs: ['boostmode'] });
  assert.equal(reboot.needsApproval, true);
  // Risco baixo no "sozinho" segue sem pedir, com ou sem a chave.
  const lowHyps = hyps.map((h) => ({ ...h, predictions: h.predictions.map((p) => ({ ...p, target: 'ajuste:minstate' })) }));
  assert.equal(Planner.choose(lowHyps, {}, { ...base, knobs: ['minstate'], maxRisk: 'alto', extremo: { on: true, modo: 'botao' } }).needsApproval, false);
});

test('chave: desligada por padrão; ligar pede a frase e uma permissão que mexe; "Só observar" não liga', () => {
  const t = setup();
  assert.deepEqual(t.cortex.settings().extremo, { on: false, modo: 'botao' });
  assert.equal(t.cortex.settings().maxRisk, 'baixo');
  assert.equal(t.cortex.setSettings({ permission: 'observar' }).ok, true);
  const obs = t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' }, consent: PHRASE });
  assert.equal(obs.ok, false);
  assert.match(obs.reason, /observar/i);
  assert.equal(t.cortex.setSettings({ permission: 'sozinho' }).ok, true);
  assert.equal(t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' } }).ok, false, 'sem a frase não liga');
  assert.equal(t.cortex.settings().extremo.on, false);
  const on = t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' }, consent: PHRASE });
  assert.equal(on.ok, true);
  assert.deepEqual(t.cortex.settings().extremo, { on: true, modo: 'sozinho' });
  assert.equal(t.cortex.settings().maxRisk, 'alto');
  // Trocar o jeito com a chave já ligada não pede a frase de novo; desligar também não.
  assert.equal(t.cortex.setSettings({ extremo: { on: true, modo: 'botao' } }).ok, true);
  assert.equal(t.cortex.setSettings({ extremo: { on: false } }).ok, true);
  assert.equal(t.cortex.settings().maxRisk, 'baixo');
  // Voltar para "Só observar" desliga a chave.
  t.cortex.setSettings({ extremo: { on: true, modo: 'botao' }, consent: PHRASE });
  t.cortex.setSettings({ permission: 'observar' });
  assert.equal(t.cortex.settings().extremo.on, false);
  // Fica na memória eterna e um Cortex novo lembra.
  t.cortex.setSettings({ permission: 'pedir' });
  t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' }, consent: PHRASE });
  const again = setup({ memory: { ok: true, memory: t.memory } });
  assert.deepEqual(again.cortex.settings().extremo, { on: true, modo: 'sozinho' });
});

test('escolha antiga "pedir com teto acima de baixo" vira o modo extremo "só quando eu apertar"', () => {
  const dir = tmp();
  const pre = createMemory({ dir, now: () => T0 });
  pre.memory.setMeta('cortex.config', JSON.stringify({ permission: 'pedir', maxRisk: 'moderado', chosen: true }));
  const t = setup({ memory: pre });
  assert.deepEqual(t.cortex.settings().extremo, { on: true, modo: 'botao' });
  assert.equal(t.cortex.settings().maxRisk, 'alto');
});

test('chave desligada: o arriscado não roda nem no profundo com tudo liberado', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.memory.setMeta('cortex.ponto', JSON.stringify({ at: T0, note: 'x' }));
  await goDeep(t);
  await assert.rejects(() => t.cortex._act(moderado, { inv: 1, symptom: 'bench:burst' }), /risco/);
  assert.equal(t.env.lab.length, 0);
});

test('sozinho com o PC parado: roda o moderado só com as travas e com um ponto que a pessoa criou', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' }, consent: PHRASE });
  // Leve (pessoa usando): não roda.
  assert.equal((await t.cortex._act(moderado, { inv: 1, symptom: 'bench:burst' })).observed, 'interrompido');
  await goDeep(t);
  // Sem ponto de restauração: não roda e não cria um sozinho (volta a pedir, pelo motivo 'ponto').
  const noPoint = await t.cortex._act(moderado, { inv: 1, symptom: 'bench:burst' });
  assert.equal(noPoint.observed, 'interrompido');
  assert.equal(noPoint.motivo, 'ponto');
  assert.equal(t.env.points, 0, 'o Cortex nunca cria o ponto sozinho');
  assert.equal(t.env.lab.length, 0);
  // Com o ponto criado na frente da pessoa (armar o modo extremo): roda, com o teto alto e volta ao original.
  const armed = await t.cortex.armExtremo();
  assert.equal(armed.ok, true);
  assert.equal(t.env.points, 1);
  const o = await t.cortex._act(moderado, { inv: 1, symptom: 'bench:burst' });
  assert.notEqual(o.observed, 'interrompido');
  assert.equal(t.env.lab.length, 1);
  assert.equal(t.env.lab[0].allowRisk, 'alto');
  assert.equal(t.env.lab[0].requireRestorePoint, true);
  // Na bateria: não roda.
  t.env.battery = true;
  const bat = await t.cortex._act(moderado, { inv: 1, symptom: 'bench:burst' });
  assert.equal(bat.observed, 'interrompido');
  assert.equal(t.env.lab.length, 1);
});

test('trocar a chave no meio corta o teste arriscado em andamento', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' }, consent: PHRASE });
  await t.cortex.armExtremo();
  await goDeep(t);
  let release;
  t.env.onLab = () => new Promise((resolve) => { release = resolve; });
  const running = t.cortex._act(moderado, { inv: 1, symptom: 'bench:burst' });
  await new Promise((r) => setImmediate(r));
  assert.ok(release, 'o lab começou');
  assert.equal(t.cortex.setSettings({ extremo: { on: false } }).ok, true);
  assert.equal(t.env.cancels, 1, 'desligar a chave cortou o teste');
  release();
  const o = await running;
  assert.equal(o.observed, 'interrompido');
  // Teste de risco baixo não é cortado por mexer na chave.
  t.env.onLab = null;
  t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' }, consent: PHRASE });
  t.env.onLab = () => new Promise((resolve) => { release = resolve; });
  release = null;
  const low = t.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' });
  await new Promise((r) => setImmediate(r));
  t.cortex.setSettings({ extremo: { on: true, modo: 'botao' } });
  assert.equal(t.env.cancels, 1);
  release();
  await low.catch(() => {}); // o lab falso só devolve o braço do boostmode; aqui importa só que não houve corte
  assert.equal(t.env.cancels, 1);
});

test('só quando eu apertar: o arriscado nunca roda sem o botão; "Testar agora" cria o ponto e roda com a pessoa ali', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.setSettings({ extremo: { on: true, modo: 'botao' }, consent: PHRASE });
  // Uma investigação cujo próximo passo é o ajuste moderado: o motor pede (aguardando), não roda.
  const inv = askingInvestigation(t);
  assert.equal(t.cortex.get(inv).status, 'aguardando');
  // Jogo em primeiro plano: o botão não roda.
  t.env.game = true;
  const blocked = await t.cortex.testNow(inv);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /jogo/i);
  assert.equal(t.env.lab.length, 0);
  // Na bateria: também não.
  t.env.game = false; t.env.battery = true;
  assert.equal((await t.cortex.testNow(inv)).ok, false);
  t.env.battery = false;
  // Ocupado (outro programa pesado, o lab da pessoa): também não.
  t.env.busy = true;
  assert.equal((await t.cortex.testNow(inv)).ok, false);
  t.env.busy = false;
  assert.equal(t.env.lab.length, 0);
  // Livre: cria o ponto (a pessoa está ali) e roda já, mesmo no ritmo leve.
  assert.equal(t.cortex.rhythm().state, 'leve');
  const go = await t.cortex.testNow(inv);
  assert.equal(go.ok, true, JSON.stringify(go));
  assert.equal(t.env.points, 1);
  assert.equal(t.env.lab.length, 1);
  assert.equal(t.env.lab[0].onlyKnobs[0], 'boostmode');
  // Pedido que não está aberto: o botão não faz nada.
  assert.equal((await t.cortex.testNow(9999)).ok, false);
});

test('Testar agora (fase 0): abrir um jogo no meio corta o teste; voltar a mexer no PC não corta', async () => {
  const t = setup({ watchMs: 10 });
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.setSettings({ extremo: { on: true, modo: 'botao' }, consent: PHRASE });
  const inv = askingInvestigation(t);
  // O jogo abre enquanto o laboratório mede: o vigia do "Testar agora" corta (o ritmo já estava no leve e não mudaria).
  t.env.onLab = async () => { t.env.game = true; await new Promise((r) => setTimeout(r, 80)); };
  const go = await t.cortex.testNow(inv);
  assert.equal(go.ok, true, JSON.stringify(go));
  assert.ok(t.env.cancels >= 1, 'o jogo abriu e o teste seguiu');

  // Sem jogo: a pessoa mexendo no PC (o ritmo sai do profundo) não corta o teste que ela mesma pediu.
  const u = setup({ watchMs: 10 });
  u.cortex.setSettings({ permission: 'sozinho' });
  u.cortex.setSettings({ extremo: { on: true, modo: 'botao' }, consent: PHRASE });
  await goDeep(u);
  const inv2 = askingInvestigation(u);
  u.env.onLab = async () => { u.env.idle = 2; await u.cortex.checkRhythm(); await new Promise((r) => setTimeout(r, 60)); };
  const go2 = await u.cortex.testNow(inv2);
  assert.equal(go2.ok, true, JSON.stringify(go2));
  assert.equal(u.cortex.rhythm().state, 'leve');
  assert.equal(u.env.cancels, 0, 'voltar a mexer cortou o teste pedido pela pessoa');
});
