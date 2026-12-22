// Parte 4 de 5 de cortex-main.test.cjs (dividido pela guarda de tamanho).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRhythm, Lab, Cortex, MIN, DAY, T0, tmp, setup, goDeep, experiments, toMedir, GAME_EXE, isGameName, heavyNights, curiosities, seedOpen, concl, gameSlowAnomaly } = require('./cortex-main.comum.cjs');

test('P3: referência recusada (quente, bateria, processador ocupado) vai para o registro com source cortex, no máximo 1 vez por dia por motivo', async () => {
  const t = setup();
  await goDeep(t);
  t.env.tempC = 91;
  const refusals = () => t.env.logs.filter((l) => l.source === 'cortex' && l.context && l.context.etapa === 'referencia');
  for (let i = 0; i < 8; i++) { t.clock.t += 5 * MIN; await t.cortex.checkRhythm(); await t.cortex.tick(); }
  assert.deepEqual(t.env.bench, [], 'mediu quente');
  assert.equal(refusals().length, 1, JSON.stringify(refusals()));
  assert.match(refusals()[0].message, /91 °C/);
  // Outro motivo no mesmo dia: mais um registro (e só um).
  t.env.tempC = 50;
  t.env.battery = true;
  t.clock.t += 3 * 60 * MIN; // a espera cresce com bloqueios seguidos (teto de 2 h)
  for (let i = 0; i < 4; i++) { t.clock.t += 5 * MIN; await t.cortex.tick(); }
  assert.equal(refusals().length, 2, JSON.stringify(refusals()));
  assert.match(refusals()[1].message, /bateria/);
  // Outro programa usando o processador (quiet() recusa).
  t.env.battery = false;
  const v = setup({ clock: t.clock });
  await goDeep(v);
  const quietCortex = Cortex.createCortex({ memory: { ok: true, memory: v.memory }, platform: 'win32', rhythm: createRhythm(), now: () => v.clock.t,
    idleSec: () => 700, gameInForeground: async () => false, bench: async () => 100, quiet: async () => ({ ok: false }), log: (e) => v.env.logs.push(e) });
  await quietCortex.checkRhythm(); await quietCortex.checkRhythm();
  for (let i = 0; i < 4; i++) { v.clock.t += 5 * MIN; await quietCortex.tick(); }
  const q = v.env.logs.filter((l) => l.context && l.context.etapa === 'referencia');
  assert.equal(q.length, 1, JSON.stringify(q));
  assert.match(q[0].message, /outro programa/);
  // No dia seguinte o mesmo motivo é registrado de novo.
  t.env.tempC = 91;
  t.clock.t += DAY;
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(refusals().length, 3);
});

test('P4: correlações de carga explicadas por estar jogando não abrem curiosidade (a relação fica no mapa)', async () => {
  const t = setup({ isGame: isGameName });
  heavyNights(t, GAME_EXE);
  await goDeep(t);
  await t.cortex.tick();
  await t.cortex.tick();
  assert.ok(t.memory.list('relacao', { limit: 1000 }).some((r) => r.data.kind === 'correlacao'), 'nenhuma correlação minerada');
  assert.deepEqual(curiosities(t).map((r) => r.data.symptom), []);
});

test('P4: curiosidade só para sintoma que é problema (queda de clock, temperatura acima do normal), nunca para carga alta em si', async () => {
  // O mesmo padrão, mas de um programa que não é jogo: o calor (88 °C) e a queda de clock viram pergunta; a carga não.
  const t = setup({ isGame: isGameName });
  heavyNights(t, 'render-noturno.exe');
  await goDeep(t);
  await t.cortex.tick();
  await t.cortex.tick();
  const symptoms = curiosities(t).map((r) => r.data.symptom);
  assert.ok(symptoms.length > 0, 'nenhuma curiosidade de um problema de verdade');
  assert.deepEqual(symptoms.filter((x) => !['clock_queda', 'temp', 'temp_cpu'].includes(x)), [], `curiosidade de carga: ${symptoms}`);
  assert.ok(symptoms.includes('clock_queda'), `${symptoms}`);
  // Mesmo padrão com a temperatura no normal da máquina (68 °C): calor não vira curiosidade.
  const u = setup({ isGame: isGameName });
  heavyNights(u, 'render-noturno.exe', { hotC: 68 });
  await goDeep(u);
  await u.cortex.tick();
  await u.cortex.tick();
  const cool = curiosities(u).map((r) => r.data.symptom);
  assert.deepEqual(cool.filter((x) => x === 'temp' || x === 'temp_cpu'), [], `${cool}`);
  assert.deepEqual(cool.filter((x) => !['clock_queda'].includes(x)), [], `${cool}`);
});

