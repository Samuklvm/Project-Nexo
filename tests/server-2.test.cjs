/* Servidor do Nexo (Cloudflare Worker) testado no Node: D1 simulado em SQLite e um "Google" com chave RSA de teste. */
// Parte 2 de 2 de server.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createD1 } = require('../server/test/d1-sqlite.cjs');

const CLIENT_ID = '123-teste.apps.googleusercontent.com';
const ADMIN = 'criador@exemplo.com';
let mod; let google; let validate;
let keyPair; let jwk;
let clock = Date.UTC(2026, 10, 6, 15, 0, 0);

const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function idToken(claims = {}, { kid = 'kid-1', key = keyPair.privateKey } = {}) {
  const header = b64url(Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })));
  const payload = b64url(Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'sub-1', email: 'pessoa@exemplo.com', email_verified: true, name: 'Pessoa', iat: Math.floor(clock / 1000), exp: Math.floor(clock / 1000) + 3600, ...claims })));
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, Buffer.from(`${header}.${payload}`)));
  return `${header}.${payload}.${b64url(signature)}`;
}

function setup() {
  const env = { DB: createD1(), SESSION_SECRET: 's'.repeat(48), DATA_KEY: 'd'.repeat(48), GOOGLE_CLIENT_IDS: CLIENT_ID, ADMIN_EMAILS: ADMIN };
  let certFetches = 0;
  const fetchImpl = async (url) => { certFetches += 1; assert.equal(url, google.GOOGLE_CERTS); return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'public, max-age=20000' } }); };
  const app = mod.createApp({ fetchImpl, now: () => clock });
  const call = async (method, path, { body, token, headers = {}, raw = false } = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) { init.body = typeof body === 'string' ? body : JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
    if (token) init.headers.authorization = `Bearer ${token}`;
    const response = await app.fetch(new Request(`https://nexo-api.exemplo.workers.dev${path}`, init), env, { waitUntil() {} });
    if (raw) return response;
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data, headers: response.headers };
  };
  const loginAs = async (claims = {}, deviceId = 'pc-aaaaaaaa') => (await call('POST', '/v1/auth/google', { body: { idToken: await idToken(claims), deviceId } })).data;
  return { env, app, call, loginAs, certFetches: () => certFetches };
}

test.before(async () => {
  mod = await import('../server/src/app.js');
  google = await import('../server/src/google.js');
  validate = await import('../server/src/validate.js');
  keyPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'kid-1', alg: 'RS256', use: 'sig' };
});
test.beforeEach(() => google.resetGoogleKeys());

