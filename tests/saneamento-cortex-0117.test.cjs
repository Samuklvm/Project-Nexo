/*
 * v0.11.17, saneamento dos PRs #6–#35 (itens 62 e 83) no Cortex e na Conversa: setSettings corta a rodada do plano e
 * fecha os pedidos quando a permissão sai; a descoberta não tenta de novo sem gravar a marca; resposta cortada pelo teto
 * aparece como incompleta; os erros não saem da conversa (IA e exportação).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');
const Conversa = require('../src/ia/conversa.js');
const { createConversa } = require('../electron/conversa.cjs');

const MIN = 60000;
const T0 = new Date(2026, 11, 15, 15, 0, 0).getTime();
const opened = [];
test.after(() => {
  for (const { mem, dir } of opened.splice(0)) {
    try { mem.close(); } catch { /* já fechada */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const REPORT = (at) => ({ at, profile: {}, findings: [{ id: 'inicializacao', area: 'windows', severity: 'media', confidence: 'alta', title: 't', detail: 'd' }] });
const PLAN = { steps: [{ id: 'energia-laboratorio', category: 'energia', kind: 'lab', method: 'medir', risk: 'moderado', evidence: 'medido', title: 'Lab', why: 'EPP.', change: { kind: 'lab', knobs: ['perfepp', 'minstate'] } }] };

function setup({ permission = 'sozinho', labRun, extra = {} } = {}) {
  const clock = { t: T0 };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-saneamento-'));
  const result = createMemory({ dir, now: () => clock.t });
  opened.push({ mem: result.memory, dir });
  const env = { idle: 0, game: false, battery: false, lab: [], labCancels: 0, logs: [], emits: [] };
  const box = {};
  box.cortex = Cortex.createCortex({
    memory: result, platform: 'win32',
    sample: async () => ({ tempC: 50, onBattery: env.battery }),
    rhythm: createRhythm(), now: () => clock.t,
    idleSec: () => env.idle, gameInForeground: async () => env.game, onBattery: () => env.battery, busy: () => false,
    bench: async () => 100, quiet: async () => ({ ok: true }),
    labRun: async (opts) => { env.lab.push(opts); return labRun ? labRun(opts, box.cortex) : { status: 'completed', arms: [], combos: [] }; },
    labCancel: () => { env.labCancels += 1; },
    deepRun: async () => REPORT(clock.t), deepCancel: () => {},
    emit: (channel, payload) => env.emits.push({ channel, payload }), log: (entry) => env.logs.push(entry),
    ...extra
  });
  if (permission) assert.equal(box.cortex.setSettings({ permission, maxRisk: 'baixo' }).ok, true);
  for (const b of ['single', 'multi', 'burst', 'memory', 'latency', 'timer', 'disk']) result.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], median: 100, at: clock.t }));
  return { cortex: box.cortex, memory: result.memory, clock, env };
}
async function goDeep(t) {
  t.env.idle = 1300;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

test('item 83: ir para "Só observar" no meio de um teste do plano corta o teste (labCancel) e não vira prova', async () => {
  const t = setup({ labRun: async (opts, cortex) => {
    assert.equal(cortex.setSettings({ permission: 'observar' }).ok, true);
    return { status: 'cancelled', baseline: 100, arms: [] };
  } });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'o teste do plano começou');
  assert.equal(t.env.labCancels, 1, 'a troca de permissão cortou o teste no meio');
  assert.equal(t.memory.list('proposta', { limit: 10 }).length, 0, 'cortado não vira prova');
  assert.equal(t.cortex.stats().ativosHoje, 0);
});

test('item 83: "Pedir" → "Só observar" fecha o pedido aberto de teste do plano (sem ficar esperando um sim)', async () => {
  const t = setup({ permission: 'pedir' });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.cortex.toolAsk()?.action?.type, 'proposta');
  assert.equal(t.cortex.setSettings({ permission: 'observar' }).ok, true);
  assert.equal(t.cortex.toolAsk(), null, 'o pedido saiu');
  assert.equal(t.env.lab.length, 0);
});

test('item 83: a descoberta não roda sem conseguir gravar a marca da tentativa, e o relógio que voltou não a trava', async () => {
  let discovered = 0;
  const t = setup({ extra: { iaConnected: () => true, discover: async () => { discovered += 1; return { ok: true, ideas: [] }; } } });
  await goDeep(t);
  const real = t.memory.setMeta.bind(t.memory);
  t.memory.setMeta = (key, value) => (key === 'cortex.descobertas' ? false : real(key, value));
  for (let i = 0; i < 3; i += 1) await t.cortex.tick(); // eslint-disable-line no-await-in-loop
  assert.equal(discovered, 0, 'sem a marca gravada, nunca busca (senão buscaria a cada ciclo)');
  assert.ok(t.env.logs.some((l) => /marca da tentativa não gravou/.test(String(l.message || l.erro || JSON.stringify(l)))));
  t.memory.setMeta = real;
  real('cortex.descobertas', JSON.stringify({ at: 0, tried: T0 + 30 * 24 * 60 * MIN, ideas: [] })); // marca no futuro
  await t.cortex.tick();
  assert.equal(discovered, 1, 'tentativa "no futuro" vale como nunca tentada');
});

function memFs() {
  const files = new Map();
  return { files, readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files.get(p); }, writeFile: async (p, v) => { files.set(p, String(v)); }, rm: async (p) => { files.delete(p); }, mkdir: async () => {}, rename: async (a, b) => { files.set(b, files.get(a)); files.delete(a); } };
}

test('item 83: resposta cortada pelo teto de tokens (truncated) chega como incompleta', async () => {
  const ia = { ask: async () => ({ text: 'Metade da resposta', model: 'm', via: 'gratis', truncated: true }) };
  const conv = createConversa({ fs: memFs(), path, dir: '/d', ia, context: async () => ({}) });
  const out = await conv.send(null, 'Pergunta longa');
  assert.equal(out.reply.incompleta, true);
  const ok = createConversa({ fs: memFs(), path, dir: '/d', ia: { ask: async () => ({ text: 'Inteira', model: 'm', via: 'gratis' }) }, context: async () => ({}) });
  assert.equal((await ok.send(null, 'Pergunta')).reply.incompleta, undefined);
});

test('item 62: os erros ficam na conversa guardada, mas não vão para a IA nem para o arquivo exportado', () => {
  const msgs = [{ role: 'user', text: 'Oi', at: 1 }, { role: 'erro', text: 'A IA não respondeu agora.', at: 2, kind: 'erro' }, { role: 'assistant', text: 'Olá', at: 3, model: 'm' }];
  assert.equal(Conversa.cleanHistory(msgs).length, 3, 'guardada: o erro continua para a pessoa ver');
  assert.deepEqual(Conversa.cleanHistory(msgs, { erros: false }).map((m) => m.role), ['user', 'assistant']);
  const md = Conversa.toMarkdown({ titulo: 'T', msgs }, T0);
  assert.doesNotMatch(md, /A IA não respondeu agora/);
  assert.match(md, /\*\*Você\*\*/);
  const sent = Conversa.buildMessages({ pack: 'PC', history: msgs, question: 'E aí?' });
  assert.ok(!JSON.stringify(sent).includes('não respondeu agora'));
});
