'use strict';
// Habilidades do Cortex que vieram da Análise e otimização (src/cortex/skills.cjs e o que o cortex.cjs faz com elas):
// memória de verdade numa pasta temporária, ritmo de verdade, e análise/lab/benchmark/ociosidade falsos.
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

/* ---------- regras puras ---------- */

test('achados da análise profunda: só id, área, gravidade e confiança vão para a memória; os sinais vêm dos achados que são problema', () => {
  const ev = Skills.deepEvent(REPORT(T0), 'cortex');
  assert.equal(ev.origem, 'cortex');
  assert.equal(ev.reportAt, T0);
  assert.deepEqual(ev.findings.map((f) => f.id), ['driver-chipset-antigo', 'inicializacao', 'mem-canais-ok']);
  assert.ok(!JSON.stringify(ev).includes('pessoa'), 'nada de texto livre nem caminho');
  assert.deepEqual(ev.signals, ['driver_antigo', 'inicio_pesado']);
  assert.equal(Skills.deepEvent({ findings: [{ id: 'mem-pouca', severity: 'ok' }] }, 'x').signals.length, 0, '"ok" não é problema');
  assert.equal(Skills.deepEvent(REPORT(T0), 'qualquer').origem, 'pessoa');
});

test('relações da análise: aresta nova só se o mapa não a tem; sempre "visto" (nunca experimento)', () => {
  const ev = Skills.deepEvent(REPORT(T0, ['driver-chipset-antigo', 'disco-lento']), 'pessoa');
  const rels = Skills.deepRelations(ev, [{ id: 'disk>travadas' }], T0);
  const ids = rels.map((r) => r.edgeId);
  assert.ok(ids.includes('driver_antigo>travadas') && ids.includes('driver_antigo>quadros_ruins') && ids.includes('disk>travadas'));
  assert.ok(rels.every((r) => r.kind === 'visto'));
  assert.equal(rels.find((r) => r.edgeId === 'driver_antigo>travadas').edge.origem, 'analise');
  assert.equal(rels.find((r) => r.edgeId === 'disk>travadas').edge, undefined, 'aresta da semente não é recriada');
  const again = Skills.deepRelations(ev, [{ id: 'disk>travadas' }, { id: 'driver_antigo>travadas' }, { id: 'driver_antigo>quadros_ruins' }], T0);
  assert.ok(again.every((r) => !r.edge));
});

test('quem mais atrapalha: soma por programa, sem jogos; o mais frequente vira o culpado', () => {
  const ev = (culprit, minutes) => ({ data: { culprit, minutes } });
  const rows = Skills.ledger([ev('chrome', 10), ev('Chrome', 6), ev('jogo.exe', 90), ev('discord', 5), ev(null, 4)], (n) => n === 'jogo.exe');
  assert.deepEqual(rows.map((r) => [r.name, r.events, r.minutes]), [['chrome', 2, 16], ['discord', 1, 5]]);
  assert.equal(Skills.topCulprit(['a', 'b', 'a', null]), 'a');
  assert.equal(Skills.topCulprit([]), null);
});

test('rotina pela grade: hora da semana habitualmente pesada → presente; hora comum → ausente; pouco dado → null', () => {
  const rows = [];
  const at = new Date(2026, 10, 24, 15, 0, 0).getTime(); // terça 15h
  for (let w = 1; w <= 3; w++) {
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 10; m++) {
        const t = at - w * 7 * DAY + (h - 15) * 60 * MIN + m * MIN;
        rows.push({ t, cpu: h === 15 ? 90 : 20 });
      }
    }
  }
  const b = Skills.bucketsOf(rows);
  assert.deepEqual(Skills.routineFromHabit('cpu', at, b), { observed: 'presente', significant: true });
  assert.equal(Skills.routineFromHabit('cpu', at + 3 * 60 * MIN, b).observed, 'ausente');
  assert.equal(Skills.routineFromHabit('cpu', at, Skills.bucketsOf(rows.slice(0, 20))), null);
  assert.equal(Skills.routineFromHabit('clock_queda', at, b), null, 'sem coluna de rotina');
  const g = Skills.habitGrid(b, 'cpu');
  assert.equal(Math.round(g.grid[new Date(at).getDay()][15]), 90);
  assert.ok(g.coverage > 0 && g.coverage <= 100);
});

/* ---------- análise profunda como instrumento ---------- */

test('análise profunda como instrumento: no profundo, "sozinho" roda 1 vez por dia; os achados viram evento e relações sem contar como teste', async () => {
  const t = setup();
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1);
  const evs = t.memory.events({ kind: 'analise-profunda' });
  assert.equal(evs.length, 1);
  assert.equal(evs[0].data.origem, 'cortex');
  assert.deepEqual(evs[0].data.signals, ['driver_antigo', 'inicio_pesado']);
  const rels = t.memory.list('relacao', { limit: 100 }).map((r) => r.data);
  assert.ok(rels.some((r) => r.edgeId === 'driver_antigo>travadas' && r.edge));
  assert.ok(rels.every((r) => !String(r.kind).startsWith('experimento')), 'a análise só observa: nada vira "apoiada"');
  assert.equal(t.cortex.stats().testesHoje, 0);
  await t.cortex.tick(); await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1, 'uma por dia');
  t.clock.t += DAY + 5 * MIN;
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 2, 'no dia seguinte, de novo');
});

test('instrumento: nunca no leve, com jogo, ocupado, na bateria ou quente, nem em "observar"; sem teto diário', async () => {
  const leve = setup();
  await leve.cortex.tick();
  assert.equal(leve.env.deepRuns, 0, 'leve');
  const game = setup();
  game.env.idle = 1200; game.env.game = true;
  await game.cortex.checkRhythm(); await game.cortex.checkRhythm(); await game.cortex.tick();
  assert.equal(game.env.deepRuns, 0, 'jogo em primeiro plano: nem entra no profundo');
  const busy = setup();
  await goDeep(busy); busy.env.busy = true; await busy.cortex.tick();
  assert.equal(busy.env.deepRuns, 0, 'ocupado');
  const hot = setup();
  await goDeep(hot); hot.env.tempC = 88; await hot.cortex.tick();
  assert.equal(hot.env.deepRuns, 0, 'quente');
  assert.equal(hot.memory.getMeta('cortex.analise.dia'), null, 'adiada não marca o dia');
  const obs = setup({ permission: 'observar' });
  await goDeep(obs); await obs.cortex.tick();
  assert.equal(obs.env.deepRuns, 0, 'observar');
  const spent = setup();
  const d = new Date(T0);
  spent.memory.setMeta('cortex.testes', JSON.stringify({ dia: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, n: 3 }));
  await goDeep(spent); await spent.cortex.tick();
  assert.equal(spent.env.deepRuns, 1, 'a contagem diária não bloqueia a análise');
});

