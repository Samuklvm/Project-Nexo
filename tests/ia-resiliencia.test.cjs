'use strict';
// Fatia 18.5 (A2-p1 e A3-p2): a IA que já roda neste PC, o disjuntor de provedores, a falha dentro do HTTP 200 e a
// quarentena do OpenRouter pelo limit_source.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createIa } = require('../electron/ia.cjs');
const { createCircuitBreaker, BASE_MS, TETO_MS } = require('../electron/ia/circuit-breaker.cjs');
const { createQuotaGuard } = require('../electron/ia/quota-guard.cjs');
const { refinar } = require('../electron/ia/failover.cjs');
const { idsDe } = require('../electron/ia/discovery-api.cjs');
const P = require('../src/ia/providers.js');

const T0 = Date.UTC(2026, 11, 22, 15, 0, 0);
const MEIA_NOITE = Date.UTC(2026, 11, 23);
const KEY = `sk-or-${'v1-0123456789abcdef'.repeat(2)}`;
const GROQ = `gsk_${'AbCd0123'.repeat(5)}`;
const OLLAMA = 'http://127.0.0.1:11434';
const oi = [{ role: 'user', content: 'oi' }];
const gratis = (id) => ({ id, name: id, created: T0 / 1000 - 86400 * 30, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools'] });
const texto = (content) => ({ status: 200, json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });

const LIVRE = Object.freeze({ jogo: false, ociosoS: 3600, bateria: false, livre: 32 * 2 ** 30 });

/** local(url): a resposta de um servidor deste PC (nada = porta fechada). chat(url, modelo): a resposta de uma pergunta. */
function harness({ local = () => null, chat = () => texto('ok'), daily = null, files = new Map(), pc = LIVRE } = {}) {
  const env = { agora: T0, local, chat, daily, pc, chamadas: [] };
  const resp = ({ status = 200, json, headers = {}, eventos = null }) => ({
    ok: status < 300, status, json: async () => json,
    headers: { get: (n) => (eventos && n.toLowerCase() === 'content-type' ? 'text/event-stream' : headers[n.toLowerCase()] ?? null) },
    body: eventos && (async function* sse() { for (const e of eventos) yield Buffer.from(`data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`); }())
  });
  const fetch = async (url, init = {}) => {
    if (url.endsWith('/chat/completions')) { env.chamadas.push(url); const r = env.chat(url, JSON.parse(init.body).model); if (!r) throw new Error('ECONNREFUSED'); return resp(r); }
    if (url.endsWith('/api/chat')) return resp({ status: 404, json: {} }); // só imita a lista do Ollama: a pergunta vai pela porta comum
    if (url.startsWith('http://127.0.0.1')) { const r = env.local(url); if (!r) throw new Error('ECONNREFUSED'); return resp({ json: r }); }
    if (url.endsWith('/key')) return resp({ json: { data: { is_free_tier: true, free_model_daily_requests: env.daily } } });
    if (url.includes('groq')) return resp({ json: { data: [{ id: 'openai/gpt-oss-120b', context_window: 131072 }] } });
    return resp({ json: { data: [gratis('big/nemotron-120b-a12b:free'), gratis('mid/llama-70b:free')], links: { next: null } } });
  };
  const fs = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const abrir = () => createIa({ fs, path, dir: '/d', fetch, now: () => env.agora, estadoPC: () => env.pc, governo: { respiroMs: 0 }, safeStorage: cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).slice(4) }) });
  return Object.assign(env, { ia: abrir(), abrir, files });
}
const comOllama = (url) => (url === `${OLLAMA}/api/tags` ? { models: [{ name: 'gpt-oss:cloud', remote_host: 'https://ollama.com:443' }, { name: 'qwen3:8b' }] } : null);
const localDe = (s) => s.providers.at(-1);

test('IA local: acha o Ollama deste PC sem configurar, responde à pessoa e não grava nada', async () => {
  const h = harness({ local: comOllama, chat: (url) => texto(`de ${new URL(url).port}`) });
  const s = await h.ia.state();
  assert.equal(s.ready, true);
  assert.deepEqual([localDe(s).name, localDe(s).auto, localDe(s).model.id, localDe(s).modelCount], ['Ollama (neste PC)', true, 'qwen3:8b', 1]);
  const r = await h.ia.ask(oi);
  assert.deepEqual([r.text, r.via, r.model], ['de 11434', 'llamacpp', 'qwen3:8b']);
  assert.ok(![...h.files.keys()].some((f) => f.endsWith('ia-llamacpp.bin')), 'o endereço achado não vai para o disco');
});

