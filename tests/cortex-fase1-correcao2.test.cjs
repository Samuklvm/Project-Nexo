'use strict';
// Fase 1, rodada de correção 2 (re-revisão em fase1-review.md): a espera "o Windows ainda está terminando" tem teto,
// é barata e sobrevive a reabrir o app (N-1); aprovação gasta por ferramenta (n-1); conferência do corte em segundo
// plano e o "parar" só no que o Cortex começou (n-2); prazo de 3 dias só nas ferramentas da Saúde (n-3).
// Memória de verdade numa pasta temporária (fechada e apagada no fim); espera só por condição.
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

const MIN = 60000;
const DAY = 1440 * MIN;
const T0 = new Date(2026, 11, 3, 15, 0, 0).getTime();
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cortex-correcao2-'));
  const result = createMemory({ dir, now: () => clock.t });
  opened.push({ mem: result.memory, dir });
  return result;
}
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function until(cond, max = 2000) { for (let i = 0; i < max && !cond(); i += 1) await new Promise((r) => setTimeout(r, 1)); return cond(); }

/** Saúde falsa: o corte pode ser conferido ou não; stillRunning conta as leituras (true, false ou lança). */
function makeCortex({ clock, memory, permission = 'sozinho', verify = async () => false, still = async () => true, drives = [] }) {
  const env = { idle: 0, game: false, battery: false, busy: false, tempC: 50, emits: [], logs: [], deepRuns: 0, lab: [],
    health: { runs: [], cancels: 0, stillCalls: 0, verifies: 0, hold: null, result: { ok: true, code: 0, resumo: 'ok' } } };
  const cortex = Cortex.createCortex({
    memory, platform: 'win32',
    sample: async () => ({ tempC: env.tempC, onBattery: env.battery }),
    rhythm: createRhythm(), now: () => clock.t,
    idleSec: () => env.idle, gameInForeground: async () => env.game,
    onBattery: () => env.battery, busy: () => env.busy,
    bench: async () => 100, quiet: async () => ({ ok: true }),
    labRun: async (opts) => { env.lab.push(opts); return { status: 'completed', arms: [], combos: [] }; }, labCancel: () => {},
    deepRun: async () => { env.deepRuns += 1; return { at: clock.t, findings: [] }; }, deepCancel: () => {},
    health: {
      platform: 'win32', drives: async () => drives, windowsLast: async () => ({}), canElevateSilently: async () => true,
      run: async (skill, target) => { env.health.runs.push([skill, target]); if (env.health.hold) await env.health.hold; return env.health.result; },
      cancel: () => { env.health.cancels += 1; if (env.health.release) env.health.release(); },
      verifyStopped: async (skill) => { env.health.verifies += 1; return verify(skill); },
      stillRunning: async (skill) => { env.health.stillCalls += 1; return still(skill); }
    },
    watchMs: 5,
    emit: (channel, payload) => env.emits.push({ channel, payload }), log: (entry) => env.logs.push(entry)
  });
  if (permission) assert.equal(cortex.setSettings({ permission, maxRisk: 'baixo' }).ok, true);
  return { cortex, memory: memory.memory, clock, env };
}
function freshRefs(t) { for (const b of ['single', 'multi', 'burst', 'memory', 'latency', 'timer', 'disk']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], median: 100, at: t.clock.t })); }
function dailyDone(t) { t.memory.setMeta('cortex.correlacoes', dayOf(t.clock.t)); t.memory.setMeta('cortex.manutencao', dayOf(t.clock.t)); }
async function goDeep(t, idle = 1300) {
  t.env.idle = idle; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}
async function goLight(t) { t.env.idle = 0; await t.cortex.checkRhythm(); assert.equal(t.cortex.rhythm().state, 'leve'); }

/** Corta um SFC do Cortex com a pessoa voltando; a conferência fica pendente (nada roda com ela no PC). */
async function cutOnly(t) {
  freshRefs(t); dailyDone(t);
  t.memory.setMeta('cortex.analise.dia', dayOf(t.clock.t));
  await goDeep(t);
  t.env.health.hold = new Promise((resolve) => { t.env.health.release = () => { t.env.health.result = { ok: false, cortada: true }; resolve(); }; });
  const ticking = t.cortex.tick();
  assert.ok(await until(() => t.env.health.runs.length > 0), 'a manutenção começou');
  await goLight(t); // a pessoa voltou
  await ticking;
}
/** A conferência do corte roda na próxima janela do ritmo profundo (n2-2) e grava o resultado. */
async function settleCut(t) {
  t.clock.t += 6 * MIN;
  await goDeep(t);
  await t.cortex.tick();
  assert.ok(await until(() => t.memory.events({ kind: 'manutencao' }).length > 0), 'a conferência gravou o resultado');
  await goLight(t);
}
async function cutSfc(t) { await cutOnly(t); await settleCut(t); }
/** Um dia livre para o trabalho pesado: a verificação completa pode rodar (é o "pesado" que a espera segura). */
function heavyReady(t) { t.memory.setMeta('cortex.analise.dia', null); freshRefs(t); dailyDone(t); }