test('"testar mesmo usando" não vale para a verificação completa: com a pessoa no PC ela não começa, e a volta dela corta', async () => {
  const t = setup();
  assert.equal(t.cortex.setSettings({ emUso: true }).ok, true);
  t.env.idle = 0; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo', 'no "mesmo usando" o ritmo vai ao profundo com a pessoa presente');
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 0, 'a verificação completa não começa com a pessoa usando o PC');
  // Com o PC parado de verdade ela começa; a pessoa voltando no meio corta (o ritmo não cai, quem corta é a volta).
  let release = () => {};
  const t2 = setup({ deepRun: () => new Promise((resolve) => { release = resolve; }) });
  t2.env.onDeepCancel = () => release({ cancelled: true });
  t2.cortex.setSettings({ emUso: true });
  await goDeep(t2);
  const running = t2.cortex.tick();
  for (let i = 0; i < 400 && t2.env.deepRuns === 0; i += 1) await new Promise((r) => setTimeout(r, 5));
  if (t2.env.deepRuns === 0) { release({ cancelled: true }); await running; }
  assert.equal(t2.env.deepRuns, 1);
  t2.env.idle = 0;
  await t2.cortex.checkRhythm();
  assert.equal(t2.env.deepCancels, 1, 'a volta da pessoa não cortou a verificação');
  await running;
});

test('instrumento: com uma análise da pessoa nas últimas 24 h, o Cortex não repete; a da pessoa entra na memória (uma vez)', async () => {
  const t = setup();
  assert.equal(t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa'), true);
  assert.equal(t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa'), false, 'o mesmo relatório não entra duas vezes');
  assert.equal(t.cortex.observeDeep({ cancelled: true }), false);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 0);
  assert.equal(t.memory.events({ kind: 'analise-profunda' })[0].data.origem, 'pessoa');
});

test('instrumento com "pedir": pede antes (uma vez), roda só depois do "Pode", e o "Agora não" segura por 7 dias', async () => {
  const t = setup({ permission: 'pedir' });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 0);
  const ask = t.cortex.toolAsk();
  assert.equal(ask.action.type, 'analise');
  assert.match(ask.text, /verificação completa/);
  await t.cortex.tick();
  assert.equal(t.memory.list('pedido', { limit: 100 }).filter((r) => r.inv == null).length, 1, 'um pedido só');
  assert.deepEqual(t.cortex.answerTool(ask.id, true), { ok: true });
  assert.equal(t.cortex.answerTool(ask.id, true).ok, false, 'já respondido');
  assert.equal(t.cortex.toolAsk(), null);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1);
  // Outro dia: pede de novo; "Agora não" segura.
  const n = setup({ permission: 'pedir' });
  await goDeep(n); await n.cortex.tick();
  n.cortex.answerTool(n.cortex.toolAsk().id, false);
  for (let d = 1; d <= 6; d++) { n.clock.t += DAY; await goDeep(n); await n.cortex.tick(); }
  assert.equal(n.env.deepRuns, 0);
  assert.equal(n.cortex.toolAsk(), null, 'nada de pedir de novo antes de 7 dias');
  n.clock.t += 2 * DAY; await goDeep(n); await n.cortex.tick();
  assert.ok(n.cortex.toolAsk(), 'depois de 7 dias pode pedir de novo');
  // Nada de investigação para os pedidos de instrumento.
  assert.equal(n.cortex.list().length, 0);
});

test('instrumento: a pessoa volta no meio → deepCancel, nada gravado, não gasta o orçamento, fica para amanhã', async () => {
  let t = null;
  t = setup({ deepRun: async (env) => { env.idle = 3; await t.cortex.checkRhythm(); return { cancelled: true }; } });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1);
  assert.equal(t.env.deepCancels, 1);
  assert.equal(t.memory.events({ kind: 'analise-profunda' }).length, 0);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  assert.equal(t.cortex.rhythm().testando, null);
  assert.ok(t.env.logs.some((l) => l.source === 'cortex' && /Pausei a verificação completa: você voltou ao PC/.test(l.message)));
  // O lab/benchmark/análise da pessoa também corta (cancelActive).
  let u = null;
  u = setup({ deepRun: async () => { assert.equal(u.cortex.rhythm().testando, 'analise'); assert.equal(u.cortex.cancelActive(), true); return { cancelled: true }; } });
  await goDeep(u); await u.cortex.tick();
  assert.equal(u.env.deepCancels, 1);
});

test('lembrar um sinal da análise: driver antigo presente na análise antes das lentidões → "presente"', async () => {
  const t = setup({ permission: 'observar' });
  t.cortex.observeDeep(REPORT(T0 - 10 * DAY), 'pessoa');
  for (let i = 1; i <= 3; i++) t.cortex.observeEvent({ kind: 'lentidao', at: T0 - i * DAY, data: { kind: 'cpu', start: T0 - i * DAY - 10 * MIN, end: T0 - i * DAY, peak: 97, minutes: 10 } });
  const out = await t.cortex._act({ type: 'lembrar', target: 'driver_antigo' }, { symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } });
  assert.equal(out.observed, 'presente');
  assert.equal(out.significant, true);
  const none = setup({ permission: 'observar' });
  await assert.rejects(none.cortex._act({ type: 'lembrar', target: 'driver_antigo' }, { symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } }), /análise profunda/);
});

test('investigação aberta depois de uma análise com driver antigo traz a causa nova do mapa deste PC', async () => {
  const t = setup({ permission: 'observar' });
  t.cortex.observeDeep(REPORT(T0 - DAY, ['driver-video-travou']), 'pessoa');
  t.cortex.observeSession({ id: 's1', summary: { meta: { startedAt: T0 - 30 * MIN, endedAt: T0 }, findings: [{ id: 'fps-stutter' }] } });
  await t.cortex.tick();
  const inv = t.cortex.list().find((i) => i.symptom === 'travadas');
  assert.ok(inv, 'abriu a investigação das travadas');
  const d = t.cortex.get(inv.inv);
  assert.ok(d.hipoteses.some((h) => h.cause === 'driver_antigo' && h.predictions.some((p) => p.action === 'lembrar' && p.target === 'driver_antigo')));
});

/* ---------- análise rápida e vistas da memória ---------- */

const minute = (t, extra = {}) => ({ t, cpu: 20, mem: 40, disk: 50, gpu: 10, temp: 50, cpuTemp: 50, clock: 4000, clockRatio: 0.95, culprit: null, ...extra });