test('IA local no fundo: a achada sozinha só com o PC livre e modelo de bolso; nunca liga o pensamento do Cortex', async () => {
  const h = harness({ local: (url) => comOllama(url) || (url === `${OLLAMA}/v1/models` ? { data: [{ id: 'qwen3:8b' }] } : null) });
  const fundo = () => h.ia.ask([{ role: 'user', content: `pensa ${h.agora += 1}` }], { freeOnly: true });
  await h.ia.state();
  assert.equal(h.ia.connectedNow(), false, 'sem a pessoa ligar uma IA, o Cortex não passa a pensar sozinho');
  for (const [motivo, muda] of [['jogo', { jogo: true }], ['não sei se é jogo', { jogo: null }], ['bateria', { bateria: true }], ['em uso', { ociosoS: 20 }], ['sem memória livre', { livre: 2 ** 30 }]]) {
    h.pc = { ...LIVRE, ...muda };
    await assert.rejects(fundo(), (e) => e.kind === 'ocupado', motivo); // eslint-disable-line no-await-in-loop
  }
  assert.equal(h.chamadas.length, 0);
  h.pc = { ...LIVRE, jogo: true };
  await assert.rejects(h.ia.ask(oi), (e) => e.kind === 'ocupado', 'no jogo, nem a pergunta da pessoa vai para uma IA que ela não ligou');
  h.pc = LIVRE;
  assert.equal((await fundo()).via, 'llamacpp');
  h.pc = { ...LIVRE, jogo: true };
  await h.ia.setProviderKey('llamacpp', OLLAMA);
  assert.equal(h.ia.connectedNow(), true, 'ligada à mão, ela conta como conectada mesmo enquanto espera');
  assert.equal((await h.ia.ask(oi)).via, 'llamacpp', 'a pessoa ligou e perguntou: responde');
  await assert.rejects(fundo(), (e) => e.kind === 'ocupado');
  h.pc = LIVRE;
  assert.equal((await fundo()).via, 'llamacpp');
});

test('IA local: servidor fechado sai da fila; desconectar vale até a pessoa ligar de novo', async () => {
  const h = harness({ local: comOllama });
  assert.equal(localDe(await h.ia.state()).connected, true);
  Object.assign(h, { local: () => null, chat: () => null });
  await assert.rejects(h.ia.ask(oi), (e) => e.kind === 'ocupado');
  assert.equal(localDe(await h.ia.state()).connected, false);

  const d = harness({ local: comOllama });
  await d.ia.state();
  assert.equal(localDe(await d.ia.disconnectProvider('llamacpp')).connected, false);
  d.agora += 3600000;
  assert.equal(localDe(await d.abrir().state()).connected, false, 'nem depois de reabrir o app');
});

test('modelo ":cloud" do Ollama não conta como local', () => {
  assert.deepEqual(idsDe('ollama', { models: [{ name: 'meu', remote_model: 'x' }, { name: 'b', remote_host: 'https://ollama.com' }, { name: 'c:7b' }] }), ['c:7b']);
  assert.deepEqual(P.rankLocal([{ id: 'gemma4:cloud' }, { id: 'gpt-oss:120b-cloud' }, { id: 'gemma4:12b' }]).map((m) => m.id), ['gemma4:12b']);
});

test('disjuntor: abre em 3 falhas seguidas, dobra a espera até o teto e fecha quando o servidor responde', () => {
  let agora = 0;
  const d = createCircuitBreaker({ now: () => agora });
  const cai = () => d.registrar('groq', { ok: false, status: 0 });
  cai(); cai();
  assert.equal(d.pode('groq'), true);
  d.registrar('groq', { ok: false, status: 429 }); // respondeu: está de pé
  cai(); cai();
  assert.equal(d.pode('groq'), true);
  d.registrar('groq', { ok: false, status: 503 });
  assert.equal(d.pode('groq'), false);
  assert.equal(d.pode('nvidia'), true);
  let espera = BASE_MS;
  for (let i = 0; i < 8; i += 1) {
    agora = d.estado().groq;
    assert.equal(d.pode('groq'), true, 'passado o tempo, testa de novo');
    cai();
    espera = Math.min(TETO_MS, espera * 2);
    assert.equal(d.estado().groq - agora, espera);
  }
  d.registrar('groq', { ok: true, status: 200 });
  assert.deepEqual([d.pode('groq'), d.estado()], [true, {}]);
});

test('fila: provedor fora do ar vai para o fim, e ainda é tentado quando ninguém mais responde', async () => {
  let fora = 'openrouter';
  const h = harness({ chat: (url) => (fora === 'todos' || url.includes(fora) ? null : texto('ok')) });
  await h.ia.setKey(KEY);
  await h.ia.setProviderKey('groq', GROQ);
  await h.ia.ask(oi); await h.ia.ask(oi); // dois modelos caem em cada: o disjuntor abre
  h.chamadas.length = 0;
  assert.equal((await h.ia.ask(oi)).via, 'groq');
  assert.equal(h.chamadas.length, 1, 'não esperou pelo OpenRouter');
  fora = 'groq';
  h.chamadas.length = 0;
  assert.equal((await h.ia.ask(oi)).via, 'gratis');
  assert.match(h.chamadas[0], /groq/);
});

