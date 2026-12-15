'use strict';
// Cortex no processo principal (src/cortex/cortex.cjs): memória de verdade numa pasta temporária, ritmo de verdade,
// e lab/benchmark/ociosidade/primeiro plano falsos. O node:sqlite ainda avisa "experimental" no Node 22: só esse aviso
// é silenciado.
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

function setup({ dir = tmp(), clock = { t: T0 }, memory, labReturn, platform = 'win32', restorePoint, isGame, iaConnected } = {}) {
  const opened = memory || createMemory({ dir, now: () => clock.t });
  const env = { idle: 0, game: false, battery: false, busy: false, bench: [], lab: [], cancels: 0, logs: [], emits: [], gameCalls: 0, onBench: null, score: () => 100,
    tempC: 50, points: 0, point: { ok: true, created: true, note: 'criado' } };
  const cortex = Cortex.createCortex({
    memory: opened,
    platform,
    isGame,
    iaConnected,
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

test('minuto e lentidão entram na memória eterna', async () => {
  const t = setup();
  t.cortex.observeMinute({ t: T0 - MIN, cpu: 42, mem: 50, disk: 3, gpu: 7, temp: 51, cpuTemp: 60, clock: 3900, clockRatio: 0.97, culprit: 'chrome' });
  t.cortex.observeEvent(lentidao(T0));
  const rows = t.memory.minutes({ from: T0 - 2 * MIN, to: T0 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cpu, 42);
  assert.equal(rows[0].culprit, 'chrome');
  const evs = t.memory.events({ kind: 'lentidao' });
  assert.equal(evs.length, 1);
  assert.equal(evs[0].data.kind, 'cpu');
  // O tique abre a investigação de "cpu" com a lentidão.
  await t.cortex.tick();
  const list = t.cortex.list({ limit: 10 });
  assert.equal(list.length, 1);
  assert.equal(list[0].symptom, 'cpu');
  assert.ok(t.env.emits.some((e) => e.channel === 'cortex:update'), 'avisou a tela');
});

test('sintoma de cada lentidão: cpu, memória, calor e queda de clock', () => {
  assert.equal(Cortex.symptomOfEpisode({ kind: 'cpu' }), 'cpu');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'memory' }), 'mem');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'thermal' }), 'temp');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'throttle' }), 'clock_queda');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'outra-coisa' }), null);
});

test('achados de sessão: gargalo vira sintoma; limite de quadros e equilibrado não abrem nada', () => {
  const of = (verdict, findings = []) => Cortex.symptomsOfSession({ bottleneck: { verdict }, findings });
  // GPU no limite com desempenho real é o caso normal num jogo (como limite de quadros e equilibrado): não abre nada.
  assert.deepEqual(of('gpu'), []);
  assert.deepEqual(of('gpu', [{ id: 'fps-stutter' }]), ['travadas']);
  assert.deepEqual(of('gpu-energia'), ['gpu']);
  assert.deepEqual(of('gpu-calor'), ['temp']);
  assert.deepEqual(of('cpu-calor'), ['temp']);
  assert.deepEqual(of('cpu-thread'), ['cpu']);
  assert.deepEqual(of('cpu-total'), ['cpu']);
  assert.deepEqual(of('memoria'), ['mem']);
  assert.deepEqual(of('limite-de-quadros'), []);
  assert.deepEqual(of('equilibrado'), []);
  assert.deepEqual(of('equilibrado', [{ id: 'fps-stutter' }]), ['travadas']);
  assert.deepEqual(of(null), []);
});

test('sessão com achado cpu-thread abre investigação de cpu; sessão equilibrada não abre', async () => {
  const t = setup();
  const meta = { startedAt: T0 - 30 * MIN, endedAt: T0 };
  t.cortex.observeSession({ id: 's-eq', summary: { meta, bottleneck: { verdict: 'equilibrado' }, findings: [] }, samples: [{ t: T0 - MIN, cpu: 30 }] });
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0);
  t.cortex.observeSession({ id: 's-cpu', summary: { meta, bottleneck: { verdict: 'cpu-thread' }, findings: [] }, samples: [{ t: T0 - MIN, cpu: 30, maxCore: 99 }] });
  await t.cortex.tick();
  const list = t.cortex.list({ limit: 10 });
  assert.equal(list.length, 1);
  assert.equal(list[0].symptom, 'cpu');
  assert.equal(t.memory.events({ kind: 'sessao' }).length, 2);
});

test('evento do lab não abre investigação: cada braço medido vira evento do mapa', async () => {
  const t = setup();
  const arm = { key: 'minstate=100', knob: 'minstate', value: 100, benches: ['burst', 'latency'], verdict: 'melhorou',
    results: { burst: { verdict: 'melhorou', confidence: 'alta' }, latency: { verdict: 'sem-diferenca', confidence: 'media' } } };
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'completed', arms: [arm] } });
  await t.cortex.tick();
  assert.equal(t.memory.list('investigacao', { limit: 10 }).length, 0);
  const rel = t.memory.list('relacao', { limit: 10 }).map((r) => r.data);
  assert.ok(rel.some((e) => e.edgeId === 'ajuste:minstate>bench:burst' && e.kind === 'experimento-a-favor'), JSON.stringify(rel));
  assert.ok(rel.some((e) => e.edgeId === 'ajuste:minstate>bench:latency' && e.kind === 'experimento-contra'), JSON.stringify(rel));
});

test('permissão: o padrão é observar; "sozinho" sem frase vale com teto baixo; subir o teto (modo extremo) exige a frase', () => {
  const t = setup();
  assert.deepEqual(t.cortex.settings(), { permission: 'observar', maxRisk: 'baixo', chosen: false, recommended: 'observar', emUso: false, extremo: { on: false, modo: 'botao' }, semInterrupcoes: { on: false, desde: null, ultimo: null } });
  // Ligar os testes sozinho é um clique explícito da pessoa: sem frase, e sempre no risco baixo.
  const auto = t.cortex.setSettings({ permission: 'sozinho', maxRisk: 'alto' });
  assert.equal(auto.ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().maxRisk, t.cortex.settings().chosen], ['sozinho', 'baixo', true]);
  // "Pedir" com risco acima do baixo (o patch antigo, que agora liga o modo extremo): a frase continua obrigatória.
  const refused = t.cortex.setSettings({ permission: 'pedir', maxRisk: 'alto' });
  assert.equal(refused.ok, false);
  assert.equal(t.cortex.settings().permission, 'sozinho');
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'alto', consent: 'entendo' }).ok, false);
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' }).ok, true);
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().maxRisk, t.cortex.settings().extremo.on], ['pedir', 'alto', true]);
  // Baixar o teto não pede frase; voltar a subir pede.
  assert.equal(t.cortex.setSettings({ maxRisk: 'baixo' }).ok, true);
  assert.equal(t.cortex.setSettings({ maxRisk: 'moderado' }).ok, false);
  assert.equal(t.cortex.setSettings({ permission: 'observar' }).ok, true);
  // Configuração guardada como registro eterno e no meta, com chosen.
  const meta = JSON.parse(t.memory.getMeta('cortex.config'));
  assert.equal(meta.permission, 'observar');
  assert.equal(meta.chosen, true);
  assert.ok(t.memory.list('ajuste', { limit: 20 }).every((r) => r.data.config.chosen === true));
  // Um Cortex novo com a mesma memória lembra a escolha.
  const again = setup({ memory: { ok: true, memory: t.memory } });
  assert.equal(again.cortex.settings().permission, 'observar');
  assert.equal(again.cortex.settings().chosen, true);
});

test('Sem interrupções (fatia 4): chave só da pessoa, fora da permissão; lembra o último período e sobrevive a reiniciar', () => {
  const t = setup();
  const on = t.cortex.setSettings({ semInterrupcoes: true });
  assert.equal(on.ok, true);
  const s = t.cortex.settings();
  assert.deepEqual([s.semInterrupcoes.on, s.semInterrupcoes.desde, s.chosen, s.permission], [true, T0, false, 'observar'], 'ligar não conta como escolher a permissão');
  assert.equal(t.env.emits.some((e) => e.payload && e.payload.settings && e.payload.settings.semInterrupcoes.on === true), true, 'a tela fica sabendo');
  assert.equal(t.memory.list('ajuste', { limit: 10 }).filter((r) => r.data.origem === 'cortex.silencio').length, 1);
  // Repetir o mesmo valor não grava de novo.
  assert.equal(t.cortex.setSettings({ semInterrupcoes: true }).ok, true);
  assert.equal(t.memory.list('ajuste', { limit: 10 }).filter((r) => r.data.origem === 'cortex.silencio').length, 1);
  // Um Cortex novo com a mesma memória continua calado.
  assert.equal(setup({ memory: { ok: true, memory: t.memory }, clock: t.clock }).cortex.settings().semInterrupcoes.on, true);
  t.clock.t = T0 + 90 * MIN;
  assert.equal(t.cortex.setSettings({ semInterrupcoes: false }).ok, true);
  assert.deepEqual(t.cortex.settings().semInterrupcoes, { on: false, desde: null, ultimo: { desde: T0, ate: T0 + 90 * MIN } }, 'o resumo sabe o período em que ficou calado');
  // Junto com a permissão, as duas coisas valem (e aí sim é uma escolha).
  assert.equal(t.cortex.setSettings({ permission: 'pedir', semInterrupcoes: true }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().chosen, t.cortex.settings().semInterrupcoes.on], ['pedir', true, true]);
});

test('flag legada de IA local não muda a permissão nem o recomendado', async () => {
  const dir = tmp();
  const pre = createMemory({ dir, now: () => T0 });
  pre.memory.setMeta('ia-local.aceita', String(T0));
  const t = setup({ memory: pre });
  assert.deepEqual(t.cortex.settings(), { permission: 'observar', maxRisk: 'baixo', chosen: false, recommended: 'observar', emUso: false, extremo: { on: false, modo: 'botao' }, semInterrupcoes: { on: false, desde: null, ultimo: null } });
  assert.equal(t.cortex.setSettings({ permission: 'sozinho' }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().recommended, t.cortex.settings().chosen], ['sozinho', 'observar', true]);
});

