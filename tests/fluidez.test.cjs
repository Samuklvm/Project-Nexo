/*
 * 0.11.20, itens 25, 26, 28 e 47: a distância entre duas sessões de jogo (2-Wasserstein), onde a mudança aconteceu
 * (Shift Function), o sismógrafo de memória fixa e a nota de fluidez no relatório.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fluidez, meio, quantis, w2 } = require('../src/cortex/motores/wasserstein.js');
const { PONTOS, deslocamento, fatorial, hochberg } = require('../src/cortex/motores/deslocamento.js');
const { normalInversa } = require('../src/cortex/motores/parcorr.js');
const { createAdwin } = require('../src/cortex/motores/adwin.js');
const { createSismografo } = require('../src/cortex/motores/sismografo.js');
const Salas = require('../src/cortex/salas.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const Cortex = require('../src/cortex/cortex.cjs');

const DAY = 86400000;
const perto = (a, b, folga, aviso) => assert.ok(Math.abs(a - b) <= folga, `${aviso || ''} ${a} ≠ ${b}`);
/** Sorteio com semente: o mesmo teste dá sempre os mesmos números. */
function sorteio(semente) {
  let s = semente;
  const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, g: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}
const normal = (media, desvio) => quantis((p) => media + desvio * normalInversa(p));

test('portão da 20.2: as três partes somam o W² exato, e cada mudança cai na parte dela', () => {
  const casos = [[normal(10, 1), normal(12, 1), 'local'], [normal(10, 1), normal(10, 3), 'dispersao'], [normal(10, 1), quantis((p) => (p > 0.99 ? 40 : 9.7)), 'forma']];
  for (const [a, b, parte] of casos) {
    const d = w2(a, b);
    perto(d.local + d.dispersao + d.forma, d.total, 1e-9 * Math.max(1, d.total), parte);
    assert.equal(['local', 'dispersao', 'forma'].reduce((x, k) => (d[k] > d[x] ? k : x), 'local'), parte);
  }
  perto(w2(casos[0][0], casos[0][1]).w, 2, 1e-9, 'deslocar tudo 2 ms custa 2 ms');
  perto(w2(casos[1][0], casos[1][1]).w, 2, 0.02, 'duas normais: a diferença dos desvios');
  assert.equal(w2(casos[0][0], casos[0][0]).total, 0);
  assert.throws(() => w2(new Float64Array(3), new Float64Array(4)));
  assert.deepEqual([...meio([[1, 2], [3, 6]])], [2, 4]);
});

test('item 47: a nota mede a regularidade, não o FPS', () => {
  const liso60 = quantis(() => 16.7);
  const rapidoEngasgando = quantis((p) => (p > 0.97 ? 45 : 7));
  assert.equal(fluidez(liso60), 100);
  assert.ok(fluidez(rapidoEngasgando) < 20);
  assert.equal(fluidez(normal(10, 1)), 90, 'fora do comum em 10% dele');
  assert.equal(fluidez(quantis((p) => (p > 0.9996 ? 5000 : 10))), 100, 'uma tela de carregamento sozinha não conta');
  assert.equal(fluidez(quantis(() => 0)), null);
});

test('item 26: diz onde mudou, e a sessão é que conta como prova', () => {
  const { g } = sorteio(4);
  const sessao = (cauda) => { const jeito = 0.3 * g(); return PONTOS.map((p) => 10 + jeito + 2 * p + 0.1 * g() + (p >= 0.99 ? cauda : 0)); };
  const lado = (n, cauda) => Array.from({ length: n }, () => sessao(cauda));
  const r = deslocamento(lado(8, 0), lado(8, 6));
  assert.deepEqual(r.filter((l) => l.certo).map((l) => l.p), [0.99, 0.999], 'só a cauda mudou');
  const p99 = r.find((l) => l.p === 0.99);
  assert.ok(p99.de < 6 && p99.ate > 6 && p99.de > 4);
  assert.ok(deslocamento(lado(2, 0), lado(2, 6)).every((l) => l.de === null && !l.certo), 'com 2 sessões, dá a diferença e não promete nada');
  let falsos = 0;
  for (let i = 0; i < 300; i += 1) if (deslocamento(lado(4, 0), lado(4, 0)).some((l) => l.certo)) falsos += 1;
  assert.ok(falsos / 300 <= 0.07, `${falsos} alarmes falsos em 300`);
  assert.deepEqual(hochberg([0.01, 0.04, 0.03]).map((p) => Math.round(p * 1000) / 1000), [0.03, 0.04, 0.04]);
  assert.equal(deslocamento([], lado(3, 0)), null);
});

