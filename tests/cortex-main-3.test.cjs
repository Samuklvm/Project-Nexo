// Parte 3 de 5 de cortex-main.test.cjs (dividido pela guarda de tamanho).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fs, path, createRhythm, Lab, Cortex, MIN, DAY, T0, tmp, labResult, setup, lentidao, goDeep, tickUntil, experiments } = require('./cortex-main.comum.cjs');

test('retrato da máquina só com o que é estável (sem uso de CPU, memória livre ou nome do PC)', () => {
  const a = Cortex.machineOf({ hostname: 'pc-da-pessoa', operatingSystem: 'Windows_NT 10.0.22631', cpuModel: 'Ryzen 7', logicalCpuCount: 16, cpuUsage: 12, memoryTotalBytes: 32e9, memoryUsedBytes: 9e9,
    drives: [{ driveLetter: 'C', fileSystem: 'NTFS', sizeBytes: 1e12, freeBytes: 3e11, model: 'Samsung 980' }], uptimeSeconds: 100, version: '0.11.6' });
  const b = Cortex.machineOf({ hostname: 'pc-da-pessoa', operatingSystem: 'Windows_NT 10.0.22631', cpuModel: 'Ryzen 7', logicalCpuCount: 16, cpuUsage: 80, memoryTotalBytes: 32e9, memoryUsedBytes: 20e9,
    drives: [{ driveLetter: 'C', fileSystem: 'NTFS', sizeBytes: 1e12, freeBytes: 1e11, model: 'Samsung 980' }], uptimeSeconds: 9999, version: '0.11.6' });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a).includes('pc-da-pessoa'), false);
  assert.equal(a.cpuModel, 'Ryzen 7');
});

test('abertura: retrato da máquina (só quando muda) e evento de atualização do Nexo', async () => {
  const t = setup();
  const snap = { operatingSystem: 'Linux 6.8', cpuModel: 'Ryzen 5', logicalCpuCount: 12, memoryTotalBytes: 16e9, drives: [] };
  await t.cortex.start({ snapshot: async () => snap, version: '0.12.0', timers: false });
  t.memory.flush();
  assert.equal(t.memory._db.prepare('SELECT COUNT(*) n FROM maquina').get().n, 1);
  assert.equal(t.memory.events({ kind: 'atualizacao-nexo' }).length, 1);
  assert.equal(t.memory.getMeta('versao'), '0.12.0');
  // Mesma versão e mesma máquina: nada novo.
  const again = setup({ memory: { ok: true, memory: t.memory } });
  await again.cortex.start({ snapshot: async () => ({ ...snap }), version: '0.12.0', timers: false });
  t.memory.flush();
  assert.equal(t.memory._db.prepare('SELECT COUNT(*) n FROM maquina').get().n, 1);
  assert.equal(t.memory.events({ kind: 'atualizacao-nexo' }).length, 1);
  again.cortex.stop();
  t.cortex.stop();
});

test('memória que não abre: Cortex desligado (tudo no-op) e o erro vai para o registro com source cortex (Review Focus 1)', async () => {
  const logs = [];
  const cortex = Cortex.createCortex({ memory: { ok: false, error: 'memória não abriu: disco cheio' }, rhythm: createRhythm(), log: (e) => logs.push(e), now: () => T0 });
  assert.equal(cortex.stats().ativo, false);
  // Desligado não pergunta a primeira escolha: settings diz ativo:false (e a página recusa a janela).
  assert.equal(cortex.settings().ativo, false);
  assert.equal(require('../src/cortex/page.js').canShowFirst({ hidden: false, modalOpen: false, settings: cortex.settings(), showing: false }), false);
  assert.doesNotThrow(() => cortex.observeMinute({ t: T0, cpu: 1 }));
  assert.doesNotThrow(() => cortex.observeEvent(lentidao(T0)));
  await cortex.tick();
  await cortex.start({ timers: false });
  assert.deepEqual(cortex.list({ limit: 5 }), []);
  assert.equal(cortex.get(1), null);
  assert.equal((await cortex.approve(1)).ok, false);
  assert.equal(cortex.setSettings({ permission: 'pedir' }).ok, false);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].source, 'cortex');
  assert.equal(logs[0].level, 'erro');
  assert.match(logs[0].message, /disco cheio/);
});

