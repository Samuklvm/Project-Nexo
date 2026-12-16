/*
 * 0.11.18 · fatia 18.1a — anel da Caixa-Preta em memória compartilhada (item 4), pgStreamer (item 5) e a Caixa-Preta
 * usando o anel novo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const Ring = require('../src/blackbox-ring.js');
const CaixaPreta = require('../src/cortex/caixapreta.js');
const { streamToFile, createPgStreamer, PEDACO_MAX } = require('../electron/runtime/pg-streamer.cjs');

test('anel: 1.311.232 bytes, 16.384 vagas de 80 B, em SharedArrayBuffer', () => {
  assert.equal(Ring.BYTES, 1311232);
  assert.equal(Ring.VAGAS * Ring.BYTES_VAGA + Ring.CABECALHO, Ring.BYTES);
  assert.equal(8 + Ring.CAMPOS_F32.length * 4, Ring.BYTES_VAGA);
  const anel = Ring.criar();
  assert.ok(anel.buffer instanceof SharedArrayBuffer);
  assert.equal(anel.buffer.byteLength, Ring.BYTES);
  assert.equal(anel.compartilhado, true);
  // sem SharedArrayBuffer cai no ArrayBuffer comum com a mesma interface
  const local = Ring.criar({ compartilhado: false });
  assert.ok(!(local.buffer instanceof SharedArrayBuffer));
});

test('anel: grava, dá a volta, copia do mais antigo ao mais novo e mediana', () => {
  const anel = Ring.criar({ compartilhado: false });
  const total = Ring.VAGAS + 100;
  for (let i = 0; i < total; i += 1) anel.push({ t: i * 1000, fps: i % 7, jogo: i % 2 === 0, cpu: i === 5 ? undefined : 50 });
  assert.equal(anel.size(), Ring.VAGAS);
  assert.equal(anel.gravadas(), total);
  const tudo = anel.copia();
  assert.equal(tudo.length, Ring.VAGAS);
  assert.equal(tudo[0].t, 100 * 1000); // as 100 primeiras saíram
  assert.equal(tudo.at(-1).t, (total - 1) * 1000);
  assert.equal(typeof tudo[0].jogo, 'boolean');
  assert.equal(anel.ultimo('fps'), (total - 1) % 7);
  const recentes = anel.copia({ desde: (total - 10) * 1000 });
  assert.equal(recentes.length, 10);
  assert.equal(anel.mediana('cpu', 60000, (total - 1) * 1000), 50);
  assert.ok(Number.isNaN(anel.mediana('gpu', 60000, (total - 1) * 1000)));
});

test('anel: gravar não aloca (heap estável em 200 mil amostras)', () => {
  const anel = Ring.criar();
  const amostra = { t: 0, fps: 144, worstMs: 9, cpu: 30, gpu: 90, jogo: true };
  for (let i = 0; i < 20000; i += 1) { amostra.t = i; anel.push(amostra); } // aquece o JIT
  if (global.gc) global.gc();
  const antes = process.memoryUsage().heapUsed;
  for (let i = 0; i < 200000; i += 1) { amostra.t = i; amostra.fps = 100 + (i % 40); anel.push(amostra); }
  const cresceu = process.memoryUsage().heapUsed - antes;
  assert.ok(cresceu < 2 * 1024 * 1024, `heap cresceu ${cresceu} bytes`);
});

test('anel: outra thread lê o mesmo bloco (seqlock + Atomics)', async () => {
  const anel = Ring.criar();
  for (let i = 0; i < 500; i += 1) anel.push({ t: i, fps: i });
  const codigo = `
    const { parentPort, workerData } = require('node:worker_threads');
    const Ring = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'blackbox-ring.js'))});
    const leitor = Ring.abrir(workerData);
    parentPort.postMessage({ size: leitor.size(), ultimo: leitor.ultimo('fps'), n: leitor.copia().length });
  `;
  const r = await new Promise((resolve, reject) => {
    const w = new Worker(codigo, { eval: true, workerData: anel.buffer });
    w.once('message', resolve);
    w.once('error', reject);
  });
  assert.deepEqual(r, { size: 500, ultimo: 499, n: 500 });
  assert.throws(() => Ring.abrir(new SharedArrayBuffer(10)), /bytes/);
});

test('Caixa-Preta roda sobre o anel compartilhado e o incidente sai igual', () => {
  let t = 1_000_000;
  const anel = Ring.criar();
  const cx = CaixaPreta.criarCaixaPreta({ now: () => t, anel });
  cx.sonda({ fg: { isGame: true }, cpu: [{ cpu: 30 }], gpu: [{ util: 90 }], sys: {} });
  for (let i = 0; i < 40; i += 1) { t += 1000; cx.fps({ fps: 140, worstMs: 9 }); }
  t += 1000;
  const inc = cx.fps({ fps: 140, worstMs: 400 });
  assert.equal(inc.motivo, 'travadinha');
  assert.ok(inc.amostras.length >= 40);
  assert.equal(anel.ultimo('worstMs'), 400);
});

test('pgStreamer: pedaços de no máximo 4 MiB, troca atômica e cancelamento sem meio arquivo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-pg-'));
  const alvo = path.join(dir, 'sub', 'anel.bin');
  const grande = new Uint8Array(PEDACO_MAX * 2 + 123).fill(7);
  const r = await streamToFile(alvo, grande);
  assert.deepEqual(r, { bytes: grande.length, pedacos: 3 });
  assert.equal(fs.statSync(alvo).size, grande.length);
  // pedacoMax acima de 4 MiB não passa de 4 MiB
  const r2 = await streamToFile(alvo, [new Uint8Array(10), new Uint8Array(PEDACO_MAX + 1)], { pedacoMax: PEDACO_MAX * 4 });
  assert.equal(r2.pedacos, 3);
  // cancelado no meio: o arquivo anterior fica intacto e nenhum .tmp sobra
  const ctl = new AbortController();
  const p = streamToFile(alvo, Array.from({ length: 8 }, () => new Uint8Array(1024 * 1024)), { signal: ctl.signal, pedacoMax: 1024 * 1024 });
  setImmediate(() => ctl.abort('teste'));
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(fs.statSync(alvo).size, PEDACO_MAX + 11);
  assert.deepEqual(fs.readdirSync(path.dirname(alvo)), ['anel.bin']);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('pgStreamer: gravação nova do mesmo arquivo cancela a anterior; erro vira { ok: false }', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-pg-'));
  const alvo = path.join(dir, 'x.bin');
  const g = createPgStreamer({ pedacoMax: 64 * 1024 });
  const primeira = g.gravar(alvo, new Uint8Array(4 * 1024 * 1024).fill(1));
  const segunda = g.gravar(alvo, new Uint8Array(100).fill(2));
  const [a, b] = await Promise.all([primeira, segunda]);
  assert.equal(a.ok, false);
  assert.equal(a.cancelada, true);
  assert.equal(b.ok, true);
  assert.equal(fs.readFileSync(alvo).length, 100);
  const ruim = await g.gravar(alvo, 42);
  assert.equal(ruim.ok, false);
  assert.equal(g.ativos(), 0);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
