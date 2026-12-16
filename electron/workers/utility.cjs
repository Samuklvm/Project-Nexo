/*
 * Ponto de entrada do utilityProcess do Nexo (v0.11.18, item 1). Roda fora do processo principal: as tarefas de
 * electron/runtime/utility-tarefas.cjs e o pool de workers (min(núcleos || 4, 8)) ficam aqui.
 */
'use strict';

const path = require('node:path');
const { instalar } = require('../runtime/utility-servico.cjs');
const { createWorkerPool } = require('../runtime/worker-pool.cjs');

const pool = createWorkerPool({ arquivo: path.join(__dirname, 'tarefa.cjs') });
instalar(process.parentPort, { pool });