test('análise rápida: vira evento e retrato da máquina; sem problema real não abre nada', async () => {
  const t = setup({ permission: 'observar' });
  for (let i = 30; i >= 1; i--) t.cortex.observeMinute(minute(T0 - i * MIN, { cpu: 95, mem: 90 })); // carga alta não é problema
  const r = t.cortex.observeQuick({ insights: [{ id: 'cpu-alto', category: 'cpu', severity: 'warn', title: 'texto que não vai' }], programs: [{ name: 'chrome', cpu: 41.26, memPct: 12 }], cpu: 95 }, { operatingSystem: 'Windows', cpuModel: 'Ryzen', hostname: 'MEU-PC', cpuUsage: 95 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.curiosidades, []);
  const ev = t.memory.events({ kind: 'analise-rapida' })[0];
  assert.deepEqual(ev.data.programs, [{ name: 'chrome', cpu: 41.3, memPct: 12 }]);
  assert.ok(!JSON.stringify(ev.data).includes('texto que não vai'));
  t.memory.flush();
  const machine = t.memory._db.prepare('SELECT data FROM maquina ORDER BY id DESC LIMIT 1').get();
  assert.ok(machine && !machine.data.includes('MEU-PC'), 'retrato só com o que é estável');
  await t.cortex.tick();
  assert.equal(t.cortex.list().length, 0);
});

test('análise rápida: processador quente por 5 min fora de jogo abre curiosidade (uma vez); com o jogo em primeiro plano, não; clock baixo parado, não', async () => {
  const hot = setup({ permission: 'observar' });
  for (let i = 8; i >= 1; i--) hot.cortex.observeMinute(minute(T0 - i * MIN, { cpuTemp: 88, temp: 88 }));
  assert.deepEqual(hot.cortex.observeQuick({}).curiosidades, ['temp_cpu']);
  assert.deepEqual(hot.cortex.observeQuick({}).curiosidades, [], 'já está na fila');
  await hot.cortex.tick();
  const inv = hot.cortex.list();
  assert.equal(inv.length, 1);
  assert.equal(inv[0].symptom, 'temp_cpu');
  assert.equal(inv[0].kind, 'curiosidade');
  assert.deepEqual(hot.cortex.observeQuick({}).curiosidades, [], 'investigação aberta do mesmo sintoma');

  const game = setup({ permission: 'observar', isGame: (n) => n === 'jogo.exe' });
  for (let i = 8; i >= 1; i--) game.cortex.observeMinute(minute(T0 - i * MIN, { cpuTemp: 88, culprit: 'jogo.exe' }));
  assert.deepEqual(game.cortex.observeQuick({}).curiosidades, []);

  const idle = setup({ permission: 'observar' });
  for (let i = 8; i >= 1; i--) idle.cortex.observeMinute(minute(T0 - i * MIN, { cpu: 4, clockRatio: 0.4 }));
  assert.deepEqual(idle.cortex.observeQuick({}).curiosidades, [], 'clock baixo com o PC parado é economia de energia');
  const throttle = setup({ permission: 'observar' });
  for (let i = 8; i >= 1; i--) throttle.cortex.observeMinute(minute(T0 - i * MIN, { cpu: 90, clockRatio: 0.5 }));
  assert.deepEqual(throttle.cortex.observeQuick({}).curiosidades, ['clock_queda']);
});

test('vistas da memória: lentidões recentes, quem mais atrapalha (sem jogo), rotina, o que aprendeu e observações', () => {
  const t = setup({ permission: 'observar', isGame: (n) => n === 'jogo.exe' });
  for (let i = 0; i < 3 * 1440; i += 5) t.cortex.observeMinute(minute(T0 - 3 * DAY + i * MIN, { cpu: 30 }));
  const slow = (at, culprit, kind = 'cpu') => t.cortex.observeEvent({ kind: 'lentidao', at, data: { kind, start: at - 12 * MIN, end: at, peak: 96, minutes: 12, culprit } });
  slow(T0 - 2 * DAY, 'chrome'); slow(T0 - DAY, 'chrome'); slow(T0 - 3 * 60 * MIN, 'jogo.exe'); slow(T0 - 20 * DAY, 'discord', 'memory');
  const v = t.cortex.views();
  assert.equal(v.episodes.length, 3, 'só os 14 dias');
  assert.equal(v.episodes[0].culprit, 'jogo.exe');
  assert.equal(v.episodes[0].game, true);
  assert.deepEqual(v.ledger.map((r) => [r.name, r.events, r.minutes]), [['chrome', 2, 24], ['discord', 1, 12]]);
  assert.equal(v.learning.episodes, 4);
  assert.equal(v.learning.culprits, 2);
  assert.ok(v.learning.days >= 3);
  assert.ok(v.habit.cpu.coverage > 0);
  assert.ok(v.insights.some((i) => i.category === 'cortex-culpado' && /chrome/.test(i.title)));
  // "Quem mais atrapalha" vira evidência: cada lentidão de processador com culpado que não é jogo.
  const seen = t.memory.list('relacao', { limit: 100 }).map((r) => r.data).filter((d) => d.edgeId === 'programa_pesado>cpu' && d.kind === 'visto');
  assert.deepEqual(seen.map((d) => d.culprit), ['chrome', 'chrome']);
});

test('lembrar programa pesado devolve o culpado mais frequente (fora jogos) e o motor guarda o nome no resultado', async () => {
  const t = setup({ permission: 'observar', isGame: (n) => n === 'jogo.exe' });
  for (let d = 1; d <= 3; d++) {
    const end = T0 - d * DAY;
    for (let m = 90; m >= 0; m--) t.cortex.observeMinute(minute(end - m * MIN, { cpu: m < 12 ? 97 : 20, culprit: m < 14 ? 'chrome' : null }));
    t.cortex.observeEvent({ kind: 'lentidao', at: end, data: { kind: 'cpu', start: end - 12 * MIN, end, peak: 97, minutes: 12, culprit: 'chrome' } });
  }
  const out = await t.cortex._act({ type: 'lembrar', target: 'programa_pesado' }, { symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 12 * MIN, to: T0 } } });
  assert.equal(out.culprit, 'chrome');
  assert.ok(['antes', 'presente', 'depois'].includes(out.observed));
  // Pelo motor: a lentidão de hoje abre a investigação e o "lembrar" guarda o culpado na prova.
  t.cortex.observeEvent({ kind: 'lentidao', at: T0, data: { kind: 'cpu', start: T0 - 12 * MIN, end: T0, peak: 97, minutes: 12, culprit: 'chrome' } });
  for (let i = 0; i < 6; i++) await t.cortex.tick();
  const inv = t.cortex.list().find((x) => x.symptom === 'cpu');
  const exp = t.cortex.get(inv.inv).experimentos.find((e) => e.action.target === 'programa_pesado' && e.status === 'feito');
  assert.equal(exp && exp.outcome.culprit, 'chrome');
});

test('rotina com pouco histórico de lentidões: a grade da semana responde (antes: "pouco histórico")', async () => {
  const t = setup({ permission: 'observar' });
  const at = T0; // terça 15h
  for (let w = 1; w <= 3; w++) for (let h = 0; h < 24; h++) for (let m = 0; m < 10; m++) t.cortex.observeMinute(minute(at - w * 7 * DAY + (h - 15) * 60 * MIN + m * MIN, { cpu: h === 15 ? 90 : 20 }));
  const out = await t.cortex._act({ type: 'lembrar', target: 'rotina' }, { symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: at - 10 * MIN, to: at } } });
  assert.deepEqual(out, { observed: 'presente', significant: true });
  const empty = setup({ permission: 'observar' });
  await assert.rejects(empty.cortex._act({ type: 'lembrar', target: 'rotina' }, { symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: at - 10 * MIN, to: at } } }), /pouco histórico/);
});

/* ---------- propostas: o plano do otimizador com a evidência do Cortex ---------- */

