/*
 * v0.11.17, itens 6 e 7: o barramento tipado de mão única e a persistência dos modos entre reinícios (o emUso volta
 * depois de reiniciar, mesmo se a memória do Cortex tiver sido refeita).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createEventBus, LAYERS } = require('../electron/runtime/event-bus.cjs');
const { createStatePersist } = require('../electron/runtime/state-persist.cjs');
const Modes = require('../electron/runtime/resume-modes.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');

const T0 = new Date(2026, 11, 15, 22, 0, 0).getTime();
const dirs = [];
const closers = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-runtime-')); dirs.push(d); return d; };
test.after(() => {
  for (const c of closers.splice(0)) { try { c(); } catch { /* já fechado */ } }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/* ---------- barramento ---------- */
test('barramento: só a camada dona publica, só quem vem depois escuta (mão única)', () => {
  assert.deepEqual(LAYERS, ['sensores', 'caixa-preta', 'imunidade', 'cortex', 'sync', 'ui', 'runtime']);
  const bus = createEventBus();
  assert.throws(() => bus.publisher('ui').publish('cortex:modos', {}), /não publica em cortex:modos/);
  assert.throws(() => bus.subscribe('sensores', 'cortex:modos', () => {}), /Mão única/);
  assert.throws(() => bus.subscribe('cortex', 'cortex:modos', () => {}), /Mão única/, 'nem a própria camada escuta o que publica');
  assert.throws(() => bus.subscribe('ui', 'nada:assim', () => {}), /Tópico desconhecido/);
  assert.throws(() => bus.publisher('marte'), /Camada desconhecida/);
  const got = [];
  bus.subscribe('ui', 'sensores:amostra', (p) => got.push(['ui', p.cpu]));
  bus.subscribe('cortex', 'sensores:amostra', (p) => got.push(['cortex', p.cpu]));
  assert.equal(bus.publisher('sensores').publish('sensores:amostra', { t: 1, cpu: 40, memory: null, gpu: 10 }), 2);
  assert.deepEqual(got, [['ui', 40], ['cortex', 40]]);
});

test('barramento: carga fora do tipo não sai, a cópia é congelada e o erro de um assinante não derruba os outros', () => {
  const logs = [];
  const bus = createEventBus({ log: (l) => logs.push(l) });
  const seen = [];
  let frozenSeen = null;
  bus.subscribe('ui', 'cortex:modos', () => { throw new Error('tela quebrada'); });
  bus.subscribe('runtime', 'cortex:modos', (p) => { seen.push(p); frozenSeen = Object.isFrozen(p); });
  const pub = bus.publisher('cortex');
  assert.equal(pub.publish('cortex:modos', { at: 1, permission: 'sozinho', emUso: 'sim', semInterrupcoes: false, chosen: true }), 0, 'emUso precisa ser booleano');
  const original = { at: 2, permission: 'sozinho', emUso: true, semInterrupcoes: false, chosen: true };
  assert.equal(pub.publish('cortex:modos', original), 2);
  assert.equal(seen.length, 1);
  assert.equal(frozenSeen, true, 'o assinante recebe uma cópia congelada');
  assert.equal(Object.isFrozen(original), false, 'quem publicou continua com o objeto dele');
  assert.equal(bus.stats().recusados, 1);
  assert.equal(bus.stats().errosAssinante, 1);
  assert.ok(logs.some((l) => /carga inválida em cortex:modos/.test(l.message)));
  assert.ok(logs.some((l) => /assinante de cortex:modos \(ui\) falhou: tela quebrada/.test(l.message)));
});

