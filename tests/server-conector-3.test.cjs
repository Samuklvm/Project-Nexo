/* Conector do Claude (MCP + OAuth) no servidor do Nexo. Spec: docs/superpowers/specs/2026-11-17-conector-claude-design.md */
// Parte 3 de 3 de server-conector.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, ORIGIN } = require('./helpers/server-harness.cjs');

const CLAUDE_CB = 'https://claude.ai/api/mcp/auth_callback';
let h;
test.before(async () => { h = await createHarness(); });

const register = (call, redirectUris = [CLAUDE_CB], extra = {}) => call('POST', '/oauth/register', { body: { client_name: 'Claude', redirect_uris: redirectUris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', ...extra } });

/* ---------- Consentimento, código e tokens ---------- */
const nodeCrypto = require('node:crypto');
const VERIFIER_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
function pkce(length = 64) {
  // randomInt é uniforme (sem o viés do módulo sobre bytes aleatórios).
  const verifier = Array.from({ length }, () => VERIFIER_CHARS[nodeCrypto.randomInt(VERIFIER_CHARS.length)]).join('');
  return { verifier, challenge: nodeCrypto.createHash('sha256').update(verifier).digest('base64url') };
}
const authParams = (clientId, challenge, extra = {}) => ({ response_type: 'code', client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: challenge, code_challenge_method: 'S256', state: 'estado-123', scope: 'painel', resource: `${ORIGIN}/mcp`, ...extra });
const qs = (params) => new URLSearchParams(params).toString();
const approve = (call, cookie, params, decisao = 'autorizar', headers = { 'x-nexo-painel': '1' }) => call('POST', '/painel/api/conectar', { cookie, headers, body: { ...params, decisao } });

/** Do registro ao par de tokens, como o Claude faz. */
async function connect(env, { email } = {}) {
  const { call, panelCookie } = env;
  const client = (await register(call)).data;
  const cookie = await panelCookie(email);
  const { verifier, challenge } = pkce();
  const params = authParams(client.client_id, challenge);
  const answer = await approve(call, cookie, params);
  assert.equal(answer.status, 200, JSON.stringify(answer.data));
  const code = new URL(answer.data.location).searchParams.get('code');
  const tokens = await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CLAUDE_CB, client_id: client.client_id, resource: `${ORIGIN}/mcp` } });
  assert.equal(tokens.status, 200, JSON.stringify(tokens.data));
  return { client, cookie, tokens: tokens.data };
}

const rpc = (call, token, method, params, { id = 1, headers = {} } = {}) => call('POST', '/mcp', { token, headers: { accept: 'application/json, text/event-stream', ...headers }, body: { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) } });
const callTool = async (call, token, name, args = {}) => (await rpc(call, token, 'tools/call', { name, arguments: args })).data.result;

/* ---------- Ferramentas de leitura ---------- */
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const SIGS = ['aaaaaaaaaaaaaaa1', 'bbbbbbbbbbbbbbb2', 'ccccccccccccccc3'];
/** Dados de exemplo: 2 PCs com telemetria, 3 erros (um com o e-mail de quem aceitou). */
async function seed(env) {
  const { call, loginAs } = env;
  const tel = (installId, gpuVendor, effects) => call('POST', '/v1/telemetry', { body: { installId, version: '0.11.3', platform: 'win32', data: { hw: { cpuVendor: 'AMD', gpuVendor, cores: 12, ramGB: 16 }, settings: { effects }, perf: { skyFps: 58 }, usage: { views: { home: 3 } } } } });
  assert.equal((await tel('install-telem-000001', 'AMD', 'lite')).status, 200);
  assert.equal((await tel('install-telem-000002', 'NVIDIA', 'full')).status, 200);
  const person = await loginAs({ email: 'fulano@exemplo.com', sub: 'sub-fulano' });
  const report = (signature, message) => ({ signature, source: 'interface', level: 'erro', message, stack: `TypeError: ${message}\n    at f (view.js:1:1)`, context: '{"tela":"home"}', count: 2, firstAt: h.clock.now - 1000, lastAt: h.clock.now });
  await call('POST', '/v1/errors', { token: person.token, body: { installId: 'install-telem-000001', version: '0.11.3', platform: 'win32', includeEmail: true, reports: [report(SIGS[0], 'Falha ao ler sensores')] } });
  await call('POST', '/v1/errors', { body: { installId: 'install-telem-000002', version: '0.11.3', platform: 'linux', reports: [report(SIGS[1], 'Tela vazia'), report(SIGS[2], 'Canal lento')] } });
}


/* ---------- Marcar erros, histórico e o painel ---------- */
const panelApi = (call, cookie, method, path, body) => call(method, `/painel/api/${path}`, { cookie, headers: { 'x-nexo-painel': '1' }, body });

