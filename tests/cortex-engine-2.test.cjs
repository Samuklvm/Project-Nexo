// Parte 2 de 2 de cortex-engine.test.cjs (dividido pela guarda de tamanho).
'use strict';
// Motor de investigação do Cortex (src/cortex/engine.js): abre, dá passos, grava tudo só acrescentando e retoma
// depois de o app fechar, lendo apenas os registros.
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, R, memoryStore, T0, edge, heatMap, anomaly, deep, heatAct, untilDone, kinds, flaky, reference } = require('./cortex-engine.comum.cjs');

test('não conclui apoiada se um teste forte contradiz a vencedora', async () => {
  const store = memoryStore();
  // Calor bate em tudo, mas o teste de todos os núcleos ficou igual (forte): a explicação não se sustenta inteira.
  const act = heatAct({ 'medir:bench:multi': { observed: 'igual', significant: true } });
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  await untilDone(engine, inv);
  assert.ok(act.calls.includes('medir:bench:single') && act.calls.includes('medir:bench:multi'));
  const end = kinds(store, 'conclusao', inv)[0].data.verdict;
  assert.notEqual(end.status, 'apoiada');
  assert.ok(!engine.mapEvents(inv).some((e) => e.kind === 'experimento-a-favor'));
});

test('hipótese derrubada por teste forte gera experimento-contra na ligação dela', async () => {
  const store = memoryStore();
  // O calor não aparece na memória, o sintoma não repete e os dois testes do lab ficam iguais (tudo forte): calor cai.
  const strong = (observed) => ({ observed, significant: true });
  const act = heatAct({ 'lembrar:temp_cpu': strong('ausente'), 'esperar:clock_queda': strong('igual'), 'medir:bench:multi': strong('igual'), 'medir:bench:single': strong('igual') });
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  await untilDone(engine, inv);
  const end = kinds(store, 'conclusao', inv)[0].data.verdict;
  assert.ok(end.refuted.includes('temp_cpu>clock_queda'), JSON.stringify(end));
  assert.ok(engine.mapEvents(inv).some((e) => e.kind === 'experimento-contra' && e.edgeId === 'temp_cpu>clock_queda'));
});

test('crença não grava: o passo para (falha-gravacao) e a próxima leitura refaz a crença, sem repetir a ação', async () => {
  const ref = await reference();
  let once = true;
  const store = flaky((kind, data, opts) => kind === 'crenca' && opts.ref != null && once && !(once = false));
  const act = heatAct();
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  assert.equal(await engine.step(inv), 'falha-gravacao');
  const exp = kinds(store, 'experimento', inv);
  assert.equal(exp.length, 1);
  assert.equal(kinds(store, 'crenca', inv).filter((c) => c.ref === exp[0].id).length, 0);
  assert.equal(kinds(store, 'pensamento', inv).filter((p) => p.data.step.type === 'resultado').length, 0, 'parou antes de narrar');
  await untilDone(engine, inv);
  assert.deepEqual(act.calls, ref.calls, 'a ação não foi refeita nem contada duas vezes');
  const fixed = kinds(store, 'crenca', inv).filter((c) => c.ref === exp[0].id);
  assert.equal(fixed.length, 1, 'crença refeita, uma vez só');
  const chain = kinds(store, 'crenca', inv);
  assert.ok(chain.slice(1).every((c, i) => c.prev === chain[i].id), 'cada crença aponta para a anterior');
  assert.deepEqual(kinds(store, 'conclusao', inv)[0].data.verdict, ref.verdict);
});

test('experimento não grava: o passo para e a ação é refeita (a evidência entra uma vez só)', async () => {
  let once = true;
  const store = flaky((kind, data) => kind === 'experimento' && data.status === 'feito' && once && !(once = false));
  const act = heatAct();
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  assert.equal(await engine.step(inv), 'falha-gravacao');
  assert.equal(kinds(store, 'experimento', inv).length, 0);
  assert.equal(kinds(store, 'prova', inv).length, 0, 'nada gravado depois da falha');
  assert.equal(kinds(store, 'crenca', inv).length, 1);
  await untilDone(engine, inv);
  const first = act.calls[0];
  assert.equal(act.calls.filter((c) => c === first).length, 2, 'refeita');
  assert.equal(kinds(store, 'experimento', inv).filter((r) => `${r.data.action.type}:${r.data.action.target}` === first).length, 1);
  assert.equal(kinds(store, 'conclusao', inv)[0].data.verdict.status, 'apoiada');
});