test('P5: lentidão de processador ou memória causada pelo jogo em primeiro plano fica na memória, mas não abre investigação', async () => {
  const dir = tmp();
  const t = setup({ dir, isGame: isGameName });
  const ev = (at, kind, culprit) => ({ kind: 'lentidao', at, data: { kind, start: at - 10 * MIN, end: at, peak: 97, minutes: 10, culprit } });
  t.cortex.observeEvent(ev(T0, 'cpu', GAME_EXE));
  t.cortex.observeEvent(ev(T0 + MIN, 'memory', GAME_EXE));
  await t.cortex.tick();
  assert.equal(t.memory.events({ kind: 'lentidao' }).length, 2, 'o evento não ficou na memória');
  assert.deepEqual(t.cortex.list({ limit: 10 }), []);
  // Reabrir o app não traz a lentidão do jogo de volta para a fila.
  const again = setup({ memory: { ok: true, memory: t.memory }, clock: t.clock, isGame: isGameName });
  await again.cortex.start({ timers: false });
  await again.cortex.tick();
  assert.deepEqual(again.cortex.list({ limit: 10 }), []);
  // Outro programa pesando: abre. Calor durante o jogo também abre (temperatura alta é problema).
  t.cortex.observeEvent(ev(T0 + 2 * MIN, 'cpu', 'compilador.exe'));
  t.cortex.observeEvent(ev(T0 + 3 * MIN, 'thermal', GAME_EXE));
  await t.cortex.tick();
  assert.deepEqual(t.cortex.list({ limit: 10 }).map((r) => r.symptom).sort(), ['cpu', 'temp']);
});

test('host: "o culprit é um jogo?" pela biblioteca (nome do executável), pela regra de session.js e pelo que a sonda já viu', () => {
  const { createIsGame } = require('../electron/cortex-host.cjs');
  const Session = require('../src/session.js');
  const library = { [GAME_EXE.toLowerCase()]: { kind: 'game' }, 'editor-de-fotos': { kind: 'app' } };
  const isGame = createIsGame({ matchName: (n) => library[String(n).toLowerCase().replace(/\.exe$/, '')] || null, classify: Session.classifyForeground });
  assert.equal(isGame(GAME_EXE), true);
  assert.equal(isGame(`${GAME_EXE}.exe`), true);
  assert.equal(isGame('editor-de-fotos'), false, 'programa da biblioteca não é jogo');
  assert.equal(isGame('chrome'), false);
  assert.equal(isGame(null), false);
  assert.equal(isGame('OutroJogo'), false);
  isGame.learn('OutroJogo');
  assert.equal(isGame('outrojogo.exe'), true, 'nome que a sonda viu como jogo');
  const broken = createIsGame({ matchName: () => { throw new Error('x'); }, classify: () => { throw new Error('y'); } });
  assert.equal(broken('qualquer'), false);
});

