// Parte 2 de 5 de cortex-main.test.cjs (dividido pela guarda de tamanho).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Lab, Cortex, MIN, DAY, T0, tmp, labResult, setup, lentidao, goDeep, tickUntil, experiments, toMedir } = require('./cortex-main.comum.cjs');

test('medir compara com a referência guardada do teste: sem referência (ou velha) guarda e não vale como evidência; o orçamento sobrevive a reiniciar e zera à meia-noite', async () => {
  const dir = tmp();
  const clock = { t: T0 };
  const t = setup({ dir, clock });
  await goDeep(t);
  const medir = { type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' };
  t.env.score = (n) => (n <= 5 ? 100 + (n % 2) : 80 + (n % 2)); // a referência ~100; depois cai 20%
  // Primeira vez: sem referência. As 5 rodadas viram a referência e o resultado não é evidência.
  const first = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(first.observed, 'sem-referencia');
  assert.equal(t.env.bench.length, 5);
  const ref = JSON.parse(t.memory.getMeta('cortex.ref.single'));
  assert.equal(ref.values.length, 5);
  assert.equal(ref.at, T0);
  // Agora 5 rodadas comparadas com a referência pelo NexoExperiment.
  const o = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(t.env.bench.length, 10);
  assert.ok(t.env.bench.every((m) => m === 'single'));
  assert.equal(o.observed, 'desce');
  assert.equal(o.significant, true);
  // A medição que virou referência não gasta o orçamento (as referências não contam nele); a comparação gasta.
  assert.equal(t.cortex.stats().testesHoje, 1);
  // Reiniciou o app: o contador continua.
  const again = setup({ memory: { ok: true, memory: t.memory }, clock });
  assert.equal(again.cortex.stats().testesHoje, 1);
  // Meia-noite local: zera.
  const next = new Date(T0); next.setDate(next.getDate() + 1); next.setHours(0, 5, 0, 0);
  clock.t = next.getTime();
  assert.equal(again.cortex.stats().testesHoje, 0);
  // Referência com mais de 30 dias: refeita do mesmo jeito (e de novo não vale como evidência).
  clock.t = T0 + 31 * DAY;
  await goDeep(again);
  const stale = await again.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(stale.observed, 'sem-referencia');
  assert.equal(JSON.parse(t.memory.getMeta('cortex.ref.single')).at, T0 + 31 * DAY);
});

test('referências no profundo: só num tique sem passo andando; interrompidas não ficam', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0)); // investigação de cpu: mede bench:multi e bench:single
  await t.cortex.tick();
  await goDeep(t);
  // Tique com passo de investigação andando: nada de referência (só quando não há mais nada a fazer).
  await t.cortex.tick();
  assert.deepEqual(t.env.bench, [], 'fez referência num tique que ainda tinha passo');
  assert.ok(await tickUntil(t, () => t.env.bench.length > 0), 'nunca fez referência');
  const refs = Lab.BENCHES.filter((b) => t.memory.getMeta(`cortex.ref.${b}`));
  assert.ok(refs.length >= 1, 'nenhuma referência no profundo');
  // Cancelada no meio (a pessoa abriu o lab): nada é guardado.
  const u = setup();
  await goDeep(u);
  u.env.onBench = async (n) => { if (n === 2) assert.equal(u.cortex.cancelActive(), true); };
  await u.cortex.tick();
  assert.equal(u.env.bench.length, 2);
  assert.ok(!Lab.BENCHES.some((b) => u.memory.getMeta(`cortex.ref.${b}`)), 'guardou referência interrompida');
  // Ocupado: nem começa.
  const w = setup();
  await goDeep(w);
  w.env.busy = true;
  await w.cortex.tick();
  assert.deepEqual(w.env.bench, []);
});

