// Parte 2 de 3 de cortex-skills.test.cjs (dividido pela guarda de tamanho).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Skills, MIN, DAY, T0, REPORT, setup, goDeep, minute, PLAN, labWin, untilCut, pauses, afterChecks, heatRun, RYZEN, INTEL, heat, NOT_DEFECT } = require('./cortex-skills.comum.cjs');

test('propostas: no profundo e com "sozinho", o Cortex prova os ajustes de risco baixo do plano no lab (só o ajuste, sem adotar), um por tique, 1 vez em 30 dias', async () => {
  const t = setup({ labReturn: labWin });
  t.cortex.observeDeep(REPORT(T0 - 2 * 60 * MIN), 'pessoa'); // sem a análise profunda no caminho
  t.cortex.observePlan(PLAN);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 0, 'no leve, nada');
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 1);
  const opts = t.env.lab[0];
  assert.deepEqual(opts.onlyKnobs, ['perfepp']);
  assert.equal(opts.allowRisk, 'baixo');
  assert.equal(opts.combos, 0);
  assert.equal(opts.maxArms, 1);
  assert.ok(!opts.autonomy || opts.autonomy === 'assistido', 'nunca adota sozinho');
  await t.cortex.tick();
  assert.deepEqual(t.env.lab.map((o) => o.onlyKnobs[0]), ['perfepp', 'minstate'], 'boostmode é moderado: fica de fora');
  await t.cortex.tick(); await t.cortex.tick();
  assert.equal(t.env.lab.length, 2, 'cada ajuste uma vez (e o orçamento do dia)');
  assert.equal(t.cortex.stats().ativosHoje, 2);
  const p = t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio');
  assert.equal(p.status, 'provada');
  assert.ok(p.evidence.some((e) => /Testei “Preferência de desempenho energético \(EPP\)” com o PC parado: melhorou \(\+4,2%\)/.test(e)));
  // O teste vai para o Diário (evento 'lab' emitido para a tela) e alimenta o mapa (ajuste → teste).
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.lab && e.payload.lab.proposta === 'energia-laboratorio'));
  assert.ok(t.memory.list('relacao', { limit: 100 }).some((r) => r.data.edgeId === 'ajuste:perfepp>bench:single' && r.data.kind === 'experimento-a-favor'));
  // Aplicar continua sendo da pessoa: depois do opt:run, a proposta aparece como aplicada.
  t.cortex.observeOptimization({ status: 'completed', id: 'opt-1', records: [{ stepId: 'energia-laboratorio', title: 'Lab', undone: false }] });
  assert.equal(t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio').status, 'aplicada');
  assert.equal(t.cortex.observeOptimization({ status: 'completed', comparison: { single: { verdict: 'melhorou', deltaPct: 3.33 } }, undone: [] }, 'reinicio'), true);
  assert.equal(t.memory.events({ kind: 'otimizacao-reinicio' })[0].data.comparison.single.deltaPct, 3.3);
});

test('propostas com "pedir": pede antes; "observar" nunca chama o lab; a pessoa voltando corta (sem gastar o orçamento)', async () => {
  const ask = setup({ permission: 'pedir', labReturn: labWin });
  ask.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  ask.cortex.observePlan(PLAN);
  await goDeep(ask);
  await ask.cortex.tick();
  assert.equal(ask.env.lab.length, 0);
  const pedido = ask.cortex.toolAsk();
  assert.equal(pedido.action.type, 'proposta');
  assert.match(pedido.text, /plano de otimização/);
  ask.cortex.answerTool(pedido.id, true);
  await ask.cortex.tick();
  assert.deepEqual(ask.env.lab.map((o) => o.onlyKnobs[0]), ['perfepp']);

  const obs = setup({ permission: 'observar', labReturn: labWin });
  obs.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  obs.cortex.observePlan(PLAN);
  await goDeep(obs); await obs.cortex.tick(); await obs.cortex.tick();
  assert.equal(obs.env.lab.length, 0);

  let cut = null;
  cut = setup({ labReturn: async () => { cut.env.idle = 2; await cut.cortex.checkRhythm(); return { status: 'cancelled', baseline: 100, arms: [] }; } });
  cut.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  cut.cortex.observePlan(PLAN);
  await goDeep(cut); await cut.cortex.tick();
  assert.equal(cut.env.lab.length, 1);
  assert.equal(cut.cortex.stats().ativosHoje, 0);
  assert.equal(cut.memory.list('proposta', { limit: 10 }).length, 0, 'interrompido não vira prova');
});

