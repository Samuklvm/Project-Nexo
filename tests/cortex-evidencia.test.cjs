/*
 * 0.11.17, fatia 17.4 (item 27): evidência contínua calibrada no lugar dos cortes binários, medir e lembrar nunca
 * devolvem um resultado fora do vocabulário (0 'invalido' nos testes sintéticos) e o planejador só mede o que tem
 * relação causal com o sintoma aberto.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Evidence = require('../src/cortex/evidencia.cjs');
const Beliefs = require('../src/cortex/beliefs.js');
const Planner = require('../src/cortex/planner.js');
const { DAY, T0, setup, goDeep } = require('./cortex-main.comum.cjs');

const VOCAB = new Set(['sobe', 'desce', 'igual', 'presente', 'ausente', 'antes', 'depois', 'interrompido']);

test('contagem: peso pela Beta (prior uniforme), cresce com k e com n, e só vira passo forte com 3 lentidões ou mais', () => {
  assert.equal(Evidence.ofCount(3, 3), 0.9375);
  assert.ok(Math.abs(Evidence.ofCount(4, 5) - 0.890625) < 1e-9);
  assert.equal(Evidence.ofCount(3, 4), 0.8125);
  assert.equal(Evidence.ofCount(0, 0), 0);
  for (let n = 1; n <= 12; n++) for (let k = 1; k <= n; k++) assert.ok(Evidence.ofCount(k, n) >= Evidence.ofCount(k - 1, n), `${k}/${n}`);
  assert.ok(Evidence.ofCount(8, 10) > Evidence.ofCount(4, 5), 'mais lentidões, mais peso para a mesma fração');
  assert.equal(Evidence.significantCount(Evidence.ofCount(2, 2), 2), false);
  assert.equal(Evidence.significantCount(Evidence.ofCount(3, 3), 3), true);
});

test('medição: dentro do ruído não pesa; o peso sobe sem degrau com efeito/ruído; "igual" pesa pelo ruído baixo', () => {
  assert.equal(Evidence.ofBench('sobe', 2, 2), 0);
  assert.ok(Math.abs(Evidence.ofBench('desce', 4, 2) - (1 - Math.exp(-1))) < 1e-9);
  let last = -1;
  for (let d = 0; d <= 20; d += 0.5) { const w = Evidence.ofBench('sobe', d, 2); assert.ok(w >= last && w <= 1); last = w; }
  assert.ok(Evidence.ofBench('igual', 0, 1) > Evidence.ofBench('igual', 0, 4));
  assert.equal(Evidence.ofBench('igual', 0, 9), 0);
  assert.equal(Evidence.significantBench('igual', 1), false);
});

test('crença: o peso vai do fraco ao forte sem degrau (sem peso, o corte antigo continua)', () => {
  const hyps = [{ key: 'a', prior: 0.5, predictions: [{ action: 'medir', target: 'bench:single', expect: 'desce' }] }, { key: 'b', prior: 0.5, predictions: [{ action: 'medir', target: 'bench:single', expect: 'igual' }] }];
  const at = (w) => Beliefs.update(hyps, null, { action: 'medir', target: 'bench:single', observed: 'desce', weight: w }).a;
  const series = [0, 0.25, 0.5, 0.75, 1].map(at);
  for (let i = 1; i < series.length; i++) assert.ok(series[i] > series[i - 1], JSON.stringify(series));
  assert.equal(at(1), Beliefs.update(hyps, null, { action: 'medir', target: 'bench:single', observed: 'desce', significant: true }).a);
  assert.equal(at(0), Beliefs.update(hyps, null, { action: 'medir', target: 'bench:single', observed: 'desce', significant: false }).a);
});

test('planejador: teste sem relação causal com o sintoma aberto não é escolhido', () => {
  const pred = (target, expect) => [{ action: 'medir', target, expect }];
  const hyps = [{ key: 'a', cause: 'x', prior: 0.5, predictions: [...pred('bench:single', 'desce'), ...pred('bench:disk', 'desce')] }, { key: 'b', cause: 'rotina', prior: 0.5, predictions: [...pred('bench:single', 'igual'), ...pred('bench:disk', 'igual')] }];
  const base = { permission: 'sozinho', deep: true, types: ['medir'], knobs: [], maxRisk: 'baixo' };
  const free = Planner.choose(hyps, {}, { ...base, causal: ['single', 'disk'] });
  assert.ok(free.action, JSON.stringify(free));
  const onlyDisk = Planner.choose(hyps, {}, { ...base, causal: ['single'] });
  assert.equal(onlyDisk.action.target, 'bench:single', 'o disco empatava e vinha antes; fora do mapa, sai');
  const none = Planner.choose(hyps, {}, { ...base, causal: [] });
  assert.equal(none.action, undefined, 'nenhum teste ligado ao sintoma: nada para medir');
});

test('sintéticos: medir com rodadas boas, instáveis, quebradas ou sem referência nunca sai do vocabulário (0 inválido)', async () => {
  const clock = { t: T0 };
  const t = setup({ clock });
  await goDeep(t);
  const medir = { type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' };
  const scenarios = [
    () => 100, // vira a referência
    (n) => 100 + (n % 3), // igual
    (n) => 70 + (n % 2), // desce
    (n) => 130 + (n % 2), // sobe
    (n) => (n % 2 ? Number.NaN : 100), // metade das rodadas sem número
    () => Number.NaN, // nenhuma rodada com número
    (n) => (n % 5 === 0 ? Infinity : 100), // uma rodada absurda
    (n) => 100 + 40 * Math.sin(n) // ruído enorme
  ];
  const seen = [];
  for (const score of scenarios) {
    t.env.score = score;
    const o = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' }).catch((e) => ({ observed: 'erro', reason: e.message }));
    seen.push(o.observed);
    assert.ok(VOCAB.has(o.observed), `fora do vocabulário: ${JSON.stringify(o)}`);
    if (o.observed !== 'interrompido') {
      assert.ok(o.weight >= 0 && o.weight <= 1, JSON.stringify(o));
      assert.equal(o.significant, Evidence.significantBench(o.observed, o.weight));
    }
  }
  assert.ok(seen.includes('desce') && seen.includes('sobe') && seen.includes('interrompido'), seen.join(','));
  clock.t += DAY;
});
