/* A tradução pode sair incompleta: o app avisa quem usa o idioma, e os testes ainda pegam arquivo de idioma cortado. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Parcial = require('../src/i18n-parcial.js');
const { MINIMO, esperadas, cobertura } = require('./helpers/traducao-parcial.cjs');
const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const motor = (locale, tabela) => ({
  DEFAULT: 'pt-BR', locale, MESSAGES: { 'pt-BR': { a: 'um', b: 'dois', c: 'três' }, [locale]: tabela },
  t: (key, vars) => `${key} ${vars.percent}`, fmtPercent: (n) => `${Math.round(n * 100)}%`
});

test('aviso: a conta sai das tabelas, arredonda para baixo e some quando a tradução termina', () => {
  assert.equal(Parcial.traduzido(motor('ru', { a: '1', b: '2' })), 0.66);
  assert.equal(Parcial.traduzido(motor('ru', { a: '1', b: '2', c: '3' })), null, 'completo: sem aviso');
  assert.equal(Parcial.traduzido({ ...motor('ru', {}), locale: 'pt-BR' }), null, 'o português é a fonte');
  assert.equal(Parcial.traduzido({ ...motor('ru', {}), MESSAGES: {} }), null, 'tabelas ainda não carregadas');
  const muitas = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, 'x']));
  const { k0: _fora, ...quase } = muitas;
  assert.equal(Parcial.traduzido({ DEFAULT: 'pt-BR', locale: 'de', MESSAGES: { 'pt-BR': muitas, de: quase } }), 0.99, 'faltando uma, nunca diz 100%');
});

test('aviso: a linha fica em Ajustes e a mensagem na tela sai uma vez por idioma', () => {
  const [guardado, avisos] = [new Map(), []];
  const antes = [globalThis.localStorage, globalThis.showToast];
  globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v) };
  globalThis.showToast = (m) => avisos.push(m);
  try {
    const linha = { hidden: true, textContent: '' };
    const doc = { getElementById: (id) => (id === 'ui-language-partial' ? linha : null) };
    Parcial.mostrar(doc, motor('ru', { a: '1' }));
    Parcial.mostrar(doc, motor('ru', { a: '1' }));
    assert.equal(linha.hidden, false);
    assert.equal(linha.textContent, 'settings.languagePartial 33%');
    assert.equal(avisos.length, 1);
    Parcial.mostrar(doc, motor('ko', { a: '1', b: '2', c: '3' }));
    assert.deepEqual([linha.hidden, linha.textContent, avisos.length], [true, '', 1]);
  } finally {
    for (const [i, nome] of ['localStorage', 'showToast'].entries()) { if (antes[i] === undefined) delete globalThis[nome]; else globalThis[nome] = antes[i]; }
  }
  const html = ler('index.html');
  assert.match(html, /id="ui-language-partial"/);
  assert.ok(html.indexOf('src/i18n-parcial.js') > html.indexOf('src/i18n.js'));
  assert.match(JSON.parse(ler('locales/pt-BR/settings.json'))['settings.languagePartial'], /\{percent\}/);
});

test('folga: chave por traduzir passa; órfã e ordem trocada não; idioma cortado fica abaixo do piso', () => {
  const fonte = { a: 'um', b: 'dois', c: 'três' };
  assert.deepEqual(esperadas(fonte, { a: '1', c: '3' }), ['a', 'c']);
  assert.notDeepEqual(esperadas(fonte, { a: '1', x: '?' }), ['a', 'x'], 'órfã');
  assert.notDeepEqual(esperadas(fonte, { c: '3', a: '1' }), ['c', 'a'], 'ordem');
  assert.equal(cobertura({ um: fonte, dois: { d: 'quatro' } }, { um: { a: '1', b: '2' } }), 0.5);
  assert.ok(cobertura({ um: fonte }, { um: {} }) < MINIMO);
});
