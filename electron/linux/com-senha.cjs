/*
 * Um programa do Linux que precisa de administrador enquanto o Nexo usa (v0.11.20, itens 13 e 14). A pessoa clica, o
 * sistema pede a senha UMA vez, e o programa vive preso ao Nexo: quando ele desliga a peça, fecha ou cai, o programa
 * recebe o "pare" sozinho, sem pedir a senha de novo.
 *
 * Como: o pkexec abre uma casca que troca de lugar com o programa (exec) e deixa um vigia lendo a entrada. O Nexo segura
 * a outra ponta dela; se a ponta some, por qualquer motivo, o vigia manda parar e, 3 s depois, encerra. A linha é fixa e o
 * programa entra como argumento, nunca como texto dela.
 *
 *   createComSenha({ fs, exe }) → ligar({ programa, args, aoLer }) → { parar(), fim: Promise<{ motivo, texto }> }
 *   motivo: 'parado' (o Nexo pediu) · 'recusado' (a pessoa fechou a senha) · 'sem-permissao' · 'caiu' (o programa saiu sozinho)
 */
'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { linuxTool, systemTool } = require('../system-path.cjs');

const CASCA = 'exec 3<&0; ( read -r _ <&3; kill -INT $$; sleep 3; kill -KILL $$ ) >/dev/null 2>&1 & exec "$@" </dev/null 3<&-';
const RECUSOU = 126;
const SEM_PERMISSAO = 127;
const TEXTO_MAX = 400;

/** O programa é do sistema: do root, e só ele pode mudar. Sem isso, a senha da pessoa abriria um arquivo de qualquer um. */
function doSistema(fs, arquivo) {
  try {
    const s = fs.statSync(arquivo);
    return s.isFile() && s.uid === 0 && (s.mode & 0o022) === 0;
  } catch { return false; }
}

function motivoDaSaida(codigo, pediu) {
  if (pediu) return 'parado';
  if (codigo === RECUSOU) return 'recusado';
  return codigo === SEM_PERMISSAO ? 'sem-permissao' : 'caiu';
}

function createComSenha({ fs, exe = linuxTool, spawnFn = spawn }) {
  function ligar({ programa, args = [], aoLer = () => {} }) {
    const pkexec = exe('pkexec');
    if (!pkexec) return { parar() {}, fim: Promise.resolve({ motivo: 'sem-permissao', texto: '' }) };
    if (!doSistema(fs, programa)) return { parar() {}, fim: Promise.resolve({ motivo: 'caiu', texto: 'EPERM' }) };
    const filho = spawnFn(pkexec, ['--disable-internal-agent', systemTool('sh'), '-c', CASCA, 'nexo', programa, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let pediu = false;
    let texto = '';
    filho.stdin.on('error', () => { /* o programa saiu antes: o fim já conta */ });
    filho.stderr.on('data', (pedaco) => { texto = `${texto}${pedaco}`.slice(-TEXTO_MAX); });
    readline.createInterface({ input: filho.stdout }).on('line', aoLer);
    const parar = () => { pediu = true; filho.stdin.end(); };
    const fim = new Promise((pronto) => {
      const acabou = (codigo) => { const motivo = motivoDaSaida(codigo, pediu); filho.stdin.destroy(); pronto({ motivo, texto: texto.trim() }); };
      filho.once('error', () => acabou(SEM_PERMISSAO));
      filho.once('exit', acabou);
    });
    return { parar, fim };
  }
  return { ligar };
}

module.exports = { createComSenha, doSistema, CASCA };
