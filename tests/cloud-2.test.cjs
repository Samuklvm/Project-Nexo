/*
 * O lado do app (electron/cloud.cjs) conversando com o servidor de verdade (server/src/app.js) em memória:
 * D1 simulado em SQLite e um "Google" com chave RSA de teste. Confere o que sai do PC, quando sai e o que fica guardado.
 */
// Parte 2 de 3 de cloud.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createD1 } = require('../server/test/d1-sqlite.cjs');
const { createCloud, pcCodeFrom } = require('../electron/cloud.cjs');
const { createErrorLog } = require('../electron/error-log.cjs');

const CLIENT_ID = '123-teste.apps.googleusercontent.com';
const SERVER = 'https://nexo-api.exemplo.workers.dev';
const DAY = 24 * 3600 * 1000;
let mod; let google; let keyPair; let jwk;
let clock = Date.UTC(2026, 10, 6, 15, 0, 0);

const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function idToken(claims = {}) {
  const header = b64url(Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'kid-1', typ: 'JWT' })));
  const payload = b64url(Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'sub-1', email: 'pessoa@exemplo.com', email_verified: true, name: 'Pessoa', iat: Math.floor(clock / 1000), exp: Math.floor(clock / 1000) + 3600, ...claims })));
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, Buffer.from(`${header}.${payload}`)));
  return `${header}.${payload}.${b64url(signature)}`;
}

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

test('A07: a escolha de quem desligou os erros (antes da 0.11.1) é respeitada; ao religar, só vai o que vier depois', async () => {
  const { client, rows } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const errorLog = createErrorLog({ fs: fs.promises, path, dir: path.join(dir, 'logs'), now: () => clock });
  // cloud.json de uma versão antiga, com os relatórios desligados.
  fs.writeFileSync(path.join(dir, 'cloud.json'), JSON.stringify({ sync: false, telemetry: false, errors: false, errorEmail: true, asked: true, installId: 'instalacao-antiga-0001', deviceId: 'pc-antigo-0001' }));
  errorLog.record({ message: 'T1, enquanto estava desligado' });
  await errorLog.idle();
  clock += 1000;
  const cloud = client(dir, { errorLog });
  assert.equal((await cloud.status()).errors, false, 'continua desligado');
  assert.deepEqual(await cloud.sendErrors(), { skipped: true });
  clock += 1000;
  await cloud.setOptions({ errors: true });
  clock += 1000;
  errorLog.record({ message: 'T2, depois de religar' });
  assert.deepEqual(await cloud.sendErrors(), { sent: 1 });
  const messages = rows('SELECT message FROM error_groups ORDER BY first_at').map((row) => row.message);
  assert.deepEqual(messages, ['T2, depois de religar']);
  assert.equal(rows('SELECT install_id FROM error_reports')[0].install_id, 'instalacao-antiga-0001', 'a instalação continua a mesma');
});

