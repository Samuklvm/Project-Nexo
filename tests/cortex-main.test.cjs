'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMemory, Lab, Cortex, MIN, T0, tmp, setup, lentidao, goDeep, tickUntil, experiments } = require('./cortex-main.comum.cjs');

test('minuto e lentidão entram na memória eterna', async () => {
  const t = setup();
  t.cortex.observeMinute({ t: T0 - MIN, cpu: 42, mem: 50, disk: 3, gpu: 7, temp: 51, cpuTemp: 60, clock: 3900, clockRatio: 0.97, culprit: 'chrome' });
  t.cortex.observeEvent(lentidao(T0));
  const rows = t.memory.minutes({ from: T0 - 2 * MIN, to: T0 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cpu, 42);
  assert.equal(rows[0].culprit, 'chrome');
  const evs = t.memory.events({ kind: 'lentidao' });
  assert.equal(evs.length, 1);
  assert.equal(evs[0].data.kind, 'cpu');
  // O tique abre a investigação de "cpu" com a lentidão.
  await t.cortex.tick();
  const list = t.cortex.list({ limit: 10 });
  assert.equal(list.length, 1);
  assert.equal(list[0].symptom, 'cpu');
  assert.ok(t.env.emits.some((e) => e.channel === 'cortex:update'), 'avisou a tela');
});

test('sintoma de cada lentidão: cpu, memória, calor e queda de clock', () => {
  assert.equal(Cortex.symptomOfEpisode({ kind: 'cpu' }), 'cpu');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'memory' }), 'mem');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'thermal' }), 'temp');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'throttle' }), 'clock_queda');
  assert.equal(Cortex.symptomOfEpisode({ kind: 'outra-coisa' }), null);
});

test('achados de sessão: gargalo vira sintoma; limite de quadros e equilibrado não abrem nada', () => {
  const of = (verdict, findings = []) => Cortex.symptomsOfSession({ bottleneck: { verdict }, findings });
  // GPU no limite com desempenho real é o caso normal num jogo (como limite de quadros e equilibrado): não abre nada.
  assert.deepEqual(of('gpu'), []);
  assert.deepEqual(of('gpu', [{ id: 'fps-stutter' }]), ['travadas']);
  assert.deepEqual(of('gpu-energia'), ['gpu']);
  assert.deepEqual(of('gpu-calor'), ['temp']);
  assert.deepEqual(of('cpu-calor'), ['temp']);
  assert.deepEqual(of('cpu-thread'), ['cpu']);
  assert.deepEqual(of('cpu-total'), ['cpu']);
  assert.deepEqual(of('memoria'), ['mem']);
  assert.deepEqual(of('limite-de-quadros'), []);
  assert.deepEqual(of('equilibrado'), []);
  assert.deepEqual(of('equilibrado', [{ id: 'fps-stutter' }]), ['travadas']);
  assert.deepEqual(of(null), []);
});

test('sessão com achado cpu-thread abre investigação de cpu; sessão equilibrada não abre', async () => {
  const t = setup();
  const meta = { startedAt: T0 - 30 * MIN, endedAt: T0 };
  t.cortex.observeSession({ id: 's-eq', summary: { meta, bottleneck: { verdict: 'equilibrado' }, findings: [] }, samples: [{ t: T0 - MIN, cpu: 30 }] });
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0);
  t.cortex.observeSession({ id: 's-cpu', summary: { meta, bottleneck: { verdict: 'cpu-thread' }, findings: [] }, samples: [{ t: T0 - MIN, cpu: 30, maxCore: 99 }] });
  await t.cortex.tick();
  const list = t.cortex.list({ limit: 10 });
  assert.equal(list.length, 1);
  assert.equal(list[0].symptom, 'cpu');
  assert.equal(t.memory.events({ kind: 'sessao' }).length, 2);
});

test('evento do lab não abre investigação: cada braço medido vira evento do mapa', async () => {
  const t = setup();
  const arm = { key: 'minstate=100', knob: 'minstate', value: 100, benches: ['burst', 'latency'], verdict: 'melhorou',
    results: { burst: { verdict: 'melhorou', confidence: 'alta' }, latency: { verdict: 'sem-diferenca', confidence: 'media' } } };
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'completed', arms: [arm] } });
  await t.cortex.tick();
  assert.equal(t.memory.list('investigacao', { limit: 10 }).length, 0);
  const rel = t.memory.list('relacao', { limit: 10 }).map((r) => r.data);
  assert.ok(rel.some((e) => e.edgeId === 'ajuste:minstate>bench:burst' && e.kind === 'experimento-a-favor'), JSON.stringify(rel));
  assert.ok(rel.some((e) => e.edgeId === 'ajuste:minstate>bench:latency' && e.kind === 'experimento-contra'), JSON.stringify(rel));
});