test('equipe: o dono adiciona e tira pessoas; cada papel só faz o que pode; tirar corta o acesso na hora', async () => {
  const { call, loginAs } = setup();
  const enterPanel = async (session) => {
    const link = await call('POST', '/v1/admin/link', { token: session.token });
    if (link.status !== 200) return { status: link.status };
    const enter = await call('GET', `/painel/entrar?c=${new URL(link.data.url).searchParams.get('c')}`, { raw: true });
    return { status: enter.status, cookie: enter.headers.get('set-cookie')?.split(';')[0] };
  };
  const owner = await loginAs({ sub: 'sub-dono', email: ADMIN }, 'pc-dono0000');
  const ownerPanel = await enterPanel(owner);
  const post = (cookie, route, body) => call('POST', `/painel/api/${route}`, { headers: { cookie, 'x-nexo-painel': '1' }, body });
  // Ainda fora da equipe.
  const helper = await loginAs({ sub: 'sub-ajudante', email: 'ajudante@exemplo.com' }, 'pc-ajud0000');
  assert.equal((await enterPanel(helper)).status, 403);
  assert.equal((await post(ownerPanel.cookie, 'equipe', { email: 'nao-e-email', role: 'leitura' })).status, 400);
  assert.equal((await post(ownerPanel.cookie, 'equipe', { email: ADMIN, role: 'leitura' })).status, 400, 'o dono não vira leitura');
  assert.equal((await post(ownerPanel.cookie, 'equipe', { email: 'ajudante@exemplo.com', role: 'dono' })).status, 400, 'não dá para criar outro dono pelo painel');
  assert.equal((await post(ownerPanel.cookie, 'equipe', { email: 'Ajudante@Exemplo.com', role: 'leitura' })).status, 200);
  const helperPanel = await enterPanel(helper);
  assert.equal(helperPanel.status, 302);
  const resumo = await call('GET', '/painel/api/resumo', { headers: { cookie: helperPanel.cookie } });
  assert.equal(resumo.data.role, 'leitura');
  assert.deepEqual(resumo.data.permissions, ['ver']);
  // Leitura: vê o erro, mas não os e-mails e não muda nada.
  const user = await loginAs();
  await call('POST', '/v1/errors', { token: user.token, body: { installId: 'install-0000000011', version: '0.9.0', includeEmail: true, reports: [{ signature: 'abababababababab', message: 'Falhou' }] } });
  const detail = await call('GET', '/painel/api/erros/abababababababab', { headers: { cookie: helperPanel.cookie } });
  assert.deepEqual(detail.data.emails, []);
  assert.equal(detail.data.emailsHidden, true);
  assert.equal((await post(helperPanel.cookie, 'erros/abababababababab', { status: 'ignorado' })).status, 403);
  assert.equal((await call('GET', '/painel/api/equipe', { headers: { cookie: helperPanel.cookie } })).status, 403);
  assert.equal((await post(helperPanel.cookie, 'equipe', { email: 'outro@exemplo.com', role: 'colaborador' })).status, 403, 'só o dono mexe na equipe');
  // Colaborador: muda status e vê e-mails, mas não mexe na equipe.
  await post(ownerPanel.cookie, 'equipe', { email: 'ajudante@exemplo.com', role: 'colaborador' });
  assert.equal((await post(helperPanel.cookie, 'erros/abababababababab', { status: 'ignorado' })).status, 200);
  assert.deepEqual((await call('GET', '/painel/api/erros/abababababababab', { headers: { cookie: helperPanel.cookie } })).data.emails, ['pessoa@exemplo.com']);
  assert.equal((await call('GET', '/painel/api/chaves', { headers: { cookie: helperPanel.cookie } })).status, 403);
  // Tirar da equipe: a sessão do painel para de valer na hora.
  assert.equal((await post(ownerPanel.cookie, 'equipe/remover', { email: 'ajudante@exemplo.com' })).status, 200);
  assert.equal((await call('GET', '/painel/api/resumo', { headers: { cookie: helperPanel.cookie } })).status, 401);
  const team = await call('GET', '/painel/api/equipe', { headers: { cookie: ownerPanel.cookie } });
  assert.deepEqual(team.data.owners, [ADMIN]);
  assert.deepEqual(team.data.members, []);
});

test('chaves de acesso: só leitura dos erros, sem e-mails, aparecem uma vez e podem ser revogadas', async () => {
  const { call, loginAs, env } = setup();
  const owner = await loginAs({ sub: 'sub-dono', email: ADMIN }, 'pc-dono0000');
  const link = await call('POST', '/v1/admin/link', { token: owner.token });
  const cookie = (await call('GET', `/painel/entrar?c=${new URL(link.data.url).searchParams.get('c')}`, { raw: true })).headers.get('set-cookie').split(';')[0];
  const created = await call('POST', '/painel/api/chaves', { headers: { cookie, 'x-nexo-painel': '1' }, body: { label: 'Relatórios no GitHub' } });
  assert.match(created.data.key, /^nexo_[\w-]{30,}$/);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM tool_keys WHERE key_hash = ?').get(created.data.key).n, 0, 'a chave em si não fica guardada');
  const listed = await call('GET', '/painel/api/chaves', { headers: { cookie } });
  assert.equal(listed.data.keys[0].key, undefined);
  assert.equal(listed.data.keys[0].key_hash, undefined);
  const user = await loginAs();
  await call('POST', '/v1/errors', { token: user.token, body: { installId: 'install-0000000012', version: '0.9.0', includeEmail: true, reports: [{ signature: 'cdcdcdcdcdcdcdcd', message: 'Quebrou feio', stack: 'Error\n    at x (a.js:1:1)', count: 2 }] } });
  const tools = await call('GET', '/v1/tools/errors', { headers: { authorization: `Bearer ${created.data.key}` } });
  assert.equal(tools.status, 200);
  assert.equal(tools.data.groups[0].message, 'Quebrou feio');
  assert.equal(tools.data.groups[0].occurrences, 2);
  assert.doesNotMatch(JSON.stringify(tools.data), /pessoa@exemplo\.com/, 'sem e-mails de usuários');
  assert.equal((await call('GET', '/v1/tools/errors', { headers: { authorization: 'Bearer nexo_chave-falsa-chave-falsa-chave-falsa' } })).status, 401);
  assert.equal((await call('GET', '/v1/tools/errors', { token: user.token })).status, 401, 'token de usuário não serve');
  await call('POST', '/painel/api/chaves/revogar', { headers: { cookie, 'x-nexo-painel': '1' }, body: { id: created.data.id } });
  assert.equal((await call('GET', '/v1/tools/errors', { headers: { authorization: `Bearer ${created.data.key}` } })).status, 401, 'revogada');
});