test('IA na nuvem conectada: o recomendado é "Testar sozinho" e, sem escolha da pessoa, já é o que vale', () => {
  let conectada = true;
  const t = setup({ iaConnected: () => conectada });
  // Com a IA, o modo extremo "sozinho" já vem ligado (decisão do Samuel, 08/12/2026).
  assert.deepEqual(t.cortex.settings(), { permission: 'sozinho', maxRisk: 'alto', chosen: false, recommended: 'sozinho', emUso: false, extremo: { on: true, modo: 'sozinho', auto: true }, semFrase: true, semInterrupcoes: { on: false, desde: null, ultimo: null } });
  conectada = false; // desconectou antes de escolher: volta a só observar
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().recommended], ['observar', 'observar']);
  conectada = true;
  assert.equal(t.cortex.setSettings({ permission: 'pedir' }).ok, true); // a escolha da pessoa vence o recomendado
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().recommended, t.cortex.settings().chosen], ['pedir', 'sozinho', true]);
  // Um iaConnected que quebra não derruba o Cortex: só volta ao recomendado sem IA.
  const broken = setup({ iaConnected: () => { throw new Error('ia fora'); } });
  assert.deepEqual([broken.cortex.settings().permission, broken.cortex.settings().recommended], ['observar', 'observar']);
});

test('IA conectada liga o modo extremo sozinho sem a frase; desligar na mão vale; sem IA a frase volta a ser pedida e o automático some', () => {
  let conectada = true;
  const t = setup({ iaConnected: () => conectada });
  // Mudar a permissão não grava o extremo automático: desconectou a IA, ele some.
  assert.equal(t.cortex.setSettings({ permission: 'pedir' }).ok, true);
  assert.deepEqual(t.cortex.settings().extremo, { on: true, modo: 'sozinho', auto: true });
  conectada = false;
  assert.deepEqual([t.cortex.settings().extremo.on, t.cortex.settings().maxRisk], [false, 'baixo']);
  assert.equal(t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' } }).ok, false, 'sem IA a frase continua obrigatória');
  conectada = true;
  // A pessoa desligou na mão: a escolha dela fica, mesmo com a IA.
  assert.equal(t.cortex.setSettings({ extremo: { on: false } }).ok, true);
  assert.equal(t.cortex.settings().extremo.on, false);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.config')).extremoEscolhido, true);
  // Religar com a IA não pede a frase.
  assert.equal(t.cortex.setSettings({ extremo: { on: true, modo: 'botao' } }).ok, true);
  assert.deepEqual(t.cortex.settings().extremo, { on: true, modo: 'botao' });
  // "Só observar" nunca mexe, com ou sem IA.
  assert.equal(t.cortex.setSettings({ permission: 'observar' }).ok, true);
  assert.equal(t.cortex.settings().extremo.on, false);
});

test('"testar mesmo com você usando": só fora do "Só observar", guardado, e o ritmo deixa de exigir o PC parado (jogo continua mandando)', async () => {
  const t = setup({ iaConnected: () => true });
  assert.equal(t.cortex.settings().emUso, false);
  assert.equal(t.cortex.setSettings({ emUso: true }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().emUso, t.cortex.settings().chosen], ['sozinho', true, true]);
  // A pessoa usando o PC (ociosidade 0) e sem jogo: o ritmo vai ao profundo mesmo assim.
  t.env.idle = 0; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
  // Jogo em primeiro plano continua cortando.
  t.env.game = true; t.clock.t += MIN;
  await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
  // Desligar pelo chat volta a exigir o PC parado.
  t.env.game = false; t.clock.t += 20 * MIN;
  assert.equal(t.cortex.setSettings({ emUso: false }).ok, true);
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
  // No "Só observar" a chave não vale e não fica guardada.
  assert.equal(t.cortex.setSettings({ permission: 'observar', emUso: true }).ok, true);
  assert.equal(t.cortex.settings().emUso, false);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.config')).emUso, false);
  // Lembra depois de reabrir.
  t.cortex.setSettings({ permission: 'sozinho', emUso: true });
  const again = setup({ memory: { ok: true, memory: t.memory } });
  assert.equal(again.cortex.settings().emUso, true);
});

test('busy(): com o lab da pessoa, a análise profunda ou um benchmark rodando, o tique não faz nada', async () => {
  const t = setup();
  t.env.busy = true;
  t.cortex.observeEvent(lentidao(T0));
  await t.cortex.tick();
  assert.equal(t.memory.list('investigacao', { limit: 10 }).length, 0);
  t.env.busy = false;
  await t.cortex.tick();
  assert.equal(t.memory.list('investigacao', { limit: 10 }).length, 1);
});

test('ritmo leve: nada de bench nem lab, nem com "sozinho" liberado (Review Focus 4)', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  for (let i = 0; i < 4; i++) {
    t.clock.t = T0 + i * 30 * MIN;
    t.cortex.observeEvent(lentidao(t.clock.t));
    for (let k = 0; k < 10; k++) await t.cortex.tick();
  }
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.deepEqual(t.env.bench, []);
  assert.deepEqual(t.env.lab, []);
  // E a ação, chamada direto no leve, também se recusa a medir.
  const o = await t.cortex._act({ type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'cpu' });
  assert.equal(o.observed, 'interrompido');
  assert.deepEqual(t.env.bench, []);
});

test('pessoa usando o PC: o primeiro plano nem é consultado', async () => {
  const t = setup();
  t.env.idle = 30;
  for (let i = 0; i < 3; i++) await t.cortex.checkRhythm();
  assert.equal(t.env.gameCalls, 0);
  assert.equal(t.cortex.rhythm().state, 'leve');
});

test('PC parado 20 min com jogo em primeiro plano: fica no leve e nunca chama bench nem lab', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.observeEvent(lentidao(T0));
  t.env.idle = 1200;
  t.env.game = true;
  for (let i = 0; i < 10; i++) {
    await t.cortex.checkRhythm();
    await t.cortex.tick();
  }
  assert.ok(t.env.gameCalls >= 1, 'consultou o primeiro plano com o PC parado');
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.deepEqual(t.env.bench, []);
  assert.deepEqual(t.env.lab, []);
});

test('consulta do primeiro plano que falha: conta como jogo (leve) e vai para o registro com source cortex', async () => {
  const t = setup();
  t.env.idle = 900;
  t.env.game = new Error('powershell travou');
  for (let i = 0; i < 3; i++) await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.ok(t.env.logs.some((l) => l.source === 'cortex' && l.context && l.context.etapa === 'primeiro-plano'), JSON.stringify(t.env.logs));
});

test('pessoa volta no meio de um medir: bench para, experimento interrompido, nenhuma prova nova', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  // No leve: olha a memória e passa a esperar a lentidão repetir.
  assert.ok(await tickUntil(t, () => experiments(t.memory).some((e) => e.data.status === 'esperando')), 'não chegou a esperar a repetição');
  t.clock.t = T0 + 40 * MIN;
  t.cortex.observeEvent(lentidao(t.clock.t));
  await t.cortex.tick();
  assert.ok(!experiments(t.memory).some((e) => e.data.status === 'esperando' && !experiments(t.memory).some((x) => x.prev === e.id)), 'a repetição não resolveu a espera');
  await t.cortex.tick();
  assert.deepEqual(t.env.bench, [], 'mediu no leve');
  const provas = t.memory.list('prova', { limit: 1000 }).length;

  await goDeep(t);
  t.env.onBench = async (n) => { if (n === 3) { t.env.idle = 2; await t.cortex.checkRhythm(); } };
  await t.cortex.tick();
  assert.equal(t.env.bench.length, 3, `rodadas: ${t.env.bench.length}`);
  assert.equal(t.cortex.rhythm().state, 'leve');
  const last = experiments(t.memory).pop();
  assert.equal(last.data.action.type, 'medir');
  assert.equal(last.data.status, 'interrompido');
  assert.equal(t.memory.list('prova', { limit: 1000 }).length, provas, 'interrompido virou prova');
  const thoughts = t.memory.list('pensamento', { limit: 1000 }).map((p) => p.data.text);
  assert.ok(thoughts.includes('Voltei ao ritmo leve: você voltou.'), thoughts.slice(-5).join(' | '));
  assert.equal(t.cortex.stats().ativosHoje, 0, 'teste interrompido gastou o orçamento');
});

