/* Painel Admin 2.0 (0.11.17, itens 48 a 55) no servidor: flags, canário, auditoria, frota, triagem, sync e exportar. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('./helpers/server-harness.cjs');

const DAY = 24 * 3600 * 1000;
const EMAIL_RE = /[^\s@"]+@[^\s@"]+\.[a-z]{2,}/i;
const PAINEL = { 'x-nexo-painel': '1' };
let h;
test.before(async () => { h = await createHarness(); });

let sigN = 0;
const sig = () => (++sigN).toString(16).padStart(16, 'b');
const install = (n) => `install-admin2-${String(n).padStart(6, '0')}`;
function erro(call, installId, version, signature, extra = {}) {
  return call('POST', '/v1/errors', { body: { installId, version, platform: 'win32', reports: [{ signature, source: 'interface', level: 'erro', message: 'Falha no cartão', stack: 'TypeError: x\n    at f (a.js:1:1)', context: '{"tela":"home"}', count: 2, firstAt: h.clock.now, lastAt: h.clock.now }], ...extra } });
}
const post = (env, cookie, rota, body) => env.call('POST', `/painel/api/${rota}`, { cookie, headers: PAINEL, body });
const get = (env, cookie, rota) => env.call('GET', `/painel/api/${rota}`, { cookie });

async function equipe(env, owner, email, role) {
  assert.equal((await post(env, owner, 'equipe', { email, role })).status, 200);
  return env.panelCookie(email);
}

test('flags: CRUD no painel, decisão pública estável por PC e recorte de versão e sistema', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  assert.equal((await post(env, owner, 'flags', { key: 'Cortex.Autonomo', rollout: 50, minVersion: '0.11.17', platforms: ['win32'], note: 'teste' })).status, 200);
  assert.equal((await post(env, owner, 'flags', { key: 'lab.novo', enabled: true, rollout: 100 })).status, 200);
  assert.equal((await post(env, owner, 'flags', { key: 'velho', enabled: false })).status, 200);
  assert.equal((await post(env, owner, 'flags', { key: '1ruim' })).status, 400);
  assert.equal((await post(env, owner, 'flags', { key: 'x', minVersion: '0.12.0', maxVersion: '0.11.0' })).status, 400);
  assert.equal((await post(env, owner, 'flags', { key: 'x', platforms: 'amiga' })).status, 400);
  const lista = (await get(env, owner, 'flags')).data.flags;
  assert.deepEqual(lista.map((f) => f.key), ['cortex.autonomo', 'lab.novo', 'velho']);

  const pub = async (q) => (await env.call('GET', `/v1/flags?${q}`)).data;
  const fora = await pub('v=0.11.16&p=win32&i=pc-teste-0001');
  assert.equal(fora.flags['cortex.autonomo'], undefined, 'versão abaixo do recorte: a flag nem vem');
  assert.equal(fora.flags['lab.novo'], true);
  assert.equal(fora.flags.velho, false);
  assert.equal(fora.ttl, 900);
  assert.equal((await pub('v=0.11.17&p=linux&i=pc-teste-0001')).flags['cortex.autonomo'], undefined, 'sistema fora do recorte');
  assert.equal((await pub('v=0.11.17&p=win32')).flags['cortex.autonomo'], false, 'sem código da instalação: fora do rollout parcial');
  let dentro = 0;
  for (let i = 0; i < 60; i += 1) {
    const q = `v=0.11.17&p=win32&i=pc-teste-${String(i).padStart(4, '0')}`;
    const a = (await pub(q)).flags['cortex.autonomo'];
    assert.equal((await pub(q)).flags['cortex.autonomo'], a, 'o mesmo PC sempre cai no mesmo lado');
    if (a) dentro += 1;
  }
  assert.ok(dentro > 10 && dentro < 50, `rollout de 50% em 60 PCs deu ${dentro}`);
  const tudo = JSON.stringify(await env.env.DB.prepare('SELECT * FROM feature_flags').all());
  assert.ok(!tudo.includes('pc-teste-'), 'o código da instalação nunca é gravado');

  assert.equal((await post(env, owner, 'flags/remover', { key: 'velho' })).status, 200);
  assert.equal((await pub('v=0.11.17')).flags.velho, undefined);
});

test('flags e canário: permissões por papel e proteção contra CSRF', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  const colab = await equipe(env, owner, 'colab@exemplo.com', 'colaborador');
  const leitor = await equipe(env, owner, 'leitor@exemplo.com', 'leitura');
  assert.equal((await post(env, colab, 'flags', { key: 'colab.pode' })).status, 200);
  assert.equal((await post(env, leitor, 'flags', { key: 'leitor.nao' })).status, 403);
  assert.equal((await post(env, leitor, 'canario', { version: '0.11.17' })).status, 403);
  assert.equal((await get(env, leitor, 'flags')).status, 200, 'leitura vê');
  const semCabecalho = await env.call('POST', '/painel/api/flags', { cookie: owner, body: { key: 'csrf.nao' } });
  assert.equal(semCabecalho.status, 403);
  const outroSite = await env.call('POST', '/painel/api/flags', { cookie: owner, headers: { ...PAINEL, origin: 'https://malicioso.exemplo' }, body: { key: 'csrf.nao' } });
  assert.equal(outroSite.status, 403);
  assert.equal((await get(env, colab, 'auditoria')).status, 403, 'auditoria é só do dono');
  assert.equal((await get(env, leitor, 'auditoria')).status, 403);
  assert.equal((await env.call('GET', '/painel/api/frota')).status, 401, 'sem login');
});

test('auditoria: cada mudança do painel com quem, papel, ação e só campos conhecidos (nunca segredo)', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  const colab = await equipe(env, owner, 'colab@exemplo.com', 'colaborador');
  const segredo = 'falsa'.repeat(6) + 'Ab';
  await post(env, colab, 'flags', { key: 'audit.um', rollout: 30, token: segredo, cookie: segredo, chave: segredo });
  await post(env, owner, 'flags', { key: '1invalida' });
  const s = sig();
  await erro(env.call, install(1), '0.11.16', s);
  await post(env, colab, `erros/${s}`, { status: 'corrigido', fixedIn: '0.11.17' });
  const entradas = (await get(env, owner, 'auditoria')).data.entradas;
  const acoes = entradas.map((e) => e.action);
  assert.deepEqual(acoes, ['erros/status', 'flags', 'equipe'], 'mais novas primeiro; o pedido recusado (400) não entra');
  const flag = entradas.find((e) => e.action === 'flags');
  assert.equal(flag.actor, 'colab@exemplo.com');
  assert.equal(flag.role, 'colaborador');
  assert.deepEqual(flag.detail, { key: 'audit.um', rollout: 30 });
  assert.equal(entradas[0].target, s);
  assert.deepEqual(entradas[0].detail, { status: 'corrigido', fixedIn: '0.11.17' });
  assert.ok(!JSON.stringify(entradas).includes(segredo), 'segredo nunca entra');
});

test('canário: inicia em 5%, decide por PC, trava sozinho no pico de erro e libera de novo pelo painel', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  const ini = await post(env, owner, 'canario', { version: '0.11.17' });
  assert.equal(ini.status, 200, JSON.stringify(ini.data));
  assert.equal(ini.data.stage, 5);
  assert.equal((await post(env, owner, 'canario', { version: '0.11.17' })).status, 409);
  assert.equal((await post(env, owner, 'canario', { version: 'abc' })).status, 400);
  const pub = async (i) => (await env.call('GET', `/v1/canary?v=0.11.17${i ? `&i=${i}` : ''}`)).data;
  assert.equal((await pub()).liberado, false, 'sem código: fora dos 5%');
  assert.deepEqual(await env.call('GET', '/v1/canary?v=0.11.99').then((r) => r.data), { liberado: true, estagio: 100 }, 'versão sem canário segue o caminho normal');
  let liberados = 0;
  for (let i = 0; i < 200; i += 1) if ((await pub(`pc-canario-${i}`)).liberado) liberados += 1;
  assert.ok(liberados > 0 && liberados < 30, `5% de 200 PCs deu ${liberados}`);

  for (let i = 0; i < 25; i += 1) await erro(env.call, install(100 + i), '0.11.17', sig());
  await env.app.scheduled({}, env.env);
  const [c] = (await get(env, owner, 'canario')).data.canarios;
  assert.equal(c.status, 'travado');
  assert.match(c.locked_reason, /pico de erro/);
  assert.equal(c.agora.nova.comErro, 25);
  assert.equal((await pub('pc-canario-1')).travado, true);
  assert.equal((await post(env, owner, 'canario/acao', { version: '0.11.17', acao: 'avancar' })).status, 409, 'travado não avança');
  assert.equal((await post(env, owner, 'canario/acao', { version: '0.11.17', acao: 'retomar' })).status, 200);
  assert.equal((await post(env, owner, 'canario/acao', { version: '0.11.17', acao: 'avancar' })).data.stage, 25);
  const fim = await post(env, owner, 'canario/acao', { version: '0.11.17', acao: 'concluir' });
  assert.equal(fim.data.status, 'concluido');
  assert.equal((await pub()).liberado, true);
  const acoes = (await get(env, owner, 'auditoria')).data.entradas.map((e) => `${e.actor}:${e.action}`);
  assert.deepEqual(acoes, [`${h.ADMIN}:canario/concluir`, `${h.ADMIN}:canario/avancar`, `${h.ADMIN}:canario/retomar`, 'sistema:canario/travou', `${h.ADMIN}:canario/iniciou`], 'uma entrada por mudança (sem duplicar)');
});

test('canário: o cron avança 5 → 25 depois de 24 h sem pico de erro', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  await post(env, owner, 'canario', { version: '0.11.17' });
  for (let i = 0; i < 6; i += 1) await env.call('POST', '/v1/telemetry', { body: { installId: install(200 + i), version: '0.11.17', platform: 'win32', data: { usage: { views: { home: 1 } } } } });
  await env.app.scheduled({}, env.env);
  assert.equal((await get(env, owner, 'canario')).data.canarios[0].stage, 5, 'antes de 24 h fica');
  h.tick(DAY + 1000);
  await env.app.scheduled({}, env.env);
  const [c] = (await get(env, await env.panelCookie(), 'canario')).data.canarios;
  assert.equal(c.stage, 25);
  assert.equal(c.status, 'rodando');
});

test('frota e triagem: DAU/WAU/MAU, crash-free por versão e regressão marcada', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  const pc = (n) => require('node:crypto').createHash('sha256').update(`nexo-pc-v1|pc-${n}`).digest('hex');
  for (let i = 0; i < 4; i += 1) await env.call('POST', '/v1/pulse', { body: { pc: pc(i), version: '0.11.17', platform: 'win32' } });
  for (let i = 0; i < 4; i += 1) await env.call('POST', '/v1/telemetry', { body: { installId: install(300 + i), version: i < 2 ? '0.11.16' : '0.11.17', platform: 'win32', data: { hw: { cpuVendor: 'AMD', gpuVendor: 'NVIDIA', cores: 8, ramGB: 16 } } } });
  const volta = sig();
  const outro = sig();
  await erro(env.call, install(300), '0.11.16', volta, { contactEmail: 'pessoa@exemplo.com', includeEmail: true });
  await post(env, owner, `erros/${volta}`, { status: 'corrigido', fixedIn: '0.11.17' });
  await erro(env.call, install(303), '0.11.17', volta);
  await erro(env.call, install(301), '0.11.16', outro);
  const frota = (await get(env, owner, 'frota')).data;
  assert.equal(frota.dau, 4);
  assert.equal(frota.mau, 4);
  assert.equal(frota.stickiness, 1);
  const v16 = frota.porVersao.find((v) => v.versao === '0.11.16');
  assert.equal(v16.crashFree, 0, 'os 2 PCs da 0.11.16 tiveram erro');
  assert.equal(frota.porVersao[0].versao, '0.11.17', 'mais nova primeiro');
  assert.equal(frota.crashFree7, 0.25);
  assert.ok(frota.hardware.cpus.length > 0);
  const tri = (await get(env, owner, 'triagem')).data;
  assert.equal(tri.regressoes, 1);
  assert.equal(tri.grupos[0].assinatura, volta, 'regressão primeiro');
  assert.deepEqual(tri.grupos[0].regressao, { versao: '0.11.17', pcs: 1 });
  assert.deepEqual(tri.grupos[0].versoes.map((v) => v.versao), ['0.11.17', '0.11.16']);
  assert.doesNotMatch(JSON.stringify({ frota, tri }), EMAIL_RE, 'sem e-mail');
  assert.equal((await get(env, owner, 'triagem?status=aberto')).data.grupos.length, 1);
});

test('exportar para o Claude: Markdown e JSON do erro, sem e-mail nem código de PC', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  const s = sig();
  await erro(env.call, install(400), '0.11.17', s, { contactEmail: 'pessoa@exemplo.com', includeEmail: true });
  await erro(env.call, install(401), '0.11.16', s);
  const res = await get(env, owner, `exportar?sig=${s}`);
  assert.equal(res.status, 200);
  assert.match(res.data.markdown, /^# Erro do Nexo `/);
  assert.match(res.data.markdown, /\| 0\.11\.17 \| 1 \| 2 \|/);
  assert.equal(res.data.json.pcs, 2);
  assert.equal(res.data.json.ocorrencias, 4);
  assert.deepEqual(res.data.json.contexto, { tela: 'home' });
  const tudo = JSON.stringify(res.data);
  assert.doesNotMatch(tudo, EMAIL_RE);
  assert.ok(!tudo.includes(install(400)), 'sem código de PC');
  assert.equal((await get(env, owner, 'exportar?sig=zz')).status, 400);
  assert.equal((await get(env, owner, `exportar?sig=${'0'.repeat(16)}`)).status, 404);
});

test('sync: painel mostra a saúde do Sync 2.0 mesmo com banco vazio', async () => {
  const env = h.setup();
  const owner = await env.panelCookie();
  const res = await get(env, owner, 'sync');
  assert.equal(res.status, 200);
  assert.equal(res.data.deltas24h, 0);
  assert.equal(res.data.checksumsRuins, 0);
  assert.deepEqual(res.data.propagacao, { atrasados: 0, ate1h: 0, ate24h: 0, ate7d: 0, mais: 0, p50: null, p90: null });
  assert.deepEqual(res.data.biblioteca.ranking, []);
});
