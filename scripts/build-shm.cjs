/*
 * Compila o leitor do anel de sensores (native/shm) com o node-gyp que já vem com o electron-builder e deixa o resultado
 * em native/shm/dist/nexo_shm.node. Usa só a Node-API, que não muda entre versões: o mesmo arquivo serve ao Node e ao
 * Electron. No Windows precisa do Visual Studio com C++ (o do GitHub já tem).
 *   npm run build:shm
 *
 * O pacote de cabeçalhos do Node é baixado aqui e entregue pronto ao node-gyp (--tarball): o projeto usa o tar 8 em todas
 * as dependências, por segurança, e o node-gyp 12 ainda descompacta direto da rede de um jeito que o tar 8 não aceita.
 * NEXO_NODE_DIR=<pasta do Node> compila sem baixar nada.
 */
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pasta = path.join(__dirname, '..', 'native', 'shm');

async function baixar(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function cabecalhos(temporaria) {
  const { headersUrl } = process.release;
  const nome = path.posix.basename(new URL(headersUrl).pathname);
  const [pacote, somas] = await Promise.all([baixar(headersUrl), baixar(new URL('SHASUMS256.txt', headersUrl))]);
  const esperado = somas.toString('utf8').split('\n').map((l) => l.trim().split(/\s+/)).find(([, arquivo]) => arquivo === nome)?.[0];
  if (!esperado || createHash('sha256').update(pacote).digest('hex') !== esperado) throw new Error(`${nome}: o arquivo baixado não confere com o SHASUMS256.txt`);
  const destino = path.join(temporaria, nome);
  fs.writeFileSync(destino, pacote);
  return destino;
}

async function principal() {
  const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-shm-'));
  try {
    const origem = process.env.NEXO_NODE_DIR ? `--nodedir=${process.env.NEXO_NODE_DIR}` : `--tarball=${await cabecalhos(temporaria)}`;
    execFileSync(process.execPath, [require.resolve('node-gyp/bin/node-gyp.js'), 'rebuild', '--release', '--arch=x64', origem], { cwd: pasta, stdio: 'inherit' });
  } finally {
    fs.rmSync(temporaria, { recursive: true, force: true });
  }
  fs.mkdirSync(path.join(pasta, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(pasta, 'build', 'Release', 'nexo_shm.node'), path.join(pasta, 'dist', 'nexo_shm.node'));
  console.log('ok: native/shm/dist/nexo_shm.node');
}

principal().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