test('medir compara com a referência guardada do teste: sem referência (ou velha) guarda e não vale como evidência; o orçamento sobrevive a reiniciar e zera à meia-noite', async () => {
  const dir = tmp();
  const clock = { t: T0 };
  const t = setup({ dir, clock });
  await goDeep(t);
  const medir = { type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' };
  t.env.score = (n) => (n <= 5 ? 100 + (n % 2) : 80 + (n % 2)); // a referência ~100; depois cai 20%
  // Primeira vez: sem referência. As 5 rodadas viram a referência e o resultado não é evidência.
  const first = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(first.observed, 'sem-referencia');
  assert.equal(t.env.bench.length, 5);
  const ref = JSON.parse(t.memory.getMeta('cortex.ref.single'));
  assert.equal(ref.values.length, 5);
  assert.equal(ref.at, T0);
  // Agora 5 rodadas comparadas com a referência pelo NexoExperiment.
  const o = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(t.env.bench.length, 10);
  assert.ok(t.env.bench.every((m) => m === 'single'));
  assert.equal(o.observed, 'desce');
  assert.equal(o.significant, true);
  // A medição que virou referência não gasta o orçamento (as referências não contam nele); a comparação gasta.
  assert.equal(t.cortex.stats().testesHoje, 1);
  // Reiniciou o app: o contador continua.
  const again = setup({ memory: { ok: true, memory: t.memory }, clock });
  assert.equal(again.cortex.stats().testesHoje, 1);
  // Meia-noite local: zera.
  const next = new Date(T0); next.setDate(next.getDate() + 1); next.setHours(0, 5, 0, 0);
  clock.t = next.getTime();
  assert.equal(again.cortex.stats().testesHoje, 0);
  // Referência com mais de 30 dias: refeita do mesmo jeito (e de novo não vale como evidência).
  clock.t = T0 + 31 * DAY;
  await goDeep(again);
  const stale = await again.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(stale.observed, 'sem-referencia');
  assert.equal(JSON.parse(t.memory.getMeta('cortex.ref.single')).at, T0 + 31 * DAY);
});

test('referências no profundo: só num tique sem passo andando; interrompidas não ficam', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0)); // investigação de cpu: mede bench:multi e bench:single
  await t.cortex.tick();
  await goDeep(t);
  // Tique com passo de investigação andando: nada de referência (só quando não há mais nada a fazer).
  await t.cortex.tick();
  assert.deepEqual(t.env.bench, [], 'fez referência num tique que ainda tinha passo');
  assert.ok(await tickUntil(t, () => t.env.bench.length > 0), 'nunca fez referência');
  const refs = Lab.BENCHES.filter((b) => t.memory.getMeta(`cortex.ref.${b}`));
  assert.ok(refs.length >= 1, 'nenhuma referência no profundo');
  // Cancelada no meio (a pessoa abriu o lab): nada é guardado.
  const u = setup();
  await goDeep(u);
  u.env.onBench = async (n) => { if (n === 2) assert.equal(u.cortex.cancelActive(), true); };
  await u.cortex.tick();
  assert.equal(u.env.bench.length, 2);
  assert.ok(!Lab.BENCHES.some((b) => u.memory.getMeta(`cortex.ref.${b}`)), 'guardou referência interrompida');
  // Ocupado: nem começa.
  const w = setup();
  await goDeep(w);
  w.env.busy = true;
  await w.cortex.tick();
  assert.deepEqual(w.env.bench, []);
});

test('o lab, o benchmark ou a análise profunda da pessoa cancelam o teste do Cortex: experimento interrompido, nenhuma prova', async () => {
  const t = setup();
  await toMedir(t);
  const provas = t.memory.list('prova', { limit: 1000 }).length;
  t.env.onBench = async (n) => { if (n === 2) t.cortex.cancelActive(); };
  await t.cortex.tick();
  assert.equal(t.env.bench.length, 2);
  const last = experiments(t.memory).pop();
  assert.equal(last.data.action.type, 'medir');
  assert.equal(last.data.status, 'interrompido');
  assert.equal(t.memory.list('prova', { limit: 1000 }).length, provas);
  assert.equal(t.cortex.cancelActive(), false, 'nada rodando: nada a cancelar');
  // Intervir: o cancelamento chega ao lab.
  let u;
  u = setup({ labReturn: async () => { u.cortex.cancelActive(); return labResult('melhorou', 'cancelled'); } });
  u.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(u);
  const o = await u.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' });
  assert.equal(o.observed, 'interrompido');
  assert.equal(u.env.cancels, 1);
});

test('profundo: ociosidade a cada checagem, primeiro plano só a cada 30 s', async () => {
  const t = setup();
  await goDeep(t);
  const before = t.env.gameCalls;
  for (let i = 1; i <= 12; i++) { t.clock.t = T0 + i * 5000; await t.cortex.checkRhythm(); }
  assert.equal(t.cortex.rhythm().state, 'profundo');
  assert.equal(t.env.gameCalls - before, 2, `consultas: ${t.env.gameCalls - before}`);
  // A pessoa volta: a ociosidade pega na hora, sem esperar a consulta do primeiro plano.
  t.clock.t += 5000;
  t.env.idle = 1;
  await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
});

test('lentidão gravada e app fechado antes do tique: o Cortex novo abre a investigação (uma vez só)', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  t.cortex.observeSession({ id: 's1', summary: { meta: { startedAt: T0 - 30 * MIN, endedAt: T0 }, bottleneck: { verdict: 'memoria' }, findings: [] }, samples: [] });
  t.cortex.stop(); // fechou sem tique
  const again = setup({ memory: { ok: true, memory: t.memory } });
  await again.cortex.start({ timers: false });
  await again.cortex.tick();
  const symptoms = again.cortex.list({ limit: 10 }).map((i) => i.symptom).sort();
  assert.deepEqual(symptoms, ['cpu', 'mem']);
  // Outro reinício: já foi tratada, não repete (nem vira "repetição" da investigação aberta).
  const third = setup({ memory: { ok: true, memory: t.memory } });
  await third.cortex.start({ timers: false });
  await third.cortex.tick();
  assert.equal(third.cortex.list({ limit: 10 }).length, 2);
  assert.equal(t.memory.list('prova', { limit: 100 }).filter((p) => p.data.kind === 'repeticao').length, 0);
});

test('intervir: o lab vira braço só do ajuste pedido, sem combinações e sem adotar; "observar" nunca chama o lab', async () => {
  const t = setup();
  await goDeep(t);
  const action = { type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' };
  // Só observar: nada de lab, nem chamando a ação direto.
  await assert.rejects(() => t.cortex._act(action, { inv: 1, symptom: 'bench:burst' }));
  assert.deepEqual(t.env.lab, []);
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  const o = await t.cortex._act(action, { inv: 1, symptom: 'bench:burst' });
  assert.equal(t.env.lab.length, 1);
  const opts = t.env.lab[0];
  assert.deepEqual(opts.onlyKnobs, ['minstate']);
  assert.equal(opts.maxArms, 1);
  assert.equal(opts.combos, 0);
  assert.equal(opts.autonomy, 'assistido');
  assert.equal(opts.allowRisk, 'alto'); // modo extremo ligado: o teto efetivo é o alto
  assert.equal(opts.requireRestorePoint, false);
  assert.equal(opts.consent.acknowledged, true);
  assert.equal(String(opts.consent.phrase).toUpperCase(), Lab.CONSENT_PHRASE);
  assert.equal(o.observed, 'sobe');
  assert.equal(o.significant, true);
  assert.equal(opts.restorePoint ?? null, null, 'risco baixo: o Cortex nunca cria ponto de restauração (nem abre o UAC)');
  // Risco acima do baixo exige o ponto de restauração criado quando a pessoa autorizou: sem ele, nem chama o lab
  // (bloqueio passageiro: volta como interrompido, motivo 'ponto', e o motor pede a autorização de novo).
  const before = t.cortex.stats().ativosHoje;
  const noPoint = await t.cortex._act({ ...action, target: 'ajuste:boostmode', risk: 'moderado' }, { inv: 1, symptom: 'bench:burst' });
  assert.equal(noPoint.observed, 'interrompido');
  assert.equal(noPoint.motivo, 'ponto');
  assert.match(noPoint.reason, /ponto de restauração/);
  assert.equal(t.env.lab.length, 1);
  assert.equal(t.cortex.stats().ativosHoje, before, 'falha antes de medir não gasta o orçamento');
  // Com o ponto (criado no "Pode testar"), o lab recebe o ponto pronto e o exige.
  t.memory.setMeta('cortex.ponto', JSON.stringify({ at: t.clock.t, note: 'criado' }));
  // (o lab falso só devolve o braço do minstate: sem o braço pedido, a ação falha em vez de inventar resultado)
  await assert.rejects(() => t.cortex._act({ ...action, target: 'ajuste:boostmode', risk: 'moderado' }, { inv: 1, symptom: 'bench:burst' }), /não testou/);
  assert.equal(t.env.lab[1].requireRestorePoint, true);
  assert.equal(t.env.lab[1].restorePoint.ok, true);
  assert.equal(t.env.lab[1].allowRisk, 'alto');
  // Ponto com mais de 24 h não vale.
  t.clock.t += 25 * 60 * MIN;
  assert.equal((await t.cortex._act({ ...action, target: 'ajuste:boostmode', risk: 'moderado' }, { inv: 1, symptom: 'bench:burst' })).motivo, 'ponto');
  assert.equal(t.env.lab.length, 2);
  assert.equal(t.env.points, 0, 'o Cortex não cria ponto sozinho, sem a pessoa');
});

test('"Pode testar" de um ajuste moderado cria o ponto de restauração na hora (a pessoa está presente); baixo não cria; ponto que falha não aprova', async () => {
  const t = setup();
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  const inv = t.memory.record('investigacao', { data: { anomaly: { symptom: 'bench:burst', at: T0 }, symptom: 'bench:burst' } });
  t.memory.record('crenca', { inv, data: { beliefs: {} } });
  const ask = (target) => t.memory.record('pedido', { inv, data: { action: { type: 'intervir', target }, status: 'pendente' } });
  // Baixo: aprova sem ponto.
  ask('ajuste:minstate');
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 0);
  // Moderado com o ponto falhando: não aprova, diz por quê, e o pedido continua aberto.
  t.env.point = { ok: false, created: false, note: 'a proteção do sistema está desligada' };
  ask('ajuste:boostmode');
  const refused = await t.cortex.approve(inv);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /ponto de restauração/);
  assert.equal(t.env.points, 1);
  assert.equal(t.cortex.get(inv).status, 'aguardando');
  // Moderado com o ponto criado: aprova e guarda quando foi criado.
  t.env.point = { ok: true, created: true, note: 'criado' };
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 2);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.ponto')).at, T0);
  // Outro pedido moderado no mesmo dia reaproveita o ponto.
  ask('ajuste:boostmode');
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 2);
});

