/*
 * 0.11.17, item 28: o Coordenador Científico da IA. A parte pura (portão, improdutivas, pedido, validação), o empurrão
 * no planejador e o ciclo de ponta a ponta com uma memória de verdade e a IA falsa.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');
const C = require('../src/cortex/coordenador.js');
const Planner = require('../src/cortex/planner.js');

const MIN = 60000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const T0 = new Date(2026, 11, 16, 15, 0, 0).getTime();
const opened = [];
const dirs = [];
test.after(() => {
  for (const o of opened.splice(0)) { try { o.memory?.close?.(); } catch { /* já fechada */ } }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const HYPS = [
  { key: 'disco', prior: 0.5, predictions: [{ action: 'medir', target: 'bench:disk', expect: 'desce' }, { action: 'medir', target: 'bench:single', expect: 'igual' }] },
  { key: 'termica', prior: 0.5, predictions: [{ action: 'medir', target: 'bench:disk', expect: 'igual' }, { action: 'medir', target: 'bench:single', expect: 'desce' }] }
];

/* ---------- a parte pura ---------- */

test('coordenador: o portão só abre com IA, PC parado, sem teste, sem jogo e na cota', () => {
  const ok = { iaConectada: true, profundo: true, testando: false, jogo: false, feitosHoje: 0, ultimoEm: 0, agora: T0 };
  assert.equal(C.podeRodar(ok).pode, true);
  assert.equal(C.podeRodar({ ...ok, iaConectada: false }).motivo, 'sem-ia');
  assert.equal(C.podeRodar({ ...ok, profundo: false }).motivo, 'ritmo');
  assert.equal(C.podeRodar({ ...ok, testando: true }).motivo, 'testando');
  assert.equal(C.podeRodar({ ...ok, jogo: true }).motivo, 'jogo');
  assert.equal(C.podeRodar({ ...ok, feitosHoje: C.MAX_POR_DIA }).motivo, 'cota');
  assert.equal(C.podeRodar({ ...ok, ultimoEm: T0 - HORA }).motivo, 'intervalo');
  assert.equal(C.podeRodar({ ...ok, ultimoEm: T0 + DIA }).pode, true, 'relógio que voltou não trava para sempre');
});

test('coordenador: improdutiva é só a aberta parada; esperando e aguardando são esperas de propósito', () => {
  const velha = (inv, status, ultima) => ({ inv, status, at: T0 - 20 * DIA, experimentos: [{ at: T0 - ultima }] });
  const { soft, hard } = C.improdutivas([
    velha(1, 'aberta', 8 * DIA), velha(2, 'aberta', 3 * DIA), velha(3, 'aberta', HORA),
    velha(4, 'esperando', 30 * DIA), velha(5, 'aguardando', 30 * DIA), { inv: 6, status: 'aberta', at: T0 - DIA }
  ], T0);
  assert.deepEqual([...soft].sort(), [1, 2]);
  assert.deepEqual([...hard], [1]);
});

test('coordenador: a resposta da IA só passa no que bate com os dados', () => {
  const resumos = [{ inv: 7, medicoes: [{ acao: 'medir:bench:disk', ganho: 1 }] }, { inv: 8, medicoes: [] }];
  const texto = `Claro! ${JSON.stringify({
    hipoteses: [{ inv: 7, texto: 'O SSD NVMe cai 40% após 10 min: cache SLC cheio.' }, { inv: 7, texto: 'Outra hipótese longa o bastante.' },
      { inv: 7, texto: 'Terceira no mesmo caso não entra.' }, { inv: 99, texto: 'Caso que não existe, fora.' }, { inv: 8, texto: 'curta' }],
    medir: { inv: 7, acao: 'medir:bench:disk', porque: 'separa disco de térmica' },
    encerrar: [{ inv: 8, porque: 'parou' }, { inv: 7, porque: 'não pode' }, { inv: 8 }]
  })} fim`;
  const plano = C.ler(texto, { resumos, podeEncerrar: new Set([8]) });
  assert.deepEqual(plano.hipoteses.map((h) => h.inv), [7, 7]);
  assert.deepEqual(plano.medir, { inv: 7, acao: 'medir:bench:disk', porque: 'separa disco de térmica' });
  assert.deepEqual(plano.encerrar, [{ inv: 8, porque: 'parou' }]);
  const fora = C.ler(JSON.stringify({ medir: { inv: 7, acao: 'medir:bench:rede' } }), { resumos });
  assert.equal(fora.medir, null, 'medição fora das candidatas não passa');
  assert.equal(C.ler('sem json', { resumos }), null);
  assert.equal(C.limpa('a\u0000b\n\nc'), 'a b c');
});