test('permissão: o padrão é observar; "sozinho" sem frase vale com teto baixo; subir o teto (modo extremo) exige a frase', () => {
  const t = setup();
  assert.deepEqual(t.cortex.settings(), { permission: 'observar', maxRisk: 'baixo', chosen: false, recommended: 'observar', emUso: false, extremo: { on: false, modo: 'botao' }, semInterrupcoes: { on: false, desde: null, ultimo: null } });
  // Ligar os testes sozinho é um clique explícito da pessoa: sem frase, e sempre no risco baixo.
  const auto = t.cortex.setSettings({ permission: 'sozinho', maxRisk: 'alto' });
  assert.equal(auto.ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().maxRisk, t.cortex.settings().chosen], ['sozinho', 'baixo', true]);
  // "Pedir" com risco acima do baixo (o patch antigo, que agora liga o modo extremo): a frase continua obrigatória.
  const refused = t.cortex.setSettings({ permission: 'pedir', maxRisk: 'alto' });
  assert.equal(refused.ok, false);
  assert.equal(t.cortex.settings().permission, 'sozinho');
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'alto', consent: 'entendo' }).ok, false);
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' }).ok, true);
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().maxRisk, t.cortex.settings().extremo.on], ['pedir', 'alto', true]);
  // Baixar o teto não pede frase; voltar a subir pede.
  assert.equal(t.cortex.setSettings({ maxRisk: 'baixo' }).ok, true);
  assert.equal(t.cortex.setSettings({ maxRisk: 'moderado' }).ok, false);
  assert.equal(t.cortex.setSettings({ permission: 'observar' }).ok, true);
  // Configuração guardada como registro eterno e no meta, com chosen.
  const meta = JSON.parse(t.memory.getMeta('cortex.config'));
  assert.equal(meta.permission, 'observar');
  assert.equal(meta.chosen, true);
  assert.ok(t.memory.list('ajuste', { limit: 20 }).every((r) => r.data.config.chosen === true));
  // Um Cortex novo com a mesma memória lembra a escolha.
  const again = setup({ memory: { ok: true, memory: t.memory } });
  assert.equal(again.cortex.settings().permission, 'observar');
  assert.equal(again.cortex.settings().chosen, true);
});

test('Sem interrupções (fatia 4): chave só da pessoa, fora da permissão; lembra o último período e sobrevive a reiniciar', () => {
  const t = setup();
  const on = t.cortex.setSettings({ semInterrupcoes: true });
  assert.equal(on.ok, true);
  const s = t.cortex.settings();
  assert.deepEqual([s.semInterrupcoes.on, s.semInterrupcoes.desde, s.chosen, s.permission], [true, T0, false, 'observar'], 'ligar não conta como escolher a permissão');
  assert.equal(t.env.emits.some((e) => e.payload && e.payload.settings && e.payload.settings.semInterrupcoes.on === true), true, 'a tela fica sabendo');
  assert.equal(t.memory.list('ajuste', { limit: 10 }).filter((r) => r.data.origem === 'cortex.silencio').length, 1);
  // Repetir o mesmo valor não grava de novo.
  assert.equal(t.cortex.setSettings({ semInterrupcoes: true }).ok, true);
  assert.equal(t.memory.list('ajuste', { limit: 10 }).filter((r) => r.data.origem === 'cortex.silencio').length, 1);
  // Um Cortex novo com a mesma memória continua calado.
  assert.equal(setup({ memory: { ok: true, memory: t.memory }, clock: t.clock }).cortex.settings().semInterrupcoes.on, true);
  t.clock.t = T0 + 90 * MIN;
  assert.equal(t.cortex.setSettings({ semInterrupcoes: false }).ok, true);
  assert.deepEqual(t.cortex.settings().semInterrupcoes, { on: false, desde: null, ultimo: { desde: T0, ate: T0 + 90 * MIN } }, 'o resumo sabe o período em que ficou calado');
  // Junto com a permissão, as duas coisas valem (e aí sim é uma escolha).
  assert.equal(t.cortex.setSettings({ permission: 'pedir', semInterrupcoes: true }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().chosen, t.cortex.settings().semInterrupcoes.on], ['pedir', true, true]);
});

