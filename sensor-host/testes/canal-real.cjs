/*
 * O canal leve dos sensores num Windows de verdade: node sensor-host/testes/canal-real.cjs, depois de npm run build:sensors.
 * A segunda leitura tem que vir só com os números, dos mesmos sensores, e bem menor que a primeira.
 */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createCanal } = require('../../electron/sensor-canal.cjs');

const exe = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const nomes = (l) => l.devices.flatMap((d) => d.sensors.map((s) => `${d.path}/${s.type}/${s.name}`));

async function principal() {
  const filho = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const canal = createCanal();
  let bytes = 0;
  let aoLer = null;
  const receber = canal.receptor((l) => aoLer(l));
  filho.stdout.on('data', (d) => { bytes += d.length; receber(d); });
  const ler = () => new Promise((resolve, reject) => {
    const prazo = setTimeout(() => reject(new Error('sem resposta em 60 s')), 60000);
    bytes = 0;
    aoLer = (l) => { clearTimeout(prazo); resolve({ leitura: l, bytes }); };
    filho.stdin.write(canal.pedido());
  });
  try {
    const inteira = await ler();
    assert.equal(inteira.leitura?.status, 'ready');
    assert.ok(inteira.leitura.mapa > 0);
    await new Promise((r) => { setTimeout(r, 1200); });
    const leve = await ler();
    assert.deepEqual(nomes(leve.leitura), nomes(inteira.leitura));
    assert.equal(leve.bytes, 16 + 12 * inteira.leitura.sensorCount, 'só os números');
    assert.ok(leve.bytes * 4 < inteira.bytes);
    assert.ok(Date.parse(leve.leitura.collectedAt) > Date.parse(inteira.leitura.collectedAt), 'é uma leitura nova');
    assert.ok(leve.leitura.devices.some((d) => d.sensors.some((s) => Number.isFinite(s.value))));
    console.log(`${inteira.leitura.sensorCount} sensores: ${inteira.bytes} bytes em JSON, ${leve.bytes} no canal leve`);
  } finally { filho.kill(); }
}
principal().catch((error) => { console.error(error); process.exitCode = 1; });
