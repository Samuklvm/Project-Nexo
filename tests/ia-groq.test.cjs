'use strict';
// IA na nuvem, fase 2, fatia 5: o Groq, o primeiro provedor grátis além do OpenRouter. A lista de modelos de conversa,
// a leitura das falhas (limite por modelo), a chave cifrada, a fila OpenRouter → Groq (inclusive no meio de uma
// resposta, continuando da mesma frase), o Groq sozinho e a costura da tela.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const P = require('../src/ia/providers.js');
const { createIa } = require('../electron/ia.cjs');

const NOW = Date.UTC(2026, 11, 8, 20, 0, 0);
const OR_KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef';
const GROQ_KEY = 'gsk_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd';
const read = (f) => require('./helpers/fontes.cjs').joined(f); // antigos monólitos: as partes juntas

const GROQ_MODELS = [
  { id: 'openai/gpt-oss-20b', active: true, context_window: 131072 },
  { id: 'whisper-large-v3', active: true, context_window: 448 },
  { id: 'openai/gpt-oss-120b', active: true, context_window: 131072 },
  { id: 'meta-llama/llama-prompt-guard-2-86m', active: true, context_window: 512 },
  { id: 'qwen/qwen3.8-27b', active: true, context_window: 131072 },
  { id: 'groq/compound', active: true, context_window: 131072 },
  { id: 'canopylabs/orpheus-v1-english', active: true, context_window: 4000 },
  { id: 'velho-70b', active: false, context_window: 8192 }
];

test('modelos do Groq: só os de conversa, do maior para o menor; voz, guardas, compound e inativos ficam de fora', () => {
  const ranked = P.rankGroq(GROQ_MODELS);
  assert.deepEqual(ranked.map((m) => m.id), ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b']);
  assert.ok(ranked[0].reasons.some((r) => r.c === 'params' && r.n === 120));
  assert.deepEqual(P.rankGroq(null), []);
  assert.ok(P.GROQ.keyRe.test(GROQ_KEY));
  assert.ok(!P.GROQ.keyRe.test(OR_KEY));
  assert.equal(P.GROQ.api, 'https://api.groq.com/openai/v1');
});

test('falhas do Groq: 429 deixa só aquele modelo de lado; chave para; capacidade e tamanho tentam outro', () => {
  const minute = P.classifyGroq({ status: 429, headers: { 'retry-after': '7' } });
  assert.deepEqual([minute.kind, minute.retryOther, minute.stop, minute.waitMs], ['limite-modelo', true, false, 7000]);
  assert.equal(P.classifyGroq({ status: 429, headers: { 'x-ratelimit-remaining-requests': '0' } }).waitMs, 3600000);
  assert.equal(P.classifyGroq({ status: 429, headers: {} }).waitMs, 60000);
  assert.equal(P.classifyGroq({ status: 401 }).kind, 'chave');
  assert.equal(P.classifyGroq({ status: 401 }).stop, true);
  for (const status of [413, 498, 503]) assert.equal(P.classifyGroq({ status }).retryOther, true, String(status));
  assert.equal(P.classifyGroq({ timeout: true }).kind, 'ocupado');
  assert.equal(P.classifyGroq({ status: 404 }).kind, 'modelo');
});

/** Cofre, disco e rede falsos; o Groq e o OpenRouter respondem como a pessoa mandar. */
function harness({ vault = true, orChat, groqChat, groqModelsStatus = 200 } = {}) {
  const files = new Map();
  const fsx = {
    readFile: async (p, enc) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); const v = files.get(p); return enc ? String(v) : v; },
    writeFile: async (p, v) => { files.set(p, v); },
    rm: async (p) => { files.delete(p); }
  };
  const safeStorage = cofreFalso({ disponivel: () => vault, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') });
  const calls = [];
  const resp = (status, json, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, json: async () => json });
  const free = (id) => ({ id, name: id, pricing: { prompt: '0', completion: '0' }, context_length: 131072, supported_parameters: ['tools'] });
  const fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    const groq = url.startsWith('https://api.groq.com/openai/v1');
    const u = url.replace('https://api.groq.com/openai/v1', '').replace('https://openrouter.ai/api/v1', '');
    calls.push({ groq, u, model: body && body.model, auth: init.headers && init.headers.Authorization, referer: init.headers && init.headers['HTTP-Referer'], body });
    if (groq) {
      if (u === '/models') return resp(groqModelsStatus, { data: GROQ_MODELS });
      if (u === '/chat/completions') { const r = (groqChat || (() => ({ status: 200, json: { choices: [{ message: { content: 'Resposta do Groq.' } }] } })))(body.model, body); return resp(r.status, r.json, r.headers); }
    } else {
      if (u === '/key') return resp(200, { data: { is_free_tier: true, free_model_daily_requests: { used: 1, limit: 50, remaining: 49 }, usage_monthly: 0, limit_remaining: null } });
      if (u === '/models') return resp(200, { data: [free('big/nemotron-120b-a12b:free'), free('mid/llama-70b:free')], links: { next: null } });
      if (u === '/chat/completions') { const r = (orChat || (() => ({ status: 200, json: { choices: [{ message: { content: 'Resposta do OpenRouter.' } }] } })))(body.model, body); return resp(r.status, r.json, r.headers); }
    }
    return resp(404, {});
  };
  const ia = createIa({ fs: fsx, path, dir: '/dados', fetch, safeStorage, now: () => NOW, home: 'C:\\Users\\samuel', user: 'samuel' });
  return { ia, files, calls };
}
const busy = () => ({ status: 429, json: { error: { code: 429, message: 'Rate limit exceeded', metadata: { provider_code: 'pool' } } } });

