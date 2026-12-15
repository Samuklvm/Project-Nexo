'use strict';
// Fase 1 do cérebro: as salas Sessões, Laboratório e Saúde ligadas na memória eterna (src/cortex/salas.cjs e o que o
// cortex.cjs faz com elas). Memória de verdade numa pasta temporária (fechada e apagada no fim), ritmo de verdade e
// sistema falso; nenhuma espera por tempo fixo.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(w);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');
const Salas = require('../src/cortex/salas.cjs');

const MIN = 60000;
const DAY = 1440 * MIN;
const T0 = new Date(2026, 11, 1, 15, 0, 0).getTime();
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

const opened = [];
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cortex-fase1-')); }
test.after(() => {
  for (const { mem, dir } of opened) {
    try { mem.close(); } catch { /* já fechada */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
function openMemory(clock) {
  const dir = tmp();
  const result = createMemory({ dir, now: () => clock.t });
  opened.push({ mem: result.memory, dir });
  return result;
}

function setup({ clock = { t: T0 }, permission = 'sozinho', isGame, extra = {} } = {}) {
  const result = openMemory(clock);
  const env = { idle: 0, game: false, battery: false, busy: false, tempC: 50, lab: [], logs: [], emits: [] };
  const cortex = Cortex.createCortex({
    memory: result, platform: 'win32', isGame,
    sample: async () => ({ tempC: env.tempC, onBattery: env.battery }),
    rhythm: createRhythm(), now: () => clock.t,
    idleSec: () => env.idle, gameInForeground: async () => env.game,
    onBattery: () => env.battery, busy: () => env.busy,
    bench: async () => 100, quiet: async () => ({ ok: true }),
    labRun: async (opts) => { env.lab.push(opts); return { status: 'completed', arms: [], combos: [] }; }, labCancel: () => {},
    emit: (channel, payload) => env.emits.push({ channel, payload }), log: (entry) => env.logs.push(entry),
    ...(typeof extra === 'function' ? extra(env) : extra)
  });
  if (permission) assert.equal(cortex.setSettings({ permission, maxRisk: 'baixo' }).ok, true);
  for (const b of ['single', 'multi', 'burst', 'memory', 'latency', 'timer', 'disk']) result.memory.setMeta(`cortex.ref.${b}`, JSON.stringify({ values: [100, 100, 100, 100, 100], median: 100, at: clock.t }));
  return { cortex, memory: result.memory, clock, env };
}
async function goDeep(t) {
  t.env.idle = 1300; t.env.game = false; // 20 min parado: a manutenção sozinha só começa assim (correção I-2)
  await t.cortex.checkRhythm(); await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

/* ======================= Sessões ======================= */

/** Uma sessão como a sala grava no armazenamento local (o mesmo formato do view-sessions.js). */
function sessionRecord(i, { at = T0 - i * DAY, game = 'Aurora Drift', verdict = 'gpu', findings = [], fps = { avgFps: 92, p1LowFps: 61, p01LowFps: 40, stutterCount: 3, frames: 9000, frameMs: { p50: 10, p99: 22 } } } = {}) {
  const startedAt = at - 40 * MIN;
  return {
    id: `s-${i}`, name: game ? `${game}` : `Sessão ${i}`, startedAt, endedAt: at, profile: 'jogos', auto: i % 2 === 0, gameId: game ? 'steam-1' : null,
    report: {
      meta: { name: '', profile: 'jogos', startedAt, endedAt: at, durationS: 2400, samples: 2400, probes: 480, hasGpuSensor: true, hasFps: Boolean(fps), activeSeconds: 2300 },
      summary: { cpu: { n: 2400, avg: 41.2, min: 3, max: 97, p50: 40, p95: 80, p99: 92 }, maxCore: { n: 2400, avg: 70, max: 100 }, mem: { avg: 55, max: 70 }, gpu: { avg: 88, max: 99 }, temp: { avg: 71, max: 84 }, gpuTemp: { avg: 68, max: 77 } },
      game: game ? { name: game, seconds: 2300 } : null,
      foreground: [{ name: 'AuroraDrift.exe', seconds: 2300, isGame: true }, { name: 'discord.exe', seconds: 60, isGame: false }],
      findings: [...findings, { id: 'ok', severity: 'info', title: 'Nenhum gargalo evidente', detail: 'x'.repeat(5000), evidence: Array.from({ length: 30 }, (_, k) => `prova ${k}`), limits: [], confidence: 70 }],
      bottleneck: { verdict, label: 'Placa de vídeo no limite', explain: 'a placa trabalhou no máximo', limiter: 'gpu', gpu: { clockRatioP50: 0.98 }, cpu: { coreP95: 80 } },
      background: { cpu: { name: 'chrome.exe', avg: 9, presence: 0.5 }, gpu: null },
      fps, overhead: { cpuAvg: 0.8, cpuMax: 2, memMB: 180, note: 'Inclui o Nexo.' },
      conclusion: 'A placa de vídeo ficou no limite.', limits: 'Medições de sistema a 1 Hz.'
    },
    timeline: Array.from({ length: 480 }, (_, k) => ({ s: k * 5, cpu: 40, maxCore: 70, mem: 55, gpu: 88, temp: 71, fps: 92 })),
    fpsSeries: Array.from({ length: 2000 }, () => 92)
  };
}
const payloadOf = (record, samples = [{ t: record.endedAt - MIN, cpu: 40 }]) => ({
  id: record.id, summary: { game: record.report.game?.name || null, meta: record.report.meta, findings: record.report.findings, bottleneck: record.report.bottleneck, fps: record.report.fps }, record, samples
});

test('memória: transação aninhada vale como uma só e falha no meio desfaz tudo (eventos, câmera e meta)', () => {
  const clock = { t: T0 };
  const { memory } = openMemory(clock);
  const ok = memory.batch(() => {
    memory.addEvent({ kind: 'x', at: T0, data: { a: 1 } });
    memory.camera.put('cam', [{ t: T0, v: 1 }]);
    memory.setMeta('marca', '1');
    return 'feito';
  });
  assert.equal(ok, 'feito');
  assert.equal(memory.countEvents('x'), 1);
  assert.throws(() => memory.batch(() => {
    memory.addEvent({ kind: 'x', at: T0, data: { a: 2 } });
    memory.camera.put('cam2', [{ t: T0, v: 2 }]);
    memory.setMeta('marca', '2');
    throw new Error('falhou no meio');
  }), /falhou no meio/);
  assert.equal(memory.countEvents('x'), 1, 'o evento do lote que falhou não ficou');
  assert.equal(memory.getMeta('marca'), '1', 'nem a marca');
  assert.deepEqual(memory.camera.get('cam2'), [], 'nem a câmera');
  assert.deepEqual(memory.camera.get('cam').map((r) => r.v), [1]);
  assert.equal(memory.findEvent('x', 'a', 1).data.a, 1);
  assert.equal(memory.findEvent('x', 'a', 99), null);
});

test('resumo da sessão: jogo, duração, médias, 1% piores, travadas, FPS e o que o Nexo notou ficam; as séries pesadas não', () => {
  const r = Salas.sessionResumo(sessionRecord(1, { findings: [{ id: 'fps-stutter', severity: 'warn', title: 'Os quadros variaram bastante', detail: 'engasgos', evidence: ['1% baixo 61'], limits: [], confidence: 76 }] }));
  assert.equal(r.game, 'Aurora Drift');
  assert.equal(r.durationS, 2400);
  assert.equal(r.report.summary.cpu.avg, 41.2);
  assert.equal(r.report.fps.avgFps, 92);
  assert.equal(r.report.fps.p1LowFps, 61);
  assert.equal(r.report.fps.stutterCount, 3);
  assert.equal(r.report.conclusion, 'A placa de vídeo ficou no limite.');
  assert.deepEqual(r.report.findings.map((f) => f.id), ['fps-stutter', 'ok']);
  assert.ok(r.report.findings[1].detail.length <= 600, 'texto longo cortado');
  assert.ok(r.report.findings[1].evidence.length <= 8);
  const json = JSON.stringify(r);
  assert.ok(!('timeline' in r) && !('fpsSeries' in r) && !json.includes('"samples":['), 'séries pesadas ficam de fora');
  assert.ok(json.length < 16 * 1024, `resumo pequeno: ${json.length} bytes`);
  assert.equal(Salas.sessionResumo(null), null);
});

test('sintomas de sessão (P5): a carga do próprio jogo não abre; travadas e quadros caindo fora do jogo pesado normal abrem', () => {
  const of = (verdict, ids = [], game = false) => Cortex.symptomsOfSession({ bottleneck: { verdict }, findings: ids.map((id) => ({ id })) }, { game });
  assert.deepEqual(of('cpu-thread', [], true), [], 'um núcleo no limite com o jogo aberto é o jogo');
  assert.deepEqual(of('memoria', [], true), []);
  assert.deepEqual(of('gpu-energia', [], true), [], 'placa no teto de energia jogando é o normal');
  assert.deepEqual(of('cpu-thread', [], false), ['cpu'], 'fora de jogo continua abrindo');
  assert.deepEqual(of('gpu-calor', [], true), ['temp'], 'calor segue abrindo mesmo no jogo');
  assert.deepEqual(of('gpu-baixo-clock', [], true), ['gpu'], 'clock baixo é problema, não carga');
  assert.deepEqual(of('gpu', ['fps-stutter'], true), ['travadas']);
  assert.deepEqual(of('gpu', ['fps-low'], true), [], 'FPS baixo com a placa no máximo: o jogo é pesado para ela');
  assert.deepEqual(of('equilibrado', ['fps-low'], true), ['quadros_ruins']);
  assert.deepEqual(of('equilibrado', ['fps-low'], false), ['quadros_ruins']);
  // Sem o contexto do jogo, tudo como antes (o teste antigo continua valendo).
  assert.deepEqual(Cortex.symptomsOfSession({ bottleneck: { verdict: 'gpu-energia' }, findings: [] }), ['gpu']);
});

test('sessão gravada: o resumo fica para sempre, as séries vão para a câmera e a carga do jogo não abre investigação', async () => {
  const t = setup();
  const busyGame = sessionRecord(1, { verdict: 'cpu-thread' });
  t.cortex.observeSession(payloadOf(busyGame));
  const ev = t.memory.events({ kind: 'sessao' })[0];
  assert.equal(ev.data.id, 's-1');
  assert.equal(ev.data.game, 'Aurora Drift');
  assert.equal(ev.data.resumo.report.fps.p1LowFps, 61);
  assert.equal(ev.data.resumo.report.findings.length, 1);
  const serie = t.memory.camera.get('s-1#serie')[0];
  assert.equal(serie.timeline.length, 480);
  assert.equal(serie.fpsSeries.length, 2000);
  assert.equal(t.memory.camera.get('s-1').length, 1, 'as amostras de 1 s também');
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0, 'um núcleo no limite durante o jogo é a carga dele');
  const stutter = sessionRecord(2, { verdict: 'gpu', findings: [{ id: 'fps-stutter', severity: 'warn', title: 'Os quadros variaram bastante', detail: '', evidence: [], limits: [], confidence: 76 }] });
  t.cortex.observeSession(payloadOf(stutter));
  await t.cortex.tick();
  const list = t.cortex.list({ limit: 10 });
  assert.equal(list.length, 1);
  assert.equal(list[0].symptom, 'travadas');
});

test('sala Sessões: lista TODAS as sessões da memória em páginas (cursor), sem repetir e sem ler tudo de uma vez', () => {
  const t = setup();
  for (let i = 0; i < 25; i += 1) t.cortex.observeSession(payloadOf(sessionRecord(i)));
  const limits = [];
  const original = t.memory.events;
  t.memory.events = (opts) => { limits.push(opts && opts.limit); return original(opts); };
  const seen = [];
  let page = t.cortex.sessionsPage({ limit: 10 });
  assert.equal(page.total, 25);
  for (let n = 0; n < 10 && page.items.length; n += 1) {
    seen.push(...page.items.map((s) => s.id));
    if (!page.next) break;
    page = t.cortex.sessionsPage({ limit: 10, before: page.next });
  }
  t.memory.events = original;
  assert.equal(seen.length, 25, 'todas');
  assert.equal(new Set(seen).size, 25, 'sem repetir');
  assert.equal(seen[0], 's-0', 'a mais recente primeiro');
  assert.ok(limits.every((l) => l <= 60), `cada leitura tem limite pequeno: ${limits}`);
  const card = t.cortex.sessionsPage({ limit: 1 }).items[0];
  assert.equal(card.game, 'Aurora Drift');
  assert.equal(card.fpsAvg, 92);
  assert.equal(card.durationS, 2400);
  assert.equal(card.conclusion, 'A placa de vídeo ficou no limite.');
  const asked = [];
  t.memory.events = (opts) => { asked.push(opts && opts.limit); return original(opts); };
  assert.equal(t.cortex.sessionsPage({ limit: 500 }).items.length, 25);
  t.memory.events = original;
  assert.ok(asked.every((l) => l <= 60), `pedir 500 lê no máximo 50 (+ folga): ${asked}`);
});

test('relatório de uma sessão: resumo da memória e a linha do tempo da câmera; depois da poda da câmera, o resumo continua', () => {
  const clock = { t: T0 };
  const t = setup({ clock });
  t.cortex.observeSession(payloadOf(sessionRecord(0)));
  const full = t.cortex.sessionGet('s-0');
  assert.equal(full.resumo.game, 'Aurora Drift');
  assert.equal(full.timeline.length, 480);
  assert.equal(full.fpsSeries.length, 2000);
  assert.equal(full.serieGone, false);
  clock.t = T0 + 8 * DAY;
  t.memory.camera.prune();
  const later = t.cortex.sessionGet('s-0');
  assert.equal(later.resumo.report.fps.avgFps, 92, 'o resumo nunca sai');
  assert.deepEqual(later.timeline, []);
  assert.equal(later.serieGone, true);
  assert.equal(t.cortex.sessionGet('nao-existe'), null);
});

test('migração única das sessões locais: idempotente, completa a sessão antiga do Cortex e não abre investigação de sessão velha', async () => {
  const t = setup();
  // Uma sessão que o Cortex já tinha (formato antigo: só o resumo curto) e que também está no armazenamento local.
  t.memory.addEvent({ kind: 'sessao', at: T0 - DAY, data: { id: 's-1', from: T0 - DAY - 40 * MIN, to: T0 - DAY, name: null, verdict: 'gpu', findings: [], fps: { avg: 90, p1Low: 60 } } });
  t.memory.setMeta('cortex.ultima-anomalia', JSON.stringify({ id: 0, at: 0 }));
  const local = [sessionRecord(0, { verdict: 'cpu-thread', game: null }), sessionRecord(1), sessionRecord(2, { verdict: 'memoria', game: null })];
  const first = t.cortex.migrateSessions(local);
  assert.deepEqual(first, { ok: true, migrated: 3 });
  assert.equal(t.memory.events({ kind: 'sessao' }).length, 3, 'a antiga não foi duplicada');
  assert.equal(t.memory.events({ kind: 'sessao-resumo' }).length, 1, 'a antiga ganhou o resumo completo');
  const again = t.cortex.migrateSessions(local);
  assert.deepEqual(again, { ok: true, migrated: 0 });
  assert.equal(t.memory.events({ kind: 'sessao' }).length, 3, 'rodar duas vezes não duplica');
  const page = t.cortex.sessionsPage({ limit: 10 });
  assert.deepEqual(page.items.map((s) => s.id), ['s-0', 's-1', 's-2']);
  assert.ok(page.items.every((s) => s.hasResumo), 'todas com o resumo completo');
  assert.ok(page.items.every((s) => s.conclusion), 'a antiga mostra a conclusão do resumo migrado');
  assert.equal(t.cortex.sessionGet('s-1').timeline.length, 480, 'a linha do tempo migrada vai para a câmera');
  // Sessões velhas (cpu-thread e memória fora de jogo) não viram investigação agora.
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0);
  // Lixo não entra (e não quebra a migração).
  const t2 = setup();
  assert.deepEqual(t2.cortex.migrateSessions([null, 7, { id: '' }, { id: 'x', report: null }, sessionRecord(9)]), { ok: true, migrated: 1 });
  assert.deepEqual(t2.cortex.migrateSessions('nada'), { ok: true, migrated: 0 });
});

test('migração que falha no meio não grava nada nem marca como feita (a tela tenta de novo e o local fica intacto)', () => {
  const t = setup();
  const original = t.memory.addEvent;
  let n = 0;
  t.memory.addEvent = (e) => { n += 1; return n === 2 ? -1 : original(e); };
  const local = [sessionRecord(0), sessionRecord(1), sessionRecord(2)];
  const copy = JSON.stringify(local);
  assert.deepEqual(t.cortex.migrateSessions(local), { ok: false, migrated: 0 });
  t.memory.addEvent = original;
  assert.equal(t.memory.events({ kind: 'sessao' }).length, 0, 'nada ficou pela metade');
  assert.equal(t.memory.getMeta('cortex.sessoes.migradas'), null);
  assert.equal(JSON.stringify(local), copy, 'a lista local não é mexida');
  assert.deepEqual(t.cortex.migrateSessions(local), { ok: true, migrated: 3 }, 'a próxima tentativa completa');
});

test('a sala Sessões lê da memória (páginas, relatório e migração única) e não tem botão de apagar', () => {
  const src = read('src/view-sessions.js');
  assert.match(src, /bridge\.cortexSessionsPage\(/);
  assert.match(src, /bridge\.cortexSessionGet\(/);
  assert.match(src, /bridge\.cortexMigrateSessions\(/);
  assert.match(src, /MIGRATED_KEY = 'nexo-sessoes-migradas-v1'/);
  assert.match(src, /bridge\?\.cortexSession\?\.\(\{ id: finished\.id, summary: \{[^}]*\}, record, samples: finished\.samples \}\)/, 'a sessão nova vai inteira (resumo + séries)');
  assert.doesNotMatch(src, /sess-clear|label: 'Excluir'|Apagar todas/);
  const html = read('index.html');
  assert.doesNotMatch(html, /id="sess-clear"/);
  assert.match(html, /id="sess-more"/);
  assert.match(html, /id="sess-count"/);
  const main = read('main.cjs');
  assert.match(main, /registerIpcHandler\('cortex:sessions-page', async \(_event, options\) => cortex\.sessionsPage\(/);
  assert.match(main, /registerIpcHandler\('cortex:session-get', async \(_event, id\) => cortex\.sessionGet\(String\(id \|\| ''\)\.slice\(0, 80\)\)\)/);
  assert.match(main, /registerIpcHandler\('cortex:migrate-sessions', async \(_event, list\) => cortex\.migrateSessions\(/);
  const preload = read('preload.cjs');
  for (const name of ['cortexSessionsPage', 'cortexSessionGet', 'cortexMigrateSessions']) assert.match(preload, new RegExp(`${name}: `));
});

/* ======================= Laboratório ======================= */

const Lab = require('../src/lab.js');
const { joined } = require('./helpers/fontes.cjs');
const ev = (n, mean, extra = {}) => ({ n, mean, wins: mean > 0 ? n : 0, losses: mean < 0 ? n : 0, guards: 0, lastAt: T0, lastVerdict: mean > 0 ? 'melhorou' : 'piorou', ...extra });
function labResult({ status = 'completed', evidence = {}, tabu = [], arms = null, startedAt = T0 - 10 * MIN, combination = null, restoreFailed = false, adopted = null } = {}) {
  return { status, reason: status === 'aborted' ? 'O processador chegou a 90 °C.' : null, startedAt, endedAt: startedAt + 9 * MIN, autonomy: 'assistido', goal: 'jogos', restoreFailed, adopted,
    arms: arms || [{ key: 'minstate=100', knob: 'minstate', value: 100, label: 'Estado mínimo', verdict: 'melhorou', compositeDelta: 4.2, results: { burst: { verdict: 'melhorou', confidence: 'alta', deltaPct: 4.2, noisePct: 1 } } }],
    combos: [], combination, evidence, tabu, log: [] };
}

test('memória do laboratório: delta só do que mudou, dobra na ordem, recomeço zera e o migrado é a base', () => {
  const before = { evidence: { 'minstate=100': ev(2, 3), 'perfepp=20': ev(1, -1) }, tabu: ['boostmode=2'] };
  const after = { evidence: { 'minstate=100': ev(3, 3.5), 'perfepp=20': ev(1, -1), 'idledisable=1': ev(1, 2) }, tabu: ['boostmode=2', 'mincores=100'] };
  const delta = Salas.labDelta(before, after);
  assert.deepEqual(Object.keys(delta.evidence).sort(), ['idledisable=1', 'minstate=100']);
  assert.deepEqual(delta.tabu, ['mincores=100']);
  assert.equal(Salas.labDelta(after, after), null, 'nada mudou: nada a gravar');
  const rec = (id, data) => ({ id, data });
  const folded = Salas.labFold([rec(5, { origem: 'pessoa', ...delta }), rec(2, { origem: 'migrada', evidence: before.evidence, tabu: before.tabu })]);
  assert.equal(folded.evidence['minstate=100'].n, 3, 'o delta vence a base migrada');
  assert.deepEqual(folded.tabu.sort(), ['boostmode=2', 'mincores=100']);
  const late = Salas.labFold([rec(5, { origem: 'pessoa', ...delta }), rec(9, { origem: 'migrada', evidence: before.evidence, tabu: before.tabu })]);
  assert.equal(late.evidence['minstate=100'].n, 3, 'a base migrada nunca passa por cima do que veio depois');
  const restarted = Salas.labFold([rec(2, { origem: 'migrada', evidence: before.evidence, tabu: before.tabu }), rec(5, { origem: 'pessoa', ...delta }), rec(7, { recomeco: true }), rec(8, { origem: 'pessoa', evidence: { 'perfepp=20': ev(1, 1) }, tabu: [] })]);
  assert.deepEqual(Object.keys(restarted.evidence), ['perfepp=20']);
  assert.deepEqual(restarted.tabu, []);
  assert.equal(Salas.labHeadline(labResult({ combination: { verdict: 'melhorou', compositeDelta: 3.2 } })), 'Ganho real confirmado: +3,2%');
  assert.equal(Salas.labHeadline(labResult({ status: 'cancelled' })), 'Cancelado por você; tudo voltou ao original');
  assert.equal(Salas.labHeadline(labResult({ restoreFailed: true })), 'Não consegui voltar ao plano original');
});

test('rodada do laboratório: o que ele aprendeu entra na memória (só acréscimo) e vira prova experimental no mapa, com o efeito medido', async () => {
  const t = setup();
  assert.deepEqual(t.cortex.migrateLab({}), { ok: true, migrated: 0 }); // correção I-1: a memória do lab só vale depois da migração
  const start = t.cortex.labMemory();
  assert.deepEqual(start.evidence, {});
  const result = labResult({ evidence: { 'minstate=100': ev(1, 4.2) }, tabu: ['boostmode=2'] });
  assert.equal(t.cortex.labRemember(start, result, 'pessoa'), true);
  const mem = t.cortex.labMemory();
  assert.equal(mem.evidence['minstate=100'].mean, 4.2);
  assert.deepEqual(mem.tabu, ['boostmode=2']);
  assert.equal(mem.runs.length, 1);
  assert.equal(mem.runs[0].headline, 'Houve sinal de ganho, mas a confirmação não sustentou');
  assert.equal(mem.runs[0].origem, 'pessoa');
  assert.equal(mem.totalRuns, 1);
  const rel = t.memory.list('relacao', { limit: 50 }).map((r) => r.data);
  const proof = rel.find((r) => r.edgeId === 'ajuste:minstate>bench:burst');
  assert.equal(proof.kind, 'experimento-a-favor', 'prova experimental (a que leva a "apoiada")');
  assert.equal(proof.value, 100);
  assert.equal(proof.deltaPct, 4.2);
  assert.equal(proof.origem, 'laboratorio');
  assert.equal(t.memory.events({ kind: 'lab' }).length, 1);
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 10 }).length, 0, 'resultado do lab não abre investigação');
  // Sessão cancelada: o aprendizado (bloqueios por guarda) fica; prova do mapa não (só sessão concluída prova).
  const cancelled = labResult({ status: 'cancelled', evidence: { ...mem.evidence, 'perfepp=20': ev(1, 0, { guards: 1 }) }, tabu: [...mem.tabu, 'perfepp=20'] });
  t.cortex.labRemember(mem, cancelled, 'pessoa');
  assert.ok(t.cortex.labMemory().tabu.includes('perfepp=20'));
  assert.equal(t.memory.list('relacao', { limit: 50 }).length, rel.length, 'cancelada não prova nada');
  // Do otimizador: aprende, mas não vira rodada da sala (como antes).
  t.cortex.labRemember(t.cortex.labMemory(), labResult({ evidence: { ...t.cortex.labMemory().evidence, 'idledisable=1': ev(1, 1) } }), 'otimizador');
  assert.ok(t.cortex.labMemory().evidence['idledisable=1']);
  assert.equal(t.cortex.labMemory().runs.length, 2);
});

test('migração única do laboratório (nexo-lab-v1): idempotente, as 15 rodadas entram e o motor passa a ler da memória', () => {
  const t = setup();
  const local = { evidence: { 'minstate=100': ev(3, 4), 'combo:minstate=100+perfepp=20': ev(1, 2), 'lixo=1': ev(1, 1) }, tabu: ['boostmode=2', 'nada'],
    runs: Array.from({ length: 15 }, (_, i) => ({ at: T0 - (i + 1) * DAY, headline: `Rodada ${i}`, verdict: i % 3 ? 'sem-diferenca' : 'melhorou', arms: 4, combos: 1, autonomy: 'assistido', adopted: false })) };
  assert.deepEqual(t.cortex.migrateLab(local), { ok: true, migrated: 15 });
  const mem = t.cortex.labMemory();
  assert.deepEqual(Object.keys(mem.evidence).sort(), ['combo:minstate=100+perfepp=20', 'minstate=100'], 'só o que o motor aceita (sanitizeMemory)');
  assert.deepEqual(mem.tabu, ['boostmode=2']);
  assert.equal(mem.runs.length, 15);
  assert.equal(mem.runs[0].headline, 'Rodada 0', 'a mais recente primeiro');
  assert.deepEqual(t.cortex.migrateLab(local), { ok: true, migrated: 0 });
  assert.equal(t.memory.list('rodada', { limit: 100 }).length, 15, 'rodar duas vezes não duplica');
  assert.equal(t.memory.list('laboratorio', { limit: 100 }).length, 1);
  const t2 = setup();
  const original = t2.memory.record;
  let n = 0;
  t2.memory.record = (kind, opts) => { n += 1; return n === 5 ? -1 : original(kind, opts); };
  assert.deepEqual(t2.cortex.migrateLab(local), { ok: false, migrated: 0 });
  t2.memory.record = original;
  assert.equal(t2.memory.list('rodada', { limit: 100 }).length, 0, 'nada pela metade');
  assert.equal(t2.memory.getMeta('cortex.lab.migrado'), null);
  assert.deepEqual(t2.cortex.migrateLab(local), { ok: true, migrated: 15 });
});

test('recomeçar o laboratório do zero: o motor esquece, a memória não apaga nada', () => {
  const t = setup();
  t.cortex.migrateLab({});
  t.cortex.labRemember(t.cortex.labMemory(), labResult({ evidence: { 'minstate=100': ev(1, 4.2) }, tabu: ['boostmode=2'] }), 'pessoa');
  const before = t.memory.list('laboratorio', { limit: 100 }).length + t.memory.list('rodada', { limit: 100 }).length;
  assert.equal(t.cortex.labRestart(), true);
  const mem = t.cortex.labMemory();
  assert.deepEqual(mem.evidence, {});
  assert.deepEqual(mem.tabu, []);
  assert.equal(mem.runs.length, 2, 'a rodada continua no histórico e o recomeço aparece nele');
  assert.equal(mem.runs[0].recomeco, true);
  assert.equal(t.memory.list('laboratorio', { limit: 100 }).length + t.memory.list('rodada', { limit: 100 }).length, before + 1, 'só acréscimo');
});

test('o laboratório da pessoa e o do otimizador leem e gravam na memória do Cortex; a sala não apaga nada', () => {
  const main = read('main.cjs');
  // Correção I-1: labForRun migra antes e, sem migração, usa a cópia local (o teste novo confere o texto exato).
  assert.match(main, /cortex\.labForRun\(/);
  assert.equal((main.match(/cortex\.labRemember\(memory, /g) || []).length, 2, 'lab:run e opt:run');
  assert.match(main, /registerIpcHandler\('cortex:lab-memory', async \(\) => cortex\.labMemory\(\)\)/);
  assert.match(main, /registerIpcHandler\('cortex:migrate-lab', async \(_event, local\) => cortex\.migrateLab\(/);
  assert.match(main, /registerIpcHandler\('cortex:lab-restart', async \(\) => \(\{ ok: cortex\.labRestart\(\) \}\)\)/);
  const preload = read('preload.cjs');
  for (const name of ['cortexLabMemory', 'cortexMigrateLab', 'cortexLabRestart']) assert.match(preload, new RegExp(`${name}: `));
  const src = read('src/view-lab.js');
  assert.match(src, /bridge\.cortexLabMemory\(\)/);
  assert.match(src, /bridge\.cortexMigrateLab\(/);
  assert.match(src, /bridge\.cortexLabRestart\(\)/);
  assert.doesNotMatch(src, /function feedCortexLab/, 'o processo principal grava o resultado (sem duplicar pela tela)');
  assert.doesNotMatch(src, /saveMemory\(\{ evidence: \{\}, tabu: \[\], runs: \[\] \}\)/, 'recomeçar não apaga nada');
  assert.match(read('index.html'), /id="lab-forget" type="button">Recomeçar do zero</);
  assert.ok(require('../src/cortex/memory.cjs').KINDS.includes('laboratorio') && require('../src/cortex/memory.cjs').KINDS.includes('rodada'));
});

/* ======================= Saúde ======================= */

const H = (skill, target, at, extra = {}) => ({ at, data: { skill, target, origem: 'cortex', ok: true, ...extra } });

test('cadência da saúde: otimizar unidade no máximo 1x por semana e só se o Windows não fez; SFC 1x por mês ou com sinal', () => {
  const due = (opts) => Salas.healthDue({ now: T0, history: [], windowsLast: {}, deep: null, ...opts });
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C' }).due, true, 'nunca feito');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', windowsLast: { C: T0 - 2 * DAY } }).due, false, 'o Windows fez há 2 dias');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 3 * DAY)] }).due, false);
  assert.equal(due({ skill: 'otimizar-unidade', target: 'D', history: [H('otimizar-unidade', 'C', T0 - 3 * DAY)] }).due, true, 'por unidade');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 8 * DAY)], windowsLast: { C: T0 - 9 * DAY } }).due, true);
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 2 * DAY, { ok: false, declined: true })] }).due, false, 'recusou: espera uma semana');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 4 * DAY, { ok: false, cortada: true })] }).due, true, 'cortada não conta como feita (depois da espera de 3 dias)');
  assert.equal(due({ skill: 'sfc' }).due, true);
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 10 * DAY)] }).due, false);
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 31 * DAY)] }).due, true);
  const crash = { at: T0 - 2 * DAY, data: { findings: [{ id: 'crashes', severity: 'alta' }] } };
  const withSignal = due({ skill: 'sfc', history: [H('sfc', null, T0 - 10 * DAY)], deep: crash });
  assert.equal(withSignal.due, true, 'sinal: a verificação completa viu travamentos depois do último SFC');
  assert.match(withSignal.why, /programas que fecharam sozinhos|erros/);
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 3 * DAY)], deep: crash }).due, false, 'com sinal, ainda no máximo 1x por semana');
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 10 * DAY)], deep: { at: T0 - 20 * DAY, data: { findings: [{ id: 'crashes', severity: 'alta' }] } } }).due, false, 'sinal de antes do último SFC não vale');
  assert.deepEqual(Salas.defragLast([{ t: T0 - DAY, m: 'O otimizador de armazenamento concluiu o recorte em Windows (C:)' }, { t: T0 - 3 * DAY, m: 'The storage optimizer successfully completed retrim on Jogos (D:)' }, { t: T0 - 5 * DAY, m: 'x (C:)' }, { t: 'x', m: '(E:)' }]), { C: T0 - DAY, D: T0 - 3 * DAY });
  const utf16 = Buffer.from('Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.\r\n', 'utf16le');
  assert.match(Salas.toolText(utf16), /não encontrou nenhuma violação/);
  assert.ok(Salas.toolText(Buffer.from('x\n'.repeat(500) + 'fim')).length <= 400);
});