test('importLegacy: ok:true com a contagem; segunda vez ok com 0; Cortex desligado ou memória falhando devolve ok:false (para a tela tentar de novo)', () => {
  const t = setup();
  const history = Array.from({ length: 5 }, (_, i) => ({ t: T0 - (i + 2) * MIN, cpu: 20, mem: 40, disk: 3, gpu: null, temp: 50 }));
  assert.deepEqual(t.cortex.importLegacy({ history, brain: { v: 1 } }), { ok: true, imported: 5 });
  assert.deepEqual(t.cortex.importLegacy({ history, brain: { v: 1 } }), { ok: true, imported: 0 });
  const off = Cortex.createCortex({ memory: { ok: false, error: 'memória não abriu' }, rhythm: createRhythm(), log: () => {}, now: () => T0 });
  assert.deepEqual(off.importLegacy({ history }), { ok: false });
  const broken = setup({ memory: { ok: true, memory: { ...t.memory, importLegacy: () => { throw new Error('banco travado'); } } } });
  assert.equal(broken.cortex.importLegacy({ history }).ok, false);
});

test('exceção dentro do Cortex não sobe: vai para o registro e o tique segue', async () => {
  const t = setup();
  const broken = Cortex.createCortex({
    memory: { ok: true, memory: t.memory }, rhythm: createRhythm(), now: () => T0, idleSec: () => 0, gameInForeground: async () => false,
    onBattery: () => false, busy: () => { throw new Error('busy quebrou'); }, bench: async () => 1, labRun: async () => labResult(), labCancel: () => {},
    emit: () => {}, log: (e) => t.env.logs.push(e)
  });
  await broken.tick();
  assert.ok(t.env.logs.some((l) => l.source === 'cortex' && /busy quebrou/.test(l.message)));
});

test('aprovar e negar pedidos pelo Cortex: só respondem quando há pedido pendente', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  await t.cortex.tick();
  const [inv] = t.cortex.list({ limit: 1 });
  assert.equal((await t.cortex.approve(inv.inv)).ok, false);
  assert.equal(t.cortex.deny(inv.inv), false);
  const detail = t.cortex.get(inv.inv);
  assert.equal(detail.inv, inv.inv);
  assert.ok(detail.hipoteses.length >= 3);
  assert.ok(detail.pensamentos.length >= 1);
  const s = t.cortex.stats();
  assert.equal(s.ativo, true);
  assert.equal(s.ritmo, 'leve');
  assert.equal(s.investigacoes.abertas, 1);
  assert.ok(s.memoria.bytes > 0);
});

test('controle no jogo (a ociosidade do Windows ignora o gamepad): no leve, primeiro plano no máximo 1x a cada 10 min; nunca bench nem lab', async () => {
  const t = setup();
  t.cortex.setSettings({ permission: 'sozinho' });
  t.cortex.observeEvent(lentidao(T0));
  t.env.idle = 1200;
  t.env.game = true;
  for (let i = 0; i < 30; i++) { // 30 min, uma checagem por minuto
    t.clock.t = T0 + i * MIN;
    await t.cortex.checkRhythm();
    await t.cortex.tick();
  }
  assert.equal(t.env.gameCalls, 3, `consultas em 30 min: ${t.env.gameCalls}`);
  assert.equal(t.cortex.rhythm().state, 'leve');
  assert.deepEqual(t.env.bench, []);
  assert.deepEqual(t.env.lab, []);
  // "Não sei" (null) também espera 10 min; mexer no teclado zera a espera.
  const u = setup();
  u.env.idle = 900; u.env.game = null;
  await u.cortex.checkRhythm();
  u.clock.t += MIN; await u.cortex.checkRhythm();
  assert.equal(u.env.gameCalls, 1);
  u.clock.t += MIN; u.env.idle = 3; await u.cortex.checkRhythm();
  u.clock.t += MIN; u.env.idle = 900; await u.cortex.checkRhythm();
  assert.equal(u.env.gameCalls, 2);
  // Sem jogo (false): sem espera, a segunda checagem confirma e entra no profundo.
  const w = setup();
  w.env.idle = 900; w.env.game = false;
  await w.cortex.checkRhythm();
  w.clock.t += MIN; await w.cortex.checkRhythm();
  assert.equal(w.env.gameCalls, 2);
  assert.equal(w.cortex.rhythm().state, 'profundo');
});

