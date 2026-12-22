'use strict';
// Item 41 na IA: o motor manda códigos e a frase nasce no idioma da pessoa (motivos dos modelos na tela, erros no
// processo principal). O texto em português mora só em locales/pt-BR.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarFalhas } = require('../electron/ia/falhas.cjs');

const raiz = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
const settings = JSON.parse(read('locales/pt-BR/settings.json'));
const system = JSON.parse(read('locales/pt-BR/system.json'));
const partes = ['electron/ia.cjs', ...fs.readdirSync(path.join(raiz, 'electron/ia')).filter((f) => f.endsWith('.cjs')).map((f) => `electron/ia/${f}`)];

test('todo motivo que o motor pode dar tem frase, e nenhum sai escrito no código', () => {
  const fontes = read('src/ia/models.js') + read('src/ia/providers/escolha-de-modelos.js');
  const codigos = new Set([...fontes.matchAll(/\bc: '(\w+)'/g)].map((m) => m[1]).concat([...fontes.matchAll(/c: tier[^}]+/g)].flatMap((m) => [...m[0].matchAll(/'(\w+)'/g)].map((x) => x[1]))));
  assert.ok(codigos.size >= 18, `achei só ${codigos.size} códigos`);
  for (const c of codigos) assert.ok(settings[`settings.ia.why.${c}`], `sem frase: ${c}`);
  for (const k of Object.keys(settings).filter((x) => x.startsWith('settings.ia.why.'))) assert.ok(codigos.has(k.slice(16)), `frase sem uso: ${k}`);
  assert.ok(!/reasons\.push\(['`]/.test(fontes));
});

test('todo erro da IA tem frase no idioma da tela, com o motivo que o resto do Nexo usa', () => {
  const usados = new Set();
  for (const f of partes) {
    const fonte = read(f);
    assert.ok(!/iaError/.test(fonte), `${f}: erro com texto fixo`);
    for (const m of fonte.matchAll(/(?:falha|frase|comOutros)\(([^;]*)/g)) {
      for (const id of m[1].matchAll(/'([\w.]+)'/g)) if (`system.ia.falha.${id[1]}` in system) usados.add(id[1]);
    }
  }
  for (const kind of read('electron/ia/conexoes.cjs').match(/const LOGIN = new Set\(\[([^\]]+)/)[1].matchAll(/'(\w+)'/g)) usados.add(`login.${kind[1]}`);
  for (const k of Object.keys(system).filter((x) => x.startsWith('system.ia.falha.'))) assert.ok(usados.has(k.slice(16)), `frase sem uso: ${k}`);

  const { falha } = criarFalhas((_chave, _vars, texto) => texto);
  const e = falha('chaveNaoAceita', { name: 'Groq' }, 'chave');
  assert.equal(e.kind, 'chave');
  assert.match(e.message, /^O Groq não aceitou essa chave/);
  const en = criarFalhas((chave, vars) => `${chave}|${vars.name}`);
  assert.equal(en.falha('chaveNaoAceita', { name: 'Groq' }).message, 'system.ia.falha.chaveNaoAceita|Groq');
});
