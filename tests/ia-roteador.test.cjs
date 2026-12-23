'use strict';
// Fatia 17.5: OpenRouter em 1 clique (PKCE loopback), guarda de cota Zero-429, failover sem retry cego, telemetria viva,
// classificador de intenção, perfilador, roteador (troca de modelo entre etapas, anel de privacidade) e descoberta.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { createIa } = require('../electron/ia.cjs');
const { createOpenRouterOAuth, OAUTH_KEY_RE, CALLBACK_PATH } = require('../electron/ia/openrouter-oauth.cjs');
const { createQuotaGuard, lerCota, duracaoMs } = require('../electron/ia/quota-guard.cjs');
const { refinar } = require('../electron/ia/failover.cjs');
const { createHealthMeter } = require('../electron/ia/health-meter.cjs');
const { classificar } = require('../electron/ia/intent-classifier.cjs');
const { perfilEstatico, createProfiler } = require('../electron/ia/profiler.cjs');
const { createRouter, scrubDuplo, tokensPara } = require('../electron/ia/router.cjs');
const { createDiscovery, idsDe, validarIds, PLATAFORMAS, REMOVIDOS } = require('../electron/ia/discovery-api.cjs');

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const KEY = `sk-or-v1-${'0123456789abcdef'.repeat(4)}`;

test('A1: PKCE em loopback 127.0.0.1, verifier só na troca, state conferido e chave no formato exato', async () => {
  let pedido = null;
  let troca = null;
  const fetch = async (url, init) => { troca = { url, body: JSON.parse(init.body) }; return { ok: true, json: async () => ({ key: KEY }) }; };
  const oauth = createOpenRouterOAuth({
    createServer: http.createServer, fetch,
    openExternal: async (url) => {
      pedido = new URL(url);
      const cb = new URL(pedido.searchParams.get('callback_url'));
      assert.equal(cb.pathname, CALLBACK_PATH);
      assert.equal(cb.hostname, 'localhost');
      assert.equal(oauth.hasOAuthCallbackPending(), true);
      // um pedido em outro caminho é ignorado (404) e não encerra o login
      await new Promise((r) => http.get(`http://localhost:${cb.port}/outra`, (res) => { assert.equal(res.statusCode, 404); res.resume(); res.on('end', r); }));
      await new Promise((r) => http.get(`${cb.href}?code=abc&state=${pedido.searchParams.get('state')}`, (res) => { res.resume(); res.on('end', r); }));
    }
  });
  const primeiro = oauth.conectar();
  await assert.rejects(oauth.conectar(), /esperando/); // um login por vez
  const key = await primeiro;
  assert.equal(key, KEY);
  assert.equal(oauth.hasOAuthCallbackPending(), false);
  assert.equal(troca.url, 'https://openrouter.ai/api/v1/auth/keys');
  assert.equal(troca.body.code, 'abc');
  assert.equal(troca.body.code_challenge_method, 'S256');
  assert.equal(Buffer.from(troca.body.code_verifier, 'base64url').length, 32);
  assert.equal(pedido.searchParams.get('code_challenge'), crypto.createHash('sha256').update(troca.body.code_verifier).digest('base64url'));
  assert.ok(OAUTH_KEY_RE.test(KEY));
  assert.ok(!OAUTH_KEY_RE.test('sk-or-v1-curta'));
});

test('A1: state trocado e chave fora do formato são recusados', async () => {
  const mk = (key, state) => createOpenRouterOAuth({
    createServer: http.createServer,
    fetch: async () => ({ ok: true, json: async () => ({ key }) }),
    openExternal: async (url) => {
      const u = new URL(url);
      const cb = new URL(u.searchParams.get('callback_url'));
      await new Promise((r) => http.get(`${cb.href}?code=abc&state=${state || u.searchParams.get('state')}`, (res) => { res.resume(); res.on('end', r); }));
    }
  });
  await assert.rejects(mk(KEY, 'outro').conectar(), (e) => e.kind === 'state');
  await assert.rejects(mk('sk-or-v1-XYZ').conectar(), (e) => e.kind === 'chave');
});

