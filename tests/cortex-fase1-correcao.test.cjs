'use strict';
// Fase 1, rodada de correção (fase1-review.md): laboratório antes da migração (I-1), corte da manutenção que o Windows
// pode não obedecer (I-2), P5 das sessões com a detecção de jogo do Cortex (I-3), alvo do Linux e autorização do
// "Fazer agora" (I-4) e os menores. Memória de verdade numa pasta temporária (fechada e apagada no fim); espera só por
// condição, nunca por tempo fixo.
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
const vm = require('node:vm');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');
const Salas = require('../src/cortex/salas.cjs');
const Host = require('../electron/cortex-host.cjs');
const Session = require('../src/session.js');
const { joined } = require('./helpers/fontes.cjs');

const MIN = 60000;
const DAY = 1440 * MIN;
const T0 = new Date(2026, 11, 2, 15, 0, 0).getTime();
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

const opened = [];
test.after(() => {
  for (const { mem, dir } of opened) {
    try { mem.close(); } catch { /* já fechada */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
function openMemory(clock) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cortex-correcao-'));
  const result = createMemory({ dir, now: () => clock.t });
  opened.push({ mem: result.memory, dir });
  return result;
}
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function setup({ clock = { t: T0 }, permission = 'sozinho', isGame, memory, extra = {} } = {}) {
  const result = memory || openMemory(clock);
  const env = { idle: 0, game: false, battery: false, busy: false, tempC: 50, lab: [], logs: [], emits: [], deepRuns: 0 };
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
async function goDeep(t, idle = 700) {
  t.env.idle = idle; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}
async function until(cond, max = 2000) { for (let i = 0; i < max && !cond(); i += 1) await new Promise((r) => setTimeout(r, 1)); return cond(); }
function dailyDone(t) { t.memory.setMeta('cortex.correlacoes', dayOf(t.clock.t)); t.memory.setMeta('cortex.manutencao', dayOf(t.clock.t)); }

/* ======================= I-1: laboratório antes da migração ======================= */

const ev = (n, mean, extra = {}) => ({ n, mean, wins: mean > 0 ? n : 0, losses: mean < 0 ? n : 0, guards: 0, lastAt: T0, lastVerdict: mean > 0 ? 'melhorou' : 'piorou', ...extra });
const LOCAL = () => ({ evidence: { 'perfepp=0': { n: 9, mean: 3.1, wins: 7, losses: 1, guards: 0, lastAt: T0 - DAY, lastVerdict: 'melhorou' }, 'minstate=100': ev(2, 1) }, tabu: ['boostmode=2'],
  runs: [{ at: T0 - 3 * DAY, headline: 'Ganho real confirmado: +3,1%', verdict: 'melhorou', arms: 8, combos: 2, autonomy: 'assistido', adopted: false }] });
function labResult(evidence, tabu, startedAt = T0 - 10 * MIN) {
  return { status: 'completed', startedAt, endedAt: startedAt + 9 * MIN, autonomy: 'assistido', goal: 'jogos', restoreFailed: false, adopted: null, combination: null, combos: [], log: [], evidence, tabu,
    arms: [{ key: 'perfepp=0', knob: 'perfepp', value: 0, verdict: 'piorou', compositeDelta: -2, results: { burst: { verdict: 'piorou', confidence: 'alta', deltaPct: -2 } } }] };
}

test('I-1: antes da migração o motor usa a cópia local (tabu respeitado) e a rodada não grava nada na memória do lab; depois a migração não perde nada', () => {
  const t = setup();
  const before = t.cortex.labMemory();
  assert.equal(before.migrated, false);
  assert.equal(before.ok, false, 'sem a migração, nada de "ok com memória vazia"');
  // A migração falha (disco cheio ou banco travado): o motor segue com a cópia local.
  const original = t.memory.record;
  t.memory.record = () => -1;
  const local = LOCAL();
  const source = t.cortex.labForRun(local);
  t.memory.record = original;
  assert.equal(source.eternal, false);
  assert.equal(source.evidence['perfepp=0'].n, 9);
  assert.deepEqual(source.tabu, ['boostmode=2'], 'o tabu acumulado continua valendo');
  assert.equal(t.memory.getMeta('cortex.lab.migrado'), null);
  // A rodada roda com a cópia local; nada vai para a memória do lab (só a prova no mapa).
  const after = { ...source.evidence, 'perfepp=0': { ...source.evidence['perfepp=0'], n: 10, losses: 2 } };
  assert.equal(t.cortex.labRemember(source, labResult(after, source.tabu), 'pessoa'), true);
  assert.equal(t.memory.list('laboratorio', { limit: 10 }).length, 0, 'nenhum delta calculado contra um estado vazio');
  assert.equal(t.memory.list('rodada', { limit: 10 }).length, 0);
  assert.equal(t.memory.events({ kind: 'lab' }).length, 1, 'a prova experimental continua');
  // A tela guardou o resultado no local (como antes da fusão) e a migração dá certo na próxima vez.
  const localNow = { evidence: after, tabu: source.tabu, runs: [{ at: T0 - 10 * MIN, headline: 'x', verdict: 'sem-diferenca', arms: 1, combos: 0, autonomy: 'assistido', adopted: false }, ...local.runs] };
  const next = t.cortex.labForRun(localNow);
  assert.equal(next.eternal, true, 'migrou no começo da rodada seguinte');
  assert.equal(next.evidence['perfepp=0'].n, 10, 'nada perdido');
  assert.equal(t.cortex.labMemory().runs.length, 2);
  assert.equal(t.cortex.labMemory().migrated, true);
});

test('I-1: a migração junta, nunca regride (evidência gravada antes não cobre a contagem maior do local; tabu é união)', () => {
  const t = setup();
  // Registro antigo, de uma rodada que começou de um estado vazio (n:1), gravado antes da migração.
  assert.ok(t.memory.record('laboratorio', { data: { origem: 'pessoa', evidence: { 'perfepp=0': ev(1, -2) }, tabu: ['mincores=100'] } }) > 0);
  assert.deepEqual(t.cortex.migrateLab(LOCAL()), { ok: true, migrated: 1 });
  const mem = t.cortex.labMemory();
  assert.equal(mem.evidence['perfepp=0'].n, 9, 'n:9 do local não vira n:1');
  assert.equal(mem.evidence['perfepp=0'].wins, 7);
  assert.deepEqual([...mem.tabu].sort(), ['boostmode=2', 'mincores=100']);
  // Depois da migração, uma rodada normal (que partiu da memória dobrada) continua vencendo.
  t.cortex.labRemember(mem, labResult({ ...mem.evidence, 'perfepp=0': { ...mem.evidence['perfepp=0'], n: 10 } }, mem.tabu), 'pessoa');
  assert.equal(t.cortex.labMemory().evidence['perfepp=0'].n, 10);
});

test('I-1: "Recomeçar do zero" antes da migração continua sendo um recomeço depois dela', () => {
  const t = setup();
  assert.equal(t.cortex.labRestart(), true);
  assert.deepEqual(t.cortex.migrateLab(LOCAL()), { ok: true, migrated: 1 });
  const mem = t.cortex.labMemory();
  assert.deepEqual(mem.evidence, {}, 'a evidência de antes do recomeço não volta');
  assert.deepEqual(mem.tabu, []);
  assert.equal(mem.runs.filter((r) => !r.recomeco).length, 1, 'as rodadas antigas entram no histórico');
  assert.ok(mem.runs.some((r) => r.recomeco), 'e o recomeço aparece nele');
});

test('I-1: o processo principal e a tela seguem a regra (migra no começo da rodada; sem a marca, guarda e recomeça no local)', () => {
  const main = joined('main.cjs');
  assert.match(main, /const source = (?:nx\.)?cortex\.labForRun\(\{ evidence: options\?\.evidence, tabu: options\?\.tabu, runs: options\?\.runs \}\);\s*const memory = NexoLab\.sanitizeMemory\(source\.evidence, source\.tabu\);/);
  assert.match(main, /const sourceLab = (?:nx\.)?cortex\.labForRun\(\{ evidence: options\?\.labMemory\?\.evidence, tabu: options\?\.labMemory\?\.tabu, runs: options\?\.labMemory\?\.runs \}\);/);
  const lab = read('src/view-lab.js');
  assert.match(lab, /evidence: mem\.evidence, tabu: mem\.tabu, runs: mem\.runs \}\)/);
  assert.match(lab, /if \(labView\?\.migrated && !migrated\(\)\)/, 'a marca local segue a memória do Cortex');
  assert.match(lab, /if \(!migrated\(\)\) \{ const mem = memory\(\); saveMemory\(\{ evidence: \{\}, tabu: \[\], runs: mem\.runs \}\); \}/, 'recomeço antes da migração também zera o local');
  assert.match(read('src/view-optimizer.js'), /labMemory: \{ evidence: memory\.evidence, tabu: memory\.tabu, runs: memory\.runs \}/);
});

/* ======================= I-2: corte da manutenção ======================= */

function healthEnv(env, { verify = () => true, still = () => false } = {}) {
  env.health = { runs: [], cancels: 0, hold: null, verifies: 0, stillCalls: 0, result: { ok: true, code: 0, resumo: 'concluído' } };
  return {
    health: {
      platform: 'win32',
      drives: async () => [],
      windowsLast: async () => ({}),
      canElevateSilently: async () => true,
      run: async (skill, target) => { env.health.runs.push([skill, target]); if (env.health.hold) await env.health.hold; return env.health.result; },
      cancel: () => { env.health.cancels += 1; if (env.health.release) env.health.release(); },
      verifyStopped: async () => { env.health.verifies += 1; return verify(); },
      stillRunning: async () => { env.health.stillCalls += 1; return still(); }
    },
    watchMs: 5,
    deepRun: async () => { env.deepRuns += 1; return { at: T0, findings: [] }; }, deepCancel: () => {}
  };
}

test('I-2: a manutenção sozinha só começa com uma janela parada longa (20 min), nunca logo depois da pessoa mexer', async () => {
  const t = setup({ extra: (env) => healthEnv(env) });
  dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(T0)); // a verificação completa não entra na frente
  await goDeep(t, 700); // profundo (10 min parado), mas ainda não 20
  for (let i = 0; i < 3; i += 1) await t.cortex.tick();
  assert.equal(t.env.health.runs.length, 0, 'janela curta: não começa');
  t.env.idle = 1300;
  await t.cortex.tick();
  assert.deepEqual(t.env.health.runs, [['sfc', null]]);
});

async function cutRun(t) {
  t.env.health.hold = new Promise((resolve) => { t.env.health.release = () => { t.env.health.result = { ok: false, cortada: true }; resolve(); }; });
  const ticking = t.cortex.tick();
  assert.ok(await until(() => t.env.health.runs.length > 0), 'a manutenção começou');
  t.env.idle = 0;
  await t.cortex.checkRhythm(); // a pessoa voltou
  await ticking;
  // A conferência espera a próxima janela do ritmo profundo (re-revisão 2, n2-2): nada roda com a pessoa de volta.
  assert.equal(t.env.health.verifies, 0, 'com a pessoa de volta, não confere');
  assert.equal(t.memory.events({ kind: 'manutencao' }).length, 0, 'o resultado fica pendente');
  t.clock.t += 11 * MIN;
  await goDeep(t, 1300);
  await t.cortex.tick();
  assert.ok(await until(() => t.memory.events({ kind: 'manutencao' }).length > 0), 'a conferência gravou o resultado');
}

test('I-2: corte conferido: o Windows parou mesmo, grava "cortada" e narra que parou', async () => {
  const t = setup({ extra: (env) => healthEnv(env, { verify: () => true }) });
  dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(T0));
  await goDeep(t, 1300);
  await cutRun(t);
  assert.equal(t.env.health.cancels, 1);
  assert.equal(t.env.health.verifies, 1, 'conferiu se o trabalho do Windows parou');
  const evRow = t.memory.events({ kind: 'manutencao' })[0];
  assert.equal(evRow.data.cortada, true);
  assert.equal(evRow.data.status, 'cortada');
  const thought = t.memory.list('pensamento', { limit: 10 }).find((r) => r.data.step && r.data.step.instrumento === 'saude');
  assert.match(thought.data.text, /^Parei de conferir os arquivos do sistema/);
});

