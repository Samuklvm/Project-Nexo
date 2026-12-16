/*
 * Fatia 17.3, Plano 1 (itens 64 e 65): sync sem o servidor do Nexo, pela pasta oculta do Google Drive e pela pasta do
 * app no OneDrive. Os dois serviços são falsos (na memória), mas falam a API REST de verdade que os adaptadores usam:
 * listar, enviar, baixar, apagar, cabeçalho Date e token vencido (401) renovado uma vez.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const E2EE = require('../electron/sync/e2ee.cjs');
const { openStore } = require('../electron/sync/store.cjs');
const { createSyncEngine } = require('../electron/sync/engine.cjs');
const { createFileTransport } = require('../electron/sync/file-transport.cjs');
const { createDriveFiles } = require('../electron/sync/drive-appdata.cjs');
const { createOneDriveFiles } = require('../electron/sync/onedrive-approot.cjs');
const { decode } = require('../electron/sync/crdt.cjs');
const { memoryKeyring } = require('./helpers/sync-sim.cjs');

const H2 = 2 * 3600 * 1000;

/** Um "serviço de arquivos" na memória com o relógio dele; `kind` escolhe a API (drive ou onedrive). */
function fakeCloud(kind, clock) {
  const files = new Map();
  let next = 1;
  const stats = { calls: 0, unauthorized: 0, noAuthOnSession: true };
  let expireOnce = true;
  const reply = (status, body, headers = {}) => new Response(body === undefined ? null : (Buffer.isBuffer(body) ? body : JSON.stringify(body)), { status, headers: { date: new Date(clock.now).toUTCString(), ...headers } });
  async function fetch(url, init = {}) {
    stats.calls += 1;
    const u = new URL(url);
    const auth = init.headers?.authorization;
    if (u.hostname === 'upload.fake-session.sharepoint.com') { if (auth) stats.noAuthOnSession = false; }
    else if (!auth) return reply(401, { error: { message: 'sem token' } });
    else if (expireOnce && auth === 'Bearer velho') { expireOnce = false; stats.unauthorized += 1; return reply(401, { error: { message: 'token vencido' } }); }
    const method = init.method || 'GET';
    const body = init.body ? Buffer.from(init.body) : null;
    if (kind === 'drive') {
      if (u.pathname === '/drive/v3/files' && method === 'GET') { assert.equal(u.searchParams.get('spaces'), 'appDataFolder'); return reply(200, { files: [...files.values()].map(({ id, name, data }) => ({ id, name, size: String(data.length) })) }); }
      if (u.pathname === '/upload/drive/v3/files' && method === 'POST') {
        const text = body.toString('latin1');
        const meta = JSON.parse(text.slice(text.indexOf('{'), text.indexOf('}') + 1));
        assert.deepEqual(meta.parents, ['appDataFolder'], 'sempre na pasta oculta do app');
        const start = text.indexOf('application/octet-stream\r\n\r\n') + 'application/octet-stream\r\n\r\n'.length;
        const end = text.lastIndexOf('\r\n--');
        const id = `d${next++}`;
        files.set(id, { id, name: meta.name, data: body.subarray(start, end) });
        return reply(200, { id, name: meta.name });
      }
      const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
      if (m && method === 'GET') return files.has(m[1]) ? reply(200, files.get(m[1]).data) : reply(404, { error: { message: 'não achei' } });
      if (m && method === 'DELETE') { files.delete(m[1]); return reply(204); }
    } else {
      if (u.pathname === '/v1.0/me/drive/special/approot/children') return reply(200, { value: [...files.values()].map(({ id, name, data }) => ({ id, name, size: data.length })) });
      const put = /^\/v1\.0\/me\/drive\/special\/approot:\/([^:]+):\/content$/.exec(u.pathname);
      if (put && method === 'PUT') { const id = `o${next++}`; const name = decodeURIComponent(put[1]); files.set(id, { id, name, data: body }); return reply(201, { id, name }); }
      const item = /^\/v1\.0\/me\/drive\/items\/([^/]+)(\/content)?$/.exec(u.pathname);
      if (item && method === 'GET') return files.has(item[1]) ? reply(200, files.get(item[1]).data) : reply(404, {});
      if (item && method === 'DELETE') { files.delete(item[1]); return reply(204); }
    }
    return reply(404, { error: { message: `rota falsa sem ${method} ${u.pathname}` } });
  }
  return { fetch, files, stats };
}