test('plataforma: no Linux, ajuste do Windows e rede sem suporte não viram previsão nem rodam; os outros testes são locais', async () => {
  const t = setup({ platform: 'linux' });
  t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(t);
  await assert.rejects(() => t.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' }), /não existe neste sistema/);
  await assert.rejects(() => t.cortex._act({ type: 'medir', target: 'bench:network', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'network' }), /não existe neste sistema/);
  assert.deepEqual(t.env.lab, []);
  assert.deepEqual(t.env.bench, []);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  const beforeDisk = t.env.bench.length;
  assert.equal((await t.cortex._act({ type: 'medir', target: 'bench:disk', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'disk' })).observed, 'sem-referencia');
  assert.deepEqual(t.env.bench.slice(beforeDisk), Array(5).fill('disk'));
  // As hipóteses de uma investigação só preveem ajustes e testes deste sistema.
  t.cortex.observeEvent(lentidao(T0, 'cpu'));
  t.cortex.observeEvent({ kind: 'lentidao', at: T0, data: { kind: 'memory', start: T0 - 10 * MIN, end: T0, peak: 95 } });
  await t.cortex.tick();
  const linux = new Set(Lab.LINUX_SPACE.map((k) => `ajuste:${k.id}`));
  const preds = t.memory.list('hipotese', { limit: 1000 }).flatMap((h) => h.data.predictions || []);
  assert.ok(preds.length > 0);
  for (const p of preds) {
    if (p.action === 'intervir') assert.ok(linux.has(p.target), `ajuste de outro sistema: ${p.target}`);
    if (p.action === 'medir') assert.ok(['bench:single', 'bench:multi', 'bench:burst', 'bench:frames', 'bench:latency', 'bench:timer', 'bench:memory', 'bench:disk'].includes(p.target), `teste que não existe no Linux: ${p.target}`);
  }
  // Referências: só dos testes que existem aqui (e nenhuma marca de "falhou").
  const u = setup({ platform: 'linux' });
  await goDeep(u);
  for (let i = 0; i < 6; i++) await u.cortex.tick();
  assert.ok(u.env.bench.length > 0, 'nenhuma referência');
  assert.ok(u.env.bench.every((m) => ['single', 'multi', 'burst', 'frames', 'latency', 'timer', 'memory', 'disk'].includes(m)), `mediu ${[...new Set(u.env.bench)]}`);
  assert.ok(!['disk', 'memory', 'frames'].some((b) => u.memory.getMeta(`cortex.ref-falhou.${b}`)));
});

test('medir e referências: na bateria ou com o processador quente, não mede e não gasta o orçamento; bateria no meio corta', async () => {
  const t = setup();
  await goDeep(t);
  const medir = { type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' };
  // Bloqueios passageiros: interrompido com o motivo (não conta como feito; o teste volta depois).
  t.env.battery = true;
  const onBat = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.deepEqual([onBat.observed, onBat.motivo], ['interrompido', 'bateria']);
  assert.match(onBat.reason, /bateria/);
  t.env.battery = false;
  t.env.tempC = 85;
  const hot = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.deepEqual([hot.observed, hot.motivo], ['interrompido', 'quente']);
  assert.match(hot.reason, /°C/);
  assert.deepEqual(t.env.bench, []);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  // Referência também espera (e não marca "falhou": tenta de novo quando esfriar).
  await t.cortex.tick();
  assert.deepEqual(t.env.bench, []);
  assert.ok(!['single', 'multi', 'disk', 'memory'].some((b) => t.memory.getMeta(`cortex.ref-falhou.${b}`)));
  t.env.tempC = 50;
  t.env.onBench = async (n) => { if (n === 2) t.env.battery = true; };
  const o = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(o.observed, 'interrompido');
  assert.equal(t.env.bench.length, 2);
});

test('ritmo de quadros: calibrado a cada abertura do app, então não vira referência de 30 dias (só vale na mesma abertura)', async () => {
  const t = setup();
  await goDeep(t);
  for (const b of ['single', 'multi', 'disk', 'memory', 'burst', 'latency', 'timer', 'network']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], at: t.clock.t }));
  for (let i = 0; i < 4; i++) await t.cortex.tick();
  assert.ok(!t.env.bench.includes('frames'), 'fez referência de frames');
  const medir = { type: 'medir', target: 'bench:frames', cost: 1, risk: 'nenhum' };
  assert.equal((await t.cortex._act(medir, { inv: 1, symptom: 'gpu' })).observed, 'sem-referencia');
  assert.notEqual((await t.cortex._act(medir, { inv: 1, symptom: 'gpu' })).observed, 'sem-referencia', 'na mesma abertura a referência vale');
  // Outra abertura do app (outra calibração): a referência de antes não vale.
  const again = setup({ memory: { ok: true, memory: t.memory }, clock: t.clock });
  await goDeep(again);
  assert.equal((await again.cortex._act(medir, { inv: 1, symptom: 'gpu' })).observed, 'sem-referencia');
});

test('intervir: a pessoa volta no meio → labCancel e o resultado é "interrompido"', async () => {
  let t;
  t = setup({ labReturn: async () => { t.env.idle = 1; await t.cortex.checkRhythm(); return labResult('melhorou', 'cancelled'); } });
  t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(t);
  const o = await t.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' });
  assert.equal(t.env.cancels, 1);
  assert.equal(o.observed, 'interrompido');
});

test('resultado do lab vira resultado do Cortex: guarda abortada é falha, inconclusivo não é evidência', () => {
  assert.deepEqual(Cortex.labOutcome(labResult('melhorou'), 'minstate'), { observed: 'sobe', significant: true });
  assert.equal(Cortex.labOutcome(labResult('piorou'), 'minstate').observed, 'desce');
  assert.equal(Cortex.labOutcome(labResult('sem-diferenca'), 'minstate').observed, 'igual');
  assert.equal(Cortex.labOutcome(labResult('melhorou', 'cancelled'), 'minstate').observed, 'interrompido');
  assert.throws(() => Cortex.labOutcome(labResult('melhorou', 'aborted'), 'minstate'), /90 °C/);
  assert.throws(() => Cortex.labOutcome(labResult('inconclusivo'), 'minstate'));
  assert.throws(() => Cortex.labOutcome(labResult('melhorou'), 'perfepp'));
});

test('lembrar consulta a memória: o sinal que subiu antes do sintoma nas lentidões guardadas aparece como "antes"', async () => {
  const t = setup();
  // Três lentidões de cpu em dias seguidos; a temperatura do processador sobe 5 min antes de cada uma.
  for (let d = 2; d >= 0; d--) {
    const start = T0 - d * DAY - 10 * MIN;
    for (let m = -80; m <= 10; m++) {
      const at = start + m * MIN;
      const hot = m >= -5 && m <= 10;
      t.cortex.observeMinute({ t: at, cpu: m >= 0 ? 95 : 20, mem: 40, disk: 2, gpu: 5, temp: 45, cpuTemp: hot ? 88 : 55 + (m % 3), clock: 4000, clockRatio: 0.98, culprit: null });
    }
    if (d > 0) t.cortex.observeEvent(lentidao(start + 10 * MIN));
  }
  const o = await t.cortex._act({ type: 'lembrar', target: 'temp_cpu', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } });
  assert.equal(o.observed, 'antes');
  assert.equal(o.significant, true);
  const g = await t.cortex._act({ type: 'lembrar', target: 'gpu', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } });
  assert.equal(g.observed, 'ausente');
  // Sinal que os minutos não guardam: falha honesta (não vira evidência).
  await assert.rejects(() => t.cortex._act({ type: 'lembrar', target: 'page_faults', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } }));
  // esperar: sem resultado ainda (a próxima lentidão igual traz).
  assert.equal(await t.cortex._act({ type: 'esperar', target: 'cpu', cost: 0.3, risk: 'nenhum' }, { inv: 1, symptom: 'cpu' }), null);
});

test('retrato da máquina só com o que é estável (sem uso de CPU, memória livre ou nome do PC)', () => {
  const a = Cortex.machineOf({ hostname: 'pc-da-pessoa', operatingSystem: 'Windows_NT 10.0.22631', cpuModel: 'Ryzen 7', logicalCpuCount: 16, cpuUsage: 12, memoryTotalBytes: 32e9, memoryUsedBytes: 9e9,
    drives: [{ driveLetter: 'C', fileSystem: 'NTFS', sizeBytes: 1e12, freeBytes: 3e11, model: 'Samsung 980' }], uptimeSeconds: 100, version: '0.11.6' });
  const b = Cortex.machineOf({ hostname: 'pc-da-pessoa', operatingSystem: 'Windows_NT 10.0.22631', cpuModel: 'Ryzen 7', logicalCpuCount: 16, cpuUsage: 80, memoryTotalBytes: 32e9, memoryUsedBytes: 20e9,
    drives: [{ driveLetter: 'C', fileSystem: 'NTFS', sizeBytes: 1e12, freeBytes: 1e11, model: 'Samsung 980' }], uptimeSeconds: 9999, version: '0.11.6' });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a).includes('pc-da-pessoa'), false);
  assert.equal(a.cpuModel, 'Ryzen 7');
});

test('abertura: retrato da máquina (só quando muda) e evento de atualização do Nexo', async () => {
  const t = setup();
  const snap = { operatingSystem: 'Linux 6.8', cpuModel: 'Ryzen 5', logicalCpuCount: 12, memoryTotalBytes: 16e9, drives: [] };
  await t.cortex.start({ snapshot: async () => snap, version: '0.12.0', timers: false });
  t.memory.flush();
  assert.equal(t.memory._db.prepare('SELECT COUNT(*) n FROM maquina').get().n, 1);
  assert.equal(t.memory.events({ kind: 'atualizacao-nexo' }).length, 1);
  assert.equal(t.memory.getMeta('versao'), '0.12.0');
  // Mesma versão e mesma máquina: nada novo.
  const again = setup({ memory: { ok: true, memory: t.memory } });
  await again.cortex.start({ snapshot: async () => ({ ...snap }), version: '0.12.0', timers: false });
  t.memory.flush();
  assert.equal(t.memory._db.prepare('SELECT COUNT(*) n FROM maquina').get().n, 1);
  assert.equal(t.memory.events({ kind: 'atualizacao-nexo' }).length, 1);
  again.cortex.stop();
  t.cortex.stop();
});

