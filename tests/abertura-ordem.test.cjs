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

test('docs/ARQUITETURA.md acompanha o código: toda parte do processo principal e toda pasta de electron/ estão lá', () => {
  const doc = read('docs/ARQUITETURA.md');
  const partes = fs.readdirSync(path.join(root, 'electron/ipc')).map((f) => f.replace('.cjs', ''));
  const pastas = fs.readdirSync(path.join(root, 'electron'), { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'ipc').map((e) => `${e.name}/`);
  assert.deepEqual([...partes, ...pastas].filter((nome) => !doc.includes(`\`${nome}\``)), []);
  const citados = [...doc.matchAll(/`((?:electron|src|scripts|tests)\/[\w./-]+\.(?:cjs|js))`/g)].map((m) => m[1]);
  assert.deepEqual(citados.filter((f) => !fs.existsSync(path.join(root, f))), [], 'arquivo citado que não existe');
});

/*
 * Ponte da tela (correção da 0.11.17): a fatia 17.1 tirou do preload os métodos "sem uso", e o getSystemSnapshot foi
 * junto porque só o app.js (na raiz) o chamava. Sem ele a tela mostrava "Abra o app desktop para monitorar" e nenhuma
 * leitura. Aqui: todo desktopBridge.X que a tela chama existe no preload, e todo canal do preload tem quem responda.
 */
const andar = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
  const rel = path.posix.join(dir, e.name);
  if (e.isDirectory()) return ['node_modules', 'vendor', 'assets'].includes(e.name) ? [] : andar(rel);
  return /\.(js|html)$/.test(e.name) ? [rel] : [];
});

test('ponte: todo método que a tela usa existe no preload', () => {
  const preload = read('preload.cjs');
  const expostos = new Set([...preload.matchAll(/^ {2}(\w+)\s*:/gm)].map((m) => m[1]));
  const telas = ['app.js', 'index.html', ...andar('src')];
  const faltas = new Set();
  for (const arquivo of telas) {
    for (const m of read(arquivo).matchAll(/\b(?:desktopBridge|nexoDesktop)\??\.(\w+)/g)) if (!expostos.has(m[1])) faltas.add(`${m[1]} (${arquivo})`);
  }
  assert.deepEqual([...faltas], []);
  assert.ok(expostos.has('getSystemSnapshot'), 'a leitura do painel passa pela ponte');
});

test('ponte: todo canal que o preload chama tem quem responda no processo principal', () => {
  const canais = new Set([...read('preload.cjs').matchAll(/\bcall\(\s*'([^']+)'/g)].map((m) => m[1]));
  const principal = ['main.cjs', ...fs.readdirSync(path.join(root, 'electron/ipc')).map((f) => `electron/ipc/${f}`)].map(read).join('\n');
  const semResposta = [...canais].filter((c) => !principal.includes(`'${c}'`));
  assert.deepEqual(semResposta, []);
});

// O fluxo das novidades (vista só quando aparece e a pessoa fecha) é conferido em tests/novidades-janela.test.cjs.