test('I-2: corte sem confirmação: grava "cancelamento-pedido", narra a verdade e não começa nada pesado enquanto o Windows termina', async () => {
  let still = true;
  const t = setup({ extra: (env) => healthEnv(env, { verify: () => false, still: () => still }) });
  dailyDone(t);
  await goDeep(t, 1300);
  t.memory.setMeta('cortex.analise.dia', dayOf(T0));
  await cutRun(t);
  const evRow = t.memory.events({ kind: 'manutencao' })[0];
  assert.equal(evRow.data.status, 'cancelamento-pedido');
  assert.notEqual(evRow.data.cortada, true, 'não diz que parou');
  const thought = t.memory.list('pensamento', { limit: 10 }).find((r) => r.data.step && r.data.step.instrumento === 'saude');
  assert.match(thought.data.text, /Pedi para o Windows parar; ele pode levar alguns minutos para encerrar/);
  // Enquanto o trabalho do Windows continua, nada pesado do Cortex começa (nem a verificação completa).
  t.memory.setMeta('cortex.analise.dia', null);
  t.clock.t += 6 * MIN; // ainda dentro do teto (rodada 2, N-1: 90 min no SFC); a verificação completa estaria livre
  for (const b of ['single', 'multi', 'burst', 'memory', 'latency', 'timer', 'disk']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], median: 100, at: t.clock.t }));
  dailyDone(t);
  await goDeep(t, 1300);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 0, 'o Windows ainda está terminando: o Cortex espera');
  assert.equal(t.env.health.runs.length, 1);
  still = false;
  t.clock.t += 6 * MIN; // passou a espera entre conferências (5 min, só no profundo)
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1, 'o Windows terminou: o Cortex volta a trabalhar');
});