test('pedido, necessidade e conclusão que não gravam também param o passo', async () => {
  const store = flaky((kind) => kind === 'conclusao');
  const engine = E.createEngine({ store, map: heatMap(), act: heatAct(), ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'falha-gravacao');
  assert.equal(kinds(store, 'relacao', inv).length, 0, 'sem conclusão, sem eventos do mapa');
  store.heal();
  assert.equal(await engine.step(inv), 'concluida');
  assert.equal(kinds(store, 'conclusao', inv).length, 1);

  const asks = flaky((kind) => kind === 'pedido');
  const map = R.createMap([edge('ajuste:perfepp', 'bench:single', 0.6, 'afeta')]);
  const act = async (a) => ({ action: a.type, target: a.target, observed: a.type === 'intervir' || a.type === 'esperar' ? 'sobe' : a.target === 'ajuste:perfepp' ? 'antes' : a.type === 'medir' ? 'igual' : 'ausente', significant: a.type !== 'medir' });
  const e2 = E.createEngine({ store: asks, map, act, ctx: deep({ permission: 'pedir' }), now: () => T0 });
  const inv2 = await e2.open(anomaly('bench:single'));
  const r2 = await untilDone(e2, inv2);
  assert.equal(r2[r2.length - 1], 'falha-gravacao', 'sem o pedido gravado, não diz que está aguardando');
  assert.equal(e2.approve(inv2), false);
});

test('app morre entre a prova e a crença: um motor novo refaz a crença e segue igual à corrida sem queda', async () => {
  const ref = await reference();
  const store = memoryStore();
  const record = store.record;
  let crash = true;
  store.record = (kind, opts) => {
    if (crash && kind === 'crenca' && opts && opts.ref != null) { crash = false; throw new Error('o app fechou'); }
    return record(kind, opts);
  };
  const first = heatAct();
  const a = E.createEngine({ store, map: heatMap(), act: first, ctx: deep(), now: () => T0 });
  const inv = await a.open(anomaly());
  await a.step(inv).catch(() => {});
  assert.equal(kinds(store, 'experimento', inv).length, 1);
  assert.equal(kinds(store, 'prova', inv).length, 1);

  const second = heatAct();
  const b = E.createEngine({ store, map: heatMap(), act: second, ctx: deep(), now: () => T0 });
  assert.deepEqual(await b.resume(), [inv]);
  await untilDone(b, inv);
  assert.deepEqual([...first.calls, ...second.calls], ref.calls);
  const exp = kinds(store, 'experimento', inv)[0];
  assert.equal(kinds(store, 'crenca', inv).filter((c) => c.ref === exp.id).length, 1, 'crença do primeiro resultado refeita');
  assert.deepEqual(kinds(store, 'conclusao', inv)[0].data.verdict, ref.verdict);
});

test('medir sem referência ainda: experimento invalido que NÃO conta como feito; o mesmo teste é refeito e aí vale', async () => {
  const store = memoryStore();
  // O primeiro medir (seja qual for o teste) ainda não tem referência; depois, a máquina responde de verdade.
  let first = null;
  const once = (target) => () => { if (!first) { first = target; return { observed: 'sem-referencia', significant: false }; } return { observed: 'desce', significant: true }; };
  const act = heatAct({ 'medir:bench:single': once('bench:single'), 'medir:bench:multi': once('bench:multi') });
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'concluida');
  assert.ok(first, 'nunca mediu');
  const order = act.calls.filter((c) => c.startsWith('medir:'));
  assert.deepEqual(order.slice(0, 2), [`medir:${first}`, `medir:${first}`], order.join(', '));
  const exps = kinds(store, 'experimento', inv).map((r) => r.data);
  assert.ok(exps.some((e) => e.status === 'invalido' && e.detail === 'sem-referencia'));
  assert.ok(exps.some((e) => e.status === 'feito' && e.action.target === first));
  // Sem prova para o invalido; a frase é a do narrador para "sem referência".
  assert.equal(kinds(store, 'prova', inv).filter((p) => p.data.outcome && p.data.outcome.observed === 'sem-referencia').length, 0);
  assert.ok(kinds(store, 'pensamento', inv).some((p) => /referência/.test(p.data.text)));
  // Outro invalido continua contando como feito (não repete).
  const store2 = memoryStore();
  const act2 = heatAct({ 'medir:bench:single': { observed: 'xyz', significant: false }, 'medir:bench:multi': { observed: 'xyz', significant: false } });
  const engine2 = E.createEngine({ store: store2, map: heatMap(), act: act2, ctx: deep(), now: () => T0 });
  const inv2 = await engine2.open(anomaly());
  await untilDone(engine2, inv2);
  for (const b of ['bench:single', 'bench:multi']) assert.ok(act2.calls.filter((c) => c === `medir:${b}`).length <= 1, act2.calls.join(', '));
});