/** Saúde falsa: unidades, o que o Windows fez, se dá para elevar sem perguntar e a execução (que pode ser cortada). */
function healthEnv(env, { silent = true, drives = [{ letter: 'C', media: 'SSD' }], windowsLast = {}, platform = 'win32' } = {}) {
  env.health = { runs: [], cancels: 0, hold: null, result: { ok: true, code: 0, resumo: 'concluído' } };
  return {
    health: {
      platform,
      drives: async () => drives,
      windowsLast: async () => windowsLast,
      canElevateSilently: async () => silent,
      run: async (skill, target) => {
        env.health.runs.push([skill, target]);
        if (env.health.hold) await env.health.hold;
        return env.health.result;
      },
      cancel: () => { env.health.cancels += 1; if (env.health.release) env.health.release(); },
      verifyStopped: async () => true // o Windows parou mesmo (o caso contrário está no teste da correção I-2)
    },
    watchMs: 5
  };
}
async function deepTicks(t, n = 4) { for (let i = 0; i < n; i += 1) await t.cortex.tick(); }
/** Espera a condição (sem tempo fixo: olha de novo a cada volta do laço de eventos, com um teto de voltas). */
async function until(cond, max = 2000) { for (let i = 0; i < max && !cond(); i += 1) await new Promise((r) => setTimeout(r, 1)); return cond(); }
/** O trabalho de uma vez por dia (correlações e cópia de segurança) já feito hoje: o tique vai direto ao que interessa. */
function dailyDone(t) { const d = new Date(t.clock.t); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; t.memory.setMeta('cortex.correlacoes', day); t.memory.setMeta('cortex.manutencao', day); }

