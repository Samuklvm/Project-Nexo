/*
 * 0.11.20, itens 21 a 24: quem mexe em quem nos minutos guardados (PCMCI+), sem repetir valor para tapar buraco, com
 * correção pelo número de testes, limiares e a gravação no Gêmeo Digital e no mapa do Cortex.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { betaInc, fdr, parCorr, pDeR, postosNormais } = require('../src/cortex/motores/parcorr.js');
const { grade, pcmci } = require('../src/cortex/motores/pcmci.js');
const { cmi } = require('../src/cortex/motores/cmi-knn.js');
const { createWorkerPool } = require('../electron/runtime/worker-pool.cjs');
const { LONGAS, pesada } = require('../electron/runtime/utility-tarefas.cjs');
const { createUtilityHost } = require('../electron/runtime/utility-host.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');

const raiz = path.join(__dirname, '..');
const MIN = 60000;
/** Sorteio com semente: o mesmo teste dá sempre os mesmos números. */
function sorteio(semente) {
  let s = semente;
  const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
/** Séries que seguem a regra passo(v, t, ruido): v[nome][t]. */
function gerar(nomes, T, passo, semente = 7) {
  const g = sorteio(semente);
  const v = Object.fromEntries(nomes.map((n) => [n, new Float64Array(T)]));
  for (let t = 5; t < T; t += 1) passo(v, t, g);
  return { nomes, series: nomes.map((n) => v[n]) };
}
const dizer = (r) => r.ligacoes.map((l) => `${l.de}${l.marca}${l.para}@${l.lag}`).sort((a, b) => (a < b ? -1 : 1));

test('as contas de base: t de Student, postos e FDR', () => {
  assert.ok(Math.abs(betaInc(0.5, 2, 2) - 0.5) < 1e-9);
  assert.ok(Math.abs(pDeR(0.3, 50) - 0.0307) < 0.0002);
  const z = postosNormais([3, 1, Number.NaN, 1, 900]);
  assert.ok(Number.isNaN(z[2]) && z[1] === z[3] && z[4] > z[0] && z[4] < 2, 'um pico não manda sozinho');
  assert.deepEqual(fdr([0.01, 0.04, 0.03, 0.2]).map((q) => Math.round(q * 1000) / 1000), [0.04, 0.053, 0.053, 0.2]);
  const g = sorteio(3);
  const c = Float64Array.from({ length: 3000 }, g);
  const [a, b] = [c.map((x) => x + g()), c.map((x) => x + g())];
  assert.ok(parCorr([{ s: a, lag: 0 }, { s: b, lag: 0 }], { inicio: 0 }).r > 0.4);
  assert.ok(Math.abs(parCorr([{ s: a, lag: 0 }, { s: b, lag: 0 }, { s: c, lag: 0 }], { inicio: 0 }).r) < 0.06, 'descontando a causa comum, some');
});

test('portão da 20.2: o atraso conhecido volta certo, e a cadeia não vira atalho', () => {
  const cadeia = gerar(['x', 'y', 'z'], 3000, (v, t, g) => {
    v.x[t] = 0.7 * v.x[t - 1] + g();
    v.y[t] = 0.5 * v.y[t - 1] + 0.5 * v.x[t - 2] + g();
    v.z[t] = 0.5 * v.z[t - 1] + 0.5 * v.y[t - 1] + g();
  });
  assert.deepEqual(dizer(pcmci(cadeia)), ['x-->y@2', 'y-->z@1']);
  const comum = gerar(['a', 'b', 'c'], 3000, (v, t, g) => {
    v.c[t] = 0.6 * v.c[t - 1] + g();
    v.a[t] = 0.6 * v.c[t - 1] + g();
    v.b[t] = 0.6 * v.c[t - 3] + g();
  });
  assert.deepEqual(dizer(pcmci(comum)), ['c-->a@1', 'c-->b@3'], 'a e b só seguem c');
});

test('o mesmo minuto ganha direção quando outro sinal entrega; causa escondida é dita como tal', () => {
  const junto = gerar(['w', 'x', 'y'], 4000, (v, t, g) => {
    v.w[t] = 0.6 * v.w[t - 1] + g();
    v.x[t] = 0.4 * v.x[t - 1] + 0.5 * v.w[t - 1] + g();
    v.y[t] = 0.4 * v.y[t - 1] + 0.6 * v.x[t] + g();
  });
  assert.deepEqual(dizer(pcmci(junto)), ['w-->x@1', 'xo->y@0']);
  let oculta = 0;
  const escondida = gerar(['a', 'b'], 5000, (v, t, g) => {
    const antes = oculta;
    oculta = g();
    v.a[t] = 0.5 * v.a[t - 1] + 0.9 * oculta + 0.5 * g();
    v.b[t] = 0.5 * v.b[t - 1] + 0.9 * antes + 0.5 * g();
  });
  assert.deepEqual(dizer(pcmci(escondida)), ['a<->b@1']);
});

test('sinais lentos sem relação não ganham ligação, nem com centenas de testes', () => {
  let falsas = 0;
  for (let s = 1; s <= 8; s += 1) falsas += pcmci(gerar([...'abcdef'], 3000, (v, t, g) => { for (const k of 'abcdef') v[k][t] = 0.95 * v[k][t - 1] + g(); }, s * 101)).ligacoes.length;
  assert.ok(falsas <= 1, `${falsas} ligações inventadas`);
});

test('item 22: buraco continua buraco, e o que a máscara tira não conta', () => {
  const base = gerar(['x', 'y'], 4000, (v, t, g) => { v.x[t] = 0.5 * v.x[t - 1] + g(); v.y[t] = 0.4 * v.y[t - 1] + 0.5 * v.x[t - 1] + g(); });
  const furada = { ...base, series: base.series.map((s, i) => s.map((x, t) => ((t * (i + 3)) % 17 === 0 ? Number.NaN : x))) };
  const r = pcmci(furada);
  assert.deepEqual(dizer(r), ['x-->y@1']);
  assert.ok(r.n < 3500, 'só entram os instantes em que tudo foi medido');
  // Metade do tempo o laboratório mexe nos dois ao mesmo tempo: sem a máscara aparece uma ligação que não é do PC.
  const g = sorteio(11);
  const T = 4000;
  const teste = (t) => t % 1000 >= 500;
  const [a, b] = [new Float64Array(T), new Float64Array(T)];
  for (let t = 0; t < T; t += 1) { const carga = teste(t) ? 2 * g() : 0; a[t] = g() + carga; b[t] = g() + carga; }
  const usar = Uint8Array.from({ length: T }, (_, t) => (teste(t) ? 0 : 1));
  assert.equal(pcmci({ nomes: ['a', 'b'], series: [a, b] }).ligacoes.length, 1);
  assert.equal(pcmci({ nomes: ['a', 'b'], series: [a, b], usar }).ligacoes.length, 0);
  assert.equal(pcmci({ nomes: ['a', 'b'], series: [a.slice(0, 300), b.slice(0, 300)] }).ligacoes.length, 0, 'pouca leitura não diz nada');
});

test('a grade: um valor por minuto, clock ao contrário, coluna parada ou repetida fica de fora', () => {
  const linhas = [];
  for (let i = 0; i < 700; i += 1) if (i % 10) linhas.push({ t: i * MIN + 900, cpu: 20 + (i % 40), temp: 50 + (i % 9), cpuTemp: 50 + (i % 9), clockRatio: 1 - (i % 7) / 100, disk: 80, gpu: null });
  const colunas = [['cpu', 'cpu'], ['temp', 'temp'], ['cpuTemp', 'temp_cpu'], ['clockRatio', 'clock_queda', true], ['disk', 'disk'], ['gpu', 'gpu']].map(([col, nome, inverter]) => ({ col, nome, inverter }));
  const g = grade(linhas, colunas, { fora: [[100 * MIN, 109 * MIN]] });
  assert.deepEqual(g.nomes, ['cpu', 'temp', 'clock_queda']);
  assert.equal(g.series[0].length, 699);
  assert.ok(Number.isNaN(g.series[0][9]), 'o minuto sem leitura não é preenchido');
  assert.ok(Math.abs(g.series[2][5] - 0.06) < 1e-9);
  assert.equal(g.usar.filter((u) => u === 0).length, 10);
  assert.deepEqual(grade([], colunas).nomes, []);
});

test('item 23: o limiar que a reta não vê, no worker do pool', async () => {
  const g = sorteio(5);
  const n = 400;
  const x = Float64Array.from({ length: n }, g);
  const y = x.map((v) => (Math.abs(v) > 1.2 ? 2 : 0) + 0.4 * g());
  assert.ok(cmi(x, y, [], 20) > 0.15);
  assert.ok(Math.abs(cmi(x, Float64Array.from({ length: n }, g), [], 20)) < 0.06);
  const { nomes, series } = gerar(['x', 'y'], 2600, (v, t, r) => {
    v.x[t] = 0.3 * v.x[t - 1] + r();
    v.y[t] = 0.3 * v.y[t - 1] + (Math.abs(v.x[t - 2]) > 1.3 ? 3 : 0) + 0.7 * r();
  });
  assert.equal(pcmci({ nomes, series }).ligacoes.length, 0, 'a conta linear não vê nada');
  const pool = createWorkerPool({ arquivo: path.join(raiz, 'electron', 'workers', 'tarefa.cjs'), tamanho: 1, timeoutMs: 120000 });
  try {
    const r = await pool.executar('causal.pcmci', { nomes, series, limiar: true });
    assert.deepEqual(r.ligacoes.map((l) => [l.de, l.para, l.lag, l.limiar]), [['x', 'y', 2, true]]);
  } finally { await pool.fechar(); }
});

test('a conta longa nunca roda no processo principal', async () => {
  assert.ok(pesada('causal.pcmci', {}) && LONGAS['causal.pcmci'] >= 5 * MIN);
  const host = createUtilityHost({ fork: () => { throw new Error('sem processo'); }, ligado: () => false, rodarLocal: () => 'aqui' });
  assert.equal(await host.chamar('ping'), 'aqui');
  await assert.rejects(host.chamar('causal.pcmci', {}, { soLa: true }), /ESEMAUXILIAR/);
  const fonte = require('../package.json').build.asarUnpack;
  assert.ok(fonte.includes('src/cortex/motores/**'), 'o worker carrega de fora do app.asar');
});

test('item 24: a noite grava o atraso no Gêmeo, sobe a ligação do mapa e tira o eco das correlações do dia', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-causal-'));
  const clock = { t: new Date(2026, 11, 23, 3, 0, 0).getTime() };
  const opened = createMemory({ dir, now: () => clock.t });
  const pedidos = [];
  const cortex = Cortex.createCortex({
    memory: opened, platform: 'win32', rhythm: createRhythm(), now: () => clock.t, idleSec: () => 3600, gameInForeground: async () => false,
    onBattery: () => false, busy: () => false, emit: () => {}, causal: async (dados) => { pedidos.push(dados); return pcmci({ ...dados, limiar: false }); }
  });
  t.after(() => { cortex.stop(); opened.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const g = sorteio(21);
  let [gpu, temp, mem] = [0, 0, 0];
  const antes = [0, 0, 0];
  opened.memory.batch(() => {
    for (let i = 3000; i > 0; i -= 1) {
      gpu = 0.6 * gpu + g();
      temp = 0.5 * temp + 0.7 * antes[1] + g(); // a temperatura segue a placa de 2 minutos atrás
      mem = 0.5 * mem + 0.7 * antes[1] + g(); // e a memória também: as duas parecem juntas sem ser
      antes.unshift(gpu); antes.pop();
      opened.memory.addMinute({ t: clock.t - i * MIN, cpu: 20, mem: 50 + 3 * mem, disk: 40, gpu: 50 + 4 * gpu, temp: 60 + 3 * temp, cpuTemp: null, clock: null, clockRatio: null });
    }
  });
  await cortex.start({ timers: false });
  for (let i = 0; i < 6 && !pedidos.length; i += 1) { clock.t += MIN; await cortex.checkRhythm(); await cortex.tick(); }
  await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(pedidos.length, 1);
  assert.deepEqual(pedidos[0].nomes, ['mem', 'gpu', 'temp']);
  const arestas = opened.memory._db.prepare("SELECT src, dst, data FROM digital_twin_edges WHERE kind = 'pcmci' ORDER BY dst").all().map((l) => [l.src, l.dst, JSON.parse(l.data).lag_ms]);
  assert.deepEqual(arestas, [['sinal:gpu', 'sinal:mem', 2 * MIN], ['sinal:gpu', 'sinal:temp', 2 * MIN]]);
  const relacoes = opened.memory.list('relacao', { limit: 500 }).map((r) => r.data).filter((d) => d.lag_ms);
  assert.deepEqual(relacoes.map((d) => d.edgeId).sort((a, b) => (a < b ? -1 : 1)), ['gpu>mem', 'gpu>temp']);
  assert.ok(opened.memory.list('lembranca', { limit: 50 }).some((r) => /costuma aumentar 2 minutos depois/.test(r.data.texto)));
  clock.t += MIN;
  await cortex.tick();
  assert.equal(pedidos.length, 1, 'uma vez por noite');
  const correlacoes = opened.memory.list('relacao', { limit: 500 }).map((r) => r.data).filter((d) => d.kind === 'correlacao').map((d) => d.edgeId);
  assert.ok(!correlacoes.includes('mem>temp') && !correlacoes.includes('temp>mem'), 'memória e temperatura só parecem ligadas: quem mexe nas duas é a placa');
});