test('item 26, 2×2: se o outro jogo mudou igual, a diferença das diferenças some', () => {
  const { g } = sorteio(9);
  const lado = (base, soma) => Array.from({ length: 6 }, () => PONTOS.map(() => base + soma + 0.05 * g()));
  assert.ok(fatorial(lado(2, 0), lado(2, -0.5), lado(3, 0), lado(3, -0.5)).every((l) => !l.certo));
  const so = fatorial(lado(2, 0), lado(2, -0.5), lado(3, 0), lado(3, 0));
  assert.ok(so.every((l) => l.certo && Math.abs(l.delta + 0.5) < 0.15));
});

test('ADWIN: quieto numa sessão igual, corta quando muda, e a memória não cresce', () => {
  const { g } = sorteio(2);
  const a = createAdwin();
  for (let i = 0; i < 3600; i += 1) assert.equal(a.push(2.7 + 0.08 * g()), null);
  let corte = null;
  let i = 0;
  while (!corte && i < 200) { corte = a.push(3 + 0.08 * g()); i += 1; }
  assert.ok(i < 60 && corte.n <= i + 40, `cortou depois de ${i}`);
  perto(corte.antes, 2.7, 0.05);
  for (let k = 0; k < 300000; k += 1) a.push(g());
  assert.ok(a.blocos() <= 5 * 16, String(a.blocos()));
  assert.ok(a.tamanho() < 400000);
  assert.equal(a.push(Number.NaN), null);
});

/** Uma sessão de `min` minutos: o que muda (e quando) vem em `queda` e `engasgo`. */
function jogar({ min = 40, fps = 120, queda = null, engasgo = null, semente = 1 }) {
  const { u, g } = sorteio(semente);
  const s = createSismografo();
  for (let t = 0; t < min * 60000;) {
    let ms = (1000 / fps) * Math.exp(0.06 * g());
    if (queda && t > queda * 60000) ms *= 1.4;
    if (u() < (engasgo && t > engasgo * 60000 ? 0.02 : 0.0005)) ms *= 5;
    s.quadro(ms); t += ms;
  }
  return s.resumo();
}

test('item 28, sismógrafo: a hora da queda e a dos engasgos, num resumo que não cresce com a sessão', () => {
  const calma = jogar({});
  assert.deepEqual([calma.trocas, calma.engasgos], [[], null]);
  const caiu = jogar({ queda: 20 });
  assert.equal(caiu.trocas.length, 1);
  perto(caiu.trocas[0].s, 1200, 45, 'segundo da queda');
  perto(caiu.trocas[0].depois / caiu.trocas[0].antes, 1.4, 0.05);
  perto(caiu.trocas[0].durou, 1200, 60);
  const engasgou = jogar({ engasgo: 15 });
  perto(engasgou.engasgos.s, 900, 30, 'segundo dos engasgos');
  assert.ok(engasgou.engasgos.depois > 2 * engasgou.engasgos.antes);
  assert.ok(JSON.stringify(jogar({ min: 120 })).length < 3000);
  const vazio = createSismografo();
  for (const ms of [0, -1, Number.NaN, 1e9]) vazio.quadro(ms);
  assert.equal(vazio.resumo(), null);
});