test('Saúde sozinha: no profundo, com tudo livre, otimiza a unidade e faz o SFC (um por tique), grava na memória sem contar como teste', async () => {
  const t = setup({ extra: (env) => healthEnv(env) });
  await t.cortex.tick();
  assert.equal(t.env.health.runs.length, 0, 'no ritmo leve, nada');
  await goDeep(t);
  await deepTicks(t, 4);
  assert.deepEqual(t.env.health.runs, [['otimizar-unidade', 'C'], ['sfc', null]]);
  const evs = t.memory.events({ kind: 'manutencao' });
  assert.equal(evs.length, 2);
  assert.equal(evs[0].data.origem, 'cortex');
  assert.equal(evs[0].data.ok, true);
  assert.equal(evs[0].data.resumo, 'concluído');
  assert.equal(t.cortex.stats().testesHoje, 0, 'manutenção não conta como teste');
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.saude && e.payload.saude.skill === 'sfc'), 'avisa a tela (Diário e Atividade)');
  await deepTicks(t, 3);
  assert.equal(t.env.health.runs.length, 2, 'cadência: não repete');
  const view = await t.cortex.healthView();
  assert.equal(view.items.length, 2);
  assert.ok(view.next.some((n) => n.skill === 'sfc' && n.at > T0 + 20 * DAY), 'o próximo SFC só daqui a um mês');
});