test('chave do Groq: conferida na lista de modelos, guardada cifrada à parte, recusada sem gravar nada', async () => {
  const h = harness();
  await assert.rejects(h.ia.setGroqKey('sk-or-nada'), /gsk_/);
  const s = await h.ia.setGroqKey(GROQ_KEY);
  assert.deepEqual([s.ready, s.connected, s.groq.connected, s.groq.persistent], [true, false, true, true]);
  assert.equal(s.groq.model.id, 'openai/gpt-oss-120b');
  assert.ok(String(h.files.get(path.join('/dados', 'ia-groq.bin'))).startsWith('enc:'));
  assert.ok(!String(h.files.get(path.join('/dados', 'ia.json')) || '').includes(GROQ_KEY), 'a chave vazou para o arquivo público');
  assert.equal(h.calls[0].auth, `Bearer ${GROQ_KEY}`);
  assert.equal(h.calls[0].referer, undefined, 'o Groq não recebe o cabeçalho do OpenRouter');
  assert.equal(h.ia.connectedNow(), true);
  // Um Nexo novo com o mesmo disco lembra a chave.
  const again = harness(); for (const [k, v] of h.files) again.files.set(k, v);
  assert.equal((await again.ia.state()).groq.connected, true);
  const off = await h.ia.disconnectGroq();
  assert.equal(off.groq.connected, false); assert.equal(off.ready, false);
  assert.equal(h.files.has(path.join('/dados', 'ia-groq.bin')), false);

  const bad = harness({ groqModelsStatus: 401 });
  await assert.rejects(bad.ia.setGroqKey(GROQ_KEY), /não aceitou/);
  assert.equal(bad.files.has(path.join('/dados', 'ia-groq.bin')), false);
});

test('Groq sozinho (sem OpenRouter): responde pelo Groq, com o texto já sem dados pessoais', async () => {
  const h = harness();
  await h.ia.setGroqKey(GROQ_KEY);
  const out = await h.ia.ask([{ role: 'user', content: 'Meu PC em C:\\Users\\samuel trava; chave gsk_12345678901234567890' }]);
  assert.equal(out.text, 'Resposta do Groq.');
  assert.equal(out.via, 'groq');
  assert.equal(out.model, 'openai/gpt-oss-120b');
  const chat = h.calls.find((c) => c.u === '/chat/completions');
  assert.equal(chat.groq, true);
  assert.equal(chat.body.stream, true);
  const sent = JSON.stringify(chat.body.messages);
  assert.ok(!sent.includes('samuel') && !sent.includes('gsk_1234'), sent);
  assert.equal((await h.ia.state()).groq.usedToday, 1);
});

