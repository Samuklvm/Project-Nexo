/*
 * Mexer no sistema sem ninguém na frente do PC (0.11.19, item 60). O que roda dentro de `semJanela(fn)` nunca abre a
 * permissão do Windows: ou o serviço de ajustes faz, ou o pedido volta como recusado e o Nexo pergunta depois, num
 * cartão. A marca acompanha o trabalho inteiro (AsyncLocalStorage), então nenhum caminho no meio escapa dela.
 *
 * createSemJanela(pedirUac) → { elevate, semJanela }
 */
'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');

function createSemJanela(pedirUac) {
  const sozinho = new AsyncLocalStorage();
  return {
    elevate: (...args) => (sozinho.getStore() ? Promise.resolve({ declined: true, code: 1223, result: null }) : pedirUac(...args)),
    semJanela: (fn) => sozinho.run(true, fn)
  };
}

module.exports = { createSemJanela };
