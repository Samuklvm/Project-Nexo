'use strict';
// IA na nuvem, 0.11.15: NVIDIA NIM, Google AI Studio (Gemini) e Mistral na fila depois do Groq. A lista de modelos de
// conversa de cada um, a leitura das falhas (o 429 do Gemini sem Retry-After, o limite da conta da NVIDIA e da Mistral),
// a ordem do plano (os que treinam com o que é enviado no fim), as chaves cifradas, o redator e a costura da tela.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../src/ia/providers.js');
const { createIa } = require('../electron/ia.cjs');

const NOW = Date.UTC(2026, 11, 9, 2, 0, 0); // 08/12 às 18 h no Pacífico (PST)
const KEYS = {
  groq: 'gsk_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd',
  nvidia: 'nvapi-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcdefghij',
  gemini: 'AIzaSyA1234567890abcdefghijklmnopqrstuv',
  mistral: 'falsa'.repeat(6) + 'Ab'  // montada em partes: chave de mentira, nada de padrão de chave real no código
};
const ROOT = path.join(__dirname, '..');
const read = (f) => require('./helpers/fontes.cjs').joined(f); // as partes juntas, quando o arquivo foi dividido

const NV_MODELS = [
  { id: 'nvidia/nv-embedqa-e5-v5' }, { id: 'meta/llama-3.3-70b-instruct' }, { id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1' },
  { id: 'nvidia/llama-3.2-nv-rerankqa-1b-v2' }, { id: 'meta/llama-3.2-11b-vision-instruct' }, { id: 'meta/llama-guard-4-12b' },
  { id: 'deepseek-ai/deepseek-v3.1' }, { id: 'meta/llama-3.1-8b-instruct' }, { id: 'bigcode/starcoder2-15b' }
];
const GEM_MODELS = [
  { id: 'models/gemini-2.5-flash' }, { id: 'models/gemini-embedding-001' }, { id: 'models/gemini-2.5-pro' }, { id: 'models/gemini-2.5-flash-lite' },
  { id: 'models/gemma-3-27b-it' }, { id: 'models/gemini-2.5-flash-preview-tts' }, { id: 'models/imagen-4.0-generate-001' }, { id: 'models/gemini-2.0-flash' }
];
const MI_MODELS = [
  { id: 'mistral-small-2506', max_context_length: 131072, capabilities: { completion_chat: true, function_calling: true } },
  { id: 'mistral-small-latest', max_context_length: 131072, capabilities: { completion_chat: true, function_calling: true } },
  { id: 'mistral-medium-latest', max_context_length: 131072, capabilities: { completion_chat: true, function_calling: true } },
  { id: 'mistral-embed', max_context_length: 8192, capabilities: { completion_chat: false } },
  { id: 'codestral-latest', max_context_length: 256000, capabilities: { completion_chat: true } },
  { id: 'open-mistral-7b', max_context_length: 32768, capabilities: { completion_chat: true }, deprecation: '2025-03-30' },
  { id: 'ministral-8b-latest', max_context_length: 131072, capabilities: { completion_chat: true } }
];

test('provedores: a fila na ordem do plano, os que treinam por último, e cada chave no seu formato', () => {
  assert.deepEqual(P.QUEUE.map((p) => p.id), ['groq', 'nvidia', 'cloudflare', 'zai', 'gemini', 'mistral', 'llamacpp']);
  assert.deepEqual(P.QUEUE.map((p) => p.trains), [false, false, false, false, true, true, false]);
  for (const p of P.QUEUE.filter((x) => KEYS[x.id])) {
    assert.ok(p.keyRe.test(KEYS[p.id]), p.id);
    for (const other of P.QUEUE.filter((x) => KEYS[x.id])) if (other !== p && other.id !== 'mistral') assert.ok(!other.keyRe.test(KEYS[p.id]) || p.id === 'mistral', `${other.id} aceitou ${p.id}`);
  }
  assert.equal(P.NVIDIA.api, 'https://integrate.api.nvidia.com/v1');
  assert.equal(P.GEMINI.api, 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(P.MISTRAL.api, 'https://api.mistral.ai/v1');
  assert.equal(P.byId('gemini'), P.GEMINI);
});

test('modelos da NVIDIA: só conversa (sem embeddings, rerank, visão, guarda e código), do maior para o menor', () => {
  const ids = P.rankNvidia(NV_MODELS).map((m) => m.id);
  assert.deepEqual(ids, ['nvidia/llama-3.1-nemotron-ultra-253b-v1', 'meta/llama-3.3-70b-instruct', 'deepseek-ai/deepseek-v3.1', 'meta/llama-3.1-8b-instruct']);
  assert.ok(P.rankNvidia(NV_MODELS)[0].reasons.some((r) => r.c === 'nvidiaNoTrain'));
});

test('modelos do Gemini: sem o "models/", sem embeddings, imagem e voz; Flash novo primeiro, Gemma por último', () => {
  const ids = P.rankGemini(GEM_MODELS).map((m) => m.id);
  assert.deepEqual(ids, ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemma-3-27b-it']);
});

test('modelos da Mistral: um por família (o "-latest"), sem embed, código e aposentados; Medium antes do Small', () => {
  const ids = P.rankMistral(MI_MODELS).map((m) => m.id);
  assert.deepEqual(ids, ['mistral-medium-latest', 'mistral-small-latest', 'ministral-8b-latest']);
  assert.ok(P.rankMistral(MI_MODELS)[0].reasons.some((r) => r.c === 'tools'));
  assert.equal(P.rank('mistral', MI_MODELS).length, 3);
  assert.deepEqual(P.rank('nada', MI_MODELS), []);
});

test('429 do Gemini sem Retry-After: o tempo vem do corpo (RetryInfo ou texto); o do dia espera a meia-noite do Pacífico', () => {
  const info = P.classify('gemini', { status: 429, headers: {}, body: [{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }] } }] }, NOW);
  assert.deepEqual([info.kind, info.scope, info.waitMs], ['limite-modelo', 'modelo', 37000]);
  const text = P.classify('gemini', { status: 429, body: { error: { message: 'Quota exceeded. Please retry in 12.4s.' } } }, NOW);
  assert.equal(text.waitMs, 12400);
  assert.equal(P.classify('gemini', { status: 429, body: { error: { message: 'Too many' } } }, NOW).waitMs, 60000);
  const daily = P.classify('gemini', { status: 429, body: { error: { details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } } }, NOW);
  // 08/12 18:00 PST -> meia-noite PST = 09/12 08:00 UTC.
  assert.equal(NOW + daily.waitMs, Date.UTC(2026, 11, 9, 8, 0, 0));
  assert.equal(P.nextPacificMidnight(Date.UTC(2026, 6, 1, 12, 0, 0)), Date.UTC(2026, 6, 2, 7, 0, 0), 'no verão, PDT');
  // Chave inválida no Gemini vem como 400.
  assert.equal(P.classify('gemini', { status: 400, body: [{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }] }).kind, 'chave');
  assert.equal(P.classify('gemini', { status: 400, body: { error: { message: 'Invalid argument' } } }).kind, 'modelo');
});