const PLAN = { steps: [
  { id: 'energia-laboratorio', category: 'energia', kind: 'lab', method: 'medir', risk: 'moderado', evidence: 'medido', title: 'Laboratório: 3 ajustes de energia medidos neste PC', why: 'EPP, turbo e piso.', change: { kind: 'lab', knobs: ['perfepp', 'boostmode', 'minstate'] } },
  { id: 'inicio-chrome', category: 'inicio', kind: 'startup', method: 'aplicar', title: 'Tirar o chrome do início', why: 'Abre com o Windows e pesa por trás.' },
  { id: 'manual-cabo', category: 'manual', kind: 'manual', method: 'manual', title: 'Trocar o cabo', why: 'Link caiu.' }
] };
const labWin = (opts) => ({ status: 'completed', baseline: 100, arms: [{ knob: opts.onlyKnobs[0], verdict: 'melhorou', compositeDelta: 4.2, results: { single: { verdict: 'melhorou', confidence: 'alta', deltaPct: 4.2 } } }], combos: [], combination: null });

test('propostas: os itens do plano (sem os manuais) com a evidência; o plano repetido não grava de novo', () => {
  const t = setup({ permission: 'observar' });
  assert.equal(t.cortex.observePlan(PLAN), true);
  assert.equal(t.cortex.observePlan(PLAN), false);
  t.cortex.observeEvent({ kind: 'lentidao', at: T0 - DAY, data: { kind: 'cpu', start: T0 - DAY - 12 * MIN, end: T0 - DAY, peak: 97, minutes: 12, culprit: 'chrome' } });
  t.cortex.observeDeep(REPORT(T0 - DAY), 'pessoa');
  const p = t.cortex.proposals();
  assert.deepEqual(p.items.map((i) => i.id), ['energia-laboratorio', 'inicio-chrome']);
  const start = p.items.find((i) => i.id === 'inicio-chrome');
  assert.ok(start.evidence.some((e) => /programas demais/.test(e)), 'achado da verificação completa');
  assert.ok(start.evidence.some((e) => /chrome esteve em 1 lentidão guardada/.test(e)), 'quem mais atrapalha');
  const lab = p.items.find((i) => i.id === 'energia-laboratorio');
  assert.equal(lab.testable, true);
  assert.equal(lab.willTest, false, 'em "observar" o Cortex não testa');
  assert.equal(start.testable, false);
});

test('propostas: no profundo e com "sozinho", o Cortex prova os ajustes de risco baixo do plano no lab (só o ajuste, sem adotar), um por tique, 1 vez em 30 dias', async () => {
  const t = setup({ labReturn: labWin });
  t.cortex.observeDeep(REPORT(T0 - 2 * 60 * MIN), 'pessoa'); // sem a análise profunda no caminho
  t.cortex.observePlan(PLAN);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 0, 'no leve, nada');
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 1);
  const opts = t.env.lab[0];
  assert.deepEqual(opts.onlyKnobs, ['perfepp']);
  assert.equal(opts.allowRisk, 'baixo');
  assert.equal(opts.combos, 0);
  assert.equal(opts.maxArms, 1);
  assert.ok(!opts.autonomy || opts.autonomy === 'assistido', 'nunca adota sozinho');
  await t.cortex.tick();
  assert.deepEqual(t.env.lab.map((o) => o.onlyKnobs[0]), ['perfepp', 'minstate'], 'boostmode é moderado: fica de fora');
  await t.cortex.tick(); await t.cortex.tick();
  assert.equal(t.env.lab.length, 2, 'cada ajuste uma vez (e o orçamento do dia)');
  assert.equal(t.cortex.stats().ativosHoje, 2);
  const p = t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio');
  assert.equal(p.status, 'provada');
  assert.ok(p.evidence.some((e) => /Testei “Preferência de desempenho energético \(EPP\)” com o PC parado: melhorou \(\+4,2%\)/.test(e)));
  // O teste vai para o Diário (evento 'lab' emitido para a tela) e alimenta o mapa (ajuste → teste).
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.lab && e.payload.lab.proposta === 'energia-laboratorio'));
  assert.ok(t.memory.list('relacao', { limit: 100 }).some((r) => r.data.edgeId === 'ajuste:perfepp>bench:single' && r.data.kind === 'experimento-a-favor'));
  // Aplicar continua sendo da pessoa: depois do opt:run, a proposta aparece como aplicada.
  t.cortex.observeOptimization({ status: 'completed', id: 'opt-1', records: [{ stepId: 'energia-laboratorio', title: 'Lab', undone: false }] });
  assert.equal(t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio').status, 'aplicada');
  assert.equal(t.cortex.observeOptimization({ status: 'completed', comparison: { single: { verdict: 'melhorou', deltaPct: 3.33 } }, undone: [] }, 'reinicio'), true);
  assert.equal(t.memory.events({ kind: 'otimizacao-reinicio' })[0].data.comparison.single.deltaPct, 3.3);
});

test('propostas com "pedir": pede antes; "observar" nunca chama o lab; a pessoa voltando corta (sem gastar o orçamento)', async () => {
  const ask = setup({ permission: 'pedir', labReturn: labWin });
  ask.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  ask.cortex.observePlan(PLAN);
  await goDeep(ask);
  await ask.cortex.tick();
  assert.equal(ask.env.lab.length, 0);
  const pedido = ask.cortex.toolAsk();
  assert.equal(pedido.action.type, 'proposta');
  assert.match(pedido.text, /plano de otimização/);
  ask.cortex.answerTool(pedido.id, true);
  await ask.cortex.tick();
  assert.deepEqual(ask.env.lab.map((o) => o.onlyKnobs[0]), ['perfepp']);

  const obs = setup({ permission: 'observar', labReturn: labWin });
  obs.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  obs.cortex.observePlan(PLAN);
  await goDeep(obs); await obs.cortex.tick(); await obs.cortex.tick();
  assert.equal(obs.env.lab.length, 0);

  let cut = null;
  cut = setup({ labReturn: async () => { cut.env.idle = 2; await cut.cortex.checkRhythm(); return { status: 'cancelled', baseline: 100, arms: [] }; } });
  cut.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  cut.cortex.observePlan(PLAN);
  await goDeep(cut); await cut.cortex.tick();
  assert.equal(cut.env.lab.length, 1);
  assert.equal(cut.cortex.stats().ativosHoje, 0);
  assert.equal(cut.memory.list('proposta', { limit: 10 }).length, 0, 'interrompido não vira prova');
});

/* ---------- rodada de correção (revisão da fusão) ---------- */

/** Verificação do Cortex que só termina quando é cortada (espera a condição, sem tempo fixo). */
const untilCut = (before) => (env) => new Promise((resolve) => { env.onDeepCancel = () => resolve({ cancelled: true }); before(env); });
const pauses = (memory) => memory.list('pensamento', { limit: 100 }).filter((r) => r.inv == null && r.data.step && r.data.step.type === 'pausa');

test('I-1: a verificação do Cortex para se o PC for para a bateria no meio: pausa narrada, registro e espera', { timeout: 20000 }, async () => {
  const t = setup({ deepRun: untilCut((env) => { env.battery = true; }), extra: { watchMs: 5 } });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepCancels, 1);
  assert.equal(t.memory.events({ kind: 'analise-profunda' }).length, 0);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  const p = pauses(t.memory);
  assert.equal(p.length, 1);
  assert.equal(p[0].data.step.motivo, 'bateria');
  assert.match(p[0].data.text, /^Pausei a verificação completa: o PC foi para a bateria/);
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.pausa && e.payload.pausa.motivo === 'bateria'));
  assert.ok(t.env.logs.some((l) => l.source === 'cortex' && /Pausei a verificação completa/.test(l.message)));
});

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