test('memória que não abre: Cortex desligado (tudo no-op) e o erro vai para o registro com source cortex (Review Focus 1)', async () => {
  const logs = [];
  const cortex = Cortex.createCortex({ memory: { ok: false, error: 'memória não abriu: disco cheio' }, rhythm: createRhythm(), log: (e) => logs.push(e), now: () => T0 });
  assert.equal(cortex.stats().ativo, false);
  // Desligado não pergunta a primeira escolha: settings diz ativo:false (e a página recusa a janela).
  assert.equal(cortex.settings().ativo, false);
  assert.equal(require('../src/cortex/page.js').canShowFirst({ hidden: false, modalOpen: false, settings: cortex.settings(), showing: false }), false);
  assert.doesNotThrow(() => cortex.observeMinute({ t: T0, cpu: 1 }));
  assert.doesNotThrow(() => cortex.observeEvent(lentidao(T0)));
  await cortex.tick();
  await cortex.start({ timers: false });
  assert.deepEqual(cortex.list({ limit: 5 }), []);
  assert.equal(cortex.get(1), null);
  assert.equal((await cortex.approve(1)).ok, false);
  assert.equal(cortex.setSettings({ permission: 'pedir' }).ok, false);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].source, 'cortex');
  assert.equal(logs[0].level, 'erro');
  assert.match(logs[0].message, /disco cheio/);
});

test('importLegacy: ok:true com a contagem; segunda vez ok com 0; Cortex desligado ou memória falhando devolve ok:false (para a tela tentar de novo)', () => {
  const t = setup();
  const history = Array.from({ length: 5 }, (_, i) => ({ t: T0 - (i + 2) * MIN, cpu: 20, mem: 40, disk: 3, gpu: null, temp: 50 }));
  assert.deepEqual(t.cortex.importLegacy({ history, brain: { v: 1 } }), { ok: true, imported: 5 });
  assert.deepEqual(t.cortex.importLegacy({ history, brain: { v: 1 } }), { ok: true, imported: 0 });
  const off = Cortex.createCortex({ memory: { ok: false, error: 'memória não abriu' }, rhythm: createRhythm(), log: () => {}, now: () => T0 });
  assert.deepEqual(off.importLegacy({ history }), { ok: false });
  const broken = setup({ memory: { ok: true, memory: { ...t.memory, importLegacy: () => { throw new Error('banco travado'); } } } });
  assert.equal(broken.cortex.importLegacy({ history }).ok, false);
});

test('exceção dentro do Cortex não sobe: vai para o registro e o tique segue', async () => {
  const t = setup();
  const broken = Cortex.createCortex({
    memory: { ok: true, memory: t.memory }, rhythm: createRhythm(), now: () => T0, idleSec: () => 0, gameInForeground: async () => false,
    onBattery: () => false, busy: () => { throw new Error('busy quebrou'); }, bench: async () => 1, labRun: async () => labResult(), labCancel: () => {},
    emit: () => {}, log: (e) => t.env.logs.push(e)
  });
  await broken.tick();
  assert.ok(t.env.logs.some((l) => l.source === 'cortex' && /busy quebrou/.test(l.message)));
});

test('aprovar e negar pedidos pelo Cortex: só respondem quando há pedido pendente', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  await t.cortex.tick();
  const [inv] = t.cortex.list({ limit: 1 });
  assert.equal((await t.cortex.approve(inv.inv)).ok, false);
  assert.equal(t.cortex.deny(inv.inv), false);
  const detail = t.cortex.get(inv.inv);
  assert.equal(detail.inv, inv.inv);
  assert.ok(detail.hipoteses.length >= 3);
  assert.ok(detail.pensamentos.length >= 1);
  const s = t.cortex.stats();
  assert.equal(s.ativo, true);
  assert.equal(s.ritmo, 'leve');
  assert.equal(s.investigacoes.abertas, 1);
  assert.ok(s.memoria.bytes > 0);
});

test('controle no jogo (a ociosidade do Windows ignora o gamepad): no leve, primeiro plano no máximo 1x a cada 10 min; nunca bench nem lab', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.observeEvent(lentidao(T0));
  t.env.idle = 1200;
  t.env.game = true;
  for (let i = 0; i < 30; i++) { // 30 min, uma checagem por minuto
    t.clock.t = T0 + i * MIN;
    await t.cortex.checkRhythm();
    await t.cortex.tick();
  }
  assert.equal(t.env.gameCalls, 3, `consultas em 30 min: ${t.env.gameCalls}`);
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.deepEqual(t.env.bench, []);
  assert.deepEqual(t.env.lab, []);
  // "Não sei" (null) também espera 10 min; mexer no teclado zera a espera.
  const u = setup();
  u.env.idle = 900; u.env.game = null;
  await u.cortex.checkRhythm();
  u.clock.t += MIN; await u.cortex.checkRhythm();
  assert.equal(u.env.gameCalls, 1);
  u.clock.t += MIN; u.env.idle = 3; await u.cortex.checkRhythm();
  u.clock.t += MIN; u.env.idle = 900; await u.cortex.checkRhythm();
  assert.equal(u.env.gameCalls, 2);
  // Sem jogo (false): sem espera, a segunda checagem confirma e entra no profundo.
  const w = setup();
  w.env.idle = 900; w.env.game = false;
  await w.cortex.checkRhythm();
  w.clock.t += MIN; await w.cortex.checkRhythm();
  assert.equal(w.env.gameCalls, 2);
  assert.equal(w.cortex.rhythm().state, 'profundo');
});

test('host: ocupado inclui a otimização da pessoa (e lab, benchmark, análise profunda, teste com reinício, sessão de observação gravando e medição de FPS)', async () => {
  const { createBusy } = require('../electron/cortex-host.cjs');
  const s = { lab: false, opt: false, bench: false, deep: false, reboot: false, probe: false, fps: false };
  const busy = createBusy({ labRunning: () => s.lab, optRunning: () => s.opt, benchActive: () => s.bench, deepRunning: () => s.deep, rebootActive: async () => { if (s.reboot === 'erro') throw new Error('x'); return s.reboot; },
    probeRunning: () => s.probe, fpsRunning: () => s.fps });
  assert.equal(await busy(), false);
  for (const k of ['lab', 'opt', 'bench', 'deep', 'reboot', 'probe', 'fps']) {
    s[k] = true;
    assert.equal(await busy(), true, k);
    s[k] = false;
  }
  s.reboot = 'erro';
  assert.equal(await busy(), false, 'leitura do teste com reinício que falha não trava o Cortex');
});

test('host: com a sonda de sessão mandando amostras recentes, o primeiro plano vem dela (sem abrir PowerShell)', async () => {
  const { createGameInForeground } = require('../electron/cortex-host.cjs');
  let clock = 1000000;
  let last = null;
  let queries = 0;
  const game = createGameInForeground({ now: () => clock, lastProbe: () => last, query: async () => { queries += 1; return false; } });
  // Sem amostra: consulta.
  assert.equal(await game(), false);
  assert.equal(queries, 1);
  // Amostra de 20 s atrás com jogo: usa a amostra.
  last = { at: clock - 20000, sample: { fg: { isGame: true } } };
  assert.equal(await game(), true);
  last = { at: clock - 20000, sample: { fg: { isGame: false } } };
  assert.equal(await game(), false);
  last = { at: clock - 20000, sample: { fg: null } };
  assert.equal(await game(), null, 'amostra sem primeiro plano = não sei');
  assert.equal(queries, 1);
  // Amostra velha (> 60 s): volta a consultar.
  last = { at: clock - 61000, sample: { fg: { isGame: true } } };
  assert.equal(await game(), false);
  assert.equal(queries, 2);
});

test('estatísticas para a página do Cortex: desde quando há memória e quantas relações já foram provadas aqui', async () => {
  const t = setup();
  const s0 = t.cortex.stats();
  assert.equal(s0.desde, null, 'sem nenhum minuto gravado não há "desde"');
  assert.equal(s0.provadas, 0);
  t.cortex.observeMinute({ t: T0 - 3 * DAY, cpu: 10, mem: 30 });
  t.cortex.observeMinute({ t: T0, cpu: 12, mem: 31 });
  assert.equal(t.cortex.stats().desde, T0 - 3 * DAY);
  // Um experimento a favor numa ligação da semente: ela vira "apoiada" (provada nesta máquina).
  assert.ok(t.memory.record('relacao', { data: { edgeId: 'temp_cpu>clock_queda', kind: 'experimento-a-favor', at: T0, inv: null } }) > 0);
  await t.cortex.tick();
  assert.equal(t.cortex.stats().provadas, 1);
  // Derrubada não conta como provada.
  assert.ok(t.memory.record('relacao', { data: { edgeId: 'cpu>travadas', kind: 'experimento-contra', at: T0, inv: null } }) > 0);
  await t.cortex.tick();
  assert.equal(t.cortex.stats().provadas, 1);
});

test('trabalho diário que falha não é refeito a cada tique: o dia é marcado antes de rodar', async () => {
  const base = setup();
  let backups = 0;
  const broken = { ...base.memory, backupDaily: async () => { backups += 1; throw new Error('disco cheio'); } };
  const t = setup({ memory: { ok: true, memory: broken }, clock: base.clock });
  await goDeep(t);
  for (let i = 0; i < 4; i++) { t.clock.t += 15000; await t.cortex.tick(); }
  assert.equal(backups, 1, `cópias tentadas: ${backups}`);
  assert.ok(t.env.logs.some((l) => /disco cheio/.test(l.message)));
  // No dia seguinte tenta de novo.
  t.clock.t += DAY;
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(backups, 2);
});