test('o lab, o benchmark ou a análise profunda da pessoa cancelam o teste do Cortex: experimento interrompido, nenhuma prova', async () => {
  const t = setup();
  await toMedir(t);
  const provas = t.memory.list('prova', { limit: 1000 }).length;
  t.env.onBench = async (n) => { if (n === 2) t.cortex.cancelActive(); };
  await t.cortex.tick();
  assert.equal(t.env.bench.length, 2);
  const last = experiments(t.memory).pop();
  assert.equal(last.data.action.type, 'medir');
  assert.equal(last.data.status, 'interrompido');
  assert.equal(t.memory.list('prova', { limit: 1000 }).length, provas);
  assert.equal(t.cortex.cancelActive(), false, 'nada rodando: nada a cancelar');
  // Intervir: o cancelamento chega ao lab.
  let u;
  u = setup({ labReturn: async () => { u.cortex.cancelActive(); return labResult('melhorou', 'cancelled'); } });
  u.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(u);
  const o = await u.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' });
  assert.equal(o.observed, 'interrompido');
  assert.equal(u.env.cancels, 1);
});

test('profundo: ociosidade a cada checagem, primeiro plano só a cada 30 s', async () => {
  const t = setup();
  await goDeep(t);
  const before = t.env.gameCalls;
  for (let i = 1; i <= 12; i++) { t.clock.t = T0 + i * 5000; await t.cortex.checkRhythm(); }
  assert.equal(t.cortex.rhythm().state, 'profundo');
  assert.equal(t.env.gameCalls - before, 2, `consultas: ${t.env.gameCalls - before}`);
  // A pessoa volta: a ociosidade pega na hora, sem esperar a consulta do primeiro plano.
  t.clock.t += 5000;
  t.env.idle = 1;
  await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'leve');
});

test('lentidão gravada e app fechado antes do tique: o Cortex novo abre a investigação (uma vez só)', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  t.cortex.observeSession({ id: 's1', summary: { meta: { startedAt: T0 - 30 * MIN, endedAt: T0 }, bottleneck: { verdict: 'memoria' }, findings: [] }, samples: [] });
  t.cortex.stop(); // fechou sem tique
  const again = setup({ memory: { ok: true, memory: t.memory } });
  await again.cortex.start({ timers: false });
  await again.cortex.tick();
  const symptoms = again.cortex.list({ limit: 10 }).map((i) => i.symptom).sort();
  assert.deepEqual(symptoms, ['cpu', 'mem']);
  // Outro reinício: já foi tratada, não repete (nem vira "repetição" da investigação aberta).
  const third = setup({ memory: { ok: true, memory: t.memory } });
  await third.cortex.start({ timers: false });
  await third.cortex.tick();
  assert.equal(third.cortex.list({ limit: 10 }).length, 2);
  assert.equal(t.memory.list('prova', { limit: 100 }).filter((p) => p.data.kind === 'repeticao').length, 0);
});

