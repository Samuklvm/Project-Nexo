/* 0.11.20, item 31: o canal leve dos sensores (electron/sensor-canal.cjs e sensor-host/CanalBinario.cs). */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCanal, curto } = require('../electron/sensor-canal.cjs');

const MAPA = 4042322160;
const sensor = (name, value) => ({ name, type: 'Temperature', value, min: value - 1, max: value + 1, unit: '°C', advanced: false });
const inteira = (extra = {}) => ({ status: 'ready', source: 'child', elevated: false, collectedAt: '2026-12-23T10:00:00+00:00', sensorCount: 3, issues: [], mapa: MAPA,
  devices: [{ name: 'CPU', type: 'Cpu', path: 'CPU', sensors: [sensor('Core #1', 45), sensor('Core #2', 47)] }, { name: 'GPU', type: 'GpuNvidia', path: 'GPU', sensors: [sensor('Core', 60)] }], ...extra });
/** O mesmo formato de CanalBinario.Quadro. */
function quadro(numeros, { mapa = MAPA, versao = 1, em = Date.UTC(2026, 11, 23, 10, 0, 1) } = {}) {
  const b = Buffer.alloc(16 + numeros.length * 4);
  b[0] = 1; b[1] = versao;
  b.writeUInt16LE(numeros.length / 3, 2); b.writeUInt32LE(mapa, 4); b.writeDoubleLE(em, 8);
  numeros.forEach((n, i) => b.writeFloatLE(n ?? Number.NaN, 16 + i * 4));
  return b;
}
const NUMEROS = [45.3, 44, 46.7, null, 46, 48, 0.1, 0, 61];

test('primeiro o JSON com o mapa, depois só os números, encaixados nos mesmos sensores', () => {
  const canal = createCanal();
  const lidas = [];
  const receber = canal.receptor((l) => lidas.push(l));
  assert.equal(canal.pedido(), '{"command":"sample"}\n');
  receber(Buffer.from(`${JSON.stringify(inteira())}\n`));
  assert.equal(canal.pedido(), `{"command":"sample","mapa":${MAPA}}\n`);
  assert.ok(canal.pedido().length < 256, 'cabe no que o serviço guarda de um pedido');
  receber(quadro(NUMEROS));
  const [, l] = lidas;
  assert.deepEqual(l.devices.flatMap((d) => d.sensors.map((s) => [s.name, s.value, s.min, s.max])), [['Core #1', 45.3, 44, 46.7], ['Core #2', null, 46, 48], ['Core', 0.1, 0, 61]]);
  assert.deepEqual([l.status, l.collectedAt, l.devices[1].path], ['ready', '2026-12-23T10:00:01.000Z', 'GPU']);
  assert.equal(lidas[0].devices[0].sensors[0].value, 45, 'a leitura de antes não muda');
});

test('a resposta chega em pedaços de qualquer tamanho, e duas juntas não se misturam', () => {
  const tudo = Buffer.concat([Buffer.from(`${JSON.stringify(inteira())}\n`), quadro(NUMEROS), quadro(NUMEROS.map((n) => (n === null ? 1 : n + 10)))]);
  for (const passo of [1, 7, 64, tudo.length]) {
    const lidas = [];
    const receber = createCanal().receptor((l) => lidas.push(l));
    for (let i = 0; i < tudo.length; i += passo) receber(tudo.subarray(i, i + passo));
    assert.deepEqual(lidas.map((l) => l.devices[1].sensors[0].max), [61, 61, 71], `de ${passo} em ${passo}`);
  }
});

test('coletor antigo, chave desligada, mapa trocado e resposta estragada caem no JSON inteiro', () => {
  const antigo = createCanal();
  antigo.receptor(() => {})(`${JSON.stringify(inteira({ mapa: undefined }))}\r\n`);
  assert.equal(antigo.pedido(), '{"command":"sample"}\n');

  let ligado = true;
  const canal = createCanal({ ligado: () => ligado });
  const lidas = [];
  const receber = canal.receptor((l) => lidas.push(l));
  const json = Buffer.from(`${JSON.stringify(inteira())}\n`);
  receber(json);
  ligado = false;
  assert.equal(canal.pedido(), '{"command":"sample"}\n');
  ligado = true;
  for (const ruim of [quadro(NUMEROS, { mapa: 5 }), quadro(NUMEROS.slice(3)), quadro(NUMEROS, { versao: 9 }), Buffer.from('isto não é JSON\n')]) {
    receber(json);
    receber(ruim);
    assert.equal(lidas.at(-1), null);
  }
  receber(json);
  assert.equal(lidas.at(-1).status, 'ready', 'depois de uma resposta estragada, a próxima vale');
});

test('float32 volta ao decimal que o sensor mostrou', () => {
  for (const n of [45.3, 0.1, 1234.567, 3600, -12.75, 0]) assert.equal(curto(Math.fround(n)), n);
  assert.equal(curto(Number.NaN), null);
  assert.equal(Math.fround(curto(Math.fround(16777.217))), Math.fround(16777.217));
});

test('os dois lados falam o mesmo formato', () => {
  const cs = fs.readFileSync(path.join(__dirname, '..', 'sensor-host', 'CanalBinario.cs'), 'utf8');
  assert.match(cs, /Marca = 1;[\s\S]*Versao = 1;[\s\S]*Cabecalho = 16;[\s\S]*PorSensor = 12;/);
  assert.match(cs, /"\\"mapa\\":\(\[0-9\]\{1,10\}\)/);
});