test('R2-1: placa AMD com ponto quente a 102 °C e núcleo a 80 °C não corta (ponto quente alto é normal)', { timeout: 20000 }, async () => {
  const h = Skills.heatOf({ devices: [{ type: 'GpuAmd', sensors: [{ name: 'GPU Core', type: 'Temperature', value: 80 }, { name: 'GPU Hot Spot', type: 'Temperature', value: 102 }, { name: 'GPU Memory', type: 'Temperature', value: 90 }] }] });
  assert.equal(h.gpu, 80, 'só o núcleo');
  assert.equal(h.gpuHot, 102, 'ponto quente e memória à parte');
  const r = await heatRun(() => ({ ...heat({})(), gpu: h.gpu, gpuHot: h.gpuHot }));
  assert.equal(r.cut, false);
  assert.equal(r.saved, 1);
});

test('R2-1: núcleo da placa de vídeo: 94 °C não corta; 95 °C por 15 s corta, narrado sem soar como defeito', { timeout: 20000 }, async () => {
  assert.equal((await heatRun(heat({ gpu: 94 }))).cut, false);
  const r = await heatRun(heat({ gpu: 95 }));
  assert.equal(r.cut, true);
  assert.equal(r.pause.data.step.motivo, 'quente');
  assert.match(r.pause.data.text, /^Parei a verificação completa por precaução: a placa de vídeo ficou em 95 °C por mais de 15 s/);
  assert.doesNotMatch(r.pause.data.text, NOT_DEFECT);
});

test('R2-1: ponto quente ou junção de memória da placa de vídeo: 109 °C não corta; 110 °C corta', { timeout: 20000 }, async () => {
  assert.equal((await heatRun(heat({ gpuHot: 109 }))).cut, false);
  const r = await heatRun(heat({ gpuHot: 110 }));
  assert.equal(r.cut, true);
  assert.match(r.pause.data.text, /o ponto mais quente da placa de vídeo ficou em 110 °C/);
});

test('R2-1: processador no Tj máx. do modelo é normal; corta só acima (Ryzen 7000/9000: 95; Intel 13ª/14ª: 100; sem saber: 100)', { timeout: 30000 }, async () => {
  assert.equal(Skills.cpuTjMax(RYZEN), 95);
  assert.equal(Skills.cpuTjMax('AMD Ryzen 7 9700X 8-Core Processor'), 95);
  assert.equal(Skills.cpuTjMax(INTEL), 100);
  assert.equal(Skills.cpuTjMax('Intel(R) Core(TM) i7-14700K'), 100);
  assert.equal(Skills.cpuTjMax('Intel(R) Core(TM) i5-9400F CPU @ 2.90GHz'), null);
  assert.equal((await heatRun(heat({ cpu: 95 }))).cut, false, 'Ryzen 7950X a 95 °C: no limite, normal');
  const r = await heatRun(heat({ cpu: 96 }));
  assert.equal(r.cut, true);
  assert.match(r.pause.data.text, /o processador ficou em 96 °C por mais de 15 s, acima do limite de trabalho dele \(95 °C\)/);
  assert.doesNotMatch(r.pause.data.text, NOT_DEFECT);
  assert.equal((await heatRun(heat({ cpu: 100, cpuModel: INTEL }))).cut, false);
  assert.equal((await heatRun(heat({ cpu: 101, cpuModel: INTEL }))).cut, true);
  assert.equal((await heatRun(heat({ cpu: 100, cpuModel: 'Processador desconhecido' }))).cut, false, 'sem saber o modelo: 100 °C');
  assert.equal((await heatRun(heat({ cpu: 101, cpuModel: 'Processador desconhecido' }))).cut, true);
});

test('R2-1: Tj máx. informado pelo sensor vale no lugar da tabela', { timeout: 20000 }, async () => {
  assert.equal((await heatRun(heat({ cpu: 90, cpuTjMax: 90 }))).cut, false);
  assert.equal((await heatRun(heat({ cpu: 91, cpuTjMax: 90 }))).cut, true);
  assert.deepEqual(Skills.heatOf({ devices: [
    { type: 'Cpu', sensors: [{ name: 'CPU Package', type: 'Temperature', value: 88 }, { name: 'Tj Max', type: 'Temperature', value: 100 }, { name: 'Distance to TjMax', type: 'Temperature', value: 12 }, { name: 'Core #1', type: 'Clock', value: 4000 }, { name: 'Core #2', type: 'Clock', value: 4200 }, { name: 'Bus Speed', type: 'Clock', value: 100 }] },
    { type: 'GpuNvidia', sensors: [{ name: 'GPU Core', type: 'Temperature', value: 70 }, { name: 'GPU Hot Spot', type: 'Temperature', value: 81 }, { name: 'GPU Memory Junction', type: 'Temperature', value: 96 }] }
  ] }), { cpu: 88, cpuTjMax: 100, cpuClock: 4100, gpu: 70, gpuHot: 96 });
});

test('R2-1: no Tj máx. com o clock bem abaixo da base (emergência de calor) corta; com o clock normal, não', { timeout: 20000 }, async () => {
  const r = await heatRun(heat({ cpu: 95, cpuClock: 1500, baseMHz: 4500 }));
  assert.equal(r.cut, true);
  assert.match(r.pause.data.text, /o processador ficou no limite de temperatura dele \(95 °C\) e baixou o clock para 1500 MHz por mais de 15 s/);
  assert.equal((await heatRun(heat({ cpu: 95, cpuClock: 4800, baseMHz: 4500 }))).cut, false);
  assert.equal((await heatRun(heat({ cpu: 95, cpuClock: 3000, baseMHz: 4500 }))).cut, false, 'abaixo da base, mas não muito: não é emergência');
});

test('R2-1: o calor precisa durar 15 s: um pico, ou 10 s quente, não corta', { timeout: 20000 }, async () => {
  assert.equal((await heatRun((n) => heat({ gpu: n === 1 ? 99 : 70 })())).cut, false, 'um pico');
  assert.equal((await heatRun((n) => heat({ gpu: n >= 1 && n <= 3 ? 99 : 70 })())).cut, false, '3 leituras = 10 s');
  const r = await heatRun((n) => heat({ gpu: n >= 1 && n <= 4 ? 99 : 70 })());
  assert.equal(r.cut, true, '4 leituras seguidas = 15 s');
});

test('R2-1: sem os sensores, o sample() com o mesmo limite (100 °C sem saber o modelo) e os mesmos 15 s', { timeout: 20000 }, async () => {
  const clock = { t: T0 };
  const t = setup({ clock, deepRun: untilCut((env) => { env.tempC = 101; }), extra: (env) => ({ watchMs: 1, sample: async () => { clock.t += 5000; return { tempC: env.tempC, onBattery: env.battery }; } }) });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(pauses(t.memory)[0].data.step.motivo, 'quente');
  const seen = { n: 0 };
  const cool = setup({ clock: { t: T0 }, deepRun: afterChecks(6, seen), extra: { watchMs: 1, sample: async () => { seen.n += 1; return { tempC: 100, onBattery: false }; } } });
  await goDeep(cool);
  await cool.cortex.tick();
  assert.equal(cool.env.deepCancels, 0);
});

