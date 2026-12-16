/* Painel Admin 2.0 (0.11.17): as partes puras (sorteio das flags, trava canária, crash-free, triagem, exportar,
 * auditoria e webhooks) e as ferramentas novas do conector do Claude. */
const test = require('node:test');
const assert = require('node:assert/strict');

const EMAIL_RE = /[^\s@"]+@[^\s@"]+\.[a-z]{2,}/i;
let m;
test.before(async () => {
  m = {
    flags: await import('../server/src/routes/flags.js'),
    canary: await import('../server/src/admin/canary.js'),
    fleet: await import('../server/src/admin/fleet.js'),
    errors: await import('../server/src/admin/errors.js'),
    exportar: await import('../server/src/admin/claude-export.js'),
    audit: await import('../server/src/admin/audit.js'),
    sync: await import('../server/src/admin/sync-monitor.js')
  };
});

test('flags: balde estável, recorte de versão e sistema e validação do corpo', async () => {
  const { bucketOf, alcanca, decidir, flagDoCorpo } = m.flags;
  const a = await bucketOf('cortex.autonomo', 'pc-0001-abcd');
  assert.equal(await bucketOf('cortex.autonomo', 'pc-0001-abcd'), a);
  assert.ok(a >= 0 && a < 100);
  assert.notEqual(await bucketOf('outra.chave', 'pc-0001-abcd') === a && await bucketOf('mais.uma', 'pc-0001-abcd') === a, true, 'chaves diferentes sorteiam à parte');
  const flag = { key: 'x', enabled: 1, rollout: 100, min_version: '0.11.17', max_version: '0.11.20', platforms: 'linux' };
  assert.equal(alcanca(flag, '0.11.17', 'linux'), true);
  assert.equal(alcanca(flag, '0.11.21', 'linux'), false);
  assert.equal(alcanca(flag, '0.11.18', 'win32'), false);
  assert.equal(alcanca(flag, null, 'linux'), false);
  assert.deepEqual(await decidir([{ key: 'zero', enabled: 1, rollout: 0 }, { key: 'off', enabled: 0, rollout: 100 }], { version: '0.11.17', platform: 'win32', install: 'pc-0001-abcd' }), { zero: false, off: false });
  assert.deepEqual(flagDoCorpo({ key: ' Lab.Novo ', rollout: 250, platforms: 'win32, linux, win32', enabled: false }), { key: 'lab.novo', enabled: 0, rollout: 100, min_version: null, max_version: null, platforms: 'linux,win32', note: null });
  for (const ruim of [{ key: '' }, { key: 'a'.repeat(30) }, { key: 'ok', minVersion: 'v1' }, { key: 'ok', platforms: ['mac'] }]) assert.throws(() => flagDoCorpo(ruim), /inválida|Plataforma/);
});

test('canário: trava no pico (com amostra mínima), avança depois da espera e ignora quem não está rodando', () => {
  const { decidirCanario, AMOSTRA_MIN } = m.canary;
  const H = 3600 * 1000;
  const canario = { version: '0.11.17', stage: 5, status: 'rodando', stage_at: 0 };
  const pico = decidirCanario({ canario, nova: { ativos: AMOSTRA_MIN, comErro: 4 }, base: 0.05, agora: H });
  assert.equal(pico.acao, 'travar', '20% contra 5% de base (limite 10%)');
  assert.match(pico.motivo, /20\.0% .* 5\.0% de base/);
  assert.equal(decidirCanario({ canario, nova: { ativos: AMOSTRA_MIN - 1, comErro: 19 }, base: 0, agora: H }).acao, 'nada', 'amostra pequena demais para travar');
  assert.equal(decidirCanario({ canario, nova: { ativos: 40, comErro: 3 }, base: 0.04, agora: H }).acao, 'nada', '7,5% fica abaixo de max(8%, 9%)');
  assert.deepEqual(decidirCanario({ canario, nova: { ativos: 10, comErro: 0 }, base: 0, agora: 24 * H }), { acao: 'avancar', para: 25, taxa: 0 });
  assert.equal(decidirCanario({ canario: { ...canario, stage: 25 }, nova: { ativos: 10, comErro: 0 }, base: 0, agora: 47 * H }).acao, 'nada', '25% espera 48 h');
  assert.equal(decidirCanario({ canario: { ...canario, stage: 25 }, nova: { ativos: 10, comErro: 0 }, base: 0, agora: 48 * H }).para, 100);
  assert.equal(decidirCanario({ canario, nova: { ativos: 2, comErro: 0 }, base: 0, agora: 30 * H }).acao, 'nada', 'sem PCs suficientes não avança');
  assert.equal(decidirCanario({ canario: { ...canario, status: 'travado' }, nova: { ativos: 99, comErro: 99 }, base: 0, agora: H }).acao, 'nada');
});

