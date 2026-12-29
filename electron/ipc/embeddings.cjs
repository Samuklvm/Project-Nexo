/*
 * Processo principal · busca por sentido (v0.11.19): liga electron/ia/embeddings.cjs ao app e aos Ajustes. O modelo só
 * é baixado quando a pessoa pede, e a conta toda é feita neste PC.
 */
const { app, net, powerMonitor } = require('electron');
const os = require('os');
const path = require('path');
const { Worker } = require('node:worker_threads');
const { createEmbeddings } = require('../ia/embeddings.cjs');
const { createModelo } = require('../ia/embeddings/modelo.cjs');
const { createMotor } = require('../ia/embeddings/motor.cjs');

// O worker e as bibliotecas dele ficam fora do app.asar (asarUnpack), como os outros workers.
const WORKER = path.join(__dirname, '..', 'workers', 'embeddings.cjs').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

module.exports = function instalar(nx) {
  const { cortexGameInForeground, errorLog, registerIpcHandler } = nx;
  const registrar = (etapa, e) => { try { errorLog.record({ source: 'principal', level: 'aviso', message: `Busca por sentido: ${String(e?.message || e).slice(0, 300)}`, context: { etapa } }); } catch { /* registro indisponível */ } };
  const modelo = createModelo({ dir: path.join(app.getPath('userData'), 'modelos'), fetch: (url, init) => net.fetch(url, init), log: registrar, guarda: nx.guarda });
  const motor = createMotor({ arquivos: modelo.arquivos, criarWorker: (dados) => new Worker(WORKER, { workerData: dados }) });
  const embeddings = createEmbeddings({
    modelo, motor, log: registrar, cortex: () => nx.cortex, memoriaLivre: () => os.freemem(),
    podeTrabalhar: async () => !powerMonitor?.isOnBatteryPower?.() && !(await cortexGameInForeground())
  });

  registerIpcHandler('ia:sentido', async () => modelo.estado());
  registerIpcHandler('ia:sentido-aquecer', async () => embeddings.aquecer()); // a pessoa começou a escrever na Conversa
  registerIpcHandler('ia:sentido-baixar', async (_event, mesmoAssim) => {
    if (mesmoAssim === true) nx.guarda.seguir('ia:sentido');
    modelo.baixar().then((estado) => { if (estado.instalado) embeddings.chegou(); }).catch((e) => registrar('baixar', e));
    return modelo.estado(); // a tela acompanha perguntando o estado
  });
  registerIpcHandler('ia:sentido-cancelar', async () => modelo.cancelar());
  registerIpcHandler('ia:sentido-remover', async () => { await motor.parar(); return modelo.remover(); });

  embeddings.comecar();
  app.on('before-quit', () => { void embeddings.parar(); });
  nx.embeddings = embeddings;
};