test('HTTP 200 com erro dentro: o pedaço some e o próximo modelo responde, com e sem streaming', async () => {
  const falha = { message: { content: 'metade da resp' }, finish_reason: 'error', error: { code: 502, message: 'caiu', metadata: { error_type: 'provider_unavailable' } } };
  const casos = [
    { status: 200, json: { choices: [falha] } },
    { status: 200, json: { choices: [{ message: { content: 'metade' }, finish_reason: 'error' }] } },
    { status: 200, eventos: [{ choices: [{ delta: { content: '' }, error: falha.error }] }, '[DONE]'] },
    { status: 200, eventos: [{ error: falha.error, choices: [{ delta: { content: '' }, finish_reason: 'error' }] }] }
  ];
  for (const caso of casos) {
    const h = harness({ chat: (_url, modelo) => (modelo.startsWith('big/') ? caso : texto('inteira')) });
    await h.ia.setKey(KEY);
    const r = await h.ia.ask(oi);
    assert.deepEqual([r.text, r.tried.length, r.writers], ['inteira', 2, ['mid/llama-70b:free']]);
  }
});

test('429 sem cabeçalhos: o /key diz se foi o limite do minuto ou o do dia', async () => {
  const h = harness({ chat: () => ({ status: 429, json: { error: { code: 429, message: 'Rate limit exceeded', metadata: { error_type: 'rate_limit_exceeded' } } } }) });
  await h.ia.setKey(KEY);
  h.daily = { used: 12, limit: 50, remaining: 38 };
  await assert.rejects(h.ia.ask(oi), (e) => e.kind === 'por-minuto');
  assert.equal((await h.ia.state()).exhaustedUntil, 0, 'ainda tem perguntas hoje');
  h.daily = { used: 50, limit: 50, remaining: 0 };
  await assert.rejects(h.ia.ask(oi), (e) => e.kind === 'cota-diaria');
  assert.equal((await h.ia.state()).exhaustedUntil, MEIA_NOITE);
});

test('limite de gasto da chave (403): não é "chave recusada", vale depois de reabrir e uma chave nova libera', async () => {
  const files = new Map();
  const limite = () => ({ status: 403, json: { error: { code: 403, message: 'Key limit', metadata: { limit_source: 'openrouter_key_limit', resets_at: '2026-12-22T18:00:00Z' } } } });
  const h = harness({ files, chat: limite });
  await h.ia.setKey(KEY);
  await assert.rejects(h.ia.ask(oi), (e) => e.kind === 'cota-diaria' && /limite de gasto/.test(e.message));
  assert.equal((await h.ia.state()).exhaustedUntil, Date.UTC(2026, 11, 22, 18));
  h.chat = () => texto('voltou');
  const reaberto = h.abrir();
  h.chamadas.length = 0;
  await assert.rejects(reaberto.ask(oi), /limite de gasto/);
  assert.equal(h.chamadas.length, 0, 'nenhuma pergunta gasta à toa');
  await reaberto.setKey(KEY);
  assert.equal((await reaberto.ask(oi)).text, 'voltou');
});

test('sem crédito: a segunda pergunta do dia diz o motivo certo, e testar a conexão tenta de novo', async () => {
  const h = harness({ chat: () => ({ status: 402, json: { error: { code: 402, metadata: { limit_source: 'openrouter_credits' } } } }) });
  await h.ia.setKey(KEY);
  for (let i = 0; i < 2; i += 1) await assert.rejects(h.ia.ask(oi), (e) => e.kind === 'sem-credito'); // eslint-disable-line no-await-in-loop
  assert.equal(h.chamadas.length, 1);
  h.chat = () => texto('Funciona.');
  assert.equal((await h.ia.test()).text, 'Funciona.');
});

test('quarentena: respeita resets_at até a meia-noite, orçamento simultâneo só espera, moderação troca de modelo', () => {
  const q = createQuotaGuard({ now: () => T0 });
  const corpo = (metadata) => ({ error: { metadata } });
  q.falhou('openrouter', 'm', { status: 403, body: corpo({ limit_source: 'openrouter_workspace_budget', resets_at: '2027-01-01T00:00:00Z' }) });
  assert.deepEqual(q.quarentenaDa('openrouter'), { ate: MEIA_NOITE, fonte: 'openrouter_workspace_budget' });
  const outro = createQuotaGuard({ now: () => T0 });
  outro.carregar(JSON.parse(JSON.stringify(q.snapshot())));
  assert.equal(outro.pode('openrouter', 'm'), false);
  outro.liberar('openrouter');
  assert.equal(outro.pode('openrouter', 'm'), true);
  outro.carregar({ openrouter: { ate: T0 * 2 }, x: null });
  assert.equal(outro.quarentenaDa('openrouter').ate, T0 + 86400000, 'arquivo estragado não prende para sempre');
  const simultaneo = { status: 402, body: corpo({ limit_source: 'openrouter_in_flight_budget' }) };
  outro.liberar('openrouter');
  assert.equal(outro.falhou('openrouter', 'm', simultaneo).acao, 'esperar');
  assert.equal(outro.quarentenaDa('openrouter'), null);
  assert.equal(refinar({ kind: 'sem-credito', stop: true }, simultaneo, { now: T0 }).kind, 'por-minuto');
  const moderacao = refinar({ kind: 'chave', stop: true }, { status: 403, body: corpo({ reasons: ['x'], flagged_input: 'y' }) }, { now: T0 });
  assert.deepEqual([moderacao.kind, moderacao.stop, moderacao.retryOther], ['ocupado', false, true]);
});
