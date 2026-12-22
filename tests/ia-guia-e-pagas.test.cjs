'use strict';
// Fatia 18.6c: o guia "Qual IA usar" (itens 32 e 33), o cartão das chaves pagas com o teto e o simulador (34 a 38) e o
// manifesto em Sobre (31). As telas são funções puras: aqui se confere o texto que a pessoa lê, com os dados do motor.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Precos = require('../src/ia/pricing-catalog.js');
const { simular } = require('../src/ia/simulador-custo.js');
const Pagas = require('../src/views/ia/pagas.js');
const Guia = require('../src/views/ia/guia.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const pt = JSON.parse(read('locales/pt-BR/settings.json'));
const t = (key, vars = {}) => {
  assert.ok(key in pt, `chave sem tradução: ${key}`);
  return pt[key].replace(/\{(\w+)\}/g, (_m, k) => { assert.ok(k in vars, `${key}: faltou {${k}}`); return String(vars[k]); });
};
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const AGORA = Date.UTC(2026, 11, 22, 15);
const ctx = (extra = {}) => ({
  t, esc, money: (v) => `US$ ${Number(v).toFixed(2)}`, num: String, dia: (at) => new Date(at).toISOString().slice(0, 10),
  hora: (at) => new Date(at).toISOString(), icone: '', status: (on, r) => `<i data-on="${on}">${esc(r)}</i>`, dica: (id) => `dica ${id}`,
  aberto: () => false, escolhido: 'openrouter', ...extra
});
const paga = (id) => {
  const m = Precos.modelo(id);
  const virada = Precos.proximaVirada(m, AGORA);
  const p = Precos.precoEm(m, AGORA);
  return { id, label: m.label, in: p.in, out: p.out, mes: { jogador: simular(m, 'jogador', AGORA), entusiasta: simular(m, 'entusiasta', AGORA) }, ...(virada ? { virada } : {}) };
};
const estado = (byok = {}, conectada = true) => ({
  byok: { capUsd: 5, spentUsd: 1, fracao: 0.2, nivel: 'livre', tokensHoje: 10, tokensDia: 0, ...byok },
  providers: [{ id: 'groq', connected: true }],
  paidKeys: [
    { id: 'openai', name: 'OpenAI', connected: false, models: [paga('gpt-6-luna')] },
    { id: 'googlepago', name: 'Google', connected: conectada, persistent: true, model: 'gemini-3.8-flash', models: [paga('gemini-3.8-flash'), paga('gemini-3.5-flash')] }
  ]
});

test('teto: cada nível do motor tem a frase dele, e o medidor some quando não há teto', () => {
  const frases = {
    'cap.off': { capUsd: 0, nivel: 'desligado' }, 'cap.ok': {}, 'cap.near': { nivel: 'alerta', fracao: 0.9 },
    'cap.over': { nivel: 'bloqueado', fracao: 1 }, 'cap.held': { nivel: 'bloqueado', fracao: 0.97 }
  };
  for (const [chave, b] of Object.entries(frases)) {
    const html = Pagas.cartao(estado(b), ctx(), AGORA);
    assert.ok(html.includes(pt[`settings.ia.${chave}`]), chave);
    assert.equal(html.includes('<meter'), chave !== 'cap.off');
  }
  const dia = Pagas.cartao(estado({ nivel: 'dia', tokensDia: 10 }), ctx(), AGORA);
  assert.match(dia, /voltam às 2026-12-23T00:00:00\.000Z/, 'o limite de tokens volta na virada do dia');
  assert.match(dia, /Hoje foram 10 de 10\./);
});

test('chaves pagas: o desempate é uma chave própria, desligada até a pessoa ligar', () => {
  const caixa = (b) => /<input type="checkbox" data-byok-on="desempate"[^>]*>/.exec(Pagas.cartao(estado(b), ctx(), AGORA))[0];
  assert.doesNotMatch(caixa(), /checked/);
  assert.match(caixa({ desempate: true }), /checked/);
});

test('chaves pagas: aviso da virada de preço só no modelo escolhido, e a chave nunca aparece', () => {
  const html = Pagas.cartao(estado(), ctx(), AGORA);
  assert.match(html, /Gemini 3\.8 Flash: o preço muda em 2027-01-01, para 2 vezes o de hoje/);
  assert.equal(html.match(/data-byok-model=/g).length, 1, 'só quem está conectado escolhe modelo');
  assert.match(html, /<input data-campo="chave" type="password"/);
  const depois = estado();
  depois.paidKeys[1].model = 'gemini-3.5-flash';
  assert.ok(!Pagas.cartao(depois, ctx(), AGORA).includes('para 2 vezes o de hoje'));
  assert.equal(Pagas.cartao({}, ctx(), AGORA), '', 'sem chaves pagas no estado, sem cartão');
});

test('simulador: os dois perfis para todos os modelos, com o que muda a conta', () => {
  const html = Pagas.cartao(estado(), ctx(), AGORA);
  const linhas = html.match(/<tbody>.*<\/tbody>/s)[0].match(/<tr>/g).length;
  assert.equal(linhas, 3);
  assert.match(html, /80 perguntas por mês/);
  assert.match(html, /900 perguntas por mês/);
  assert.ok(html.includes(pt['settings.ia.sim.alert.sem-cache']));
  assert.ok(html.includes('O preço muda em 2027-01-01.'));
  const barato = estado();
  barato.paidKeys[0].models[0].mes.jogador = { perguntas: 1, usd: 0.004, semCache: 0.004, alertas: [] };
  assert.match(Pagas.cartao(barato, ctx(), AGORA), /menos de US\$ 0\.01/);
});

test('todo aviso que o simulador pode dar tem texto', () => {
  const avisos = new Set(Precos.MODELOS.flatMap((m) => simular(m, 'jogador', AGORA).alertas).concat(simular({ in: 1, out: 1, lido: 1, pensa: true }, 'jogador', AGORA).alertas));
  assert.deepEqual([...avisos].sort((a, b) => a.localeCompare(b)), ['pensa', 'sem-cache', 'virada']);
  for (const a of avisos) assert.ok(pt[`settings.ia.sim.alert.${a}`], a);
});

test('guia: 6 provedores grátis ou mais, um passo a passo para cada, e nada empurra para o pago', () => {
  const gratis = Guia.PROVEDORES.filter((p) => !p.pago);
  assert.ok(gratis.length >= 6);
  assert.ok(!Guia.PROVEDORES[0].pago, 'começa pelo grátis');
  const vazio = { providers: [], paidKeys: [], byok: {} };
  for (const p of Guia.PROVEDORES) {
    const html = Guia.render(vazio, ctx({ escolhido: p.id }));
    assert.match(html, new RegExp(`value="${p.id}" checked`));
    assert.match(html, /<ol class="ia-steps">/);
    assert.ok(html.includes(esc(pt[`settings.ia.guide.${p.id}`])));
    assert.equal(html.includes('data-ia="byok-cap"'), Boolean(p.pago), `${p.id}: só o pago pede teto`);
    assert.equal(html.includes('data-campo="conta"'), Boolean(p.conta));
    if (p.id !== 'openrouter') assert.match(html, new RegExp(`data-ia="prov-key" data-prov="${p.id}"`));
  }
  const html = Guia.render(vazio, ctx());
  assert.equal(html.match(/<th scope="row">/g).length, Guia.LINHAS.length);
  assert.ok(html.includes(pt['settings.ia.cmp.verdict']));
  assert.match(Guia.render(estado(), ctx({ escolhido: 'groq' })), /Groq: já está conectado/);
});

test('a tela carrega os dois blocos antes dela, e os provedores do guia têm link de chave', () => {
  const index = read('index.html');
  const ordem = ['src/views/ia/pagas.js', 'src/views/ia/guia.js', 'src/view-ia.js'].map((f) => index.indexOf(`"${f}"`));
  assert.ok(ordem[0] > 0 && ordem[0] < ordem[1] && ordem[1] < ordem[2]);
  const links = read('src/view-ia.js').match(/const provLink = \{([^}]+)\}/)[1];
  for (const p of Guia.PROVEDORES.slice(1)) assert.match(links, new RegExp(`\\b${p.id}: '`), p.id);
  assert.match(read('src/view-conversa/acoes.js'), /'conectar'\) Nexo\.openIaGuide/);
});

test('Sobre: o manifesto diz código aberto, nada pago e nenhum servidor no meio da IA', () => {
  const index = read('index.html');
  for (const k of ['factCode', 'factFree', 'factDirect']) {
    assert.ok(index.includes(`data-i18n="settings.about.${k}">${pt[`settings.about.${k}`]}`), k);
  }
  assert.match(JSON.parse(read('package.json')).license, /GPL-3\.0/);
});
