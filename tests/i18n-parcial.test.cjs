/* 0.11.18: a tradução pode sair incompleta, mas o app avisa quem usa o idioma, e a folga dos testes tem data para acabar. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Parcial = require('../src/i18n-parcial.js');
const { ATE, parcial } = require('./helpers/traducao-parcial.cjs');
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

test('folga: vale até a versão liberada (e as de teste dela) e acaba sozinha na seguinte', () => {
  assert.equal(ATE, '0.11.18');
  assert.deepEqual(['0.11.17', '0.11.18-beta.4', '0.11.18', '0.11.19', '0.12.0', '1.0.0'].map((v) => parcial(v)), [true, true, true, false, false, false]);
});