test('flag legada de IA local não muda a permissão nem o recomendado', async () => {
  const dir = tmp();
  const pre = createMemory({ dir, now: () => T0 });
  pre.memory.setMeta('ia-local.aceita', String(T0));
  const t = setup({ memory: pre });
  assert.deepEqual(t.cortex.settings(), { permission: 'observar', maxRisk: 'baixo', chosen: false, recommended: 'observar', emUso: false, extremo: { on: false, modo: 'botao' }, semInterrupcoes: { on: false, desde: null, ultimo: null } });
  assert.equal(t.cortex.setSettings({ permission: 'sozinho' }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().recommended, t.cortex.settings().chosen], ['sozinho', 'observar', true]);
});

test('IA na nuvem conectada: o recomendado é "Testar sozinho" e, sem escolha da pessoa, já é o que vale', () => {
  let conectada = true;
  const t = setup({ iaConnected: () => conectada });
  // Com a IA, o modo extremo "sozinho" já vem ligado (decisão do Samuel, 08/12/2026).
  assert.deepEqual(t.cortex.settings(), { permission: 'sozinho', maxRisk: 'alto', chosen: false, recommended: 'sozinho', emUso: false, extremo: { on: true, modo: 'sozinho', auto: true }, semFrase: true, semInterrupcoes: { on: false, desde: null, ultimo: null } });
  conectada = false; // desconectou antes de escolher: volta a só observar
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().recommended], ['observar', 'observar']);
  conectada = true;
  assert.equal(t.cortex.setSettings({ permission: 'pedir' }).ok, true); // a escolha da pessoa vence o recomendado
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().recommended, t.cortex.settings().chosen], ['pedir', 'sozinho', true]);
  // Um iaConnected que quebra não derruba o Cortex: só volta ao recomendado sem IA.
  const broken = setup({ iaConnected: () => { throw new Error('ia fora'); } });
  assert.deepEqual([broken.cortex.settings().permission, broken.cortex.settings().recommended], ['observar', 'observar']);
});

test('IA conectada liga o modo extremo sozinho sem a frase; desligar na mão vale; sem IA a frase volta a ser pedida e o automático some', () => {
  let conectada = true;
  const t = setup({ iaConnected: () => conectada });
  // Mudar a permissão não grava o extremo automático: desconectou a IA, ele some.
  assert.equal(t.cortex.setSettings({ permission: 'pedir' }).ok, true);
  assert.deepEqual(t.cortex.settings().extremo, { on: true, modo: 'sozinho', auto: true });
  conectada = false;
  assert.deepEqual([t.cortex.settings().extremo.on, t.cortex.settings().maxRisk], [false, 'baixo']);
  assert.equal(t.cortex.setSettings({ extremo: { on: true, modo: 'sozinho' } }).ok, false, 'sem IA a frase continua obrigatória');
  conectada = true;
  // A pessoa desligou na mão: a escolha dela fica, mesmo com a IA.
  assert.equal(t.cortex.setSettings({ extremo: { on: false } }).ok, true);
  assert.equal(t.cortex.settings().extremo.on, false);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.config')).extremoEscolhido, true);
  // Religar com a IA não pede a frase.
  assert.equal(t.cortex.setSettings({ extremo: { on: true, modo: 'botao' } }).ok, true);
  assert.deepEqual(t.cortex.settings().extremo, { on: true, modo: 'botao' });
  // "Só observar" nunca mexe, com ou sem IA.
  assert.equal(t.cortex.setSettings({ permission: 'observar' }).ok, true);
  assert.equal(t.cortex.settings().extremo.on, false);
});

test('"testar mesmo com você usando": só fora do "Só observar", guardado, e o ritmo deixa de exigir o PC parado (jogo continua mandando)', async () => {
  const t = setup({ iaConnected: () => true });
  assert.equal(t.cortex.settings().emUso, false);
  assert.equal(t.cortex.setSettings({ emUso: true }).ok, true);
  assert.deepEqual([t.cortex.settings().permission, t.cortex.settings().emUso, t.cortex.settings().chosen], ['sozinho', true, true]);
  // A pessoa usando o PC (ociosidade 0) e sem jogo: o ritmo vai ao profundo mesmo assim.
  t.env.idle = 0; t.env.game = false;
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
  // Jogo em primeiro plano continua cortando.
  t.env.game = true; t.clock.t += MIN;
  await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
  // Desligar pelo chat volta a exigir o PC parado.
  t.env.game = false; t.clock.t += 20 * MIN;
  assert.equal(t.cortex.setSettings({ emUso: false }).ok, true);
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
  // No "Só observar" a chave não vale e não fica guardada.
  assert.equal(t.cortex.setSettings({ permission: 'observar', emUso: true }).ok, true);
  assert.equal(t.cortex.settings().emUso, false);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.config')).emUso, false);
  // Lembra depois de reabrir.
  t.cortex.setSettings({ permission: 'sozinho', emUso: true });
  const again = setup({ memory: { ok: true, memory: t.memory } });
  assert.equal(again.cortex.settings().emUso, true);
});

