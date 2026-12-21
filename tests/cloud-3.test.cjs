/*
 * O lado do app (electron/cloud.cjs) conversando com o servidor de verdade (server/src/app.js) em memória:
 * D1 simulado em SQLite e um "Google" com chave RSA de teste. Confere o que sai do PC, quando sai e o que fica guardado.
 */
// Parte 3 de 3 de cloud.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createD1 } = require('../server/test/d1-sqlite.cjs');
const { createCloud } = require('../electron/cloud.cjs');
const { createErrorLog } = require('../electron/error-log.cjs');

const CLIENT_ID = '123-teste.apps.googleusercontent.com';
const SERVER = 'https://nexo-api.exemplo.workers.dev';
let mod; let google; let keyPair; let jwk;
let clock = Date.UTC(2026, 10, 6, 15, 0, 0);

/** Cofre do sistema de mentira: "cifra" invertendo os bytes (o suficiente para o token não aparecer no arquivo). */
const fakeSafeStorage = cofreFalso({ disponivel: () => true, cifrar: (value) => Buffer.from(value, 'utf8').reverse(), decifrar: (buffer) => Buffer.from(buffer).reverse().toString('utf8') });

function world() {
  const env = { DB: createD1(), SESSION_SECRET: 's'.repeat(48), DATA_KEY: 'd'.repeat(48), PC_PEPPER: 'p'.repeat(48), GOOGLE_CLIENT_IDS: CLIENT_ID, ADMIN_EMAILS: 'criador@exemplo.com' };
  const app = mod.createApp({ fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'public, max-age=20000' } }), now: () => clock });
  const calls = [];
  const tokens = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, auth: Boolean(init.headers?.authorization) });
    const response = await app.fetch(new Request(url, init), env, { waitUntil() {} });
    if (String(url).endsWith('/v1/auth/google') && response.ok) { const copy = await response.clone().json(); tokens.push(copy.token); }
    return response;
  };
  const rows = (sql, ...values) => env.DB.raw.prepare(sql).all(...values);
  const client = (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-')), extra = {}) => createCloud({ fs: fs.promises, path, dir, serverUrl: SERVER, fetchImpl, safeStorage: fakeSafeStorage, version: '0.9.0', platform: 'win32', now: () => clock, ...extra });
  return { env, calls, tokens, rows, client, fetchImpl };
}

test.before(async () => {
  mod = await import('../server/src/app.js');
  google = await import('../server/src/google.js');
  keyPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'kid-1', alg: 'RS256', use: 'sig' };
});
test.beforeEach(() => google.resetGoogleKeys());

/* ---------- Contagem de uso (sinal de vida diário) ---------- */
const GUID = '4C4C4544-0042-3510-8051-B4C04F4E3732';
const VECTOR = '5494d4d3f02aa76ad4d16aa360ffc47e1c4425d210b921c05a16d5540518c698';
const posts = (calls, route) => calls.filter((call) => call.method === 'POST' && String(call.url).endsWith(route));

test('sem identificador do sistema (Linux sem machine-id): código reserva aleatório, guardado entre aberturas', async () => {
  const { client, calls } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  await client(dir, { machineId: async () => null, platform: 'linux' }).sendPulse();
  clock += 25 * 3600 * 1000;
  await client(dir, { machineId: async () => null, platform: 'linux' }).sendPulse();
  const codes = posts(calls, '/v1/pulse').map((call) => call.body.pc);
  assert.equal(codes.length, 2);
  assert.match(codes[0], /^[0-9a-f]{64}$/);
  assert.equal(codes[0], codes[1]);
});

test('desmarcou no instalador depois do app já ter rodado: o Registro manda, e o app para sem mandar outro "+1"', async () => {
  const { client, calls } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  assert.equal((await client(dir, { machineId: async () => GUID }).sendPulse()).sent, true);
  clock += 25 * 3600 * 1000;
  const again = client(dir, { machineId: async () => GUID, readCountPreference: async () => false });
  assert.deepEqual(await again.sendPulse(), { skipped: true, off: true });
  assert.equal((await again.status()).count, false);
  assert.equal(posts(calls, '/v1/pulse').length, 1, 'nada depois de desmarcar');
  assert.equal(posts(calls, '/v1/optout').length, 0, 'o instalador já mandou o "+1"');
});

