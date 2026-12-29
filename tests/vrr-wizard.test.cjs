/* O guia da taxa variável (v0.11.21, item 20): os números do roteiro, as exceções e um texto para cada passo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../src/vrr-wizard.js');
const textos = require('../locales/pt-BR/common.json');

test('o limite de FPS de cada tela', () => {
  assert.deepEqual([120, 144, 165, 240, 360].map(V.teto), [116, 138, 157, 224, 324]);
  for (const torta of [0, 30, 5000, Number.NaN, null, '144']) assert.equal(V.teto(torta), null);
  assert.deepEqual(V.montar({ hz: 0 }), { teto: null, passos: [] });
});

test('o Reflex segura o FPS sozinho; o Anti-Lag 2 não, e precisa do limite', () => {
  const passos = (extra) => V.montar({ hz: 144, ...extra }).passos;
  assert.deepEqual(passos({ atraso: 'reflex' }), ['taxa', 'ligar-nvidia', 'vsync-nvidia', 'vsyncJogo', 'reflexSegura']);
  assert.deepEqual(passos({ placa: 'amd', atraso: 'antilag2' }), ['taxa', 'ligar-amd', 'vsync-amd', 'vsyncJogo', 'antilag2', 'limite']);
  assert.equal(passos({ placa: 'outra' })[1], 'ligar-intel');
});

test('as exceções: competitivo e tela comum sem limite de taxa variável, OLED com aviso, Linux sem painel do driver', () => {
  const esports = V.montar({ hz: 240, jogo: 'esports', atraso: 'reflex', oled: true });
  assert.deepEqual([esports.teto, esports.passos], [null, ['taxa', 'esportsSemSincronia', 'reflex', 'esportsLimite']]);
  assert.deepEqual(V.montar({ hz: 60, vrr: false }), { teto: null, passos: ['taxa', 'semVrr', 'semVrrLimite'] });
  assert.equal(V.montar({ hz: 240, oled: true }).passos.at(-1), 'oled');
  assert.deepEqual(V.montar({ hz: 144, linux: true }).passos, ['taxa', 'ligarLinux', 'vsyncLinux', 'limite']);
});

test('todo passo tem texto, e nenhum texto sobra', () => {
  const usados = new Set();
  for (const placa of ['nvidia', 'amd', 'intel']) for (const atraso of ['nenhum', 'reflex', 'antilag2']) for (const jogo of ['outro', 'esports']) {
    for (const [vrr, oled, linux] of [[true, true, false], [true, false, true], [false, false, false]]) V.montar({ hz: 144, placa, atraso, jogo, vrr, oled, linux }).passos.forEach((id) => usados.add(id));
  }
  const escritos = Object.keys(textos).filter((chave) => chave.startsWith('atlas.vrr.passo.')).map((chave) => chave.slice('atlas.vrr.passo.'.length));
  assert.deepEqual([...usados].sort(), escritos.sort());
});
