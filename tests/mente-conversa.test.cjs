'use strict';
/* 0.11.19, fatia 19.1: a Mente Viva na Conversa. A linha do topo, as linhas do "Agora no Cortex" e o que ele andou pensando. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { criarMenteViva } = require('../electron/runtime/mente-viva.cjs');
const Glassbox = require('../src/cortex/glassbox.js');

const raiz = path.join(__dirname, '..');
const PT = JSON.parse(fs.readFileSync(path.join(raiz, 'locales/pt-BR/cortex.json'), 'utf8'));
const CODIGO = fs.readFileSync(path.join(raiz, 'src/view-conversa/mente.js'), 'utf8');

test('mente viva: fora da vigia diz o que ele faz; vigiando, só o estado', () => {
  let testando = null;
  const viva = criarMenteViva({ testando: () => testando, now: () => 5000 });
  assert.deepEqual(viva.agora(), { estado: 'VIGILANCIA_LOCAL', desde: 5000, evento: null });
  viva.ver({ estado: 'TESTANDO_HIPOTESE', codigo: 'trabalho.medir', inv: 3, texto: 'texto longo', dados: { alvo: 'Plano de energia' } });
  const { estado, evento } = viva.agora();
  assert.deepEqual([estado, evento.codigo, evento.dados.alvo], ['TESTANDO_HIPOTESE', 'trabalho.medir', 'Plano de energia']);
  assert.equal('texto' in evento, false, 'a linha não leva o raciocínio');
  viva.ver({ estado: 'VIGILANCIA_LOCAL' });
  assert.equal(viva.agora().evento, null);
  testando = 'medir';
  viva.conversa().fim();
  assert.deepEqual([viva.agora().estado, viva.agora().evento], ['TESTANDO_HIPOTESE', null], 'o evento da Conversa não passa por teste');
});

/** A parte da tela, com um DOM de mentira do tamanho que ela usa. */
function tela({ agora, sala = 'conversa' } = {}) {
  const env = { pedidos: 0, desenhos: 0, relogios: [], sala, agora };
  const el = { hidden: true, textContent: '', title: '', addEventListener: (_n, fn) => { env.clicar = fn; } };
  const menu = { open: false, querySelector: () => ({ focus: () => { env.foco = true; } }) };
  const window = {
    NexoI18n: { t: (k, v = {}) => (PT[k] || k).replace(/\{(\w+)\}/g, (_, n) => v[n]) }, NexoGlassbox: Glassbox,
    NexoJornal: { visivel: (j) => Boolean(j) }, __nexoCortexView: { settings: {}, renderVigilia: () => { env.desenhos += 1; }, tituloDaMente: (e) => `Medindo: ${e.dados.alvo}` }
  };
  const contexto = vm.createContext({
    window, Nexo: { state: { view: 'cortex' }, inSala: (s) => s === env.sala, on: () => {} }, document: { visibilityState: 'visible', addEventListener: () => {} },
    escapeHtml: (s) => String(s).replaceAll('<', '&lt;'), setTimeout: (fn, ms) => env.relogios.push([fn, ms]), clearTimeout: () => { env.relogios = []; }
  });
  vm.runInContext(CODIGO, contexto);
  const ctx = { $: (id) => ({ 'cv-mood': el, 'cx-vigilia': menu })[id], has: () => true, when: () => 'ontem', bridge: { menteAgora: async () => { env.pedidos += 1; return env.agora; } }, mind: null };
  window.NexoPartes['view-conversa/mente'](ctx);
  return { env, ctx, el, menu, window };
}

test('mente viva: a linha do topo e as três linhas do menu', async () => {
  const { env, ctx, el, menu, window } = tela({ agora: { estado: 'TESTANDO_HIPOTESE', evento: { n: 1, codigo: 'trabalho.medir', dados: { alvo: 'Plano' } } } });
  ctx.mind = { humor: { humor: 'sério' }, proximo: 'Medir de novo', itens: [{ at: 1, tipo: 'reflexao', texto: 'p'.repeat(400) }] };
  await ctx.acompanhar();
  assert.equal(el.textContent, '□ Testando');
  assert.match(el.title, /^sério · /);
  const linhas = window.NexoMenteViva.linhas();
  assert.deepEqual([...linhas.map((l) => l.text.slice(0, 13))], ['Medindo: Plan', 'Medir de novo', 'p'.repeat(13)]);
  assert.ok(linhas[2].text.length <= 180);
  env.clicar();
  assert.ok(menu.open && env.foco);
  window.__nexoCortexView.settings.pausa = { on: true };
  assert.equal(window.NexoMenteViva.linhas()[0].text, 'Pausado por você');
});

test('mente viva: só lê com a Conversa à vista e só redesenha quando algo muda', async () => {
  const { env, ctx } = tela({ agora: { estado: 'VIGILANCIA_LOCAL', evento: null } });
  await ctx.acompanhar(); await ctx.acompanhar();
  assert.deepEqual([env.pedidos, env.desenhos, env.relogios.length], [2, 1, 1]);
  env.sala = 'saude';
  await ctx.acompanhar();
  assert.deepEqual([env.pedidos, env.relogios.length], [2, 0], 'trocou de sala: para de perguntar');
});

test('mente viva: cada tipo de pensamento tem nome, o texto é escapado e o jornal não se repete', () => {
  const { ctx } = tela();
  ctx.jornal = { pontos: [{ tipo: 'receita', texto: 'já contei' }], passo: null };
  ctx.mind = { itens: [{ at: 1, tipo: 'receita', texto: 'já contei' }, { at: 1, tipo: 'achado', texto: '<img>' }, { at: 1, tipo: 'hipotese', texto: 'b' }] };
  const html = ctx.mindHtml();
  assert.match(html, /Descoberta, ontem.*&lt;img>.*Suspeita nova, ontem/);
  assert.doesNotMatch(html, /já contei/);
  assert.match(ctx.newsHtml(), /já contei/);
  const humores = [...fs.readFileSync(path.join(raiz, 'src/cortex/voz.js'), 'utf8').matchAll(/humor: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(humores.length >= 8);
  for (const h of humores) { assert.ok(PT[`cortex.conversa.humor.${h === 'sério' ? 'serio' : h}`], h); assert.match(CODIGO, new RegExp(`${h}: '`)); }
});