test('busy(): com o lab da pessoa, a análise profunda ou um benchmark rodando, o tique não faz nada', async () => {
  const t = setup();
  t.env.busy = true;
  t.cortex.observeEvent(lentidao(T0));
  await t.cortex.tick();
  assert.equal(t.memory.list('investigacao', { limit: 10 }).length, 0);
  t.env.busy = false;
  await t.cortex.tick();
  assert.equal(t.memory.list('investigacao', { limit: 10 }).length, 1);
});

test('ritmo leve: nada de bench nem lab, nem com "sozinho" liberado (Review Focus 4)', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  for (let i = 0; i < 4; i++) {
    t.clock.t = T0 + i * 30 * MIN;
    t.cortex.observeEvent(lentidao(t.clock.t));
    for (let k = 0; k < 10; k++) await t.cortex.tick();
  }
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.deepEqual(t.env.bench, []);
  assert.deepEqual(t.env.lab, []);
  // E a ação, chamada direto no leve, também se recusa a medir.
  const o = await t.cortex._act({ type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'cpu' });
  assert.equal(o.observed, 'interrompido');
  assert.deepEqual(t.env.bench, []);
});

test('pessoa usando o PC: o primeiro plano nem é consultado', async () => {
  const t = setup();
  t.env.idle = 30;
  for (let i = 0; i < 3; i++) await t.cortex.checkRhythm();
  assert.equal(t.env.gameCalls, 0);
  assert.equal(t.cortex.rhythm().state, 'leve');
});

test('PC parado 20 min com jogo em primeiro plano: fica no leve e nunca chama bench nem lab', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.observeEvent(lentidao(T0));
  t.env.idle = 1200;
  t.env.game = true;
  for (let i = 0; i < 10; i++) {
    await t.cortex.checkRhythm();
    await t.cortex.tick();
  }
  assert.ok(t.env.gameCalls >= 1, 'consultou o primeiro plano com o PC parado');
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.deepEqual(t.env.bench, []);
  assert.deepEqual(t.env.lab, []);
});

test('consulta do primeiro plano que falha: conta como jogo (leve) e vai para o registro com source cortex', async () => {
  const t = setup();
  t.env.idle = 900;
  t.env.game = new Error('powershell travou');
  for (let i = 0; i < 3; i++) await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.ok(t.env.logs.some((l) => l.source === 'cortex' && l.context && l.context.etapa === 'primeiro-plano'), JSON.stringify(t.env.logs));
});

test('pessoa volta no meio de um medir: bench para, experimento interrompido, nenhuma prova nova', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  // No leve: olha a memória e passa a esperar a lentidão repetir.
  assert.ok(await tickUntil(t, () => experiments(t.memory).some((e) => e.data.status === 'esperando')), 'não chegou a esperar a repetição');
  t.clock.t = T0 + 40 * MIN;
  t.cortex.observeEvent(lentidao(t.clock.t));
  await t.cortex.tick();
  assert.ok(!experiments(t.memory).some((e) => e.data.status === 'esperando' && !experiments(t.memory).some((x) => x.prev === e.id)), 'a repetição não resolveu a espera');
  await t.cortex.tick();
  assert.deepEqual(t.env.bench, [], 'mediu no leve');
  const provas = t.memory.list('prova', { limit: 1000 }).length;

  await goDeep(t);
  t.env.onBench = async (n) => { if (n === 3) { t.env.idle = 2; await t.cortex.checkRhythm(); } };
  await t.cortex.tick();
  assert.equal(t.env.bench.length, 3, `rodadas: ${t.env.bench.length}`);
  assert.equal(t.cortex.rhythm().state, 'leve');
  const last = experiments(t.memory).pop();
  assert.equal(last.data.action.type, 'medir');
  assert.equal(last.data.status, 'interrompido');
  assert.equal(t.memory.list('prova', { limit: 1000 }).length, provas, 'interrompido virou prova');
  const thoughts = t.memory.list('pensamento', { limit: 1000 }).map((p) => p.data.text);
  assert.ok(thoughts.includes('Voltei ao ritmo leve: você voltou.'), thoughts.slice(-5).join(' | '));
  assert.equal(t.cortex.stats().ativosHoje, 0, 'teste interrompido gastou o orçamento');
});