test('I-1: outro programa ocupando o PC corta; a própria verificação (análise rodando) não conta como ocupado', { timeout: 20000 }, async () => {
  let checks = 0;
  const t = setup({
    deepRun: untilCut((env) => { env.ownDeep = true; }),
    extra: (env) => ({ watchMs: 5, busy: (opts) => Boolean((env.ownDeep && !(opts && opts.ignoreDeep)) || env.other),
      sample: async () => { checks += 1; if (checks === 4) env.other = true; return { tempC: env.tempC, onBattery: env.battery }; } })
  });
  await goDeep(t);
  await t.cortex.tick();
  assert.ok(checks >= 4, 'olhou algumas vezes antes de cortar');
  assert.equal(t.env.deepCancels, 1);
  assert.equal(pauses(t.memory)[0].data.step.motivo, 'ocupado');
  const { createBusy } = require('../electron/cortex-host.cjs');
  const busy = createBusy({ labRunning: () => false, optRunning: () => false, benchActive: () => false, deepRunning: () => true, rebootActive: async () => false });
  assert.equal(await busy(), true);
  assert.equal(await busy({ ignoreDeep: true }), false);
});

test('I-1: a pessoa voltando também fica registrada como pausa', { timeout: 20000 }, async () => {
  let t = null;
  t = setup({ deepRun: untilCut(() => { t.env.idle = 2; t.cortex.checkRhythm(); }), extra: { watchMs: 5 } });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(pauses(t.memory)[0].data.step.motivo, 'voltou');
});

test('I-2: teste de proposta cortado pode ser tentado de novo no mesmo dia', async () => {
  let t = null;
  t = setup({ labReturn: async () => { t.env.idle = 2; await t.cortex.checkRhythm(); return { status: 'cancelled', baseline: 100, arms: [] }; } });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  for (let i = 0; i < 8; i++) { await goDeep(t); await t.cortex.tick(); }
  assert.equal(t.env.lab.length, 8);
  assert.equal(t.cortex.stats().ativosHoje, 0, 'cortado não gasta o orçamento (a regra das investigações)');
});

test('I-2/m-3: com "pedir", um teste cortado não gasta a autorização', async () => {
  let t = null; let cut = true;
  t = setup({ permission: 'pedir', labReturn: async (opts) => { if (cut) { cut = false; t.env.idle = 2; await t.cortex.checkRhythm(); return { status: 'cancelled', baseline: 100, arms: [] }; } return labWin(opts); } });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick();
  t.cortex.answerTool(t.cortex.toolAsk().id, true);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'rodou e foi cortado');
  await goDeep(t); await t.cortex.tick();
  assert.equal(t.env.lab.length, 2, 'roda de novo sem pedir outra vez');
  assert.equal(t.cortex.toolAsk(), null);
});

test('I-3: volta que falhou no teste de proposta fica no registro e no cartão; nunca "provada"', async () => {
  const t = setup({ labReturn: (opts) => ({ ...labWin(opts), restoreFailed: true }) });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick();
  const rec = t.memory.list('proposta', { limit: 10 })[0];
  assert.equal(rec.data.restoreFailed, true);
  const item = t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio');
  assert.equal(item.status, 'volta-falhou');
  assert.equal(item.restoreFailed, true);
  assert.ok(item.evidence.some((e) => /não consegui voltar ao original/.test(e)));
  assert.ok(!item.evidence.some((e) => /Voltou ao original/.test(e)));
  // Lab que parou antes de medir mas não conseguiu voltar: também fica registrado.
  const early = setup({ labReturn: () => ({ status: 'aborted', guard: 'quente', baseline: null, arms: [], restoreFailed: true }) });
  early.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  early.cortex.observePlan(PLAN);
  await goDeep(early); await early.cortex.tick();
  assert.equal(early.memory.list('proposta', { limit: 10 })[0].data.restoreFailed, true);
});

test('m-2: "provada" só se nenhum ajuste testado piorou, e diz quais ganharam e quantos não testei', async () => {
  const verdicts = { perfepp: 'melhorou', minstate: 'piorou' };
  const lab = (opts) => { const k = opts.onlyKnobs[0]; return { status: 'completed', baseline: 100, arms: [{ knob: k, verdict: verdicts[k], compositeDelta: verdicts[k] === 'melhorou' ? 4 : -3, results: { single: { verdict: verdicts[k], confidence: 'alta' } } }] }; };
  const t = setup({ labReturn: lab });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick(); await t.cortex.tick();
  assert.equal(t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio').status, 'misto');
  verdicts.minstate = 'sem-diferenca';
  const u = setup({ labReturn: lab });
  u.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  u.cortex.observePlan(PLAN);
  await goDeep(u); await u.cortex.tick(); await u.cortex.tick();
  const item = u.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio');
  assert.equal(item.status, 'provada');
  assert.deepEqual(item.proved, ['Preferência de desempenho energético (EPP)']);
  assert.equal(item.untested, 1, 'o boostmode (moderado) eu não testo');
});

test('m-3: um pedido aberto por tipo (a verificação não bloqueia as propostas) e pedido sem resposta vence em 3 dias', async () => {
  const t = setup({ permission: 'pedir', labReturn: labWin });
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick();
  const kinds = () => t.memory.list('pedido', { limit: 100 }).filter((r) => r.ref == null).map((r) => r.data.action.type);
  assert.deepEqual(kinds(), ['analise', 'proposta']);
  assert.equal(t.cortex.toolAsk().action.type, 'analise', 'a página mostra um de cada vez, o mais antigo');
  t.clock.t += 3 * DAY + MIN;
  assert.equal(t.cortex.toolAsk(), null, 'venceu');
  assert.equal(t.cortex.answerTool(t.memory.list('pedido', { limit: 100 })[0].id, true).ok, false);
  await goDeep(t); await t.cortex.tick();
  assert.deepEqual(kinds(), ['analise', 'proposta', 'analise', 'proposta'], 'pode pedir de novo');
});

test('m-4: PC ocupado entre as travas e o começo, ou análise da pessoa já rodando: não perde o dia', async () => {
  const race = setup({ extra: (env) => ({ sample: async () => { env.busy = true; return { tempC: 50, onBattery: false }; } }) });
  await goDeep(race); await race.cortex.tick();
  assert.equal(race.env.deepRuns, 0);
  assert.equal(race.memory.getMeta('cortex.analise.dia'), null);
  const clash = setup({ deepRun: async () => { throw new Error('A análise profunda já está rodando.'); } });
  await goDeep(clash); await clash.cortex.tick();
  assert.equal(clash.env.deepRuns, 1);
  assert.notEqual(clash.memory.getMeta('cortex.analise.dia'), '2026-11-24', 'o dia não fica marcado');
});

test('m-10: sem a janela do app (a carga da placa de vídeo é desenhada nela), o Cortex não roda a verificação', async () => {
  const t = setup({ extra: { deepReady: () => false } });
  await goDeep(t); await t.cortex.tick();
  assert.equal(t.env.deepRuns, 0);
  assert.equal(t.memory.getMeta('cortex.analise.dia'), null);
});

test('m-5: rotina e vistas leem a memória agregada em blocos de 15 min (SQL), não 40 mil minutos na thread principal', async () => {
  const t = setup({ permission: 'observar' });
  const at = T0;
  for (let w = 1; w <= 3; w++) for (let h = 0; h < 24; h++) for (let m = 0; m < 10; m++) t.cortex.observeMinute(minute(at - w * 7 * DAY + (h - 15) * 60 * MIN + m * MIN, { cpu: h === 15 ? 90 : 20 }));
  t.cortex.observeEvent({ kind: 'lentidao', at: at - DAY, data: { kind: 'cpu', start: at - DAY - 12 * MIN, end: at - DAY, peak: 97, minutes: 12, culprit: 'chrome' } });
  // Os blocos do SQL batem com os mesmos minutos agrupados em JS.
  const fromSql = t.memory.minuteBuckets({ from: at - 28 * DAY, to: at });
  const fromJs = Skills.bucketsOf(t.memory.minutes({ from: at - 28 * DAY, to: at, limit: 100000 }));
  assert.deepEqual(fromSql, fromJs);
  const limits = [];
  const original = t.memory.minutes;
  t.memory.minutes = (q = {}) => { limits.push(q.limit); return original(q); };
  try {
    const v = t.cortex.views();
    assert.ok(v.habit.cpu.coverage > 0);
    const out = await t.cortex._act({ type: 'lembrar', target: 'rotina' }, { symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: at - 10 * MIN, to: at } } });
    assert.equal(out.observed, 'presente');
  } finally { t.memory.minutes = original; }
  assert.ok(Math.max(...limits) <= 2000, `leu até ${Math.max(...limits)} minutos de uma vez`);
});

