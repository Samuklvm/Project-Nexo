/*
 * 0.11.17, itens 30 e 31: a Biblioteca Global de Métodos de Teste. O BLAKE3 copiado no servidor bate com o do app, a
 * curadoria (formato, limites, texto limpo, hash) recusa o que não presta, o mesmo método é uma linha só, o placar é
 * bayesiano por hardware, a revogação é do painel e o caminho inteiro biblioteca local ↔ Global fecha com dois Nexos.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { blake3 } = require('@noble/hashes/blake3');
const { bytesToHex } = require('@noble/hashes/utils');
const { createD1 } = require('../server/test/d1-sqlite.cjs');
const TC = require('../electron/forge/test-composer.cjs');
const { createTestLibraryClient, hwClass } = require('../electron/forge/test-library.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');

const CLIENT_ID = '123-teste.apps.googleusercontent.com';
const ADMIN = 'criador@exemplo.com';
const BENCHES = ['single', 'disk'];
const BOM = {
  nome: 'Disco frio contra quente', objetivo: 'Separar disco de térmica', sintoma: 'temp',
  passos: [{ op: 'bench', bench: 'disk', rodadas: 3, rotulo: 'Frio' }, { op: 'esperar', segundos: 30 }, { op: 'bench', bench: 'disk', rodadas: 3, rotulo: 'Quente' }, { op: 'comparar', a: 'Frio', b: 'Quente', espera: 'desce' }]
};
let lib; let mod; let google; let b3; let keyPair; let jwk;
const clock = { t: Date.UTC(2026, 11, 16, 15, 0, 0) };
const dirs = [];
const opened = [];
const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test.before(async () => {
  lib = await import('../server/src/routes/test-library.js');
  mod = await import('../server/src/app.js');
  google = await import('../server/src/google.js');
  b3 = await import('../server/src/blake3.js');
  keyPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'kid-1', alg: 'RS256', use: 'sig' };
});
test.beforeEach(() => google.resetGoogleKeys());
test.after(() => {
  for (const o of opened.splice(0)) { try { o.memory?.close?.(); } catch { /* já fechada */ } }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function server() {
  const env = { DB: createD1(), SESSION_SECRET: 's'.repeat(48), DATA_KEY: 'd'.repeat(48), GOOGLE_CLIENT_IDS: CLIENT_ID, ADMIN_EMAILS: ADMIN };
  const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'public, max-age=20000' } });
  const app = mod.createApp({ fetchImpl, now: () => clock.t });
  const call = async (method, route, { body, headers = {}, raw = false } = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
    const response = await app.fetch(new Request(`https://nexo-api.exemplo.workers.dev${route}`, init), env, { waitUntil() {} });
    if (raw) return response;
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data, headers: response.headers };
  };
  async function adminCookie(email = ADMIN, sub = 'sub-dono') {
    const header = b64url(Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'kid-1', typ: 'JWT' })));
    const payload = b64url(Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, email, email_verified: true, name: 'Pessoa', iat: Math.floor(clock.t / 1000), exp: Math.floor(clock.t / 1000) + 3600 })));
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, Buffer.from(`${header}.${payload}`)));
    const session = (await call('POST', '/v1/auth/google', { body: { idToken: `${header}.${payload}.${b64url(sig)}`, deviceId: 'pc-dono0000' } })).data;
    const link = await call('POST', '/v1/admin/link', { headers: { authorization: `Bearer ${session.token}` } });
    if (link.status !== 200) return null;
    const enter = await call('GET', `/painel/entrar?c=${new URL(link.data.url).searchParams.get('c')}`, { raw: true });
    return enter.headers.get('set-cookie')?.split(';')[0] || null;
  }
  return { env, call, adminCookie };
}

const valido = () => TC.validar(BOM, { benches: BENCHES });

/* ---------- BLAKE3 e curadoria ---------- */