test('A03: com mais de 50 erros diferentes, todos chegam (em lotes) e nenhum se repete', async () => {
  const { client, rows } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const errorLog = createErrorLog({ fs: fs.promises, path, dir: path.join(dir, 'logs'), now: () => clock });
  const cloud = client(dir, { errorLog });
  await cloud.setOptions({ errors: true });
  clock += 1000;
  for (let i = 0; i < 101; i += 1) errorLog.record({ message: `erro diferente ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, stack: `Error\n    at f${i} (a.js:1:1)` });
  assert.deepEqual(await cloud.sendErrors(), { sent: 101 });
  assert.equal(rows('SELECT COUNT(*) AS n FROM error_groups')[0].n, 101);
  assert.deepEqual(await cloud.sendErrors(), { sent: 0 }, 'nada de novo');
  // Empate de horário e reinício do app: o cursor é a sequência, não a data.
  errorLog.record({ message: 'depois do lote' });
  const again = client(dir, { errorLog: createErrorLog({ fs: fs.promises, path, dir: path.join(dir, 'logs'), now: () => clock }) });
  await errorLog.idle();
  assert.deepEqual(await again.sendErrors(), { sent: 1 });
  assert.equal(rows('SELECT SUM(count) AS n FROM error_reports')[0].n, 102, 'cada ocorrência contada uma vez');
});

test('A08: se não der para gravar a escolha, o que liga é desfeito e a tela fica sabendo', async () => {
  const { client } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const broken = { ...fs.promises, rename: async () => { throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' }); } };
  const cloud = client(dir, { fs: broken });
  await assert.rejects(cloud.setOptions({ telemetry: true }), (error) => error.code === 'nao-salvou' && /ENOSPC/.test(error.message));
  const status = await cloud.status();
  assert.equal(status.telemetry, false);
  assert.equal(status.errors, true, 'os relatórios de erro continuam como estavam (ligados por padrão)');
  assert.equal(status.saveProblem.code, 'ENOSPC');
  // Desligar continua desligado mesmo sem gravar (o lado seguro).
  const ok = client(dir);
  await ok.setOptions({ telemetry: true });
  const later = client(dir, { fs: broken });
  await assert.rejects(later.setOptions({ telemetry: false }));
  assert.equal((await later.status()).telemetry, false);
  // Arquivo ilegível: começa com tudo desligado.
  fs.writeFileSync(path.join(dir, 'cloud.json'), '{"telemetry": tr');
  assert.equal((await client(dir).status()).telemetry, false);
});

test('A13: sem cofre do sistema, o token não vai para o disco', async () => {
  const { client } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const noVault = cofreFalso({ disponivel: () => false, cifrar: () => { throw new Error('sem cofre'); }, decifrar: () => { throw new Error('sem cofre'); } });
  const cloud = client(dir, { safeStorage: noVault });
  const status = await cloud.connect(await idToken());
  assert.equal(status.connected, true, 'vale enquanto o app está aberto');
  assert.equal(status.tokenProtected, false);
  const stored = fs.readFileSync(path.join(dir, 'cloud.json'), 'utf8');
  assert.ok(!/"value"/.test(stored), 'nenhum valor de token gravado');
  assert.equal((await client(dir, { safeStorage: noVault }).status()).connected, false, 'depois de reabrir, precisa ligar de novo');
  // Token antigo em Base64 (versões anteriores) é descartado ao abrir.
  const old = JSON.parse(stored);
  old.session = { token: { enc: false, value: Buffer.from('abc').toString('base64') }, expiresAt: clock + DAY, email: 'x@exemplo.com' };
  fs.writeFileSync(path.join(dir, 'cloud.json'), JSON.stringify(old));
  assert.equal((await client(dir).status()).connected, false);
});

test('A19/A20: o mesmo dia não sai duas vezes ao mesmo tempo; servidor parado tem prazo', async () => {
  const { client, calls } = world();
  const cloud = client();
  await cloud.setOptions({ telemetry: true });
  const day = new Date(clock - DAY).toISOString().slice(0, 10);
  const [a, b] = await Promise.all([cloud.sendTelemetry({ usage: { views: { home: 1 } } }, day), cloud.sendTelemetry({ usage: { views: { home: 1 } } }, day)]);
  assert.deepEqual(a, { sent: true });
  assert.deepEqual(b, { sent: true }, 'a segunda chamada espera a primeira em vez de mandar de novo');
  assert.equal(calls.filter((call) => call.url.endsWith('/v1/telemetry')).length, 1);
  const stuck = client(undefined, { fetchImpl: (_url, init) => new Promise((_resolve, reject) => { init.signal?.addEventListener('abort', () => reject(new Error('abortado'))); }), timeoutMs: 50 });
  await stuck.setOptions({ telemetry: true });
  const started = Date.now();
  await assert.rejects(stuck.sendTelemetry({ usage: { views: { home: 1 } } }, day), (error) => error.timeout === true && /não respondeu/.test(error.message));
  assert.ok(Date.now() - started < 2000);
  assert.match((await stuck.status()).telemetryProblem.message, /não respondeu/);
});

test('telemetria: hoje sai como parcial (a cada 3 h); dia no futuro espera', async () => {
  const { client, rows } = world();
  const cloud = client();
  await cloud.setOptions({ telemetry: true });
  const today = new Date(clock).toISOString().slice(0, 10);
  assert.deepEqual(await cloud.sendTelemetry({ usage: { views: { home: 1 } } }, today, { partial: true }), { sent: true, partial: true });
  assert.deepEqual(await cloud.sendTelemetry({ usage: { views: { home: 2 } } }, today, { partial: true }), { skipped: true, throttled: true });
  clock += 3 * 3600 * 1000 + 1;
  assert.deepEqual(await cloud.sendTelemetry({ usage: { views: { home: 3 } } }, today, { partial: true }), { sent: true, partial: true });
  assert.equal(rows('SELECT partial FROM telemetry')[0].partial, 1);
  assert.deepEqual(await cloud.sendTelemetry({ usage: { views: { home: 9 } } }, today), { sent: true }, 'o completo do dia ainda sai depois do parcial');
  const tomorrow = new Date(clock + DAY).toISOString().slice(0, 10);
  assert.deepEqual(await cloud.sendTelemetry({ usage: { views: { home: 1 } } }, tomorrow), { skipped: true, future: true });
});

test('erros: com a conta Google entrada no app (sem sincronizar), o e-mail vai como "não confirmado"', async () => {
  const { client, rows, calls } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const errorLog = createErrorLog({ fs: fs.promises, path, dir: path.join(dir, 'logs'), now: () => clock });
  const cloud = client(dir, { errorLog, accountEmail: async () => 'amiga@exemplo.com' });
  await cloud.setOptions({ errors: true });
  clock += 1000;
  errorLog.record({ message: 'erro da amiga' });
  await cloud.sendErrors();
  assert.deepEqual({ ...rows('SELECT email, email_verified FROM error_reports')[0] }, { email: 'amiga@exemplo.com', email_verified: 0 });
  assert.equal(calls.at(-1).auth, false);
  await cloud.setOptions({ errorEmail: false });
  clock += 1000;
  errorLog.record({ message: 'outro erro da amiga' });
  await cloud.sendErrors();
  assert.equal(calls.at(-1).body.contactEmail, undefined, 'sem marcar, o e-mail não sai do PC');
  assert.ok(calls.some((call) => call.url.endsWith('/v1/errors/forget-email') && call.body.installId), 'desmarcar pede para tirar o e-mail');
  assert.ok(rows('SELECT email FROM error_reports').every((row) => row.email === null), 'e o e-mail some dos relatórios já mandados');
  assert.equal((await cloud.status()).forgetEmailPending, false);
});

test('desmarcar o e-mail sem conexão: fica pendente e vai no próximo envio de erros', async () => {
  const { client, rows, calls, fetchImpl } = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const errorLog = createErrorLog({ fs: fs.promises, path, dir: path.join(dir, 'logs'), now: () => clock });
  let offline = false;
  const base = client(dir, { errorLog, accountEmail: async () => 'amiga@exemplo.com' });
  await base.setOptions({ errors: true });
  clock += 1000;
  errorLog.record({ message: 'erro com e-mail' });
  await base.sendErrors();
  assert.equal(rows('SELECT email FROM error_reports')[0].email, 'amiga@exemplo.com');
  // Mesmo diretório (mesmo cloud.json), mas a rede cai na hora de desmarcar.
  const flaky = createCloud({ fs: fs.promises, path, dir, serverUrl: SERVER, version: '0.9.0', platform: 'win32', now: () => clock, errorLog, accountEmail: async () => 'amiga@exemplo.com',
    fetchImpl: async (url, init) => {
      if (offline) throw new Error('sem rede');
      return fetchImpl(url, init);
    } });
  offline = true;
  await flaky.setOptions({ errorEmail: false });
  assert.equal((await flaky.status()).forgetEmailPending, true);
  assert.equal(rows('SELECT email FROM error_reports')[0].email, 'amiga@exemplo.com');
  offline = false;
  await flaky.sendErrors();
  assert.equal(rows('SELECT email FROM error_reports')[0].email, null);
  assert.equal((await flaky.status()).forgetEmailPending, false);
  assert.ok(calls.length > 0);
});

test('fitTelemetry: corta do menos importante até caber', () => {
  const { fitTelemetry } = require('../electron/cloud.cjs');
  const big = { hw: { cores: 8 }, usage: { views: { home: 1 }, actions: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`acao${i}`, i])) }, diag: { ipc: Object.fromEntries(Array.from({ length: 58 }, (_, i) => [`canal.${i}`, { n: i, e: 0, ms: 1, max: 2 }])) } };
  const fitted = fitTelemetry(big, 1500);
  assert.ok(fitted.bytes <= 1500, String(fitted.bytes));
  assert.deepEqual(fitted.data.hw, { cores: 8 }, 'o hardware fica');
  assert.ok(fitted.trimmed.includes('diag.ipc'));
  assert.equal(fitTelemetry({ hw: { cores: 2 } }).trimmed.length, 0);
});

/* ---------- Contagem de uso (sinal de vida diário) ---------- */
const GUID = '4C4C4544-0042-3510-8051-B4C04F4E3732';
const VECTOR = '5494d4d3f02aa76ad4d16aa360ffc47e1c4425d210b921c05a16d5540518c698';
const posts = (calls, route) => calls.filter((call) => call.method === 'POST' && String(call.url).endsWith(route));

test('código do PC: vetor fixo (o mesmo do instalador)', () => {
  assert.equal(pcCodeFrom(GUID), VECTOR);
  assert.equal(pcCodeFrom(`  ${GUID.toLowerCase()}\n`), VECTOR, 'maiúsculas e espaços não mudam o código');
});

test('sinal de vida: um por dia, e um novo depois de 25 h (app aberto há dias)', async () => {
  const { client, calls, rows } = world();
  const cloud = client(undefined, { machineId: async () => GUID });
  assert.equal((await cloud.status()).count, true, 'ligado por padrão');
  assert.equal((await cloud.sendPulse()).sent, true);
  assert.equal((await cloud.sendPulse()).already, true);
  assert.equal(posts(calls, '/v1/pulse').length, 1);
  clock += 25 * 3600 * 1000;
  await cloud.sendPulse();
  assert.equal(posts(calls, '/v1/pulse').length, 2);
  assert.equal(rows('SELECT days_active FROM pcs')[0].days_active, 2);
  assert.ok((await cloud.status()).lastPulseDay);
});

test('o sinal de vida leva só o código do PC, a versão e o sistema', async () => {
  const { client, calls } = world();
  await client(undefined, { machineId: async () => GUID }).sendPulse();
  const [call] = posts(calls, '/v1/pulse');
  assert.deepEqual(Object.keys(call.body).sort(), ['pc', 'platform', 'version']);
  assert.equal(call.body.pc, VECTOR);
  assert.equal(call.auth, false, 'sem conta, sem token');
});

test('contagem desligada: manda um "+1 desligou" sem código e para de contar', async () => {
  const { client, calls } = world();
  const cloud = client(undefined, { machineId: async () => GUID });
  assert.equal((await cloud.setOptions({ count: false })).count, false);
  const opt = posts(calls, '/v1/optout');
  assert.equal(opt.length, 1);
  assert.deepEqual(opt[0].body, { origem: 'app' });
  assert.deepEqual(await cloud.sendPulse(), { skipped: true, off: true });
  assert.equal(posts(calls, '/v1/pulse').length, 0);
});

test('desligar sem internet: o +1 fica pendente e sai uma vez só', async () => {
  const world0 = world();
  let online = false;
  const fetchImpl = async (url, init) => { if (!online) throw new Error('sem rede'); return world0.fetchImpl(url, init); };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-nuvem-'));
  const cloud = world0.client(dir, { machineId: async () => GUID, fetchImpl });
  await cloud.setOptions({ count: false });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'cloud.json'), 'utf8')).optoutPending, true);
  await cloud.setOptions({ count: true });
  await cloud.setOptions({ count: false });
  online = true;
  await cloud.sendPulse();
  await cloud.sendPulse();
  assert.equal(posts(world0.calls, '/v1/optout').length, 1, 'um "+1" só');
  assert.equal(posts(world0.calls, '/v1/pulse').length, 0, 'desligado não conta');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'cloud.json'), 'utf8')).optoutPending, false);
});

test('primeira abertura com a caixinha do instalador desmarcada: começa desligado e não manda nada', async () => {
  const { client, calls } = world();
  const cloud = client(undefined, { machineId: async () => GUID, readCountPreference: async () => false });
  assert.equal((await cloud.status()).count, false);
  await cloud.sendPulse();
  assert.equal(calls.length, 0, 'o instalador já mandou o "+1"');
});