test('frota, triagem e sync: crash-free, regressão e faixas de atraso', () => {
  const { crashFree } = m.fleet;
  assert.equal(crashFree(0, 0), null);
  assert.equal(crashFree(100, 3), 0.97);
  assert.equal(crashFree(2, 5), 0, 'quem manda erro conta como ativo');
  const { triar } = m.errors;
  const base = { message: 'm', level: 'erro', source: 'interface', fixed_in: null, last_at: 1 };
  const grupos = triar([
    { ...base, signature: 'a', status: 'aberto', version: '0.11.16', installs: 9, occurrences: 9 },
    { ...base, signature: 'b', status: 'corrigido', fixed_in: '0.11.17', version: '0.11.16', installs: 3, occurrences: 3 },
    { ...base, signature: 'c', status: 'reaberto', fixed_in: '0.11.16', version: '0.11.17', installs: 1, occurrences: 1 },
    { ...base, signature: 'd', status: 'reaberto', version: '0.11.17', installs: 5, occurrences: 5 },
    { ...base, signature: 'e', status: 'ignorado', version: null, installs: 0, occurrences: 0 }
  ]);
  assert.deepEqual(grupos.map((g) => g.assinatura), ['c', 'd', 'a', 'b', 'e']);
  assert.deepEqual(grupos[0].regressao, { versao: '0.11.17', pcs: 1 });
  assert.equal(grupos.find((g) => g.assinatura === 'b').regressao, null, 'só versões antigas: não é regressão');
  assert.deepEqual(grupos.find((g) => g.assinatura === 'e').versoes, []);
  const H = 3600 * 1000;
  assert.deepEqual(m.sync.faixas([1000, 2 * H, 3 * 24 * H, 30 * 24 * H]), { ate1h: 1, ate24h: 1, ate7d: 1, mais: 1, p50: 3 * 24 * H, p90: 30 * 24 * H });
});

test('exportar: cerca de código que não fecha antes da hora e nada de e-mail', () => {
  const group = { signature: 'abcdef0123456789', source: 'principal', level: 'erro', message: 'Falhou\ncom ``` no meio', stack: 'Error: ```` aqui\n    at f', context: '{"tela":"lab"}', first_at: 0, last_at: 0, status: 'aberto', fixed_in: null, note: null };
  const results = [{ email: 'pessoa@exemplo.com', email_verified: 1, version: '0.11.16', platform: 'linux', count: 3 }, { email: null, version: '0.11.17', platform: 'win32', count: 1 }];
  const { markdown, json } = m.exportar.montarPacote({ group, results }, { versaoServidor: '9.9.9' });
  assert.ok(markdown.includes('`````\nError: ````'), 'cinco crases em volta de uma pilha com quatro');
  assert.match(markdown, /\*\*Mensagem:\*\* Falhou com ``` no meio/);
  assert.deepEqual(json.versoes.map((v) => v.versao), ['0.11.17', '0.11.16']);
  assert.deepEqual(json.sistemas, ['linux', 'win32']);
  assert.equal(json.servidor, '9.9.9');
  assert.doesNotMatch(markdown + JSON.stringify(json), EMAIL_RE);
});

test('auditoria: só campos conhecidos e webhooks só nos hosts oficiais, sem derrubar nada quando falham', async () => {
  const { detalheDe, createAudit } = m.audit;
  assert.deepEqual(detalheDe({ key: 'a', rollout: 30.6, token: 'x', enabled: false, obj: { y: 1 } }), { key: 'a', rollout: 31, enabled: false });
  assert.equal(detalheDe({ segredo: 'x' }), null);
  assert.equal(detalheDe('texto'), null);
  const enviados = [];
  const fetchImpl = async (url, init) => { enviados.push([url, JSON.parse(init.body)]); if (url.includes('slack')) throw new Error('fora do ar'); return new Response(null, { status: 204 }); };
  const audit = createAudit({ now: () => 1, fetchImpl });
  const discord = `https://discord.com/api/webhooks/123456789/${'a'.repeat(30)}`;
  const slack = `https://hooks.slack.com/services/T0000AAAA/B0000BBBB/${'c'.repeat(24)}`;
  assert.equal(await audit.alertar({}, 'nada configurado'), 0);
  assert.equal(await audit.alertar({ DISCORD_WEBHOOK_URL: 'https://evil.exemplo/api/webhooks/1/2' }, 'host estranho'), 0);
  assert.equal(enviados.length, 0);
  assert.equal(await audit.alertar({ DISCORD_WEBHOOK_URL: discord, SLACK_WEBHOOK_URL: slack }, 'Kill switch: "x" desligado'), 1, 'o Slack caiu e não derrubou nada');
  assert.deepEqual(enviados.map(([u]) => u), [discord, slack]);
  assert.deepEqual(enviados[0][1].allowed_mentions, { parse: [] }, 'sem @everyone');
  assert.equal(enviados[1][1].text, 'Kill switch: "x" desligado');
});

test('conector do Claude: nexo_frota, nexo_triagem, nexo_sync e nexo_flags só de leitura e sem quem mudou', async () => {
  const mod = await import('../server/src/tools-admin2.js');
  const dados = {
    fleetData: async () => ({ dau: 1 }), triagemData: async (_env, opts) => ({ opts }), syncData: async (_env, opts) => ({ opts }),
    flags: async () => [{ key: 'k', enabled: 1, rollout: 5, updated_by: 'pessoa@exemplo.com' }], canarios: async () => [{ version: '0.11.17', stage: 5, updated_by: 'pessoa@exemplo.com' }]
  };
  const tools = mod.createTools2(dados);
  assert.deepEqual(tools.map((t) => t.name), ['nexo_frota', 'nexo_triagem', 'nexo_sync', 'nexo_flags']);
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, true, tool.name);
  const run = (name, args = {}) => tools.find((t) => t.name === name).run(args, { env: {} });
  assert.deepEqual(await run('nexo_triagem', { status: 'reaberto', avisos: true }), { opts: { status: 'reaberto', avisos: true, limite: 100 } });
  await assert.rejects(run('nexo_triagem', { status: 'qualquer' }), /Status inválido/);
  assert.deepEqual((await run('nexo_sync')).opts, { top: 10 });
  const flags = await run('nexo_flags');
  assert.deepEqual(flags.flags, [{ key: 'k', enabled: true, rollout: 5 }]);
  assert.deepEqual(flags.canarios, [{ version: '0.11.17', stage: 5 }]);
  assert.doesNotMatch(JSON.stringify(flags), EMAIL_RE);
});
