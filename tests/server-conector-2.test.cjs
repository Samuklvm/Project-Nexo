/* Conector do Claude (MCP + OAuth) no servidor do Nexo. Spec: docs/superpowers/specs/2026-11-17-conector-claude-design.md */
// Parte 2 de 3 de server-conector.test.cjs (dividido pela guarda de tamanho).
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
/** Põe alguém na equipe (pelo painel do dono) e conecta o Claude dessa pessoa. */
async function connectAs(env, email, role) {
  const owner = await env.panelCookie();
  const added = await env.call('POST', '/painel/api/equipe', { cookie: owner, headers: { 'x-nexo-painel': '1' }, body: { email, role } });
  assert.equal(added.status, 200);
  return connect(env, { email });
}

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
const READ_TOOLS = [['nexo_resumo', {}], ['nexo_usuarios', { dias: 30 }], ['nexo_erros', {}], ['nexo_erro', { assinatura: SIGS[0] }], ['nexo_telemetria', { dias: 30 }]];

test('ferramentas de leitura com dados de exemplo', async () => {
  const env = h.setup();
  await seed(env);
  const t = (await connect(env)).tokens.access_token;
  const list = (await rpc(env.call, t, 'tools/list')).data.result.tools.map((tool) => tool.name);
  for (const [name] of READ_TOOLS) assert.ok(list.includes(name), name);
  const resumo = (await callTool(env.call, t, 'nexo_resumo')).structuredContent;
  assert.equal(resumo.openErrors, 3);
  assert.ok(resumo.newUsers.days7 >= 2);
  assert.ok(Number.isFinite(resumo.agora));
  assert.equal(resumo.admin, undefined);
  const erros = (await callTool(env.call, t, 'nexo_erros')).structuredContent;
  assert.equal(erros.grupos.length, 3);
  for (const grupo of erros.grupos) { assert.equal(typeof grupo.pcs_com_contato, 'number'); assert.equal(grupo.emails, undefined); }
  assert.equal(erros.grupos.find((grupo) => grupo.signature === SIGS[0]).pcs_com_contato, 1);
  const erro = (await callTool(env.call, t, 'nexo_erro', { assinatura: SIGS[0] })).structuredContent;
  assert.match(erro.group.stack, /TypeError/);
  assert.equal(erro.reports[0].temContato, true);
  assert.equal(erro.reports[0].email, undefined);
  const tele = (await callTool(env.call, t, 'nexo_telemetria', { dias: 30 })).structuredContent;
  assert.equal(tele.installs, 2);
  assert.ok(tele.activeByDay.length >= 1);
  const usuarios = (await callTool(env.call, t, 'nexo_usuarios', { dias: '30' })).structuredContent;
  assert.ok(!('isError' in usuarios));
  assert.equal(usuarios.antigo.instalacoesVistas, 2, 'a contagem antiga (telemetria e erros) continua como referência');
  assert.equal(usuarios.github.impreciso, true);
  assert.ok(usuarios.funil && usuarios.retencao && usuarios.porDia);
});

test('nenhuma ferramenta devolve e-mail', async () => {
  const env = h.setup();
  await seed(env);
  const t = (await connect(env)).tokens.access_token;
  for (const [name, args] of READ_TOOLS) {
    const result = await callTool(env.call, t, name, args);
    assert.ok(!result.isError, `${name}: ${result.content?.[0]?.text}`);
    assert.doesNotMatch(JSON.stringify(result), EMAIL_RE, name);
  }
});

test('banco vazio: tudo responde, com listas vazias e zeros', async () => {
  const env = h.setup();
  const t = (await connect(env)).tokens.access_token;
  for (const [name, args] of READ_TOOLS.filter(([name]) => name !== 'nexo_erro')) {
    const result = await callTool(env.call, t, name, args);
    assert.ok(!result.isError, `${name}: ${result.content?.[0]?.text}`);
  }
  assert.deepEqual((await callTool(env.call, t, 'nexo_erros')).structuredContent.grupos, []);
  assert.equal((await callTool(env.call, t, 'nexo_telemetria')).structuredContent.installs, 0);
  const missing = await callTool(env.call, t, 'nexo_erro', { assinatura: 'ddddddddddddddd4' });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /não encontrado/);
});

test('argumentos com tipo errado viram valores válidos ou um erro claro', async () => {
  const env = h.setup();
  await seed(env);
  const t = (await connect(env)).tokens.access_token;
  const bad = await callTool(env.call, t, 'nexo_erro', { assinatura: 123 });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /Assinatura inválida/);
  assert.ok((await callTool(env.call, t, 'nexo_erros', { limite: -5 })).structuredContent.grupos.length <= 1);
  assert.equal((await callTool(env.call, t, 'nexo_erros', { status: 'qualquer' })).isError, true);
  assert.equal((await callTool(env.call, t, 'nexo_telemetria', { dias: 999 })).structuredContent.dias, 120);
  assert.equal((await callTool(env.call, t, 'nexo_usuarios', { dias: 'abc' })).structuredContent.dias, 30);
});