test('host: ocupado inclui a otimização da pessoa (e lab, benchmark, análise profunda, teste com reinício, sessão de observação gravando e medição de FPS)', async () => {
  const { createBusy } = require('../electron/cortex-host.cjs');
  const s = { lab: false, opt: false, bench: false, deep: false, reboot: false, probe: false, fps: false };
  const busy = createBusy({ labRunning: () => s.lab, optRunning: () => s.opt, benchActive: () => s.bench, deepRunning: () => s.deep, rebootActive: async () => { if (s.reboot === 'erro') throw new Error('x'); return s.reboot; },
    probeRunning: () => s.probe, fpsRunning: () => s.fps });
  assert.equal(await busy(), false);
  for (const k of ['lab', 'opt', 'bench', 'deep', 'reboot', 'probe', 'fps']) {
    s[k] = true;
    assert.equal(await busy(), true, k);
    s[k] = false;
  }
  s.reboot = 'erro';
  assert.equal(await busy(), false, 'leitura do teste com reinício que falha não trava o Cortex');
});

test('host: com a sonda de sessão mandando amostras recentes, o primeiro plano vem dela (sem abrir PowerShell)', async () => {
  const { createGameInForeground } = require('../electron/cortex-host.cjs');
  let clock = 1000000;
  let last = null;
  let queries = 0;
  const game = createGameInForeground({ now: () => clock, lastProbe: () => last, query: async () => { queries += 1; return false; } });
  // Sem amostra: consulta.
  assert.equal(await game(), false);
  assert.equal(queries, 1);
  // Amostra de 20 s atrás com jogo: usa a amostra.
  last = { at: clock - 20000, sample: { fg: { isGame: true } } };
  assert.equal(await game(), true);
  last = { at: clock - 20000, sample: { fg: { isGame: false } } };
  assert.equal(await game(), false);
  last = { at: clock - 20000, sample: { fg: null } };
  assert.equal(await game(), null, 'amostra sem primeiro plano = não sei');
  assert.equal(queries, 1);
  // Amostra velha (> 60 s): volta a consultar.
  last = { at: clock - 61000, sample: { fg: { isGame: true } } };
  assert.equal(await game(), false);
  assert.equal(queries, 2);
});

test('estatísticas para a página do Cortex: desde quando há memória e quantas relações já foram provadas aqui', async () => {
  const t = setup();
  const s0 = t.cortex.stats();
  assert.equal(s0.desde, null, 'sem nenhum minuto gravado não há "desde"');
  assert.equal(s0.provadas, 0);
  t.cortex.observeMinute({ t: T0 - 3 * DAY, cpu: 10, mem: 30 });
  t.cortex.observeMinute({ t: T0, cpu: 12, mem: 31 });
  assert.equal(t.cortex.stats().desde, T0 - 3 * DAY);
  // Um experimento a favor numa ligação da semente: ela vira "apoiada" (provada nesta máquina).
  assert.ok(t.memory.record('relacao', { data: { edgeId: 'temp_cpu>clock_queda', kind: 'experimento-a-favor', at: T0, inv: null } }) > 0);
  await t.cortex.tick();
  assert.equal(t.cortex.stats().provadas, 1);
  // Derrubada não conta como provada.
  assert.ok(t.memory.record('relacao', { data: { edgeId: 'cpu>travadas', kind: 'experimento-contra', at: T0, inv: null } }) > 0);
  await t.cortex.tick();
  assert.equal(t.cortex.stats().provadas, 1);
});

test('trabalho diário que falha não é refeito a cada tique: o dia é marcado antes de rodar', async () => {
  const base = setup();
  let backups = 0;
  const broken = { ...base.memory, backupDaily: async () => { backups += 1; throw new Error('disco cheio'); } };
  const t = setup({ memory: { ok: true, memory: broken }, clock: base.clock });
  await goDeep(t);
  for (let i = 0; i < 4; i++) { t.clock.t += 15000; await t.cortex.tick(); }
  assert.equal(backups, 1, `cópias tentadas: ${backups}`);
  assert.ok(t.env.logs.some((l) => /disco cheio/.test(l.message)));
  // No dia seguinte tenta de novo.
  t.clock.t += DAY;
  await goDeep(t);
  await t.cortex.tick();
  assert.equal(backups, 2);
});

