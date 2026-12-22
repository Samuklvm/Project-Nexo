'use strict';
// JSON que a IA escreve (0.11.19, item 25): um leitor só para todos os provedores, o fecho do que veio cortado e a coerção
// pelo contrato, sem inventar valor.
const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../src/ia/json-tolerante.js');
const { conferir, lerComEsquema } = require('../src/ia/esquema-json.cjs');
const Composer = require('../electron/forge/test-composer.cjs');
const { parseCalls } = require('../electron/ia-tools/dialetos.cjs');

test('acha o objeto no jeito de cada provedor', () => {
  const certo = { a: 1, b: [1, 2], c: true };
  for (const t of [
    '{"a":1,"b":[1,2],"c":true}', 'Claro! Aqui está:\n```json\n{"a":1,"b":[1,2],"c":true}\n```\nQualquer coisa, avise.',
    '{"a":1,"b":[1,2,],"c":True,}', '<think>{"x":1}</think>{"a":1,"b":[1,2],"c":true}', 'use {assim} e {"a":1,"b":[1,2],"c":true}'
  ]) assert.deepEqual(J.procurar(t), { valor: certo, cortado: false }, t);
  assert.equal(J.ler('{"t":"uma\nlinha","n":None}').t, 'uma\nlinha');
  assert.equal(J.ler('{"t":"True, e uma vírgula,]"}').t, 'True, e uma vírgula,]', 'mexeu dentro do texto');
  for (const nada of ['', 'sem json', '[1,2]', '{', '{"a"', '{"a":', null, 7]) assert.equal(J.procurar(nada), null, String(nada));
});

test('cortado no fim: volta até o último valor inteiro; meio número e meia frase saem', () => {
  const cheio = '{"h":[{"inv":1,"texto":"disco cheio"},{"inv":128,"texto":"memória"}],"fim":true}';
  for (let n = 1; n < cheio.length; n += 1) {
    const r = J.procurar(cheio.slice(0, n));
    if (!r) continue;
    assert.equal(r.cortado, true);
    for (const h of r.valor.h || []) {
      assert.ok(h.inv === undefined || h.inv === 1 || h.inv === 128, `inventou o número ${h.inv}`);
      assert.ok(h.texto === undefined || ['disco cheio', 'memória'].includes(h.texto), `meia frase: ${h.texto}`);
    }
  }
  assert.deepEqual(J.ler(cheio.slice(0, 55)), { h: [{ inv: 1, texto: 'disco cheio' }, { inv: 128 }] });
  assert.equal(J.procurar(cheio.slice(0, 60), { inteiro: true }), null);
  assert.equal(J.fechar(`${'['.repeat(80)}1`), null, 'aninhado demais');
});

test('texto enorme ou torto não trava', () => {
  const t0 = performance.now();
  J.procurar('{'.repeat(60000)); J.procurar('{"a":"'.repeat(9000)); J.procurar(`{${',"a":1'.repeat(9000)}`);
  assert.ok(performance.now() - t0 < 3000);
});

const CONTRATO = { type: 'object', required: ['n'], properties: {
  n: { type: 'number', minimum: 0, maximum: 100 }, ok: { type: 'boolean' }, lista: { type: 'array', maxItems: 3, items: { type: 'integer' } },
  efeito: { type: 'string', enum: ['sobe', 'desce'] }, texto: { type: 'string', maxLength: 5 }, dentro: { type: 'object', properties: { x: { type: 'integer' } } }
} };

test('coerção pelo contrato: acerta a forma, nunca inventa valor', () => {
  assert.deepEqual(lerComEsquema('{"n":"12,5","ok":"sim","lista":["3",4.5,"x",7],"efeito":" sobe ","texto":"abcdefg","dentro":{"x":"9"},"sobra":1}', CONTRATO),
    { ok: true, valor: { n: 12.5, ok: true, lista: [3, 7], efeito: 'sobe', texto: 'abcde', dentro: { x: 9 } }, cortado: false });
  assert.deepEqual(conferir({ n: 1, ok: 'talvez', lista: 5, efeito: null, dentro: 'x' }, CONTRATO), { ok: true, valor: { n: 1, lista: [5] } });
  assert.deepEqual(conferir({ n: 1, lista: [1, 2, 3, 4] }, CONTRATO).valor.lista, [1, 2, 3]);
  for (const ruim of [{ n: 'muito' }, { n: 101 }, { n: '' }, { n: null }, {}]) assert.equal(conferir(ruim, CONTRATO).ok, false, JSON.stringify(ruim));
  assert.deepEqual(lerComEsquema('nada', CONTRATO), { ok: false, motivo: 'sem JSON' });
  assert.throws(() => conferir({}, { type: 'date' }), /fora do contrato/);
});

test('o que vai AGIR nunca usa um JSON remontado: método de teste e pedido de ferramenta cortados são recusados', async () => {
  const metodo = '{"nome":"Disco","objetivo":"x","passos":[{"op":"bench","bench":"disk","rodadas":3,"rotulo":"A"},{"op":"bench","bench":"disk","rodadas":3,"rotulo":"B"},{"op":"comparar","a":"A","b":"B","espera":"igual"}';
  const criar = (texto) => Composer.createTestComposer({ pensar: async () => texto, benches: ['disk'] }).projetar({});
  assert.equal((await criar(`${metodo}]}`)).ok, true);
  assert.equal((await criar(metodo)).ok, false);
  assert.equal(parseCalls('<nexo-tool name="pc_fechar_app">{"app": "Ste</nexo-tool>')[0].error, 'JSON inválido');
});