test('coordenador: o pedido leva dados brutos e cabe no limite', () => {
  const d = { inv: 3, at: T0 - 2 * DIA, status: 'aberta', symptom: 'temp', crenca: { disco: 0.7, termica: 0.3 },
    experimentos: [{ status: 'feito', action: { type: 'medir', target: 'bench:single' }, outcome: { observed: 'desce', weight: 0.8 } }], provas: [] };
  const r = C.resumo(d, { rotulo: (k) => `rot:${k}`, candidatas: [{ acao: 'medir:bench:disk', ganho: 0.9 }], agora: T0 });
  assert.equal(r.sintoma, 'rot:temp');
  assert.deepEqual(r.crencas.map((c) => c.chave), ['disco', 'termica']);
  assert.deepEqual(r.feitos[0], { acao: 'medir:bench:single', nome: 'rot:bench:single', viu: 'desce', peso: 0.8 });
  const msgs = C.pedido([r], new Set([3]));
  assert.equal(msgs.length, 2);
  assert.ok(msgs[1].content.length <= 6000);
  assert.ok(JSON.parse(msgs[1].content).podeEncerrar.includes(3));
});

/* ---------- o empurrão no planejador ---------- */

test('planejador: a escolha do coordenador desempata, mas nunca passa por cima do causal', () => {
  const beliefs = { disco: 0.5, termica: 0.5 };
  const base = { deep: true, permission: 'sozinho' };
  const sem = Planner.choose(HYPS, beliefs, base).action.target;
  const outra = sem === 'bench:disk' ? 'bench:single' : 'bench:disk';
  assert.equal(Planner.choose(HYPS, beliefs, { ...base, prefer: `medir:${outra}` }).action.target, outra);
  const causal = [sem.replace('bench:', '')];
  assert.equal(Planner.choose(HYPS, beliefs, { ...base, causal, prefer: `medir:${outra}` }).action.target, sem, 'fora do causal a preferência não vale');
});

/* ---------- o ciclo de ponta a ponta ---------- */

function setup({ pensar } = {}) {
  const clock = { t: T0 };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-coord-'));
  dirs.push(dir);
  const memo = createMemory({ dir, now: () => clock.t });
  opened.push(memo);
  const env = { idle: 0, game: false, ia: true, pedidos: [] };
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32', sample: async () => ({ tempC: 50, onBattery: false, cpuLoad: 5 }),
    rhythm: createRhythm(), now: () => clock.t, idleSec: () => env.idle, gameInForeground: async () => env.game,
    onBattery: () => false, busy: () => false, bench: async () => 100, quiet: async () => ({ ok: true }),
    labRun: async () => ({ status: 'completed', arms: [] }), labCancel: () => {}, iaConnected: () => env.ia,
    ...(pensar ? { pensar: async (m) => { env.pedidos.push(m); return pensar(m); } } : {}),
    emit: () => {}, log: () => {}
  });
  return { cortex, memory: memo.memory, clock, env };
}

/** Uma investigação aberta há `dias` com duas hipóteses e a crença empatada. */
function abrir(t, dias) {
  const agora = t.clock.t;
  t.clock.t = agora - dias * DIA;
  const inv = t.memory.record('investigacao', { data: { symptom: 'temp', anomaly: { kind: 'lentidao', data: { culprit: null } } } });
  for (const h of HYPS) t.memory.record('hipotese', { inv, data: h });
  t.memory.record('crenca', { inv, data: { beliefs: { disco: 0.5, termica: 0.5 } } });
  t.clock.t = agora;
  return inv;
}