test('pausa por ritmo vira passo "pausa" ("Pausei: …"): o ritmo não mudou, ele já era o leve (P6)', async () => {
  for (const [extra, why, type] of [[{ deep: false }, 'ritmo', 'pausa']]) {
    const store = memoryStore();
    const engine = E.createEngine({ store, map: heatMap(), act: heatAct(), ctx: deep(extra), now: () => T0 });
    const inv = await engine.open(anomaly());
    const seen = await untilDone(engine, inv);
    assert.equal(seen[seen.length - 1], 'pausada');
    const last = kinds(store, 'pensamento', inv).pop();
    assert.equal(last.data.pause, why);
    assert.equal(last.data.step.type, type);
    assert.match(last.data.text, /^Pausei: /);
    assert.doesNotMatch(last.data.text, /Voltei/);
    if (why === 'ritmo') assert.equal(last.data.text, 'Pausei: o próximo passo é um teste pesado, e esse eu só faço com o computador parado.');
  }
});

test('E2: bloqueio passageiro (processador quente) volta como interrompido com o motivo: não conta como feito e o teste é refeito', async () => {
  const store = memoryStore();
  let hot = true;
  const act = heatAct({ 'medir:bench:multi': () => (hot ? { observed: 'interrompido', motivo: 'quente', reason: 'o processador está a 91 °C; espero esfriar para medir (limite 80 °C)' } : { observed: 'desce', significant: true }) });
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  for (let i = 0; i < 40 && !kinds(store, 'experimento', inv).some((r) => r.data.status === 'interrompido'); i++) await engine.step(inv);
  const cut = kinds(store, 'experimento', inv).find((r) => r.data.status === 'interrompido');
  assert.ok(cut, 'não interrompeu');
  assert.equal(cut.data.detail, 'quente');
  assert.ok(!kinds(store, 'experimento', inv).some((r) => r.data.status === 'falhou'), 'bloqueio passageiro virou falha');
  const said = kinds(store, 'pensamento', inv).filter((p) => p.data.step.type === 'interrompido').pop().data.text;
  assert.match(said, /91 °C/);
  assert.doesNotMatch(said, /você voltou/);
  hot = false;
  await untilDone(engine, inv);
  assert.equal(act.calls.filter((c) => c === 'medir:bench:multi').length, 2, 'refeito');
});

test('E2: ajuste sem ponto de restauração válido (venceu) volta a pedir autorização em vez de sumir da investigação', async () => {
  const map = () => R.createMap([edge('ajuste:boostmode', 'bench:single', 0.6, 'afeta')]);
  const store = memoryStore();
  let point = false;
  const calls = [];
  const act = async (a) => {
    calls.push(`${a.type}:${a.target}`);
    if (a.type === 'intervir') return point ? { observed: 'sobe', significant: true } : { observed: 'interrompido', motivo: 'ponto', reason: 'sem um ponto de restauração recente' };
    if (a.type === 'lembrar' && a.target === 'ajuste:boostmode') return { observed: 'antes', significant: true };
    if (a.type === 'medir') return { observed: 'igual', significant: false };
    return { observed: a.type === 'esperar' ? 'sobe' : 'ausente', significant: true };
  };
  const engine = E.createEngine({ store, map: map(), act, ctx: deep({ permission: 'pedir' }), now: () => T0 });
  const inv = await engine.open(anomaly('bench:single'));
  assert.equal((await untilDone(engine, inv)).pop(), 'aguardando');
  assert.ok(engine.approve(inv));
  // Aprovado, mas o ponto venceu antes do teste rodar: pede de novo (o "Pode testar" cria um ponto novo).
  assert.equal((await untilDone(engine, inv)).pop(), 'aguardando');
  assert.equal(kinds(store, 'experimento', inv).filter((r) => r.data.status === 'interrompido' && r.data.detail === 'ponto').length, 1);
  assert.equal(kinds(store, 'pedido', inv).filter((r) => r.ref == null).length, 2, 'não pediu de novo');
  point = true;
  assert.ok(engine.approve(inv));
  await untilDone(engine, inv);
  assert.equal(calls.filter((c) => c === 'intervir:ajuste:boostmode').length, 2);
  assert.ok(kinds(store, 'experimento', inv).some((r) => r.data.action.type === 'intervir' && r.data.status === 'feito'));
});

test('E2: espera por bloqueio passageiro (ctx.hold) vira pausa "Pausei" com o motivo, uma vez só', async () => {
  const store = memoryStore();
  let hold = 'quente';
  const act = heatAct();
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: () => deep({ hold })(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const seen = await untilDone(engine, inv);
  assert.equal(seen.pop(), 'pausada');
  assert.ok(!act.calls.some((c) => c.startsWith('medir:')));
  const pauses = kinds(store, 'pensamento', inv).filter((p) => p.data.step.type === 'pausa');
  assert.equal(pauses.length, 1);
  assert.match(pauses[0].data.text, /^Pausei: /);
  assert.equal(await engine.step(inv), 'pausada');
  assert.equal(kinds(store, 'pensamento', inv).filter((p) => p.data.step.type === 'pausa').length, 1);
  hold = null;
  assert.equal((await untilDone(engine, inv)).pop(), 'concluida');
});