test('I-2: o processo principal confere o serviço depois de matar o cliente (TiWorker/sfc, defrag/defragsvc)', () => {
  const main = joined('main.cjs');
  assert.match(main, /verifyStopped: async \(skill\) =>/);
  assert.match(main, /stillRunning: async \(skill\) =>/);
  assert.match(main, /TiWorker/);
  assert.match(main, /defragsvc/);
});

/* ======================= I-3: P5 das sessões com a detecção de jogo do Cortex ======================= */

const rec = (extra = {}, report = {}) => ({ id: 's', startedAt: T0 - 40 * MIN, endedAt: T0, report: { meta: { durationS: 2400, probes: 480 }, game: null, foreground: [{ name: 'chrome.exe', seconds: 2300, isGame: false }], findings: [], bottleneck: { verdict: 'cpu-thread' }, ...report }, ...extra });

test('I-3: a sessão é de jogo pela mesma detecção do Cortex: biblioteca, nomes aprendidos, gameId, tela cheia/sem borda e primeiro plano nulo', () => {
  const clock = { t: T0 };
  const { memory } = openMemory(clock);
  memory.setMeta('cortex.jogos-vistos', JSON.stringify(['lumenvale']));
  const isGame = Host.createIsGame({ matchName: (n) => (/aurora/i.test(n) ? { kind: 'game' } : null), classify: (fg) => Session.classifyForeground(fg) });
  Host.bindGameMemory(isGame, memory);
  assert.equal(Salas.sessionIsGame(rec({}, { game: { name: 'X' } }), isGame), true, 'o relatório nomeou o jogo');
  assert.equal(Salas.sessionIsGame(rec({ gameId: 'steam-1' }), isGame), true, 'sessão automática do observador de jogos');
  assert.equal(Salas.sessionIsGame(rec({}, { foreground: [{ name: 'AuroraDrift.exe', seconds: 2300, isGame: false }] }), isGame), true, 'jogo da biblioteca');
  assert.equal(Salas.sessionIsGame(rec({}, { foreground: [{ name: 'LumenVale.exe', seconds: 2300, isGame: false }] }), isGame), true, 'nome que a sonda já aprendeu (cortex.jogos-vistos)');
  assert.equal(Salas.sessionIsGame(rec({ focus: { probes: 480, nulo: 10, telaCheia: [{ name: 'Something.exe', n: 300 }] } }), isGame), true, 'janela sem borda ou tela cheia');
  assert.equal(Salas.sessionIsGame(rec({ focus: { probes: 480, nulo: 10, telaCheia: [{ name: 'vlc.exe', n: 300 }] } }), isGame), false, 'player em tela cheia não é jogo');
  assert.equal(Salas.sessionIsGame(rec({ focus: { probes: 480, nulo: 300, telaCheia: [] } }), isGame), true, 'primeiro plano nulo na maior parte = jogo');
  assert.equal(Salas.sessionIsGame(rec({}, { foreground: [], meta: { durationS: 2400, probes: 0 } }), isGame), true, 'sem primeiro plano nenhum (sonda desligada): conta como jogo');
  assert.equal(Salas.sessionIsGame(rec({ focus: { probes: 480, nulo: 10, telaCheia: [] } }), isGame), false, 'navegador em janela: não é jogo');
});