test('A3-p1: cota lida dos cabeçalhos; fundo desvia abaixo de 15%; limit_source decide quarentena ou troca', () => {
  const groq = { 'x-ratelimit-limit-requests': '1000', 'x-ratelimit-remaining-requests': '900', 'x-ratelimit-limit-tokens': '6000', 'x-ratelimit-remaining-tokens': '600', 'x-ratelimit-reset-tokens': '7.66s' };
  const c = lerCota(groq, NOW);
  assert.equal(c.frac, 0.1);
  assert.equal(c.resetMs, 7660);
  assert.equal(duracaoMs('2m59.5s', NOW), 179500);
  const q = createQuotaGuard({ now: () => NOW });
  q.observar('groq', 'llama', groq);
  assert.equal(q.pode('groq', 'llama', { fundo: true }), false, 'fundo não usa com 10% da cota');
  assert.equal(q.pode('groq', 'llama'), true, 'a conversa ainda usa');
  const chave = q.falhou('openrouter', 'm:free', { status: 429, body: { error: { metadata: { limit_source: 'openrouter_key_limit' } } } });
  assert.equal(chave.acao, 'quarentena');
  assert.equal(chave.ate, Date.UTC(2026, 11, 17));
  assert.equal(q.pode('openrouter', 'outro:free'), false, 'a chave inteira fica em quarentena');
  const pool = q.falhou('nvidia', 'x', { status: 429, body: { error: { metadata: { limit_source: 'upstream_provider_shared_pool' } } } });
  assert.equal(pool.acao, 'trocar');
  assert.equal(q.pode('nvidia', 'x'), true);
});

test('failover: 402/403 nunca repetem; 429 upstream troca na hora; esperas com jitter; sem status = ocupado', () => {
  const base = { kind: 'erro', retryOther: false, stop: true, waitMs: 0 };
  const r402 = refinar(base, { status: 402 }, { plataforma: 'groq', now: NOW });
  assert.equal(r402.kind, 'sem-credito'); assert.equal(r402.retrySame, false); assert.equal(r402.stop, true);
  assert.equal(refinar(base, { status: 403 }, { now: NOW }).kind, 'chave');
  const up = refinar({ kind: 'cota-diaria', stop: true }, { status: 429, body: { error: { metadata: { limit_source: 'upstream_provider_shared_pool' } } } }, { now: NOW });
  assert.equal(up.kind, 'ocupado'); assert.equal(up.upstream, true); assert.equal(up.stop, false);
  const jit = refinar({ kind: 'limite-modelo', waitMs: 10000, retryOther: true }, { status: 429 }, { now: NOW, random: () => 1 });
  assert.equal(jit.waitMs, 13000);
  const semStatus = refinar(base, { timeout: true }, { now: NOW });
  assert.equal(semStatus.kind, 'ocupado'); assert.equal(semStatus.semStatus, true);
});

test('telemetria viva: EWMA de TTFT e tokens/s, taxas de 429/5xx/finish error e cota', () => {
  let t = NOW;
  const h = createHealthMeter({ now: () => t });
  h.registrar('groq', 'm', { ok: true, ttftMs: 100, tokens: 100, duracaoMs: 1100 });
  h.registrar('groq', 'm', { ok: false, status: 429, ttftMs: 200 });
  t += 1;
  h.registrar('groq', 'm', { ok: false, status: 200, finish: 'error', cota: 0.4 });
  const d = h.ler('groq', 'm');
  assert.equal(d.ttft, 130); // 100 + 0,3 × (200 − 100)
  assert.equal(d.tps, 100);
  assert.ok(d.e429 > 0 && d.eFinish > 0 && d.sucesso < 1);
  assert.equal(d.cota, 0.4);
  const h2 = createHealthMeter();
  h2.carregar(h.snapshot());
  assert.equal(h2.ler('groq', 'm').ttft, 130);
});

test('intenção local em menos de 2 ms, sem API', () => {
  assert.equal(classificar('abre o modo jogo pra mim').intencao, 'jarvis');
  assert.equal(classificar('meu pc está travando no jogo e o fps caiu').intencao, 'diagnostico');
  assert.equal(classificar('o que tem nessa imagem?', { imagem: true }).intencao, 'visao');
  assert.equal(classificar('escreve um script powershell que lista os drivers').intencao, 'codigo');
  assert.equal(classificar('qual a causa raiz disso?', { origem: 'cortex' }).intencao, 'reflexao');
  assert.equal(classificar('resuma esse texto em poucas palavras').intencao, 'resumo');
  assert.equal(classificar('oi, tudo bem?').intencao, 'chat');
  const texto = 'meu pc está lento quando abro o jogo, a temperatura sobe e às vezes dá tela azul '.repeat(10);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 200; i++) classificar(texto);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 200;
  assert.ok(ms < 2, `${ms} ms por pedido`);
});