test('nexo_telemetria: listas cortadas em 15 e escolha de partes', async () => {
  const env = h.setup();
  for (let i = 0; i < 20; i += 1) {
    await env.call('POST', '/v1/telemetry', { body: { installId: `install-muitos-${String(i).padStart(6, '0')}`, version: `0.${i}.0`, platform: 'win32', data: { hw: { cpuVendor: 'AMD' } } } });
  }
  const t = (await connect(env)).tokens.access_token;
  const full = (await callTool(env.call, t, 'nexo_telemetria')).structuredContent;
  assert.equal(full.versions.length, 15);
  assert.equal(full.cortado.versions, 20);
  const only = (await callTool(env.call, t, 'nexo_telemetria', { partes: ['cpus'] })).structuredContent;
  assert.deepEqual(Object.keys(only).sort(), ['cpus', 'dias', 'installs', 'reports']);
  assert.ok(JSON.stringify(full).length <= 60000);
});

/* ---------- nexo_cruzar ---------- */
let cruzar;
test.before(async () => { cruzar = await import('../server/src/cruzar.js'); });
const fakeRow = (install, day, gpu, effects, fps, platform = 'win32') => ({ install_id: install, day, version: '0.11.3', platform, data: JSON.stringify({ hw: { gpuVendor: gpu }, settings: { effects }, perf: { skyFps: fps } }) });
const FAKE = [fakeRow('i-1', '2026-11-10', 'AMD', 'lite', 50), fakeRow('i-1', '2026-11-11', 'AMD', 'lite', 54), fakeRow('i-2', '2026-11-11', 'AMD', 'lite', 30),
  fakeRow('i-3', '2026-11-11', 'AMD', 'full', 60, 'linux'), fakeRow('i-4', '2026-11-11', 'NVIDIA', 'lite', 90)];

test('crossTab: PCs por dois campos (resumo mais recente de cada PC), filtro e medida', () => {
  const table = cruzar.crossTab(FAKE, { linha: 'gpu_marca', coluna: 'efeitos' });
  const cell = (l, c) => table.celulas.find((item) => item.l === l && item.c === c)?.n;
  assert.equal(cell('AMD', 'lite'), 2);
  assert.equal(cell('AMD', 'full'), 1);
  assert.equal(cell('NVIDIA', 'lite'), 1);
  assert.equal(table.total, 4, 'cada PC conta uma vez');
  const filtered = cruzar.crossTab(FAKE, { linha: 'gpu_marca', coluna: 'efeitos', filtro: { sistema: 'win32' } });
  assert.equal(filtered.total, 3);
  const alone = cruzar.crossTab(FAKE, { linha: 'efeitos' });
  assert.deepEqual(alone.grupos.find((item) => item.l === 'lite'), { l: 'lite', n: 3 });
  const fps = cruzar.crossTab(FAKE, { linha: 'gpu_marca', medida: 'fps_ceu' });
  const amd = fps.grupos.find((item) => item.l === 'AMD');
  assert.equal(amd.n, 4, 'a medida usa todos os resumos do período');
  assert.equal(amd.mediana, 50);
  assert.throws(() => cruzar.crossTab(FAKE, { linha: 'x' }), /Campo desconhecido: x\. Campos: .*gpu_marca/);
  assert.throws(() => cruzar.crossTab(FAKE, { linha: 'gpu_marca', medida: 'y' }), /Medida desconhecida: y/);
  assert.throws(() => cruzar.crossTab(FAKE, { linha: 'gpu_marca', filtro: { z: 1 } }), /Campo desconhecido: z/);
  const many = Array.from({ length: 70 }, (_, i) => fakeRow(`m-${i}`, '2026-11-11', `GPU ${i}`, 'lite', 60));
  const capped = cruzar.crossTab(many, { linha: 'gpu_marca', coluna: 'efeitos' });
  assert.equal(new Set(capped.celulas.map((item) => item.l)).size, 50);
  assert.equal(capped.outros, 20);
});