test('intervir: o lab vira braço só do ajuste pedido, sem combinações e sem adotar; "observar" nunca chama o lab', async () => {
  const t = setup();
  await goDeep(t);
  const action = { type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' };
  // Só observar: nada de lab, nem chamando a ação direto.
  await assert.rejects(() => t.cortex._act(action, { inv: 1, symptom: 'bench:burst' }));
  assert.deepEqual(t.env.lab, []);
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  const o = await t.cortex._act(action, { inv: 1, symptom: 'bench:burst' });
  assert.equal(t.env.lab.length, 1);
  const opts = t.env.lab[0];
  assert.deepEqual(opts.onlyKnobs, ['minstate']);
  assert.equal(opts.maxArms, 1);
  assert.equal(opts.combos, 0);
  assert.equal(opts.autonomy, 'assistido');
  assert.equal(opts.allowRisk, 'alto'); // modo extremo ligado: o teto efetivo é o alto
  assert.equal(opts.requireRestorePoint, false);
  assert.equal(opts.consent.acknowledged, true);
  assert.equal(String(opts.consent.phrase).toUpperCase(), Lab.CONSENT_PHRASE);
  assert.equal(o.observed, 'sobe');
  assert.equal(o.significant, true);
  assert.equal(opts.restorePoint ?? null, null, 'risco baixo: o Cortex nunca cria ponto de restauração (nem abre o UAC)');
  // Risco acima do baixo exige o ponto de restauração criado quando a pessoa autorizou: sem ele, nem chama o lab
  // (bloqueio passageiro: volta como interrompido, motivo 'ponto', e o motor pede a autorização de novo).
  const before = t.cortex.stats().ativosHoje;
  const noPoint = await t.cortex._act({ ...action, target: 'ajuste:boostmode', risk: 'moderado' }, { inv: 1, symptom: 'bench:burst' });
  assert.equal(noPoint.observed, 'interrompido');
  assert.equal(noPoint.motivo, 'ponto');
  assert.match(noPoint.reason, /ponto de restauração/);
  assert.equal(t.env.lab.length, 1);
  assert.equal(t.cortex.stats().ativosHoje, before, 'falha antes de medir não gasta o orçamento');
  // Com o ponto (criado no "Pode testar"), o lab recebe o ponto pronto e o exige.
  t.memory.setMeta('cortex.ponto', JSON.stringify({ at: t.clock.t, note: 'criado' }));
  // (o lab falso só devolve o braço do minstate: sem o braço pedido, a ação falha em vez de inventar resultado)
  await assert.rejects(() => t.cortex._act({ ...action, target: 'ajuste:boostmode', risk: 'moderado' }, { inv: 1, symptom: 'bench:burst' }), /não testou/);
  assert.equal(t.env.lab[1].requireRestorePoint, true);
  assert.equal(t.env.lab[1].restorePoint.ok, true);
  assert.equal(t.env.lab[1].allowRisk, 'alto');
  // Ponto com mais de 24 h não vale.
  t.clock.t += 25 * 60 * MIN;
  assert.equal((await t.cortex._act({ ...action, target: 'ajuste:boostmode', risk: 'moderado' }, { inv: 1, symptom: 'bench:burst' })).motivo, 'ponto');
  assert.equal(t.env.lab.length, 2);
  assert.equal(t.env.points, 0, 'o Cortex não cria ponto sozinho, sem a pessoa');
});

test('"Pode testar" de um ajuste moderado cria o ponto de restauração na hora (a pessoa está presente); baixo não cria; ponto que falha não aprova', async () => {
  const t = setup();
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  const inv = t.memory.record('investigacao', { data: { anomaly: { symptom: 'bench:burst', at: T0 }, symptom: 'bench:burst' } });
  t.memory.record('crenca', { inv, data: { beliefs: {} } });
  const ask = (target) => t.memory.record('pedido', { inv, data: { action: { type: 'intervir', target }, status: 'pendente' } });
  // Baixo: aprova sem ponto.
  ask('ajuste:minstate');
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 0);
  // Moderado com o ponto falhando: não aprova, diz por quê, e o pedido continua aberto.
  t.env.point = { ok: false, created: false, note: 'a proteção do sistema está desligada' };
  ask('ajuste:boostmode');
  const refused = await t.cortex.approve(inv);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /ponto de restauração/);
  assert.equal(t.env.points, 1);
  assert.equal(t.cortex.get(inv).status, 'aguardando');
  // Moderado com o ponto criado: aprova e guarda quando foi criado.
  t.env.point = { ok: true, created: true, note: 'criado' };
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 2);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.ponto')).at, T0);
  // Outro pedido moderado no mesmo dia reaproveita o ponto.
  ask('ajuste:boostmode');
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 2);
});