test('perfilador: 5 eixos pelo catálogo, corrigidos pela telemetria e pelo micro-benchmark', async () => {
  const r1 = perfilEstatico({ id: 'deepseek/deepseek-r1-70b:free' });
  const coder = perfilEstatico({ id: 'mistral/codestral-latest', supported_parameters: ['tools'] });
  const vl = perfilEstatico({ id: 'qwen/qwen-2.5-vl-72b:free', architecture: { input_modalities: ['text', 'image'] }, context_length: 131072 });
  assert.ok(r1.raciocinio > coder.raciocinio);
  assert.ok(coder.codigo > r1.codigo && coder.ferramentas > r1.ferramentas);
  assert.ok(vl.visaoContexto >= 0.8);
  const respostas = ['{"ok":true,"soma":17}', '3000', 'Ela serve para guardar arquivos temporários que os programas usam.'];
  const p = createProfiler({ now: () => NOW, perguntarModelo: async () => respostas.shift() });
  const eixos = await p.sondar('groq', { id: 'llama' });
  assert.deepEqual(eixos, { ferramentas: 1, raciocinio: 1, visaoContexto: 1 });
  assert.equal(await p.sondar('groq', { id: 'llama' }), null, 'não sonda de novo antes de 7 dias');
});

test('roteador: troca de modelo entre etapas da mesma tarefa; anel Zero-Treino na frente; piso de tokens para <think>', () => {
  const groq = { id: 'groq', name: 'Groq', trains: false };
  const gemini = { id: 'gemini', name: 'Gemini', trains: true };
  const rapido = { id: 'llama-3.1-8b-instant', supported_parameters: ['tools', 'response_format'] };
  const fundo = { id: 'deepseek-r1-distill-llama-70b' };
  const h = createHealthMeter({ now: () => NOW });
  h.registrar('groq', rapido.id, { ok: true, ttftMs: 120 });
  h.registrar('groq', fundo.id, { ok: true, ttftMs: 4000 });
  const router = createRouter({ profiler: createProfiler({ health: h }), health: h, now: () => NOW });
  const cands = [{ provedor: groq, modelo: rapido }, { provedor: groq, modelo: fundo }];
  const ferramenta = router.ordenar(cands, { intencao: 'jarvis' });
  const causa = router.ordenar([...cands].reverse(), { intencao: 'reflexao' });
  assert.equal(ferramenta[0].modelo.id, rapido.id);
  assert.equal(causa[0].modelo.id, fundo.id);
  assert.equal(router.ultimaEscolha().intencao, 'reflexao');
  assert.ok(ferramenta[0].motivo.ttftMs === 120);
  const priv = router.ordenar([{ provedor: gemini, modelo: rapido }, { provedor: groq, modelo: fundo }], { intencao: 'jarvis', privado: true });
  assert.deepEqual(priv.map((c) => c.provedor.id), ['groq']);
  // aprende: um modelo que falha seguido desce
  for (let i = 0; i < 6; i++) router.recompensar('jarvis', 'groq', rapido.id, false);
  assert.equal(router.ordenar(cands, { intencao: 'jarvis' })[0].modelo.id, fundo.id);
  assert.equal(tokensPara('deepseek/deepseek-r1:free', 400), 2048);
  assert.equal(tokensPara('qwen/qwq-32b:free', 20000), 8192);
  assert.equal(tokensPara('meta/llama-3.3-70b:free', 400), 400);
  const scrub = scrubDuplo((t) => t.replace(/C:\\Users\\[^\\]+/g, 'C:\\Users\\<usuário>'), 'samuel');
  assert.equal(scrub('C:\\Users\\samuel\\x e Samuel disse'), 'C:\\Users\\<usuário>\\x e <usuário> disse');
});

test('descoberta: só listas oficiais; local em 250 ms; IDs pagos conferidos no /models; HF fora, Cerebras no fim', async () => {
  const fora = ['huggingface', 'puter', 'github', 'chutes', 'vercel', 'cohere', 'pollinations'];
  assert.deepEqual(REMOVIDOS.map((p) => p.id), fora);
  assert.ok(!PLATAFORMAS.some((p) => fora.includes(p.id)));
  assert.deepEqual(idsDe('ollama', { models: [{ name: 'llama3:8b' }] }), ['llama3:8b']);
  assert.deepEqual(idsDe('lista', ['a', { id: 'b' }]), ['a', 'b']);
  assert.deepEqual(validarIds([{ id: 'gpt-real' }, { id: 'gpt-ficticio' }], ['gpt-real', 'outro']).map((m) => m.id), ['gpt-real']);
  assert.equal(validarIds([{ id: 'x' }], []).length, 1, 'sem lista, não corta nada');
  const urls = [];
  const d = createDiscovery({ fetch: async (url) => { urls.push(url); if (url.startsWith('http://127.0.0.1')) throw new Error('recusado'); return { ok: true, json: async () => ({ data: [{ id: 'm1' }] }) }; } });
  const out = await d.varrer();
  assert.equal(out.find((p) => p.id === 'openrouter').estado, 'ok');
  assert.equal(out.find((p) => p.id === 'groq').estado, 'precisa-chave');
  assert.equal(out.find((p) => p.id === 'ollama').estado, 'indisponivel');
  assert.equal(out.at(-1).id, 'cerebras');
  assert.ok(urls.every((u) => /\/models|\/api\/tags/.test(u)), 'só endpoints de lista de modelos');
});

