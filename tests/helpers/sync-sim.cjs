/*
 * Simulação do Sync 2.0 com vários PCs: o servidor de verdade (Worker no Node, D1 em SQLite), um sync.db por PC numa
 * pasta temporária e um relógio por PC (adiantado ou atrasado em relação ao servidor). Rede ligável por PC.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHarness } = require('./server-harness.cjs');
const { openStore } = require('../../electron/sync/store.cjs');
const { createSyncEngine } = require('../../electron/sync/engine.cjs');
const { createServerTransport } = require('../../electron/sync/transport-server.cjs');

/** Keyring sem cofre do sistema (fica na memória), como num Linux sem chaveiro. */
function memoryKeyring() {
  let data = null;
  return { load: async () => data, save: async (next) => { data = { ...next }; return { persistent: false }; }, clear: async () => { data = null; } };
}

async function createSim() {
  const harness = await createHarness();
  const server = harness.setup();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-sync-'));
  const pcs = [];

  /** Um PC: `skewMs` é quanto o relógio dele está adiantado (+) ou atrasado (−) em relação ao servidor. */
  async function pc(deviceId, { skewMs = 0, sub = 'sub-1', name = deviceId } = {}) {
    const session = await server.loginAs({ sub }, deviceId);
    const net = { online: true, calls: 0 };
    const fetchImpl = async (url, init) => {
      if (!net.online) throw new TypeError('fetch failed');
      net.calls += 1;
      return server.app.fetch(new Request(url, init), server.env, { waitUntil() {} });
    };
    const credentials = async () => ({ base: harness.ORIGIN, token: session.token, deviceId, version: '0.11.17' });
    const transport = createServerTransport({ credentials, fetchImpl });
    const file = path.join(dir, `${deviceId}.db`);
    const store = openStore({ file, now: () => harness.clock.now + skewMs });
    const keyring = memoryKeyring();
    const make = () => createSyncEngine({ store, keyring, transport, deviceId, name, now: () => harness.clock.now + skewMs });
    const item = { deviceId, store, keyring, transport, net, session, engine: make(), restart() { item.engine = make(); return item.engine; } };
    pcs.push(item);
    return item;
  }

  function close() {
    for (const item of pcs) item.store.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  return { harness, server, pc, close, clock: harness.clock, tick: harness.tick };
}

module.exports = { createSim, memoryKeyring };
