'use strict';
// Z.ai na fila grátis (0.11.19, item 45): só os modelos que ela chama de "Free", nunca um pago; a chave conferida com um
// pedido de uma palavra; o motivo de cada recusa lido do código dela; e o pensamento desligado.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const P = require('../src/ia/providers.js');
const { createIa } = require('../electron/ia.cjs');
const { createDiscovery } = require('../electron/ia/discovery-api.cjs');

const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);
const CHAVE = `${'falsa0'.repeat(5)}ab.${'Falsa1'.repeat(2)}Abcd`; // chave de mentira, montada em partes
const erro = (status, code) => ({ status, json: { error: { code: String(code), message: 'x' } } });

function nexo(responder) {
  const files = new Map();
  const pedidos = [];
  const fetch = async (url, init = {}) => {
    const corpo = init.body ? JSON.parse(init.body) : null;
    pedidos.push({ url, corpo, auth: init.headers?.Authorization });
    const r = responder(corpo) || { status: 200, json: { choices: [{ message: { content: 'Resposta.' } }] } };
    return { ok: r.status < 300, status: r.status, headers: { get: () => null }, json: async () => r.json };
  };
  const fs = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const safeStorage = cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') });
  return { ia: createIa({ fs, path, dir: '/d', fetch, safeStorage, now: () => NOW }), pedidos: () => pedidos.filter((p) => p.url.startsWith(P.ZAI.api)) };
}

test('chave: o formato dela não se confunde com o das outras, e nenhuma lista é baixada', async () => {
  assert.ok(P.ZAI.keyRe.test(CHAVE));
  for (const alheia of [`gsk_${'a'.repeat(30)}`, `nvapi-${'a'.repeat(30)}`, `AIza${'a'.repeat(35)}`, `sk-${'a'.repeat(30)}`, 'curta']) assert.ok(!P.ZAI.keyRe.test(alheia), alheia);
  const h = nexo(() => null);
  const s = await h.ia.setProviderKey('zai', CHAVE);
  const zai = s.providers.find((p) => p.id === 'zai');
  assert.deepEqual([zai.connected, zai.trains, zai.model.id], [true, false, 'glm-4.7-flash']);
  assert.equal(h.pedidos().length, 1);
  assert.deepEqual([h.pedidos()[0].url, h.pedidos()[0].corpo.max_tokens, h.pedidos()[0].auth], [`${P.ZAI.api}/chat/completions`, 1, `Bearer ${CHAVE}`]);
});

test('chave recusada não conecta; no limite, a chave é boa', async () => {
  await assert.rejects(nexo(() => erro(401, 1000)).ia.setProviderKey('zai', CHAVE), /Z\.ai/);
  const s = await nexo(() => erro(429, 1302)).ia.setProviderKey('zai', CHAVE);
  assert.equal(s.providers.find((p) => p.id === 'zai').connected, true);
});

test('pergunta: só modelos grátis, sem o pensamento, e passa para o outro quando um está cheio', async () => {
  let conectando = true;
  const h = nexo((c) => (!conectando && c.model === 'glm-4.7-flash' ? erro(429, 1305) : null));
  await h.ia.setProviderKey('zai', CHAVE);
  conectando = false;
  const out = await h.ia.ask([{ role: 'user', content: 'oi' }]);
  assert.deepEqual([out.via, out.model, out.text], ['zai', 'glm-4.5-flash', 'Resposta.']);
  for (const p of h.pedidos()) {
    assert.ok(P.ZAI.gratis.includes(p.corpo.model), p.corpo.model);
    assert.deepEqual(p.corpo.thinking, { type: 'disabled' });
  }
  assert.deepEqual(P.rankZai([{ id: 'glm-5' }, { id: 'glm-4.7-flash' }]).map((m) => m.id), ['glm-4.7-flash'], 'um modelo pago nunca entra');
});

test('recusas: cada código dela vira a espera certa', () => {
  const ler = (status, code) => { const f = P.classify('zai', { status, body: erro(status, code).json }, NOW); return [f.kind, f.waitMs, f.stop]; };
  assert.deepEqual(ler(429, 1113), ['limite-modelo', 86400000, false], 'sem saldo: deixou de ser grátis');
  assert.deepEqual(ler(429, 1302), ['limite-modelo', 60000, false]);
  assert.deepEqual(ler(429, 1305), ['ocupado', 0, false]);
  assert.deepEqual(ler(429, 1308), ['limite-modelo', 3600000, false]);
  assert.deepEqual(ler(400, 1301), ['erro', 0, true]);
  assert.equal(ler(401, 1000)[0], 'chave');
});

test('plataformas: a Z.ai mostra a lista fixa quando tem chave, sem pedir nada à rede', async () => {
  const varrer = async (chaves) => { const urls = []; const lista = await createDiscovery({ chaves, fetch: async (u) => { urls.push(u); throw new Error('fora'); } }).varrer(); return { zai: lista.find((p) => p.id === 'zai'), urls }; };
  assert.equal((await varrer(() => null)).zai.estado, 'precisa-chave');
  const { zai, urls } = await varrer((id) => (id === 'zai' ? { headers: {} } : null));
  assert.deepEqual([zai.estado, zai.modelos], ['ok', [...P.ZAI.gratis]]);
  assert.ok(!urls.some((u) => u.includes('z.ai')));
});