test('plataforma: no Linux, ajuste do Windows e rede sem suporte não viram previsão nem rodam; os outros testes são locais', async () => {
  const t = setup({ platform: 'linux' });
  t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(t);
  await assert.rejects(() => t.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' }), /não existe neste sistema/);
  await assert.rejects(() => t.cortex._act({ type: 'medir', target: 'bench:network', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'network' }), /não existe neste sistema/);
  assert.deepEqual(t.env.lab, []);
  assert.deepEqual(t.env.bench, []);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  const beforeDisk = t.env.bench.length;
  assert.equal((await t.cortex._act({ type: 'medir', target: 'bench:disk', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'disk' })).observed, 'sem-referencia');
  assert.deepEqual(t.env.bench.slice(beforeDisk), Array(5).fill('disk'));
  // As hipóteses de uma investigação só preveem ajustes e testes deste sistema.
  t.cortex.observeEvent(lentidao(T0, 'cpu'));
  t.cortex.observeEvent({ kind: 'lentidao', at: T0, data: { kind: 'memory', start: T0 - 10 * MIN, end: T0, peak: 95 } });
  await t.cortex.tick();
  const linux = new Set(Lab.LINUX_SPACE.map((k) => `ajuste:${k.id}`));
  const preds = t.memory.list('hipotese', { limit: 1000 }).flatMap((h) => h.data.predictions || []);
  assert.ok(preds.length > 0);
  for (const p of preds) {
    if (p.action === 'intervir') assert.ok(linux.has(p.target), `ajuste de outro sistema: ${p.target}`);
    if (p.action === 'medir') assert.ok(['bench:single', 'bench:multi', 'bench:burst', 'bench:frames', 'bench:latency', 'bench:timer', 'bench:memory', 'bench:disk'].includes(p.target), `teste que não existe no Linux: ${p.target}`);
  }
  // Referências: só dos testes que existem aqui (e nenhuma marca de "falhou").
  const u = setup({ platform: 'linux' });
  await goDeep(u);
  for (let i = 0; i < 6; i++) await u.cortex.tick();
  assert.ok(u.env.bench.length > 0, 'nenhuma referência');
  assert.ok(u.env.bench.every((m) => ['single', 'multi', 'burst', 'frames', 'latency', 'timer', 'memory', 'disk'].includes(m)), `mediu ${[...new Set(u.env.bench)]}`);
  assert.ok(!['disk', 'memory', 'frames'].some((b) => u.memory.getMeta(`cortex.ref-falhou.${b}`)));
});

test('medir e referências: na bateria ou com o processador quente, não mede e não gasta o orçamento; bateria no meio corta', async () => {
  const t = setup();
  await goDeep(t);
  const medir = { type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' };
  // Bloqueios passageiros: interrompido com o motivo (não conta como feito; o teste volta depois).
  t.env.battery = true;
  const onBat = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.deepEqual([onBat.observed, onBat.motivo], ['interrompido', 'bateria']);
  assert.match(onBat.reason, /bateria/);
  t.env.battery = false;
  t.env.tempC = 85;
  const hot = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.deepEqual([hot.observed, hot.motivo], ['interrompido', 'quente']);
  assert.match(hot.reason, /°C/);
  assert.deepEqual(t.env.bench, []);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  // Referência também espera (e não marca "falhou": tenta de novo quando esfriar).
  await t.cortex.tick();
  assert.deepEqual(t.env.bench, []);
  assert.ok(!['single', 'multi', 'disk', 'memory'].some((b) => t.memory.getMeta(`cortex.ref-falhou.${b}`)));
  t.env.tempC = 50;
  t.env.onBench = async (n) => { if (n === 2) t.env.battery = true; };
  const o = await t.cortex._act(medir, { inv: 1, symptom: 'cpu' });
  assert.equal(o.observed, 'interrompido');
  assert.equal(t.env.bench.length, 2);
});

test('ritmo de quadros: calibrado a cada abertura do app, então não vira referência de 30 dias (só vale na mesma abertura)', async () => {
  const t = setup();
  await goDeep(t);
  for (const b of ['single', 'multi', 'disk', 'memory', 'burst', 'latency', 'timer', 'network']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], at: t.clock.t }));
  for (let i = 0; i < 4; i++) await t.cortex.tick();
  assert.ok(!t.env.bench.includes('frames'), 'fez referência de frames');
  const medir = { type: 'medir', target: 'bench:frames', cost: 1, risk: 'nenhum' };
  assert.equal((await t.cortex._act(medir, { inv: 1, symptom: 'gpu' })).observed, 'sem-referencia');
  assert.notEqual((await t.cortex._act(medir, { inv: 1, symptom: 'gpu' })).observed, 'sem-referencia', 'na mesma abertura a referência vale');
  // Outra abertura do app (outra calibração): a referência de antes não vale.
  const again = setup({ memory: { ok: true, memory: t.memory }, clock: t.clock });
  await goDeep(again);
  assert.equal((await again.cortex._act(medir, { inv: 1, symptom: 'gpu' })).observed, 'sem-referencia');
});