test('cópia de segurança também sem profundo: ~2 min depois de abrir, se a última tiver mais de 24 h (Wayland não diz o primeiro plano)', async () => {
  const dir = tmp();
  const make = () => {
    const t = setup({ dir });
    return t;
  };
  const t = make();
  const c = Cortex.createCortex({ memory: { ok: true, memory: t.memory }, rhythm: createRhythm(), now: () => t.clock.t, platform: 'win32', backupDelayMs: 5, idleSec: () => 700, log: (e) => t.env.logs.push(e) });
  await c.start();
  // A cópia (API de backup do SQLite + troca de nome) é assíncrona e, no Windows, bem mais lenta que no Linux:
  // espera ela terminar de verdade (até 10 s) em vez de um tempo fixo.
  for (const end = performance.now() + 10000; t.memory.lastBackupAt() === null && performance.now() < end;) await new Promise((r) => setTimeout(r, 20));
  c.stop();
  assert.equal(t.memory.lastBackupAt(), T0, `não fez a cópia ao abrir (${JSON.stringify(t.env.logs.map((l) => l.message))})`);
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
  // Aberto de novo 1 h depois: a cópia ainda é nova, nada a fazer.
  t.clock.t = T0 + 60 * MIN;
  let calls = 0;
  const spy = { ...t.memory, backupDaily: async () => { calls += 1; return null; } };
  const d = Cortex.createCortex({ memory: { ok: true, memory: spy }, rhythm: createRhythm(), now: () => t.clock.t, platform: 'win32', backupDelayMs: 5 });
  await d.start();
  await new Promise((r) => setTimeout(r, 60));
  d.stop();
  assert.equal(calls, 0);
});

test('lembrar usa as lentidões mais recentes dos 30 dias (não as 500 mais antigas)', async () => {
  const t = setup();
  // 520 lentidões de cpu antigas, sem minutos guardados em volta.
  for (let i = 0; i < 520; i++) t.memory.addEvent({ kind: 'lentidao', at: T0 - 25 * DAY + i * MIN, data: { kind: 'cpu', start: T0 - 25 * DAY + i * MIN - 10 * MIN, end: T0 - 25 * DAY + i * MIN, peak: 90 } });
  for (let d = 3; d >= 0; d--) {
    const start = T0 - d * DAY - 10 * MIN;
    for (let m = -80; m <= 10; m++) {
      const at = start + m * MIN;
      const hot = m >= -5 && m <= 10;
      t.cortex.observeMinute({ t: at, cpu: m >= 0 ? 95 : 20, mem: 40, disk: 2, gpu: 5, temp: 45, cpuTemp: hot ? 88 : 55 + (m % 3), clock: 4000, clockRatio: 0.98, culprit: null });
    }
    if (d > 0) t.memory.addEvent({ kind: 'lentidao', at: start + 10 * MIN, data: { kind: 'cpu', start, end: start + 10 * MIN, peak: 95 } });
  }
  const o = await t.cortex._act({ type: 'lembrar', target: 'temp_cpu', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } });
  assert.equal(o.observed, 'antes');
  assert.equal(o.significant, true, 'as lentidões recentes não entraram');
});

test('estatísticas: o uso de memória é o total em disco (banco, -wal e cópias)', async () => {
  const t = setup();
  t.memory.record('pensamento', { data: { t: 1 } });
  await t.memory.backupDaily();
  assert.equal(t.cortex.stats().memoria.bytes, t.memory.diskBytes());
  assert.ok(t.cortex.stats().memoria.bytes > t.memory.sizeBytes());
});

test('resultado do lab cancelado ou abortado não alimenta o mapa (nem pelo braço do Cortex, nem pelo lab da pessoa)', async () => {
  const t = setup({ labReturn: async () => ({ ...labResult('sem-diferenca'), status: 'cancelled' }) });
  const before = t.memory.list('relacao', { limit: 1000 }).length;
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'cancelled', arms: labResult('melhorou').arms } });
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'aborted', arms: labResult('melhorou').arms } });
  assert.equal(t.memory.list('relacao', { limit: 1000 }).length, before);
  t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(t);
  await t.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' }).catch(() => null);
  assert.equal(t.memory.list('relacao', { limit: 1000 }).length, before, 'braço cancelado virou evento do mapa');
  // Concluído alimenta.
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'completed', arms: labResult('melhorou').arms } });
  assert.equal(t.memory.list('relacao', { limit: 1000 }).length, before + 1);
});

test('sessão limitada pela GPU com desempenho real (veredito "gpu") não abre investigação', async () => {
  const t = setup();
  t.cortex.observeSession({ id: 's-gpu', summary: { meta: { startedAt: T0 - 30 * MIN, endedAt: T0 }, bottleneck: { verdict: 'gpu' }, findings: [] }, samples: [] });
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0);
});

test('P2: investigação em espera + profundo + referência pronta → roda medir (a espera continua de pé)', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  assert.ok(await tickUntil(t, () => experiments(t.memory).some((e) => e.data.status === 'esperando')), 'não chegou a esperar a repetição');
  const waiting = experiments(t.memory).find((e) => e.data.status === 'esperando');
  // Referências prontas de todos os testes: o tique do profundo não gasta tempo guardando nenhuma.
  for (const b of Lab.BENCHES) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 101, 100, 101, 100], at: T0 }));
  await goDeep(t);
  await t.cortex.tick();
  const medir = experiments(t.memory).filter((e) => e.data.action.type === 'medir');
  assert.equal(medir.length, 1, `experimentos: ${experiments(t.memory).map((e) => `${e.data.action.type}:${e.data.action.target}=${e.data.status}`).join(' ')}`);
  assert.equal(medir[0].data.status, 'feito');
  assert.ok(t.env.bench.length >= 5, `rodadas: ${t.env.bench.length}`);
  assert.ok(!experiments(t.memory).some((e) => e.prev === waiting.id), 'a espera foi cancelada');
  assert.equal(t.cortex.list({ limit: 5 })[0].status, 'esperando');
});

test('P3: no profundo todas as referências que faltam são feitas, uma por tique ocioso, mesmo as de testes que uma investigação aberta vai medir', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0)); // investigação de cpu (prevê medir bench:multi e bench:single)
  assert.ok(await tickUntil(t, () => experiments(t.memory).some((e) => e.data.status === 'esperando')), 'não chegou a esperar a repetição');
  // Mesmo com contagem alta, as referências e a investigação continuam sujeitas apenas às guardas atuais.
  const d = new Date(T0);
  t.memory.setMeta('cortex.testes', JSON.stringify({ dia: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, n: 100 }));
  await goDeep(t);
  const want = ['single', 'multi', 'burst', 'latency', 'timer', 'memory', 'disk'];
  const has = (b) => !!t.memory.getMeta(`cortex.ref.${b}`);
  const perTick = [];
  for (let i = 0; i < 20 && !want.every(has); i++) { const before = t.env.bench.length; t.clock.t += 15000; await t.cortex.tick(); perTick.push(t.env.bench.length - before); }
  assert.deepEqual(want.filter((b) => !has(b)), [], `faltaram referências; testes rodados: ${[...new Set(t.env.bench)]}`);
  assert.ok(perTick.every((n) => n <= 5), `mais de uma referência num tique: ${perTick}`);
  // Ritmo de quadros é da abertura (não vira referência de 30 dias); a rede depende do roteador, não do PC parado.
  assert.ok(!has('frames') && !has('network'), 'guardou referência de quadros ou de rede');
  assert.ok(experiments(t.memory).some((e) => e.data.action.type === 'medir'), 'a contagem diária não bloqueia um teste útil');
  // No Linux: CPU, quadros, latência, timer, memória e disco; sem referência de quadros (só vale nesta abertura).
  const u = setup({ platform: 'linux' });
  await goDeep(u);
  for (let i = 0; i < 10; i++) { u.clock.t += 15000; await u.cortex.tick(); }
  assert.deepEqual(Lab.BENCHES.filter((b) => u.memory.getMeta(`cortex.ref.${b}`)).sort(), ['burst', 'disk', 'latency', 'memory', 'multi', 'single', 'timer']);
});

test('P3: referência recusada (quente, bateria, processador ocupado) vai para o registro com source cortex, no máximo 1 vez por dia por motivo', async () => {
  const t = setup();
  await goDeep(t);
  t.env.tempC = 91;
  const refusals = () => t.env.logs.filter((l) => l.source === 'cortex' && l.context && l.context.etapa === 'referencia');
  for (let i = 0; i < 8; i++) { t.clock.t += 5 * MIN; await t.cortex.checkRhythm(); await t.cortex.tick(); }
  assert.deepEqual(t.env.bench, [], 'mediu quente');
  assert.equal(refusals().length, 1, JSON.stringify(refusals()));
  assert.match(refusals()[0].message, /91 °C/);
  // Outro motivo no mesmo dia: mais um registro (e só um).
  t.env.tempC = 50;
  t.env.battery = true;
  t.clock.t += 3 * 60 * MIN; // a espera cresce com bloqueios seguidos (teto de 2 h)
  for (let i = 0; i < 4; i++) { t.clock.t += 5 * MIN; await t.cortex.tick(); }
  assert.equal(refusals().length, 2, JSON.stringify(refusals()));
  assert.match(refusals()[1].message, /bateria/);
  // Outro programa usando o processador (quiet() recusa).
  t.env.battery = false;
  const v = setup({ clock: t.clock });
  await goDeep(v);
  const quietCortex = Cortex.createCortex({ memory: { ok: true, memory: v.memory }, platform: 'win32', rhythm: createRhythm(), now: () => v.clock.t,
    idleSec: () => 700, gameInForeground: async () => false, bench: async () => 100, quiet: async () => ({ ok: false }), log: (e) => v.env.logs.push(e) });
  await quietCortex.checkRhythm(); await quietCortex.checkRhythm();
  for (let i = 0; i < 4; i++) { v.clock.t += 5 * MIN; await quietCortex.tick(); }
  const q = v.env.logs.filter((l) => l.context && l.context.etapa === 'referencia');
  assert.equal(q.length, 1, JSON.stringify(q));
  assert.match(q[0].message, /outro programa/);
  // No dia seguinte o mesmo motivo é registrado de novo.
  t.env.tempC = 91;
  t.clock.t += DAY;
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(refusals().length, 3);
});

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