/** O Nexo de verdade (createIa) com fetch falso, para a fila inteira. */
function harness(chat, models) {
  const files = new Map();
  const fs = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const calls = [];
  const resp = (status, json, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, json: async () => json });
  const m = (id, extra = {}) => ({ id, name: id, created: NOW / 1000 - 86400 * 30, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools'], ...extra });
  const lista = (models || ['big/nemotron-120b-a12b:free', 'mid/llama-70b:free', 'small/qwen-8b:free']).map((x) => (typeof x === 'string' ? m(x) : m(x.id, x)));
  const fetch = async (url, init = {}) => {
    const u = url.replace('https://openrouter.ai/api/v1', '');
    const body = init.body ? JSON.parse(init.body) : null;
    if (u === '/key') return resp(200, { data: { is_free_tier: true } });
    if (u === '/models') return resp(200, { data: lista, links: { next: null } });
    if (u === '/chat/completions') { calls.push(body); const r = chat(body.model, body); return resp(r.status, r.json, r.headers); }
    return resp(404, {});
  };
  const ia = createIa({ fs, path: require('node:path'), dir: '/d', fetch, now: () => NOW, safeStorage: cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).slice(4) }) });
  return { ia, calls };
}
const okText = (t) => ({ status: 200, json: { choices: [{ message: { content: t } }] } });

test('fila: 429 do pool upstream troca de modelo sem repetir; limite da chave para tudo até a meia-noite UTC; 402 não insiste', async () => {
  const pool = harness((model) => (model.startsWith('big/') ? { status: 429, json: { error: { code: 429, message: 'busy', metadata: { limit_source: 'upstream_provider_shared_pool' } } } } : okText('ok')));
  await pool.ia.setKey(KEY);
  const out = await pool.ia.ask([{ role: 'user', content: 'oi' }]);
  assert.deepEqual(out.tried, ['big/nemotron-120b-a12b:free', 'mid/llama-70b:free']);

  const chave = harness(() => ({ status: 429, json: { error: { code: 429, message: 'limit', metadata: { limit_source: 'openrouter_key_limit' } } } }));
  await chave.ia.setKey(KEY);
  await assert.rejects(chave.ia.ask([{ role: 'user', content: 'oi' }]), (e) => e.kind === 'cota-diaria');
  assert.equal(chave.calls.length, 1, 'parou no primeiro: o limite é da chave, não do modelo');
  assert.equal((await chave.ia.state()).exhaustedUntil, Date.UTC(2026, 11, 17));

  const credito = harness(() => ({ status: 402, json: { error: { code: 402, message: 'credits' } } }));
  await credito.ia.setKey(KEY);
  await assert.rejects(credito.ia.ask([{ role: 'user', content: 'oi' }]), (e) => e.kind === 'sem-credito');
  assert.equal(credito.calls.length, 1);
});

test('fila: o roteador troca de modelo entre etapas e dá piso de tokens ao modelo que pensa', async () => {
  const h = harness(() => okText('feito'), [
    { id: 'fast/llama-3.1-8b-instant:free', supported_parameters: ['tools', 'response_format'] },
    { id: 'deep/deepseek-r1-70b:free', supported_parameters: [] }
  ]);
  await h.ia.setKey(KEY);
  const passo = await h.ia.ask([{ role: 'user', content: 'abre o modo jogo' }], { intencao: 'jarvis' });
  const causa = await h.ia.ask([{ role: 'user', content: 'por que o jogo travou?' }], { intencao: 'reflexao', maxTokens: 300 });
  assert.equal(passo.tried[0], 'fast/llama-3.1-8b-instant:free');
  assert.equal(causa.tried[0], 'deep/deepseek-r1-70b:free');
  assert.equal(causa.intencao, 'reflexao');
  assert.equal(h.calls.at(-1).max_tokens, 2048);
});

test('Zero-Scraping (item 41): a IA só fala com APIs oficiais; nada de cookie, sessão de navegador ou página de chat', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const pastas = ['electron/ia', 'src/ia', 'src/ia/providers'].map((p) => path.join(__dirname, '..', p));
  const arquivos = [path.join(__dirname, '..', 'electron', 'ia.cjs'), ...pastas.flatMap((d) => fs.readdirSync(d).filter((f) => /\.c?js$/.test(f)).map((f) => path.join(d, f)))];
  const proibido = /document\.cookie|['"]cookie['"]\s*:|chat\.openai\.com|chatgpt\.com|gemini\.google\.com\/app|claude\.ai\/chat|puppeteer|playwright|__Secure-|sessionKey/i;
  for (const f of arquivos) assert.ok(!proibido.test(fs.readFileSync(f, 'utf8')), path.relative(path.join(__dirname, '..'), f));
});
