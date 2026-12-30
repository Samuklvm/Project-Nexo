/*
 * Processo principal · a janela: identidade na barra de tarefas, criação da janela (com a política de segurança) e
 * os canais de minimizar, maximizar, fechar e estado.
 */
const { app, BrowserWindow, clipboard, ipcMain, shell, screen } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs/promises');
const path = require('path');
const { fitWorkArea } = require('../window-bounds.cjs');
const { systemMonitor } = require('../system-path.cjs');
const { peloInstalador } = require('../loja-microsoft.cjs');
const { t } = require('../../src/i18n.js');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const {
    crumb, diag, errorLog, getHardwareSensors, getSystemSnapshot, getTopProcesses, listDrives, registerIpcHandler,
    trail, trustedDocumentUrl
  } = nx;

  // Mesmo appId do electron-builder (package.json > build.appId): é o que liga a janela ao atalho do Menu Iniciar.
  const APP_USER_MODEL_ID = 'com.samuklvm.nexo';

  /*
   * Escondida, a tela precisa continuar medindo a 1 Hz (sessões, laboratório) e, ao mesmo tempo, soltar a memória do
   * desenho. `backgroundThrottling: false` fazia só a primeira parte: com ele o document.hidden nunca vira true, e a
   * janela na bandeja segurava tudo como se estivesse à vista. Estes dois ajustes mantêm os temporizadores e a
   * prioridade no ritmo normal sem mentir para a tela.
   */
  app.commandLine?.appendSwitch('disable-background-timer-throttling');
  app.commandLine?.appendSwitch('disable-renderer-backgrounding');

  // Barra de tarefas do Windows: grava na própria janela o ID, o ícone (do .exe instalado) e o nome. Assim o Windows
  // não depende do cache de ícones nem de um atalho antigo (que mostrava "Electron" ou um ícone em branco).
  function pinTaskbarIdentity(win) {
    if (process.platform !== 'win32' || !peloInstalador(app) || typeof win?.setAppDetails !== 'function') return;
    try {
      win.setAppDetails({ appId: APP_USER_MODEL_ID, appIconPath: process.execPath, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'Nexo Device Care' });
    } catch (error) {
      console.error('[barra de tarefas]', error);
    }
  }

  function createWindow() {
    const workArea = screen?.getPrimaryDisplay?.().workAreaSize;
    nx.mainWindow = new BrowserWindow({
      ...fitWorkArea(workArea),
      frame: false,
      show: false,
      // Aberto com o Windows (--hidden): a tela nasce sabendo que está escondida e não desenha nada até aparecer.
      paintWhenInitiallyHidden: !nx.startHidden,
      backgroundColor: '#060919',
      title: 'Nexo Device Care',
      // No Windows o .ico (16 a 256 px) dá o ícone nítido na barra de tarefas; o PNG fica para o Linux.
      icon: path.join(APP_DIR, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(APP_DIR, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: nx.installUiLanguage ? [`--nexo-ui-language=${nx.installUiLanguage}`] : []
      }
    });
    pinTaskbarIdentity(nx.mainWindow);

    if (typeof nx.mainWindow.maximize === 'function') nx.mainWindow.maximize();
    nx.mainWindow.once('ready-to-show', () => { if (!nx.startHidden) nx.mainWindow?.show(); });
    nx.mainWindow.webContents.on('will-navigate', (event, url) => {
      if (url !== trustedDocumentUrl) event.preventDefault();
    });
    nx.mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const publishWindowState = () => {
      if (!nx.mainWindow || nx.mainWindow.isDestroyed()) return;
      nx.mainWindow.webContents.send('window:state', { maximized: nx.mainWindow.isMaximized() });
    };
    // Travada da tela: registra quanto tempo durou (quando ela volta) e o que vinha acontecendo antes.
    let frozenAt = 0;
    nx.mainWindow.on('unresponsive', () => { diag.count('janelaTravou'); frozenAt = Date.now(); crumb('tela', 'travou'); });
    nx.mainWindow.on('responsive', () => {
      if (!frozenAt) return;
      const seconds = Math.round((Date.now() - frozenAt) / 1000);
      frozenAt = 0;
      errorLog.record({ source: 'interface', level: seconds >= 10 ? 'erro' : 'aviso', message: seconds >= 10 ? `A janela do Nexo parou de responder por ${seconds} s` : 'A janela do Nexo demorou para responder', context: { tela: 'janela', segundos: seconds, trilha: trail.slice(-10), ...(seconds >= 10 ? {} : { vigia: 'janela-sem-resposta' }) } });
    });
    nx.mainWindow.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => { if (isMainFrame) errorLog.record({ source: 'interface', message: `A tela não carregou (${code} ${description})`, context: { codigo: code, principal: Boolean(isMainFrame), alvo: String(url || '').startsWith('file:') ? 'arquivo do app' : 'outro' } }); });
    nx.mainWindow.webContents.on('preload-error', (_event, _path, error) => errorLog.record({ source: 'interface', message: `Falha no preload: ${error?.message || error}`, stack: error?.stack }));
    nx.mainWindow.on('maximize', publishWindowState);
    nx.mainWindow.on('unmaximize', publishWindowState);
    nx.mainWindow.loadURL(trustedDocumentUrl);
    nx.mainWindow.on('closed', () => {
      nx.mainWindow = null;
    });
  }

  // Registro de erros: a interface manda os erros dela; a tela de Ajustes lista, copia, abre a pasta e limpa.
  ipcMain.on('log:report', (event, payload) => {
    if (event.senderFrame?.url !== trustedDocumentUrl || !payload || typeof payload !== 'object') return;
    errorLog.record({ source: 'interface', level: payload.level === 'aviso' ? 'aviso' : 'erro', message: String(payload.message || '').slice(0, 600), stack: String(payload.stack || '').slice(0, 4000), context: payload.context && typeof payload.context === 'object' ? payload.context : undefined });
  });
  // Trilha vinda da tela: troca de tela e ações com nome fixo (nada digitado).
  ipcMain.on('log:crumb', (event, payload) => {
    if (event.senderFrame?.url !== trustedDocumentUrl || !payload || typeof payload !== 'object') return;
    const kind = /^[a-z]{2,10}$/.test(String(payload.kind)) ? payload.kind : 'tela';
    const name = String(payload.name || '').replace(/[^\w.:-]/g, '').slice(0, 40);
    if (name) crumb(kind, name);
  });
  // Copiar (item 58): a área de transferência fica aqui, não na tela. Só texto, com teto, sem ler o que já estava lá.
  registerIpcHandler('app:copy-text', async (_event, text) => {
    if (typeof text !== 'string' || text.length > 200000) throw new Error(t('janela.textoInvalidoCopiar'));
    clipboard.writeText(text);
    return { ok: true };
  });
  registerIpcHandler('log:list', async (_event, options) => errorLog.list({ limit: Math.min(500, Number(options?.limit) || 100) }));
  registerIpcHandler('log:export', async () => errorLog.exportText());
  registerIpcHandler('log:clear', async () => errorLog.clear());
  registerIpcHandler('log:open-folder', async () => { await fs.mkdir(errorLog.dir, { recursive: true }); const problem = await shell.openPath(errorLog.dir); return { ok: !problem }; });

  registerIpcHandler('window:minimize', () => {
    nx.mainWindow?.minimize();
    return { ok: true };
  });

  registerIpcHandler('window:toggle-maximize', () => {
    if (!nx.mainWindow) return { maximized: false };
    if (nx.mainWindow.isMaximized()) nx.mainWindow.unmaximize();
    else nx.mainWindow.maximize();
    return { maximized: nx.mainWindow.isMaximized() };
  });

  registerIpcHandler('window:close', () => {
    if (nx.settings.tray && nx.tray) { nx.mainWindow?.hide(); nx.notifyOnce('tray', nx.tr('system.notify.trayTitle', null, 'O Nexo continua na bandeja'), nx.tr('system.notify.trayBody', null, 'Ele segue observando seus jogos. Clique no ícone perto do relógio para abrir ou sair.')); }
    else nx.mainWindow?.close();
    return { ok: true };
  });

  registerIpcHandler('window:get-state', () => ({ maximized: nx.mainWindow?.isMaximized() || false }));

  registerIpcHandler('system:snapshot', getSystemSnapshot);

  registerIpcHandler('sensors:snapshot', getHardwareSensors);

  registerIpcHandler('system:top-processes', getTopProcesses);

  registerIpcHandler('system:task-manager', async () => {
    // Windows: o Gerenciador de Tarefas. Linux: o monitor de sistema da área de trabalho (GNOME, KDE, Xfce…).
    const monitor = systemMonitor();
    if (!monitor) throw new Error(t('janela.naoAcheiMonitorSistemaInstalado'));

    await new Promise((resolve, reject) => {
      const taskManager = spawn(monitor, [], { detached: true, stdio: 'ignore' });
      taskManager.once('spawn', () => {
        taskManager.unref();
        resolve();
      });
      taskManager.once('error', reject);
    });
    return { ok: true };
  });

  registerIpcHandler('drives:list', listDrives);
  Object.assign(nx, { APP_USER_MODEL_ID, createWindow });
};
