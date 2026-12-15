'use strict';
// Motor de investigação do Cortex (src/cortex/engine.js): abre, dá passos, grava tudo só acrescentando e retoma
// depois de o app fechar, lendo apenas os registros.
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, M, R, memoryStore, T0, edge, heatMap, anomaly, deep, heatAct, untilDone, kinds } = require('./cortex-engine.comum.cjs');

test('mind v0: interface existe e está vazia', async () => {
  assert.equal(M.available(), false);
  assert.deepEqual(await M.proposeHypotheses({}), []);
  assert.equal(await M.narrate({ type: 'notei', signal: 'cpu' }), null);
});

test('abre, dá passos até concluir apoiada e grava cada etapa', async () => {
  const store = memoryStore();
  const thoughts = [];
  const act = heatAct();
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0, onThought: (t) => thoughts.push(t) });
  const inv = await engine.open(anomaly());
  assert.ok(inv > 0);
  assert.equal(kinds(store, 'investigacao').length, 1);
  assert.ok(kinds(store, 'hipotese', inv).length >= 3, 'hipóteses gravadas');
  assert.equal(kinds(store, 'crenca', inv).length, 1, 'crença inicial');

  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'concluida');
  const end = kinds(store, 'conclusao', inv);
  assert.equal(end.length, 1);
  assert.equal(end[0].data.verdict.status, 'apoiada');
  assert.equal(end[0].data.verdict.winner, 'temp_cpu>clock_queda');
  assert.ok(act.calls.some((c) => c.startsWith('medir:')), 'só experimento leva a apoiada');

  const exps = kinds(store, 'experimento', inv);
  assert.equal(exps.length, act.calls.length, 'um experimento por ação feita');
  assert.ok(exps.every((r) => r.data.status === 'feito'));
  assert.equal(kinds(store, 'prova', inv).length, exps.length, 'uma prova por experimento');
  assert.ok(kinds(store, 'prova', inv).every((p) => exps.some((x) => x.id === p.ref)), 'prova aponta para o experimento');
  assert.equal(kinds(store, 'crenca', inv).length, exps.length + 1, 'nova crença a cada resultado, a anterior fica');

  // Eventos do mapa: a favor nas ligações da vencedora, e o motor não mexe sozinho no mapa.
  const events = engine.mapEvents(inv);
  assert.deepEqual(events.filter((e) => e.kind === 'experimento-a-favor').map((e) => e.edgeId), ['temp_cpu>clock_queda']);
  assert.ok(events.every((e) => e.inv === inv && e.at === T0));
  assert.equal(kinds(store, 'relacao', inv).length, events.length);
  assert.equal(engine.mapEvents(inv).length, events.length, 'ler os eventos não grava nada');

  assert.equal(thoughts.length, kinds(store, 'pensamento', inv).length, 'cada pensamento gravado também é avisado');
  for (const t of thoughts) assert.doesNotMatch(t, /provavelmente|talvez seja|deve ser|com certeza/i);
  assert.ok(kinds(store, 'pensamento', inv).some((p) => p.data.step.type === 'conclusao'));
  assert.equal(await engine.step(inv), 'concluida', 'concluída fica concluída');
});