test('NVIDIA e Mistral: o 429 é da conta (pausa o provedor); a cota do mês da Mistral espera um dia', () => {
  const nv = P.classify('nvidia', { status: 429, headers: {} });
  assert.deepEqual([nv.kind, nv.scope, nv.waitMs], ['limite', 'provedor', 60000]);
  assert.equal(P.classify('nvidia', { status: 429, headers: { 'retry-after': '20' } }).waitMs, 20000);
  assert.equal(P.classify('mistral', { status: 429, body: { message: 'x', error: { message: 'Monthly token limit exceeded' } } }).waitMs, 86400000);
  assert.equal(P.classify('nvidia', { status: 401 }).kind, 'chave');
  assert.equal(P.classify('mistral', { timeout: true }).kind, 'ocupado');
  assert.equal(P.classify('nvidia', { status: 503 }).retryOther, true);
  // O Groq continua igual.
  assert.equal(P.classify('groq', { status: 429, headers: { 'retry-after': '7' } }).waitMs, 7000);
});

test('Gemini pensa pouco e ganha folga no limite; os outros não mudam o pedido', () => {
  assert.deepEqual(P.extraBody(P.GEMINI, 'gemini-2.5-flash', 400), { reasoning_effort: 'low', max_tokens: 1936 });
  assert.deepEqual(P.extraBody(P.GEMINI, 'gemma-3-27b-it', 400), {});
  assert.deepEqual(P.extraBody(P.NVIDIA, 'meta/llama-3.3-70b-instruct', 400), {});
});