test('fila: os grátis do OpenRouter ocupados, o Groq responde; um modelo do Groq no limite fica de lado e o próximo tenta', async () => {
  const h = harness({ orChat: busy, groqChat: (model) => (model === 'openai/gpt-oss-120b' ? { status: 429, json: { error: { message: 'Rate limit reached' } }, headers: { 'retry-after': '120' } } : { status: 200, json: { choices: [{ message: { content: 'Do Qwen.' } }] } }) });
  await h.ia.setKey(OR_KEY);
  await h.ia.setGroqKey(GROQ_KEY);
  const steps = [];
  const out = await h.ia.ask([{ role: 'user', content: 'oi' }], { onStep: (s) => steps.push(`${s.step}:${s.via}`) });
  assert.equal(out.text, 'Do Qwen.');
  assert.equal(out.via, 'groq');
  assert.deepEqual(out.tried, ['big/nemotron-120b-a12b:free', 'mid/llama-70b:free', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b']);
  assert.deepEqual(steps, ['perguntando:gratis', 'trocando:gratis', 'trocando:groq', 'trocando:groq']);
  // O modelo no limite fica de lado até o retry-after: a próxima pergunta já começa pelo Qwen.
  const s = await h.ia.state();
  assert.equal(s.groq.model.id, 'qwen/qwen3.8-27b');
  h.calls.length = 0;
  await h.ia.ask([{ role: 'user', content: 'de novo' }]);
  assert.ok(!h.calls.some((c) => c.groq && c.model === 'openai/gpt-oss-120b'), 'repetiu o modelo no limite');
});

test('fila no meio da resposta: o OpenRouter cai depois de escrever e o Groq continua da mesma frase', async () => {
  const sse = (events) => {
    const text = events.map((e) => (e === '[DONE]' ? 'data: [DONE]\n\n' : `data: ${JSON.stringify(e)}\n\n`)).join('');
    return { ok: true, status: 200, headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'text/event-stream' : null) }, body: (async function* () { yield Buffer.from(text); })(), json: async () => null };
  };
  const seen = [];
  // Troca o fetch do chat por um fluxo SSE: o OpenRouter manda um pedaço e falha no meio; o Groq continua.
  const ia = createIa({
    fs: { readFile: async () => { throw new Error('x'); }, writeFile: async () => {}, rm: async () => {} }, path, dir: '/d', now: () => NOW,
    safeStorage: cofreFalso({ disponivel: () => false }),
    fetch: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      const groq = new URL(url).host === 'api.groq.com';
      if (url.endsWith('/models') && groq) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: GROQ_MODELS }) };
      if (url.endsWith('/models')) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [{ id: 'a/m-70b:free', name: 'm', pricing: { prompt: '0', completion: '0' } }], links: {} }) };
      if (url.endsWith('/key')) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: {} }) };
      seen.push({ groq, messages: body.messages });
      if (!groq) return sse([{ choices: [{ delta: { content: 'O disco C estava quase cheio e ' } }] }, { error: { code: 502, message: 'provedor caiu' }, choices: [{ delta: {}, finish_reason: 'error' }] }]);
      return sse([{ choices: [{ delta: { content: 'estava quase cheio e o Windows paginava.' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }, '[DONE]']);
    }
  });
  await ia.setKey(OR_KEY);
  await ia.setGroqKey(GROQ_KEY);
  const out = await ia.ask([{ role: 'user', content: 'por que travou?' }]);
  assert.equal(out.text, 'O disco C estava quase cheio e o Windows paginava.');
  assert.deepEqual(out.writers, ['a/m-70b:free', 'openai/gpt-oss-120b']);
  assert.equal(out.resumed.length, 1);
  const cont = seen.find((c) => c.groq).messages;
  assert.equal(cont.at(-2).role, 'assistant');
  assert.match(cont.at(-2).content, /O disco C estava quase cheio e/);
});

test('Groq com a chave recusada (sem OpenRouter): avisa para colar uma chave nova', async () => {
  const h = harness({ groqChat: () => ({ status: 401, json: { error: { message: 'Invalid API Key' } } }) });
  await h.ia.setGroqKey(GROQ_KEY);
  await assert.rejects(h.ia.ask([{ role: 'user', content: 'oi' }]), /Groq recusou a chave/);
  assert.equal((await h.ia.state()).groq.invalid, true);
  assert.equal(h.ia.connectedNow(), false);
});

test('costura: IPC, preload, link da chave, cartão nos Ajustes e o "pelo Groq" na Conversa', () => {
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /registerIpcHandler\('ia:set-groq-key'/);
  assert.match(main, /registerIpcHandler\('ia:disconnect-groq'/);
  assert.match(main, /groqkeys: 'https:\/\/console\.groq\.com\/keys'/);
  const preload = read('preload.cjs');
  assert.match(preload, /iaSetGroqKey: \(key\) => call\('ia:set-groq-key', key\)/);
  assert.match(preload, /iaDisconnectGroq: \(\) => call\('ia:disconnect-groq'\)/);
  const view = read('src/view-ia.js');
  assert.match(view, /const groqCard = /);
  assert.match(view, /function providerCard/);
  assert.match(view, /data-ia="prov-key" data-prov="\$\{id\}"/);
  const conv = read('src/view-conversa.js');
  assert.match(conv, /PROV_NAMES\[via\] \? t\('[\w.]+', \{ nome: PROV_NAMES\[via\] \}\)/);
  assert.match(conv, /ready \?\? /);
});
