// Parte 2 de 2 de lab.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { Lab, CONSENT, fakeSystem } = require('./lab.comum.cjs');

test('medição em ordem alternada (ABBA) e espera o processador sossegar antes de medir', async () => {
  const { system, state } = fakeSystem();
  const order = [];
  let quietCalls = 0;
  const realApply = system.apply;
  system.apply = async (changes) => { await realApply(changes); order.push(state.config.cooling); };
  system.quiet = async () => { quietCalls += 1; return { ok: true }; };
  const baselineOnly = { ...system, readConfig: async () => ({ cooling: 1 }), preflight: async () => ({ platform: 'win32', onBattery: false, tempC: 50, cpuLoad: 8, pending: false, knobs: { cooling: { available: true, current: 1 } } }) };
  const result = await Lab.run(baselineOnly, { consent: CONSENT, maxArms: 1, allowRisk: 'baixo', combos: 0 });
  assert.equal(result.status, 'completed');
  assert.ok(quietCalls >= 4, `quiet chamado ${quietCalls} vez(es)`);
  // A B | B A: o 1º par aplica o candidato (0); o 2º começa pelo candidato (já aplicado) e volta à base (1).
  assert.deepEqual(order, [0, 1]);
});

test('espaço com pelo menos 70 ajustes e 380 opções', () => {
  const stats = Lab.spaceStats();
  assert.ok(stats.knobs >= 70 && stats.options >= 380, JSON.stringify(stats));
});

test('aquecimento normal do teste não aborta: a guarda compara com o mesmo teste no plano original', async () => {
  // Reproduz o relato: em repouso 40 °C, rodar os testes leva a 58 °C sem mudar nada. Antes abortava no aquecimento.
  const { system, state } = fakeSystem();
  system.preflight = async () => ({ platform: 'win32', onBattery: false, tempC: 40, cpuLoad: 8, pending: false, knobs: Object.fromEntries(Object.keys(state.config).map((id) => [id, { available: true, current: state.config[id] }])) });
  system.sample = async () => ({ tempC: 58, onBattery: false, cpuLoad: 10 });
  const result = await Lab.run(system, { consent: CONSENT, maxArms: 3, allowRisk: 'baixo' });
  assert.equal(result.status, 'completed', result.reason);
  assert.equal(result.thermal.idle, 40);
  assert.ok(result.arms.length >= 1);
});

test('pico de um instante no sensor não vira tabu; calor que continua, sim', async () => {
  const { system, state } = fakeSystem();
  let spikes = 0;
  const realApply = system.apply;
  system.apply = async (changes) => { await realApply(changes); if (state.config.minstate === 100 && spikes === 0) { spikes = 1; state.temp = 70; } else state.temp = 50; };
  system.sleep = async (ms) => { state.t += ms; if (state.temp === 70) state.temp = 50; };
  const result = await Lab.run(system, { consent: CONSENT, maxArms: 3, allowRisk: 'baixo' });
  assert.equal(result.status, 'completed', result.reason);
  assert.equal(result.tabu.length, 0);
});

test('erro do Windows conta por janela: erro antigo não culpa o ajuste seguinte', async () => {
  const { system } = fakeSystem();
  const windows = [];
  system.errorEventsSince = async (since) => { windows.push(since); return 0; };
  await Lab.run(system, { consent: CONSENT, maxArms: 2, allowRisk: 'baixo' });
  assert.ok(windows.length > 3);
  for (let i = 1; i < windows.length; i += 1) assert.ok(windows[i] >= windows[i - 1], 'a janela anda para frente');
  assert.ok(windows.at(-1) > windows[0]);
});

test('ajuste que o PC recusa vira tabu e a sessão continua; estado volta ao original', async () => {
  const { system, state } = fakeSystem();
  const realApply = system.apply;
  system.apply = async (changes) => { if (changes.some((change) => change.id === 'perfepp' && change.value === 0)) { state.config.perfepp = 0; throw new Error('valor fora da faixa'); } return realApply(changes); };
  const result = await Lab.run(system, { consent: CONSENT, maxArms: 4, allowRisk: 'baixo' });
  assert.equal(result.status, 'completed', result.reason);
  assert.ok(result.tabu.includes('perfepp=0'));
  assert.equal(state.config.perfepp, 33, 'o valor recusado foi desfeito antes do próximo teste');
  assert.ok(result.arms.some((arm) => arm.verdict === 'recusado'));
  assert.ok(result.arms.filter((arm) => arm.verdict !== 'recusado').length >= 1, 'as outras ideias foram testadas');
});

test('medição com outro programa pesando fica inconclusiva', async () => {
  const { system } = fakeSystem();
  system.quiet = async () => ({ ok: false });
  const result = await Lab.run(system, { consent: CONSENT, maxArms: 3, allowRisk: 'baixo' });
  assert.ok(result.arms.every((arm) => arm.verdict === 'inconclusivo'));
  assert.equal(result.combination, null);
});

