/*
 * 0.11.18, item 22: Diário de alterações schema v2. O valor anterior cru volta byte a byte (REG_BINARY do MSI-X), o
 * tipo do Registro, o reinício e a diferença medida; entradas v1 continuam abrindo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Journal = require('../src/journal.js');

const memoria = (inicial = []) => { let guardado = JSON.parse(JSON.stringify(inicial)); return { get: () => guardado, set: (v) => { guardado = JSON.parse(JSON.stringify(v)); } }; };

test('valor anterior cru: ida e volta byte a byte pelo armazenamento (JSON), em todos os 256 valores', () => {
  const j = Journal.create(memoria());
  const bytes = Uint8Array.from({ length: 512 }, (_, i) => (i * 7) % 256);
  const e = j.record({ actionId: 'registry-tweak', title: 'MSI-X da placa de vídeo', previousRawValue: bytes, previousRegType: 'REG_BINARY' });
  const volta = j.rawBytes(j.get(e.id));
  assert.equal(volta.length, bytes.length);
  assert.ok(volta.every((b, i) => b === bytes[i]));
  assert.equal(j.get(e.id).previousRegType, 'REG_BINARY');
  assert.equal(j.get(e.id).schema, 2);
  // hex e Buffer entram iguais; lixo não entra
  assert.deepEqual(Journal.rawFrom('01 0A ff'), { enc: 'hex', data: '010aff' });
  assert.deepEqual(Journal.rawFrom(Buffer.from([1, 2])), { enc: 'hex', data: '0102' });
  assert.equal(Journal.rawFrom('xyz'), null);
  assert.equal(Journal.rawFrom([1, 300]), null);
  assert.equal(Journal.rawFrom(new Uint8Array(5000)), null, 'grande demais não é ajuste');
  assert.equal(j.record({ actionId: 'x', title: 'y', previousRegType: 'REG_INVENTADO' }).previousRegType, null);
});

test('reinício vem do ajuste (after.reboot) e a diferença medida vem da medição', () => {
  const j = Journal.create(memoria());
  assert.equal(j.record({ actionId: 'registry-tweak', title: 'a', after: { reboot: 'reiniciar' } }).requiresReboot, true);
  assert.equal(j.record({ actionId: 'registry-tweak', title: 'b', after: { reboot: 'nao' } }).requiresReboot, false);
  assert.equal(j.record({ actionId: 'registry-tweak', title: 'c', after: { reboot: 'nao' }, requiresReboot: true }).requiresReboot, true);
  const e = j.record({ actionId: 'registry-tweak', title: 'd' });
  j.attachMeasurement(e.id, { deltaPct: 4.26 });
  assert.equal(j.get(e.id).evidenceDelta, 4.3);
  j.attachMeasurement(e.id, { nada: true });
  assert.equal(j.get(e.id).evidenceDelta, null);
});

test('entradas v1 guardadas abrem como v2 sem perder nada e continuam revertendo', () => {
  const v1 = { id: 'v1-a', at: 1, actionId: 'power-plan-switch', title: 'Plano', reversible: true, status: 'applied', before: { guid: 'g1' }, after: { guid: 'g2' } };
  const j = Journal.create(memoria([v1]));
  const e = j.get('v1-a');
  assert.equal(e.schema, 1);
  assert.equal(e.previousRawValue, null);
  assert.equal(e.requiresReboot, false);
  assert.equal(e.before.guid, 'g1');
  assert.equal(j.canRevert(e, { activeGuid: 'g2' }).ok, true);
  assert.equal(j.rawBytes(e), null);
});