test('E2: bloqueio passageiro (quente, outro programa, guarda do lab) não vira "falhou": a ação fica na investigação, não gasta o orçamento e espera 10 min', async () => {
  const t = setup();
  await toMedir(t);
  for (const b of ['single', 'multi']) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 101, 100, 101, 100], at: t.clock.t }));
  t.env.tempC = 90;
  await t.cortex.tick();
  const last = experiments(t.memory).pop();
  assert.equal(last.data.action.type, 'medir');
  assert.equal(last.data.status, 'interrompido');
  assert.equal(last.data.detail, 'quente');
  assert.ok(!experiments(t.memory).some((e) => e.data.action.type === 'medir' && e.data.status === 'falhou'), 'virou falhou');
  assert.equal(t.cortex.stats().ativosHoje, 0);
  // Nos 10 min seguintes nem tenta (nem o teste, nem uma referência): uma pausa narrada e só.
  const count = experiments(t.memory).length;
  for (let i = 0; i < 8; i++) { t.clock.t += MIN; await t.cortex.tick(); }
  assert.equal(experiments(t.memory).length, count, 'tentou de novo durante a espera');
  assert.deepEqual(t.env.bench, []);
  const pauses = t.memory.list('pensamento', { limit: 1000 }).filter((p) => p.data.pause === 'espera');
  assert.equal(pauses.length, 1, pauses.map((p) => p.data.text).join(' | '));
  // Esfriou e passou a espera: mede.
  t.env.tempC = 50;
  t.clock.t += 3 * MIN;
  await t.cortex.tick();
  assert.ok(experiments(t.memory).some((e) => e.data.action.type === 'medir' && e.data.status === 'feito'), experiments(t.memory).map((e) => e.data.status).join(' '));
  // Outro programa usando o processador (quiet recusa) também é passageiro.
  const q = setup();
  const quietCortex = Cortex.createCortex({ memory: { ok: true, memory: q.memory }, platform: 'win32', rhythm: createRhythm(), now: () => q.clock.t,
    idleSec: () => 700, gameInForeground: async () => false, bench: async () => 100, quiet: async () => ({ ok: false }), log: () => {} });
  await quietCortex.checkRhythm(); await quietCortex.checkRhythm();
  const busyCpu = await quietCortex._act({ type: 'medir', target: 'bench:single', cost: 1, risk: 'nenhum' }, { inv: 1, symptom: 'cpu' });
  assert.deepEqual([busyCpu.observed, busyCpu.motivo], ['interrompido', 'ocupado']);
  // Guarda do lab antes de medir (processador quente): interrompido, não falhou.
  const g = setup({ labReturn: async () => ({ status: 'aborted', guard: 'quente', reason: 'O processador já está a 85 °C. Espere esfriar.', baseline: null, arms: [] }) });
  g.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(g);
  const guarded = await g.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' });
  assert.deepEqual([guarded.observed, guarded.motivo], ['interrompido', 'quente']);
  assert.equal(g.cortex.stats().ativosHoje, 0);
  // Guarda que não passa sozinha (sem leitura de temperatura): continua falha (sem gastar o orçamento).
  const h = setup({ labReturn: async () => ({ status: 'aborted', guard: 'sem-temperatura', reason: 'Sem leitura de temperatura.', baseline: null, arms: [] }) });
  h.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(h);
  await assert.rejects(() => h.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' }), /parou/);
  assert.equal(h.cortex.stats().ativosHoje, 0);
});

test('E2: "Pode testar" renova o ponto de restauração quando faltam menos de 2 h para ele vencer', async () => {
  const t = setup();
  assert.equal(t.cortex.setSettings({ permission: 'pedir', maxRisk: 'moderado', consent: Lab.CONSENT_PHRASE }).ok, true);
  const inv = t.memory.record('investigacao', { data: { anomaly: { symptom: 'bench:burst', at: T0 }, symptom: 'bench:burst' } });
  t.memory.record('crenca', { inv, data: { beliefs: {} } });
  const ask = () => t.memory.record('pedido', { inv, data: { action: { type: 'intervir', target: 'ajuste:boostmode' }, status: 'pendente' } });
  // Ponto de 20 h (faltam 4 h): reaproveita.
  t.memory.setMeta('cortex.ponto', JSON.stringify({ at: T0 - 20 * 60 * MIN, note: 'criado' }));
  ask();
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 0);
  // Ponto de 23 h (falta 1 h): cria outro agora, com a pessoa presente.
  t.memory.setMeta('cortex.ponto', JSON.stringify({ at: T0 - 23 * 60 * MIN, note: 'criado' }));
  ask();
  assert.equal((await t.cortex.approve(inv)).ok, true);
  assert.equal(t.env.points, 1);
  assert.equal(JSON.parse(t.memory.getMeta('cortex.ponto')).at, T0);
});

test('E3: a cópia de ~2 min depois de abrir espera o PC livre: nada com a pessoa ocupada (lab, sessão, FPS) ou jogando; tenta de novo depois', async () => {
  const t = setup();
  const s = { busy: true, game: false, gameCalls: 0 };
  let copies = 0;
  const spy = { ...t.memory, backupDaily: async () => { copies += 1; return null; } };
  const c = Cortex.createCortex({ memory: { ok: true, memory: spy }, rhythm: createRhythm(), now: () => t.clock.t, platform: 'win32', backupDelayMs: 5, backupRetryMs: 10,
    busy: () => s.busy, gameInForeground: async () => { s.gameCalls += 1; if (s.game instanceof Error) throw s.game; return s.game; }, idleSec: () => 0, log: (e) => t.env.logs.push(e) });
  await c.start();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(60);
  assert.equal(copies, 0, 'copiou com a pessoa ocupada');
  s.busy = false;
  s.game = true;
  await wait(60);
  assert.equal(copies, 0, 'copiou com jogo em primeiro plano');
  assert.ok(s.gameCalls >= 1, 'nem perguntou do jogo');
  s.game = new Error('consulta travou');
  await wait(60);
  assert.equal(copies, 0, 'consulta que falha conta como "pode ser jogo"');
  s.game = false;
  const end = performance.now() + 2000;
  const esperando = () => copies === 0 && performance.now() < end;
  while (esperando()) await wait(10);
  c.stop();
  assert.equal(copies, 1);
  const calls = s.gameCalls;
  await wait(40);
  assert.equal(s.gameCalls, calls, 'depois da cópia não tenta mais');
});

