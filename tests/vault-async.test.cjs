/*
 * 0.11.18, itens 23 a 25: o cofre só assíncrono. Envelope v2 (connections.bin), formatos antigos ainda abrem,
 * shouldReEncrypt faz gravar de novo, e o chaveiro do Linux trancado dá um erro claro sem apagar nada.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createVault, backendDe, ehTemporario } = require('../electron/vault-async.cjs');
const E2EE = require('../electron/sync/e2ee.cjs');

test('envelope v2: ida e volta, com o nome do cofre e a marca de cifrado', async () => {
  const v = createVault({ safeStorage: cofreFalso(), platform: 'win32' });
  const raw = await v.envelope('{"steam":{"id":"1"}}');
  const env = JSON.parse(raw.toString('utf8'));
  assert.equal(env.v, 2);
  assert.equal(env.backend, 'dpapi-async');
  assert.equal(env.keyEncrypted, true);
  assert.ok(!raw.toString('utf8').includes('steam'), 'o conteúdo vai cifrado');
  assert.deepEqual(await v.abrirEnvelope(raw), { texto: '{"steam":{"id":"1"}}', reselar: false, legado: false });
});

test('formatos antigos abrem e pedem para gravar de novo no v2', async () => {
  const v = createVault({ safeStorage: cofreFalso(), platform: 'win32' });
  // bytes do encryptString antigo (o decryptStringAsync abre)
  assert.deepEqual(await v.abrirEnvelope(Buffer.from('enc:{"a":1}')), { texto: '{"a":1}', reselar: false, legado: true });
  // JSON puro de quando não havia cofre
  const puro = await v.abrirEnvelope(Buffer.from('{"a":2}'));
  assert.equal(puro.texto, '{"a":2}');
  assert.equal(puro.legado, true);
  // envelope sem cifra (gravado sem cofre) e o cofre apareceu: pede para cifrar
  const semCofre = createVault({ safeStorage: cofreFalso({ disponivel: false }), platform: 'linux' });
  const env = await semCofre.envelope('{"b":3}');
  assert.equal(JSON.parse(env).keyEncrypted, false);
  assert.deepEqual(await v.abrirEnvelope(env), { texto: '{"b":3}', reselar: true, legado: false });
});

test('shouldReEncrypt: a chave do E2EE é gravada de novo com a chave nova do sistema', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-cofre-'));
  const file = path.join(dir, 'chave.bin');
  let gravacoes = 0;
  const fsConta = { ...fs, writeFile: async (...a) => { gravacoes += 1; return fs.writeFile(...a); }, readFile: fs.readFile, rename: fs.rename, rm: fs.rm };
  await E2EE.createKeyring({ fs: fsConta, file, safeStorage: cofreFalso() }).save({ master: 'abc' });
  assert.equal(gravacoes, 1);
  const k = E2EE.createKeyring({ fs: fsConta, file, safeStorage: cofreFalso({ reselar: true }) });
  assert.deepEqual(await k.load(), { master: 'abc' });
  assert.equal(gravacoes, 2, 'regravou depois de ler');
});

test('chaveiro trancado: erro COFRE_TEMPORARIO com frase clara, e o E2EE não finge que não há chave', async () => {
  const trancado = { isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async () => { throw new Error('Secret Service is temporarily unavailable'); }, decryptStringAsync: async () => ({ isTemporarilyUnavailable: true }) };
  const v = createVault({ safeStorage: trancado, platform: 'linux' });
  await assert.rejects(v.abrir(Buffer.from('x')), (e) => ehTemporario(e) && /trancado/.test(e.message));
  await assert.rejects(v.selar('x'), (e) => ehTemporario(e));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-cofre-'));
  const file = path.join(dir, 'chave.bin');
  await fs.writeFile(file, 'cifrado');
  await assert.rejects(E2EE.createKeyring({ fs, file, safeStorage: trancado }).load(), (e) => ehTemporario(e));
  assert.equal(await fs.readFile(file, 'utf8'), 'cifrado', 'o arquivo fica como estava');
});

test('sem cofre: disponível = falso e nada é cifrado de mentira; Linux sem chaveiro aparece como fraco', async () => {
  const v = createVault({ safeStorage: null, platform: 'linux' });
  assert.equal(await v.disponivel(), false);
  await assert.rejects(v.selar('x'), (e) => e.code === 'SEM_COFRE');
  assert.equal(backendDe({ getSelectedStorageBackend: () => 'basic_text' }, 'linux'), 'texto-basico');
  assert.equal(backendDe({ getSelectedStorageBackend: () => 'kwallet6' }, 'linux'), 'kwallet-async');
  assert.equal(backendDe({ getSelectedStorageBackend: () => 'gnome_libsecret' }, 'linux'), 'secret-service-async');
  assert.equal((await createVault({ safeStorage: { ...cofreFalso(), getSelectedStorageBackend: () => 'basic_text' }, platform: 'linux' }).estado()).fraco, true);
  // safeStorage antigo, só com o síncrono: o Nexo não usa (trata como sem cofre)
  assert.equal(await createVault({ safeStorage: { isEncryptionAvailable: () => true, encryptString: () => Buffer.from('') }, platform: 'win32' }).disponivel(), false);
});