test('N-1: com o Windows "sempre rodando", a espera acaba no teto (90 min no SFC), narrada uma vez; só no profundo e no máximo a cada 5 min', async () => {
  const clock = { t: T0 };
  const t = makeCortex({ clock, memory: openMemory(clock), still: async () => true });
  await cutSfc(t);
  assert.equal(t.memory.events({ kind: 'manutencao' })[0].data.status, 'cancelamento-pedido');
  // No leve, nenhuma conferência (nada de PowerShell com a pessoa usando o PC), por mais tempo que passe.
  const calls0 = t.env.health.stillCalls;
  for (let i = 0; i < 5; i += 1) { clock.t += 10 * MIN; await t.cortex.tick(); }
  assert.equal(t.env.health.stillCalls, calls0, 'no ritmo leve não confere');
  // No profundo, no máximo a cada 5 min.
  heavyReady(t);
  await goDeep(t);
  await t.cortex.tick(); await t.cortex.tick(); await t.cortex.tick();
  assert.ok(t.env.health.stillCalls - calls0 <= 1, `conferências demais: ${t.env.health.stillCalls - calls0}`);
  assert.equal(t.env.deepRuns, 0, 'ainda esperando: nada pesado');
  // Passou do teto: solta, narra uma vez e volta ao trabalho pesado.
  clock.t = T0 + 95 * MIN;
  heavyReady(t);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1, 'depois do teto, o Cortex volta a trabalhar');
  const notes = t.memory.list('pensamento', { limit: 50 }).filter((r) => r.data.step && r.data.step.type === 'espera-fim');
  assert.equal(notes.length, 1, 'narra uma vez');
  assert.match(notes[0].data.text, /90 min/);
  await t.cortex.tick();
  assert.equal(t.memory.list('pensamento', { limit: 50 }).filter((r) => r.data.step && r.data.step.type === 'espera-fim').length, 1);
});

test('N-1: leitura que falha é "não sei": depois de 3 falhas seguidas a espera acaba', async () => {
  const clock = { t: T0 };
  const t = makeCortex({ clock, memory: openMemory(clock), still: async () => { throw new Error('PowerShell bloqueado'); } });
  await cutSfc(t);
  const calls0 = t.env.health.stillCalls;
  for (let i = 0; i < 3; i += 1) {
    clock.t += 6 * MIN; heavyReady(t);
    await goDeep(t);
    await t.cortex.tick();
  }
  assert.equal(t.env.health.stillCalls - calls0, 3);
  assert.equal(t.env.deepRuns, 1, 'na terceira falha seguida, solta (e o trabalho pesado volta)');
  assert.ok(t.env.logs.some((l) => /não consegui ler/i.test(l.message)));
});

test('N-1: a espera sobrevive a reabrir o app (fica no meta) e só segura o pesado: investigações seguem', async () => {
  const clock = { t: T0 };
  const mem = openMemory(clock);
  const first = makeCortex({ clock, memory: mem, still: async () => true });
  await cutSfc(first);
  assert.ok(mem.memory.getMeta('cortex.saude.espera'), 'a espera está no meta');
  first.cortex.stop();
  // Reabriu o app: um Cortex novo na mesma memória continua esperando.
  const t = makeCortex({ clock, memory: mem, still: async () => true });
  clock.t += 10 * MIN;
  heavyReady(t);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 0, 'continua esperando depois de reabrir');
  // As investigações não param: uma lentidão abre investigação mesmo durante a espera.
  t.cortex.observeEvent({ kind: 'lentidao', at: clock.t, data: { kind: 'cpu', start: clock.t - 10 * MIN, end: clock.t, peak: 97, minutes: 10, culprit: null } });
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 1, 'a investigação abre durante a espera');
});