/** Cofre, disco e rede falsos; cada provedor responde como o teste mandar. */
function harness({ chat = {}, modelsStatus = {} } = {}) {
  const files = new Map();
  const fsx = {
    readFile: async (p, enc) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); const v = files.get(p); return enc ? String(v) : v; },
    writeFile: async (p, v) => { files.set(p, v); },
    rm: async (p) => { files.delete(p); }
  };
  const safeStorage = cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') });
  const calls = [];
  const resp = (status, json, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, json: async () => json });
  const LISTS = { groq: [{ id: 'openai/gpt-oss-120b', active: true, context_window: 131072 }], nvidia: NV_MODELS, gemini: GEM_MODELS, mistral: MI_MODELS };
  const fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    const p = P.QUEUE.find((x) => url.startsWith(x.api));
    const u = p ? url.slice(p.api.length) : url.replace('https://openrouter.ai/api/v1', '');
    calls.push({ to: p ? p.id : 'openrouter', u, model: body && body.model, auth: init.headers && init.headers.Authorization, body });
    if (!p) return resp(404, {});
    if (u === '/models') return resp(modelsStatus[p.id] || 200, { data: LISTS[p.id] });
    if (u === '/chat/completions') {
      const r = (chat[p.id] || (() => ({ status: 200, json: { choices: [{ message: { content: `Resposta do ${p.name}.` } }] } })))(body.model, body);
      return resp(r.status, r.json, r.headers);
    }
    return resp(404, {});
  };
  const ia = createIa({ fs: fsx, path, dir: '/dados', fetch, safeStorage, now: () => NOW, home: 'C:\\Users\\samuel', user: 'samuel' });
  return { ia, files, calls };
}

test('chaves: cada provedor confere a sua, guarda cifrada à parte (ia-<id>.bin) e recusa a de outro', async () => {
  const h = harness();
  await assert.rejects(h.ia.setProviderKey('nvidia', KEYS.groq), /nvapi-/);
  await assert.rejects(h.ia.setProviderKey('inventado', KEYS.groq), /desconhecido/);
  for (const id of ['nvidia', 'gemini', 'mistral']) {
    // eslint-disable-next-line no-await-in-loop
    const s = await h.ia.setProviderKey(id, KEYS[id]);
    const st = s.providers.find((p) => p.id === id);
    assert.equal(st.connected, true, id);
    assert.ok(String(h.files.get(path.join('/dados', `ia-${id}.bin`))).startsWith('enc:'), id);
  }
  const s = await h.ia.state();
  assert.equal(s.ready, true);
  assert.deepEqual(s.providers.map((p) => [p.id, p.connected]), [['groq', false], ['nvidia', true], ['cloudflare', false], ['zai', false], ['gemini', true], ['mistral', true], ['llamacpp', false]]);
  assert.equal(s.providers.find((p) => p.id === 'gemini').model.id, 'gemini-2.5-flash');
  assert.equal(s.providers.find((p) => p.id === 'gemini').trains, true);
  assert.ok(!String(h.files.get(path.join('/dados', 'ia.json'))).includes(KEYS.gemini), 'a chave vazou para o arquivo público');
  assert.equal(h.calls.find((c) => c.to === 'gemini').auth, `Bearer ${KEYS.gemini}`);
  // Um Nexo novo com o mesmo disco lembra as chaves.
  const again = harness(); for (const [k, v] of h.files) again.files.set(k, v);
  assert.equal((await again.ia.state()).providers.filter((p) => p.connected).length, 3);
  const off = await h.ia.disconnectProvider('gemini');
  assert.equal(off.providers.find((p) => p.id === 'gemini').connected, false);
  assert.equal(h.files.has(path.join('/dados', 'ia-gemini.bin')), false);
  const bad = harness({ modelsStatus: { mistral: 401 } });
  await assert.rejects(bad.ia.setProviderKey('mistral', KEYS.mistral), /Mistral não aceitou/);
});

