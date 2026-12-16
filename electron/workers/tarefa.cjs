/*
 * Worker do pool (v0.11.18, item 3): roda uma tarefa de utility-tarefas.cjs por vez e responde { id, ok, valor }.
 */
'use strict';

const { parentPort } = require('node:worker_threads');
const { rodar } = require('../runtime/utility-tarefas.cjs');

parentPort.on('message', ({ id, tarefa, dados } = {}) => {
  try {
    const valor = rodar(tarefa, dados);
    parentPort.postMessage({ id, ok: true, valor }, valor?.buffer instanceof ArrayBuffer ? [valor.buffer] : []);
  } catch (erro) {
    parentPort.postMessage({ id, ok: false, erro: erro?.message || String(erro) });
  }
});