test('nexo_cruzar: limite de dias e catálogo na descrição', async () => {
  const env = h.setup();
  await seed(env);
  const t = (await connect(env)).tokens.access_token;
  const tool = (await rpc(env.call, t, 'tools/list')).data.result.tools.find((item) => item.name === 'nexo_cruzar');
  for (const name of [...Object.keys(cruzar.CAMPOS), ...Object.keys(cruzar.MEDIDAS)]) assert.ok(tool.description.includes(name), name);
  const result = (await callTool(env.call, t, 'nexo_cruzar', { linha: 'gpu_marca', coluna: 'efeitos', dias: 90 })).structuredContent;
  assert.equal(result.dias, 60);
  assert.equal(result.total, 2);
  const bad = await callTool(env.call, t, 'nexo_cruzar', { linha: 'nada' });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /Campo desconhecido/);
});

/* ---------- Marcar erros, histórico e o painel ---------- */
const panelApi = (call, cookie, method, path, body) => call(method, `/painel/api/${path}`, { cookie, headers: { 'x-nexo-painel': '1' }, body });

test('marcar erro pelo Claude: muda, registra em "O que o Claude fez" e respeita o papel', async () => {
  const env = h.setup();
  await seed(env);
  const t = (await connect(env)).tokens.access_token;
  const marked = await callTool(env.call, t, 'nexo_marcar_erro', { assinatura: SIGS[0], status: 'corrigido', versao: '0.11.4', nota: 'cache do sensor' });
  assert.ok(!marked.isError, marked.content?.[0]?.text);
  assert.equal(marked.structuredContent.antes.status, 'aberto');
  assert.equal(marked.structuredContent.depois.status, 'corrigido');
  assert.equal(marked.structuredContent.depois.fixed_in, '0.11.4');
  const row = await env.env.DB.prepare('SELECT status, fixed_in, note FROM error_groups WHERE signature = ?').bind(SIGS[0]).first();
  assert.deepEqual({ ...row }, { status: 'corrigido', fixed_in: '0.11.4', note: 'cache do sensor' });
  const noVersion = await callTool(env.call, t, 'nexo_marcar_erro', { assinatura: SIGS[1], status: 'corrigido' });
  assert.equal(noVersion.isError, true);
  assert.match(noVersion.content[0].text, /versão/);
  assert.equal((await callTool(env.call, t, 'nexo_marcar_erro', { assinatura: 'eeeeeeeeeeeeeee5', status: 'ignorado' })).isError, true);
  const actions = await env.env.DB.prepare('SELECT tool, target FROM claude_actions').all();
  assert.deepEqual(actions.results.map((item) => ({ ...item })), [{ tool: 'nexo_marcar_erro', target: SIGS[0] }]);
  const history = (await callTool(env.call, t, 'nexo_historico')).structuredContent;
  assert.equal(history.acoes.length, 1);
  assert.equal(history.acoes[0].mensagem, 'Falha ao ler sensores');
  assert.equal(history.acoes[0].depois.status, 'corrigido');
  assert.doesNotMatch(JSON.stringify(history), EMAIL_RE);
  const reader = await connectAs(env, 'leitor@exemplo.com', 'leitura');
  assert.equal((await callTool(env.call, reader.tokens.access_token, 'nexo_marcar_erro', { assinatura: SIGS[1], status: 'ignorado' })).isError, true);
  const tools = (await rpc(env.call, t, 'tools/list')).data.result.tools;
  const mark = tools.find((tool) => tool.name === 'nexo_marcar_erro');
  assert.equal(mark.annotations.readOnlyHint, false);
  assert.equal(mark.annotations.destructiveHint, false);
});

test('painel: o dono vê as conexões e o que o Claude fez, e revoga', async () => {
  const env = h.setup();
  await seed(env);
  const { tokens, cookie } = await connect(env);
  await callTool(env.call, tokens.access_token, 'nexo_marcar_erro', { assinatura: SIGS[2], status: 'ignorado', nota: 'ruído' });
  const view = await panelApi(env.call, cookie, 'GET', 'claude');
  assert.equal(view.status, 200);
  assert.equal(view.data.conexoes.length, 1);
  const connection = view.data.conexoes[0];
  assert.equal(connection.cliente, 'Claude');
  assert.equal(connection.autorizadoPor, h.ADMIN);
  assert.equal(connection.revogada, false);
  assert.ok(connection.chamadasHoje >= 1);
  assert.equal(view.data.acoes.length, 1);
  assert.equal(view.data.acoes[0].mensagem, 'Canal lento');
  const owner = await env.panelCookie();
  await panelApi(env.call, owner, 'POST', 'equipe', { email: 'colab@exemplo.com', role: 'colaborador' });
  const colab = await env.panelCookie('colab@exemplo.com');
  assert.equal((await panelApi(env.call, colab, 'GET', 'claude')).status, 403);
  assert.equal((await panelApi(env.call, cookie, 'POST', 'claude/revogar', { id: connection.id })).status, 200);
  assert.equal((await rpc(env.call, tokens.access_token, 'tools/list')).status, 401);
  assert.equal((await panelApi(env.call, cookie, 'GET', 'claude')).data.conexoes[0].revogada, true);
});

