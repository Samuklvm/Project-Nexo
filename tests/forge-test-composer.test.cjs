/*
 * 0.11.17, item 29: o Criador Dinâmico de Métodos de Teste. O protocolo é dado declarativo com limites duros (nada de
 * código, comando ou ajuste), o hash BLAKE3 do JSON canônico é a identidade dele, a execução respeita o corte e a
 * comparação usa a evidência contínua do item 27. E o ciclo do Cortex de ponta a ponta com a IA falsa.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const TC = require('../electron/forge/test-composer.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');

const BENCHES = ['single', 'disk'];
const BOM = {
  nome: 'Disco frio contra disco quente', objetivo: 'Ver se o disco cai depois de esquentar', sintoma: 'temp',
  passos: [
    { op: 'bench', bench: 'disk', rodadas: 3, rotulo: 'Frio' },
    { op: 'amostrar', sinal: 'tempC', segundos: 6, a_cada: 2, rotulo: 'Temp' },
    { op: 'esperar', segundos: 5 },
    { op: 'bench', bench: 'disk', rodadas: 3, rotulo: 'Quente' },
    { op: 'comparar', a: 'Frio', b: 'Quente', espera: 'desce' }
  ]
};

test('composer: protocolo bom passa normalizado, com hash BLAKE3 estável e independente da ordem das chaves', () => {
  const v = TC.validar(BOM, { benches: BENCHES });
  assert.equal(v.ok, true, JSON.stringify(v.erros));
  assert.equal(v.protocolo.passos[2].op, 'esperar');
  assert.match(v.hash, /^[0-9a-f]{64}$/);
  const embaralhado = { passos: BOM.passos.map((p) => Object.fromEntries(Object.entries(p).reverse())), sintoma: 'temp', objetivo: BOM.objetivo, nome: BOM.nome };
  assert.equal(TC.validar(embaralhado, { benches: BENCHES }).hash, v.hash);
  assert.equal(TC.canonico({ b: 1, a: [2, { d: 3, c: 4 }] }), '{"a":[2,{"c":4,"d":3}],"b":1}');
  assert.notEqual(TC.validar({ ...BOM, nome: 'Outro' }, { benches: BENCHES }).hash, v.hash);
});

test('composer: qualquer coisa fora das quatro operações e dos limites é recusada inteira', () => {
  const com = (passo) => TC.validar({ ...BOM, passos: [BOM.passos[0], BOM.passos[3], passo, BOM.passos[4]] }, { benches: BENCHES });
  const recusa = (passo, msg) => { const v = com(passo); assert.equal(v.ok, false, msg); return v.erros.join(' | '); };
  assert.match(recusa({ op: 'executar', cmd: 'del /q C:\\' }, 'comando'), /operação desconhecida/);
  assert.match(recusa({ op: 'esperar', segundos: 5, script: 'x' }, 'campo extra'), /campo desconhecido/);
  assert.match(recusa({ op: 'bench', bench: 'rede', rodadas: 3, rotulo: 'R' }, 'bench fora'), /catálogo/);
  assert.match(recusa({ op: 'bench', bench: 'disk', rodadas: 50, rotulo: 'R' }, 'rodadas'), /rodadas/);
  assert.match(recusa({ op: 'amostrar', sinal: 'senha', segundos: 10, rotulo: 'S' }, 'sinal'), /sinal/);
  assert.match(recusa({ op: 'esperar', segundos: 9999 }, 'espera longa'), /espera/);
  assert.match(recusa({ op: 'comparar', a: 'Frio', b: 'Nada', espera: 'desce' }, 'rótulo inexistente'), /rótulos/);
  assert.equal(TC.validar({ ...BOM, passos: BOM.passos.slice(0, 4) }, { benches: BENCHES }).ok, false, 'sem comparação não decide nada');
  assert.equal(TC.validar(BOM).ok, false, 'sem a lista de testes da máquina, nenhum bench passa');
  const longo = { ...BOM, passos: [...Array.from({ length: 5 }, (_, i) => ({ op: 'esperar', segundos: 300 + 0 * i })), BOM.passos[0], BOM.passos[3], BOM.passos[4]] };
  assert.match(TC.validar(longo, { benches: BENCHES }).erros.join(), /demoraria/);
});

test('composer: a comparação pesa efeito contra ruído (item 27)', () => {
  const caiu = TC.comparar([100, 101, 99], [80, 81, 79], 'desce');
  assert.deepEqual([caiu.observed, caiu.significant, caiu.confirma], ['desce', true, true]);
  const igual = TC.comparar([100, 101, 99], [100, 100.5, 99.5], 'desce');
  assert.deepEqual([igual.observed, igual.confirma], ['igual', false]);
  assert.equal(TC.comparar([1, 2], [3, 4, 5], 'sobe').observed, 'interrompido');
});

test('composer: executa passo a passo e para no corte', async () => {
  const v = TC.validar(BOM, { benches: BENCHES });
  let rodadas = 0;
  const io = { bench: async () => (++rodadas <= 3 ? 100 + rodadas : 70 + rodadas), sample: async () => ({ tempC: 60, cpuLoad: 3 }), wait: async () => {}, guard: () => ({ ok: true }) };
  const r = await TC.executar(v.protocolo, io);
  assert.equal(r.ok, true);
  assert.equal(r.dados.Temp.length, 3);
  assert.equal(r.comparacoes[0].observed, 'desce');
  let n = 0;
  const cortado = await TC.executar(v.protocolo, { ...io, guard: () => (++n > 2 ? { ok: false, reason: 'jogo abriu' } : { ok: true }) });
  assert.equal(cortado.interrompido, true);
  assert.deepEqual(cortado.comparacoes, []);
});

test('composer: projetar valida o que a IA devolveu; texto solto ou sem IA não vira método', async () => {
  const c = TC.createTestComposer({ pensar: async () => `Aqui vai: ${JSON.stringify(BOM)}`, benches: ['disk'] });
  assert.equal((await c.projetar({ sintoma: 'temp' })).ok, true);
  assert.equal((await c.projetar({ benches: ['single'] })).ok, false, 'a lista da máquina vale sobre a da fábrica');
  assert.equal((await TC.createTestComposer({ pensar: async () => 'não sei' }).projetar({})).ok, false);
  assert.equal((await TC.createTestComposer({}).projetar({})).ok, false);
  const msgs = TC.pedido({ sintoma: 'temp', entre: [{ chave: 'a' }], benches: BENCHES });
  assert.ok(msgs[0].content.includes('"op":"comparar"'));
});

/* ---------- o ciclo do Cortex ---------- */