test('fila: NVIDIA no limite da conta pausa o provedor inteiro; o Gemini responde; a Mistral nem é chamada', async () => {
  const h = harness({ chat: { nvidia: () => ({ status: 429, json: { error: { message: 'Too Many Requests' } } }) } });
  for (const id of ['nvidia', 'gemini', 'mistral']) await h.ia.setProviderKey(id, KEYS[id]); // eslint-disable-line no-await-in-loop
  const steps = [];
  const out = await h.ia.ask([{ role: 'user', content: 'oi' }], { onStep: (s) => steps.push(`${s.step}:${s.via}`) });
  assert.equal(out.text, 'Resposta do Google AI Studio.');
  assert.equal(out.via, 'gemini');
  assert.deepEqual(out.tried, ['nvidia/llama-3.1-nemotron-ultra-253b-v1', 'gemini-2.5-flash'], 'a NVIDIA não tentou o segundo modelo');
  assert.deepEqual(steps, ['perguntando:nvidia', 'trocando:gemini']);
  const gemChat = h.calls.find((c) => c.to === 'gemini' && c.u === '/chat/completions');
  assert.equal(gemChat.body.reasoning_effort, 'low');
  assert.ok(!h.calls.some((c) => c.to === 'mistral' && c.u === '/chat/completions'));
  const s = await h.ia.state();
  const nv = s.providers.find((p) => p.id === 'nvidia');
  assert.equal(nv.model, null);
  // 60 s + jitter de até 20% e 1 s (failover.cjs: vários Nexos não voltam todos no mesmo segundo)
  assert.ok(nv.limitedUntil >= NOW + 60000 && nv.limitedUntil <= NOW + 60000 * 1.2 + 1000, String(nv.limitedUntil - NOW));
  // Na próxima pergunta, a NVIDIA pausada nem é chamada.
  h.calls.length = 0;
  await h.ia.ask([{ role: 'user', content: 'de novo' }]);
  assert.ok(!h.calls.some((c) => c.to === 'nvidia' && c.u === '/chat/completions'));
});

test('fila: um modelo do Gemini no limite do dia fica de lado até a meia-noite do Pacífico e o próximo tenta', async () => {
  const daily = { status: 429, json: [{ error: { code: 429, details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }] };
  const h = harness({ chat: { gemini: (model) => (model === 'gemini-2.5-flash' ? daily : { status: 200, json: { choices: [{ message: { content: 'Do Pro.' } }] } }) } });
  await h.ia.setProviderKey('gemini', KEYS.gemini);
  const out = await h.ia.ask([{ role: 'user', content: 'oi' }]);
  assert.equal(out.text, 'Do Pro.');
  const s = await h.ia.state();
  assert.equal(s.providers.find((p) => p.id === 'gemini').model.id, 'gemini-2.5-pro');
});

test('só a Mistral conectada, e ela recusa a chave: a mensagem diz qual provedor', async () => {
  const h = harness({ chat: { mistral: () => ({ status: 401, json: { message: 'Unauthorized' } }) } });
  await h.ia.setProviderKey('mistral', KEYS.mistral);
  await assert.rejects(h.ia.ask([{ role: 'user', content: 'oi' }]), /Mistral recusou a chave/);
  assert.equal(h.ia.connectedNow(), false);
});

test('Cloudflare: a conta vai no caminho, o token no Bearer, a lista vem de /ai/models/search (com "name")', () => {
  const key = `${'a1'.repeat(16)}:${'T'.repeat(40)}`;
  assert.ok(P.CLOUDFLARE.keyRe.test(key));
  assert.equal(P.apiOf(P.CLOUDFLARE, key), `https://api.cloudflare.com/client/v4/accounts/${'a1'.repeat(16)}/ai/v1`);
  assert.equal(P.tokenOf(P.CLOUDFLARE, key), 'T'.repeat(40));
  assert.match(P.modelsUrl(P.CLOUDFLARE, key), /\/ai\/models\/search\?task=Text%20Generation/);
  const list = P.modelsFrom({ success: true, result: [{ name: '@cf/meta/llama-3.1-8b-instruct', task: { name: 'Text Generation' } }, { name: '@cf/openai/gpt-oss-120b', task: { name: 'Text Generation' } }, { name: '@cf/baai/bge-large-en-v1.5', task: { name: 'Text Embeddings' } }] });
  assert.deepEqual(P.rankCloudflare(list).map((m) => m.id), ['@cf/openai/gpt-oss-120b', '@cf/meta/llama-3.1-8b-instruct']);
  assert.equal(P.rankCloudflare(list)[0].name, 'openai/gpt-oss-120b');
  // A cota do dia (neurons) volta à meia-noite UTC.
  const f = P.classify('cloudflare', { status: 429, body: { success: false, errors: [{ code: 4006, message: 'you have used up your daily free allocation of 10,000 neurons' }] } }, NOW);
  assert.equal(f.scope, 'provedor');
  assert.equal(NOW + f.waitMs, Date.UTC(2026, 11, 10, 0, 0, 0));
});

test('llama.cpp local: só endereço do próprio PC, sem Bearer, e no fim da fila', async () => {
  assert.ok(P.LOCAL.keyRe.test('http://127.0.0.1:8080'));
  assert.ok(P.LOCAL.keyRe.test('http://localhost:11434'));
  assert.ok(!P.LOCAL.keyRe.test('http://192.168.0.10:8080'), 'endereço de outra máquina');
  assert.ok(!P.LOCAL.keyRe.test('https://exemplo.com:8080'));
  assert.equal(P.apiOf(P.LOCAL, 'http://127.0.0.1:8080'), 'http://127.0.0.1:8080/v1');
  assert.equal(P.tokenOf(P.LOCAL, 'http://127.0.0.1:8080'), null);
  assert.equal(P.QUEUE.at(-1).id, 'llamacpp');
  const seen = [];
  const ia = createIa({
    fs: { readFile: async () => { throw new Error('x'); }, writeFile: async () => {}, rm: async () => {} }, path, dir: '/d', now: () => NOW,
    safeStorage: cofreFalso({ disponivel: () => false }),
    fetch: async (url, init = {}) => {
      seen.push({ url, auth: init.headers && init.headers.Authorization });
      if (url === 'http://127.0.0.1:8080/v1/models') return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [{ id: 'C:\\modelos\\qwen3-8b-q4.gguf' }] }) };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content: 'Do PC.' } }] }) };
    }
  });
  await assert.rejects(ia.setProviderKey('llamacpp', 'http://10.0.0.2:8080'), /neste PC/);
  const s = await ia.setProviderKey('llamacpp', 'http://127.0.0.1:8080/v1/');
  assert.equal(s.providers.at(-1).model.name, 'qwen3-8b-q4.gguf');
  const out = await ia.ask([{ role: 'user', content: 'oi' }]);
  assert.equal(out.text, 'Do PC.');
  assert.equal(out.via, 'llamacpp');
  assert.ok(seen.every((c) => c.auth === undefined), 'mandou Authorization para o llama-server');
});