test('rotina de relatórios: cria, atualiza e fecha issues pela assinatura', async () => {
  const tools = await import('../server/tools/relatorios.mjs');
  const group = { signature: '0123456789abcdef', message: 'Quebrou\n  feio', status: 'aberto', level: 'erro', source: 'interface', occurrences: 3, installs: 2, versions: '0.9.0', platforms: 'win32', first_at: 1, last_at: 2, stack: 'Error\n```x', context: '{"tela":"lab"}' };
  const created = tools.plan([group], []);
  assert.equal(created[0].type, 'create');
  assert.equal(created[0].title, 'Quebrou feio');
  assert.match(created[0].body, /<!-- nexo:0123456789abcdef -->/);
  assert.doesNotMatch(created[0].body.split('```')[1] || '', /```/);
  const issue = { number: 7, title: created[0].title, body: created[0].body };
  assert.deepEqual(tools.plan([group], [issue]), [], 'nada mudou: nada a fazer');
  assert.equal(tools.plan([{ ...group, occurrences: 9 }], [issue])[0].type, 'update');
  assert.deepEqual(tools.plan([], [issue]), [{ type: 'close', number: 7 }], 'corrigido no painel: fecha');
  assert.equal(tools.issueTitle({ ...group, status: 'reaberto' }), '[voltou] Quebrou feio');
});

test('telemetria: esquema fechado por categoria, números sempre finitos e parcial de hoje', async () => {
  const { call, env } = setup();
  const clean = validate.cleanTelemetry;
  // A16: nomes pessoais em qualquer nível somem; A24: número finito que estoura no arredondamento some.
  const out = clean({ hw: { email: 'x@exemplo.test', password: 'segredo', cores: 8, displays: [{ w: 1920, h: 1080, nome: 'Samuel' }] }, perf: { cpuFocus: 1e308, cpuBack: 2.34567 },
    usage: { views: { home: 2, email: 3, senha: 1, 'a b': 4 } }, diag: { ipc: { 'system.snapshot': { n: 2, e: 0, ms: 4, max: 9, extra: 'x' } } }, extra: { a: 1 } });
  assert.deepEqual(out, { hw: { cores: 8, displays: [{ w: 1920, h: 1080 }] }, usage: { views: { home: 2 } }, perf: { cpuBack: 2.346 }, diag: { ipc: { 'system.snapshot': { n: 2, e: 0, ms: 4, max: 9 } } } });
  const walk = (value) => { if (typeof value === 'number') assert.ok(Number.isFinite(value)); else if (value && typeof value === 'object') Object.values(value).forEach(walk); };
  walk(clean({ health: { cpu: Number.MAX_VALUE, mem: -Number.MAX_VALUE, gpu: 1e9, disk: 1e10 }, bottleneck: { gpu: { busyP50: 1e300 } } }));
  // Parcial: só hoje; um completo substitui o parcial, um parcial nunca substitui o completo.
  const body = { installId: 'install-parcial-0001', version: '0.11.1', platform: 'win32' };
  const today = new Date(clock).toISOString().slice(0, 10);
  const yesterday = new Date(clock - 86400000).toISOString().slice(0, 10);
  assert.equal((await call('POST', '/v1/telemetry', { body: { ...body, day: yesterday, partial: true, data: { usage: { views: { home: 1 } } } } })).status, 400);
  assert.equal((await call('POST', '/v1/telemetry', { body: { ...body, day: today, partial: true, data: { usage: { views: { home: 1 } } } } })).status, 200);
  assert.equal(env.DB.raw.prepare('SELECT partial FROM telemetry').get().partial, 1);
  assert.equal((await call('POST', '/v1/telemetry', { body: { ...body, day: today, data: { usage: { views: { home: 5 } } } } })).status, 200);
  assert.equal((await call('POST', '/v1/telemetry', { body: { ...body, day: today, partial: true, data: { usage: { views: { home: 2 } } } } })).status, 200);
  const row = env.DB.raw.prepare('SELECT partial, data FROM telemetry').get();
  assert.equal(row.partial, 0);
  assert.equal(JSON.parse(row.data).usage.views.home, 5, 'o completo ficou');
});

test('usuários novos: instalação conta na primeira vez que aparece, não a cada atualização', async () => {
  const { call, env, loginAs } = setup();
  const send = (installId, version) => call('POST', '/v1/telemetry', { body: { installId, version, platform: 'win32', data: { usage: { views: { home: 1 } } } } });
  await send('install-novo-000001', '0.11.0');
  clock += 86400000;
  await send('install-novo-000001', '0.11.1'); // atualizou: continua a mesma instalação
  await send('install-novo-000002', '0.11.1');
  await call('POST', '/v1/errors', { body: { installId: 'install-novo-000003', version: '0.11.1', reports: [{ signature: 'abcdefabcdef0123', message: 'x', count: 1 }] } });
  const installs = env.DB.raw.prepare('SELECT install_id, first_version, last_version, via FROM installs ORDER BY install_id').all().map((row) => ({ ...row }));
  assert.deepEqual(installs, [
    { install_id: 'install-novo-000001', first_version: '0.11.0', last_version: '0.11.1', via: 'telemetria' },
    { install_id: 'install-novo-000002', first_version: '0.11.1', last_version: '0.11.1', via: 'telemetria' },
    { install_id: 'install-novo-000003', first_version: '0.11.1', last_version: '0.11.1', via: 'erros' }
  ]);
  // No painel: 3 nos últimos 7 dias, 2 hoje.
  const owner = await loginAs({ sub: 'sub-dono', email: ADMIN });
  const link = await call('POST', '/v1/admin/link', { token: owner.token });
  const enter = await call('GET', new URL(link.data.url).pathname + new URL(link.data.url).search, { raw: true });
  const cookie = enter.headers.get('set-cookie').split(';')[0];
  const resumo = await call('GET', '/painel/api/resumo', { headers: { cookie } });
  assert.equal(resumo.data.newUsers.days7, 3);
  assert.equal(resumo.data.newUsers.today, 2);
  assert.ok(resumo.data.newUsers.perDay.length >= 1);
});

test('e-mail nos erros: o da sessão é confirmado; o informado pelo app fica marcado como não confirmado', async () => {
  const { call, env, loginAs } = setup();
  const report = { signature: '0123456789abcdef', message: 'falhou', count: 1 };
  await call('POST', '/v1/errors', { body: { installId: 'install-email-00001', version: '0.11.1', includeEmail: true, contactEmail: 'Amiga@Exemplo.com', reports: [report] } });
  let row = env.DB.raw.prepare('SELECT email, email_verified FROM error_reports').get();
  assert.deepEqual({ ...row }, { email: 'amiga@exemplo.com', email_verified: 0 });
  await call('POST', '/v1/errors', { body: { installId: 'install-email-00002', version: '0.11.1', includeEmail: false, contactEmail: 'outra@exemplo.com', reports: [report] } });
  assert.equal(env.DB.raw.prepare("SELECT email FROM error_reports WHERE install_id = 'install-email-00002'").get().email, null, 'sem marcar, sem e-mail');
  await call('POST', '/v1/errors', { body: { installId: 'install-email-00003', version: '0.11.1', includeEmail: true, contactEmail: 'nao é email', reports: [report] } });
  assert.equal(env.DB.raw.prepare("SELECT email FROM error_reports WHERE install_id = 'install-email-00003'").get().email, null);
  const person = await loginAs();
  await call('POST', '/v1/errors', { token: person.token, body: { installId: 'install-email-00001', version: '0.11.1', includeEmail: true, contactEmail: 'falso@exemplo.com', reports: [report] } });
  row = env.DB.raw.prepare("SELECT email, email_verified FROM error_reports WHERE install_id = 'install-email-00001'").get();
  assert.deepEqual({ ...row }, { email: 'pessoa@exemplo.com', email_verified: 1 }, 'a sessão vale mais que o corpo');
  await call('POST', '/v1/errors', { body: { installId: 'install-email-00001', version: '0.11.1', includeEmail: true, contactEmail: 'trocado@exemplo.com', reports: [report] } });
  assert.equal(env.DB.raw.prepare("SELECT email FROM error_reports WHERE install_id = 'install-email-00001'").get().email, 'pessoa@exemplo.com', 'um não confirmado não troca um confirmado');
});

test('desmarcar "incluir meu e-mail" tira o e-mail dos relatórios que aquele PC mandou (e só dele)', async () => {
  const { call, env } = setup();
  const report = { signature: '0123456789abcdef', message: 'falhou', count: 1 };
  await call('POST', '/v1/errors', { body: { installId: 'install-esquecer-001', version: '0.11.1', includeEmail: true, contactEmail: 'amiga@exemplo.com', reports: [report] } });
  await call('POST', '/v1/errors', { body: { installId: 'install-manter-0001', version: '0.11.1', includeEmail: true, contactEmail: 'outra@exemplo.com', reports: [report] } });
  const answer = await call('POST', '/v1/errors/forget-email', { body: { installId: 'install-esquecer-001' } });
  assert.equal(answer.status, 200);
  assert.equal(answer.data.cleared, 1);
  assert.equal(env.DB.raw.prepare("SELECT email FROM error_reports WHERE install_id = 'install-esquecer-001'").get().email, null);
  assert.equal(env.DB.raw.prepare("SELECT email FROM error_reports WHERE install_id = 'install-manter-0001'").get().email, 'outra@exemplo.com', 'outro PC não muda');
  assert.equal(env.DB.raw.prepare("SELECT count FROM error_reports WHERE install_id = 'install-esquecer-001'").get().count, 1, 'o relatório continua, só sem e-mail');
  assert.equal((await call('POST', '/v1/errors/forget-email', { body: { installId: 'curto' } })).status, 400);
});

test('versões: pré-versões comparadas campo a campo (A23)', () => {
  const cmp = validate.compareVersions;
  const order = ['0.9.0', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.10', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.10.0'];
  for (let i = 0; i < order.length - 1; i += 1) { assert.ok(cmp(order[i], order[i + 1]) < 0, `${order[i]} < ${order[i + 1]}`); assert.ok(cmp(order[i + 1], order[i]) > 0); }
  assert.equal(cmp('1.0.0+build.1', '1.0.0+build.9'), 0, 'build não conta');
  assert.equal(cmp('1.0.0-beta.1', '1.0.0-beta.1'), 0);
});

test('login com cabeçalho JWT malformado devolve 401, nunca 500 (A25)', async () => {
  const { call, certFetches } = setup();
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const bodies = [null, [], 1, 'texto', {}, { alg: 'RS256' }, { alg: 'RS256', kid: 5 }];
  for (const header of bodies) {
    for (const payload of [null, [], {}]) {
      const token = `${enc(header)}.${enc(payload)}.${Buffer.from('assinatura').toString('base64url')}`;
      const answer = await call('POST', '/v1/auth/google', { body: { idToken: token, deviceId: 'pc-aaaaaaaa' } });
      assert.equal(answer.status, 401, JSON.stringify({ header, payload }));
    }
  }
  assert.equal((await call('POST', '/v1/auth/google', { body: { idToken: '%%%.***.###', deviceId: 'pc-aaaaaaaa' } })).status, 401);
  assert.equal(certFetches(), 0, 'nada malformado chega a buscar as chaves do Google');
});

test('painel: papel de parede próprio servido pelo servidor (a política de segurança só aceita imagens dele)', async () => {
  const { call } = setup();
  const wall = await call('GET', '/painel/fundo.svg', { raw: true });
  assert.equal(wall.status, 200);
  assert.match(wall.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(await wall.text(), /^<svg[\s\S]*<\/svg>$/);
  const css = await (await call('GET', '/painel/app.css', { raw: true })).text();
  assert.match(css, /url\('\/painel\/fundo\.svg'\)/);
  assert.doesNotMatch(css, /https?:\/\//, 'nada de fora');
});