test('intervir: a pessoa volta no meio → labCancel e o resultado é "interrompido"', async () => {
  let t;
  t = setup({ labReturn: async () => { t.env.idle = 1; await t.cortex.checkRhythm(); return labResult('melhorou', 'cancelled'); } });
  t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(t);
  const o = await t.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' });
  assert.equal(t.env.cancels, 1);
  assert.equal(o.observed, 'interrompido');
});

test('resultado do lab vira resultado do Cortex: guarda abortada é falha, inconclusivo não é evidência', () => {
  assert.deepEqual(Cortex.labOutcome(labResult('melhorou'), 'minstate'), { observed: 'sobe', significant: true });
  assert.equal(Cortex.labOutcome(labResult('piorou'), 'minstate').observed, 'desce');
  assert.equal(Cortex.labOutcome(labResult('sem-diferenca'), 'minstate').observed, 'igual');
  assert.equal(Cortex.labOutcome(labResult('melhorou', 'cancelled'), 'minstate').observed, 'interrompido');
  assert.throws(() => Cortex.labOutcome(labResult('melhorou', 'aborted'), 'minstate'), /90 °C/);
  assert.throws(() => Cortex.labOutcome(labResult('inconclusivo'), 'minstate'));
  assert.throws(() => Cortex.labOutcome(labResult('melhorou'), 'perfepp'));
});

test('lembrar consulta a memória: o sinal que subiu antes do sintoma nas lentidões guardadas aparece como "antes"', async () => {
  const t = setup();
  // Três lentidões de cpu em dias seguidos; a temperatura do processador sobe 5 min antes de cada uma.
  for (let d = 2; d >= 0; d--) {
    const start = T0 - d * DAY - 10 * MIN;
    for (let m = -80; m <= 10; m++) {
      const at = start + m * MIN;
      const hot = m >= -5 && m <= 10;
      t.cortex.observeMinute({ t: at, cpu: m >= 0 ? 95 : 20, mem: 40, disk: 2, gpu: 5, temp: 45, cpuTemp: hot ? 88 : 55 + (m % 3), clock: 4000, clockRatio: 0.98, culprit: null });
    }
    if (d > 0) t.cortex.observeEvent(lentidao(start + 10 * MIN));
  }
  const o = await t.cortex._act({ type: 'lembrar', target: 'temp_cpu', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } });
  assert.equal(o.observed, 'antes');
  assert.equal(o.significant, true);
  const g = await t.cortex._act({ type: 'lembrar', target: 'gpu', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } });
  assert.equal(g.observed, 'ausente');
  // Sinal que os minutos não guardam: falha honesta (não vira evidência).
  await assert.rejects(() => t.cortex._act({ type: 'lembrar', target: 'page_faults', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } }));
  // esperar: sem resultado ainda (a próxima lentidão igual traz).
  assert.equal(await t.cortex._act({ type: 'esperar', target: 'cpu', cost: 0.3, risk: 'nenhum' }, { inv: 1, symptom: 'cpu' }), null);
});