test('redator: chaves da NVIDIA e do Google não saem do PC', () => {
  const h = harness();
  const out = h.ia._redact(`minha chave ${KEYS.nvidia} e ${KEYS.gemini}`);
  assert.ok(!out.includes('nvapi-AbCd') && !out.includes('AIzaSy'), out);
});

test('costura: IPC, preload, links das chaves, cartões nos Ajustes, nomes na Conversa e o mock', () => {
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /registerIpcHandler\('ia:set-provider-key'/);
  assert.match(main, /registerIpcHandler\('ia:disconnect-provider'/);
  for (const k of ['nvidiakeys', 'geminikeys', 'mistralkeys', 'cloudflarekeys', 'zaikeys', 'llamacpp']) assert.match(main, new RegExp(`${k}: 'https://`));
  const preload = read('preload.cjs');
  assert.match(preload, /iaSetProviderKey: \(id, key\) => call\('ia:set-provider-key', id, key\)/);
  assert.match(preload, /iaDisconnectProvider: \(id\) => call\('ia:disconnect-provider', id\)/);
  const view = read('src/view-ia.js');
  for (const id of ['nvidia', 'cloudflare', 'zai', 'gemini', 'mistral', 'llamacpp']) assert.match(view, new RegExp(`\\b${id}: \\{`));
  assert.match(view, /trainsNote/);
  const conv = read('src/view-conversa.js');
  assert.match(conv, /PROV_NAMES = \{ groq: 'Groq', nvidia: 'NVIDIA NIM', cloudflare: 'Cloudflare', zai: 'Z\.ai', gemini: 'Google AI Studio', mistral: 'Mistral', llamacpp: 'llama.cpp local' \}/);
  assert.match(read('src/ia/conversa.js'), /'groq', 'nvidia', 'cloudflare', 'zai', 'gemini', 'mistral', 'llamacpp', 'offline'\]\.includes\(m\.via\)/);
  assert.match(read('dev/mock-bridge.js'), /iaSetProviderKey: \(id, key\) => provOn\(id, key\)/);
});

