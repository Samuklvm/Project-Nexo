/*
 * O SSD lido como um jogo lê (0.11.20, item 66): a leitura do coletor e os achados. A leitura de verdade, comparada com o
 * fsutil do Windows, fica em sensor-host/testes/ssd-real.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { doColetor } = require('../electron/deep-scan/ssd.cjs');
const Deep = require('../src/deep-analysis.js');

const ponto = (fila, porSegundo, pior, bloco = 4096) => ({ fila, bloco, porSegundo, meio: 70, pior });
const CURVA = [ponto(1, 14000, 160), ponto(4, 52000, 210), ponto(32, 310000, 480), ponto(32, 52000, 1900, 65536)];
const C = { letra: 'C', barramento: 17, erro: null, estado: 0, driver: null, motivo: null, marcas: 4 };
const ler = (volumes, fila = CURVA) => doColetor(JSON.stringify({ volumes, fila }));
const achados = (caminho, { kind = 'nvme', virtual = false } = {}) => Deep.buildFindings({ profile: { virtual, disks: [{ system: true, kind, model: 'SSD X' }] }, diskTest: { seqWriteMBs: 1900, sizeMB: 256, latency: { p50Ms: 0.4, maxMs: 5 }, caminho } }).filter((f) => f.id.startsWith('ssd-'));

test('coletor: livre, preso e sem resposta são três coisas diferentes', () => {
  const r = ler([C, { ...C, letra: 'D', estado: 0xC00004D5, driver: 'antivirus.sys', motivo: 'does not support' }, { ...C, letra: 'E', erro: 1, estado: null }, { ...C, letra: 'F', erro: 495, estado: null, barramento: 11 }, { letra: '?' }]);
  assert.deepEqual(r.volumes.map((v) => [v.letra, v.nvme, v.livre]), [['C', true, true], ['D', true, false], ['E', true, null], ['F', false, false]]);
  assert.deepEqual(r.fila.map((p) => p.juntas), [1, 4, 32]);
  assert.deepEqual(r.jogo, { mbs: 3408, pior: 1900 });
  assert.deepEqual([ler([C], null).fila, ler([C], null).jogo], [null, null]);
  assert.equal(doColetor('nada'), null);
  assert.equal(doColetor('{}'), null);
});

test('coletor: um "não" do próprio NTFS é sobre a pergunta, não sobre o SSD (Windows do CI, 23/12)', () => {
  const r = ler([{ ...C, estado: 0xC00004D5, driver: 'ntfs.sys', motivo: 'Handles opened for cached IO not supported' }], null);
  assert.deepEqual(r.volumes, [{ letra: 'C', nvme: true, livre: null, driver: null, motivo: null }]);
  assert.deepEqual(achados(r), []);
});

test('achados: diz quem impede o atalho e nunca manda desligar proteção', () => {
  const preso = achados(ler([{ ...C, estado: 1, driver: 'fvevol.sys', motivo: 'x' }, { ...C, letra: 'D', estado: 1, driver: 'fvevol.sys' }, { ...C, letra: 'E', estado: 1, driver: 'nuvem.sys' }]));
  assert.deepEqual(preso.map((f) => [f.id, f.severity]), [['ssd-atalho-fvevol.sys', 'info'], ['ssd-atalho-nuvem.sys', 'info'], ['ssd-fila-ok', 'ok']]);
  assert.match(preso[0].title, /C:.*D:/);
  assert.match(preso[0].action.how, /BitLocker.*Não vale a pena desligar/);
  assert.match(preso[1].action.how, /Não desligue o antivírus/);
  assert.deepEqual(achados(ler([C])).map((f) => f.id), ['ssd-atalho-ok', 'ssd-fila-ok']);
  assert.deepEqual(achados(ler([{ ...C, erro: 1, estado: null }], null)), [], 'Windows 10: o atalho não existe, nada a dizer');
  assert.deepEqual(achados(ler([C]), { virtual: true }), []);
  assert.deepEqual(achados(null), []);
});

test('fila: aponta o SSD que não acelera ou engasga, e não cobra isso de um HD', () => {
  const de = (fila, kind) => achados(ler([], fila), { kind }).map((f) => f.id);
  assert.deepEqual(de([ponto(1, 9000, 200), ponto(32, 20000, 3000)], 'ssd'), ['ssd-fila']);
  assert.deepEqual(de([ponto(1, 9000, 200), ponto(32, 90000, 45000)], 'nvme'), ['ssd-fila']);
  assert.deepEqual(de([ponto(1, 100, 20000), ponto(32, 180, 400000)], 'hdd'), []);
  assert.deepEqual(de([ponto(1, 9000, 200)], 'nvme'), [], 'sem a medida cheia, silêncio');
});

test('o coletor só pergunta: nunca liga nem desliga o atalho', () => {
  const cs = fs.readFileSync(path.join(__dirname, '..', 'sensor-host', 'CaminhoDoSsd.cs'), 'utf8');
  assert.match(cs, /Perguntar = 3;/);
  assert.equal(cs.match(/TryWriteBytes/g).length, 1);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'sensor-host', 'FilaDoSsd.cs'), 'utf8'), /FileMode\.CreateNew.*DeleteOnClose/);
});