test('Saúde: respeita jogo, bateria, calor, ocupação e "só observar", sem teto diário de testes', async () => {
  const cases = [
    ['jogo', async (t) => { t.env.game = true; t.clock.t += 31000; await t.cortex.checkRhythm(); assert.equal(t.cortex.rhythm().state, 'leve'); }],
    ['bateria', async (t) => { t.env.battery = true; }],
    ['quente', async (t) => { t.env.tempC = 85; }],
    ['ocupado', async (t) => { t.env.busy = true; }]
  ];
  for (const [name, block] of cases) {
    const t = setup({ extra: (env) => healthEnv(env) });
    await goDeep(t);
    await block(t);
    await deepTicks(t, 3);
    assert.equal(t.env.health.runs.length, 0, name);
  }
  const obs = setup({ permission: 'observar', extra: (env) => healthEnv(env) });
  await goDeep(obs);
  await deepTicks(obs, 3);
  assert.equal(obs.env.health.runs.length, 0, 'só observar não roda');
  assert.equal(obs.cortex.toolAsk(), null, 'nem pede');
  const unlimited = setup({ extra: (env) => healthEnv(env) });
  unlimited.memory.setMeta('cortex.testes', JSON.stringify({ dia: `${new Date(T0).getFullYear()}-${String(new Date(T0).getMonth() + 1).padStart(2, '0')}-${String(new Date(T0).getDate()).padStart(2, '0')}`, n: 3 }));
  await goDeep(unlimited);
  await deepTicks(unlimited, 3);
  assert.equal(unlimited.env.health.runs.length, 2, 'a contagem diária não bloqueia os testes');
});