test('F1: ao iniciar, arquiva (uma vez) as investigações abertas que o P4/P5 recusariam; a legítima continua aberta', async () => {
  const dir = tmp();
  const clock = { t: T0 };
  const first = setup({ dir, clock, isGame: isGameName });
  const m = first.memory;
  const trivial = ['cpu', 'mem', 'gpu', 'disk'].map((s) => seedOpen(m, { kind: 'curiosidade', symptom: s, at: T0 - DAY, window: { from: T0 - 14 * DAY, to: T0 }, data: {} }));
  const gameSlow = ['cpu', 'mem'].map((s) => seedOpen(m, { kind: 'lentidao', symptom: s, at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: GAME_EXE } }));
  const keep = [
    seedOpen(m, { kind: 'lentidao', symptom: 'cpu', at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: 'compilador.exe' } }),
    seedOpen(m, { kind: 'curiosidade', symptom: 'clock_queda', at: T0 - DAY, window: { from: T0 - 14 * DAY, to: T0 }, data: {} }),
    seedOpen(m, { kind: 'lentidao', symptom: 'temp', at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: GAME_EXE } })
  ];
  const before = m.list('conclusao', { limit: 1000 }).length;
  assert.equal(before, 0);
  await first.cortex.start({ timers: false });
  for (const inv of [...trivial, ...gameSlow]) {
    const c = concl(m, inv);
    assert.ok(c, `investigação ${inv} não foi arquivada`);
    assert.equal(c.data.verdict.status, 'nao-resolvido');
    assert.equal(c.data.verdict.winner, null);
    assert.match(c.data.reason, /Deixei de investigar: isso é a carga normal do computador \(ou do jogo\), não um problema\./);
    const thought = m.latest('pensamento', { inv });
    assert.equal(thought.data.text, 'Deixei de investigar: isso é a carga normal do computador (ou do jogo), não um problema.');
    const shown = first.cortex.get(inv);
    assert.equal(shown.status, 'concluida');
    assert.equal(shown.conclusao.verdict.status, 'nao-resolvido');
  }
  for (const inv of keep) assert.equal(concl(m, inv), null, `investigação legítima ${inv} foi arquivada`);
  assert.equal(m.getMeta('cortex.v01-arquivo') != null, true);
  // Não mede nem gasta orçamento: as arquivadas não são mais abertas para o motor.
  assert.deepEqual(first.cortex.list({ limit: 20 }).filter((r) => r.status !== 'concluida').map((r) => r.inv).sort(), [...keep].sort());
  // Uma vez só: o que abrir depois (mesmo parecido) não é mexido na próxima partida; nada é apagado nem alterado.
  const total = m.list('conclusao', { limit: 1000 }).length;
  assert.equal(total, trivial.length + gameSlow.length);
  const later = seedOpen(m, { kind: 'curiosidade', symptom: 'cpu', at: T0, window: { from: T0 - 14 * DAY, to: T0 }, data: {} });
  const again = setup({ memory: { ok: true, memory: m }, clock, isGame: isGameName });
  await again.cortex.start({ timers: false });
  assert.equal(concl(m, later), null, 'a marca do meta não impediu a segunda passada');
  assert.equal(m.list('conclusao', { limit: 1000 }).length, total);
});

test('F1: a lentidão do jogo só é arquivada se o jogo é reconhecido (sem isGame, nada é arquivado por P5)', async () => {
  const t = setup({});
  const inv = seedOpen(t.memory, { kind: 'lentidao', symptom: 'cpu', at: T0 - DAY, window: { from: T0 - DAY - 10 * MIN, to: T0 - DAY }, data: { culprit: GAME_EXE } });
  const triv = seedOpen(t.memory, { kind: 'curiosidade', symptom: 'gpu', at: T0 - DAY, window: { from: 0, to: 1 }, data: {} });
  await t.cortex.start({ timers: false });
  assert.equal(concl(t.memory, inv), null);
  assert.ok(concl(t.memory, triv));
});