test('N-1: o processo principal mede a CPU usada no intervalo (não só se o processo existe) e falha de leitura é "não sei"', () => {
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /TrustedInstaller/);
  assert.match(main, /Start-Sleep/);
  assert.match(main, /throw new Error\('não consegui ler o trabalho do Windows'\)/);
  assert.doesNotMatch(main, /return code !== 0 \|\| \/true\/i\.test\(stdout\)/);
});

test('n-1: o "Fazer agora" e a manutenção da pessoa gastam só a aprovação daquela ferramenta (a da verificação completa continua valendo)', async () => {
  const clock = { t: T0 };
  const t = makeCortex({ clock, memory: openMemory(clock), permission: 'pedir' });
  freshRefs(t); dailyDone(t);
  t.env.idle = 700; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  await t.cortex.tick(); // pede a verificação completa
  const deepAsk = t.cortex.toolAsk();
  assert.equal(deepAsk.action.type, 'analise');
  t.cortex.answerTool(deepAsk.id, true);
  // Depois, um pedido de manutenção é aprovado e a pessoa faz pela sala.
  const id = t.memory.record('pedido', { data: { origem: 'instrumento', action: { type: 'manutencao', target: 'sfc:', skill: 'sfc', drive: null, needsAdmin: true }, status: 'pendente', text: 'x' } });
  const answer = t.cortex.answerTool(id, true);
  assert.ok(answer.runNow);
  t.cortex.observeHealth({ skill: 'sfc', target: null, ok: true }, 'pessoa');
  t.env.busy = false;
  t.memory.setMeta('cortex.analise.dia', null);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1, 'a aprovação da verificação completa não foi gasta pela manutenção');
});

test('n-2 / n2-2: o Cortex solta a vez na hora e a conferência do corte espera o ritmo profundo (nada de PowerShell com a pessoa no PC)', async () => {
  const clock = { t: T0 };
  const t = makeCortex({ clock, memory: openMemory(clock), verify: async () => true, still: async () => false });
  await cutOnly(t);
  assert.equal(t.cortex.rhythm().testando, null, 'a vez foi solta na hora');
  assert.equal(t.env.health.verifies, 0, 'com a pessoa de volta, nenhuma conferência');
  assert.equal(t.memory.events({ kind: 'manutencao' }).length, 0, 'o resultado fica pendente');
  const wait = JSON.parse(t.memory.getMeta('cortex.saude.espera'));
  assert.equal(wait.pendente.target, null);
  // No leve, por mais tempo que passe (dentro do teto), continua sem conferir e segurando o pesado.
  for (let i = 0; i < 4; i += 1) { clock.t += 10 * MIN; await t.cortex.tick(); }
  assert.equal(t.env.health.verifies, 0);
  assert.equal(t.env.health.stillCalls, 0);
  // Na próxima janela profunda: confere uma vez, grava "cortada" e solta a espera.
  heavyReady(t);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.health.verifies, 1);
  assert.equal(t.memory.events({ kind: 'manutencao' }).length, 1);
  assert.equal(t.memory.events({ kind: 'manutencao' })[0].data.status, 'cortada');
  assert.equal(t.memory.getMeta('cortex.saude.espera'), null, 'o Windows parou: a espera acabou');
  const pause = t.memory.list('pensamento', { limit: 20 }).find((r) => r.data.step && r.data.step.type === 'pausa' && r.data.step.instrumento === 'saude');
  assert.match(pause.data.text, /^Parei de conferir os arquivos do sistema/);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1, 'livre: o pesado volta');
});

test('n2-2: corte não conferido segue esperando; o teto vencendo com a conferência pendente grava "cancelamento-pedido"', async () => {
  const clock = { t: T0 };
  const t = makeCortex({ clock, memory: openMemory(clock), verify: async () => false, still: async () => true });
  await cutSfc(t);
  assert.equal(t.memory.events({ kind: 'manutencao' })[0].data.status, 'cancelamento-pedido');
  assert.ok(t.memory.getMeta('cortex.saude.espera'), 'não parou: continua esperando');
  // Outro corte que nunca chega a ser conferido: o teto encerra e grava o cancelamento pedido.
  const c2 = { t: T0 };
  const u = makeCortex({ clock: c2, memory: openMemory(c2), verify: async () => true });
  await cutOnly(u);
  c2.t += 95 * MIN;
  heavyReady(u);
  await goDeep(u);
  await u.cortex.tick();
  assert.equal(u.env.health.verifies, 0, 'passou do teto: nem confere');
  assert.equal(u.memory.events({ kind: 'manutencao' })[0].data.status, 'cancelamento-pedido');
  assert.equal(u.env.deepRuns, 1);
});