test('tela do laboratório: todo teste tem nome curto na tabela de resultados (nada de "undefined")', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'view-lab.js'), 'utf8');
  const literal = /const BENCH_SHORT = (\{.+\});/.exec(source);
  assert.ok(literal, 'BENCH_SHORT em src/view-lab.js');
  const short = Function('t', `return (${literal[1]});`)(require('./helpers/fontes.cjs').texto);
  for (const bench of Lab.BENCHES) assert.ok(typeof short[bench] === 'string' && short[bench].length > 0, `falta o nome curto de "${bench}"`);
});

test('chooseCandidates com `only`: só os ajustes pedidos viram braços (o Cortex usa o lab como braço)', () => {
  const baseline = { perfepp: 33, boostmode: 1, minstate: 5, cooling: 1 };
  const picked = Lab.chooseCandidates({ baseline, count: 4, allowRisk: 'moderado', only: ['perfepp'] });
  assert.ok(picked.length >= 1);
  assert.ok(picked.every((arm) => arm.knob === 'perfepp'), picked.map((arm) => arm.key).join(', '));
  // Lista vazia: nada pedido, nada testado. Sem a lista: igual a hoje.
  assert.deepEqual(Lab.chooseCandidates({ baseline, count: 4, allowRisk: 'moderado', only: [] }), []);
  assert.deepEqual(Lab.chooseCandidates({ baseline, count: 4, allowRisk: 'moderado' }).map((arm) => arm.key), Lab.chooseCandidates({ baseline, count: 4, allowRisk: 'moderado', only: null }).map((arm) => arm.key));
});

test('run com onlyKnobs de 1 ajuste: 1 braço e nenhuma combinação (sozinho não há com quem combinar), mesmo pedindo combinações', async () => {
  const { system, state } = fakeSystem();
  const result = await Lab.run(system, { consent: CONSENT, autonomy: 'assistido', onlyKnobs: ['minstate'], maxArms: 1, combos: 3, wild: true, allowRisk: 'baixo' });
  assert.equal(result.status, 'completed');
  assert.equal(result.arms.length, 1);
  assert.equal(result.arms[0].knob, 'minstate');
  assert.equal(result.combos.length, 0);
  assert.equal(result.adopted, null);
  assert.ok(state.restored && state.finished);
  assert.ok(state.applied.every((step) => /^PROCTHROTTLEMIN=\d+$/.test(step)), state.applied.join(', '));
});

/* ---------- 0.11.15: Algoritmo 2 dos Blueprints (A/B/B/A, normalização térmica, bootstrap, TPE + eliminação sucessiva) ---------- */

test('A/B/B/A: pares sempre em número par, blocos completos e ordem base→cand, cand→base', async () => {
  assert.equal(Lab.DEFAULT_LIMITS.pairs % 2, 0);
  assert.equal(Lab.DEFAULT_LIMITS.confirmPairs % 2, 0);
  assert.equal(Lab.DEFAULT_LIMITS.screenPairs % 2, 0);
  const sides = [];
  const { system } = fakeSystem();
  const apply = system.apply;
  system.apply = async (changes) => { sides.push(changes.some((change) => change.id === 'minstate' && change.value === 100) ? 'B' : 'A'); return apply(changes); };
  const result = await Lab.run(system, { consent: CONSENT, maxArms: 1, onlyKnobs: ['minstate'], allowRisk: 'baixo', limits: { screenPairs: 3, pairs: 3 } });
  const arm = result.arms[0];
  assert.equal(arm.pairsDone % 2, 0, 'pedido ímpar vira bloco completo');
  assert.equal(arm.blocks, arm.pairsDone / 2);
  // Só troca de configuração quando o lado muda: A B (B) A → aplica B, depois A.
  assert.deepEqual(sides.slice(0, 2), ['B', 'A']);
});

test('bootstrap circular por blocos: bloco do Blueprint, adaptado a poucas medições, IC reproduzível', () => {
  assert.equal(Lab.bootstrapBlock(1000, { bootstrapMinBlock: 4, bootstrapAdaptive: true }), 10);
  assert.equal(Lab.bootstrapBlock(64, { bootstrapMinBlock: 4, bootstrapAdaptive: true }), 4);
  assert.equal(Lab.bootstrapBlock(6, { bootstrapMinBlock: 4, bootstrapAdaptive: true }), 3, 'adaptado: no máximo n/2');
  assert.equal(Lab.bootstrapBlock(6, { bootstrapMinBlock: 4, bootstrapAdaptive: false }), 4, 'Blueprint puro: mínimo 4');
  const values = [0.05, 0.07, 0.06, 0.08, 0.04, 0.06];
  const a = Lab.blockBootstrap(values);
  const b = Lab.blockBootstrap(values);
  assert.deepEqual(a, b, 'mesma medição, mesmo intervalo');
  assert.equal(a.resamples, 2000);
  assert.ok(a.low > 0 && a.low <= 6 && a.high >= 6, JSON.stringify(a));
  const mixed = Lab.blockBootstrap([0.09, 0.08, -0.07, -0.06]);
  assert.ok(mixed.low < 0 && mixed.high > 0, 'sinais trocados: o IC cruza o zero');
});