// ---- F2: jogos que a sonda viu sobrevivem ao reinício ----

test('F2: nomes de jogo aprendidos ficam na memória (meta cortex.jogos-vistos, ≤ 200, minúsculos) e um Cortex novo os reconhece', () => {
  const { createIsGame, bindGameMemory } = require('../electron/cortex-host.cjs');
  const t = setup({});
  const mem = t.memory;
  const a = createIsGame({});
  bindGameMemory(a, mem);
  assert.equal(a('JogoComAnticheat.exe'), false);
  assert.equal(mem.getMeta('cortex.jogos-vistos'), null, 'gravou sem aprender nada');
  a.learn('JogoComAnticheat.exe');
  assert.deepEqual(JSON.parse(mem.getMeta('cortex.jogos-vistos')), ['jogocomanticheat']);
  // Já sabido: não regrava.
  let writes = 0;
  const spy = { getMeta: (k) => mem.getMeta(k), setMeta: (k, v) => { writes += 1; return mem.setMeta(k, v); } };
  const b = createIsGame({});
  bindGameMemory(b, spy);
  assert.equal(b('jogocomanticheat'), true, 'um Cortex novo na mesma memória não reconheceu');
  b.learn('JOGOCOMANTICHEAT');
  assert.equal(writes, 0);
  b.learn('x'); // curto demais
  assert.equal(writes, 0);
  b.learn('Outro');
  assert.equal(writes, 1);
  // Teto de 200: os mais antigos saem.
  for (let i = 0; i < 250; i++) b.learn(`jogo-${i}`);
  const saved = JSON.parse(mem.getMeta('cortex.jogos-vistos'));
  assert.equal(saved.length, 200);
  assert.equal(saved[199], 'jogo-249');
  assert.ok(!saved.includes('jogocomanticheat'));
  // Meta estragado não derruba nada.
  mem.setMeta('cortex.jogos-vistos', '{{lixo');
  const c = createIsGame({});
  bindGameMemory(c, mem);
  assert.equal(c('qualquer'), false);
});

test('F2: ponta a ponta: a sonda aprende, o app reinicia, o Cortex novo não abre investigação da lentidão desse jogo', async () => {
  const { createIsGame, bindGameMemory } = require('../electron/cortex-host.cjs');
  const t = setup({});
  const g1 = createIsGame({}); bindGameMemory(g1, t.memory); g1.learn('JogoComAnticheat.exe');
  const g2 = createIsGame({}); bindGameMemory(g2, t.memory);
  const u = setup({ memory: { ok: true, memory: t.memory }, clock: t.clock, isGame: g2 });
  u.cortex.observeEvent({ kind: 'lentidao', at: T0, data: { kind: 'cpu', start: T0 - 10 * MIN, end: T0, peak: 97, minutes: 10, culprit: 'JogoComAnticheat.exe' } });
  await u.cortex.tick();
  assert.deepEqual(u.cortex.list({ limit: 10 }), []);
});

test('I1: a lentidão do jogo é regra permanente: sem o jogo conhecido na partida fica aberta; quando o Cortex aprende o nome, o tique arquiva', async () => {
  const { createIsGame } = require('../electron/cortex-host.cjs');
  const isGame = createIsGame({});
  const t = setup({ isGame });
  const inv = seedOpen(t.memory, gameSlowAnomaly('cpu', 'JogoComAnticheat.exe'));
  const mem = seedOpen(t.memory, gameSlowAnomaly('mem', 'JogoComAnticheat.exe'));
  const curio = seedOpen(t.memory, { kind: 'curiosidade', symptom: 'disk', at: T0, window: { from: 0, to: 1 }, data: {} });
  await t.cortex.start({ timers: false });
  assert.ok(concl(t.memory, curio), 'a carga trivial (P4) é arquivada uma vez, na partida');
  assert.equal(concl(t.memory, inv), null, 'jogo ainda desconhecido: fica aberta');
  assert.ok(t.memory.getMeta('cortex.v01-arquivo'));
  isGame.learn('JogoComAnticheat.exe');
  t.clock.t += 10 * MIN;
  await t.cortex.tick();
  for (const i of [inv, mem]) {
    assert.equal(concl(t.memory, i).data.verdict.status, 'nao-resolvido');
    assert.match(t.memory.latest('pensamento', { inv: i }).data.text, /^Deixei de investigar/);
  }
});
