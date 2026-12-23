'use strict';
// Acerto de primeira (0.11.19, item 48): como a volta das ferramentas julga cada habilidade aberta, o que o 👎 e o refazer
// mudam, a contagem que recomeça quando o SKILL.md muda, os pedidos com contrato e a tela.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarQualidade, instalar, JANELA, MINIMO } = require('../electron/ia/qualidade.cjs');
const { askWithTools } = require('../electron/ia-tools/loop.cjs');
const { criarSkills } = require('../electron/ia-tools/skills-loader.cjs');
const { createConversa } = require('../electron/conversa.cjs');
const Descoberta = require('../src/cortex/descoberta.js');
const Coordenador = require('../src/cortex/coordenador.js');
const { render } = require('../src/views/ia/raio-x.js');
const { memFs } = require('./ia-conversa.comum.cjs');

const SKILLS = path.join(__dirname, '..', 'electron', 'skills');
const chamada = (nome, args = {}) => `<nexo-tool name="${nome}">${JSON.stringify(args)}</nexo-tool>`;
const abre = chamada('nexo_habilidade', { nome: 'pc-lento' });
const acao = (tool, estado, extra = {}) => ({ id: tool, tool, args: tool === 'nexo_habilidade' ? { nome: 'pc-lento' } : {}, estado, resumo: '', ...(tool === 'nexo_habilidade' ? { dados: { versao: 'v1' } } : {}), ...extra });
/** Um executor que devolve as rodadas combinadas. */
const executor = (...rodadas) => ({ list: () => [{ name: 'nexo_habilidade', params: {} }, { name: 'medir', params: {} }], prompt: () => 'FERRAMENTAS', handle: async () => rodadas.shift(), resultsText: () => '' });
const responde = (...textos) => async () => ({ text: textos.shift(), model: 'm', via: 'groq' });

async function julgada(segunda, textos = [abre, chamada('medir'), 'Pronto.']) {
  const r = await askWithTools({ ask: responde(...textos), messages: [{ role: 'user', content: 'está lento' }], executor: executor([acao('nexo_habilidade', 'feito')], segunda) });
  return r.receitas;
}

test('habilidade: acerta quando a medição seguinte roda; pedido recusado, falha ou nenhuma medição é erro', async () => {
  assert.deepEqual(await julgada([acao('medir', 'feito')]), [{ nome: 'pc-lento', versao: 'v1', ok: true }]);
  assert.equal((await julgada([acao('medir', 'pendente')]))[0].ok, true, 'esperar a pessoa confirmar não é erro da receita');
  assert.equal((await julgada([acao('medir', 'falhou')]))[0].ok, false);
  assert.equal((await julgada([acao('medir', 'falhou', { dica: 'Argumentos recusados' })]))[0].ok, false);
  assert.equal((await julgada([], [abre, 'Acho que é o antivírus.']))[0].ok, false, 'leu a receita e não mediu nada');
  assert.equal(await julgada([acao('medir', 'bloqueado')]), undefined, 'barrado por um teste em andamento: não conta');
  const semReceita = await askWithTools({ ask: responde(chamada('medir'), 'Pronto.'), messages: [], executor: executor([acao('medir', 'feito')]) });
  assert.ok(!('receitas' in semReceita));
});

test('contagem: taxa só a partir do mínimo, janela com teto, e um SKILL.md novo recomeça do zero', async () => {
  const mem = memFs();
  let hora = 0;
  const abrir = () => criarQualidade({ fs: mem, path, dir: '/d', now: () => (hora += 1) });
  const q = abrir();
  for (let i = 0; i < MINIMO - 1; i += 1) await q.anotar('habilidade', 'pc-lento', true, { versao: 'v1' }); // eslint-disable-line no-await-in-loop
  assert.equal((await q.resumo()).habilidade[0].taxa, null);
  await q.anotar('habilidade', 'pc-lento', false, { versao: 'v1' });
  assert.deepEqual((await abrir().resumo()).habilidade, [{ nome: 'pc-lento', usos: 5, acertos: 4, taxa: 0.8 }], 'sobrevive a fechar o app');
  await q.anotar('habilidade', 'pc-lento', true, { versao: 'v2' });
  assert.equal((await q.resumo()).habilidade[0].usos, 1);
  for (let i = 0; i < JANELA + 10; i += 1) await q.anotar('pedido', 'leitor', true); // eslint-disable-line no-await-in-loop
  assert.equal((await q.resumo()).pedido[0].usos, JANELA);
  await q.anotar('pedido', '../../fora', true);
  await q.anotar('outro', 'leitor', true);
  assert.deepEqual((await q.resumo()).pedido.map((p) => p.nome), ['leitor']);
  const estragado = memFs(); await estragado.writeFile(path.join('/d', 'ia-qualidade.json'), '{"usos":[{"tipo":"pedido"},nada');
  assert.deepEqual((await criarQualidade({ fs: estragado, path, dir: '/d' }).resumo()).pedido, []);
});

