/*
 * 0.11.17, fatia 17.4 (itens 22 a 26): a IA controla o app e o PC por ferramentas com schema formal, a matriz de
 * confirmação decide o que roda sozinho, cada ação vira um cartão com o resultado medido e o Desfazer, e a Conversa
 * guarda tudo. Nenhuma regex de frase decide ação.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Schema = require('../electron/ia-tools/schema.cjs');
const { createExecutor } = require('../electron/ia-tools/executor.cjs');
const { askWithTools, withCatalog } = require('../electron/ia-tools/loop.cjs');
const { AREAS, createAppTools } = require('../electron/ia-tools/app-control.cjs');
const { createPcTools, isProtected } = require('../electron/ia-tools/pc-actions.cjs');
const { anotar } = require('../electron/mcp/acoes.cjs');

const tool = (name, classe, extra = {}) => ({
  name, classe, description: `ferramenta de teste ${name}`, anotacoes: { readOnlyHint: classe === 'leitura', destructiveHint: classe === 'destrutiva', openWorldHint: false }, params: { properties: { n: { type: 'integer', minimum: 0, maximum: 10 } } },
  async run(args) { return { ok: true, resumo: `rodou ${name}`, undo: { n: 0 }, medido: { valor: args.n ?? 1, unidade: 'x' } }; },
  async undo() { return { ok: true, resumo: 'voltou' }; },
  ...extra
});

test('matriz (item 25): leitura roda sempre; reversível só no "Testar sozinho"; destrutiva sempre pede', () => {
  for (const p of ['observar', 'pedir', 'sozinho']) assert.equal(Schema.decide('leitura', p), 'auto');
  assert.equal(Schema.decide('reversivel', 'sozinho'), 'auto');
  assert.equal(Schema.decide('reversivel', 'pedir'), 'confirmar');
  assert.equal(Schema.decide('reversivel', 'observar'), 'confirmar');
  for (const p of ['observar', 'pedir', 'sozinho']) assert.equal(Schema.decide('destrutiva', p), 'confirmar');
});

test('schema formal: tipos, enum, intervalo, padrão, chave desconhecida e obrigatória', () => {
  const s = { properties: { a: { type: 'string', enum: ['x', 'y'] }, b: { type: 'integer', minimum: 1, maximum: 5 }, c: { type: 'string', pattern: '^https://' } }, required: ['a'] };
  assert.deepEqual(Schema.validate(s, { a: 'x', b: 3 }), { ok: true, value: { a: 'x', b: 3 } });
  assert.equal(Schema.validate(s, {}).ok, false);
  assert.equal(Schema.validate(s, { a: 'z' }).ok, false);
  assert.equal(Schema.validate(s, { a: 'x', b: 9 }).ok, false);
  assert.equal(Schema.validate(s, { a: 'x', b: 2.5 }).ok, false);
  assert.equal(Schema.validate(s, { a: 'x', c: 'http://a' }).ok, false);
  assert.equal(Schema.validate(s, { a: 'x', extra: 1 }).ok, false);
  assert.equal(Schema.validate(s, ['x']).ok, false);
});

test('protocolo em texto: pedidos na ordem, JSON quebrado vira erro, o texto da pessoa sai limpo', () => {
  const text = 'Vou medir.\n<nexo-tool name="lab_medir">{"teste":"memoria"}</nexo-tool>\n<nexo-tool name="app_abrir">{oops}</nexo-tool>\nPronto.';
  const calls = Schema.parseCalls(text);
  assert.deepEqual(calls[0], { name: 'lab_medir', args: { teste: 'memoria' } });
  assert.equal(calls[1].error, 'JSON inválido');
  assert.equal(Schema.stripCalls(text), 'Vou medir.\n\nPronto.');
});

test('filtro ao vivo: o bloco nunca aparece, mesmo cortado em pedaços', () => {
  const f = Schema.createToolFilter();
  const pieces = ['Oi ', '<nex', 'o-tool name="app_abrir">{"area":', '"saude"}</nexo', '-tool> tchau <', 'b>'];
  const shown = pieces.map((p) => f.feed(p)).join('') + f.flush();
  assert.equal(shown, 'Oi  tchau <b>');
});

test('executor: decide pela permissão, valida, respeita o teto e a trava de saúde', async () => {
  const tools = [tool('ler_algo', 'leitura'), tool('mudar_algo', 'reversivel'), tool('apagar_algo', 'destrutiva')];
  let perm = 'pedir';
  let motivo = null;
  const ex = createExecutor({ tools, permission: () => perm, guard: () => motivo });
  let out = await ex.handle([{ name: 'ler_algo', args: {} }, { name: 'mudar_algo', args: { n: 2 } }, { name: 'apagar_algo', args: {} }]);
  assert.deepEqual(out.map((a) => a.estado), ['feito', 'pendente', 'pendente']);
  assert.deepEqual(out[0].medido, { valor: 1, unidade: 'x' });
  perm = 'sozinho';
  out = await ex.handle([{ name: 'mudar_algo', args: { n: 2 } }, { name: 'apagar_algo', args: {} }]);
  assert.deepEqual(out.map((a) => a.estado), ['feito', 'pendente']);
  assert.deepEqual(out[0].desfazer, { n: 0 });
  out = await ex.handle([{ name: 'nao_existe', args: {} }, { name: 'mudar_algo', args: { n: 99 } }, { name: 'ler_algo', args: null, error: 'JSON inválido' }]);
  assert.deepEqual(out.map((a) => a.estado), ['falhou', 'falhou', 'falhou']);
  motivo = 'O Cortex está testando.';
  out = await ex.handle([{ name: 'mudar_algo', args: {} }, { name: 'ler_algo', args: {} }]);
  assert.deepEqual(out.map((a) => a.estado), ['bloqueado', 'feito']);
  motivo = null;
  out = await ex.handle(Array.from({ length: 6 }, () => ({ name: 'ler_algo', args: {} })));
  assert.equal(out.filter((a) => a.estado === 'feito').length, Schema.MAX_CALLS);
  assert.match(out[5].resumo, /limite/);
});

test('cartão (item 26): confirmar roda a pendente, recusar fecha, desfazer volta a feita (e não duas vezes)', async () => {
  const ran = [];
  const t = tool('mudar_algo', 'reversivel', { async run(a) { ran.push(['run', a.n]); return { ok: true, resumo: 'mudou', undo: { n: 0 } }; }, async undo(a) { ran.push(['undo', a.n]); return { ok: true, resumo: 'ok' }; } });
  const ex = createExecutor({ tools: [t], permission: () => 'pedir' });
  const [pend] = await ex.handle([{ name: 'mudar_algo', args: { n: 4 } }]);
  assert.equal(pend.estado, 'pendente');
  assert.equal(ran.length, 0, 'nada roda antes do Confirmar');
  const feito = await ex.answer(pend, 'confirmar');
  assert.equal(feito.estado, 'feito');
  const desfeito = await ex.answer(feito, 'desfazer');
  assert.equal(desfeito.estado, 'desfeito');
  assert.equal(desfeito.desfazer, undefined);
  await assert.rejects(ex.answer(desfeito, 'desfazer'), /volta/);
  await assert.rejects(ex.answer(feito, 'recusar'), /resolvida/);
  assert.equal((await ex.answer(pend, 'recusar')).estado, 'recusado');
  assert.deepEqual(ran, [['run', 4], ['undo', 0]]);
});

test('volta da ida e da volta: undoParams aceita o plano antigo por GUID, o resto do schema continua fechado', async () => {
  const runs = [];
  const tools = createPcTools({ platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, run: async (file, args) => { runs.push([file, ...args]); return { code: 0, stdout: args[0] === '/getactivescheme' ? 'GUID: 11111111-2222-3333-4444-555555555555 (Meu)' : '' }; } });
  const ex = createExecutor({ tools: tools.map(anotar), permission: () => 'sozinho' });
  const [a] = await ex.handle([{ name: 'pc_energia', args: { plano: 'desempenho' } }]);
  assert.equal(a.estado, 'feito');
  assert.deepEqual(a.desfazer, { plano: 'guid:11111111-2222-3333-4444-555555555555' });
  assert.equal((await ex.answer(a, 'desfazer')).estado, 'desfeito');
  assert.deepEqual(runs.at(-1).slice(1), ['/setactive', '11111111-2222-3333-4444-555555555555']);
  assert.ok(runs.every((r) => /^C:\\Windows\\System32\\/.test(r[0])), 'programas do sistema pelo caminho completo');
});

test('Jarvis no PC (item 24): só https comum, nunca fecha processo protegido, fechar é sempre o pedido educado', async () => {
  const opened = [];
  const runs = [];
  const tools = Object.fromEntries(createPcTools({ platform: 'win32', env: {}, openExternal: async (u) => opened.push(u), run: async (f, a) => { runs.push(a); return { code: 0, stdout: '' }; } }).map((t) => [t.name, t]));
  assert.equal(Schema.validate(tools.pc_abrir_site.params, { url: 'http://exemplo.com' }).ok, false);
  const bad = await tools.pc_abrir_site.run({ url: 'https://user:senha@exemplo.com' });
  assert.equal(bad.ok, false);
  assert.equal((await tools.pc_abrir_site.run({ url: 'https://exemplo.com/a' })).ok, true);
  assert.deepEqual(opened, ['https://exemplo.com/a']);
  for (const p of ['lsass.exe', 'EasyAntiCheat', 'vgc', 'MsMpEng', 'Nexo']) {
    assert.ok(isProtected(p), p);
    assert.equal((await tools.pc_fechar_app.run({ processo: p })).ok, false, p);
  }
  await tools.pc_fechar_app.run({ processo: 'notepad' });
  assert.ok(runs.at(-1).includes('/IM') && !runs.at(-1).includes('/F'), 'sem /F: o app pergunta se quer salvar');
  assert.equal(tools.pc_fechar_app.classe, 'destrutiva');
});

test('ferramentas do app (itens 22 e 23): navegar, permissão com volta e catálogo válido', async () => {
  let settings = { permission: 'pedir', emUso: false, semInterrupcoes: { on: false } };
  const tools = createAppTools({ cortex: { settings: () => settings, setSettings: (p) => { settings = { ...settings, ...p, ...(p.semInterrupcoes !== undefined ? { semInterrupcoes: { on: p.semInterrupcoes } } : {}) }; return { ok: true }; } } });
  for (const t of tools) assert.ok(Schema.checkTool(t), t.name);
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.deepEqual((await by.app_abrir.run({ area: 'imunidade' })).navegar, { area: 'imunidade', ...AREAS.imunidade });
  const perm = await by.cortex_permissao.run({ permissao: 'sozinho' });
  assert.equal(settings.permission, 'sozinho');
  assert.deepEqual(perm.undo, { permissao: 'pedir' });
  const modos = await by.cortex_modos.run({ semInterrupcoes: true });
  assert.equal(settings.semInterrupcoes.on, true);
  assert.deepEqual(modos.undo, { semInterrupcoes: false });
  assert.match(Schema.toolPrompt(tools, { permission: 'pedir' }), /<nexo-tool name="NOME">/);
});

test('volta da Conversa: o catálogo vai no sistema, o bloco some do texto e a conclusão usa o que foi medido', async () => {
  const seen = [];
  const replies = ['Vou medir a memória.\n<nexo-tool name="ler_algo">{"n": 3}</nexo-tool>', 'Deu 3 x, normal para este PC.'];
  const ask = async (messages, opts) => { seen.push(messages); const text = replies.shift(); opts.onDelta?.(text); return { text, model: 'm', via: 'gratis', costUsd: 0.001 }; };
  const deltas = [];
  const ex = createExecutor({ tools: [tool('ler_algo', 'leitura')], permission: () => 'observar' });
  const { out, acoes } = await askWithTools({ ask, messages: [{ role: 'system', content: 'ID' }, { role: 'user', content: 'mede a memória' }], executor: ex, onDelta: (d) => deltas.push(d) });
  assert.match(seen[0][0].content, /FERRAMENTAS DO NEXO/);
  assert.doesNotMatch(seen[1][0].content, /FERRAMENTAS DO NEXO/, 'a conclusão não recebe o catálogo');
  assert.match(seen[1].at(-1).content, /ler_algo → feito: rodou ler_algo \(medido: 3 x\)/);
  assert.equal(out.text, 'Vou medir a memória.\n\nDeu 3 x, normal para este PC.');
  assert.equal(out.costUsd, 0.002);
  assert.equal(acoes.length, 1);
  assert.doesNotMatch(deltas.join(''), /nexo-tool/);
  // Só pendentes: sem segunda rodada.
  const ex2 = createExecutor({ tools: [tool('apagar_algo', 'destrutiva')] });
  let calls = 0;
  const r = await askWithTools({ ask: async () => { calls += 1; return { text: '<nexo-tool name="apagar_algo">{}</nexo-tool>' }; }, messages: [], executor: ex2 });
  assert.equal(calls, 1);
  assert.equal(r.acoes[0].estado, 'pendente');
  assert.match(r.out.text, /confirmar/);
  assert.equal(withCatalog([{ role: 'user', content: 'x' }], 'CAT')[0].role, 'system');
});

test('Conversa guarda os cartões na fala; o Confirmar roda e grava; o histórico relido confere as ações', async () => {
  const path = require('node:path');
  const { createConversa } = require('../electron/conversa.cjs');
  const C = require('../src/ia/conversa.js');
  const files = new Map();
  const fs = { readFile: async (f) => { if (!files.has(f)) throw new Error('ENOENT'); return files.get(f); }, writeFile: async (f, d) => { files.set(f, d); }, rename: async (a, b) => { files.set(b, files.get(a)); files.delete(a); } };
  const replies = ['Posso trocar.\n<nexo-tool name="mudar_algo">{"n": 2}</nexo-tool>'];
  const ia = { ask: async () => ({ text: replies.shift() || 'ok', model: 'm', via: 'gratis' }) };
  const executor = createExecutor({ tools: [tool('mudar_algo', 'reversivel')], permission: () => 'pedir' });
  const conv = createConversa({ fs, path, dir: '/d', ia, executor, permission: () => 'pedir' });
  const out = await conv.send(null, 'troca isso');
  assert.equal(out.reply.text, 'Posso trocar.');
  assert.equal(out.reply.acoes[0].estado, 'pendente');
  const i = out.conv.msgs.length - 1;
  const done = await conv.acao(out.conv.id, i, out.reply.acoes[0].id, 'confirmar');
  assert.equal(done.acao.estado, 'feito');
  assert.deepEqual(done.acao.desfazer, { n: 0 });
  const saved = JSON.parse(files.get(path.join('/d', 'conversa.json')));
  assert.equal(saved.convs[0].msgs[i].acoes[0].estado, 'feito');
  await assert.rejects(conv.acao(out.conv.id, i, 'naoexiste', 'confirmar'), /não existe/);
  // O que volta do disco é conferido: estado, nome e argumentos estranhos saem.
  const clean = C.cleanAcoes([{ id: 'a1', tool: 'x', estado: 'feito' }, { id: 'a2', tool: 'mudar_algo', estado: 'hackeado' }, { id: 'a3', tool: 'mudar_algo', estado: 'feito', args: { n: 1, 'x y': 2, o: { a: 1 } }, desfazer: { n: 0 }, navegar: { view: 'cortex', part: 'saude', anchor: '"><img>' } }]);
  assert.equal(clean.length, 1);
  assert.deepEqual(clean[0].args, { n: 1 });
  assert.deepEqual(clean[0].navegar, { view: 'cortex', part: 'saude' });
});

test('Conversa-first (item 20) e onboarding das 2 IAs grátis (item 21)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /id="cx-part-conversa"[^>]*aria-selected="true"/);
  assert.match(html, /id="cx-part-investigacoes"[^>]*aria-selected="false"/);
  assert.ok(html.indexOf('id="cx-part-conversa"') < html.indexOf('id="cx-part-investigacoes"'), 'a Conversa é a primeira aba');
  assert.match(html, /id="cx-conversa" role="tabpanel" aria-labelledby="cx-part-conversa">/);
  assert.match(html, /id="cv-status"/);
  const O = require('../src/views/cortex/ia-onboarding.js');
  assert.deepEqual(O.plan({}).falta, ['openrouter', 'reserva']);
  assert.deepEqual(O.plan({ connected: true, providers: [] }).falta, ['reserva']);
  assert.equal(O.plan({ connected: true, providers: [{ id: 'groq', connected: true }] }).pronto, true);
  assert.equal(O.plan({ connected: true, providers: [{ id: 'nvidia', connected: true, invalid: true }] }).pronto, false, 'chave inválida não conta');
  assert.equal(O.plan({ connected: false, providers: [{ id: 'groq', connected: true }, { id: 'gemini', connected: true }] }).pronto, false, 'o OpenRouter é o primeiro passo');
  assert.equal(O.backupFor(`gsk_${'a'.repeat(24)}`).id, 'groq');
  assert.equal(O.backupFor(`nvapi-${'b'.repeat(24)}`).id, 'nvidia');
  assert.equal(O.backupFor('sk-qualquer'), null);
  assert.ok(O.BACKUPS.every((b) => b.url.startsWith('https://')));
});