test('P4: correlações de carga explicadas por estar jogando não abrem curiosidade (a relação fica no mapa)', async () => {
  const t = setup({ isGame: isGameName });
  heavyNights(t, GAME_EXE);
  await goDeep(t);
  await t.cortex.tick();
  await t.cortex.tick();
  assert.ok(t.memory.list('relacao', { limit: 1000 }).some((r) => r.data.kind === 'correlacao'), 'nenhuma correlação minerada');
  assert.deepEqual(curiosities(t).map((r) => r.data.symptom), []);
});

test('P4: curiosidade só para sintoma que é problema (queda de clock, temperatura acima do normal), nunca para carga alta em si', async () => {
  // O mesmo padrão, mas de um programa que não é jogo: o calor (88 °C) e a queda de clock viram pergunta; a carga não.
  const t = setup({ isGame: isGameName });
  heavyNights(t, 'render-noturno.exe');
  await goDeep(t);
  await t.cortex.tick();
  await t.cortex.tick();
  const symptoms = curiosities(t).map((r) => r.data.symptom);
  assert.ok(symptoms.length > 0, 'nenhuma curiosidade de um problema de verdade');
  assert.deepEqual(symptoms.filter((x) => !['clock_queda', 'temp', 'temp_cpu'].includes(x)), [], `curiosidade de carga: ${symptoms}`);
  assert.ok(symptoms.includes('clock_queda'), `${symptoms}`);
  // Mesmo padrão com a temperatura no normal da máquina (68 °C): calor não vira curiosidade.
  const u = setup({ isGame: isGameName });
  heavyNights(u, 'render-noturno.exe', { hotC: 68 });
  await goDeep(u);
  await u.cortex.tick();
  await u.cortex.tick();
  const cool = curiosities(u).map((r) => r.data.symptom);
  assert.deepEqual(cool.filter((x) => x === 'temp' || x === 'temp_cpu'), [], `${cool}`);
  assert.deepEqual(cool.filter((x) => !['clock_queda'].includes(x)), [], `${cool}`);
});

test('P5: lentidão de processador ou memória causada pelo jogo em primeiro plano fica na memória, mas não abre investigação', async () => {
  const dir = tmp();
  const t = setup({ dir, isGame: isGameName });
  const ev = (at, kind, culprit) => ({ kind: 'lentidao', at, data: { kind, start: at - 10 * MIN, end: at, peak: 97, minutes: 10, culprit } });
  t.cortex.observeEvent(ev(T0, 'cpu', GAME_EXE));
  t.cortex.observeEvent(ev(T0 + MIN, 'memory', GAME_EXE));
  await t.cortex.tick();
  assert.equal(t.memory.events({ kind: 'lentidao' }).length, 2, 'o evento não ficou na memória');
  assert.deepEqual(t.cortex.list({ limit: 10 }), []);
  // Reabrir o app não traz a lentidão do jogo de volta para a fila.
  const again = setup({ memory: { ok: true, memory: t.memory }, clock: t.clock, isGame: isGameName });
  await again.cortex.start({ timers: false });
  await again.cortex.tick();
  assert.deepEqual(again.cortex.list({ limit: 10 }), []);
  // Outro programa pesando: abre. Calor durante o jogo também abre (temperatura alta é problema).
  t.cortex.observeEvent(ev(T0 + 2 * MIN, 'cpu', 'compilador.exe'));
  t.cortex.observeEvent(ev(T0 + 3 * MIN, 'thermal', GAME_EXE));
  await t.cortex.tick();
  assert.deepEqual(t.cortex.list({ limit: 10 }).map((r) => r.symptom).sort(), ['cpu', 'temp']);
});

test('host: "o culprit é um jogo?" pela biblioteca (nome do executável), pela regra de session.js e pelo que a sonda já viu', () => {
  const { createIsGame } = require('../electron/cortex-host.cjs');
  const Session = require('../src/session.js');
  const library = { [GAME_EXE.toLowerCase()]: { kind: 'game' }, 'editor-de-fotos': { kind: 'app' } };
  const isGame = createIsGame({ matchName: (n) => library[String(n).toLowerCase().replace(/\.exe$/, '')] || null, classify: Session.classifyForeground });
  assert.equal(isGame(GAME_EXE), true);
  assert.equal(isGame(`${GAME_EXE}.exe`), true);
  assert.equal(isGame('editor-de-fotos'), false, 'programa da biblioteca não é jogo');
  assert.equal(isGame('chrome'), false);
  assert.equal(isGame(null), false);
  assert.equal(isGame('OutroJogo'), false);
  isGame.learn('OutroJogo');
  assert.equal(isGame('outrojogo.exe'), true, 'nome que a sonda viu como jogo');
  const broken = createIsGame({ matchName: () => { throw new Error('x'); }, classify: () => { throw new Error('y'); } });
  assert.equal(broken('qualquer'), false);
});

test('E2: bloqueio passageiro (quente, outro programa, guarda do lab) não vira "falhou": a ação fica na investigação, não gasta o orçamento e espera 10 min', async () => {
  const t = setup();
  await toMedir(t);
  for (const b of ['single', 'multi']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 101, 100, 101, 100], at: t.clock.t }));
  t.env.tempC = 90;
  await t.cortex.tick();
  const last = experiments(t.memory).pop();
  assert.equal(last.data.action.type, 'medir');
  assert.equal(last.data.status, 'interrompido');
  assert.equal(last.data.detail, 'quente');
  assert.ok(!experiments(t.memory).some((e) => e.data.action.type === 'medir' && e.data.status === 'falhou'), 'virou falhou');
  assert.equal(t.cortex.stats().ativosHoje, 0);
  // Nos 10 min seguintes nem tenta (nem o teste, nem uma referência): uma pausa narrada e só.
  const count = experiments(t.memory).length;
  for (let i = 0; i < 8; i++) { t.clock.t += MIN; await t.cortex.tick(); }
  assert.equal(experiments(t.memory).length, count, 'tentou de novo durante a espera');
  assert.deepEqual(t.env.bench, []);
  const pauses = t.memory.list('pensamento', { limit: 1000 }).filter((p) => p.data.pause === 'espera');
  assert.equal(pauses.length, 1, pauses.map((p) => p.data.text).join(' | '));
  // Esfriou e passou a espera: mede.
  t.env.tempC = 50;
  t.clock.t += 3 * MIN;
  await t.cortex.tick();
  assert.ok(experiments(t.memory).some((e) => e.data.action.type === 'medir' && e.data.status === 'feito'), experiments(t.memory).map((e) => e.data.status).join(' '));
  // Outro programa usando o processador (quiet recusa) também é passageiro.
  const q = setup();
  const quietCortex = Cortex.createCortex({ memory: { ok: true, memory: q.memory }, platform: 'win32', rhythm: createRhythm(), now: () => q.clock.t,
    idleSec: () => 700, gameInForeground: async () => false, bench: async () => 100, quiet: async () => ({ ok: false }), log: () => {} });
  await quietCortex.checkRhythm(); await quietCortex.checkRhythm();
  const busyCpu = await quietCortex._act({ type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'cpu' });
  assert.deepEqual([busyCpu.observed, busyCpu.motivo], ['interrompido', 'ocupado']);
  // Guarda do lab antes de medir (processador quente): interrompido, não falhou.
  const g = setup({ labReturn: async () => ({ status: 'aborted', guard: 'quente', reason: 'O processador já está a 85 °C. Espere esfriar.', baseline: null, arms: [] }) });
  g.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(g);
  const guarded = await g.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' });
  assert.deepEqual([guarded.observed, guarded.motivo], ['interrompido', 'quente']);
  assert.equal(g.cortex.stats().ativosHoje, 0);
  // Guarda que não passa sozinha (sem leitura de temperatura): continua falha (sem gastar o orçamento).
  const h = setup({ labReturn: async () => ({ status: 'aborted', guard: 'sem-temperatura', reason: 'Sem leitura de temperatura.', baseline: null, arms: [] }) });
  h.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(h);
  await assert.rejects(() => h.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' }), /parou/);
  assert.equal(h.cortex.stats().ativosHoje, 0);
});

test('E2: "Pode testar" renova o ponto de restauração quando faltam menos de 2 h para ele vencer', async () => {
  const t = setup();
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  const inv = t.memory.record('investigacao', { data: { anomaly: { symptom: 'bench:burst', at: T0 }, symptom: 'bench:burst' } });
  t.memory.record('crenca', { inv, data: { beliefs: {} } });
  const ask = () => t.memory.record('pedido', { inv, data: { action: { type: 'intervir', target: 'ajuste:boostmode' }, status: 'pendente' } });
  // Ponto de 20 h (faltam 4 h): reaproveita.
  t.memory.setMeta('cortex.ponto', JSON.stringify({ at: T0 - 20 * 60 * MIN, note: 'criado' }));
  ask();
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 0);
  // Ponto de 23 h (falta 1 h): cria outro agora, com a pessoa presente.
  t.memory.setMeta('cortex.ponto', JSON.stringify({ at: T0 - 23 * 60 * MIN, note: 'criado' }));
  ask();
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 1);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.ponto')).at, T0);
});

