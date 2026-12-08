'use strict';
/*
 * Teste de desempenho que sempre termina (electron/bench-worker.cjs): o worker que sai sem mandar resultado (falta de
 * memória, morto pelo sistema) ou que não responde mais não pode deixar o teste preso para sempre ("Já existe um teste
 * em andamento"). Workers falsos (EventEmitter); nada de tempo fixo além do vigia curto de propósito.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { workerResult, runWorkers } = require('../electron/bench-worker.cjs');

function fakeWorker() {
  const w = new EventEmitter();
  w.terminated = 0;
  w.terminate = () => { w.terminated += 1; setImmediate(() => w.emit('exit', 1)); return Promise.resolve(1); };
  return w;
}

test('resultado normal: a primeira mensagem resolve e o vigia é desligado', async () => {
  const w = fakeWorker();
  const p = workerResult(w, { state: { cancelled: false }, watchdogMs: 60000 });
  setImmediate(() => w.emit('message', { iterations: 10, seconds: 1 }));
  assert.deepEqual(await p, { iterations: 10, seconds: 1 });
});

test('worker que sai sem resultado (código diferente de 0 ou 0 sem mensagem): o teste falha em vez de ficar preso', async () => {
  for (const code of [1, 0, 134]) {
    const w = fakeWorker();
    const p = workerResult(w, { state: { cancelled: false }, watchdogMs: 60000 });
    setImmediate(() => w.emit('exit', code));
    await assert.rejects(p, (e) => e.benchFailed === true && /parou sem resultado/.test(e.message));
  }
});

test('worker que não responde mais: o vigia encerra o worker e o teste falha', async () => {
  const w = fakeWorker();
  await assert.rejects(workerResult(w, { state: { cancelled: false }, watchdogMs: 5 }), (e) => e.benchFailed === true && /não respondeu/.test(e.message));
  assert.ok(w.terminated >= 1);
});

test('cancelado: a saída vira "Teste cancelado." (não é falha)', async () => {
  const state = { cancelled: false };
  const w = fakeWorker();
  const p = workerResult(w, { state, watchdogMs: 60000 });
  state.cancelled = true;
  setImmediate(() => w.emit('exit', 1));
  await assert.rejects(p, (e) => !e.benchFailed && e.message === 'Teste cancelado.');
});

test('vários workers: um que morre faz o teste inteiro falhar, e todos entram em state.workers para serem encerrados', async () => {
  const state = { workers: [], cancelled: false };
  const made = [];
  const p = runWorkers(state, 3, () => { const w = fakeWorker(); made.push(w); return w; }, { watchdogMs: 60000 });
  setImmediate(() => { made[0].emit('message', { iterations: 1, seconds: 1 }); made[1].emit('exit', 1); });
  await assert.rejects(p, (e) => e.benchFailed === true);
  assert.equal(state.workers.length, 3);
  for (const w of state.workers) w.terminate(); // como o finally do runCpuBench: o que sobrou sai e o vigia desliga
});

test('o teste de disco apaga o arquivo de sonda ao terminar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-disk-bench-'));
  const file = path.join(dir, 'disk-probe.bin');
  try {
    const worker = new Worker(path.join(__dirname, '../electron/workers/disk.cjs'), { workerData: { file, ms: 100 } });
    let result = null;
    await new Promise((resolve, reject) => {
      worker.on('message', (value) => { result = value; });
      worker.once('error', reject);
      worker.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`worker saiu com ${code}`)));
    });
    assert.ok(result && result.samples > 0);
    assert.equal(fs.existsSync(file), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('main.cjs: o teste de processador e os do laboratório usam o worker que sempre termina, e o dono sai no finally', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  const cpu = main.slice(main.indexOf('async function runCpuBench('), main.indexOf("registerIpcHandler('bench:cpu'"));
  assert.match(cpu, /runWorkers\(state, threads,/);
  assert.match(cpu, /finally \{\s*activeBench = null;/);
  assert.match(cpu, /benchFailed/, 'falha vai para o registro');
  const lab = main.slice(main.indexOf('function runWorker('), main.indexOf('function runWorker(') + 400);
  assert.match(lab, /workerResult\(worker, \{ state, watchdogMs:/);
});

test('r3-3: teste de latência com o "waker" falhando: a falha do "sleeper" encerrado não sobra sem tratamento', async () => {
  const { latencyPair } = require('../electron/bench-worker.cjs');
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    let failSleeper = null;
    const sleeper = () => new Promise((_resolve, reject) => { failSleeper = () => reject(Object.assign(new Error('O teste de desempenho parou sem resultado (código 1).'), { benchFailed: true })); });
    await assert.rejects(latencyPair(sleeper, async () => { throw new Error('waker falhou'); }), /waker falhou/);
    failSleeper(); // o finally do runLabBench encerra o sleeper, que rejeita depois
    await new Promise((resolve) => { setImmediate(() => setImmediate(resolve)); });
    assert.deepEqual(unhandled, []);
    // Caminho normal: devolve o resultado do waker depois do sleeper terminar.
    assert.deepEqual(await latencyPair(async () => ({ ok: true }), async () => ({ p50: 1, p90: 2 })), { p50: 1, p90: 2 });
  } finally { process.off('unhandledRejection', onUnhandled); }
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), /const waker = await latencyPair\(\(\) => runWorker\(LATENCY_WORKER, \{ role: 'sleeper'/);
});
