/* A medida da internet sob carga num processo de trabalho: encher a rede não pode travar a janela, nem a janela atrasar o relógio. */
'use strict';
const { parentPort } = require('node:worker_threads');
const { createCarga } = require('../net/carga.cjs');

const parar = new AbortController();
parentPort.once('message', () => parar.abort());
void createCarga()({ sinal: parar.signal, aoPasso: (passo) => parentPort.postMessage({ passo }) })
  .then((medida) => ({ medida }), (erro) => ({ erro: String(erro?.code || erro?.message || erro).slice(0, 80) }))
  .then((fim) => { parentPort.postMessage(fim); process.exit(0); });
