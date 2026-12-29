/*
 * O GameMode da Feral num Linux de verdade (.github/workflows/linux-helper.yml): quem confere é o próprio GameMode, pelo
 * D-Bus da pessoa. O pedido vale pelo número do jogo, e não pela loja que o abriu.
 *   XDG_RUNTIME_DIR=/run/user/$(id -u) node tests/helpers/gamemode-real.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const { execFile, execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { createGameMode } = require('../../electron/linux/gamemode.cjs');

const NOME = 'com.feralinteractive.GameMode';
const run = (exe, args, timeout) => new Promise((resolve) => { execFile(exe, args, { timeout }, (erro, stdout) => resolve({ code: erro ? 1 : 0, stdout: String(stdout) })); });
const perguntar = (...resto) => execFileSync('/usr/bin/busctl', ['--user', ...resto], { encoding: 'utf8' }).trim();
/** 0 desligado, 1 ligado para outro, 2 ligado para este programa. */
const situacao = (pid) => Number(perguntar('call', NOME, '/com/feralinteractive/GameMode', NOME, 'QueryStatus', 'i', String(pid)).split(' ')[1]);
const quantos = () => perguntar('get-property', NOME, '/com/feralinteractive/GameMode', NOME, 'ClientCount');
async function ate(feito, limiteMs) {
  for (const fim = Date.now() + limiteMs; Date.now() < fim;) {
    if (feito()) return true;
    await new Promise((pronto) => { setTimeout(pronto, 250); }); // eslint-disable-line no-await-in-loop -- espera o GameMode notar
  }
  return false;
}

async function principal() {
  const gamemode = createGameMode({ run });
  assert.equal(gamemode.tem(), true);
  // A loja abre o jogo: só o jogo entra.
  const loja = spawn('/bin/sh', ['-c', 'sleep 60 & echo $!; wait'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const jogo = Number(String((await once(loja.stdout, 'data'))[0]).trim());
  assert.equal(situacao(jogo), 0);
  assert.equal(await gamemode.comecou(jogo), true);
  assert.deepEqual([situacao(jogo), situacao(loja.pid), quantos()], [2, 1, 'i 1'], 'o jogo entrou, a loja não');
  assert.equal(await gamemode.comecou(jogo), false, 'pedir de novo não tira o jogo que já entrou');
  assert.equal(situacao(jogo), 2);
  await gamemode.terminou();
  assert.equal(situacao(jogo), 0);

  assert.equal(await gamemode.comecou(jogo), true);
  process.kill(jogo);
  await once(loja, 'exit');
  assert.equal(await ate(() => quantos() === 'i 0', 30000), true, 'o jogo fechou sem avisar, e o GameMode largou sozinho');
  await gamemode.terminou();
  assert.equal(quantos(), 'i 0');
  console.log('o jogo entrou no GameMode pelo número dele, e saiu dos dois jeitos');
}

principal().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
