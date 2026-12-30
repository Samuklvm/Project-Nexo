/*
 * 0.11.18, item 57 (Plano 2, CDN estático): as listas que viram arquivo. O texto não muda sem mudança de verdade (é o que
 * faz a ETag responder 304), não leva nota nem quem mudou, e o montador não publica lista vazia por engano.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createD1 } = require('../server/test/d1-sqlite.cjs');

const clock = { t: Date.UTC(2026, 11, 22, 12, 0, 0) };
const DAY = 86400000;
const H = (letra) => letra.repeat(64);
let app; let build;
test.before(async () => {
  app = (await import('../server/src/app.js')).createApp({ now: () => clock.t });
  build = await import('../scripts/cdn-build.mjs');
});

function servidor() {
  const env = { DB: createD1(), SESSION_SECRET: 's'.repeat(48), DATA_KEY: 'd'.repeat(48) };
  const get = async (nome) => {
    const response = await app.fetch(new Request(`https://api.exemplo/v1/cdn/${nome}`), env, { waitUntil() {} });
    return { status: response.status, texto: await response.text() };
  };
  const sql = (texto, ...args) => env.DB.raw.prepare(texto).run(...args);
  return { env, get, sql };
}
const flag = (s, key, { enabled = 1, rollout = 100, min = null, max = null, platforms = null } = {}) => s.sql(
  'INSERT INTO feature_flags (key, enabled, rollout, min_version, max_version, platforms, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  key, enabled, rollout, min, max, platforms, 'nota interna', 'criador@exemplo.com', clock.t
);
const metodo = (s, hash, { revoked = 0, revokedAt = null } = {}) => s.sql('INSERT INTO test_methods (hash, protocol, name, symptom, created_at, revoked, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)', hash, JSON.stringify({ nome: `m ${hash[0]}` }), 'm', 'temp', clock.t, revoked, revokedAt);
const voto = (s, hash, hw, voter, runs, decisive) => s.sql('INSERT INTO test_method_votes (hash, hw, voter, runs, decisive, at) VALUES (?, ?, ?, ?, ?, ?)', hash, hw, voter, runs, decisive, clock.t);

test('flags: a regra vai inteira, a nota e o e-mail de quem mudou não', async () => {
  const s = servidor();
  flag(s, 'sync.lan', { rollout: 25, min: '0.11.18', platforms: 'win32' });
  flag(s, 'ia.ferramentas', { enabled: 0 });
  const { status, texto } = await s.get('flags.json');
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(texto), { v: 1, flags: [
    { key: 'ia.ferramentas', enabled: false, rollout: 100, min: null, max: null, platforms: null },
    { key: 'sync.lan', enabled: true, rollout: 25, min: '0.11.18', max: null, platforms: 'win32' }
  ] });
  assert.doesNotMatch(texto, /nota interna|criador@/);
});

test('biblioteca: placar por classe, sem método que nunca decidiu, com os revogados dos últimos 90 dias', async () => {
  const s = servidor();
  metodo(s, H('b')); metodo(s, H('a')); metodo(s, H('c'));
  metodo(s, H('d'), { revoked: 1, revokedAt: clock.t - DAY });
  metodo(s, H('e'), { revoked: 1, revokedAt: clock.t - 100 * DAY });
  voto(s, H('a'), 'win32|amd|c16', 'v:1', 3, 2); voto(s, H('a'), 'win32|amd|c16', 'v:2', 5, 1); voto(s, H('a'), 'linux|intel|c8', 'v:3', 4, 0);
  voto(s, H('b'), 'linux|intel|c8', 'v:3', 2, 2);
  voto(s, H('c'), 'linux|intel|c8', 'v:3', 9, 0);
  voto(s, H('d'), 'linux|intel|c8', 'v:3', 9, 9);
  const { texto } = await s.get('biblioteca.json');
  const doc = JSON.parse(texto);
  assert.deepEqual(doc.itens.map((i) => i.hash), [H('a'), H('b')]);
  assert.deepEqual(doc.itens[0], { hash: H('a'), protocolo: { nome: 'm a' }, hw: { 'linux|intel|c8': [4, 0, 1], 'win32|amd|c16': [8, 3, 2] } });
  assert.deepEqual(doc.revogados, [H('d')]);
  assert.doesNotMatch(texto, /v:1/, 'o código de quem votou não sai');
});

test('sem mudança o texto é idêntico, mesmo horas depois (a ETag da CDN não muda)', async () => {
  const s = servidor();
  flag(s, 'sync.lan'); metodo(s, H('a')); voto(s, H('a'), 'win32|amd|c16', 'v:1', 3, 2);
  const antes = [await s.get('flags.json'), await s.get('biblioteca.json')];
  clock.t += 5 * 3600000;
  assert.deepEqual([await s.get('flags.json'), await s.get('biblioteca.json')], antes);
});

test('montador: grava as listas e o _headers; resposta ruim não publica nada', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cdn-'));
  try {
    const s = servidor();
    flag(s, 'sync.lan');
    const pelaRota = (url) => app.fetch(new Request(url), s.env, { waitUntil() {} });
    const saida = path.join(pasta, 'boa');
    await build.montar({ servidor: 'https://api.exemplo', saida, fetchImpl: pelaRota });
    assert.deepEqual(fs.readdirSync(saida).sort(), ['_headers', 'avisos-windows.json', 'biblioteca.json', 'drivers.json', 'flags.json']);
    assert.equal(fs.readFileSync(path.join(saida, 'flags.json'), 'utf8'), (await s.get('flags.json')).texto);
    const ruins = {
      fora: async () => new Response('{"error":"x"}', { status: 503 }),
      vazia: async () => new Response('{}'),
      html: async () => new Response('<html>'),
      metade: async (url) => (url.endsWith('flags.json') ? pelaRota(url) : new Response('{"v":1}'))
    };
    for (const [nome, fetchImpl] of Object.entries(ruins)) {
      const destino = path.join(pasta, nome);
      await assert.rejects(build.montar({ servidor: 'https://api.exemplo', saida: destino, fetchImpl }), undefined, nome);
      assert.equal(fs.existsSync(destino), false, `${nome}: nada gravado`);
    }
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});
