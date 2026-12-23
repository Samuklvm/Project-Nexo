/*
 * O som falhando no PipeWire (v0.11.20, item 12), pelo "pw-top" em modo texto: uma tabela por segundo com o tamanho do
 * bloco de som (QUANT), a taxa (RATE) e quantas vezes cada programa perdeu a hora de entregar o som (ERR). Só roda com
 * um jogo aberto, e sai junto com ele.
 *
 * createVigiaSom({ spawnFn, exe, aoFalhar }) → { comecar(), parar(), ligado() }
 *   aoFalhar({ nome, vezes, blocoMs })
 */
'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');

const MAX_DESISTE = 3;

// ESTADO ID QUANT RATE WAIT BUSY W/Q B/Q ERR FORMATO(16 letras) NOME. Cada tempo é "---", "+++" ou "25.3us", sem espaço.
const LINHA = /^\s*([A-Z])\s+(\d+)\s+(\d+)\s+(\d+)(?:\s+\S+){4}\s+(\d+) .{16} (.*)$/;

/** Uma linha do pw-top. "C" é a primeira tabela, ainda sem contas: os zeros dela não valem como ponto de partida. */
function interpretarLinha(texto) {
  const m = LINHA.exec(texto);
  if (!m || m[1] === 'C') return null;
  return { id: Number(m[2]), bloco: Number(m[3]), taxa: Number(m[4]), erros: Number(m[5]), nome: m[6].replace(/^[\s+=]+/, '').trim().slice(0, 60) };
}

function createVigiaSom({ spawnFn = spawn, exe, aoFalhar }) {
  let filho = null;
  let quedas = 0;
  let antes = new Map(); // id do nó → erros até agora

  function linha(texto) {
    const no = interpretarLinha(texto);
    if (!no) return;
    const eram = antes.get(no.id);
    antes.set(no.id, no.erros);
    // A primeira vez que um nó aparece só marca o ponto de partida: a conta dele é desde que ele abriu.
    if (eram === undefined || no.erros <= eram) return;
    aoFalhar({ nome: no.nome, vezes: no.erros - eram, blocoMs: no.bloco && no.taxa ? Math.round((no.bloco / no.taxa) * 10000) / 10 : null });
  }
  function acabou(este, falhou) {
    if (filho !== este) return;
    filho = null;
    if (falhou) quedas += 1;
  }
  return {
    comecar() {
      if (filho || quedas >= MAX_DESISTE) return false;
      const programa = exe();
      if (!programa) return false;
      antes = new Map();
      const este = spawnFn(programa, ['-b'], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C.UTF-8' } });
      filho = este;
      este.on('error', () => acabou(este, true));
      este.on('exit', () => acabou(este, true));
      readline.createInterface({ input: este.stdout }).on('line', linha);
      return true;
    },
    parar() { const este = filho; filho = null; este?.kill(); },
    ligado: () => filho !== null
  };
}

module.exports = { createVigiaSom, interpretarLinha };