test('cópia de segurança também sem profundo: ~2 min depois de abrir, se a última tiver mais de 24 h (Wayland não diz o primeiro plano)', async () => {
  const dir = tmp();
  const make = () => {
    const t = setup({ dir });
    return t;
  };
  const t = make();
  const c = Cortex.createCortex({ memory: { ok: true, memory: t.memory }, rhythm: createRhythm(), now: () => t.clock.t, platform: 'win32', backupDelayMs: 5, idleSec: () => 700, log: (e) => t.env.logs.push(e) });
  await c.start();
  // A cópia (API de backup do SQLite + troca de nome) é assíncrona e, no Windows, bem mais lenta que no Linux:
  // espera ela terminar de verdade (até 10 s) em vez de um tempo fixo.
  for (const end = performance.now() + 10000; t.memory.lastBackupAt() === null && performance.now() < end;) await new Promise((r) => setTimeout(r, 20));
  c.stop();
  assert.equal(t.memory.lastBackupAt(), T0, `não fez a cópia ao abrir (${JSON.stringify(t.env.logs.map((l) => l.message))})`);
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
  // Aberto de novo 1 h depois: a cópia ainda é nova, nada a fazer.
  t.clock.t = T0 + 60 * MIN;
  let calls = 0;
  const spy = { ...t.memory, backupDaily: async () => { calls += 1; return null; } };
  const d = Cortex.createCortex({ memory: { ok: true, memory: spy }, rhythm: createRhythm(), now: () => t.clock.t, platform: 'win32', backupDelayMs: 5 });
  await d.start();
  await new Promise((r) => setTimeout(r, 60));
  d.stop();
  assert.equal(calls, 0);
});

test('lembrar usa as lentidões mais recentes dos 30 dias (não as 500 mais antigas)', async () => {
  const t = setup();
  // 520 lentidões de cpu antigas, sem minutos guardados em volta.
  for (let i = 0; i < 520; i++) t.memory.addEvent({ kind: 'lentidao', at: T0 - 25 * DAY + i * MIN, data: { kind: 'cpu', start: T0 - 25 * DAY + i * MIN - 10 * MIN, end: T0 - 25 * DAY + i * MIN, peak: 90 } });
  for (let d = 3; d >= 0; d--) {
    const start = T0 - d * DAY - 10 * MIN;
    for (let m = -80; m <= 10; m++) {
      const at = start + m * MIN;
      const hot = m >= -5 && m <= 10;
      t.cortex.observeMinute({ t: at, cpu: m >= 0 ? 95 : 20, mem: 40, disk: 2, gpu: 5, temp: 45, cpuTemp: hot ? 88 : 55 + (m % 3), clock: 4000, clockRatio: 0.98, culprit: null });
    }
    if (d > 0) t.memory.addEvent({ kind: 'lentidao', at: start + 10 * MIN, data: { kind: 'cpu', start, end: start + 10 * MIN, peak: 95 } });
  }
  const o = await t.cortex._act({ type: 'lembrar', target: 'temp_cpu', cost: 0.05, risk: 'nenhum' }, { inv: null, symptom: 'cpu', anomaly: { symptom: 'cpu', window: { from: T0 - 10 * MIN, to: T0 } } });
  assert.equal(o.observed, 'antes');
  assert.equal(o.significant, true, 'as lentidões recentes não entraram');
});

test('estatísticas: o uso de memória é o total em disco (banco, -wal e cópias)', async () => {
  const t = setup();
  t.memory.record('pensamento', { data: { t: 1 } });
  await t.memory.backupDaily();
  assert.equal(t.cortex.stats().memoria.bytes, t.memory.diskBytes());
  assert.ok(t.cortex.stats().memoria.bytes > t.memory.sizeBytes());
});

test('resultado do lab cancelado ou abortado não alimenta o mapa (nem pelo braço do Cortex, nem pelo lab da pessoa)', async () => {
  const t = setup({ labReturn: async () => ({ ...labResult('sem-diferenca'), status: 'cancelled' }) });
  const before = t.memory.list('relacao', { limit: 1000 }).length;
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'cancelled', arms: labResult('melhorou').arms } });
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'aborted', arms: labResult('melhorou').arms } });
  assert.equal(t.memory.list('relacao', { limit: 1000 }).length, before);
  t.cortex.setSettings({ permission: 'pedir', maxRisk: 'baixo' });
  await goDeep(t);
  await t.cortex._act({ type: 'intervir', target: 'ajuste:minstate', cost: 3, risk: 'baixo' }, { inv: 1, symptom: 'bench:burst' }).catch(() => null);
  assert.equal(t.memory.list('relacao', { limit: 1000 }).length, before, 'braço cancelado virou evento do mapa');
  // Concluído alimenta.
  t.cortex.observeEvent({ kind: 'lab', at: T0, data: { status: 'completed', arms: labResult('melhorou').arms } });
  assert.equal(t.memory.list('relacao', { limit: 1000 }).length, before + 1);
});