test('E3: a cópia de ~2 min depois de abrir espera o PC livre: nada com a pessoa ocupada (lab, sessão, FPS) ou jogando; tenta de novo depois', async () => {
  const t = setup();
  const s = { busy: true, game: false, gameCalls: 0 };
  let copies = 0;
  const spy = { ...t.memory, backupDaily: async () => { copies += 1; return null; } };
  const c = Cortex.createCortex({ memory: { ok: true, memory: spy }, rhythm: createRhythm(), now: () => t.clock.t, platform: 'win32', backupDelayMs: 5, backupRetryMs: 10,
    busy: () => s.busy, gameInForeground: async () => { s.gameCalls += 1; if (s.game instanceof Error) throw s.game; return s.game; }, idleSec: () => 0, log: (e) => t.env.logs.push(e) });
  await c.start();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(60);
  assert.equal(copies, 0, 'copiou com a pessoa ocupada');
  s.busy = false;
  s.game = true;
  await wait(60);
  assert.equal(copies, 0, 'copiou com jogo em primeiro plano');
  assert.ok(s.gameCalls >= 1, 'nem perguntou do jogo');
  s.game = new Error('consulta travou');
  await wait(60);
  assert.equal(copies, 0, 'consulta que falha conta como "pode ser jogo"');
  s.game = false;
  for (const end = performance.now() + 2000; copies === 0 && performance.now() < end;) await wait(10);
  c.stop();
  assert.equal(copies, 1);
  const calls = s.gameCalls;
  await wait(40);
  assert.equal(s.gameCalls, calls, 'depois da cópia não tenta mais');
});

// ---- F1: investigações abertas antes do v0.1 que as regras novas (P4/P5) recusariam são arquivadas uma vez ----

/** Uma investigação aberta como a versão anterior abria (investigacao + crenca inicial, sem conclusão). */
function seedOpen(memory, anomaly) {
  const inv = memory.record('investigacao', { data: { anomaly, symptom: anomaly.symptom } });
  memory.record('crenca', { inv, data: { beliefs: {} } });
  return inv;
}
const concl = (memory, inv) => memory.latest('conclusao', { inv });

test('F1: ao iniciar, arquiva (uma vez) as investigações abertas que o P4/P5 recusariam; a legítima continua aberta', async () => {
  const dir = tmp();
  const clock = { t: T0 };
  const first = setup({ dir, clock, isGame: isGameName });
  const m = first.memory;
  const trivial = ['cpu', 'mem', 'gpu', 'disk'].map((s) => seedOpen(m, { kind: 'curiosidade', symptom: s, at: T0 - DAY, window: { from: T0 - 14 * DAY, to: T0 }, data: {} }));
  const gameSlow = ['cpu', 'mem'].map((s) => seedOpen(m, { kind: 'lentidao', symptom: s, at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: GAME_EXE } }));
  const keep = [
    seedOpen(m, { kind: 'lentidao', symptom: 'cpu', at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: 'compilador.exe' } }),
    seedOpen(m, { kind: 'curiosidade', symptom: 'clock_queda', at: T0 - DAY, window: { from: T0 - 14 * DAY, to: T0 }, data: {} }),
    seedOpen(m, { kind: 'lentidao', symptom: 'temp', at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: GAME_EXE } })
  ];
  const before = m.list('conclusao', { limit: 1000 }).length;
  assert.equal(before, 0);
  await first.cortex.start({ timers: false });
  for (const inv of [...trivial, ...gameSlow]) {
    const c = concl(m, inv);
    assert.ok(c, `investigação ${inv} não foi arquivada`);
    assert.equal(c.data.verdict.status, 'nao-resolvido');
    assert.equal(c.data.verdict.winner, null);
    assert.match(c.data.reason, /Deixei de investigar: isso é a carga normal do computador \(ou do jogo\), não um problema\./);
    const thought = m.latest('pensamento', { inv });
    assert.equal(thought.data.text, 'Deixei de investigar: isso é a carga normal do computador (ou do jogo), não um problema.');
    const shown = first.cortex.get(inv);
    assert.equal(shown.status, 'concluida');
    assert.equal(shown.conclusao.verdict.status, 'nao-resolvido');
  }
  for (const inv of keep) assert.equal(concl(m, inv), null, `investigação legítima ${inv} foi arquivada`);
  assert.equal(m.getMeta('cortex.v01-arquivo') != null, true);
  // Não mede nem gasta orçamento: as arquivadas não são mais abertas para o motor.
  assert.deepEqual(first.cortex.list({ limit: 20 }).filter((r) => r.status !== 'concluida').map((r) => r.inv).sort(), [...keep].sort());
  // Uma vez só: o que abrir depois (mesmo parecido) não é mexido na próxima partida; nada é apagado nem alterado.
  const total = m.list('conclusao', { limit: 1000 }).length;
  assert.equal(total, trivial.length + gameSlow.length);
  const later = seedOpen(m, { kind: 'curiosidade', symptom: 'cpu', at: T0, window: { from: T0 - 14 * DAY, to: T0 }, data: {} });
  const again = setup({ memory: { ok: true, memory: m }, clock, isGame: isGameName });
  await again.cortex.start({ timers: false });
  assert.equal(concl(m, later), null, 'a marca do meta não impediu a segunda passada');
  assert.equal(m.list('conclusao', { limit: 1000 }).length, total);
});

test('F1: a lentidão do jogo só é arquivada se o jogo é reconhecido (sem isGame, nada é arquivado por P5)', async () => {
  const t = setup({});
  const inv = seedOpen(t.memory, { kind: 'lentidao', symptom: 'cpu', at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: GAME_EXE } });
  const triv = seedOpen(t.memory, { kind: 'curiosidade', symptom: 'gpu', at: T0 - DAY, window: { from: 0, to: 1 }, data: {} });
  await t.cortex.start({ timers: false });
  assert.equal(concl(t.memory, inv), null);
  assert.ok(concl(t.memory, triv));
});

// ---- F2: jogos que a sonda viu sobrevivem ao reinício ----

test('F2: nomes de jogo aprendidos ficam na memória (meta cortex.jogos-vistos, ≤ 200, minúsculos) e um Cortex novo os reconhece', () => {
  const { createIsGame, bindGameMemory } = require('../electron/cortex-host.cjs');
  const t = setup({});
  const mem = t.memory;
  const a = createIsGame({});
  bindGameMemory(a, mem);
  assert.equal(a('JogoComAnticheat.exe'), false);
  assert.equal(mem.getMeta('cortex.jogos-vistos'), null, 'gravou sem aprender nada');
  a.learn('JogoComAnticheat.exe');
  assert.deepEqual(JSON.parse(mem.getMeta('cortex.jogos-vistos')), ['jogocomanticheat']);
  // Já sabido: não regrava.
  let writes = 0;
  const spy = { getMeta: (k) => mem.getMeta(k), setMeta: (k, v) => { writes += 1; return mem.setMeta(k, v); } };
  const b = createIsGame({});
  bindGameMemory(b, spy);
  assert.equal(b('jogocomanticheat'), true, 'um Cortex novo na mesma memória não reconheceu');
  b.learn('JOGOCOMANTICHEAT');
  assert.equal(writes, 0);
  b.learn('x'); // curto demais
  assert.equal(writes, 0);
  b.learn('Outro');
  assert.equal(writes, 1);
  // Teto de 200: os mais antigos saem.
  for (let i = 0; i < 250; i++) b.learn(`jogo-${i}`);
  const saved = JSON.parse(mem.getMeta('cortex.jogos-vistos'));
  assert.equal(saved.length, 200);
  assert.equal(saved[199], 'jogo-249');
  assert.ok(!saved.includes('jogocomanticheat'));
  // Meta estragado não derruba nada.
  mem.setMeta('cortex.jogos-vistos', '{{lixo');
  const c = createIsGame({});
  bindGameMemory(c, mem);
  assert.equal(c('qualquer'), false);
});

test('F2: ponta a ponta: a sonda aprende, o app reinicia, o Cortex novo não abre investigação da lentidão desse jogo', async () => {
  const { createIsGame, bindGameMemory } = require('../electron/cortex-host.cjs');
  const t = setup({});
  const g1 = createIsGame({}); bindGameMemory(g1, t.memory); g1.learn('JogoComAnticheat.exe');
  const g2 = createIsGame({}); bindGameMemory(g2, t.memory);
  const u = setup({ memory: { ok: true, memory: t.memory }, clock: t.clock, isGame: g2 });
  u.cortex.observeEvent({ kind: 'lentidao', at: T0, data: { kind: 'cpu', start: T0 - 10 * MIN, end: T0, peak: 97, minutes: 10, culprit: 'JogoComAnticheat.exe' } });
  await u.cortex.tick();
  assert.deepEqual(u.cortex.list({ limit: 10 }), []);
});

// ---- Correções da revisão (I1..I4, M-a..M-d) ----

const gameSlowAnomaly = (symptom, culprit, at = T0 - DAY) => ({ kind: 'lentidao', symptom, at, window: { from: at - 10 * MIN, to: at }, data: { culprit } });

test('I1: a lentidão do jogo é regra permanente: sem o jogo conhecido na partida fica aberta; quando o Cortex aprende o nome, o tique arquiva', async () => {
  const { createIsGame } = require('../electron/cortex-host.cjs');
  const isGame = createIsGame({});
  const t = setup({ isGame });
  const inv = seedOpen(t.memory, gameSlowAnomaly('cpu', 'JogoComAnticheat.exe'));
  const mem = seedOpen(t.memory, gameSlowAnomaly('mem', 'JogoComAnticheat.exe'));
  const curio = seedOpen(t.memory, { kind: 'curiosidade', symptom: 'disk', at: T0, window: { from: 0, to: 1 }, data: {} });
  await t.cortex.start({ timers: false });
  assert.ok(concl(t.memory, curio), 'a carga trivial (P4) é arquivada uma vez, na partida');
  assert.equal(concl(t.memory, inv), null, 'jogo ainda desconhecido: fica aberta');
  assert.ok(t.memory.getMeta('cortex.v01-arquivo'));
  isGame.learn('JogoComAnticheat.exe');
  t.clock.t += 10 * MIN;
  await t.cortex.tick();
  for (const i of [inv, mem]) {
    assert.equal(concl(t.memory, i).data.verdict.status, 'nao-resolvido');
    assert.match(t.memory.latest('pensamento', { inv: i }).data.text, /^Deixei de investigar/);
  }
});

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
  for (const end = performance.now() + 2000; copies === 0 && performance.now() < end;) await wait(10);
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