/* ---------- state-persist ---------- */
test('state-persist: grava em transação (tudo ou nada), lê de volta depois de fechar e abrir de novo', () => {
  const file = path.join(tmp(), 'state.db');
  let p = createStatePersist({ file, now: () => T0 });
  assert.equal(p.ok, true);
  assert.equal(p.save('fila.testes', [1, 2, 3]), true);
  assert.throws(() => p.saveAll([['metas.dia', { x: 1 }], ['chave ruim!', 1]]), /Chave inválida/);
  assert.equal(p.load('metas.dia'), null, 'o lote com uma chave ruim não grava nada');
  assert.equal(p.checkpoint('fechar', [['metas.dia', { minutos: 20 }]]), true);
  p.close();
  p = createStatePersist({ file, now: () => T0 + 1 });
  closers.push(() => p.close());
  assert.deepEqual(p.load('fila.testes').value, [1, 2, 3]);
  assert.deepEqual(p.load('metas.dia').value, { minutos: 20 });
  assert.deepEqual(p.lastCheckpoint(), { at: T0, reason: 'fechar' });
});

test('state-persist: intenção idempotente (o mesmo id não repete) e o que ficou pela metade aparece em pending()', () => {
  const p = createStatePersist({ file: path.join(tmp(), 'state.db'), now: () => T0 });
  closers.push(() => p.close());
  assert.equal(p.intent('retomar:1', 'retomar-modos', { a: 1 }), true);
  assert.equal(p.intent('retomar:1', 'retomar-modos', { a: 2 }), false);
  assert.deepEqual(p.pending().map((i) => [i.id, i.data]), [['retomar:1', { a: 1 }]]);
  assert.equal(p.done('retomar:1'), true);
  assert.equal(p.done('retomar:1'), false);
  assert.deepEqual(p.pending(), []);
  const off = createStatePersist({ file: path.join(tmp(), 'arquivo-que-e-pasta'), DatabaseSync: function Broken() { throw new Error('sem disco'); } });
  assert.equal(off.ok, false);
  assert.equal(off.save('x', 1), false);
});

/* ---------- reinício ---------- */
function bootCortex(dir, clock) {
  const opened = createMemory({ dir, now: () => clock.t });
  closers.push(() => opened.memory.close());
  const cortex = Cortex.createCortex({
    memory: opened, platform: 'win32', rhythm: createRhythm(), now: () => clock.t,
    sample: async () => ({ tempC: 50, onBattery: false }), idleSec: () => 0, gameInForeground: async () => false, onBattery: () => false, busy: () => false,
    bench: async () => 100, quiet: async () => ({ ok: true }), labRun: async () => ({ status: 'completed', arms: [] }), labCancel: () => {},
    emit: () => {}, log: () => {}
  });
  return { cortex, memory: opened.memory };
}

test('reinício simulado: "testar mesmo em uso" ligado volta ligado, até com a memória do Cortex refeita', async () => {
  const clock = { t: T0 };
  const stateFile = path.join(tmp(), 'state.db');
  const bus = createEventBus();
  const persist = createStatePersist({ file: stateFile, now: () => clock.t });
  Modes.bindModes({ bus, persist });
  const before = bootCortex(tmp(), clock);
  assert.equal(before.cortex.setSettings({ permission: 'sozinho', emUso: true }).ok, true);
  assert.equal(Modes.publishModes(bus, before.cortex.settings(), () => clock.t), 1, 'o state-persist ouviu');
  assert.equal(Modes.checkpointModes({ persist, cortex: before.cortex, reason: 'reiniciar', now: () => clock.t }), true);
  persist.close();
  before.memory.close();

  // O PC reinicia; a memória do Cortex voltou vazia (refeita). O state.db continua.
  clock.t += 10 * 60000;
  const after = bootCortex(tmp(), clock);
  assert.equal(after.cortex.settings().emUso, false, 'sem a retomada, o emUso se perderia');
  const again = createStatePersist({ file: stateFile, now: () => clock.t });
  closers.push(() => again.close());
  const out = await Modes.resumeModes({ persist: again, cortex: after.cortex });
  assert.equal(out.resumed, true);
  assert.equal(after.cortex.settings().emUso, true, 'emUso=true retomado');
  assert.equal(after.cortex.settings().permission, 'sozinho');
  assert.equal((await Modes.resumeModes({ persist: again, cortex: after.cortex })).reason, 'memoria-guarda', 'roda uma vez só');
  assert.deepEqual(again.pending(), []);
});