test('Saúde com administrador: sem elevar em silêncio, nem o "sozinho" dispara o UAC; vira um cartão e a pessoa faz na hora', async () => {
  const t = setup({ extra: (env) => healthEnv(env, { silent: false }) });
  await goDeep(t);
  await deepTicks(t, 3);
  assert.equal(t.env.health.runs.length, 0, 'nunca roda sozinho com UAC');
  const ask = t.cortex.toolAsk();
  assert.equal(ask.action.type, 'manutencao');
  assert.equal(ask.action.needsAdmin, true);
  assert.match(ask.text, /permissão de administrador/);
  const answer = t.cortex.answerTool(ask.id, true);
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.runNow, { skill: 'otimizar-unidade', target: 'C' }, 'a tela roda agora, com a pessoa na frente');
  t.cortex.observeHealth({ skill: 'otimizar-unidade', target: 'C', ok: true, code: 0 }, 'pessoa');
  await deepTicks(t, 3);
  assert.equal(t.env.health.runs.length, 0);
  const evs = t.memory.events({ kind: 'manutencao' });
  assert.equal(evs.length, 1);
  assert.equal(evs[0].data.origem, 'pessoa');
  assert.equal(t.cortex.stats().ativosHoje, 0, 'o que a pessoa faz não gasta o orçamento do Cortex');
  assert.equal((await t.cortex.healthView()).items[0].skill, 'otimizar-unidade');
});