test('chaves pagas: só depois de todos os grátis, com o teto local do mês; o custo vem dos tokens do provedor', async () => {
  const OPENAI_KEY = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';
  assert.ok(P.OPENAI.keyRe.test(OPENAI_KEY));
  assert.ok(!P.OPENAI.keyRe.test('sk-or-v1-0123456789abcdef0123456789abcdef'), 'a do OpenRouter não é da OpenAI');
  assert.equal(P.costUsd(P.OPENAI, 'gpt-6.2-sol', { inTokens: 1e6, outTokens: 1e5 }), 3);
  assert.equal(P.costUsd(P.OPENAI, 'gpt-6.2-sol', { inTexto: 'a'.repeat(4000), outTexto: 'b'.repeat(400) }), (1000 * 2 + 100 * 10) / 1e6);
  assert.deepEqual(P.extraBody(P.OPENAI, 'gpt-6.2-sol', 400), { stream_options: { include_usage: true } });

  const calls = [];
  const sse = (events) => ({ ok: true, status: 200, headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'text/event-stream' : null) }, body: (async function* () { yield Buffer.from(events.map((e) => (e === '[DONE]' ? 'data: [DONE]\n\n' : `data: ${JSON.stringify(e)}\n\n`)).join('')); })(), json: async () => null });
  const files = new Map();
  const ia = createIa({
    fs: { readFile: async (p) => { if (!files.has(p)) throw new Error('x'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } },
    path, dir: '/d', now: () => NOW,
    safeStorage: cofreFalso({ disponivel: () => true, cifrar: (x) => Buffer.from(`enc:${x}`), decifrar: (b) => String(b).replace(/^enc:/, '') }),
    fetch: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      if (new URL(url).hostname === '127.0.0.1') throw new Error('ECONNREFUSED'); // nenhuma IA local neste PC
      calls.push({ url, body, auth: init.headers && init.headers.Authorization });
      if (url.endsWith('/models')) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: url.includes('groq') ? [{ id: 'openai/gpt-oss-120b', context_window: 131072 }] : [{ id: 'gpt-6.2-sol' }, { id: 'gpt-6.1-terra' }, { id: 'gpt-6-luna' }] }) }; // o /models lista os três (item 68 confere os IDs)
      if (new URL(url).hostname === 'api.groq.com') return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({ error: { message: 'down' } }) };
      return sse([{ choices: [{ delta: { content: 'Resposta paga.' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 100000, completion_tokens: 20000 } }, '[DONE]']);
    }
  });
  await ia.setProviderKey('groq', KEYS.groq);
  await ia.setProviderKey('openai', OPENAI_KEY);
  // Sem teto: a chave paga nunca entra.
  await assert.rejects(ia.ask([{ role: 'user', content: 'oi' }]), /Groq/);
  assert.ok(!calls.some((c) => c.url === 'https://api.openai.com/v1/chat/completions'));
  let s = await ia.setByok({ capUsd: 1 });
  assert.equal(s.byok.capUsd, 1);
  const out = await ia.ask([{ role: 'user', content: 'oi' }]);
  assert.equal(out.text, 'Resposta paga.');
  assert.equal(out.via, 'pago');
  const chat = calls.find((c) => c.url === 'https://api.openai.com/v1/chat/completions');
  assert.equal(chat.body.model, 'gpt-6.2-sol');
  assert.deepEqual(chat.body.stream_options, { include_usage: true });
  s = await ia.state();
  assert.equal(s.byok.spentUsd, 0.4); // 100 mil × US$ 2/M + 20 mil × US$ 10/M
  // Teto quase no fim: o pior caso da próxima resposta não cabe, e ela não é chamada.
  await ia.setByok({ capUsd: 0.4005 });
  calls.length = 0;
  await assert.rejects(ia.ask([{ role: 'user', content: 'de novo' }]));
  assert.ok(!calls.some((c) => c.url === 'https://api.openai.com/v1/chat/completions'), 'passou do teto');
  // Trocar o modelo: só os da lista.
  s = await ia.setByok({ model: { openai: 'gpt-6-luna', googlepago: 'inventado' } });
  assert.equal(s.paidKeys.find((k) => k.id === 'openai').model, 'gpt-6-luna');
  assert.equal(s.paidKeys.find((k) => k.id === 'googlepago').model, 'gemini-3.8-flash');
  assert.ok(!ia._redact(`chave ${OPENAI_KEY}`).includes('sk-proj'), 'a chave da OpenAI vazou no redator');
});