async function profundo(t) {
  t.env.idle = 700;
  await t.cortex.checkRhythm();
  await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

test('ciclo: a IA formula hipóteses, escolhe a medição e encerra só a investigação parada', async () => {
  let viva;
  let parada;
  const t = setup({ pensar: () => JSON.stringify({
    hipoteses: [{ inv: viva, texto: 'O disco desta máquina perde velocidade depois de esquentar.' }],
    medir: { inv: viva, acao: 'medir:bench:disk', porque: 'separa as duas' },
    encerrar: [{ inv: parada, porque: 'nada novo há dias' }, { inv: viva, porque: 'tentativa de encerrar a viva' }]
  }) });
  parada = abrir(t, 5);
  viva = abrir(t, 1);
  assert.equal(await t.cortex.coordenar(), null, 'fora do profundo não pergunta');
  await profundo(t);
  const out = await t.cortex.coordenar();
  assert.equal(t.env.pedidos.length, 1);
  const dados = JSON.parse(t.env.pedidos[0][1].content);
  assert.ok(dados.investigacoes.some((i) => i.inv === viva && i.medicoes.some((m) => m.acao === 'medir:bench:disk')), 'a IA recebe as candidatas com o ganho');
  assert.deepEqual(out.encerradas, [parada]);
  assert.ok(t.memory.latest('conclusao', { inv: parada }));
  assert.equal(t.memory.latest('conclusao', { inv: viva }), null, 'a viva continua aberta');
  const p = t.memory.latest('pensamento', { inv: viva });
  assert.equal(p.data.step.type, 'coordenador');
  const st = t.cortex.coordenador();
  assert.deepEqual([st.hoje, st.foco.acao], [1, 'medir:bench:disk']);
  assert.equal(await t.cortex.coordenar(), null, 'o intervalo segura a segunda rodada');
  assert.equal(t.env.pedidos.length, 1);
});

test('ciclo: sem IA, o caso parado há semanas é encerrado sozinho; o recente fica', () => {
  const t = setup();
  const velha = abrir(t, 15);
  const nova = abrir(t, 4);
  assert.equal(t.cortex.encerrarParadas(), 1);
  assert.equal(t.memory.latest('conclusao', { inv: velha }).data.via, 'coordenador');
  assert.equal(t.memory.latest('pensamento', { inv: velha }).data.step.type, 'arquivada');
  assert.equal(t.memory.latest('conclusao', { inv: nova }), null);
  assert.equal(t.cortex.encerrarParadas(), 0, 'no máximo uma checagem por hora');
});

test('0.11.18: o palpite da IA chega à linha do tempo em português, sem código cru', () => {
  const nomes = { 'bench:memory': 'Velocidade da memória', cpu: 'Processador ocupado' };
  const rotulo = (k) => nomes[k] || k;
  // O texto que apareceu na tela do Samuel em 16/12.
  assert.equal(C.humaniza("Memória indo para o disco (p=0.23): bench:memory 'desce' indica pressão de memória", rotulo),
    'Memória indo para o disco: velocidade da memória cai indica pressão de memória');
  assert.equal(C.humaniza("Fica ocupado: lembrar:cpu 'ausente' na hora", rotulo), 'Fica ocupado: processador ocupado não aparece na hora');
  assert.equal(C.humaniza('Disco cheio p=0.4, combina com a noite.', rotulo), 'Disco cheio combina com a noite.');
  // O que não tem nome conhecido (variável, chave:valor) cai fora em vez de aparecer cru.
  assert.equal(C.humaniza('Memória cheia; page_faults não medidos', rotulo), '');
  assert.equal(C.humaniza('Algo com foo:bar no meio', rotulo), '');
  assert.equal(C.humaniza('O Chrome ocupa a memória quando o jogo trava.', rotulo), 'O Chrome ocupa a memória quando o jogo trava.');
  // Pela leitura da resposta: a hipótese técnica demais some, a boa fica limpa.
  const resumos = [{ inv: 7, medicoes: [] }];
  const plano = C.ler(JSON.stringify({ hipoteses: [
    { inv: 7, texto: "Memória indo para o disco (p=0.23): bench:memory 'desce' indica pressão" },
    { inv: 7, texto: 'lembrar:x_y aparece junto' }
  ] }), { resumos, rotulo });
  assert.deepEqual(plano.hipoteses.map((h) => h.texto), ['Memória indo para o disco: velocidade da memória cai indica pressão']);
  // O pedido diz para escrever para a pessoa.
  assert.match(C.pedido([], new Set())[0].content, /sem probabilidade/);
});
