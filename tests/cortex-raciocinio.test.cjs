'use strict';
/* Fase 3: raciocínio sem chute (t-digest + CUSUM, surpresa bayesiana, Brier/Murphy) e onde ele entra no Cortex. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../src/cortex/raciocinio.js');
const Brain = require('../src/brain.js');
const Portao = require('../src/cortex/portao.js');
const { joined } = require('./helpers/fontes.cjs');

const root = path.join(__dirname, '..');
const read = (f) => require('./helpers/fontes.cjs').joined(f); // as partes juntas, quando o arquivo foi dividido

/* Gerador determinístico (Mulberry32) para os testes não dependerem da sorte. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r) => { let u = 0; for (let i = 0; i < 12; i++) u += r(); return u - 6; };

test('t-digest: quantis perto dos exatos, memória pequena e volta do JSON', () => {
  const r = rng(7);
  const d = R.createDigest(100);
  const xs = [];
  for (let i = 0; i < 20000; i++) { const v = r() ** 2 * 100; xs.push(v); d.add(v); }
  xs.sort((a, b) => a - b);
  for (const q of [0.5, 0.9, 0.99]) assert.ok(Math.abs(d.quantile(q) - xs[Math.floor(q * xs.length)]) < 0.6, `q${q}`);
  assert.ok(d.size() < 120, 'centróides limitados');
  const back = R.createDigest(100, JSON.parse(JSON.stringify(d.toJSON())));
  assert.ok(Math.abs(back.quantile(0.99) - d.quantile(0.99)) < 0.01);
  assert.equal(back.count(), 20000);
  const vazio = R.createDigest();
  assert.equal(vazio.quantile(0.5), null);
  vazio.add(NaN); vazio.add(42);
  assert.equal(vazio.quantile(0.9), 42);
});

test('t-digest: juntar dois digests dá os quantis do todo', () => {
  const a = R.createDigest(); const b = R.createDigest();
  for (let i = 0; i < 1000; i++) { a.add(i); b.add(i + 1000); }
  a.merge(b);
  assert.equal(a.count(), 2000);
  assert.ok(Math.abs(a.quantile(0.5) - 1000) < 15);
});

test('CUSUM: acusa o degrau de patamar e quase nunca o ruído', () => {
  let falsos = 0; let pegou = 0;
  for (let run = 0; run < 100; run++) {
    const r = rng(100 + run);
    const c = R.createCusum();
    let first = -1;
    for (let i = 0; i < 400; i++) { const a = c.push(60 + 2 * gauss(r) + (i >= 200 ? 4 : 0)); if (a && first < 0) { first = i; if (i >= 200) assert.equal(a.dir, 'sobe'); } }
    if (first >= 0 && first < 200) falsos += 1; else if (first >= 200) pegou += 1;
  }
  assert.ok(falsos <= 15, `alarmes falsos: ${falsos}`);
  assert.ok(pegou >= 80, `degraus acusados: ${pegou}`);
});

test('surpresa bayesiana: rotina quase zero, novidade em bits', () => {
  assert.ok(R.surpresaContagem([2, 3, 2, 2, 3, 2, 2], 2) < 0.05);
  assert.ok(R.surpresaContagem([0, 0, 0, 0, 0, 0, 0], 4) > 2);
  assert.ok(R.surpresaMedia({ media: 60, desvio: 2, n: 500 }, [60.1, 59.9]) < 0.05);
  assert.ok(R.surpresaMedia({ media: 60, desvio: 2, n: 500 }, [66, 67, 65]) > 1);
  assert.equal(R.surpresaMedia(null, [1]), 0);
  assert.ok(Math.abs(R.lgamma(5) - Math.log(24)) < 1e-10);
  assert.ok(Math.abs(R.digamma(1) + 0.5772156649) < 1e-8);
});

test('Brier: decomposição de Murphy fecha a conta e a calibração puxa para o observado', () => {
  const r = rng(3);
  const pares = [];
  for (let i = 0; i < 3000; i++) { const p = r(); pares.push({ p, y: r() < p * 0.7 ? 1 : 0 }); }
  const b = R.brier(pares);
  assert.equal(b.n, 3000);
  assert.ok(Math.abs(b.brier - (b.confiabilidade - b.resolucao + b.incerteza)) < 0.01, 'BS ≈ REL − RES + UNC');
  assert.ok(R.calibrar(0.85, b) < 0.75, 'quem exagera a confiança é corrigido para baixo');
  assert.equal(R.calibrar(0.85, { faixas: [] }), 0.85, 'sem histórico, a dita fica');
  assert.equal(R.brier([]).n, 0);
  const perfeito = R.brier([{ p: 1, y: 1 }, { p: 0, y: 0 }]);
  assert.equal(perfeito.brier, 0);
  assert.equal(R.confiancaTexto(0.95), 'quase certo');
});

test('previsão antes do teste: a aposta na previsão da hipótese líder', () => {
  const hyps = [
    { key: 'a', prior: 0.5, predictions: [{ action: 'medir', target: 'bench:cpu', expect: 'sobe' }] },
    { key: 'b', prior: 0.3, predictions: [{ action: 'medir', target: 'bench:cpu', expect: 'igual' }] },
    { key: 'c', prior: 0.2, source: 'desconhecida', predictions: [] }
  ];
  const f = R.previsao(hyps, { a: 0.6, b: 0.3, c: 0.1 }, { action: 'medir', target: 'bench:cpu' });
  assert.equal(f.expect, 'sobe');
  assert.equal(f.lider, 'a');
  assert.ok(Math.abs(f.p - (0.6 + 0.1 / 3)) < 1e-9);
  assert.equal(R.previsao(hyps, {}, { action: 'medir', target: 'bench:disk' }), null);
});

test('portão: a surpresa pesa no valor do aviso, e o crítico nunca perde valor', () => {
  const ctx = { ociosoSeg: 0 }; // uso: custo 2,5
  assert.equal(Portao.decide({ tipo: 'pedido' }, ctx).mostrar, true); // 3 > 2,5
  assert.equal(Portao.decide({ tipo: 'pedido', surpresa: 0 }, ctx).mostrar, false); // rotina: 1,5
  assert.equal(Portao.decide({ tipo: 'manutencao', surpresa: 3 }, ctx).mostrar, true); // novidade: 5
  assert.equal(Portao.fatorSurpresa({ surpresa: 0 }, 'critico'), 1);
  assert.equal(Portao.fatorSurpresa({}, 'info'), 1);
});

test('cérebro: sismógrafo guarda quantis, acusa patamar novo de calor e sobrevive a salvar/abrir', () => {
  const r = rng(11);
  const brain = Brain.create(null);
  const H = 3600000;
  let t = Date.UTC(2026, 0, 1);
  for (let h = 0; h < 120; h++) {
    const base = h < 70 ? 70 : 78; // depois de 70 horas, o PC passa a esquentar 8 °C a mais com carga
    for (let m = 0; m < 20; m++) brain.ingest({ t: t + h * H + m * 60000, cpu: 80, mem: 40, disk: 50, gpu: 10, temp: base + gauss(r), cpuTemp: base + gauss(r), clock: 4000 });
  }
  const s = brain.sismografo();
  assert.ok(s.temp && s.temp.n === 2400);
  assert.ok(s.temp.p50 > 70 && s.temp.p99 > 78);
  assert.ok(s.regimes.some((x) => x.dir === 'sobe' && x.depois > x.antes), 'patamar novo acusado');
  const again = Brain.create(brain.serialize());
  assert.equal(again.sismografo().temp.n, 2400);
  assert.equal(again.sismografo().regimes.length, s.regimes.length);
  const insights = Brain.buildInsights({ brain, now: t + 120 * H, snapshot: {} });
  assert.ok(insights.some((i) => i.id === 'regime-temp'));
  brain.reset();
  assert.equal(brain.sismografo().temp, null);
});

test('costura: o motor grava a previsão, a memória aceita, o Cortex dá a nota e a tela e a Conversa mostram', () => {
  assert.match(read('src/cortex/memory.cjs'), /KINDS = \[[^\]]*'previsao'/);
  assert.match(read('src/cortex/engine.js'), /store\.record\('previsao'/);
  assert.match(joined('src/cortex/cortex.cjs'), /calibracao: safe\('calibracao', calibration, null\)/);
  assert.match(joined('src/view-cortex.js'), /calibStat\(on \? cx\.stats\.calibracao : null, num\)/);
  assert.match(read('src/ia/conversa.js'), /Calibração do Cortex/);
  const html = read('index.html');
  assert.ok(html.indexOf('src/cortex/raciocinio.js') < html.indexOf('src/brain.js'), 'raciocinio.js carrega antes do cérebro');
});