test('I-3: sessão com gameId (sem o jogo no relatório) e veredito de carga não abre; a mesma sessão no navegador abre', async () => {
  const isGame = (name) => /auroradrift/i.test(String(name || ''));
  const t = setup({ isGame });
  const payload = (id, extra) => { const r = { ...rec(extra), id }; return { id, summary: { game: null, meta: r.report.meta, findings: [], bottleneck: r.report.bottleneck, fps: null }, record: r, samples: [] }; };
  t.cortex.observeSession(payload('jogo', { gameId: 'steam-1' }));
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0, 'a carga do jogo não abre');
  assert.equal(t.memory.events({ kind: 'sessao' })[0].data.jogo, true);
  t.cortex.observeSession(payload('nav', { focus: { probes: 480, nulo: 0, telaCheia: [] } }));
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 })[0].symptom, 'cpu', 'fora de jogo continua abrindo');
});

test('I-3: a sonda manda a tela cheia e a sala guarda o foco da sessão (nulo, tela cheia)', () => {
  assert.match(read('electron/probe.cjs'), /fullscreen: foreground\.fullscreen === true/);
  const src = read('src/view-sessions.js');
  assert.match(src, /focus: focusOf\(finished\.probes\)/);
  assert.match(src, /function focusOf\(probes\)/);
});