test('Saúde com "pedir": pede num cartão; depois do sim (e com elevação silenciosa), roda no próximo profundo e gasta a autorização', async () => {
  const t = setup({ permission: 'pedir', extra: (env) => healthEnv(env, { drives: [] }) });
  await goDeep(t);
  await deepTicks(t, 2);
  assert.equal(t.env.health.runs.length, 0);
  const ask = t.cortex.toolAsk();
  assert.equal(ask.action.target, 'sfc:');
  const answer = t.cortex.answerTool(ask.id, true);
  assert.equal(answer.runNow, undefined, 'sem UAC: o Cortex faz quando o PC estiver parado');
  await deepTicks(t, 2);
  assert.deepEqual(t.env.health.runs, [['sfc', null]]);
});

test('Saúde: a pessoa voltando (ou a bateria) corta na hora; o corte não gasta o orçamento e fica narrado', async () => {
  const t = setup({ extra: (env) => healthEnv(env, { drives: [] }) });
  await goDeep(t);
  let release;
  t.env.health.hold = new Promise((resolve) => { release = resolve; });
  t.env.health.release = () => { t.env.health.result = { ok: false, code: null, cortada: true }; release(); };
  dailyDone(t);
  const ticking = t.cortex.tick();
  assert.ok(await until(() => t.env.health.runs.length > 0), 'a manutenção começou');
  assert.equal(t.cortex.rhythm().testando, 'saude');
  t.env.idle = 0;
  await t.cortex.checkRhythm();
  await ticking;
  assert.equal(t.env.health.cancels, 1);
  assert.equal(t.memory.events({ kind: 'manutencao' }).length, 0, 'a conferência espera o PC parado de novo');
  t.clock.t += 11 * MIN;
  await goDeep(t);
  await t.cortex.tick();
  assert.ok(await until(() => t.memory.events({ kind: 'manutencao' }).length > 0), 'a conferência (no ritmo profundo) gravou');
  const ev = t.memory.events({ kind: 'manutencao' })[0];
  assert.equal(ev.data.cortada, true);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  assert.ok(t.memory.list('pensamento', { limit: 10 }).some((r) => r.data.step && r.data.step.type === 'pausa' && r.data.step.instrumento === 'saude'));
  // Na bateria no meio: a vigia corta.
  const b = setup({ extra: (env) => healthEnv(env, { drives: [] }) });
  await goDeep(b);
  let rel;
  b.env.health.hold = new Promise((resolve) => { rel = resolve; });
  b.env.health.release = () => { b.env.health.result = { ok: false, cortada: true }; rel(); };
  dailyDone(b);
  const tk = b.cortex.tick();
  assert.ok(await until(() => b.env.health.runs.length > 0));
  b.env.battery = true;
  await tk;
  assert.equal(b.env.health.cancels, 1, 'a vigia viu a bateria');
});