test('papel conferido a cada pedido: tirar a pessoa da equipe corta o Claude dela', async () => {
  const env = h.setup();
  const colab = await connectAs(env, 'colab@exemplo.com', 'colaborador');
  assert.equal((await rpc(env.call, colab.tokens.access_token, 'tools/list')).status, 200);
  const owner = await env.panelCookie();
  await panelApi(env.call, owner, 'POST', 'equipe/remover', { email: 'colab@exemplo.com' });
  assert.equal((await rpc(env.call, colab.tokens.access_token, 'tools/list')).status, 401);
});

test('limpeza diária do conector: vencidos e órfãos somem, o que vale fica', async () => {
  const env = h.setup();
  const { tokens } = await connect(env);
  const db = env.env.DB;
  const old = h.clock.now - 40 * 24 * 3600 * 1000;
  await db.prepare("INSERT INTO oauth_clients (client_id, name, redirect_uris, created_at) VALUES ('orfao-0000000000001', 'Claude', '[]', ?)").bind(h.clock.now - 8 * 24 * 3600 * 1000).run();
  await db.prepare("INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, challenge, email, scope, expires_at) VALUES ('velho', 'x', 'y', 'z', 'e', 'painel', ?)").bind(old).run();
  await db.prepare("INSERT INTO oauth_grants (grant_id, client_id, email, scope, created_at, revoked, revoked_at) VALUES ('g-revogada', 'x', 'e', 'painel', ?, 1, ?)").bind(old, h.clock.now - 31 * 24 * 3600 * 1000).run();
  await db.prepare("INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at) VALUES ('tok-velho', 'g-revogada', 'acesso', ?)").bind(old).run();
  await db.prepare("INSERT INTO claude_actions (at, grant_id, tool) VALUES (?, 'g', 'nexo_marcar_erro')").bind(h.clock.now - 181 * 24 * 3600 * 1000).run();
  await env.app.scheduled({}, env.env);
  const count = async (sql) => (await db.prepare(sql).first()).n;
  assert.equal(await count("SELECT COUNT(*) AS n FROM oauth_clients WHERE client_id = 'orfao-0000000000001'"), 0);
  assert.equal(await count("SELECT COUNT(*) AS n FROM oauth_codes WHERE code_hash = 'velho'"), 0);
  assert.equal(await count("SELECT COUNT(*) AS n FROM oauth_grants WHERE grant_id = 'g-revogada'"), 0);
  assert.equal(await count("SELECT COUNT(*) AS n FROM oauth_tokens WHERE token_hash = 'tok-velho'"), 0);
  assert.equal(await count('SELECT COUNT(*) AS n FROM claude_actions'), 0);
  assert.equal(await count('SELECT COUNT(*) AS n FROM oauth_clients'), 1, 'o cliente com conexão fica');
  assert.equal((await rpc(env.call, tokens.access_token, 'tools/list')).status, 200, 'a conexão que vale continua');
});

/* ---------- Correções da revisão final ---------- */
test('revisão: e-mail digitado numa nota do painel nunca sai pelo /mcp (filtro final em toda resposta)', async () => {
  const env = h.setup();
  await seed(env);
  const { tokens, cookie } = await connect(env);
  const t = tokens.access_token;
  await panelApi(env.call, cookie, 'POST', `erros/${SIGS[1]}`, { status: 'aberto', note: 'avisar fulano@exemplo.com quando sair' });
  await callTool(env.call, t, 'nexo_marcar_erro', { assinatura: SIGS[2], status: 'ignorado', nota: 'falei com beltrano@exemplo.org' });
  const all = [...READ_TOOLS, ['nexo_erro', { assinatura: SIGS[1] }], ['nexo_erro', { assinatura: SIGS[2] }], ['nexo_historico', {}], ['nexo_cruzar', { linha: 'gpu_marca', coluna: 'efeitos' }], ['nexo_marcar_erro', { assinatura: SIGS[1], status: 'aberto' }]];
  for (const [name, args] of all) {
    const result = await callTool(env.call, t, name, args);
    assert.ok(!result.isError, `${name}: ${result.content?.[0]?.text}`);
    assert.doesNotMatch(JSON.stringify(result), EMAIL_RE, name);
  }
  const note = (await callTool(env.call, t, 'nexo_erro', { assinatura: SIGS[1] })).structuredContent.group.note;
  assert.equal(note, 'avisar <e-mail> quando sair');
});
