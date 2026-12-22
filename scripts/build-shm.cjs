/*
 * Compila o leitor do anel de sensores (native/shm) com o node-gyp que já vem com o electron-builder e deixa o resultado
 * em native/shm/dist/nexo_shm.node. Usa só a Node-API, que não muda entre versões: o mesmo arquivo serve ao Node e ao
 * Electron. No Windows precisa do Visual Studio com C++ (o do GitHub já tem).
 *   npm run build:shm
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const pasta = path.join(__dirname, '..', 'native', 'shm');
const extras = process.env.NEXO_NODE_DIR ? [`--nodedir=${process.env.NEXO_NODE_DIR}`] : [];
execFileSync(process.execPath, [require.resolve('node-gyp/bin/node-gyp.js'), 'rebuild', '--release', '--arch=x64', ...extras], { cwd: pasta, stdio: 'inherit' });
fs.mkdirSync(path.join(pasta, 'dist'), { recursive: true });
fs.copyFileSync(path.join(pasta, 'build', 'Release', 'nexo_shm.node'), path.join(pasta, 'dist', 'nexo_shm.node'));
console.log('ok: native/shm/dist/nexo_shm.node');