test('BLAKE3 do servidor bate com o do app em vários tamanhos (blocos, pedaços e árvore)', () => {
  for (const n of [0, 1, 64, 65, 1023, 1024, 1025, 2048, 3073, 8193]) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 13 + 5) & 0xff);
    assert.equal(b3.blake3Hex(bytes), bytesToHex(blake3(bytes)), `tamanho ${n}`);
  }
  const v = valido();
  assert.equal(lib.canonical(v.protocolo), TC.canonico(v.protocolo));
  assert.equal(b3.blake3Hex(lib.canonical(v.protocolo)), v.hash, 'o hash que o app manda é o que o servidor confere');
});

test('curadoria: o que o app valida passa; link, marcação, campo extra e operação desconhecida não', () => {
  const { protocolo } = valido();
  assert.deepEqual(lib.checkProtocol(protocolo), []);
  assert.ok(lib.checkProtocol({ ...protocolo, nome: 'Veja https://golpe.exemplo' }).includes('nome'));
  assert.ok(lib.checkProtocol({ ...protocolo, objetivo: '<img src=x onerror=alert(1)>' }).includes('objetivo'));
  assert.deepEqual(lib.checkProtocol({ ...protocolo, extra: 1 }), ['formato do protocolo']);
  const passos = [...protocolo.passos.slice(0, 3), { op: 'executar', cmd: 'rm -rf /' }, protocolo.passos[3]];
  assert.ok(lib.checkProtocol({ ...protocolo, passos }).includes('passo 4'));
  assert.ok(lib.checkProtocol({ ...protocolo, passos: protocolo.passos.slice(0, 3) }).includes('sem comparação'));
});

test('placar bayesiano: pouca execução na classe puxa para a média global; muita execução manda', () => {
  const s = (o) => lib.bayesScore(o);
  assert.equal(s({}), 0.5);
  assert.ok(s({ runsAll: 100, decisiveAll: 90 }) > 0.85, 'sem dado na classe, vale o global');
  assert.ok(s({ runsAll: 100, decisiveAll: 90, runsHw: 40, decisiveHw: 4 }) < 0.3, 'muita execução na classe derruba');
  assert.ok(s({ runsAll: 2, decisiveAll: 2, runsHw: 2, decisiveHw: 2 }) < s({ runsAll: 40, decisiveAll: 40, runsHw: 40, decisiveHw: 40 }));
});

/* ---------- rotas ---------- */