test('reinício normal: a memória do Cortex guarda a escolha e manda (a retomada não desfaz o que a pessoa mudou depois)', async () => {
  const clock = { t: T0 };
  const dir = tmp();
  const persist = createStatePersist({ file: path.join(tmp(), 'state.db'), now: () => clock.t });
  closers.push(() => persist.close());
  const first = bootCortex(dir, clock);
  first.cortex.setSettings({ permission: 'sozinho', emUso: true });
  Modes.checkpointModes({ persist, cortex: first.cortex, reason: 'fechar', now: () => clock.t });
  first.cortex.setSettings({ emUso: false }); // a pessoa desligou depois do último ponto
  first.memory.close();
  const second = bootCortex(dir, clock);
  assert.equal((await Modes.resumeModes({ persist, cortex: second.cortex })).reason, 'memoria-guarda');
  assert.equal(second.cortex.settings().emUso, false);
});

/* ---------- fiação no processo principal (electron/ipc/estado.cjs) ---------- */
/** A parte estado.cjs de verdade, com um Electron simulado que só diz onde fica a pasta do app. */
function loadEstado(userData, cortex) {
  const Module = require('node:module');
  const file = require.resolve('../electron/ipc/estado.cjs');
  delete require.cache[file];
  const original = Module._load;
  Module._load = function load(request, ...rest) { return request === 'electron' ? { app: { getPath: () => userData } } : original.call(this, request, ...rest); };
  try { require(file); } finally { Module._load = original; }
  const nx = { cortex, errorLog: { record: () => {} } };
  require.cache[file].exports(nx);
  return nx;
}

test('reinício simulado pelo processo principal: a configuração vai pelo barramento, o ponto de retomada grava e o emUso volta', async () => {
  const clock = { t: T0 };
  const userData = tmp();
  const before = bootCortex(tmp(), clock);
  const nx1 = loadEstado(userData, before.cortex);
  await nx1.retomarModos(); // abertura sem nada guardado
  assert.equal(before.cortex.setSettings({ permission: 'sozinho', emUso: true }).ok, true);
  nx1.publicarModos(before.cortex.settings()); // o que o emit do Cortex faz a cada mudança
  assert.equal(nx1.pontoDeRetomada('reiniciar'), true);
  nx1.fecharEstado();
  assert.equal(nx1.pontoDeRetomada('fechar'), false, 'fechado: não grava mais');
  before.memory.close();

  clock.t += 5 * 60000;
  const after = bootCortex(tmp(), clock); // memória do Cortex refeita depois do reinício
  const nx2 = loadEstado(userData, after.cortex);
  const out = await nx2.retomarModos();
  closers.push(() => nx2.fecharEstado());
  assert.equal(out.resumed, true);
  assert.equal(after.cortex.settings().emUso, true, 'emUso=true retomado depois do reinício');
  assert.equal(after.cortex.settings().permission, 'sozinho');
  assert.ok(fs.existsSync(path.join(userData, 'state.db')));
});

test('fiação: o principal grava o ponto de retomada ao fechar, ao desligar e antes de cada reinício que o Nexo dispara', () => {
  const { joined } = require('./helpers/fontes.cjs');
  const main = joined('main.cjs');
  assert.match(main, /require\('\.\/electron\/ipc\/estado\.cjs'\)\(nx\);/);
  assert.match(main, /powerMonitor\.on\('shutdown', \(\) => nx\.pontoDeRetomada\('desligar'\)\)/);
  assert.match(main, /nx\.pontoDeRetomada\('fechar'\);[^;]*nx\.fecharCortex\(\);/);
  assert.match(main, /await ligarCortex\([^\n]*\n\s*await nx\.retomarModos\(\);/);
  assert.match(main, /if \(payload\?\.settings\) nx\.publicarModos\(payload\.settings\)/);
  assert.equal((main.match(/nx\.pontoDeRetomada\('reiniciar'\)/g) || []).length, 4, 'reiniciar agora, na BIOS, pelo Linux e o teste com reinício');
  assert.doesNotMatch(main, /extremo[^\n]*pontoDeRetomada|pontoDeRetomada[^\n]*extremo/, 'o modo extremo nunca volta sozinho');
});