test('a sala Saúde e o processo principal: a pessoa corta o Cortex, o resultado entra na memória, e a sala mostra o que o Cortex cuidou', () => {
  const main = read('main.cjs');
  assert.match(main, /registerIpcHandler\('drives:optimize', async \(_event, driveLetter\) => \{\s*await yieldCortex\(\);/);
  assert.match(main, /registerIpcHandler\('system:repair', async \(\) => \{\s*await yieldCortex\(\);/);
  assert.equal((main.match(/cortex\.observeHealth\(/g) || []).length >= 2, true);
  assert.match(main, /health: cortexHealth,/);
  assert.match(main, /registerIpcHandler\('cortex:health', async \(\) => cortex\.healthView\(\)\)/);
  assert.match(read('electron/cortex-host.cjs'), /healthRunning = \(\) => false/);
  assert.match(read('preload.cjs'), /cortexHealth: \(\) => call\('cortex:health'\)/);
  const maint = read('src/view-maintenance.js');
  assert.match(maint, /Nexo\.health = \{ runSfc: \(opts\) => runRepair\(opts\), optimizeDrive: \(letter, opts\) => optimizeDrive\(letter, opts\) \}/);
  const page = joined('src/view-cortex.js');
  assert.match(page, /result\?\.runNow/);
  assert.match(page, /Nexo\.health\?\.runSfc/);
  assert.match(page, /payload\?\.saude/);
  assert.match(read('index.html'), /id="cx-health"/);
  assert.match(read('src/cortex/cortex.cjs'), /kind: 'manutencao'/);
});

test('privacidade (PT e EN): o que a memória passa a guardar das sessões, do laboratório e da saúde, e o que o Cortex roda sozinho em cada modo', () => {
  const pt = read('PRIVACIDADE.md');
  const en = read('PRIVACY.md');
  for (const re of [/\*\*Sessões:\*\* o resumo de cada sessão gravada/, /câmera/, /\*\*Laboratório:\*\* a evidência de cada ajuste/, /Recomeçar do zero/, /\*\*Saúde:\*\* cada otimização de unidade e cada verificação dos arquivos do sistema/,
    /Não roda nem pede manutenção/, /cada manutenção \(otimizar unidade, SFC\) esperam o seu OK/, /nunca abre a janela de permissão do Windows \(UAC\) com você longe/, /cópias locais das sessões/]) assert.match(pt, re);
  for (const re of [/\*\*Sessions:\*\* the summary of each recorded session/, /camera/, /\*\*Lab:\*\* the evidence of each tested setting/, /Start over/, /\*\*Health:\*\* each drive optimization and each system file check/,
    /neither runs nor asks for maintenance/, /each maintenance task \(drive optimization, SFC\) wait for your OK/, /never opens the Windows permission prompt \(UAC\) while you are away/, /local copies of the sessions/]) assert.match(en, re);
  assert.match(read('src/view-settings.js'), /cópias locais das sessões de observação e do laboratório/);
});