/** OAuth falso: o primeiro token já está vencido (o adaptador renova uma vez). */
function fakeOAuth() {
  let token = 'velho';
  return { token: async () => token, invalidate: () => { token = 'novo'; } };
}

function pcs(cloud, kind, clock) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `nexo-${kind}-`));
  const made = [];
  function pc(deviceId, skewMs) {
    const files = kind === 'drive' ? createDriveFiles({ oauth: fakeOAuth(), fetch: cloud.fetch }) : createOneDriveFiles({ oauth: fakeOAuth(), fetch: cloud.fetch });
    const store = openStore({ file: path.join(dir, `${deviceId}.db`), now: () => clock.now + skewMs });
    const transport = createFileTransport({ files, deviceId, now: () => clock.now + skewMs });
    const engine = createSyncEngine({ store, keyring: memoryKeyring(), transport, deviceId, name: deviceId, now: () => clock.now + skewMs });
    made.push(store);
    return { deviceId, store, engine };
  }
  return { pc, close: () => { for (const s of made) s.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } };
}

for (const kind of ['drive', 'onedrive']) {
  test(`${kind}: 2 PCs com relógio ±2 h convergem pela pasta do app, sem eco e com tudo cifrado`, async () => {
    const clock = { now: 1_800_000_000_000 };
    const cloud = fakeCloud(kind, clock);
    const sim = pcs(cloud, kind, clock);
    try {
      const a = sim.pc('pc-aaaaaaaa', H2);
      const b = sim.pc('pc-bbbbbbbb', -H2);
      const master = E2EE.randomKey();
      await a.engine.adoptKey(master);
      await b.engine.adoptKey(master);
      a.engine.capture({ preferencias: { accent: 'azul' }, perfil: 'jogos' });
      clock.now += 60000;
      b.engine.capture({ preferencias: { accent: 'verde', effects: 'lite' } });
      for (let round = 0; round < 2; round += 1) {
        for (const pc of [a, b]) {
          const result = await pc.engine.syncOnce(); // eslint-disable-line no-await-in-loop
          assert.equal(result.ok, true, `${pc.deviceId}: ${result.error || ''}`);
        }
      }
      assert.deepEqual(a.engine.merged(), b.engine.merged(), 'os dois PCs ficaram iguais');
      assert.equal(a.engine.merged().perfil, 'jogos');
      assert.equal(a.engine.merged().preferencias.effects, 'lite');
      const quiet = await a.engine.syncOnce();
      assert.equal(quiet.push.sent, 0, 'juntos, um ciclo a mais não manda nada (sem eco)');
      assert.equal(cloud.stats.unauthorized, 1, 'o token vencido foi renovado uma vez');
      const names = [...cloud.files.values()].map((f) => f.name);
      assert.ok(names.length && names.every((n) => /^(lote|estado)-[0-9a-f-]{36}-pc-[ab]{8}\.nxb$/.test(n)), names.join(','));
      const everything = Buffer.concat([...cloud.files.values()].map((f) => f.data)).toString('latin1');
      assert.equal(/azul|verde|jogos|accent/.test(everything), false, 'nada legível na nuvem: só deltas cifrados');
      // A trava de relógio usa a hora do serviço (cabeçalho Date): o PC adiantado 2 h não grava no futuro.
      for (const record of a.store.all()) assert.ok(decode(record.hlc).wall <= clock.now + 5000, record.id);
    } finally { sim.close(); }
  });
}

test('drive: integridade pelo Merkle dos arquivos e reparo de um lote apagado', async () => {
  const clock = { now: 1_800_000_000_000 };
  const cloud = fakeCloud('drive', clock);
  const sim = pcs(cloud, 'drive', clock);
  try {
    const a = sim.pc('pc-aaaaaaaa', 0);
    await a.engine.adoptKey(E2EE.randomKey());
    a.engine.capture({ preferencias: { accent: 'azul', effects: 'full', liveRate: 'eco' } });
    assert.equal((await a.engine.syncOnce()).ok, true);
    assert.equal((await a.engine.verify()).ok, true);
    for (const id of [...cloud.files.keys()]) cloud.files.delete(id); // o lote some da nuvem
    const report = await a.engine.verify();
    assert.ok(report.divergentBuckets.length >= 1);
    assert.ok(report.requeued >= 1, 'o que sumiu volta para a fila');
    assert.equal((await a.engine.syncOnce()).ok, true);
    assert.equal((await a.engine.verify()).ok, true, 'depois do reenvio, tudo igual de novo');
  } finally { sim.close(); }
});