test('rotas: publica com hash conferido, deduplica, ranqueia por hardware e o painel revoga', async () => {
  const { env, call, adminCookie } = server();
  const v = valido();
  const voto = (o = {}) => ({ protocolo: v.protocolo, hash: v.hash, hw: 'win32|amd|c16', voter: 'pc-voter-aaaa', runs: 3, decisive: 2, ...o });
  assert.equal((await call('POST', '/v1/test-library', { body: voto({ hash: 'a'.repeat(64) }) })).status, 400, 'hash que não bate');
  assert.equal((await call('POST', '/v1/test-library', { body: voto({ decisive: 0 }) })).status, 400, 'método que nunca decidiu');
  assert.equal((await call('POST', '/v1/test-library', { body: voto({ protocolo: { ...v.protocolo, nome: 'www.spam.exemplo' } }) })).status, 400);
  const pub = await call('POST', '/v1/test-library', { body: voto() });
  assert.deepEqual([pub.status, pub.data.novo], [200, true]);
  const outro = await call('POST', '/v1/test-library', { body: voto({ voter: 'pc-voter-bbbb', hw: 'linux|intel|c8', runs: 5, decisive: 0 + 1 }) });
  assert.deepEqual([outro.status, outro.data.novo], [200, false], 'o mesmo método não vira outra linha');
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM test_methods').get().n, 1);
  // Um segundo método, ruim no AMD e bom no Intel.
  const w = TC.validar({ ...BOM, nome: 'Processador antes e depois' }, { benches: BENCHES });
  await call('POST', '/v1/test-library', { body: { protocolo: w.protocolo, hash: w.hash, hw: 'win32|amd|c16', voter: 'pc-voter-cccc', runs: 20, decisive: 1 } });
  await call('POST', '/v1/test-library/vote', { body: { hash: w.hash, hw: 'linux|intel|c8', voter: 'pc-voter-dddd', runs: 20, decisive: 19 } });
  assert.equal((await call('POST', '/v1/test-library/vote', { body: { hash: 'b'.repeat(64), hw: 'x', voter: 'pc-voter-dddd', runs: 1, decisive: 0 } })).status, 404);
  const amd = (await call('GET', '/v1/test-library?hw=win32|amd|c16')).data;
  assert.equal(amd.itens[0].hash, v.hash, 'no AMD o primeiro vai melhor');
  const intel = (await call('GET', '/v1/test-library?hw=linux|intel|c8')).data;
  assert.equal(intel.itens[0].hash, w.hash, 'no Intel o segundo vai melhor');
  assert.equal((await call('GET', '/v1/test-library?hw=FORA DO FORMATO')).status, 400);
  // O voto do mesmo PC substitui (não soma).
  await call('POST', '/v1/test-library/vote', { body: { hash: v.hash, hw: 'win32|amd|c16', voter: 'pc-voter-aaaa', runs: 4, decisive: 2 } });
  assert.equal(env.DB.raw.prepare("SELECT SUM(runs) AS r FROM test_method_votes WHERE hash = ? AND hw = 'win32|amd|c16'").get(v.hash).r, 4);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM test_method_votes WHERE voter LIKE ?').get('pc-voter%').n, 0, 'o código do PC não fica cru');
  // Revogação: só o painel, com o cabeçalho próprio.
  assert.equal((await call('POST', '/painel/api/biblioteca/revogar', { headers: { 'x-nexo-painel': '1' }, body: { hash: v.hash } })).status, 401);
  const cookie = await adminCookie();
  assert.ok(cookie);
  assert.equal((await call('POST', '/painel/api/biblioteca/revogar', { headers: { cookie }, body: { hash: v.hash } })).status, 403, 'sem o cabeçalho do painel (CSRF)');
  const rev = await call('POST', '/painel/api/biblioteca/revogar', { headers: { cookie, 'x-nexo-painel': '1' }, body: { hash: v.hash, motivo: 'mede errado' } });
  assert.deepEqual([rev.status, rev.data.revogado], [200, true]);
  const depois = (await call('GET', '/v1/test-library?hw=win32|amd|c16')).data;
  assert.ok(depois.revogados.includes(v.hash));
  assert.ok(!depois.itens.some((i) => i.hash === v.hash));
  assert.equal((await call('POST', '/v1/test-library', { body: voto() })).status, 410, 'revogado não volta publicado');
  const painel = await call('GET', '/painel/api/biblioteca', { headers: { cookie } });
  assert.equal(painel.data.itens.find((i) => i.hash === v.hash).revoked, 1);
});

/* ---------- ida e volta: biblioteca local ↔ Global ---------- */

function nexo(call, { telemetria = true, voter } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-biblioteca-'));
  dirs.push(dir);
  const memo = createMemory({ dir, now: () => clock.t });
  opened.push(memo);
  const cortex = Cortex.createCortex({ memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => clock.t, emit: () => {}, log: () => {} });
  const cloud = {
    testLibrary: async (method, route, body) => {
      const r = await call(method, route, { body });
      if (r.status >= 400) throw Object.assign(new Error(r.data?.error || 'erro'), { status: r.status });
      return r.data;
    },
    testLibraryVoter: async () => voter
  };
  const client = createTestLibraryClient({ cloud, cortex, composer: TC.createTestComposer({}), hw: () => hwClass({ platform: 'win32', cpuModel: 'AMD Ryzen 7 7800X3D', cores: 16 }), telemetria: () => telemetria });
  return { cortex, client, memory: memo.memory };
}