test('revisão: registro em massa não impede o Claude de se conectar (clientes sem conexão saem primeiro)', async () => {
  const env = h.setup();
  const { client } = await connect(env);
  for (let i = 0; i < 25; i += 1) assert.equal((await register(env.call)).status, 201, `registro ${i}`);
  const loose = await env.env.DB.prepare('SELECT COUNT(*) AS n FROM oauth_clients WHERE client_id NOT IN (SELECT client_id FROM oauth_grants)').first();
  assert.ok(loose.n <= 20);
  const kept = await env.env.DB.prepare('SELECT COUNT(*) AS n FROM oauth_clients WHERE client_id = ?').bind(client.client_id).first();
  assert.equal(kept.n, 1, 'o cliente que tem conexão nunca sai');
  const fresh = (await register(env.call)).data;
  const ok = await approve(env.call, await env.panelCookie(), authParams(fresh.client_id, pkce().challenge));
  assert.equal(ok.status, 200);
});

test('revisão: análises pesadas (telemetria e cruzamentos) têm limite diário próprio', async () => {
  const env = h.setup();
  await seed(env);
  const t = (await connect(env)).tokens.access_token;
  const grant = await env.env.DB.prepare('SELECT grant_id FROM oauth_grants').first();
  await env.env.DB.prepare('INSERT INTO rate (key, day, count) VALUES (?, ?, 100)').bind(`mcp-scan:${grant.grant_id}`, new Date(h.clock.now).toISOString().slice(0, 10)).run();
  for (const name of ['nexo_telemetria', 'nexo_cruzar']) {
    const result = await callTool(env.call, t, name, { linha: 'gpu_marca' });
    assert.equal(result.isError, true, name);
    assert.match(result.content[0].text, /análises pesadas/);
  }
  assert.ok(!(await callTool(env.call, t, 'nexo_resumo')).isError, 'o resto continua');
});

test('revisão: renovação repetida logo em seguida (resposta perdida) não derruba a conexão; reuso tardio derruba', async () => {
  const env = h.setup();
  const { client, tokens } = await connect(env);
  const refresh = (token) => env.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: token, client_id: client.client_id } });
  const first = await refresh(tokens.refresh_token);
  assert.equal(first.status, 200);
  h.tick(20 * 1000);
  const retry = await refresh(tokens.refresh_token);
  assert.equal(retry.status, 200, 'repetição dentro de 60 s: par novo');
  assert.equal((await rpc(env.call, retry.data.access_token, 'tools/list')).status, 200);
  assert.equal((await env.env.DB.prepare('SELECT revoked FROM oauth_grants').first()).revoked, 0);
  h.tick(61 * 1000);
  assert.equal((await refresh(tokens.refresh_token)).data.error, 'invalid_grant', 'reuso depois de 60 s');
  assert.equal((await env.env.DB.prepare('SELECT revoked FROM oauth_grants').first()).revoked, 1);
});

test('revisão: dias nulo ou vazio usa o padrão (30), não 1 dia', async () => {
  const env = h.setup();
  const t = (await connect(env)).tokens.access_token;
  assert.equal((await callTool(env.call, t, 'nexo_usuarios', { dias: null })).structuredContent.dias, 30);
  assert.equal((await callTool(env.call, t, 'nexo_telemetria', { dias: '' })).structuredContent.dias, 30);
  assert.equal((await callTool(env.call, t, 'nexo_cruzar', { linha: 'versao', dias: null })).structuredContent.dias, 30);
});

/* ---------- Pontos menores da revisão ---------- */
test('menores: renovação com resource de outro servidor é recusada', async () => {
  const env = h.setup();
  const { client, tokens } = await connect(env);
  const bad = await env.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id, resource: 'https://evil.example/mcp' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error, 'invalid_target');
  const ok = await env.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id, resource: `${ORIGIN}/mcp` } });
  assert.equal(ok.status, 200);
});

test('menores: conexão parada com a renovação vencida aparece como expirada e some na limpeza', async () => {
  const env = h.setup();
  await connect(env);
  h.tick(31 * 24 * 3600 * 1000);
  const view = await panelApi(env.call, await env.panelCookie(), 'GET', 'claude');
  assert.equal(view.data.conexoes[0].estado, 'expirada');
  assert.equal(view.data.conexoes[0].revogada, false);
  await env.app.scheduled({}, env.env);
  assert.equal((await env.env.DB.prepare('SELECT COUNT(*) AS n FROM oauth_grants').first()).n, 0);
  assert.equal((await env.env.DB.prepare('SELECT COUNT(*) AS n FROM oauth_clients').first()).n, 0, 'o cliente dela sai também (depois de 7 dias sem conexão)');
});

