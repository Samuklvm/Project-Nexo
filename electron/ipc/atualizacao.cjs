/*
 * Processo principal · atualização automática (electron-updater): estado publicado para a tela e o registro dos
 * canais IPC (registerIpcHandler, com medição de lentidão).
 */
const { app, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const { SLOW_IPC_MS, crumb, diag, errorLog, isBug, noteInterruption, noteSlowIpc, trustedDocumentUrl } = nx;

  /** Notas da versão em todo estado da atualização (baixando, erro…): sem isso a tela mostrava "sem notas" no meio do download. */
  const releaseFields = () => ({ releaseName: nx.updateReleaseInfo?.releaseName, releaseDate: nx.updateReleaseInfo?.releaseDate, releaseNotes: nx.updateReleaseInfo?.releaseNotes });
  function publishUpdateStatus(state, details = {}) {
    if (!nx.mainWindow || nx.mainWindow.isDestroyed()) return;
    nx.mainWindow.webContents.send('updates:status', { state, ...details });
  }

  /** Os mesmos tratadores da tela, para as leituras da IA (electron/mcp/leituras.cjs escolhe quais e o que sai). */
  const canais = new Map();
  async function chamarCanal(channel, ...args) {
    const handler = canais.get(channel);
    if (!handler) throw new Error(t('atualizacao.main.essaLeituraNaoEstaDisponivel'));
    return nx.comEnergia(channel, () => handler(null, ...args));
  }

  function registerIpcHandler(channel, handler) {
    canais.set(channel, handler);
    ipcMain.handle(channel, async (event, ...args) => {
      if (event.senderFrame?.url !== trustedDocumentUrl) {
        throw new Error(t('atualizacao.main.origemNaoAutorizadaEstaOperacao'));
      }
      const started = performance.now();
      let result;
      let failure = null;
      try { result = await nx.comEnergia(channel, () => handler(event, ...args)); } catch (error) { failure = error || new Error(t('atualizacao.main.falhaSemDetalhe')); }
      // Instrumentação isolada: diag e registro nunca trocam o resultado (nem o erro original) da ação.
      const ms = performance.now() - started;
      diag.ipc(channel, ms, !failure);
      try {
        if (!/^(window|app:self-metrics|system:snapshot|sensors:snapshot|watch:current|session:sample|cortex:minute)/.test(channel)) crumb('ipc', channel, `${failure ? 'falhou' : 'ok'} ${Math.round(ms)}ms`);
        if (ms > (SLOW_IPC_MS[channel] ?? 30000)) noteSlowIpc(channel, ms);
      } catch { /* instrumentação nunca atrapalha */ }
      if (failure) {
        // Falha de uma ação: aviso quando é esperada (recusar o UAC, cancelar, sem rede); ERRO quando é bug nosso
        // (TypeError e afins) — esse vai para o painel. A tela recebe o erro original igual.
        try { errorLog.record({ source: 'ipc', level: isBug(failure) ? 'erro' : 'aviso', message: failure?.message || String(failure), stack: failure?.stack, context: { acao: channel, ms: Math.round(ms) } }); } catch { /* registro indisponível */ }
        throw failure;
      }
      return result;
    });
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => publishUpdateStatus('checking', { currentVersion: app.getVersion() }));
  autoUpdater.on('update-available', (info) => {
    nx.updateAvailableVersion = info.version;
    nx.updateReleaseInfo = info;
    nx.updateDownloaded = false;
    nx.updateProgress = null;
    publishUpdateStatus('available', {
      version: info.version,
      currentVersion: app.getVersion(),
      releaseName: info.releaseName,
      releaseDate: info.releaseDate,
      releaseNotes: info.releaseNotes
    });
  });
  autoUpdater.on('update-not-available', () => {
    nx.updateAvailableVersion = null;
    nx.updateReleaseInfo = null;
    nx.updateProgress = null;
    publishUpdateStatus('current', { version: app.getVersion(), currentVersion: app.getVersion() });
  });
  autoUpdater.on('download-progress', (progress) => {
    nx.updateProgress = {
      percent: Math.round(progress.percent),
      transferred: progress.transferred,
      total: progress.total,
      bytesPerSecond: progress.bytesPerSecond
    };
    publishUpdateStatus('downloading', {
      ...nx.updateProgress,
      ...releaseFields(),
      version: nx.updateAvailableVersion
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    nx.updateDownloaded = true;
    nx.updateAvailableVersion = info.version;
    // O evento de download costuma vir sem as notas: mantém as que chegaram em "update-available".
    nx.updateReleaseInfo = { ...info, releaseNotes: info.releaseNotes || nx.updateReleaseInfo?.releaseNotes || null, releaseName: info.releaseName || nx.updateReleaseInfo?.releaseName, releaseDate: info.releaseDate || nx.updateReleaseInfo?.releaseDate };
    info = nx.updateReleaseInfo;
    nx.updateProgress = { percent: 100, transferred: null, total: null, bytesPerSecond: 0 };
    publishUpdateStatus('downloaded', {
      version: info.version,
      currentVersion: app.getVersion(),
      releaseName: info.releaseName,
      releaseDate: info.releaseDate,
      releaseNotes: info.releaseNotes
    });
  });
  autoUpdater.on('update-cancelled', () => {
    nx.updateDownloadInProgress = false;
    publishUpdateStatus('available', {
      version: nx.updateAvailableVersion,
      releaseName: nx.updateReleaseInfo?.releaseName,
      releaseDate: nx.updateReleaseInfo?.releaseDate,
      releaseNotes: nx.updateReleaseInfo?.releaseNotes
    });
  });
  autoUpdater.on('error', (error) => { noteInterruption('atualizacao', error?.message || error, { versao: nx.updateAvailableVersion || null }, 'aviso'); });
  autoUpdater.on('error', (error) => publishUpdateStatus('error', {
    message: error.message,
    version: nx.updateAvailableVersion,
    releaseName: nx.updateReleaseInfo?.releaseName,
    releaseDate: nx.updateReleaseInfo?.releaseDate,
    releaseNotes: nx.updateReleaseInfo?.releaseNotes,
    percent: nx.updateProgress?.percent || 0,
    transferred: nx.updateProgress?.transferred,
    total: nx.updateProgress?.total,
    bytesPerSecond: nx.updateProgress?.bytesPerSecond || 0,
    canRetry: Boolean(nx.updateAvailableVersion)
  }));
  Object.assign(nx, { chamarCanal, publishUpdateStatus, registerIpcHandler, releaseFields });
};