test('m-11: o plano guardado para sempre não leva o nome do jogo, do executável nem da placa de rede', () => {
  const ev = Skills.planEvent({ game: { name: 'Aurora Drift', exeName: 'AuroraDrift.exe' }, steps: [
    { id: 'jogo-prioridade', category: 'jogo', method: 'aplicar', title: 'Aurora Drift: prioridade alta no processador', why: 'O AuroraDrift.exe passa a abrir com prioridade alta.' },
    { id: 'jogo-qos', category: 'rede', method: 'aplicar', title: 'Aurora Drift: pacotes do jogo com prioridade', why: 'Marca o tráfego do AuroraDrift.exe como tempo real.' },
    { id: 'rede-1234-eee', category: 'rede', method: 'aplicar', title: 'Wi-Fi: Economia de energia', why: 'Cochilos sobem o ping. Placa: Intel(R) Wi-Fi 6 AX201 160MHz.' }
  ] });
  const text = JSON.stringify(ev);
  for (const name of ['Aurora', 'AuroraDrift', 'Intel(R)', 'AX201']) assert.ok(!text.includes(name), name);
  assert.equal(ev.steps[0].title, 'O seu jogo: prioridade alta no processador');
  assert.equal(ev.steps[0].why, 'O executável do jogo passa a abrir com prioridade alta.');
  assert.equal(ev.steps[1].why, 'Marca o tráfego do executável do jogo como tempo real.');
  assert.equal(ev.steps[2].why, 'Cochilos sobem o ping.');
});

test('m-11 (ressalva): o nome do jogo só sai como palavra inteira; nome curto ou comum só sai do começo do título', () => {
  const plan = (game, steps) => Skills.planEvent({ game, steps: steps.map((x, i) => ({ id: `p${i}`, method: 'aplicar', ...x })) });
  const doom = plan({ name: 'Doom', exeName: 'DOOMx64.exe' }, [{ title: 'Doom: prioridade alta', why: 'O DOOMx64.exe abre antes. Doomsday continua; Doom fica na frente.' }]);
  assert.equal(doom.steps[0].title, 'O seu jogo: prioridade alta');
  assert.equal(doom.steps[0].why, 'O executável do jogo abre antes. Doomsday continua; o seu jogo fica na frente.', 'Doomsday não é o jogo');
  const rede = plan({ name: 'Rede', exeName: 'rede.exe' }, [{ title: 'Rede: pacotes do jogo com prioridade', why: 'Rede cabeada ou Wi-Fi: o executável rede.exe ganha prioridade.' }]);
  assert.equal(rede.steps[0].title, 'O seu jogo: pacotes do jogo com prioridade');
  assert.equal(rede.steps[0].why, 'Rede cabeada ou Wi-Fi: o executável executável do jogo ganha prioridade.', 'nome comum fica no meio do texto; o .exe sai');
  const ego = plan({ name: 'Ego', exeName: null }, [{ title: 'Ego: prioridade', why: 'Desligar o Egoísmo do sistema.' }]);
  assert.equal(ego.steps[0].title, 'O seu jogo: prioridade');
  assert.equal(ego.steps[0].why, 'Desligar o Egoísmo do sistema.', 'nome curto: nada no meio do texto');
});

/* ---------- rodada 3, menores ---------- */

test('r3-1: Ryzen 7000/9000 de notebook (H, HS, HX, U) ficam com 100 °C; os de desktop com 95 °C', () => {
  for (const name of ['AMD Ryzen 7 7840HS w/ Radeon 780M Graphics', 'AMD Ryzen 9 7945HX with Radeon Graphics', 'AMD Ryzen 9 9955HX3D', 'AMD Ryzen 5 7640U', 'AMD Ryzen 7 7735H']) assert.equal(Skills.cpuTjMax(name), null, name);
  for (const name of ['AMD Ryzen 9 7950X 16-Core Processor', 'AMD Ryzen 7 7800X3D 8-Core Processor', 'AMD Ryzen 5 7600 6-Core Processor', 'AMD Ryzen 7 9700X 8-Core Processor']) assert.equal(Skills.cpuTjMax(name), 95, name);
  const cut = (model, cpu) => Skills.heatCut({ cpu, cpuModel: model });
  assert.equal(cut('AMD Ryzen 7 7840HS w/ Radeon 780M Graphics', 98), null, 'notebook a 98 °C: abaixo de 100');
  assert.equal(cut('AMD Ryzen 7 7840HS w/ Radeon 780M Graphics', 101).kind, 'cpu');
  assert.equal(cut('AMD Ryzen 9 7950X 16-Core Processor', 96).kind, 'cpu');
});

test('r3-2: leitura que falhou não zera os 15 s de calor (só uma leitura válida abaixo do limite zera)', { timeout: 20000 }, async () => {
  // quente, sem leitura, quente, sem leitura, quente: 20 s de calor com falhas no meio → corta.
  const gaps = await heatRun((n) => (n % 2 ? null : heat({ gpu: 99 })()));
  assert.equal(gaps.cut, true);
  // quente, leitura válida fria, quente...: o frio zera, nunca chega a 15 s seguidos.
  const cool = await heatRun((n) => heat({ gpu: n % 2 ? 70 : 99 })());
  assert.equal(cool.cut, false);
});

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

