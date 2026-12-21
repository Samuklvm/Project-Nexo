/*
 * Processo principal · utilityProcess do Motor RAGE (v0.11.18, itens 1 a 3).
 *
 * Com a flag app.utilityWorker ligada, as tarefas de electron/runtime/utility-tarefas.cjs rodam num processo auxiliar
 * (com pool de workers) e a tela ganha um canal direto com ele (MessageChannelMain). Desligada, nx.utility.chamar()
 * roda as mesmas tarefas aqui. 'utility:status' mostra em que modo está.
 */
const path = require('path');
const { app, utilityProcess, MessageChannelMain } = require('electron');
const { createUtilityHost } = require('../runtime/utility-host.cjs');
const { createFlagsLocais } = require('../runtime/flags-locais.cjs');

const APP_DIR = path.join(__dirname, '..', '..');
// os workers ficam fora do app.asar (asarUnpack): o processo auxiliar e os workers do pool carregam de lá
const workerFile = (name) => path.join(APP_DIR, 'electron', 'workers', name).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

module.exports = function instalar(nx) {
  const { crumb, registerIpcHandler } = nx;
  const noPerfil = (nome) => () => path.join(app.getPath('userData'), nome);
  const flags = createFlagsLocais({
    arquivo: noPerfil('flags.json'), ajustes: noPerfil('nexo-settings.json'), argv: process.argv,
    aoMudar: (chaves) => { if (chaves.includes('app.utilityWorker')) nx.utility?.conferir(); }
  });
  nx.flags = flags;

  const host = createUtilityHost({
    fork: (entrada, args, opcoes) => utilityProcess.fork(entrada, args, opcoes),
    MessageChannelMain,
    entrada: workerFile('utility.cjs'),
    ligado: () => flags.valor('app.utilityWorker'),
    aoEvento: (tipo, info) => { try { crumb('utility', tipo, JSON.stringify(info || {}).slice(0, 120)); } catch { /* sem rastro */ } }
  });
  nx.utility = host;

  app.whenReady().then(() => host.iniciar()).catch(() => {});
  // cada janela que carregar ganha o canal direto (e de novo a cada recarga: a porta antiga morre com a página)
  app.on('browser-window-created', (_event, win) => {
    win.webContents.on('did-finish-load', () => host.abrirCanal(win.webContents));
  });
  app.on('before-quit', () => host.parar());

  registerIpcHandler('utility:status', async () => ({ ...host.status(), flags: flags.todas() }));
};
