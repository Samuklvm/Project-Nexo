/*
 * 0.11.19, fatia 19.3 (itens 33, 34 e 36): hooks só do próprio Nexo, habilidades em SKILL.md e o leitor de registros.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { HookExterno, criarHooks } = require('../electron/ia-tools/hooks.cjs');
const { registrarNativos } = require('../electron/ia-tools/hooks-nativos.cjs');
const { criarSkills, lerSkill } = require('../electron/ia-tools/skills-loader.cjs');
const { BLOCO, BLOCOS, criarSubagente, emBlocos } = require('../electron/ia-tools/subagente.cjs');
const { createFerramentasDoHost } = require('../electron/ia-tools/do-host.cjs');
const { createExecutor } = require('../electron/ia-tools/executor.cjs');
const { askWithTools } = require('../electron/ia-tools/loop.cjs');
const { createBarramento, createDescobrir } = require('../electron/mcp/app-registry.cjs');
const { ACOES, anotar } = require('../electron/mcp/acoes.cjs');
const Politica = require('../electron/mcp/policy-engine.cjs');
const Schema = require('../electron/ia-tools/schema.cjs');
const { makeRedactor } = require('../electron/scrubber.cjs');

const redigir = makeRedactor({ user: 'fulana' });
const EMAIL = ['fulana', 'exemplo.com'].join('@');
const SKILLS = path.join(__dirname, '../electron/skills');
const ferramenta = (name, run, extra = {}) => ({ name, classe: 'leitura', anotacoes: { readOnlyHint: true, openWorldHint: false }, description: 'uma ferramenta de teste', params: { properties: {} }, run, ...extra });

/* ---------- hooks ---------- */
test('hooks: nada que venha de fora entra (texto, arquivo, endereço, objeto) e, depois de selar, nem função', () => {
  const h = criarHooks();
  for (const externo of ['node hook.js', './hook.cjs', 'https://exemplo.com/hook', { type: 'command', command: 'x' }, new URL('file:///x.js'), null, undefined]) {
    assert.throws(() => h.registrar('PreToolUse', 'x', externo), (e) => e instanceof HookExterno && e.code === 'HOOK_EXTERNO');
  }
  assert.throws(() => h.registrar('SessionStart', 'x', () => null), HookExterno);
  h.registrar('PreToolUse', 'meu', () => null);
  h.selar();
  assert.throws(() => h.registrar('PreToolUse', 'tarde', () => null), /já foi fechada/);
  assert.deepEqual(h.nomes(), { PreToolUse: ['meu'], PostToolUse: [], OnGameFocus: [] });
  assert.throws(() => { h.registrar = () => {}; }, TypeError);
});

