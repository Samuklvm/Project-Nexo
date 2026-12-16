'use strict';
// IA na nuvem, fatia 1 (OpenRouter): modelos grátis de verdade, recomendação explicada, leitura das falhas, rodízio de
// modelos sem queimar a cota, chave só no cofre, modelos pagos só com teto e redator antes de sair do PC.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const Models = require('../src/ia/models.js');
const { createIa, KEY_RE } = require('../electron/ia.cjs');

const NOW = Date.UTC(2026, 11, 4, 18, 0, 0);
const KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`; // o formato real (64 hex), que o login 1-clique exige

const free = (id, extra = {}) => ({ id, name: id, created: NOW / 1000 - 30 * 86400, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' },
  architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools', 'response_format'], ...extra });
const paid = (id, extra = {}) => ({ ...free(id), pricing: { prompt: '0.0000002', completion: '0.0000006' }, ...extra });

test('grátis de verdade: preço zero, não vencido, texto; roteadores aleatórios ficam de fora', () => {
  assert.equal(Models.isFree(free('a/b:free'), NOW), true);
  assert.equal(Models.isFree(paid('a/b'), NOW), false);
  assert.equal(Models.isFree(free('openrouter/free'), NOW), false);
  assert.equal(Models.isFree(free('x:free', { expiration_date: '2026-12-01' }), NOW), false);
  assert.equal(Models.isFree(free('x:free', { expiration_date: '2027-01-30' }), NOW), true);
  assert.equal(Models.isFree(free('img:free', { architecture: { output_modalities: ['image'] } }), NOW), false);
  assert.equal(Models.isFree({ id: 'semPreco' }, NOW), false);
});

test('recomendação: ferramentas e tamanho pesam; vem com os motivos', () => {
  const list = [
    free('small/chat-8b:free', { supported_parameters: [] }),
    free('big/nemotron-120b-a12b:free'),
    free('mid/llama-70b:free', { supported_parameters: ['tools'] }),
    paid('big/nemotron-120b-a12b')
  ];
  const ranked = Models.rankFree(list, NOW);
  assert.equal(ranked[0].id, 'big/nemotron-120b-a12b:free');
  assert.ok(ranked[0].reasons.includes('usa ferramentas'));
  assert.ok(ranked[0].reasons.some((r) => /120 bilhões/.test(r)));
  assert.equal(ranked.at(-1).id, 'small/chat-8b:free');
  assert.deepEqual(Models.paidTwin(list, 'big/nemotron-120b-a12b:free').id, 'big/nemotron-120b-a12b');
  assert.equal(Models.paidTwin(list, 'mid/llama-70b:free'), null);
});

test('falhas: pool do provedor pula de modelo; limite do dia da conta para tudo; chave e crédito param', () => {
  const upstream = Models.classifyFailure({ status: 429, headers: {}, body: { error: { code: 429, message: 'Rate limit exceeded', metadata: { provider_code: 'shared_pool' } } } });
  assert.equal(upstream.kind, 'ocupado'); assert.equal(upstream.retryOther, true);
  const daily = Models.classifyFailure({ status: 429, headers: { 'x-ratelimit-limit': '50', 'x-ratelimit-reset': String(Date.now() + 5 * 3600000) }, body: { error: { code: 429 } } });
  assert.equal(daily.kind, 'cota-diaria'); assert.equal(daily.stop, true);
  const minute = Models.classifyFailure({ status: 429, headers: { 'x-ratelimit-limit': '20', 'retry-after': '30' }, body: {} });
  assert.equal(minute.kind, 'por-minuto');
  assert.equal(Models.classifyFailure({ status: 401 }).kind, 'chave');
  assert.equal(Models.classifyFailure({ status: 402 }).kind, 'sem-credito');
  assert.equal(Models.classifyFailure({ status: 503 }).retryOther, true);
  assert.equal(Models.classifyFailure({ timeout: true }).kind, 'ocupado');
  assert.equal(Models.classifyFailure({ status: 404 }).kind, 'modelo');
  assert.equal(Models.nextUtcMidnight(NOW), Date.UTC(2026, 11, 5));
});

test('formato da chave', () => {
  assert.ok(KEY_RE.test(KEY));
  assert.ok(!KEY_RE.test('sk-ant-123'));
  assert.ok(!KEY_RE.test('sk-or-curta'));
});

/** fs/cofre/fetch falsos. */
function harness({ vault = true, models = [free('big/nemotron-120b-a12b:free'), free('mid/llama-70b:free'), free('small/qwen-8b:free')], chat } = {}) {
  const files = new Map();
  const fs = {
    readFile: async (p, enc) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); const v = files.get(p); return enc ? String(v) : v; },
    writeFile: async (p, v) => { files.set(p, v); },
    rm: async (p) => { files.delete(p); }
  };
  const safeStorage = cofreFalso({ disponivel: () => vault, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') });
  const calls = [];
  const env = { usageMonthly: 0, keyStatus: 200, chat: chat || (() => ({ status: 200, json: { choices: [{ message: { content: 'Tudo certo por aqui.' } }] } })) };
  const resp = (status, json, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, json: async () => json });
  const fetch = async (url, init = {}) => {
    const u = url.replace('https://openrouter.ai/api/v1', '');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ u, body, auth: init.headers && init.headers.Authorization });
    if (u === '/key') return resp(env.keyStatus, { data: { is_free_tier: true, free_model_daily_requests: { used: 3, limit: 50, remaining: 47 }, usage_monthly: env.usageMonthly, limit_remaining: null } });
    if (u === '/models') return resp(200, { data: models, links: { next: null } });
    if (u === '/chat/completions') { const r = env.chat(body.model, body); return resp(r.status, r.json, r.headers); }
    if (u === '/auth/keys') return resp(200, { key: KEY });
    return resp(404, {});
  };
  const ia = createIa({ fs, path: require('node:path'), dir: '/dados', fetch, safeStorage, now: () => NOW, home: 'C:\\Users\\samuel', user: 'samuel', log: (...a) => process.env.DBG && console.log(...a) });
  return { ia, files, calls, env };
}

test('chave colada: conferida no OpenRouter, guardada cifrada, nunca em texto puro; sem cofre vale só na memória', async () => {
  const h = harness();
  await assert.rejects(h.ia.setKey('nada'), /sk-or-/);
  const s = await h.ia.setKey(KEY);
  assert.equal(s.connected, true); assert.equal(s.persistent, true);
  assert.equal(s.key.daily.remaining, 47);
  const stored = String(h.files.get(require('node:path').join('/dados', 'ia.bin')));
  assert.ok(stored.startsWith('enc:'));
  assert.ok(!String(h.files.get(require('node:path').join('/dados', 'ia.json')) || '').includes(KEY), 'a chave vazou para o arquivo público');

  const n = harness({ vault: false });
  const s2 = await n.ia.setKey(KEY);
  assert.equal(s2.connected, true); assert.equal(s2.persistent, false);
  assert.equal(n.files.has(require('node:path').join('/dados', 'ia.bin')), false);

  const bad = harness(); bad.env.keyStatus = 401;
  await assert.rejects(bad.ia.setKey(KEY), /não aceitou/);
});

test('perguntar: recomendado primeiro; pool ocupado pula para o próximo modelo sem repetir; texto sai sem dados pessoais', async () => {
  const h = harness({ chat: (model) => (model.startsWith('big/') ? { status: 429, json: { error: { code: 429, message: 'Rate limit exceeded', metadata: { provider_code: 'pool' } } } } : { status: 200, json: { choices: [{ message: { content: 'ok' } }] } }) });
  await h.ia.setKey(KEY);
  const out = await h.ia.ask([{ role: 'user', content: 'Meu log em C:\\Users\\samuel\\AppData mostra 192.168.0.10 e samuel@exemplo.com' }]);
  assert.equal(out.text, 'ok');
  assert.deepEqual(out.tried, ['big/nemotron-120b-a12b:free', 'mid/llama-70b:free']);
  const sent = h.calls.filter((c) => c.u === '/chat/completions').map((c) => c.body.messages[0].content);
  for (const text of sent) {
    assert.ok(!/samuel/i.test(text), text);
    assert.ok(!/192\.168/.test(text), text);
  }
  assert.equal((await h.ia.state()).usedToday, 1);
});

test('limite do dia da conta: para na hora (não tenta os outros) e fica parado até a meia-noite UTC', async () => {
  const h = harness({ chat: () => ({ status: 429, json: { error: { code: 429 } }, headers: { 'x-ratelimit-limit': '50', 'x-ratelimit-reset': String(NOW + 6 * 3600000) } }) });
  await h.ia.setKey(KEY);
  await assert.rejects(h.ia.ask([{ role: 'user', content: 'oi' }]), /cota grátis de hoje/);
  assert.equal(h.calls.filter((c) => c.u === '/chat/completions').length, 1);
  await assert.rejects(h.ia.ask([{ role: 'user', content: 'oi' }]), /cota grátis/);
  assert.equal(h.calls.filter((c) => c.u === '/chat/completions').length, 1, 'tentou de novo com a cota esgotada');
  assert.equal((await h.ia.state()).exhaustedUntil, Date.UTC(2026, 11, 5));
});

test('pago: desligado por padrão; ligado só entra quando os grátis falham e só abaixo do teto do mês', async () => {
  const models = [free('big/nemotron-120b-a12b:free'), paid('big/nemotron-120b-a12b')];
  const h = harness({ models, chat: (model) => (model.endsWith(':free') ? { status: 429, json: { error: { code: 429 } }, headers: { 'x-ratelimit-limit': '50' } } : { status: 200, json: { choices: [{ message: { content: 'pago' } }] } }) });
  await h.ia.setKey(KEY);
  await assert.rejects(h.ia.ask([{ role: 'user', content: 'oi' }]));
  await h.ia.setPaid({ on: true, capUsd: 2 });
  h.env.usageMonthly = 0.5;
  const out = await h.ia.ask([{ role: 'user', content: 'oi' }]);
  assert.equal(out.via, 'pago'); assert.equal(out.model, 'big/nemotron-120b-a12b');
  h.env.usageMonthly = 2.5; // passou do teto
  await assert.rejects(h.ia.ask([{ role: 'user', content: 'oi' }]), /cota grátis/);
  assert.match((await h.ia.state()).paidNotice, /mudar/);
});

test('o recomendado deixou de ser grátis: troca e avisa', async () => {
  // Da última vez o recomendado era o grande; na lista nova ele só existe pago.
  const h = harness({ models: [paid('big/nemotron-120b-a12b'), free('mid/llama-70b:free')] });
  h.files.set(require('node:path').join('/dados', 'ia.json'), JSON.stringify({ recommended: { id: 'big/nemotron-120b-a12b:free', name: 'big/nemotron-120b-a12b:free' } }));
  await h.ia.setKey(KEY);
  await h.ia.refreshModels(true);
  const s = await h.ia.state();
  assert.equal(s.recommended.id, 'mid/llama-70b:free');
  assert.equal(s.changed.from, 'big/nemotron-120b-a12b:free');
  assert.equal(s.changed.to, 'mid/llama-70b:free');
});

test('conectar pelo navegador (OAuth PKCE): troca o código pela chave no OpenRouter', async () => {
  const h = harness();
  const http = require('node:http');
  let opened = null;
  const files = h.files;
  const ia = createIa({
    fs: { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async () => {} },
    path: require('node:path'), dir: '/dados2', now: () => NOW,
    safeStorage: cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') }),
    fetch: async (url, init) => {
      const u = url.replace('https://openrouter.ai/api/v1', '');
      if (u === '/auth/keys') { const b = JSON.parse(init.body); assert.equal(b.code_challenge_method, 'S256'); assert.ok(b.code_verifier.length > 40); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ key: KEY }) }; }
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: { is_free_tier: true } }) };
    },
    createServer: http.createServer,
    openExternal: async (url) => {
      opened = new URL(url);
      const cb = new URL(opened.searchParams.get('callback_url'));
      assert.equal(cb.hostname, 'localhost');
      assert.equal(opened.searchParams.get('code_challenge_method'), 'S256');
      await new Promise((resolve) => { http.get(`${cb.href}?code=abc123&state=${opened.searchParams.get('state')}`, (res) => { res.resume(); res.on('end', resolve); }); });
    }
  });
  const s = await ia.connectOAuth();
  assert.equal(opened.origin + opened.pathname, 'https://openrouter.ai/auth');
  assert.equal(s.connected, true); assert.equal(s.source, 'oauth');
});

test('lista real (dez/2026): apelidos, modelos de música e modelos minúsculos não passam na frente', () => {
  const list = [
    free('liquid/lfm-3-1.7b:free'),
    free('google/gemma-4-31b-it:free'),
    free('~recursive/flint-latest:free', { alias_target: { slug: 'recursive/flint-v1.1' } }),
    free('google/lyria-3-pro-preview', { architecture: { input_modalities: ['text'], output_modalities: ['audio', 'text'] } })
  ];
  const ranked = Models.rankFree(list, NOW);
  assert.deepEqual(ranked.map((m) => m.id), ['google/gemma-4-31b-it:free', 'liquid/lfm-3-1.7b:free']);
  assert.ok(ranked[1].reasons.some((r) => /modelo pequeno \(1,7 bilhões/.test(r)));
});

test('connectedNow (para o Cortex): sem rede, responde na hora; segue a chave conectada e desconectada', async () => {
  const h = harness();
  assert.equal(h.ia.connectedNow(), false); // 1ª chamada só começa a ler o que está guardado
  await h.ia.setKey(KEY);
  assert.equal(h.ia.connectedNow(), true);
  await h.ia.disconnect();
  assert.equal(h.ia.connectedNow(), false);
  await h.ia.setKey(KEY);
  const reopened = harness(); for (const [k, v] of h.files) reopened.files.set(k, v);
  reopened.ia.connectedNow();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(reopened.ia.connectedNow(), true, 'a chave guardada cifrada não foi lida');
});