test('n2-1: espera gravada com hora no futuro (o relógio voltou 2 dias) vale como vencida', async () => {
  const clock = { t: T0 };
  const mem = openMemory(clock);
  const first = makeCortex({ clock, memory: mem, verify: async () => false, still: async () => true });
  await cutSfc(first);
  assert.ok(mem.memory.getMeta('cortex.saude.espera'));
  first.cortex.stop();
  clock.t -= 2 * DAY; // o relógio do PC voltou
  const t = makeCortex({ clock, memory: mem, still: async () => true });
  heavyReady(t);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1, 'a espera não segura o pesado por 2 dias');
  assert.equal(mem.memory.getMeta('cortex.saude.espera'), null);
  const end = t.memory.list('pensamento', { limit: 50 }).filter((r) => r.data.step && r.data.step.type === 'espera-fim');
  assert.equal(end.length, 1);
  assert.equal(end[0].data.step.motivo, 'relogio');
  assert.equal(t.env.health.stillCalls, 0, 'nem confere o Windows');
});

test('n2-1: com a conferência ainda pendente, o relógio voltando encerra a espera e grava "cancelamento-pedido"', async () => {
  const clock = { t: T0 };
  const mem = openMemory(clock);
  const first = makeCortex({ clock, memory: mem, verify: async () => true });
  await cutOnly(first);
  first.cortex.stop();
  clock.t -= 2 * DAY;
  const t = makeCortex({ clock, memory: mem, verify: async () => true });
  heavyReady(t);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.health.verifies, 0);
  assert.equal(t.memory.events({ kind: 'manutencao' })[0].data.status, 'cancelamento-pedido');
  assert.equal(t.env.deepRuns, 1);
});

test('n2-2: o "parar" do defrag confere, logo antes de disparar, que o defrag rodando é o do Cortex (pid e início gravados)', async () => {
  const { createStopDefrag, parseDefragList } = require('../electron/health-stop.cjs');
  const own = { pid: 4200, startedAt: T0 };
  const make = ({ list = [], person = () => false, listThrows = false } = {}) => {
    const calls = { stop: 0, list: 0 };
    const stopDefrag = createStopDefrag({
      personRunning: person,
      listDefrag: async () => { calls.list += 1; if (listThrows) throw new Error('PowerShell bloqueado'); return list; },
      stop: async () => { calls.stop += 1; }
    });
    return { stopDefrag, calls };
  };
  let m = make({ list: [{ pid: 4200, name: 'defrag', start: T0 + 800 }] });
  assert.equal((await m.stopDefrag(own)).stopped, true, 'só o do Cortex (ainda saindo): para o serviço');
  assert.equal(m.calls.stop, 1);
  m = make({ list: [] });
  assert.equal((await m.stopDefrag(own)).stopped, true, 'o do Cortex já saiu e não há outro');
  m = make({ list: [{ pid: 4200, name: 'defrag', start: T0 }, { pid: 5100, name: 'defrag', start: T0 + 1500 }] });
  assert.equal((await m.stopDefrag(own)).stopped, false, 'outro defrag (da pessoa ou do Windows): não para');
  assert.equal(m.calls.stop, 0);
  m = make({ list: [{ pid: 4200, name: 'defrag', start: T0 + 60 * MIN }] });
  assert.equal((await m.stopDefrag(own)).stopped, false, 'mesmo pid, outro início: o pid foi reusado');
  m = make({ list: [{ pid: 777, name: 'dfrgui', start: T0 - MIN }] });
  assert.equal((await m.stopDefrag(own)).stopped, false, 'a pessoa abriu o Otimizar unidades');
  m = make({ person: () => true });
  assert.equal((await m.stopDefrag(own)).stopped, false, 'a pessoa rodando pela sala');
  assert.equal(m.calls.list, 0);
  let n = 0;
  m = make({ person: () => (n += 1) > 1 }); // começou enquanto a lista era lida
  assert.equal((await m.stopDefrag(own)).stopped, false, 'confere de novo logo antes de disparar');
  assert.equal(m.calls.stop, 0);
  m = make({ listThrows: true });
  assert.equal((await m.stopDefrag(own)).stopped, false, 'não sei quem está rodando: não para');
  m = make();
  assert.equal((await m.stopDefrag(null)).stopped, false, 'sem processo do Cortex: nada');
  assert.equal((await m.stopDefrag({ pid: 'x' })).stopped, false);
  assert.equal(m.calls.list, 0);
  // A leitura do PowerShell: um objeto só, lista, vazio ou lixo.
  assert.deepEqual(parseDefragList('{"pid":1,"name":"defrag","start":5}'), [{ pid: 1, name: 'defrag', start: 5 }]);
  assert.deepEqual(parseDefragList('[{"pid":1,"name":"defrag","start":5},{"pid":2,"name":"dfrgui","start":6}]').map((p) => p.pid), [1, 2]);
  assert.deepEqual(parseDefragList(''), []);
  assert.throws(() => parseDefragList('{oops'));
  // O processo principal usa a conferência (e não para o serviço direto).
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /require\('(?:\.\/electron\/|\.\.\/)health-stop\.cjs'\)/);
  assert.match(main, /cortexHealthRun\.own = /);
  assert.match(main, /await stopDefrag\(own\)/);
  assert.doesNotMatch(main, /&& started && !healthState\.running\) await runCode\('sc\.exe'/);
  assert.match(main, /verifyStopped: async \(skill\) => !\(await healthWorkRunning\(skill\)\.catch\(\(\) => true\)\)/, 'uma leitura só, e "não sei" não diz que parou');
});