test('I-1: a verificação do Cortex para se o PC for para a bateria no meio: pausa narrada, registro e espera', { timeout: 20000 }, async () => {
  const t = setup({ deepRun: untilCut((env) => { env.battery = true; }), extra: { watchMs: 5 } });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(t.env.deepCancels, 1);
  assert.equal(t.memory.events({ kind: 'analise-profunda' }).length, 0);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  const p = pauses(t.memory);
  assert.equal(p.length, 1);
  assert.equal(p[0].data.step.motivo, 'bateria');
  assert.match(p[0].data.text, /^Pausei a verificação completa: o PC foi para a bateria/);
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.pausa && e.payload.pausa.motivo === 'bateria'));
  assert.ok(t.env.logs.some((l) => l.source === 'cortex' && /Pausei a verificação completa/.test(l.message)));
});

test('R2-1: placa AMD com ponto quente a 102 °C e núcleo a 80 °C não corta (ponto quente alto é normal)', { timeout: 20000 }, async () => {
  const h = Skills.heatOf({ devices: [{ type: 'GpuAmd', sensors: [{ name: 'GPU Core', type: 'Temperature', value: 80 }, { name: 'GPU Hot Spot', type: 'Temperature', value: 102 }, { name: 'GPU Memory', type: 'Temperature', value: 90 }] }] });
  assert.equal(h.gpu, 80, 'só o núcleo');
  assert.equal(h.gpuHot, 102, 'ponto quente e memória à parte');
  const r = await heatRun(() => ({ ...heat({})(), gpu: h.gpu, gpuHot: h.gpuHot }));
  assert.equal(r.cut, false);
  assert.equal(r.saved, 1);
});

test('R2-1: núcleo da placa de vídeo: 94 °C não corta; 95 °C por 15 s corta, narrado sem soar como defeito', { timeout: 20000 }, async () => {
  assert.equal((await heatRun(heat({ gpu: 94 }))).cut, false);
  const r = await heatRun(heat({ gpu: 95 }));
  assert.equal(r.cut, true);
  assert.equal(r.pause.data.step.motivo, 'quente');
  assert.match(r.pause.data.text, /^Parei a verificação completa por precaução: a placa de vídeo ficou em 95 °C por mais de 15 s/);
  assert.doesNotMatch(r.pause.data.text, NOT_DEFECT);
});

test('R2-1: ponto quente ou junção de memória da placa de vídeo: 109 °C não corta; 110 °C corta', { timeout: 20000 }, async () => {
  assert.equal((await heatRun(heat({ gpuHot: 109 }))).cut, false);
  const r = await heatRun(heat({ gpuHot: 110 }));
  assert.equal(r.cut, true);
  assert.match(r.pause.data.text, /o ponto mais quente da placa de vídeo ficou em 110 °C/);
});

test('R2-1: processador no Tj máx. do modelo é normal; corta só acima (Ryzen 7000/9000: 95; Intel 13ª/14ª: 100; sem saber: 100)', { timeout: 30000 }, async () => {
  assert.equal(Skills.cpuTjMax(RYZEN), 95);
  assert.equal(Skills.cpuTjMax('AMD Ryzen 7 9700X 8-Core Processor'), 95);
  assert.equal(Skills.cpuTjMax(INTEL), 100);
  assert.equal(Skills.cpuTjMax('Intel(R) Core(TM) i7-14700K'), 100);
  assert.equal(Skills.cpuTjMax('Intel(R) Core(TM) i5-9400F CPU @ 2.90GHz'), null);
  assert.equal((await heatRun(heat({ cpu: 95 }))).cut, false, 'Ryzen 7950X a 95 °C: no limite, normal');
  const r = await heatRun(heat({ cpu: 96 }));
  assert.equal(r.cut, true);
  assert.match(r.pause.data.text, /o processador ficou em 96 °C por mais de 15 s, acima do limite de trabalho dele \(95 °C\)/);
  assert.doesNotMatch(r.pause.data.text, NOT_DEFECT);
  assert.equal((await heatRun(heat({ cpu: 100, cpuModel: INTEL }))).cut, false);
  assert.equal((await heatRun(heat({ cpu: 101, cpuModel: INTEL }))).cut, true);
  assert.equal((await heatRun(heat({ cpu: 100, cpuModel: 'Processador desconhecido' }))).cut, false, 'sem saber o modelo: 100 °C');
  assert.equal((await heatRun(heat({ cpu: 101, cpuModel: 'Processador desconhecido' }))).cut, true);
});