test('sessão limitada pela GPU com desempenho real (veredito "gpu") não abre investigação', async () => {
  const t = setup();
  t.cortex.observeSession({ id: 's-gpu', summary: { meta: { startedAt: T0 - 30 * MIN, endedAt: T0 }, bottleneck: { verdict: 'gpu' }, findings: [] }, samples: [] });
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0);
});

test('P2: investigação em espera + profundo + referência pronta → roda medir (a espera continua de pé)', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  assert.ok(await tickUntil(t, () => experiments(t.memory).some((e) => e.data.status === 'esperando')), 'não chegou a esperar a repetição');
  const waiting = experiments(t.memory).find((e) => e.data.status === 'esperando');
  // Referências prontas de todos os testes: o tique do profundo não gasta tempo guardando nenhuma.
  for (const b of Lab.BENCHES) t.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 101, 100, 101, 100], at: T0 }));
  await goDeep(t);
  await t.cortex.tick();
  const medir = experiments(t.memory).filter((e) => e.data.action.type === 'medir');
  assert.equal(medir.length, 1, `experimentos: ${experiments(t.memory).map((e) => `${e.data.action.type}:${e.data.action.target}=${e.data.status}`).join(' ')}`);
  assert.equal(medir[0].data.status, 'feito');
  assert.ok(t.env.bench.length >= 5, `rodadas: ${t.env.bench.length}`);
  assert.ok(!experiments(t.memory).some((e) => e.prev === waiting.id), 'a espera foi cancelada');
  assert.equal(t.cortex.list({ limit: 5 })[0].status, 'esperando');
});

test('P3: no profundo todas as referências que faltam são feitas, uma por tique ocioso, mesmo as de testes que uma investigação aberta vai medir', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0)); // investigação de cpu (prevê medir bench:multi e bench:single)
  assert.ok(await tickUntil(t, () => experiments(t.memory).some((e) => e.data.status === 'esperando')), 'não chegou a esperar a repetição');
  // Mesmo com contagem alta, as referências e a investigação continuam sujeitas apenas às guardas atuais.
  const d = new Date(T0);
  t.memory.setMeta('cortex.testes', JSON.stringify({ dia: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, n: 100 }));
  await goDeep(t);
  const want = ['single', 'multi', 'burst', 'latency', 'timer', 'memory', 'disk'];
  const has = (b) => !!t.memory.getMeta(`cortex.ref.${b}`);
  const perTick = [];
  for (let i = 0; i < 20 && !want.every(has); i++) { const before = t.env.bench.length; t.clock.t += 15000; await t.cortex.tick(); perTick.push(t.env.bench.length - before); }
  assert.deepEqual(want.filter((b) => !has(b)), [], `faltaram referências; testes rodados: ${[...new Set(t.env.bench)]}`);
  assert.ok(perTick.every((n) => n <= 5), `mais de uma referência num tique: ${perTick}`);
  // Ritmo de quadros é da abertura (não vira referência de 30 dias); a rede depende do roteador, não do PC parado.
  assert.ok(!has('frames') && !has('network'), 'guardou referência de quadros ou de rede');
  assert.ok(experiments(t.memory).some((e) => e.data.action.type === 'medir'), 'a contagem diária não bloqueia um teste útil');
  // No Linux: CPU, quadros, latência, timer, memória e disco; sem referência de quadros (só vale nesta abertura).
  const u = setup({ platform: 'linux' });
  await goDeep(u);
  for (let i = 0; i < 10; i++) { u.clock.t += 15000; await u.cortex.tick(); }
  assert.deepEqual(Lab.BENCHES.filter((b) => u.memory.getMeta(`cortex.ref.${b}`)).sort(), ['burst', 'disk', 'latency', 'memory', 'multi', 'single', 'timer']);
});
