/*
 * O GameMode da Feral (v0.11.21, item 13): um programa que muitas distribuições já trazem e que deixa o Linux no modo de
 * jogo enquanto alguém pede. O Nexo só pede, sem senha; quem muda o sistema é ele, do jeito que a distribuição configurou.
 *
 *   createGameMode({ run }) → {
 *     tem()                      o programa está instalado
 *     ativo()                    alguém já pediu (true, false, ou null se ele não respondeu)
 *     segurar() / soltar()       para medir: ligado enquanto o Nexo segura
 *     comecou(pid) / terminou()  para jogar: entra com o jogo e sai com ele }
 */
'use strict';

const { spawn } = require('node:child_process');
const { linuxTool } = require('../system-path.cjs');

const PRAZO_MS = 5000;
const PEGAR_MS = 3000;
const PASSO_MS = 200;

function resposta(texto, sim, nao) {
  if (sim.test(texto)) return true;
  return nao.test(texto) ? false : null;
}

function createGameMode({ run, exe = linuxTool, spawnFn = spawn, dormir = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) }) {
  let preso = null;
  let doJogo = null;
  const programa = () => exe('gamemoded');
  const pedir = async (...args) => { const bin = programa(); return bin ? run(bin, args, PRAZO_MS) : { code: -1, stdout: '' }; };

  async function ativo() {
    const { code, stdout } = await pedir('-s');
    if (code !== 0) return null;
    return resposta(stdout, /gamemode is active/, /gamemode is inactive/);
  }
  async function esperar(quero) {
    for (let passou = 0; passou < PEGAR_MS; passou += PASSO_MS) {
      // eslint-disable-next-line no-await-in-loop -- pergunta de novo até ele mudar
      if (await ativo() === quero) return true;
      // eslint-disable-next-line no-await-in-loop -- idem
      await dormir(PASSO_MS);
    }
    return false;
  }

  async function segurar() {
    if (preso) return true;
    const bin = programa();
    if (!bin) return false;
    const filho = spawnFn(bin, ['-r'], { stdio: 'ignore' }); // sem número, ele pede e fica esperando
    preso = filho;
    const largou = () => { if (preso === filho) preso = null; };
    filho.once('error', largou);
    filho.once('exit', largou);
    if (await esperar(true)) return true;
    await soltar();
    return false;
  }
  async function soltar() {
    if (!preso) return true;
    preso.kill('SIGINT');
    preso = null;
    return esperar(false);
  }

  /** `-r<pid>` liga e desliga: pergunta antes, para não tirar um jogo que já entrou sozinho pelo gamemoderun. */
  const registrado = async (pid) => resposta((await pedir(`-s${pid}`)).stdout, /and \[\d+\] registered/, /not registered|is inactive/);
  async function comecou(pid) {
    if (!Number.isInteger(pid) || pid <= 1 || await registrado(pid) !== false) return false;
    if ((await pedir(`-r${pid}`)).code !== 0) return false;
    doJogo = pid;
    return true;
  }
  /** O GameMode larga sozinho um jogo que fechou; aqui é para quando a pessoa desliga o ajuste com o jogo aberto. */
  async function terminou() {
    const pid = doJogo;
    doJogo = null;
    if (pid !== null && await registrado(pid) === true) await pedir(`-r${pid}`);
  }

  return { tem: () => Boolean(programa()), ativo, segurar, soltar, comecou, terminou };
}

module.exports = { createGameMode };