test('R2-1: Tj máx. informado pelo sensor vale no lugar da tabela', { timeout: 20000 }, async () => {
  assert.equal((await heatRun(heat({ cpu: 90, cpuTjMax: 90 }))).cut, false);
  assert.equal((await heatRun(heat({ cpu: 91, cpuTjMax: 90 }))).cut, true);
  assert.deepEqual(Skills.heatOf({ devices: [
    { type: 'Cpu', sensors: [{ name: 'CPU Package', type: 'Temperature', value: 88 }, { name: 'Tj Max', type: 'Temperature', value: 100 }, { name: 'Distance to TjMax', type: 'Temperature', value: 12 }, { name: 'Core #1', type: 'Clock', value: 4000 }, { name: 'Core #2', type: 'Clock', value: 4200 }, { name: 'Bus Speed', type: 'Clock', value: 100 }] },
    { type: 'GpuNvidia', sensors: [{ name: 'GPU Core', type: 'Temperature', value: 70 }, { name: 'GPU Hot Spot', type: 'Temperature', value: 81 }, { name: 'GPU Memory Junction', type: 'Temperature', value: 96 }] }
  ] }), { cpu: 88, cpuTjMax: 100, cpuClock: 4100, gpu: 70, gpuHot: 96 });
});

test('R2-1: no Tj máx. com o clock bem abaixo da base (emergência de calor) corta; com o clock normal, não', { timeout: 20000 }, async () => {
  const r = await heatRun(heat({ cpu: 95, cpuClock: 1500, baseMHz: 4500 }));
  assert.equal(r.cut, true);
  assert.match(r.pause.data.text, /o processador ficou no limite de temperatura dele \(95 °C\) e baixou o clock para 1500 MHz por mais de 15 s/);
  assert.equal((await heatRun(heat({ cpu: 95, cpuClock: 4800, baseMHz: 4500 }))).cut, false);
  assert.equal((await heatRun(heat({ cpu: 95, cpuClock: 3000, baseMHz: 4500 }))).cut, false, 'abaixo da base, mas não muito: não é emergência');
});

test('R2-1: o calor precisa durar 15 s: um pico, ou 10 s quente, não corta', { timeout: 20000 }, async () => {
  assert.equal((await heatRun((n) => heat({ gpu: n === 1 ? 99 : 70 })())).cut, false, 'um pico');
  assert.equal((await heatRun((n) => heat({ gpu: n >= 1 && n <= 3 ? 99 : 70 })())).cut, false, '3 leituras = 10 s');
  const r = await heatRun((n) => heat({ gpu: n >= 1 && n <= 4 ? 99 : 70 })());
  assert.equal(r.cut, true, '4 leituras seguidas = 15 s');
});

test('R2-1: sem os sensores, o sample() com o mesmo limite (100 °C sem saber o modelo) e os mesmos 15 s', { timeout: 20000 }, async () => {
  const clock = { t: T0 };
  const t = setup({ clock, deepRun: untilCut((env) => { env.tempC = 101; }), extra: (env) => ({ watchMs: 1, sample: async () => { clock.t += 5000; return { tempC: env.tempC, onBattery: env.battery }; } }) });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(pauses(t.memory)[0].data.step.motivo, 'quente');
  const seen = { n: 0 };
  const cool = setup({ clock: { t: T0 }, deepRun: afterChecks(6, seen), extra: { watchMs: 1, sample: async () => { seen.n += 1; return { tempC: 100, onBattery: false }; } } });
  await goDeep(cool);
  await cool.cortex.tick();
  assert.equal(cool.env.deepCancels, 0);
});