test('Windows sem conseguir ler o MachineGuid agora: pula o dia, não inventa um segundo PC', async () => {
  const { client, calls } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  let id = null;
  const cloud = client(dir, { machineId: async () => id });
  assert.equal((await cloud.sendPulse()).skipped, true);
  assert.equal(posts(calls, '/v1/pulse').length, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'cloud.json'), 'utf8')).pcFallback, undefined, 'sem código reserva no Windows');
  id = GUID;
  assert.equal((await cloud.sendPulse()).sent, true, 'tenta de novo na próxima hora');
  assert.equal(posts(calls, '/v1/pulse')[0].body.pc, VECTOR);
});

test('desligou sem internet e religou antes de voltar a rede: o "+1" pendente é cancelado', async () => {
  const world0 = world();
  let online = false;
  const fetchImpl = async (url, init) => { if (!online) throw new Error('sem rede'); return world0.fetchImpl(url, init); };
  const cloud = world0.client(undefined, { machineId: async () => GUID, fetchImpl });
  await cloud.setOptions({ count: false });
  await cloud.setOptions({ count: true });
  online = true;
  await cloud.sendPulse();
  assert.equal(posts(world0.calls, '/v1/optout').length, 0);
  assert.equal(posts(world0.calls, '/v1/pulse').length, 1);
});

/* ---------- Vigias de erro: os avisos também vão ---------- */
test('avisos: os registrados antes da versão nova abrir ficam no PC; os novos vão junto dos erros', async () => {
  const { client, rows } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const errorLog = createErrorLog({ fs: fs.promises, path, dir: path.join(dir, 'logs'), version: '0.11.3', platform: 'win32', now: () => clock });
  // Como a 0.11.3 deixava: cloud.json com os relatórios ligados e o cursor dos erros, e avisos velhos no registro.
  fs.writeFileSync(path.join(dir, 'cloud.json'), JSON.stringify({ errors: true, errorsWindowAt: clock - 60000, errorsCursor: 0, installId: 'abcdefghijklmnop1234', deviceId: 'pc-abcdefghijkl', count: true }));
  for (let i = 0; i < 5; i += 1) errorLog.record({ level: 'aviso', source: 'interface', message: `aviso velho ${'abcde'[i]}`, context: { vigia: 'tela-travada' } });
  clock += 1000;
  const cloud = client(dir, { errorLog });
  assert.deepEqual(await cloud.sendErrors(), { sent: 0 }, 'nenhum aviso velho sai');
  clock += 1000;
  errorLog.record({ level: 'aviso', source: 'interface', message: 'leitura impossível', context: { vigia: 'leitura-impossivel', campo: 'cpu' } });
  errorLog.record({ level: 'erro', source: 'ipc', message: 'erro novo' });
  assert.deepEqual(await cloud.sendErrors(), { sent: 2 });
  const groups = rows('SELECT level, message, context FROM error_groups ORDER BY level');
  assert.deepEqual(groups.map((g) => g.level), ['aviso', 'erro']);
  assert.equal(JSON.parse(groups[0].context).vigia, 'leitura-impossivel');
  assert.deepEqual(await cloud.sendErrors(), { sent: 0 }, 'não manda de novo');
});

test('avisos: religar os relatórios não manda os avisos do tempo em que estavam desligados', async () => {
  const { client, rows } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const errorLog = createErrorLog({ fs: fs.promises, path, dir: path.join(dir, 'logs'), version: '0.11.4', platform: 'win32', now: () => clock });
  const cloud = client(dir, { errorLog });
  await cloud.sendErrors();
  await cloud.setOptions({ errors: false });
  clock += 1000;
  errorLog.record({ level: 'aviso', source: 'interface', message: 'durante o desligado', context: { vigia: 'tela-travada' } });
  clock += 1000;
  await cloud.setOptions({ errors: true });
  clock += 1000;
  errorLog.record({ level: 'aviso', source: 'interface', message: 'depois de religar', context: { vigia: 'tela-travada' } });
  await cloud.sendErrors();
  assert.deepEqual(rows('SELECT message FROM error_groups').map((g) => g.message), ['depois de religar']);
});

test('contagem: servidor recusando o sinal de vida devolve o status (para o vigia "contagem-recusada")', async () => {
  const world0 = world();
  const fetchImpl = async (url, init) => (String(url).endsWith('/v1/pulse') ? new Response(JSON.stringify({ error: 'Código do PC inválido.' }), { status: 400, headers: { 'content-type': 'application/json' } }) : world0.fetchImpl(url, init));
  const cloud = world0.client(undefined, { machineId: async () => GUID, fetchImpl });
  assert.deepEqual(await cloud.sendPulse(), { skipped: true, failed: true, status: 400 });
});