test('Conversa: o 👎 e refazer a mesma pergunta derrubam o acerto; tirar o 👎 devolve; mudar a pergunta não conta', async () => {
  const mem = memFs();
  let hora = 1000;
  const now = () => (hora += 10);
  const qualidade = criarQualidade({ fs: mem, path, dir: '/d', now });
  const textos = () => [abre, chamada('medir'), 'Era o disco.'];
  const fila = [...textos(), ...textos(), ...textos()];
  const rodadas = [1, 2, 3].flatMap(() => [[acao('nexo_habilidade', 'feito')], [acao('medir', 'feito')]]);
  const c = createConversa({ fs: mem, path, dir: '/d', now, executor: executor(...rodadas), ia: { ask: async () => ({ text: fila.shift(), model: 'm', via: 'groq' }), qualidade } });
  const nota = async () => { const [h] = (await qualidade.resumo()).habilidade; return [h.usos, h.acertos]; };
  const v = await c.send(null, 'está lento');
  assert.deepEqual(await nota(), [1, 1]);
  await c.rate(v.atual, 1, 'ruim');
  assert.deepEqual(await nota(), [1, 0]);
  await c.rate(v.atual, 1, null);
  assert.deepEqual(await nota(), [1, 1]);
  await c.send(v.atual, 'está lento', { refazer: true });
  assert.deepEqual(await nota(), [2, 1], 'a primeira resposta não serviu');
  await c.send(v.atual, 'está lento ao abrir jogos', { refazer: true });
  assert.deepEqual(await nota(), [3, 2], 'a pergunta mudou: a segunda resposta continua valendo');
});

test('pedidos com contrato: conta a resposta inteira no formato; texto solto e JSON cortado são erro; sem contrato, nada', async () => {
  const ctx = { fs: memFs(), path, dir: '/d', ask: async (m) => ({ text: m }) };
  instalar(ctx);
  await ctx.ask('{"ideias":[]}', { esquema: Descoberta.RESPOSTA });
  await ctx.ask('Não achei nada.', { esquema: Descoberta.RESPOSTA });
  await ctx.ask('{"hipoteses":[{"inv":1,"texto":"a"},{"inv":2,"te', { esquema: Coordenador.RESPOSTA });
  assert.equal((await ctx.ask('oi')).text, 'oi');
  assert.deepEqual((await ctx.qualidade.resumo()).pedido, [{ nome: 'coordenador', usos: 1, acertos: 0, taxa: null }, { nome: 'descoberta', usos: 2, acertos: 1, taxa: null }]);
  assert.ok(!/ideias|achei/.test([...ctx.fs.files.values()].join('')), 'nem a pergunta nem a resposta são guardadas');
});

test('tela: toda habilidade e todo pedido têm nome; com poucos usos aparece quantos faltam', () => {
  const pt = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'pt-BR', 'settings.json'), 'utf8'));
  const t = (key, vars = {}) => { assert.ok(key in pt, `falta ${key}`); return pt[key].replace(/\{(\w+)\}/g, (_m, k) => String(vars[k])); };
  const tp = (key, count, vars) => t(`${key}_${count === 1 ? 'one' : 'other'}`, { count, ...vars });
  const skills = criarSkills({ fs, path, pasta: SKILLS });
  const habilidade = skills.lista().map((s) => ({ nome: s.nome, usos: 1, acertos: 1, taxa: null }));
  for (const s of skills.lista()) assert.match(skills.abrir(s.nome).versao, /^[0-9a-f]{8}$/);
  const pedido = ['coordenador', 'descoberta', 'leitor'].map((nome) => ({ nome, usos: 12, acertos: 9, taxa: 0.75 }));
  const html = render({ qualidade: { minimo: MINIMO, habilidade, pedido } }, t, tp);
  assert.match(html, /Acerto de primeira/);
  assert.match(html, /PC lento<\/b> · 1 uso até agora, a nota sai com 5/);
  assert.match(html, /Ler registros compridos<\/b> · 75% em 12 usos/);
  assert.ok(!render({ qualidade: { minimo: MINIMO, habilidade: [], pedido: [] } }, t, tp).includes('Acerto de primeira'));
});