/* ======================= I-4: Linux e autorização do "Fazer agora" ======================= */

function adminHealth(env, { drives = [{ letter: '/home', media: 'SSD' }], platform = 'linux' } = {}) {
  env.health = { runs: [] };
  return { health: { platform, drives: async () => drives, windowsLast: async () => ({}), canElevateSilently: async () => false, run: async (s, x) => { env.health.runs.push([s, x]); return { ok: true }; }, cancel: () => {} } };
}

test('I-4: no Linux o ponto de montagem fica como é; o "Fazer agora" gasta a aprovação na hora e o cartão volta se ele nunca rodar', async () => {
  const t = setup({ extra: (env) => adminHealth(env) });
  dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(T0));
  await goDeep(t, 1300);
  await t.cortex.tick();
  const ask = t.cortex.toolAsk();
  assert.equal(ask.action.target, 'otimizar-unidade:/home');
  const answer = t.cortex.answerTool(ask.id, true);
  assert.deepEqual(answer.runNow, { skill: 'otimizar-unidade', target: '/home' });
  assert.ok(Number(t.memory.getMeta('cortex.instrumento.usado.manutencao:otimizar-unidade:/home')) >= ask.id, 'aprovação gasta no "Fazer agora" (a desta ferramenta, rodada 2 n-1)');
  // A tela fechou antes de rodar: no dia seguinte o cartão volta (nada fica preso em "sim").
  t.clock.t += DAY;
  dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(t.clock.t));
  await goDeep(t, 1300);
  await t.cortex.tick();
  const again = t.cortex.toolAsk();
  assert.ok(again && again.id > ask.id, 'o cartão volta');
  // A pessoa faz: o alvo minúsculo bate com o pedido e com a cadência.
  t.cortex.observeHealth({ skill: 'otimizar-unidade', target: '/home', ok: true }, 'pessoa');
  assert.equal(t.cortex.toolAsk(), null, 'o cartão pendente fecha (m-8)');
  assert.equal(Salas.healthDue({ skill: 'otimizar-unidade', target: '/home', now: t.clock.t, history: t.memory.events({ kind: 'manutencao' }) }).due, false);
  const main = joined('main.cjs');
  assert.match(main, /const target = typeof driveLetter === 'string' \? \(\/\^\[A-Z\]\$\/i\.test\(driveLetter\) \? driveLetter\.toUpperCase\(\) : driveLetter\)\.slice\(0, 120\) : null;/);
});