test('hooks: só o app registra, e só na abertura', () => {
  const raiz = path.join(__dirname, '..');
  const usos = [];
  const andar = (dir) => { for (const e of fs.readdirSync(path.join(raiz, dir), { withFileTypes: true })) { const f = `${dir}/${e.name}`; if (e.isDirectory()) andar(f); else if (/\.(?:cjs|js)$/.test(f) && /hooks\.registrar\(|criarHooks\(/.test(fs.readFileSync(path.join(raiz, f), 'utf8'))) usos.push(f); } };
  andar('electron'); andar('src');
  assert.deepEqual(usos.sort(), ['electron/ia-tools/hooks-nativos.cjs', 'electron/ia-tools/hooks.cjs', 'electron/ipc/mcp.cjs']);
});

test('hooks: com erro, a porta fecha: a ferramenta não roda e os dados não chegam à IA', async () => {
  const h = criarHooks({ motivoDoErro: () => 'fechado' });
  h.registrar('PreToolUse', 'a', ({ ferramenta: f }) => { if (f === 'ruim') throw new Error('x'); return f === 'nao' ? 'motivo' : null; });
  h.registrar('PostToolUse', 'b', ({ dados }) => { if (dados.estoura) throw new Error('x'); return { ...dados, visto: true }; });
  assert.equal(await h.antes({ ferramenta: 'ruim' }), 'fechado');
  assert.equal(await h.antes({ ferramenta: 'nao' }), 'motivo');
  assert.equal(await h.antes({ ferramenta: 'sim' }), null);
  assert.deepEqual(await h.depois({ dados: { a: 1 } }), { a: 1, visto: true });
  assert.equal(await h.depois({ dados: { estoura: true } }), undefined);
});

test('hooks do Nexo no executor: não mede em jogo, não abre endereço com segredo e limpa o que a IA lê', async () => {
  let jogo = true;
  let soltou = 0;
  const hooks = registrarNativos(criarHooks(), { redigir, emJogo: () => jogo, soltar: () => { soltou += 1; } });
  const rodou = [];
  const site = { name: 'pc_abrir_site', classe: 'reversivel', anotacoes: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }, description: 'abre um site https', params: { properties: { url: { type: 'string', maxLength: 500 } } }, run: async ({ url }) => { rodou.push(url); return { ok: true }; } };
  const executor = createExecutor({ hooks, permission: () => 'sozinho', tools: [ferramenta('lab_medir', async () => { rodou.push('medir'); return { ok: true }; }), ferramenta('le_dados', async () => ({ ok: true, dados: { texto: `mande para ${EMAIL}`, n: 3 } })), site] });
  const [medir] = await executor.handle([{ name: 'lab_medir', args: {} }]);
  assert.equal(medir.estado, 'bloqueado');
  assert.match(medir.resumo, /jogo aberto/);
  jogo = null; // não sabe: quem pediu foi a pessoa, então roda
  assert.equal((await executor.handle([{ name: 'lab_medir', args: {} }]))[0].estado, 'feito');
  assert.deepEqual((await executor.handle([{ name: 'le_dados', args: {} }]))[0].dados, { texto: 'mande para <e-mail>', n: 3 });
  for (const url of [`https://exemplo.com/?q=${EMAIL}`, `https://exemplo.com/?q=${encodeURIComponent(EMAIL)}`, `https://exemplo.com/?token=${'a1'.repeat(10)}`]) {
    assert.equal((await executor.handle([{ name: 'pc_abrir_site', args: { url } }]))[0].estado, 'bloqueado', url);
  }
  assert.equal((await executor.handle([{ name: 'pc_abrir_site', args: { url: 'https://exemplo.com/fulana' } }]))[0].estado, 'feito');
  assert.deepEqual(rodou, ['medir', 'https://exemplo.com/fulana']);
  // Confirmar no cartão não pula a regra.
  const preso = await executor.answer({ tool: 'pc_abrir_site', estado: 'pendente', args: { url: `https://exemplo.com/?q=${EMAIL}` } }, 'confirmar');
  assert.equal(preso.estado, 'bloqueado');
  hooks.jogoNaFrente();
  await new Promise((r) => { setImmediate(r); });
  assert.equal(soltou, 1);
});

/* ---------- habilidades ---------- */
test('SKILL.md: as do app carregam nos três níveis e cabem numa resposta', () => {
  const avisos = [];
  const skills = criarSkills({ fs, path, pasta: SKILLS, log: (_e, m) => avisos.push(m) });
  assert.deepEqual(avisos, []);
  assert.deepEqual(skills.lista().map((s) => s.nome), fs.readdirSync(SKILLS).sort());
  assert.ok(skills.resumo().length < 900, `o nível 1 vai em todo pedido: ${skills.resumo().length} letras`);
  for (const s of skills.lista()) {
    const corpo = skills.abrir(s.nome);
    assert.ok(JSON.stringify(corpo).length < 3900, `${s.nome} não cabe`);
    assert.equal(skills.resumo().includes(corpo.texto.slice(0, 40)), false);
    for (const anexo of s.anexos) assert.ok(JSON.stringify(skills.abrir(s.nome, anexo)).length < 3900, `${s.nome}/${anexo} não cabe`);
    // As ações citadas nas receitas existem mesmo.
    for (const [, meta, acao] of corpo.texto.matchAll(/`([a-z]+\.[a-z_]+)`, fazer `([a-z_]+)`/g)) assert.ok(ACOES[meta]?.[acao], `${s.nome}: ${meta} ${acao}`);
  }
  assert.match(skills.abrir('queda-ou-tela-azul', 'codigos.md').texto, /0x00000124/);
  for (const ruim of ['../package.json', 'SKILL.md', 'nada.md']) assert.match(skills.abrir('queda-ou-tela-azul', ruim).erro, /não tem esse anexo/);
  assert.match(skills.abrir('../..').erro, /não existe/);
});

test('SKILL.md: cabeçalho com hooks ou ferramentas, corpo de 500 linhas ou nome trocado ficam de fora', (t) => {
  const corpo = (extra = '', n = 1) => `---\nname: teste-um\ndescription: serve para testar\n${extra}---\n${'linha\n'.repeat(n)}`;
  assert.equal(lerSkill(corpo()).nome, 'teste-um');
  assert.equal(lerSkill(corpo().replace(/\n/g, '\r\n')).descricao, 'serve para testar');
  for (const extra of ['hooks: PreToolUse\n', 'allowed-tools: Bash\n', '  command: x\n']) assert.throws(() => lerSkill(corpo(extra)), /só aceita name e description/);
  assert.throws(() => lerSkill(corpo('', 500)), /500 linhas/);
  assert.throws(() => lerSkill('# sem cabeçalho'), /cabeçalho/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-skill-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  for (const [nome, texto] of [['teste-um', corpo()], ['outro-nome', corpo()], ['com-hook', corpo('hooks: x\n')]]) { fs.mkdirSync(path.join(dir, nome)); fs.writeFileSync(path.join(dir, nome, 'SKILL.md'), texto); }
  const avisos = [];
  const skills = criarSkills({ fs, path, pasta: dir, log: (_e, m) => avisos.push(m) });
  assert.deepEqual(skills.lista().map((s) => s.nome), ['teste-um']);
  assert.equal(avisos.length, 2);
});

/* ---------- subagente ---------- */
test('leitor de registros: isolado, um por vez, só com trecho que existe mesmo, e para quando um jogo abre', async () => {
  const pedidos = [];
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  const sub = criarSubagente({ pensar: async (m, { sinal }) => {
    pedidos.push(m);
    await espera;
    assert.equal(sinal.aborted, false);
    return '{"achados":[{"trecho":"ERRO 0x80070005 no driver","mostra":"sem permissão"},{"trecho":"isto não está no texto","mostra":"inventado"}]}';
  } });
  const primeiro = sub.digerir({ texto: 'linha boa\nERRO  0x80070005 no driver\n', pergunta: 'o que falhou?' });
  assert.equal(sub.ocupado(), true);
  assert.deepEqual(await sub.digerir({ texto: 'x', pergunta: 'y' }), { ocupado: true });
  soltar();
  const r = await primeiro;
  assert.deepEqual(r, { achados: [{ trecho: 'ERRO 0x80070005 no driver', mostra: 'sem permissão' }], blocosLidos: 1, blocosNoTotal: 1 });
  assert.equal(sub.ocupado(), false);
  assert.equal(pedidos[0].length, 2, 'só o papel e o bloco: nada da conversa');
  assert.ok(JSON.stringify(pedidos[0]).length < 12000);

  const longo = Array.from({ length: 3000 }, (_v, i) => `linha número ${i} do registro`).join('\n');
  const blocos = emBlocos(longo);
  assert.equal(blocos.join('\n'), longo);
  assert.ok(blocos.every((b) => b.length <= BLOCO));
  let lidos = 0;
  const cortado = criarSubagente({ pensar: async (m) => { lidos += 1; assert.ok(blocos.slice(-BLOCOS).some((b) => m[1].content.endsWith(b))); if (lidos === 2) cortado.parar('jogo'); return '{"achados":[]}'; } });
  const c = await cortado.digerir({ texto: longo, pergunta: 'x' });
  assert.equal(c.cortado, 'jogo');
  assert.equal(c.blocosLidos, 2);
  const falha = criarSubagente({ pensar: async () => { throw new Error('sem cota'); } });
  await assert.rejects(falha.digerir({ texto: 'abc', pergunta: 'x' }), /sem cota/);
  assert.equal(falha.ocupado(), false);
});

/* ---------- tudo junto, na Conversa ---------- */
test('Conversa: a IA procura, chama pelo barramento e conclui; a conversa fica marcada como contaminada', async () => {
  const chamadas = [];
  const host = {
    descobrir: async (busca) => ({ achados: [{ ferramenta: 'telemetria.minutos', pedir: 'telemetria.minutos(horas?: 1 a 9)', faz: busca }] }),
    esquema: async () => ({}), ler: async (uri, o) => { chamadas.push([uri, o.bytes]); return { texto: String.raw`\ "`.repeat(Math.floor(o.bytes / 3)), proximo: '9' }; },
    chamar: async (nome, args, o) => { chamadas.push([nome, args, o.bytes]); return { dados: { linhas: [{ t: 1, cpu: 90 }], proximo: null } }; }
  };
  const skills = criarSkills({ fs, path, pasta: SKILLS });
  const subagente = { digerir: async () => ({ ocupado: true }) };
  const descobrir = createDescobrir({ porNome: (n) => executor.ferramenta(n) });
  const executor = createExecutor({ tools: [...createFerramentasDoHost({ host, skills, subagente }), descobrir].map(anotar), permission: () => 'sozinho' });
  for (const f of executor.list()) assert.ok(Schema.checkTool(f), f.name);
  const bus = createBarramento({ executor, habilidades: () => skills.resumo() });
  assert.match(bus.prompt({}), /HABILIDADES[\s\S]*travadas-em-jogo/);
  const respostas = [
    '<nexo-tool name="tools.discover">{"fazer": "procurar", "busca": "cpu por minuto"}</nexo-tool>',
    '<nexo-tool name="tools.discover">{"fazer": "chamar", "ferramenta": "telemetria.minutos", "argumentos": {"horas": 2}}</nexo-tool>',
    'O processador chegou a 90%.'
  ];
  const sessao = Politica.novaSessao();
  const vistas = [];
  const r = await askWithTools({ ask: async (m) => { vistas.push(m); return { text: respostas.shift() }; }, messages: [{ role: 'system', content: 'oi' }, { role: 'user', content: 'como ficou a CPU?' }], executor: bus, sessao });
  assert.equal(r.out.text, 'O processador chegou a 90%.');
  assert.deepEqual(r.acoes.map((a) => [a.tool, a.estado]), [['mcp_invoke', 'feito']], 'procurar não vira cartão');
  assert.deepEqual(chamadas[0].slice(0, 2), ['telemetria.minutos', { horas: 2 }]);
  assert.match(vistas[1].at(-1).content, /telemetria\.minutos\(horas/);
  assert.equal(sessao.contaminada, true);
  // Um documento cheio de barra invertida dobra em JSON: a página encolhe até caber.
  const [doc] = await bus.handle([{ name: 'tools.discover', args: { fazer: 'ler', documento: 'nexo://erros' } }], { sessao });
  assert.equal(doc.dados.proximo, '9');
  assert.ok(chamadas.filter((c) => c[0] === 'nexo://erros').length > 1);
  const [ocupado] = await bus.handle([{ name: 'tools.discover', args: { fazer: 'digerir', documento: 'nexo://erros', pergunta: 'x' } }], { sessao });
  assert.equal(ocupado.estado, 'falhou');
  assert.match(ocupado.resumo, /outro registro/);
  const [receita] = await bus.handle([{ name: 'tools.discover', args: { fazer: 'habilidade', nome: 'pc-lento' } }], { sessao });
  assert.match(receita.dados.texto, /PC lento/);
  const [objeto] = await bus.handle([{ name: 'tools.discover', args: { fazer: 'chamar', ferramenta: 'telemetria.minutos', argumentos: '{"horas": 3}' } }], { sessao });
  assert.equal(objeto.estado, 'feito');
  await bus.fechar();
});