test('ida e volta: o método que decidiu num Nexo chega validado ao outro, e a revogação tira dos dois', async () => {
  const { call, adminCookie } = server();
  const a = nexo(call, { voter: 'voter-aaaaaaaa' });
  const b = nexo(call, { voter: 'voter-bbbbbbbb' });
  const calado = nexo(call, { telemetria: false, voter: 'voter-cccccccc' });
  assert.equal(hwClass({ platform: 'win32', cpuModel: 'AMD Ryzen 7 7800X3D', cores: 16 }), 'win32|amd|c16');
  const v = valido();
  // O Nexo A guarda um método da IA que decidiu um caso (como o ciclo dos métodos faria).
  a.memory.setMeta('cortex.metodos.biblioteca', JSON.stringify({ itens: [{ hash: v.hash, protocolo: v.protocolo, inv: 1, execucoes: 2, decisivas: 1, origem: 'ia' }] }));
  calado.memory.setMeta('cortex.metodos.biblioteca', JSON.stringify({ itens: [{ hash: v.hash, protocolo: v.protocolo, inv: 1, execucoes: 2, decisivas: 1, origem: 'ia' }] }));
  assert.deepEqual(await calado.client.publicar(), { ok: true, skipped: true }, 'sem telemetria não publica nem vota');
  assert.equal((await a.client.publicar()).enviados, 1);
  assert.equal(a.cortex.metodos().itens[0].publicado, true);
  assert.equal((await a.client.publicar()).enviados, 0, 'sem execução nova, não vota de novo');
  // O Nexo B baixa, confere e adota; ainda não executou, então não vota.
  const baixou = await b.client.sincronizar();
  assert.deepEqual([baixou.adotados, baixou.recusados], [1, 0]);
  assert.deepEqual([b.cortex.metodos().itens[0].hash, b.cortex.metodos().itens[0].origem], [v.hash, 'global']);
  assert.equal((await b.client.publicar()).enviados, 0);
  // Depois de rodar (o ciclo soma a execução), B vota.
  b.memory.setMeta('cortex.metodos.biblioteca', JSON.stringify({ itens: b.cortex.metodos().itens.map((m) => ({ ...m, execucoes: 1, decisivas: 1 })) }));
  assert.equal((await b.client.publicar()).enviados, 1);
  // Revogado no painel: a próxima sincronização tira dos dois.
  const cookie = await adminCookie();
  await call('POST', '/painel/api/biblioteca/revogar', { headers: { cookie, 'x-nexo-painel': '1' }, body: { hash: v.hash } });
  assert.equal((await a.client.sincronizar()).revogados, 1);
  assert.equal((await b.client.rodar()).baixou.revogados, 1);
  assert.equal(a.cortex.metodos().itens.length, 0);
  assert.equal(b.cortex.metodos().itens.length, 0);
});

test('ida e volta: método adulterado no caminho é recusado pelo cliente', async () => {
  const v = valido();
  const adulterado = { ...v.protocolo, passos: v.protocolo.passos.map((p) => (p.op === 'esperar' ? { ...p, segundos: 299 } : p)) };
  const cloud = { testLibrary: async () => ({ itens: [{ hash: v.hash, protocolo: adulterado }, { hash: 'c'.repeat(64), protocolo: { op: 'executar' } }], revogados: [] }), testLibraryVoter: async () => 'x'.repeat(10) };
  const adotados = [];
  const cortex = { metodos: () => ({ itens: [], catalogo: BENCHES }), adotarMetodo: (m) => adotados.push(m), ajustarMetodos: () => true };
  const r = await createTestLibraryClient({ cloud, cortex, composer: TC.createTestComposer({}), hw: () => 'win32|amd|c16' }).sincronizar();
  assert.deepEqual([r.adotados, r.recusados, adotados.length], [0, 2, 0]);
});
