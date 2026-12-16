/*
 * Fatia 17.3, rotas /v2/sync do servidor: corpo Gzip, X-Payload-BLAKE3, trava de relógio devolvendo o HLC corrigido,
 * validação dos deltas, LWW no servidor e "apagar minha conta" levando as quatro tabelas novas (LGPD).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { createHarness } = require('./helpers/server-harness.cjs');
const E2EE = require('../electron/sync/e2ee.cjs');
const Crdt = require('../electron/sync/crdt.cjs');
const Payload = require('../electron/sync/payload.cjs');

const delta = (over = {}) => {
  const blob = Buffer.from(`cifrado-${Math.random()}`).toString('base64url');
  return { event: Crdt.uuidv7(), tag: 'a'.repeat(32), hlc: Crdt.encode({ wall: 1000, count: 0, device: 'pc-aaaaaaaa' }), deleted: false, kind: 'dados', blob, b3: Payload.blake3Hex(blob), ...over };
};

async function cofre() {
  const harness = await createHarness();
  const server = harness.setup();
  const session = await server.loginAs({ sub: 'sub-servidor' }, 'pc-aaaaaaaa');
  const master = E2EE.randomKey();
  const pair = E2EE.deviceKeyPair();
  const init = await server.call('POST', '/v2/sync/vault/init', { token: session.token, body: { publicKey: pair.publicKey, proof: E2EE.keyProof(master), name: 'PC A' } });
  assert.equal(init.status, 200, JSON.stringify(init.data));
  return { harness, server, token: session.token };
}

test('push: Gzip com X-Payload-BLAKE3, trava de 5 s com o HLC corrigido de volta e LWW', async () => {
  const { harness, server, token } = await cofre();
  const now = harness.clock.now;
  const futuro = delta({ tag: 'b'.repeat(32), hlc: Crdt.encode({ wall: now + 2 * 3600 * 1000, count: 0, device: 'pc-aaaaaaaa' }) });
  const normal = delta({ tag: 'c'.repeat(32), hlc: Crdt.encode({ wall: now - 10, count: 0, device: 'pc-aaaaaaaa' }) });
  const extra = Array.from({ length: 20 }, (_, i) => delta({ tag: i.toString(16).padStart(32, 'd') }));
  const req = Payload.forRequest({ deltas: [futuro, normal, ...extra] });
  assert.equal(req.compressed, true, 'mais de 1 KB vai em Gzip');
  // Bytes de verdade (como o transporte do app manda), direto no Worker.
  const response = await server.app.fetch(new Request(`${harness.ORIGIN}/v2/sync/deltas`, { method: 'POST', headers: { ...req.headers, authorization: `Bearer ${token}` }, body: req.body }), server.env, { waitUntil() {} });
  const answer = { status: response.status, data: await response.json() };
  assert.equal(answer.status, 200, JSON.stringify(answer.data));
  assert.equal(answer.data.accepted, 22);
  assert.equal(answer.data.clamped, 1);
  assert.equal(Crdt.decode(answer.data.adjusted[futuro.event]).wall, now + 5000, 'o servidor devolve o carimbo travado');
  assert.equal(answer.data.adjusted[normal.event], undefined);

  // LWW: um delta mais velho para a mesma etiqueta não sobrescreve.
  const velho = delta({ tag: 'c'.repeat(32), hlc: Crdt.encode({ wall: now - 1000, count: 0, device: 'pc-aaaaaaaa' }) });
  const lww = await server.call('POST', '/v2/sync/deltas', { token, body: { deltas: [velho] } });
  assert.equal(lww.data.accepted, 0);
  const lista = await server.call('GET', '/v2/sync/deltas?cursor=0', { token });
  assert.equal(lista.data.deltas.find((d) => d.tag === 'c'.repeat(32)).event, normal.event);
});

test('push: recusa delta torto, BLAKE3 mal formado e Gzip estragado', async () => {
  const { harness, server, token } = await cofre();
  for (const ruim of [{ tag: 'curta' }, { event: 'nao-e-uuid' }, { b3: 'x' }, { hlc: 'qualquer' }, { blob: 'com espaço' }]) {
    const answer = await server.call('POST', '/v2/sync/deltas', { token, body: { deltas: [delta(ruim)] } });
    assert.equal(answer.status, 400, JSON.stringify(ruim));
  }
  assert.equal((await server.call('POST', '/v2/sync/deltas', { token, body: { deltas: [] } })).status, 400, 'lote vazio');
  assert.equal((await server.call('POST', '/v2/sync/deltas', { token, body: { deltas: [delta()] }, headers: { 'x-payload-blake3': 'zz' } })).status, 400);
  const quebrado = zlib.gzipSync(Buffer.from(JSON.stringify({ deltas: [delta()] }))).subarray(0, 20);
  const response = await server.app.fetch(new Request(`${harness.ORIGIN}/v2/sync/deltas`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', authorization: `Bearer ${token}` }, body: quebrado }), server.env, { waitUntil() {} });
  const answer = { status: response.status };
  assert.ok(answer.status >= 400 && answer.status < 500, `Gzip estragado vira erro do pedido, não 500 (${answer.status})`);
});

test('apagar a conta leva deltas, cofre, cursores e PCs do Sync 2.0', async () => {
  const { server, token } = await cofre();
  await server.call('POST', '/v2/sync/deltas', { token, body: { deltas: [delta(), delta({ tag: 'e'.repeat(32), kind: 'cofre' })] } });
  const count = async (table) => (await server.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n;
  for (const table of ['sync_deltas', 'vault_blobs', 'sync_cursors', 'sync_devices']) assert.ok(await count(table) > 0, table);
  assert.equal((await server.call('DELETE', '/v1/me', { token })).status, 200);
  for (const table of ['sync_deltas', 'vault_blobs', 'sync_cursors', 'sync_devices']) assert.equal(await count(table), 0, `${table} vazia depois de apagar a conta`);
});
