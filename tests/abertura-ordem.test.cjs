'use strict';
/*
 * Abertura do processo principal (correção da 0.11.17): cada parte de electron/ipc/*.cjs pega do estado comum (nx) o
 * que precisa assim que é instalada. Se uma parte for instalada antes de quem cria aquilo, o main.cjs quebra na
 * abertura e o Nexo não mostra janela nenhuma (foi o que aconteceu com idioma.cjs antes de atualizacao.cjs).
 * Este teste lê a ordem do main.cjs e confere que tudo o que cada parte desestrutura de nx já existe naquela hora.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const nomes = (lista) => lista.split(',').map((s) => s.trim().split(':')[0].trim()).filter(Boolean);

test('abertura: nenhuma parte do processo principal usa de nx algo que só é criado depois dela', () => {
  const ordem = [...read('main.cjs').matchAll(/require\('\.\/electron\/ipc\/(\w+)\.cjs'\)\(nx\)/g)].map((m) => m[1]);
  assert.ok(ordem.length > 10, 'achei as partes no main.cjs');
  const existe = new Set();
  const faltas = [];
  for (const parte of ordem) {
    const src = read(`electron/ipc/${parte}.cjs`);
    const corpo = src.slice(src.indexOf('module.exports'));
    const primeiro = corpo.match(/const\s*\{([^}]*)\}\s*=\s*nx\s*;/);
    for (const nome of primeiro ? nomes(primeiro[1]) : []) if (!existe.has(nome)) faltas.push(`${parte}.cjs usa ${nome}`);
    for (const m of src.matchAll(/Object\.assign\(nx,\s*\{([^}]*)\}/g)) nomes(m[1]).forEach((n) => existe.add(n));
    for (const m of src.matchAll(/\bnx\.(\w+)\s*=[^=]/g)) existe.add(m[1]);
  }
  assert.deepEqual(faltas, []);
  assert.ok(ordem.indexOf('idioma') > ordem.indexOf('atualizacao'), 'idioma.cjs vem depois de atualizacao.cjs');
});