test('I-4: aprovação do "pedir" que não foi usada vence em 3 dias', async () => {
  const t = setup({ permission: 'pedir', extra: (env) => ({ ...healthEnv(env), health: { ...healthEnv(env).health, canElevateSilently: async () => true } }) });
  dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(T0));
  await goDeep(t, 1300);
  await t.cortex.tick();
  const ask = t.cortex.toolAsk();
  t.cortex.answerTool(ask.id, true);
  t.clock.t += 4 * DAY;
  dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(t.clock.t));
  t.env.busy = true; // nenhuma janela parada usou a aprovação
  await t.cortex.tick();
  t.env.busy = false;
  await goDeep(t, 1300);
  await t.cortex.tick();
  assert.equal(t.env.health.runs.length, 0, 'aprovação vencida não roda');
  assert.ok(t.cortex.toolAsk() && t.cortex.toolAsk().id > ask.id, 'pede de novo');
});

/* ======================= Menores ======================= */

test('m-1: atalho para uma seção dentro da sala rola até ela (e não volta para as abas)', () => {
  const emitted = []; const parts = [];
  const context = {
    Nexo: { state: { view: 'home' }, emit: (n, v) => emitted.push([n, v]), showCortexPart: (part, opts) => parts.push([part, opts]) },
    $$: () => [], $: (sel) => (sel === '#stage' ? { scrollTo() {} } : null), setText() {},
    document: { body: { dataset: {}, classList: { toggle() {} } }, getElementById: () => null, addEventListener() {}, activeElement: null },
    desktopBridge: null, localStorage: { getItem: () => null, setItem() {} }, escapeHtml: (s) => String(s), window: { NexoRailTheme: require('../src/rail-theme.js') }
  };
  vm.createContext(context);
  vm.runInContext(read('src/ui-kit.js'), context);
  context.Nexo.go('lab', { anchor: 'scan-sheet' });
  assert.equal(JSON.stringify(parts.at(-1)), JSON.stringify(['laboratorio', { scroll: true, anchor: 'scan-sheet' }]));
  const cortex = joined('src/view-cortex.js');
  assert.match(cortex, /function scrollToTarget\(\)/);
  assert.match(cortex, /scrollTarget = anchor \|\| null/);
  assert.match(read('src/feats-3.js'), /const scrollTo = \(view, id\) => \(\) => \{ Nexo\.go\(view, \{ anchor: id \}\); \};/);
  assert.match(read('src/view-net.js'), /Nexo\.go\('maintenance', \{ anchor: 'net-doctor' \}\)/);
  assert.match(read('src/view-scan.js'), /Nexo\.go\('lab', \{ anchor: 'scan-sheet' \}\)/);
});

test('m-2/m-3: índice de eventos por tipo; lote que perde a transação no meio lança e não grava a marca', () => {
  const clock = { t: T0 };
  const { memory } = openMemory(clock);
  const idx = memory._db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_eventos_kind'").get();
  assert.ok(idx, 'idx_eventos_kind');
  assert.throws(() => memory.batch(() => {
    memory.addEvent({ kind: 'y', at: T0, data: {} });
    memory._db.exec('ROLLBACK'); // o SQLite desfaz sozinho (SQLITE_FULL/IOERR)
    if (!(memory.addEvent({ kind: 'y', at: T0, data: {} }) > 0)) throw new Error('a escrita falhou');
    memory.setMeta('marca-y', '1');
  }));
  assert.equal(memory.countEvents('y'), 0, 'nada ficou em modo autocommit');
  assert.equal(memory.getMeta('marca-y'), null);
  // Erro de escrita dentro do lote (até na câmera) desfaz o lote inteiro.
  assert.throws(() => memory.batch(() => { memory.addEvent({ kind: 'z', at: T0, data: {} }); memory.camera.put('c', [{ t: T0, bad: 1n }]); }));
  assert.equal(memory.countEvents('z'), 0);
});

