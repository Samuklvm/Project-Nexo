/*
 * Fatia 17.3, item 16: sync pela rede de casa. Dois PCs do mesmo cofre se acham pelo mDNS (aqui um "ar" falso, na
 * memória) e trocam por TLS com PSK de verdade, no 127.0.0.1. Um PC de outro cofre não é reconhecido nem conecta.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const E2EE = require('../electron/sync/e2ee.cjs');
const { openStore } = require('../electron/sync/store.cjs');
const { createSyncEngine } = require('../electron/sync/engine.cjs');
const { createLanSync } = require('../electron/sync/lan-p2p.cjs');
const { memoryKeyring } = require('./helpers/sync-sim.cjs');

/** O "ar" da rede: tudo que um socket manda, os outros recebem (como o grupo multicast 224.0.0.251). */
function fakeAir() {
  const sockets = new Set();
  return () => {
    const socket = new EventEmitter();
    socket.send = (packet) => { for (const other of sockets) if (other !== socket) setImmediate(() => other.emit('message', Buffer.from(packet), { address: '127.0.0.1', port: 5353 })); };
    socket.close = () => sockets.delete(socket);
    sockets.add(socket);
    return Promise.resolve(socket);
  };
}

test('LAN: dois PCs do mesmo cofre se acham e trocam por TLS-PSK; outro cofre fica de fora', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-lan-'));
  const openSocket = fakeAir();
  const made = [];
  async function pc(deviceId, master) {
    const store = openStore({ file: path.join(dir, `${deviceId}.db`) });
    const engine = createSyncEngine({ store, keyring: memoryKeyring(), transport: { name: 'nenhum' }, deviceId, name: deviceId });
    await engine.adoptKey(master);
    const lan = createLanSync({ engine, store, deviceId, openSocket });
    made.push({ store, lan });
    return { deviceId, store, engine, lan };
  }
  t.after(async () => { for (const item of made) { await item.lan.stop(); item.store.close(); } fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

  const master = E2EE.randomKey();
  const a = await pc('pc-aaaaaaaa', master);
  const b = await pc('pc-bbbbbbbb', master);
  const intruso = await pc('pc-intruso', E2EE.randomKey());
  a.engine.capture({ preferencias: { accent: 'azul' }, sessoes: [{ id: 's-a', startedAt: 1 }] });
  b.engine.capture({ perfil: 'trabalho' });
  for (const item of [a, b, intruso]) await item.lan.start();

  const achados = await a.lan.browse(200);
  assert.deepEqual(achados.map((p) => p.deviceId), ['pc-bbbbbbbb'], 'acha só o PC do mesmo cofre (a marca do outro cofre não bate)');

  const troca = await a.lan.syncWith(achados[0]);
  assert.ok(troca.received >= 1 && troca.sent >= 2, JSON.stringify(troca));
  await new Promise((resolve) => { setTimeout(resolve, 100); }); // o outro lado termina de aplicar
  assert.deepEqual(a.engine.merged(), b.engine.merged(), 'os dois ficaram iguais');
  assert.equal(b.engine.merged().preferencias.accent, 'azul');
  assert.equal(a.engine.merged().perfil, 'trabalho');
  assert.deepEqual(b.store.pending().map((r) => r.id), ['perfil/_'], 'na fila do B só o que é dele: o que veio pela LAN não volta (anti-eco)');

  const deNovo = await a.lan.syncWith(achados[0]);
  assert.equal(deNovo.received, 0, 'o cursor da LAN lembra até onde viu');

  // Quem não tem a chave do cofre não completa o aperto de mão.
  await assert.rejects(intruso.lan.syncWith({ deviceId: 'pc-aaaaaaaa', host: '127.0.0.1', port: a.lan.port }));
});