test('n2-3: defragsvc num svchost dividido com outros serviços não conta como trabalho (só defrag.exe ou o processo só dele)', () => {
  const Salas = require('../src/cortex/salas.cjs');
  const used = Salas.workCpuUsed;
  // svchost só do defragsvc: conta.
  assert.equal(used({ a: [{ id: 900, name: 'svchost', cpu: 10, shared: false }], b: [{ id: 900, name: 'svchost', cpu: 13, shared: false }] }), 3);
  // svchost dividido (defragsvc junto de outros serviços): a CPU dele não é do defrag.
  const sharedSvchost = {
    a: [{ id: 900, name: 'svchost', cpu: 100, shared: true }, { id: 4200, name: 'defrag', cpu: 1, shared: false }],
    b: [{ id: 900, name: 'svchost', cpu: 160, shared: true }, { id: 4200, name: 'defrag', cpu: 1.2, shared: false }]
  };
  assert.equal(used(sharedSvchost), 0.2);
  assert.equal(used({ a: [{ id: 900, name: 'svchost', cpu: 100, shared: true }], b: [{ id: 900, name: 'svchost', cpu: 160, shared: true }] }), 0, 'só o svchost dividido: não é trabalho do defrag');
  // Um objeto só (o PowerShell desfaz listas de um item), processo novo no intervalo e processo que saiu.
  assert.equal(used({ a: { id: 1, name: 'sfc', cpu: 2, shared: false }, b: { id: 1, name: 'sfc', cpu: 4.5, shared: false } }), 2.5);
  assert.equal(used({ a: [], b: [{ id: 7, name: 'TiWorker', cpu: 1.5, shared: false }] }), 1.5, 'começou no intervalo: tudo dele é do intervalo');
  assert.equal(used({ a: [{ id: 7, name: 'TiWorker', cpu: 9 }], b: [] }), 0);
  assert.equal(used({ a: null, b: null }), 0, 'nada rodando');
  // pid reusado por outro processo: não subtrai de outro nome.
  assert.equal(used({ a: [{ id: 5, name: 'sfc', cpu: 50 }], b: [{ id: 5, name: 'defrag', cpu: 0.4 }] }), 0.4);
  // Leitura inválida: null (quem chama lança "não sei").
  assert.equal(used(null), null);
  assert.equal(used({ a: [{ id: 1, cpu: 'x' }], b: [] }), null);
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /SalasRules\.workCpuUsed\(/);
  assert.match(main, /ProcessId=\$id/);
  assert.match(main, /shared = /);
  assert.match(main, /teto de 30 min/, 'o comentário diz que o teto limita qualquer erro que sobre');
});

test('n-3: o prazo de 3 dias vale só para as ferramentas da Saúde; a verificação completa aprovada continua valendo', async () => {
  const clock = { t: T0 };
  const t = makeCortex({ clock, memory: openMemory(clock), permission: 'pedir' });
  freshRefs(t); dailyDone(t);
  t.env.idle = 700;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  await t.cortex.tick();
  const ask = t.cortex.toolAsk();
  assert.equal(ask.action.type, 'analise');
  t.cortex.answerTool(ask.id, true);
  clock.t += 5 * DAY; // nenhuma janela parada usou a aprovação
  freshRefs(t); dailyDone(t);
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  await t.cortex.tick();
  assert.equal(t.env.deepRuns, 1, 'a aprovação da verificação não vence');
});