test('m-4/m-5/m-9: sinais do SFC com o nome certo; corte espera 3 dias; recusa espera 7 (unidade) ou 30 (SFC); saída do console em CP850', () => {
  assert.equal(Salas.SFC_SIGNALS.crashes, 'programas que fecharam sozinhos');
  assert.equal(Salas.SFC_SIGNALS['tela-azul'], 'telas azuis');
  const H = (skill, target, at, extra) => ({ at, data: { skill, target, origem: 'cortex', ok: false, ...extra } });
  const due = (o) => Salas.healthDue({ now: T0, history: [], windowsLast: {}, deep: null, ...o }).due;
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 2 * DAY, { cortada: true, status: 'cortada' })] }), false, 'corte: espera 3 dias');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 4 * DAY, { cortada: true, status: 'cortada' })] }), true);
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 2 * DAY, { status: 'cancelamento-pedido' })] }), false);
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 8 * DAY, { declined: true })] }), true, 'recusa na unidade: 7 dias');
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 20 * DAY, { declined: true })] }), false, 'recusa no SFC: 30 dias');
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 31 * DAY, { declined: true })] }), true);
  assert.match(Salas.toolText(Buffer.from([0x4f, 0x74, 0x69, 0x6d, 0x69, 0x7a, 0x61, 0x87, 0xc6, 0x6f])), /Otimização/);
  assert.match(read('PRIVACIDADE.md'), /programas que fecharam sozinhos/);
  assert.doesNotMatch(read('PRIVACIDADE.md'), /viu travamentos/);
  assert.match(read('PRIVACY.md'), /programs that closed on their own/);
  assert.match(read('src/view-maintenance.js'), /7 dias na unidade e 30 dias no SFC/);
});

test('m-6/m-8: o aviso da manutenção leva o id e o modo; a tela põe no Diário pelo modo real, inclusive o que ficou com a janela fechada; "Só observar" fecha os cartões', async () => {
  const t = setup({ permission: 'pedir', extra: (env) => healthEnv(env) });
  dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(T0));
  await goDeep(t, 1300);
  await t.cortex.tick();
  assert.equal(t.cortex.toolAsk().action.type, 'manutencao');
  t.cortex.setSettings({ permission: 'observar' });
  assert.equal(t.cortex.toolAsk(), null, 'trocar para "Só observar" fecha o cartão de manutenção');
  const s = setup({ permission: 'pedir', extra: (env) => healthEnv(env) });
  dailyDone(s);
  s.memory.setMeta('cortex.analise.dia', dayOf(T0));
  await goDeep(s, 1300);
  await s.cortex.tick();
  s.cortex.answerTool(s.cortex.toolAsk().id, true);
  await s.cortex.tick();
  const emitted = s.env.emits.map((e) => e.payload && e.payload.saude).filter(Boolean).pop();
  assert.ok(emitted.id > 0);
  assert.equal(emitted.permission, 'pedir');
  const items = (await s.cortex.healthView()).items;
  assert.ok(items[0].id > 0, 'a sala recebe o id (a tela põe no Diário o que ficou para trás)');
  const page = joined('src/view-cortex.js');
  assert.match(page, /HEALTH_JOURNAL_KEY = 'nexo-saude-diario-ate'/);
  assert.match(page, /no modo "\$\{MODE_NAME\[h\.permission \|\| h\.modo\] \|\| 'Testar sozinho com o PC parado'\}"/);
  assert.match(page, /async function catchUpHealthJournal\(\)/);
});

test('m-7: Linux: o fstrim.timer do sistema conta como otimização; HD fica de fora; o fstrim é procurado em /usr/sbin e /sbin', () => {
  assert.equal(Salas.systemdLast('Tue 2026-12-01 00:12:03 -03'), new Date('2026-12-01T00:12:03-03:00').getTime());
  assert.equal(Salas.systemdLast('n/a'), null);
  assert.equal(Salas.systemdLast(''), null);
  const main = joined('main.cjs');
  assert.match(main, /fstrim\.timer/);
  assert.match(main, /\['\/usr\/sbin\/fstrim', '\/sbin\/fstrim'\]/);
  assert.match(main, /IS_LINUX && d\.media === 'HDD'/);
});

test('m-10 e relatório no visual do Cortex: o apagar diz que o laboratório continua sabendo; o diálogo da sessão ganha o traço do Cortex', () => {
  assert.match(read('src/view-settings.js'), /o laboratório continua sabendo o que aprendeu/);
  assert.match(read('src/ui-kit.js'), /Nexo\.dialog = function dialog\(\{ title, html = '', actions = \[\], dismissible = true, wide = false, className = '' \}\)/);
  assert.match(read('src/view-sessions.js'), /className: Nexo\.state\.view === 'cortex' \? 'cx-modal' : ''/);
  assert.match(read('cortex.css'), /body\[data-view="cortex"\] \.modal\.cx-modal \{/);
});