test('ciclo: a investigação que o catálogo não separou ganha um método; resultado vira pensamento e biblioteca', async () => {
  const T0 = new Date(2026, 11, 16, 15, 0, 0).getTime();
  const clock = { t: T0 };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-metodo-'));
  const memo = createMemory({ dir, now: () => clock.t });
  const env = { idle: 0, game: false, n: 0 };
  try {
    const compositor = { ...TC.createTestComposer({ pensar: async () => JSON.stringify(BOM) }), executar: (p, io) => TC.executar(p, { ...io, wait: async () => {} }) };
    const cortex = Cortex.createCortex({
      memory: memo, platform: 'win32', sample: async () => ({ tempC: 55, onBattery: false, cpuLoad: 4 }), rhythm: createRhythm(), now: () => clock.t,
      idleSec: () => env.idle, gameInForeground: async () => env.game, onBattery: () => false, busy: () => false,
      bench: async () => (++env.n <= 3 ? 100 : 75), quiet: async () => ({ ok: true }), labRun: async () => ({ status: 'completed', arms: [] }), labCancel: () => {},
      iaConnected: () => true, compositor, emit: () => {}, log: () => {}
    });
    const m = memo.memory;
    const inv = m.record('investigacao', { data: { symptom: 'temp', anomaly: { kind: 'lentidao', data: {} } } });
    m.record('hipotese', { inv, data: { key: 'disco', cause: 'disco', prior: 0.5, predictions: [] } });
    m.record('hipotese', { inv, data: { key: 'termica', cause: 'termica', prior: 0.5, predictions: [] } });
    m.record('necessidade', { inv, data: { goal: 'separar', between: ['disco', 'termica'], reason: 'empate', missing: [], outside: false } });
    m.record('conclusao', { inv, data: { verdict: { status: 'nao-resolvido', winner: null, refuted: [] }, missing: [], leading: null, events: [] } });
    assert.equal(await cortex.testarMetodo(), null, 'fora do profundo não testa');
    env.idle = 700;
    await cortex.checkRhythm();
    await cortex.checkRhythm();
    const out = await cortex.testarMetodo();
    assert.equal(out.inv, inv);
    assert.equal(out.resultado.comparacoes[0].observed, 'desce');
    const p = m.latest('pensamento', { inv });
    assert.equal(p.data.step.type, 'metodo');
    assert.match(p.data.text, /Bateu com o esperado/);
    const lib = cortex.metodos();
    assert.deepEqual([lib.itens.length, lib.itens[0].decisivas, lib.itens[0].hash], [1, 1, out.hash]);
    assert.equal(cortex.rhythm().testando, null, 'o teste ativo é solto no fim');
    clock.t += 7 * 3600 * 1000;
    assert.equal(await cortex.testarMetodo(), null, 'a mesma investigação não ganha outro método');
    assert.equal(cortex.adotarMetodo({ hash: 'f'.repeat(64), protocolo: TC.validar(BOM, { benches: BENCHES }).protocolo }), true);
    assert.equal(cortex.adotarMetodo({ hash: 'f'.repeat(64), protocolo: {} }), false, 'repetido não entra de novo');
    assert.equal(cortex.metodos().itens[0].origem, 'global');
  } finally {
    try { memo.memory.close(); } catch { /* já fechada */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