test('I-1: outro programa ocupando o PC corta; a própria verificação (análise rodando) não conta como ocupado', { timeout: 20000 }, async () => {
  let checks = 0;
  const t = setup({
    deepRun: untilCut((env) => { env.ownDeep = true; }),
    extra: (env) => ({ watchMs: 5, busy: (opts) => Boolean((env.ownDeep && !(opts && opts.ignoreDeep)) || env.other),
      sample: async () => { checks += 1; if (checks === 4) env.other = true; return { tempC: env.tempC, onBattery: env.battery }; } })
  });
  await goDeep(t);
  await t.cortex.tick();
  assert.ok(checks >= 4, 'olhou algumas vezes antes de cortar');
  assert.equal(t.env.deepCancels, 1);
  assert.equal(pauses(t.memory)[0].data.step.motivo, 'ocupado');
  const { createBusy } = require('../electron/cortex-host.cjs');
  const busy = createBusy({ labRunning: () => false, optRunning: () => false, benchActive: () => false, deepRunning: () => true, rebootActive: async () => false });
  assert.equal(await busy(), true);
  assert.equal(await busy({ ignoreDeep: true }), false);
});

test('I-1: a pessoa voltando também fica registrada como pausa', { timeout: 20000 }, async () => {
  let t = null;
  t = setup({ deepRun: untilCut(() => { t.env.idle = 2; t.cortex.checkRhythm(); }), extra: { watchMs: 5 } });
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(pauses(t.memory)[0].data.step.motivo, 'voltou');
});

test('I-2: teste de proposta cortado pode ser tentado de novo no mesmo dia', async () => {
  let t = null;
  t = setup({ labReturn: async () => { t.env.idle = 2; await t.cortex.checkRhythm(); return { status: 'cancelled', baseline: 100, arms: [] }; } });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  for (let i = 0; i < 8; i++) { await goDeep(t); await t.cortex.tick(); }
  assert.equal(t.env.lab.length, 8);
  assert.equal(t.cortex.stats().ativosHoje, 0, 'cortado não gasta o orçamento (a regra das investigações)');
});

test('I-2/m-3: com "pedir", um teste cortado não gasta a autorização', async () => {
  let t = null; let cut = true;
  t = setup({ permission: 'pedir', labReturn: async (opts) => { if (cut) { cut = false; t.env.idle = 2; await t.cortex.checkRhythm(); return { status: 'cancelled', baseline: 100, arms: [] }; } return labWin(opts); } });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick();
  t.cortex.answerTool(t.cortex.toolAsk().id, true);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'rodou e foi cortado');
  await goDeep(t); await t.cortex.tick();
  assert.equal(t.env.lab.length, 2, 'roda de novo sem pedir outra vez');
  assert.equal(t.cortex.toolAsk(), null);
});

test('I-3: volta que falhou no teste de proposta fica no registro e no cartão; nunca "provada"', async () => {
  const t = setup({ labReturn: (opts) => ({ ...labWin(opts), restoreFailed: true }) });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick();
  const rec = t.memory.list('proposta', { limit: 10 })[0];
  assert.equal(rec.data.restoreFailed, true);
  const item = t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio');
  assert.equal(item.status, 'volta-falhou');
  assert.equal(item.restoreFailed, true);
  assert.ok(item.evidence.some((e) => /não consegui voltar ao original/.test(e)));
  assert.ok(!item.evidence.some((e) => /Voltou ao original/.test(e)));
  // Lab que parou antes de medir mas não conseguiu voltar: também fica registrado.
  const early = setup({ labReturn: () => ({ status: 'aborted', guard: 'quente', baseline: null, arms: [], restoreFailed: true }) });
  early.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  early.cortex.observePlan(PLAN);
  await goDeep(early); await early.cortex.tick();
  assert.equal(early.memory.list('proposta', { limit: 10 })[0].data.restoreFailed, true);
});

