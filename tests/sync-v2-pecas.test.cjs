/*
 * Fatia 17.3, peças do Sync 2.0: as 24 palavras, AES-256-GCM, BLAKE3 pegando adulteração, a trava de relógio,
 * o gatilho anti-eco do sync.db, o backup .nexoseed, o manifesto assinado e as seções do processo principal.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const E2EE = require('../electron/sync/e2ee.cjs');
const Payload = require('../electron/sync/payload.cjs');
const Crdt = require('../electron/sync/crdt.cjs');
const Seed = require('../electron/sync/portable-seed.cjs');
const Endpoints = require('../electron/sync/endpoints.cjs');
const Local = require('../electron/sync/local-sections.cjs');
const { openStore } = require('../electron/sync/store.cjs');

const tmpStore = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-pecas-'));
  const store = openStore({ file: path.join(dir, 'sync.db') });
  return { store, done: () => { store.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } };
};

test('24 palavras: ida e volta em português e inglês, com os erros explicados', () => {
  const key = E2EE.randomKey();
  for (const lang of ['pt', 'en']) {
    const words = E2EE.phraseFromKey(key, lang);
    assert.equal(words.length, 24);
    assert.ok(E2EE.keyFromPhrase(words.join(' ')).equals(key), lang);
    assert.ok(E2EE.keyFromPhrase(`  ${words.join('   ').toUpperCase()} `).equals(key), `${lang}: espaços e maiúsculas não atrapalham`);
  }
  const words = E2EE.phraseFromKey(key, 'pt');
  assert.throws(() => E2EE.keyFromPhrase(words.slice(1).join(' ')), { code: 'tamanho' });
  assert.throws(() => E2EE.keyFromPhrase([...words.slice(0, 23), 'zzzzzz'].join(' ')), { code: 'palavra' });
  const swapped = [...words];
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  // A conferência tem 8 bits: 1 em 256 trocas passa por ela. Mesmo assim, a frase trocada nunca abre a chave de verdade.
  let lida = null;
  try { lida = E2EE.keyFromPhrase(swapped.join(' ')); } catch (error) { assert.equal(error.code, 'conferencia'); }
  if (swapped[0] !== swapped[1]) assert.ok(!lida?.equals(key));
});

test('AES-256-GCM: abre com a chave certa e recusa chave errada, AAD trocado ou um bit mudado', () => {
  const key = E2EE.subkey(E2EE.randomKey(), 'dados');
  const box = E2EE.encryptJson(key, { tema: 'aurora' }, 'registro/1');
  assert.deepEqual(E2EE.decryptJson(key, box, 'registro/1'), { tema: 'aurora' });
  assert.throws(() => E2EE.decryptJson(E2EE.subkey(E2EE.randomKey(), 'dados'), box, 'registro/1'), { code: 'autenticacao' });
  assert.throws(() => E2EE.decryptJson(key, box, 'registro/2'), { code: 'autenticacao' });
  const raw = Buffer.from(box, 'base64url');
  raw[raw.length - 20] ^= 1;
  assert.throws(() => E2EE.decrypt(key, raw.toString('base64url'), 'registro/1'), { code: 'autenticacao' });
});

test('BLAKE3: o pacote Brotli e o corpo Gzip pegam qualquer adulteração', () => {
  const data = { deltas: Array.from({ length: 50 }, (_, i) => ({ tag: `t${i}`, blob: 'x'.repeat(40) })) };
  const packed = Payload.pack(data);
  assert.deepEqual(Payload.unpackJson(packed), data);
  const bad = Buffer.from(packed);
  bad[Payload.MAGIC.length] ^= 0xff; // o hash guardado
  assert.throws(() => Payload.unpack(bad), { code: 'hash' });
  assert.throws(() => Payload.unpack(Buffer.from('NADA')), { code: 'formato' });

  const small = Payload.forRequest({ ok: 1 });
  assert.equal(small.compressed, false, 'menos de 1 KB vai puro');
  const big = Payload.forRequest(data);
  assert.equal(big.compressed, true);
  assert.equal(big.headers['content-encoding'], 'gzip');
  assert.deepEqual(Payload.fromResponse(big.body, { encoding: 'gzip', hash: big.headers['x-payload-blake3'] }), data);
  assert.throws(() => Payload.fromResponse(big.body, { encoding: 'gzip', hash: '0'.repeat(64) }), { code: 'hash' });
});

test('relógio híbrido: UUIDv7 em ordem e a trava de no máximo 5 s à frente do servidor', () => {
  const a = Crdt.uuidv7(1000);
  const b = Crdt.uuidv7(2000);
  assert.ok(Crdt.isUuidv7(a) && a < b);
  assert.equal(Crdt.uuidTime(b), 2000);
  const server = 1_800_000_000_000;
  const ahead = Crdt.encode({ wall: server + 2 * 3600 * 1000, count: 0, device: 'pc-adiantado' });
  const clamped = Crdt.clamp(ahead, server);
  assert.equal(Crdt.decode(clamped).wall, server + 5000);
  const behind = Crdt.encode({ wall: server - 1000, count: 3, device: 'pc-atrasado' });
  assert.equal(Crdt.clamp(behind, server), behind, 'relógio atrasado passa como está');
  const clock = Crdt.createHlc({ deviceId: 'pc-x', now: () => server });
  const first = clock.tick();
  const second = clock.tick();
  assert.equal(Crdt.compare(first, second), -1, 'no mesmo milissegundo, o contador sobe');
});

test('anti-eco: o que chega de outro PC não volta para a fila de envio', () => {
  const { store, done } = tmpStore();
  try {
    let n = 0;
    const hlc = () => Crdt.encode({ wall: 1000 + (n += 1), count: 0, device: 'pc-local' });
    assert.ok(store.putLocal({ id: 'preferencias/accent', section: 'preferencias', value: 'azul', hlc }, { origin: 'pc-local' }));
    assert.equal(store.pendingCount(), 1);
    assert.equal(store.putLocal({ id: 'preferencias/accent', section: 'preferencias', value: 'azul', hlc }, { origin: 'pc-local' }), false, 'mesmo valor não regrava');
    store.unpend(store.pending().map((p) => p.id));
    assert.equal(store.pendingCount(), 0);
    const remote = { id: 'preferencias/effects', section: 'preferencias', value: 'lite', hlc: Crdt.encode({ wall: 5000, count: 0, device: 'pc-outro' }), event: Crdt.uuidv7(5000), origin: 'pc-outro' };
    const result = store.applyRemote([remote]);
    assert.equal(result.applied, 1);
    assert.equal(store.pendingCount(), 0, 'o gatilho não marcou o registro recebido como pendente');
    assert.equal(store.applyRemote([remote]).applied, 0, 'o mesmo evento duas vezes não reaplica');
  } finally { done(); }
});

test('.nexoseed: ida e volta com senha, senha errada recusada, cofre só quando pedido', async () => {
  const { store, done } = tmpStore();
  const other = tmpStore();
  try {
    const master = E2EE.randomKey();
    const hlc = () => Crdt.encode({ wall: Date.now(), count: 0, device: 'pc-a' });
    store.putLocal({ id: 'perfil/_', section: 'perfil', value: 'jogos', hlc }, { origin: 'pc-a' });
    store.putLocal({ id: 'cofre/ia.groq', section: 'cofre', kind: 'cofre', value: { sum: 'x', box: 'y' }, hlc }, { origin: 'pc-a' });
    const password = 'senha-boa-' + 'x'.repeat(4);
    const semCofre = await Seed.exportSeed({ store, master, password });
    assert.equal(Seed.peekSeed(semCofre).info.format ?? Seed.FORMAT, Seed.FORMAT);
    await assert.rejects(Seed.openSeed(semCofre, 'senha-errada-123'), { code: 'senha' });
    const opened = await Seed.openSeed(semCofre, password);
    assert.ok(opened.master.equals(master));
    assert.ok(opened.records.some((r) => r.id === 'perfil/_'));
    assert.equal(opened.records.some((r) => r.kind === 'cofre'), false, 'sem pedir, o cofre fica de fora');
    Seed.applySeed({ store: other.store, records: opened.records });
    assert.equal(other.store.get('perfil/_')?.value, 'jogos');
    const comCofre = await Seed.openSeed(await Seed.exportSeed({ store, master, password, withVault: true }), password);
    assert.ok(comCofre.records.some((r) => r.kind === 'cofre'));
    await assert.rejects(Seed.exportSeed({ store, master, password: 'curta' }), { code: 'senha-curta' });
    // Parâmetros rebaixados no arquivo não valem: o mínimo do Argon2id é usado (por isso ainda abre, com o custo cheio).
    const forged = JSON.parse(semCofre.toString('utf8'));
    forged.key.m = 1024; forged.key.t = 1;
    assert.ok((await Seed.openSeed(Buffer.from(JSON.stringify(forged)), password)).master.equals(master));
    await assert.rejects(E2EE.wrapWithPassword(master, password, { t: 1, m: 1024, p: 1 }), /mínimo/);
  } finally { done(); other.done(); }
});

test('manifesto endpoints.json: assinatura P-384, vencido, do futuro, rollback e só https', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
  const keys = { 'nexo-teste': publicKey.export({ type: 'spki', format: 'pem' }) };
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const now = Date.now();
  const manifest = (over = {}) => ({ v: 1, issued: now - 1000, expires: now + 86400000, api: ['https://api.exemplo.dev', 'http://inseguro.dev'], ...over });
  const ok = Endpoints.verifyManifest(Endpoints.signManifest(manifest(), pem, 'nexo-teste'), keys, { now });
  assert.deepEqual(ok.api, ['https://api.exemplo.dev'], 'http fica de fora');
  const forged = Endpoints.signManifest(manifest(), pem, 'nexo-teste');
  forged.manifest.api = ['https://atacante.dev'];
  assert.throws(() => Endpoints.verifyManifest(forged, keys, { now }), /não confere/);
  assert.throws(() => Endpoints.verifyManifest(Endpoints.signManifest(manifest({ expires: now - 1 }), pem, 'nexo-teste'), keys, { now }), /vencido/);
  assert.throws(() => Endpoints.verifyManifest(Endpoints.signManifest(manifest({ issued: now + 3 * 86400000 }), pem, 'nexo-teste'), keys, { now }), /futuro/);
  assert.throws(() => Endpoints.verifyManifest(Endpoints.signManifest(manifest(), pem, 'nexo-teste'), keys, { now, minIssued: now }), /mais velho/);
  assert.throws(() => Endpoints.verifyManifest(Endpoints.signManifest(manifest(), pem, 'outra-chave'), keys, { now }), /desconhecida/);

  // resolveEndpoints: a primeira fonte falha, a segunda responde; depois, sem rede, vale o guardado.
  const files = new Map();
  const memFs = { readFile: async (f) => { if (!files.has(f)) throw new Error('ENOENT'); return files.get(f); }, writeFile: async (f, d) => { files.set(f, String(d)); } };
  const doc = JSON.stringify(Endpoints.signManifest(manifest(), pem, 'nexo-teste'));
  const fetchOk = async (url) => (url.includes('um') ? { ok: false } : { ok: true, text: async () => doc });
  const first = await Endpoints.resolveEndpoints({ fs: memFs, file: 'e.json', keys, fetch: fetchOk, fallback: 'https://build.dev', sources: ['https://um.dev/e.json', 'https://dois.dev/e.json'] });
  assert.equal(first.from, 'manifesto');
  const offline = await Endpoints.resolveEndpoints({ fs: memFs, file: 'e.json', keys, fetch: async () => { throw new TypeError('fetch failed'); }, fallback: 'https://build.dev', sources: ['https://um.dev/e.json'] });
  assert.equal(offline.from, 'guardado');
  const nada = await Endpoints.resolveEndpoints({ fs: { readFile: async () => { throw new Error('x'); }, writeFile: async () => {} }, file: 'x', keys, fetch: async () => ({ ok: false }), fallback: 'https://build.dev', sources: ['https://um.dev'] });
  assert.deepEqual(nada, { api: ['https://build.dev'], from: 'build', issued: null });
  assert.ok(Object.keys(Endpoints.pinnedKeys()).length >= 1, 'o app leva ao menos uma chave pública');
});

test('seções do processo principal: preferências que viajam e o histórico da Conversa', async () => {
  assert.deepEqual(Local.appSettings({ tray: true, autoSession: false, onlineCovers: true, openAtLogin: true, uiLanguage: 'en' }), { tray: true, autoSession: false, onlineCovers: true });
  assert.deepEqual(Local.settingsPatch({ tray: false, autoSession: true, openAtLogin: true, intruso: true }, { tray: false, autoSession: false }), { autoSession: true });
  const data = { convs: [{ id: 'c1', titulo: 'FPS', msgs: [{ role: 'user', text: 'oi', at: 2 }, { role: 'erro', text: 'falhou', at: 3 }, { role: 'assistant', text: 'olá', at: 4 }] }, { id: 'c2', msgs: [{ role: 'user', text: 'antes', at: 1 }] }] };
  const msgs = Local.conversaMessages(data);
  assert.deepEqual(msgs.map((m) => m.text), ['antes', 'oi', 'olá'], 'em ordem, sem as falas de erro');
  const many = { convs: [{ id: 'c', msgs: Array.from({ length: 450 }, (_, i) => ({ role: 'user', text: `m${i}`, at: i })) }] };
  const kept = Local.conversaMessages(many);
  assert.equal(kept.length, Local.MAX_MESSAGES);
  assert.equal(kept.at(-1).text, 'm449', 'ficam as mais novas');
  const semConversa = await Local.captureLocal({ settings: { tray: true }, readConversa: async () => { throw new Error('ENOENT'); } });
  assert.deepEqual(semConversa, { preferenciasapp: { tray: true } });
});
