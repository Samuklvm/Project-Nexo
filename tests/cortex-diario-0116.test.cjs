'use strict';
/*
 * 0.11.16, itens 33 e 34 do Cortex: o forjador pesa os ajustes pelo Diário de alterações (sem podar nenhum) e a
 * "rotina" para de ganhar um pouco a cada causa ausente. O teste de ponta a ponta ("ajuste-latencia chega a apoiada")
 * está em cortex-sim.test.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../src/cortex/forge.js');
const B = require('../src/cortex/beliefs.js');
const R = require('../src/cortex/relations.js');
const Cortex = require('../src/cortex/cortex.cjs');
const Lab = require('../src/lab.js');

const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const latency = { kind: 'lentidao', symptom: 'bench:latency', at: T0, window: { from: T0 - 60000, to: T0 }, data: {} };
const map = () => R.createMap(R.seedEdges());

test('peso do Diário: mexido há pouco pesa mais que mexido há tempo, que pesa mais que não mexido', () => {
  const extra = { mudados: { minstate: T0 - 2 * DAY, aspm: T0 - 25 * DAY }, now: T0 };
  const novo = F.diaryWeight('ajuste:minstate', extra);
  const velho = F.diaryWeight('ajuste:aspm', extra);
  const fora = F.diaryWeight('ajuste:idledemote', extra);
  assert.ok(novo > velho && velho > fora && fora > 0, `${novo} > ${velho} > ${fora} > 0`);
  assert.equal(F.diaryWeight('cpu', extra), 1, 'só ajustes');
  assert.equal(F.diaryWeight('ajuste:minstate', { mudados: {} }), 1, 'Diário vazio: todos iguais');
  assert.equal(F.diaryWeight('ajuste:minstate', {}), 1);
});

test('forjador: com o Diário o ajuste mexido lidera, e nenhum ajuste sai da lista', () => {
  const sem = F.forge(latency, map());
  const com = F.forge(latency, map(), { mudados: { minstate: T0 - 3 * DAY }, now: T0 });
  assert.deepEqual(com.map((h) => h.key).sort(), sem.map((h) => h.key).sort(), 'as mesmas hipóteses (sem poda)');
  const first = com.find((h) => h.source !== 'desconhecida');
  assert.equal(first.key, 'ajuste:minstate>bench:latency');
  const priorOf = (hs, key) => hs.find((h) => h.key === key).prior;
  assert.ok(priorOf(com, 'ajuste:minstate>bench:latency') > 5 * priorOf(sem, 'ajuste:minstate>bench:latency'));
  assert.ok(Math.abs(com.reduce((s, h) => s + h.prior, 0) - 1) < 1e-9, 'priors somam 1');
  // Sem o Diário, tudo como antes: os ajustes empatam.
  const ajustes = sem.filter((h) => h.cause.startsWith('ajuste:')).map((h) => h.prior.toFixed(9));
  assert.equal(new Set(ajustes).size, 1);
});

test('Diário → ajustes: pelo id do registro ou pelo nome do ajuste, sem acento, no título, detalhe ou lista', () => {
  const knobs = Lab.spaceFor('win32', { deep: true }).map((k) => k.id);
  const of = (d) => [...Cortex.diarioKnobs(d, knobs)].sort();
  assert.deepEqual(of({ title: 'Plano ajustado pelo Cortex (modo extremo)', detail: 'Ganhou na confirmação (+3,1%): Estado minimo do processador' }), ['minstate']);
  assert.deepEqual(of({ titles: ['Estado mínimo dos núcleos de eficiência'] }), ['minstate1'], '"dos núcleos" não conta como o do processador');
  assert.deepEqual(of({ id: 'minstate', title: 'qualquer coisa' }), ['minstate']);
  assert.deepEqual(of({ id: 'nao-existe', title: 'Limpeza dos temporários' }), []);
  assert.deepEqual(of(null), []);
  const nome = (id) => Lab.knob(id).label;
  assert.deepEqual(of({ detail: `${nome('latperf')} e ${nome('latperf1')}` }), ['latperf', 'latperf1'].filter((id) => knobs.includes(id)).sort());
});

test('o Cortex lê o Diário: evento "diario" chega pela tela e vira "mudados" para o forjador', () => {
  const core = read('src/core.js');
  assert.match(core, /kind: 'diario'/);
  assert.match(core, /Nexo\.journal\.record = /);
  assert.match(core, /Nexo\.journal\.markReverted = /);
  const cx = read('src/cortex/cortex.cjs');
  assert.match(cx, /mudados: safe\('diario', mudados, \{\}\)/);
  assert.match(cx, /kind === 'diario'\) mudadosCache = null/);
  assert.match(read('src/cortex/engine.js'), /mudados: here\.mudados, now: now\(\)/);
});

test('rotina (item 34): não prevê cada causa ausente e não lidera só porque as causas foram olhadas', () => {
  const hs = F.forge(latency, map()); // 39 ajustes: o caso em que a rotina ganhava mais

  const rot = hs.find((h) => h.source === 'rotina');
  assert.ok(!rot.predictions.some((p) => p.expect === 'ausente'));
  // PC sem causa: cada causa olhada aparece ausente. A rotina não pode virar a vencedora só por isso.
  let beliefs = Object.fromEntries(hs.map((h) => [h.key, h.prior]));
  const outcomes = [];
  for (const h of hs.filter((x) => x.source === 'mapa' || x.source === 'correlacao')) {
    const o = { action: 'lembrar', target: h.cause, observed: 'ausente', significant: true };
    beliefs = B.update(hs, beliefs, o);
    outcomes.push(o);
  }
  const v = B.verdict(hs, beliefs, outcomes);
  assert.notEqual(v.winner, rot.key, `rotina ${beliefs[rot.key]}`);
  assert.ok(beliefs[rot.key] < 0.5, `rotina ${beliefs[rot.key]}`);
});