test('m-2: "provada" só se nenhum ajuste testado piorou, e diz quais ganharam e quantos não testei', async () => {
  const verdicts = { perfepp: 'melhorou', minstate: 'piorou' };
  const lab = (opts) => { const k = opts.onlyKnobs[0]; return { status: 'completed', baseline: 100, arms: [{ knob: k, verdict: verdicts[k], compositeDelta: verdicts[k] === 'melhorou' ? 4 : -3, results: { single: { verdict: verdicts[k], confidence: 'alta' } } }] }; };
  const t = setup({ labReturn: lab });
  t.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick(); await t.cortex.tick();
  assert.equal(t.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio').status, 'misto');
  verdicts.minstate = 'sem-diferenca';
  const u = setup({ labReturn: lab });
  u.cortex.observeDeep(REPORT(T0 - 60 * MIN), 'pessoa');
  u.cortex.observePlan(PLAN);
  await goDeep(u); await u.cortex.tick(); await u.cortex.tick();
  const item = u.cortex.proposals().items.find((i) => i.id === 'energia-laboratorio');
  assert.equal(item.status, 'provada');
  assert.deepEqual(item.proved, ['Preferência de desempenho energético (EPP)']);
  assert.equal(item.untested, 1, 'o boostmode (moderado) eu não testo');
});

test('m-3: um pedido aberto por tipo (a verificação não bloqueia as propostas) e pedido sem resposta vence em 3 dias', async () => {
  const t = setup({ permission: 'pedir', labReturn: labWin });
  t.cortex.observePlan(PLAN);
  await goDeep(t); await t.cortex.tick();
  const kinds = () => t.memory.list('pedido', { limit: 100 }).filter((r) => r.ref == null).map((r) => r.data.action.type);
  assert.deepEqual(kinds(), ['analise', 'proposta']);
  assert.equal(t.cortex.toolAsk().action.type, 'analise', 'a página mostra um de cada vez, o mais antigo');
  t.clock.t += 3 * DAY + MIN;
  assert.equal(t.cortex.toolAsk(), null, 'venceu');
  assert.equal(t.cortex.answerTool(t.memory.list('pedido', { limit: 100 })[0].id, true).ok, false);
  await goDeep(t); await t.cortex.tick();
  assert.deepEqual(kinds(), ['analise', 'proposta', 'analise', 'proposta'], 'pode pedir de novo');
});

test('m-4: PC ocupado entre as travas e o começo, ou análise da pessoa já rodando: não perde o dia', async () => {
  const race = setup({ extra: (env) => ({ sample: async () => { env.busy = true; return { tempC: 50, onBattery: false }; } }) });
  await goDeep(race); await race.cortex.tick();
  assert.equal(race.env.deepRuns, 0);
  assert.equal(race.memory.getMeta('cortex.analise.dia'), null);
  const clash = setup({ deepRun: async () => { throw Object.assign(new Error('A análise profunda já está rodando.'), { motivo: 'ocupado' }); } });
  await goDeep(clash); await clash.cortex.tick();
  assert.equal(clash.env.deepRuns, 1);
  assert.notEqual(clash.memory.getMeta('cortex.analise.dia'), '2026-11-24', 'o dia não fica marcado');
});

test('m-10: sem a janela do app (a carga da placa de vídeo é desenhada nela), o Cortex não roda a verificação', async () => {
  const t = setup({ extra: { deepReady: () => false } });
  await goDeep(t); await t.cortex.tick();
  assert.equal(t.env.deepRuns, 0);
  assert.equal(t.memory.getMeta('cortex.analise.dia'), null);
});

test('m-5: rotina e vistas leem a memória agregada em blocos de 15 min (SQL), não 40 mil minutos na thread principal', async () => {
  const t = setup({ permission: 'observar' });
  const at = T0;
  for (let w = 1; w <= 3; w++) for (let h = 0; h < 24; h++) for (let m = 0; m < 10; m++) t.cortex.observeMinute(minute(at - w * 7 * DAY + (h - 15) * 60 * MIN + m * MIN, { cpu: h === 15 ? 90 : 20 }));
  t.cortex.observeEvent({ kind: 'lentidao', at: at - DAY, data: { kind: 'cpu', start: at - DAY - 12 * MIN, end: at - DAY, peak: 97, minutes: 12, culprit: 'chrome' } });
  // Os blocos do SQL batem com os mesmos minutos agrupados em JS.
  const fromSql = t.memory.minuteBuckets({ from: at - 28 * DAY, to: at });
  const fromJs = Skills.bucketsOf(t.memory.minutes({ from: at - 28 * DAY, to: at, limit: 100000 }));
  assert.deepEqual(fromSql, fromJs);
  const limits = [];
  const original = t.memory.minutes;
  t.memory.minutes = (q = {}) => { limits.push(q.limit); return original(q); };
  try {
    const v = t.cortex.views();
    assert.ok(v.habit.cpu.coverage > 0);
    const out = await t.cortex._act({ type: 'lembrar', target: 'rotina' }, { symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: at - 10 * MIN, to: at } } });
    assert.equal(out.observed, 'presente');
  } finally { t.memory.minutes = original; }
  assert.ok(Math.max(...limits) <= 2000, `leu até ${Math.max(...limits)} minutos de uma vez`);
});