test('menores: página de autorização avisa contra golpe e mostra quando o pedido começou', async () => {
  const env = h.setup();
  const client = (await register(env.call)).data;
  const params = authParams(client.client_id, pkce().challenge);
  const html = await (await env.call('GET', `/painel/conectar?${qs(params)}`, { raw: true })).text();
  assert.match(html, /Só autorize se você acabou de clicar em Conectar/);
  h.tick(90 * 1000);
  const who = await env.call('GET', `/painel/api/conectar/quem?${qs(params)}`, { cookie: await env.panelCookie() });
  assert.equal(who.data.registradoHaSegundos, 90);
});

test('menores: resposta 202 também leva os cabeçalhos de segurança', async () => {
  const env = h.setup();
  const t = (await connect(env)).tokens.access_token;
  const note = await env.call('POST', '/mcp', { token: t, body: { jsonrpc: '2.0', method: 'notifications/initialized' }, raw: true });
  assert.equal(note.status, 202);
  assert.equal(note.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(note.headers.get('cache-control'), 'no-store');
});

test('menores: o detalhe do erro só leva as colunas conhecidas', async () => {
  const env = h.setup();
  await seed(env);
  await env.env.DB.prepare('ALTER TABLE error_groups ADD COLUMN segredo_futuro TEXT').run();
  await env.env.DB.prepare("UPDATE error_groups SET segredo_futuro = 'x'").run();
  const t = (await connect(env)).tokens.access_token;
  const group = (await callTool(env.call, t, 'nexo_erro', { assinatura: SIGS[0] })).structuredContent.group;
  assert.deepEqual(Object.keys(group).sort(), ['context', 'first_at', 'fixed_in', 'last_at', 'level', 'message', 'note', 'signature', 'source', 'stack', 'status']);
});

test('menores: falha do banco no cruzamento é erro interno, não erro de argumento', async () => {
  const env = h.setup();
  const t = (await connect(env)).tokens.access_token;
  const prepare = env.env.DB.prepare.bind(env.env.DB);
  env.env.DB.prepare = (sql) => { if (/FROM telemetry WHERE day >=/.test(sql)) throw new Error('D1_ERROR: banco fora do ar'); return prepare(sql); };
  const result = await callTool(env.call, t, 'nexo_cruzar', { linha: 'versao' });
  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, 'Erro interno ao rodar a ferramenta.');
});

test('menores: metadados anunciam o iss na resposta da autorização', async () => {
  const env = h.setup();
  assert.equal((await env.call('GET', '/.well-known/oauth-authorization-server')).data.authorization_response_iss_parameter_supported, true);
});

test('menores: "bearer" em minúsculas, PKCE errado gasta o código e nota vazia vira nula', async () => {
  const env = h.setup();
  await seed(env);
  const t = (await connect(env)).tokens.access_token;
  const lower = await env.call('POST', '/mcp', { headers: { authorization: `bearer ${t}` }, body: { jsonrpc: '2.0', id: 1, method: 'ping' } });
  assert.equal(lower.status, 200);
  const client = (await register(env.call)).data;
  const { verifier, challenge } = pkce();
  const code = new URL((await approve(env.call, await env.panelCookie(), authParams(client.client_id, challenge))).data.location).searchParams.get('code');
  const exchange = (v) => env.call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', code, code_verifier: v, redirect_uri: CLAUDE_CB, client_id: client.client_id } });
  assert.equal((await exchange(pkce().verifier)).data.error, 'invalid_grant');
  assert.equal((await exchange(verifier)).data.error, 'invalid_grant', 'depois de um verificador errado o código não vale mais');
  await callTool(env.call, t, 'nexo_marcar_erro', { assinatura: SIGS[0], status: 'ignorado', nota: 'algo' });
  await callTool(env.call, t, 'nexo_marcar_erro', { assinatura: SIGS[0], status: 'ignorado', nota: '   ' });
  assert.equal((await env.env.DB.prepare('SELECT note FROM error_groups WHERE signature = ?').bind(SIGS[0]).first()).note, null);
});

