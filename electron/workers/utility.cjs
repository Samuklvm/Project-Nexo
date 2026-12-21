/*
 * Ponto de entrada do utilityProcess do Nexo (v0.11.18, item 1). Roda fora do processo principal: as tarefas de
 * electron/runtime/utility-tarefas.cjs, o pool de workers (min(núcleos || 4, 8)) e o Cortex com a memória dele.
 */
'use strict';

const path = require('node:path');
const { instalar } = require('../runtime/utility-servico.cjs');
const { createWorkerPool } = require('../runtime/worker-pool.cjs');

const pool = createWorkerPool({ arquivo: path.join(__dirname, 'tarefa.cjs') });

// Este arquivo mora fora do app.asar; o Cortex e o que ele usa continuam dentro, e só são lidos quando o app pede.
const RAIZ = path.join(__dirname, '..', '..').replace(/app\.asar\.unpacked(?=$|[\\/])/, 'app.asar');
let lado = null;
const cortex = {
  receber(msg) {
    if (!lado) lado = require(path.join(RAIZ, 'electron', 'cortex-remoto', 'lado.cjs')).criarLado({ enviar: (resposta) => process.parentPort.postMessage(resposta) });
    lado.receber(msg);
  },
  fechar: () => lado?.fechar()
};

instalar(process.parentPort, { pool, servicos: { cortex } });