test('descobertas: com a IA e o PC parado, a busca roda no máximo 1 vez por dia e guarda as ideias (sem IA, nunca)', async () => {
  const t = discoverySetup();
  await t.cortex.tick();
  assert.equal(t.calls.length, 0, 'no leve, não busca');
  await goDeep(t);
  await t.cortex.tick();
  await new Promise((r) => setImmediate(r));
  assert.equal(t.calls.length, 1);
  assert.ok(t.calls[0].knobs.some((k) => k.id === 'perfcheck' && k.risk === 'baixo'), 'a IA recebe o catálogo deste sistema');
  const d = t.cortex.discoveries();
  assert.equal(d.ativo, true);
  assert.deepEqual(d.items.map((i) => i.key).sort(), ['ajuste:boostmode', 'ajuste:perfcheck', 'ideia:cache de shaders']);
  assert.equal(d.items.find((i) => i.key === 'ideia:cache de shaders').status, 'ideia', 'o que o lab não sabe testar fica para a Forja');
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.descobertas));
  assert.equal(t.memory.list('descoberta', { limit: 5 }).length, 1);
  await t.cortex.tick(); await new Promise((r) => setImmediate(r));
  assert.equal(t.calls.length, 1, 'uma vez por dia');
  t.clock.t += DAY + MIN;
  await goDeep(t);
  // Num tique com teste no lab a busca espera (nada de rede no meio da medição): vem num tique sem teste.
  for (let i = 0; i < 6 && t.calls.length < 2; i++) { await t.cortex.tick(); await new Promise((r) => setImmediate(r)); }
  assert.equal(t.calls.length, 2, 'no dia seguinte, de novo');

  const off = discoverySetup({ ia: false });
  await goDeep(off); await off.cortex.tick(); await off.cortex.tick(); await new Promise((r) => setImmediate(r));
  assert.equal(off.calls.length, 0);
  assert.equal(off.cortex.discoveries().ativo, false);
});

test('descobertas: o ajuste achado entra no lab (só ele, volta ao original); o arriscado só com o ponto de restauração criado com a pessoa', async () => {
  const t = discoverySetup();
  assert.equal(t.cortex.setSettings({ permission: 'sozinho' }).ok, true);
  assert.equal(t.cortex.settings().maxRisk, 'alto', 'com a IA o modo extremo já vem ligado');
  t.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(t);
  await t.cortex.tick();
  assert.deepEqual(t.env.lab.map((o) => [o.onlyKnobs.join(), o.allowRisk, o.requireRestorePoint]), [['perfcheck', 'baixo', false]]);
  assert.equal(t.cortex.discoveries().items.find((i) => i.key === 'ajuste:perfcheck').status, 'testado');
  const rec = t.memory.list('proposta', { limit: 5 })[0];
  assert.deepEqual([rec.data.origem, rec.data.fonte, rec.data.stepId], ['descoberta', 'https://superuser.com/q/111', 'descoberta:ajuste:perfcheck']);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'boostmode é moderado: sem ponto de restauração, não testa');
  assert.equal(t.cortex.discoveries().items.find((i) => i.key === 'ajuste:boostmode').status, 'na-fila');
  // A pessoa ligou o modo extremo na tela: o ponto é criado com ela ali e vale por 24 h.
  assert.equal((await t.cortex.armExtremo()).ok, true);
  t.clock.t += MIN;
  await goDeep(t); await t.cortex.tick();
  assert.deepEqual(t.env.lab.map((o) => o.onlyKnobs[0]), ['perfcheck', 'boostmode']);
  const risky = t.env.lab[1];
  assert.deepEqual([risky.allowRisk, risky.requireRestorePoint, Boolean(risky.restorePoint)], ['alto', true, true]);
});

test('modo extremo "sozinho": rodada de vários ajustes com combinações; a combinação confirmada fica e vai para o Diário', async () => {
  const PLAN_X = { steps: [{ id: 'energia-x', category: 'energia', kind: 'lab', method: 'medir', risk: 'alto', title: 'Lab', why: 'x', knobs: ['perfepp', 'minstate', 'boostmode', 'idledisable', 'mincores'] }] };
  const adopted = (opts) => ({ ...labWin(opts), autonomy: opts.autonomy, combination: { knobs: ['perfepp=2', 'boostmode=2'], verdict: 'melhorou', compositeDelta: 5.5, replicates: 5 },
    adopted: opts.autonomy === 'autonomo' ? { name: 'Nexo — Ajustado', guid: 'g-1', before: { guid: 'g-0', name: 'Equilibrado' } } : null });
  const t = discoverySetup({ labReturn: adopted });
  assert.equal(t.cortex.setSettings({ permission: 'sozinho' }).ok, true);
  t.cortex.observePlan(PLAN_X);
  assert.equal((await t.cortex.armExtremo()).ok, true);
  t.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(t); await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'uma rodada só');
  const r = t.env.lab[0];
  assert.deepEqual(r.onlyKnobs, ['perfepp', 'minstate', 'boostmode', 'idledisable', 'mincores', 'perfcheck'], 'o plano inteiro (até o alto) e depois a descoberta');
  assert.deepEqual([r.maxArms, r.combos, r.autonomy, r.allowRisk, r.requireRestorePoint], [6, 3, 'autonomo', 'alto', true]);
  const kept = t.env.emits.find((e) => e.payload && e.payload.lab && e.payload.lab.adotado);
  assert.deepEqual(kept.payload.lab.adotado, { name: 'Nexo — Ajustado', guid: 'g-1', before: { guid: 'g-0', name: 'Equilibrado' }, registry: [] });
  assert.equal(kept.payload.lab.compositeDelta, 5.5);
  assert.equal(t.memory.list('proposta', { limit: 20 }).length, 6, 'cada ajuste da rodada fica registrado (não repete por 30 dias)');
  assert.ok(t.memory.list('proposta', { limit: 20 }).every((p) => p.data.extremo === true));

  // "Só quando eu apertar": nada de rodada, nada mantido, e o arriscado espera o botão.
  const btn = discoverySetup({ labReturn: adopted });
  assert.equal(btn.cortex.setSettings({ permission: 'sozinho', extremo: { on: true, modo: 'botao' } }).ok, true);
  btn.cortex.observePlan(PLAN_X);
  assert.equal((await btn.cortex.armExtremo()).ok, true);
  await goDeep(btn); await btn.cortex.tick();
  assert.deepEqual(btn.env.lab.map((o) => [o.onlyKnobs.join(), o.autonomy, o.allowRisk]), [['perfepp', 'assistido', 'baixo']]);
  assert.ok(!btn.env.emits.some((e) => e.payload && e.payload.lab && e.payload.lab.adotado));
});

test('descobertas com "pedir": o pedido conta que a dica veio da internet; "observar" mostra e não testa', async () => {
  const ask = discoverySetup();
  assert.equal(ask.cortex.setSettings({ permission: 'pedir' }).ok, true);
  ask.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(ask); await ask.cortex.tick();
  assert.equal(ask.env.lab.length, 0);
  assert.match(ask.cortex.toolAsk().text, /Achei na internet uma dica para este PC \(“Checar o desempenho mais vezes”\)/);

  const obs = discoverySetup();
  assert.equal(obs.cortex.setSettings({ permission: 'observar' }).ok, true);
  obs.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(obs); await obs.cortex.tick(); await obs.cortex.tick();
  assert.equal(obs.env.lab.length, 0);
  assert.equal(obs.cortex.discoveries().items.find((i) => i.key === 'ajuste:perfcheck').status, 'observando');
});
