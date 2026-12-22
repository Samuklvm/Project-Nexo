/*
 * O anel de sensores num Windows de verdade, dentro do Electron (é ele que tem a V8 Memory Cage), com o cliente do app:
 *   ELECTRON_RUN_AS_NODE=1 electron sensor-host/testes/anel-real.cjs
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createWinEvents } = require('../../electron/win-events-s1.cjs');
const { createShmReader } = require('../../electron/shm-reader.cjs');

const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const VOLTAS = 300000;

async function principal() {
  assert.ok(process.versions.electron, 'tem que rodar no Electron');
  const nativo = require(path.join(__dirname, '..', '..', 'native', 'shm', 'dist', 'nexo_shm.node'));
  const eventos = createWinEvents({ exe: path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe') });
  let alca = null;
  const espiao = { ...nativo, abrir: (nome) => { alca = nativo.abrir(nome); return alca; } };
  const anel = createShmReader({ eventos, carregar: () => espiao });

  const inicio = Date.now();
  const primeira = await anel.ler();
  console.log(`primeira leitura em ${Date.now() - inicio} ms:`, JSON.stringify(primeira));
  assert.ok(primeira, 'o anel não abriu');
  assert.ok(primeira.dpc !== null && primeira.cpu !== null, 'os contadores do processador não responderam');
  assert.ok(Array.isArray(primeira.zonas) || primeira.zonas === null);

  const ocupados = Array.from({ length: 2 }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore', env: process.env }));
  await espera(4000);
  const carregada = await anel.ler();
  ocupados.forEach((p) => p.kill());
  const minimo = (2 / require('node:os').cpus().length) * 100 * 0.6;
  console.log('com dois núcleos ocupados:', carregada.cpu, '%');
  assert.ok(carregada.cpu > minimo, `esperava mais de ${minimo}%`);
  assert.ok(carregada.t > primeira.t, 'a leitura tem que andar');

  // Cópias sem fim, com o coletor escrevendo por baixo: nenhuma quebrada, nenhuma queda, memória estável.
  const antes = process.memoryUsage();
  const comeco = process.hrtime.bigint();
  const guardadas = [];
  let boas = 0;
  for (let i = 0; i < VOLTAS; i += 1) {
    const copia = nativo.ler(alca);
    if (!copia) continue;
    boas += 1;
    if (i % 10000 === 0) guardadas.push(copia);
  }
  const micro = Number(process.hrtime.bigint() - comeco) / 1000 / VOLTAS;
  console.log(`${boas}/${VOLTAS} cópias, ${micro.toFixed(2)} µs cada; memória ${((process.memoryUsage().rss - antes.rss) / 1048576).toFixed(1)} MB a mais`);
  assert.equal(boas, VOLTAS);
  assert.equal(guardadas[0].byteLength, 320);

  anel.fechar();
  assert.equal(nativo.ler(alca), null, 'fechado não lê mais');
  assert.throws(() => nativo.ler({}), TypeError);
  assert.equal(nativo.abrir('Local\\NexoAnel-nao-existe'), null);
  const depois = await anel.ler();
  assert.ok(depois, 'reabre com outro nome');
  anel.fechar();
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