test('a mesma lentidão de novo anexa prova na investigação aberta em vez de abrir outra', async () => {
  const store = memoryStore();
  const engine = E.createEngine({ store, map: heatMap(), act: heatAct(), ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const again = await engine.open(anomaly('clock_queda', { at: T0 + 60000 }));
  assert.equal(again, inv);
  assert.equal(engine.attach(anomaly('clock_queda', { at: T0 + 120000 })), inv);
  assert.equal(kinds(store, 'investigacao').length, 1);
  assert.equal(kinds(store, 'prova', inv).length, 2, 'cada repetição vira prova');
  assert.equal(engine.attach(anomaly('cpu')), null, 'outro sintoma não anexa');
  const other = await engine.open(anomaly('cpu'));
  assert.notEqual(other, inv);
});

test('app fechado no meio: um motor novo com a mesma loja retoma do passo seguinte', async () => {
  // Corrida inteira sem interrupção, como referência.
  const refStore = memoryStore();
  const refAct = heatAct();
  const ref = E.createEngine({ store: refStore, map: heatMap(), act: refAct, ctx: deep(), now: () => T0 });
  const refInv = await ref.open(anomaly());
  await untilDone(ref, refInv);

  const store = memoryStore();
  const first = heatAct();
  const a = E.createEngine({ store, map: heatMap(), act: first, ctx: deep(), now: () => T0 });
  const inv = await a.open(anomaly());
  await a.step(inv);
  await a.step(inv);
  assert.equal(first.calls.length, 2);

  const second = heatAct();
  const b = E.createEngine({ store, map: heatMap(), act: second, ctx: deep(), now: () => T0 });
  assert.deepEqual(await b.resume(), [inv]);
  await untilDone(b, inv);
  assert.deepEqual([...first.calls, ...second.calls], refAct.calls, 'nenhum passo repetido nem pulado');
  assert.ok(second.calls.every((c) => !first.calls.includes(c)));
  const end = kinds(store, 'conclusao', inv)[0].data.verdict;
  assert.deepEqual(end, kinds(refStore, 'conclusao', refInv)[0].data.verdict);
  assert.deepEqual(await b.resume(), [], 'concluída não volta como aberta');
});

test('pedir antes: grava pedido e devolve aguardando até a pessoa aprovar; negar tira a ação da lista', async () => {
  // Ajuste ligado ao teste: a única prova possível é mexer nele.
  const map = () => R.createMap([edge('ajuste:perfepp', 'bench:single', 0.6, 'afeta')]);
  const sym = anomaly('bench:single');
  const make = () => {
    const calls = [];
    const fn = async (a) => {
      calls.push(`${a.type}:${a.target}`);
      // A medição sozinha não decide (fica dentro do ruído): sobra mexer no ajuste.
      const o = a.type === 'intervir' ? ['sobe', true] : a.type === 'esperar' ? ['sobe', true] : a.target === 'ajuste:perfepp' ? ['antes', true] : a.type === 'medir' ? ['igual', false] : ['ausente', true];
      return { action: a.type, target: a.target, observed: o[0], significant: o[1] };
    };
    fn.calls = calls;
    return fn;
  };

  const store = memoryStore();
  const act = make();
  const engine = E.createEngine({ store, map: map(), act, ctx: deep({ permission: 'pedir' }), now: () => T0 });
  const inv = await engine.open(sym);
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'aguardando');
  assert.ok(!act.calls.some((c) => c.startsWith('intervir:')), 'não mexe sem autorização');
  const asks = kinds(store, 'pedido', inv);
  assert.equal(asks.length, 1);
  assert.equal(asks[0].data.action.type, 'intervir');
  assert.equal(await engine.step(inv), 'aguardando');
  assert.equal(kinds(store, 'pedido', inv).length, 1, 'não repete o pedido');
  assert.ok(engine.approve(inv));
  await untilDone(engine, inv);
  assert.ok(act.calls.includes('intervir:ajuste:perfepp'));
  assert.equal(kinds(store, 'pedido', inv).length, 2, 'a resposta é um registro novo; o pedido fica como estava');

  const store2 = memoryStore();
  const act2 = make();
  const e2 = E.createEngine({ store: store2, map: map(), act: act2, ctx: deep({ permission: 'pedir' }), now: () => T0 });
  const inv2 = await e2.open(sym);
  await untilDone(e2, inv2);
  assert.ok(e2.deny(inv2));
  assert.equal(e2.approve(inv2), false, 'nada mais pendente');
  const after = await untilDone(e2, inv2);
  assert.notEqual(after[after.length - 1], 'aguardando');
  assert.ok(!act2.calls.some((c) => c.startsWith('intervir:')));
});

test('nenhum registro é sobrescrito: a loja só cresce e os dados gravados não mudam depois', async () => {
  const store = memoryStore();
  const engine = E.createEngine({ store, map: heatMap(), act: heatAct({ 'medir:bench:multi': { observed: 'interrompido' } }), ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  let count = store.rows.length;
  for (let i = 0; i < 30; i++) {
    const r = await engine.step(inv);
    assert.ok(store.rows.length >= count);
    count = store.rows.length;
    engine.attach(anomaly());
    if (r === 'concluida') break;
  }
  await engine.resume();
  engine.mapEvents(inv);
  store.rows.forEach((row, i) => {
    assert.equal(row.id, i + 1);
    assert.equal(JSON.stringify(row.data), row.snapshot, `registro ${row.id} (${row.kind}) foi mexido`);
  });
});

test('esperar sem resultado: esperando-repetir até a lentidão repetir, e a repetição vira o resultado', async () => {
  const store = memoryStore();
  const act = heatAct({ 'esperar:clock_queda': null });
  // No leve (teste pesado bloqueado) a espera fica parada; no profundo ela pode medir enquanto espera (teste abaixo).
  let isDeep = false;
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: () => deep({ deep: isDeep })(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'esperando-repetir');
  const calls = act.calls.length;
  assert.equal(await engine.step(inv), 'esperando-repetir');
  assert.equal(act.calls.length, calls, 'não chama de novo enquanto espera');
  assert.equal(kinds(store, 'pensamento', inv).filter((p) => p.data.step.type === 'pausa').length, 0, 'esperar no leve não narra pausa');
  isDeep = true;
  const waiting = kinds(store, 'experimento', inv).find((r) => r.data.status === 'esperando');
  assert.ok(waiting);

  assert.equal(engine.attach(anomaly('clock_queda', { data: { value: 0.5, outcome: { observed: 'sobe', significant: true } } })), inv);
  const done = kinds(store, 'experimento', inv).filter((r) => r.data.status === 'feito' && r.prev === waiting.id);
  assert.equal(done.length, 1, 'o resultado aponta para a espera');
  assert.deepEqual(done[0].data.outcome, { action: 'esperar', target: 'clock_queda', observed: 'sobe', significant: true });
  assert.ok(kinds(store, 'prova', inv).some((p) => p.ref === done[0].id));
  const rest = await untilDone(engine, inv);
  assert.equal(rest[rest.length - 1], 'concluida');
  assert.equal(act.calls.filter((c) => c === 'esperar:clock_queda').length, 1, 'esperar não é refeito');
});

test('P2: em espera e no profundo, um teste ativo útil roda na mesma investigação sem cancelar a espera', async () => {
  const store = memoryStore();
  const act = heatAct({ 'esperar:clock_queda': null });
  let isDeep = false;
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: () => deep({ deep: isDeep })(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'esperando-repetir');
  assert.ok(!act.calls.some((c) => c.startsWith('medir:')), 'no leve não mede');
  const waiting = kinds(store, 'experimento', inv).find((r) => r.data.status === 'esperando');
  // Entrou no profundo: a espera continua, mas o tempo do PC parado é usado num medir.
  isDeep = true;
  const r = await engine.step(inv);
  assert.ok(r === 'continua' || r === 'concluida', r);
  assert.ok(act.calls.some((c) => c.startsWith('medir:')), `não mediu na espera: ${act.calls.join(' ')}`);
  assert.equal(act.calls.filter((c) => c === 'esperar:clock_queda').length, 1, 'esperar não é refeito');
  assert.ok(!kinds(store, 'experimento', inv).some((x) => x.prev === waiting.id), 'a espera não foi cancelada');
  const rest = await untilDone(engine, inv);
  assert.equal(rest[rest.length - 1], 'concluida');
  assert.equal(kinds(store, 'conclusao', inv)[0].data.verdict.status, 'apoiada');
  assert.equal(kinds(store, 'conclusao', inv)[0].data.verdict.winner, 'temp_cpu>clock_queda');
  // Concluída: a repetição da lentidão já não anexa nela.
  assert.equal(engine.attach(anomaly()), null);
});

test('P2: a contagem diária não bloqueia uma ação nem pausa por cota', async () => {
  const store = memoryStore();
  const act = heatAct({ 'esperar:clock_queda': null });
  let ctx = deep({ deep: false });
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: () => ctx(), now: () => T0 });
  const inv = await engine.open(anomaly());
  await untilDone(engine, inv);
  const calls = act.calls.length;
  ctx = deep({ activeToday: 100 });
  assert.equal(await engine.step(inv), 'concluida');
  assert.ok(act.calls.length > calls, 'a contagem diária não limita os testes úteis');
});

test('planejador pausa (ritmo leve): pausada, um pensamento só, e continua quando o PC fica livre', async () => {
  const store = memoryStore();
  let isDeep = false;
  const act = heatAct();
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: () => deep({ deep: isDeep })(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'pausada');
  assert.ok(!act.calls.some((c) => c.startsWith('medir:')), 'no leve não mede');
  const thoughts = kinds(store, 'pensamento', inv).length;
  const exps = kinds(store, 'experimento', inv).length;
  assert.equal(await engine.step(inv), 'pausada');
  assert.equal(await engine.step(inv), 'pausada');
  assert.equal(kinds(store, 'pensamento', inv).length, thoughts, 'pausa repetida não enche o diário');
  assert.equal(kinds(store, 'experimento', inv).length, exps);
  assert.equal(kinds(store, 'conclusao', inv).length, 0, 'pausar não conclui');
  isDeep = true;
  const rest = await untilDone(engine, inv);
  assert.equal(rest[rest.length - 1], 'concluida');
  assert.equal(kinds(store, 'conclusao', inv)[0].data.verdict.status, 'apoiada');
});

test('teste interrompido: experimento interrompido, sem prova, crença igual, e a ação é refeita', async () => {
  const store = memoryStore();
  const act = heatAct({ 'medir:bench:multi': (calls) => (calls.filter((c) => c === 'medir:bench:multi').length === 1 ? { observed: 'interrompido' } : { observed: 'desce', significant: true }) });
  const engine = E.createEngine({ store, map: heatMap(), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  for (let i = 0; i < 40; i++) {
    const before = store.latest('crenca', { inv }).id;
    const proofs = kinds(store, 'prova', inv).length;
    const r = await engine.step(inv);
    const last = kinds(store, 'experimento', inv).pop();
    if (last && last.data.status === 'interrompido') {
      assert.equal(r, 'continua');
      assert.equal(store.latest('crenca', { inv }).id, before, 'crença não muda');
      assert.equal(kinds(store, 'prova', inv).length, proofs, 'interrompido não vira prova');
      assert.ok(kinds(store, 'pensamento', inv).pop().data.step.type === 'interrompido');
      break;
    }
    assert.ok(r === 'continua', `parou antes de interromper: ${r}`);
  }
  await untilDone(engine, inv);
  assert.equal(act.calls.filter((c) => c === 'medir:bench:multi').length, 2, 'refeito');
  assert.equal(kinds(store, 'experimento', inv).filter((r) => r.data.status === 'interrompido').length, 1);
});

test('nada separa as explicações: necessidade + conclusão não resolvido', async () => {
  const store = memoryStore();
  // Mapa vazio: o forjador só tem a rotina, o programa pesado genérico e a desconhecida. Nada aparece na memória e o
  // sintoma volta de leve: cada pista fraca puxa para um lado, e ninguém fica na frente.
  const act = async (a) => ({ action: a.type, target: a.target, observed: a.type === 'lembrar' ? 'ausente' : 'sobe', significant: false });
  const engine = E.createEngine({ store, map: R.createMap([]), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly('travadas'));
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'concluida');
  const need = kinds(store, 'necessidade', inv);
  assert.equal(need.length, 1);
  assert.ok(Array.isArray(need[0].data.between) && need[0].data.between.length >= 2);
  assert.equal(typeof need[0].data.reason, 'string');
  const end = kinds(store, 'conclusao', inv)[0].data;
  assert.equal(end.verdict.status, 'nao-resolvido');
  assert.equal(end.verdict.winner, null, 'sem vencedora: não resolvido sem ninguém');
  assert.ok(Array.isArray(end.verdict.refuted));
  // Tudo o que o programa pesado previa já foi olhado: não dá para dizer "faltou medir" dele.
  assert.deepEqual(need[0].data.missing, []);
  assert.deepEqual(end.missing, []);
  assert.equal(need[0].data.outside, true, 'o que falta está fora do que eu meço');
  const said = kinds(store, 'pensamento', inv).filter((p) => ['necessidade', 'conclusao'].includes(p.data.step.type)).map((p) => p.data.text);
  assert.match(said[0], /fora do que eu consigo medir/);
  assert.doesNotMatch(said.join(' '), /Programa pesado/);
});

test('sem passo novo mas com vencedora correlacionada: conclui correlacionada e diz o que falta para provar', async () => {
  const store = memoryStore();
  // Só calor → clock no mapa (sem teste do lab ligado): a memória e a espera apontam o calor, mas não há experimento.
  const act = heatAct();
  const engine = E.createEngine({ store, map: R.createMap([edge('temp_cpu', 'clock_queda')]), act, ctx: deep(), now: () => T0 });
  const inv = await engine.open(anomaly());
  const seen = await untilDone(engine, inv);
  assert.equal(seen[seen.length - 1], 'concluida');
  assert.ok(!act.calls.some((c) => /^(medir|intervir):/.test(c)));
  const end = kinds(store, 'conclusao', inv)[0].data.verdict;
  assert.equal(end.status, 'correlacionada');
  assert.equal(end.winner, 'temp_cpu>clock_queda');
  const need = kinds(store, 'necessidade', inv);
  assert.equal(need.length, 1);
  assert.equal(need[0].data.goal, 'apoiada', 'a necessidade é a prova que faltou');
  assert.deepEqual(need[0].data.between, ['temp_cpu>clock_queda']);
  assert.deepEqual(need[0].data.missing, [], 'nenhum teste do lab mede o calor neste mapa');
  assert.match(kinds(store, 'pensamento', inv).find((p) => p.data.step.type === 'necessidade').data.text, /teste/);
  assert.ok(!engine.mapEvents(inv).some((e) => e.kind === 'experimento-a-favor'), 'correlacionada não é prova');
});