function abrir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-fluidez-'));
  const clock = { t: new Date(2026, 11, 20, 20, 0, 0).getTime() };
  const opened = createMemory({ dir, now: () => clock.t });
  const cortex = Cortex.createCortex({ memory: opened, platform: 'win32', now: () => clock.t, idleSec: () => 0, gameInForeground: async () => false, onBattery: () => false, busy: () => false, emit: () => {} });
  t.after(() => { cortex.stop(); opened.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  let n = 0;
  /** Uma sessão de 30 minutos gravada de verdade pela porta da tela. */
  function sessao(jogo, dia, opcoes = {}) {
    n += 1;
    const id = `s${n}`;
    const startedAt = clock.t + dia * DAY;
    const endedAt = startedAt + 30 * 60000;
    const { u, g } = sorteio(100 + n);
    const s = createSismografo();
    const jeito = 1 + 0.02 * g();
    for (let i = 0; i < 6000; i += 1) s.quadro((opcoes.ms || 10) * jeito * Math.exp(0.08 * g()) * (u() < (opcoes.ruins || 0.002) ? 4 : 1));
    const fps = { avgFps: 100, p1LowFps: 60, ...s.resumo() };
    const report = { meta: { durationS: 1800, startedAt, endedAt }, summary: {}, game: { name: jogo, seconds: 1800 }, foreground: [], findings: [], background: {}, fps, conclusion: '', limits: '' };
    cortex.observeSession({ id, summary: { game: jogo, meta: report.meta, findings: [], fps }, record: { id, name: jogo, startedAt, endedAt, report }, samples: [] });
    return id;
  }
  return { cortex, opened, clock, sessao };
}

test('o relatório: nota, comparação com as últimas do jogo, antes e depois do ajuste e o outro jogo de controle', (t) => {
  const { cortex, opened, clock, sessao } = abrir(t);
  assert.equal(cortex.sessionGet(sessao('Alfa', -20)).fluidez.distancia, null, 'a primeira não tem com o que comparar');
  for (let d = -19; d < -10; d += 3) { sessao('Alfa', d); sessao('Beta', d + 1, { ms: 6 }); }
  assert.ok(opened.memory.addEvent({ kind: 'diario', at: clock.t - 10 * DAY, data: { status: 'applied', title: 'Plano de energia' } }) > 0);
  let ultima;
  for (let d = -9; d < 0; d += 3) { sessao('Beta', d - 0.5, { ms: 6 }); ultima = sessao('Alfa', d, { ruins: 0.05 }); }
  const { fluidez: f } = cortex.sessionGet(ultima);
  assert.ok(f.indice < 60 && f.indice > 0, `nota ${f.indice}`);
  assert.equal(f.distancia.pior, true);
  assert.ok(f.distancia.sessoes === 6 && f.distancia.pct > 5);
  assert.deepEqual([f.mudanca.titulo, f.mudanca.antes, f.mudanca.depois], ['Plano de energia', 4, 3]);
  const p99 = f.mudanca.linhas.find((l) => l.p === 0.99);
  assert.ok(p99.certo && p99.pct > 100, 'o pior de cada cem piorou');
  assert.equal(f.mudanca.linhas.find((l) => l.p === 0.5).certo, false, 'o quadro comum não');
  assert.equal(f.mudanca.controle.jogo, 'Beta');
  assert.ok(f.mudanca.controle.linhas.find((l) => l.p === 0.99).certo, 'e no outro jogo não aconteceu');
  assert.equal(cortex.sessionGet('nao-existe'), null);
});

test('o resumo eterno leva a distribuição, e sessão antiga sem ela só não mostra a fluidez', (t) => {
  const { cortex } = abrir(t);
  const s = createSismografo();
  for (let i = 0; i < 3000; i += 1) s.quadro(10 + (i % 7) / 10);
  const report = { meta: { durationS: 60 }, summary: {}, findings: [], fps: { avgFps: 100, ...s.resumo(), dist: { ...s.resumo().dist, c: [...s.resumo().dist.c, ['x', 1]] } } };
  const { fps } = Salas.sessionResumo({ id: 'a', startedAt: 1, endedAt: 2, report }).report;
  assert.equal(fps.dist.n, 3000);
  assert.ok(fps.dist.c.every((c) => c.length === 2 && Number.isFinite(c[0])));
  assert.equal(Salas.sessionResumo({ id: 'a', report: { fps: null } }).report.fps, null);
  cortex.observeSession({ id: 'velha', summary: {}, record: { id: 'velha', startedAt: Date.now() - 1e6, endedAt: Date.now(), report: { ...report, fps: { avgFps: 90 } } } });
  assert.equal(cortex.sessionGet('velha').fluidez, null);
});
