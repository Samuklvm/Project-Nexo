'use strict';

/*
 * `const` e `let` no alto de um script da tela valem para os outros scripts, mas NÃO viram `window.nome`. Quem escreve
 * `window.desktopBridge` recebe `undefined` e o botão fica mudo sem erro nenhum: o "Diagnosticar a rede" saiu assim na
 * 0.11.19.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');

function scripts(pasta) {
  return fs.readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const inteiro = path.join(pasta, item.name);
    if (item.isDirectory()) return scripts(inteiro);
    return item.name.endsWith('.js') ? [inteiro] : [];
  });
}

test('ninguém procura em window um nome que só existe como const ou let de outro script', () => {
  const textos = new Map([path.join(RAIZ, 'app.js'), ...scripts(path.join(RAIZ, 'src'))]
    .map((arquivo) => [path.relative(RAIZ, arquivo), fs.readFileSync(arquivo, 'utf8').replace(/\r\n/g, '\n')]));
  const soltos = new Set();
  const dados = new Set();
  for (const texto of textos.values()) {
    for (const [, nome] of texto.matchAll(/^(?:const|let|class) (\w+)/gm)) soltos.add(nome);
    for (const [, nome] of texto.matchAll(/(?:window|globalThis|root|global)\.(\w+) ?= ?[^=]/g)) dados.add(nome);
  }
  assert.ok(soltos.has('desktopBridge'), 'a ponte com o app continua sendo uma const do core.js');
  const mudos = [];
  for (const [arquivo, texto] of textos) {
    for (const [, nome] of texto.matchAll(/window\.(\w+)/g)) if (soltos.has(nome) && !dados.has(nome)) mudos.push(`${arquivo}: window.${nome}`);
  }
  assert.deepEqual(mudos, []);
});