test('judge: "melhorou" exige o IC inferior do bootstrap acima de zero', () => {
  const clear = Lab.judge([100, 101, 99, 100], [108, 109, 107, 108]);
  assert.equal(clear.verdict, 'melhorou');
  assert.ok(clear.ciLow > 0);
  // Mediana alta, mas um par contrário: consistência 3/4 passa, o bootstrap segura.
  const shaky = Lab.judge([100, 100, 100, 100], [112, 112, 112, 90], { ...Lab.DEFAULT_LIMITS, maxNoisePct: 50 });
  assert.notEqual(shaky.verdict, 'piorou');
  assert.ok(Number.isFinite(shaky.ciLow) && Number.isFinite(shaky.ciHigh));
});

test('TPE: esquecimento e ambiente atual pesam mais que medição velha ou de outro driver', () => {
  const now = 1e12;
  const day = 24 * 60 * 60 * 1000;
  const evidence = {
    'perfepp=0': { n: 6, mean: 5, lastAt: now - day, env: 'drv-2' },
    'minstate=100': { n: 6, mean: 5, lastAt: now - 200 * day, env: 'drv-2' },
    'boostmode=2': { n: 6, mean: 5, lastAt: now - day, env: 'drv-1' },
    'cooling=0': { n: 6, mean: -1, lastAt: now - day, env: 'drv-2' },
    'incpol=1': { n: 6, mean: -2, lastAt: now - day, env: 'drv-2' },
    'boostpol=100': { n: 6, mean: -3, lastAt: now - day, env: 'drv-2' }
  };
  const scores = Lab.tpeScores(evidence, { envTag: 'drv-2', now });
  assert.ok(scores.get('perfepp=0') > scores.get('minstate=100'), 'medição recente pesa mais');
  assert.ok(scores.get('perfepp=0') > scores.get('boostmode=2'), 'medição do driver atual pesa mais');
  assert.ok(scores.get('perfepp=0') > scores.get('boostpol=100'));
  // Multivariado: a combinação boa dá crédito aos ajustes que estavam juntos nela.
  const combo = Lab.tpeScores({ ...evidence, 'combo:cooling=0+incpol=1': { n: 6, mean: 9, lastAt: now, env: 'drv-2' } }, { envTag: 'drv-2', now });
  assert.ok(combo.get('cooling=0') > scores.get('cooling=0'));
  const clean = Lab.sanitizeMemory({ 'perfepp=0': { n: 2, mean: 1, env: 'drv-2' } }, []);
  assert.equal(clean.evidence['perfepp=0'].env, 'drv-2');
  assert.equal(Lab.updateEvidence({}, 'perfepp=0', { delta: 1, verdict: 'sem-diferenca', env: 'x' })['perfepp=0'].env, 'x');
});

test('eliminação sucessiva: só o melhor terço dos que prometem ganha mais pares', async () => {
  const { system } = fakeSystem();
  const result = await Lab.run(system, { consent: CONSENT, maxArms: 7, allowRisk: 'baixo', combos: 0 });
  const promoted = result.arms.filter((arm) => arm.pairsDone > Lab.DEFAULT_LIMITS.screenPairs);
  const screened = result.arms.filter((arm) => arm.verdict !== 'recusado');
  assert.ok(promoted.length >= 1);
  assert.ok(promoted.length <= Math.max(1, Math.floor(screened.length / 3)), `${promoted.length} de ${screened.length}`);
  assert.ok(promoted.every((arm) => arm.rung >= 1));
  assert.ok(result.log.some((entry) => /Eliminação sucessiva/.test(entry.message)));
});

test('normalização térmica: espera voltar à base; sem assentar, o lado conta como ruidoso (ou para, no Blueprint puro)', async () => {
  // Temperatura que nunca para de oscilar (1,5 °C/s): cada lado espera os 2 min e conta como ruidoso.
  const hot = fakeSystem();
  let calls = 0;
  hot.system.sample = async () => { calls += 1; return { tempC: calls % 2 ? 50 : 53, onBattery: false, cpuLoad: 10 }; };
  const result = await Lab.run(hot.system, { consent: CONSENT, maxArms: 1, onlyKnobs: ['minstate'], allowRisk: 'baixo', limits: { maxTempRiseC: 99 } });
  assert.equal(result.status, 'completed');
  assert.ok(result.thermal.unsettled >= 1);
  assert.equal(result.arms[0].verdict, 'inconclusivo');
  const strict = fakeSystem();
  calls = 0;
  strict.system.sample = hot.system.sample;
  const aborted = await Lab.run(strict.system, { consent: CONSENT, maxArms: 1, onlyKnobs: ['minstate'], allowRisk: 'baixo', limits: { maxTempRiseC: 99, thermalAbort: true } });
  assert.equal(aborted.status, 'aborted');
  assert.equal(aborted.guard, 'termica-instavel');
  assert.equal(strict.state.restored, true, 'volta ao plano original mesmo parando');
  // Estável: a base é registrada e nada conta como ruidoso.
  const calm = fakeSystem();
  const ok = await Lab.run(calm.system, { consent: CONSENT, maxArms: 1, onlyKnobs: ['minstate'], allowRisk: 'baixo' });
  assert.equal(ok.thermal.target, 50);
  assert.equal(ok.thermal.unsettled, 0);
});