/* ---------- Contagem exata pelo conector ---------- */
test('contagem pelo conector: resumo, usuários e versões, sem código de PC nem e-mail', async () => {
  const env = h.setup();
  await seed(env);
  const codes = ['PC-1', 'PC-2', 'PC-3'].map((name) => require('node:crypto').createHash('sha256').update(`nexo-pc-v1|${name}`).digest('hex'));
  for (const pc of codes) await env.call('POST', '/v1/pulse', { body: { pc, version: '0.12.0', platform: 'win32' } });
  await env.call('POST', '/v1/install', { body: { pc: codes[0], event: 'instalou', version: '0.12.0', platform: 'win32' } });
  const stored = (await env.env.DB.prepare('SELECT pc FROM pcs').all()).results.map((row) => row.pc);
  const t = (await connect(env)).tokens.access_token;
  const list = (await rpc(env.call, t, 'tools/list')).data.result.tools;
  const versoesTool = list.find((tool) => tool.name === 'nexo_versoes');
  assert.ok(versoesTool);
  assert.equal(versoesTool.annotations.readOnlyHint, true);
  const resumo = (await callTool(env.call, t, 'nexo_resumo')).structuredContent;
  assert.equal(resumo.contagem.funil.abriram, 3);
  assert.ok(resumo.contagem.retencao.d1);
  const usuarios = (await callTool(env.call, t, 'nexo_usuarios', { dias: 30 })).structuredContent;
  assert.equal(usuarios.funil.instalaram, 3);
  assert.deepEqual(usuarios.porDia.ativos.map((row) => row.n), [3]);
  const versoes = (await callTool(env.call, t, 'nexo_versoes')).structuredContent;
  assert.equal(versoes.maisNova, '0.12.0');
  for (const result of [resumo, usuarios, versoes]) {
    const text = JSON.stringify(result);
    for (const code of [...codes, ...stored]) assert.ok(!text.includes(code), 'nenhum código de PC sai pelo conector');
    assert.doesNotMatch(text, EMAIL_RE);
  }
});

/* ---------- Vigias de erro pelo conector ---------- */
test('vigias pelo conector: nexo_vigias por tipo e avisosAbertos no resumo, sem e-mail', async () => {
  const env = h.setup();
  await seed(env);
  const s1 = 'f1f1f1f1f1f1f1f1';
  const s2 = 'f2f2f2f2f2f2f2f2';
  await env.call('POST', '/v1/errors', { body: { installId: 'install-vigia-00000001', version: '0.11.4', platform: 'win32', includeEmail: true, contactEmail: 'alguem@exemplo.com', reports: [
    { signature: s1, source: 'interface', level: 'aviso', message: 'Os sensores de temperatura pararam de responder', context: JSON.stringify({ tela: 'home', vigia: 'sensores-sumiram', minutos: 5 }), count: 2, firstAt: h.clock.now, lastAt: h.clock.now },
    { signature: s2, source: 'principal', level: 'aviso', message: 'O servidor recusou a contagem de uso deste PC', context: JSON.stringify({ status: 400, vigia: 'contagem-recusada' }), count: 1, firstAt: h.clock.now, lastAt: h.clock.now }
  ] } });
  const t = (await connect(env)).tokens.access_token;
  const tool = (await rpc(env.call, t, 'tools/list')).data.result.tools.find((item) => item.name === 'nexo_vigias');
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, true);
  const out = (await callTool(env.call, t, 'nexo_vigias', { dias: 7 })).structuredContent;
  assert.deepEqual(out.vigias.map((v) => v.vigia).sort(), ['contagem-recusada', 'sensores-sumiram']);
  const resumo = (await callTool(env.call, t, 'nexo_resumo')).structuredContent;
  assert.equal(resumo.avisosAbertos, 2);
  assert.doesNotMatch(JSON.stringify(out), EMAIL_RE);
});

/* ---------- Painel Admin 2.0 pelo conector (0.11.17, item 55) ---------- */
test('admin 2.0 pelo conector: frota, triagem, sync e flags respondem pelo servidor, sem e-mail', async () => {
  const env = h.setup();
  await seed(env);
  const owner = await env.panelCookie();
  await env.call('POST', '/painel/api/flags', { cookie: owner, headers: { 'x-nexo-painel': '1' }, body: { key: 'conector.flag', rollout: 20 } });
  const t = (await connect(env)).tokens.access_token;
  const list = (await rpc(env.call, t, 'tools/list')).data.result.tools;
  for (const name of ['nexo_frota', 'nexo_triagem', 'nexo_sync', 'nexo_flags']) assert.equal(list.find((tool) => tool.name === name)?.annotations.readOnlyHint, true, name);
  const frota = (await callTool(env.call, t, 'nexo_frota')).structuredContent;
  assert.ok('crashFree7' in frota && Array.isArray(frota.porVersao));
  const tri = (await callTool(env.call, t, 'nexo_triagem', { avisos: true })).structuredContent;
  assert.ok(Array.isArray(tri.grupos));
  assert.equal((await callTool(env.call, t, 'nexo_sync')).structuredContent.deltas24h, 0);
  const flags = (await callTool(env.call, t, 'nexo_flags')).structuredContent;
  assert.deepEqual(flags.flags.map((f) => [f.key, f.enabled, f.rollout]), [['conector.flag', true, 20]]);
  assert.doesNotMatch(JSON.stringify([frota, tri, flags]), EMAIL_RE);
});
