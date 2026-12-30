/*
 * Nexo Device Care — o processo principal (Electron). Este arquivo só junta as partes: cada domínio mora em
 * electron/ipc/*.cjs (registro de erros, estado pós-boot, idioma, sistema, sensores, atualização, janela, manutenção, bench, monitor, drivers,
 * preferências, detecção de jogos, laboratório, análise, reinício, Cortex, imunidade, otimizador, IA, Jarvis, lojas,
 * sincronização e desinstalação) e se instala num estado comum (nx), na ordem em que o código sempre rodou.
 * Aqui ficam só o pedido de administrador, a instância única e o ciclo de vida do app.
 * Regra (0.11.17): nada de lógica do Cortex, SQLite síncrono ou roteamento de IA de volta neste arquivo.
 */
const { app, BrowserWindow, Menu, powerMonitor, globalShortcut } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const { systemTool } = require('./electron/system-path.cjs');
const AdminRelaunch = require('./electron/admin-relaunch.cjs');
const AdminTask = require('./electron/admin-task.cjs');
const { NA_LOJA, peloInstalador } = require('./electron/loja-microsoft.cjs');

const nx = {}; // o que as partes do processo principal (electron/ipc/*.cjs) dividem
// Cada parte se instala na ordem em que o código rodava quando tudo morava aqui.
require('./electron/ipc/registro.cjs')(nx);
require('./electron/ipc/estado.cjs')(nx);
require('./electron/ipc/vida.cjs')(nx); // antes de o app ficar pronto: o crashReporter vale para todos os processos
require('./electron/ipc/sistema.cjs')(nx);
require('./electron/ipc/sensores.cjs')(nx);
require('./electron/ipc/atualizacao.cjs')(nx);
require('./electron/ipc/idioma.cjs')(nx); // depois da atualização: é ela que cria o registerIpcHandler
require('./electron/ipc/janela.cjs')(nx);
require('./electron/ipc/copias.cjs')(nx); // antes de quem muda o sistema
require('./electron/ipc/manutencao.cjs')(nx);
require('./electron/ipc/bench.cjs')(nx);
require('./electron/ipc/monitor.cjs')(nx);
require('./electron/ipc/banda.cjs')(nx); // antes de quem baixa arquivo grande
require('./electron/ipc/portao.cjs')(nx); // depois de banda, antes de drivers e da Imunidade
require('./electron/ipc/drivers.cjs')(nx);
require('./electron/ipc/preferencias.cjs')(nx);
require('./electron/ipc/detect.cjs')(nx);
require('./electron/ipc/lab.cjs')(nx);
require('./electron/ipc/analise.cjs')(nx);
require('./electron/ipc/reinicio-seguro.cjs')(nx); // antes do teste com reinício, que usa a mesma contagem
require('./electron/ipc/reinicio.cjs')(nx);
require('./electron/ipc/dns.cjs')(nx); // depois do doutor da rede
require('./electron/ipc/rede-carga.cjs')(nx);
require('./electron/ipc/rede-linux.cjs')(nx);
require('./electron/ipc/mente.cjs')(nx); // antes de quem pensa
require('./electron/ipc/cortex.cjs')(nx);
require('./electron/ipc/pulso.cjs')(nx);
require('./electron/ipc/imunidade.cjs')(nx);
require('./electron/ipc/consertos.cjs')(nx);
require('./electron/ipc/otimizador.cjs')(nx);
require('./electron/ipc/ajuste-adiado.cjs')(nx); // depois do otimizador e do Raio-X, que anotam nele
require('./electron/ipc/interrupcoes.cjs')(nx); // depois do ajuste que espera o reinício, onde ela avisa
require('./electron/ipc/guardiao.cjs')(nx); // depois do ajuste que espera o reinício
require('./electron/ipc/inicio-rapido.cjs')(nx); // depois do otimizador, que tira do início
require('./electron/ipc/perfis-jogo.cjs')(nx); // depois do observador de jogos, do Laboratório e do otimizador
require('./electron/ipc/memoria.cjs')(nx); // antes do PC arrumado para o jogo, que cuida da memória de espera
require('./electron/ipc/jogo-aberto.cjs')(nx);
require('./electron/ipc/ventoinhas.cjs')(nx);
require('./electron/ipc/silencio.cjs')(nx); // depois do observador de jogos e do teste com reinício
require('./electron/ipc/criadores.cjs')(nx);
require('./electron/ipc/vigia.cjs')(nx); // depois do monitor e dos sensores, de onde ele lê
require('./electron/ipc/pecas-linux.cjs')(nx);
require('./electron/ipc/ia.cjs')(nx);
require('./electron/ipc/mcp.cjs')(nx); // antes da Conversa, que usa os servidores internos
require('./electron/ipc/jarvis.cjs')(nx);
require('./electron/ipc/embeddings.cjs')(nx); // depois do Cortex
require('./electron/ipc/lojas.cjs')(nx);
require('./electron/ipc/utility.cjs')(nx);
require('./electron/ipc/sync.cjs')(nx);
require('./electron/ipc/sync-v2.cjs')(nx);
require('./electron/ipc/desinstalar.cjs')(nx);
const {
  APP_LAUNCHED_AT, APP_USER_MODEL_ID, TRAVOU_ATALHO, applyTray, autoSensorSetup, caixaPreta, createWindow, crumb,
  diag, discord, errorLog, fpsRunner, labRecover, labState, library, loadConnections, loadSettings, notifyTravou,
  probe, readInstalledUiLanguage, rebootTest, resumeRebootTest, runCode, sendToWindow, servicoBasta, showWindow, startCortex,
  startHidden, travouAgora, watcher
} = nx;

// A cópia elevada (--admin-relaunch) pode nascer com a janela sem admin ainda aberta: ela espera o lugar em vez de fechar.
const ADMIN_HANDOFF = process.argv.includes(AdminRelaunch.RELAUNCHED);
const gotSingleLock = app.requestSingleInstanceLock();
/** Esta abertura (sem admin) pediu o UAC e espera a cópia elevada chegar para entregar o lugar. */
let adminElevationPending = false;
/** O UAC já foi pedido nesta abertura: nunca de novo (sem laço de UAC, mesmo se a pessoa recusar). */
let adminAsked = false;
/** whoami e schtasks respondem em menos de 1 s; 3 s no máximo cada, para nunca segurar a abertura por 16 s. */
const ADMIN_PROBE_MS = 3000;
let adminHandingOff = false;

/** Abre o PowerShell solto (sobrevive ao Nexo fechar). -> true quando ele começou, false se nem abriu. */
function startDetached(script) {
  return new Promise((resolve) => {
    let helper;
    try {
      helper = spawn(systemTool('powershell.exe'), ['-NoLogo', '-NoProfile', '-WindowStyle', 'Hidden', '-Command', script], { detached: true, stdio: 'ignore', windowsHide: true });
    } catch { resolve(false); return; }
    helper.once('spawn', () => { helper.unref(); resolve(true); });
    helper.once('error', (error) => { crumb('admin', `PowerShell não abriu: ${error?.code || error?.message || error}`); resolve(false); });
  });
}

/** Põe a janela por cima de tudo por um instante (o Windows não deixa uma janela nova roubar o foco). */
function bringToFront() {
  if (!nx.mainWindow || nx.mainWindow.isDestroyed()) return;
  try {
    nx.mainWindow.setAlwaysOnTop(true);
    nx.mainWindow.show();
    nx.mainWindow.focus();
    setTimeout(() => { if (nx.mainWindow && !nx.mainWindow.isDestroyed()) nx.mainWindow.setAlwaysOnTop(false); }, 400);
  } catch { /* janela fechando */ }
}

/** Já admin numa instalação em Arquivos de Programas: garante as tarefas desta conta (a próxima abertura dispensa o UAC). */
function ensureAdminTasks(sid) {
  if (process.platform !== 'win32' || !peloInstalador(app) || !sid) return;
  setTimeout(() => {
    AdminTask.ensureTasks({
      sid, exePath: process.execPath, scriptPath: path.join(process.resourcesPath, 'admin-task.ps1'),
      run: (file, args) => runCode(file, args, 8000),
      runPowerShell: (args) => runCode('powershell.exe', args, 30000)
    }).then((result) => { if (result !== 'ja-existe' && result !== 'nao-protegido') crumb('admin', `tarefas de admin: ${result}`); }).catch(() => {});
  }, 10000);
}

/** Pede o UAC com a janela já aberta e na frente (o UAC aparece na frente, não piscando atrás de tudo). */
async function askForAdmin(sid) {
  if (adminElevationPending || adminHandingOff || adminAsked) return;
  adminElevationPending = true;
  adminAsked = true;
  // Instalado em Arquivos de Programas: a tarefa do Agendador abre a cópia elevada sem a tela do UAC.
  if (await AdminTask.runTask({ sid, kind: 'abrir', run: (file, args) => runCode(file, args, ADMIN_PROBE_MS) })) { crumb('admin', 'tarefa de admin (sem UAC)'); return; }
  crumb('admin', 'pedindo UAC');
  let done = false;
  const failed = (why) => { if (done) return; done = true; adminElevationPending = false; crumb('admin', why); };
  let helper;
  try {
    helper = spawn(systemTool('powershell.exe'), ['-NoLogo', '-NoProfile', '-WindowStyle', 'Hidden', '-Command', AdminRelaunch.relaunchScript(process.execPath, process.argv.slice(1))], { stdio: 'ignore', windowsHide: true });
  } catch (error) { failed(`UAC não abriu: ${error?.code || error?.message || error}`); return; }
  helper.once('error', (error) => failed(`UAC não abriu: ${error?.code || error?.message || error}`));
  helper.once('exit', (code) => { if (code !== 0) failed('UAC recusado: segue sem admin'); });
}

/** A cópia elevada chegou: esta (sem admin) fecha e solta o lugar. Nunca no meio de um teste do laboratório. */
function handOffToAdmin() {
  if (!adminElevationPending || adminHandingOff || nx.nexoAdminCache === true || labState.running) return;
  adminHandingOff = true;
  crumb('admin', 'entregando para a cópia elevada');
  app.isQuitting = true;
  try { nx.mainWindow?.hide(); } catch { /* fechando */ }
  app.quit();
}

if (!gotSingleLock && !ADMIN_HANDOFF) {
  // Com um Nexo elevado aberto, o aviso normal não chega nele (UIPI): o sinal por arquivo faz a janela dele aparecer.
  if (process.platform === 'win32') AdminRelaunch.writeShowSignal({ dir: app.getPath('userData'), argv: process.argv, write: (file, text) => require('fs').writeFileSync(file, text) });
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes(AdminRelaunch.RELAUNCHED)) { handOffToAdmin(); return; }
    if (argv.includes('--lab-recover')) { labRecover().catch(() => {}); return; }
    showWindow();
    if (argv.includes('--reboot-test')) resumeRebootTest(true, Date.now()).catch(() => {});
  });

  app.whenReady().then(async () => {
    // Cópia elevada: espera a janela sem admin fechar (ela fecha ao receber o aviso desta tentativa). Sem lugar no prazo,
    // fecha quieta: a outra continua aberta.
    if (!gotSingleLock && !(await AdminRelaunch.waitForLock({ requestLock: () => app.requestSingleInstanceLock() }))) { app.quit(); return false; }
    // Com o serviço de ajustes, o Nexo fica sem administrador. Sem ele, numa conta administradora, pede o UAC uma vez.
    // A conferência só segura a janela quando o trabalho vem antes dela ('antes'); no normal, roda com a janela já aberta.
    let adminCheckOnce = null;
    const checkAdmin = () => {
      adminCheckOnce ||= AdminRelaunch.shouldRelaunch({ isPackaged: peloInstalador(app), argv: process.argv, run: (file, args) => runCode(file, args, ADMIN_PROBE_MS), servicoBasta })
        .catch(() => ({ relaunch: false, admin: null, timing: 'nunca', sid: null }))
        .then((check) => { if (check.admin !== null) nx.nexoAdminCache = check.admin; return check; });
      return adminCheckOnce;
    };
    // Início com o Windows (escondido, sem admin): a tarefa da bandeja abre a cópia elevada sem UAC, e esta fecha.
    if (process.platform === 'win32' && peloInstalador(app) && AdminRelaunch.relaunchTiming(process.argv) === 'nunca') {
      const adminCheck = await checkAdmin();
      if (adminCheck.reason === 'escondido' && await AdminTask.runTask({ sid: adminCheck.sid, kind: 'bandeja', run: (file, args) => runCode(file, args, ADMIN_PROBE_MS) })) {
        app.releaseSingleInstanceLock();
        setTimeout(() => app.exit(0), 400);
        return false;
      }
    }
    if (AdminRelaunch.relaunchTiming(process.argv) === 'antes') {
      const adminCheck = await checkAdmin();
      // Reinício de teste e recuperação do laboratório: o trabalho vem antes da janela. Recusou: reabre sem admin.
      // Sem o PowerShell (não abriu), segue sem admin aqui mesmo em vez de fechar sem ninguém para fazer o trabalho.
      if (adminCheck.relaunch && await startDetached(AdminRelaunch.relaunchScript(process.execPath, process.argv.slice(1), { fallback: true }))) {
        app.releaseSingleInstanceLock();
        setTimeout(() => app.exit(0), 400);
        return false;
      }
    }
    // Suspender/voltar, bloquear, bateria: entram na trilha (explicam muitos erros "do nada" depois de dormir).
    try { for (const name of ['suspend', 'resume', 'lock-screen', 'unlock-screen', 'on-ac', 'on-battery', 'shutdown']) powerMonitor.on(name, () => crumb('energia', name)); } catch { /* sem powerMonitor */ }
    // O PC dormindo não é o PC congelado: a caixa-preta esquece o silêncio da sonda.
    try { powerMonitor.on('suspend', () => caixaPreta.pausar()); powerMonitor.on('resume', () => caixaPreta.pausar()); } catch { /* sem powerMonitor */ }
    // O Windows desligando: os modos do Cortex vão para o state.db antes (voltam na próxima abertura).
    try { powerMonitor.on('shutdown', () => nx.pontoDeRetomada('desligar')); } catch { /* sem powerMonitor */ }
    try { if (!globalShortcut.register(TRAVOU_ATALHO, async () => notifyTravou(await travouAgora()))) crumb('caixa-preta', 'atalho-ocupado', TRAVOU_ATALHO); } catch { /* sem atalho global */ }
    // Rodando do código (npm start) usa outro ID: senão o Windows grava "Electron" e o ícone do electron.exe
    // no cache do ID do app instalado, e a barra de tarefas mostra isso mesmo depois de reinstalar.
    // Pela Store o ID é o do pacote: trocar aqui faria os avisos do Windows sumirem.
    if (process.platform === 'win32' && !NA_LOJA) app.setAppUserModelId(app.isPackaged ? APP_USER_MODEL_ID : `${APP_USER_MODEL_ID}.dev`);
    Menu.setApplicationMenu(null);
    // Se um teste do laboratório ficou pela metade (queda de energia, travamento), volta ao plano original antes de tudo.
    const recovered = await labRecover().catch(() => ({ recovered: false }));
    if (process.argv.includes('--lab-recover')) { app.quit(); return; }
    // Aberto pelo RunOnce de um teste que já terminou ou foi cancelado: não há o que fazer, fecha quieto.
    if (process.argv.includes('--reboot-test') && (await rebootTest.status().catch(() => null))?.state?.status !== 'running') { app.quit(); return; }
    nx.installUiLanguage = await readInstalledUiLanguage();
    await loadSettings();
    nx.iniciarIdioma();
    await loadConnections();
    // A entrada do início com o Windows guarda o caminho do Nexo: depois de mudar para Arquivos de Programas, a antiga
    // apontaria para a pasta que não existe mais. Regravar a cada abertura mantém o caminho certo.
    if (process.platform === 'win32' && peloInstalador(app) && nx.settings.openAtLogin) app.setLoginItemSettings({ openAtLogin: true, name: 'NexoDeviceCare', args: ['--hidden'] });
    createWindow();
    // A cópia elevada que a tarefa abriu nasce sem o direito de vir para a frente: sobe a janela por cima uma vez.
    if (ADMIN_HANDOFF && !startHidden) nx.mainWindow.once('show', () => bringToFront());
    if (process.platform === 'win32') AdminRelaunch.watchShowSignal({ dir: app.getPath('userData'), onShow: showWindow, watch: require('fs').watch, read: (file) => require('fs').readFileSync(file, 'utf8') });
    // A janela abre sempre primeiro (correção da 0.11.15); com ela na frente, pede o UAC para virar admin.
    if (process.platform === 'win32' && peloInstalador(app) && AdminRelaunch.relaunchTiming(process.argv) !== 'antes') {
      const windowLoaded = new Promise((resolve) => { nx.mainWindow.webContents.once('did-finish-load', resolve); });
      checkAdmin().then(async (adminCheck) => {
        if (adminCheck.admin === true) { ensureAdminTasks(adminCheck.sid); return; }
        if (!adminCheck.relaunch || adminCheck.timing !== 'depois') return;
        await windowLoaded;
        setTimeout(() => { askForAdmin(adminCheck.sid).catch(() => {}); }, 1200);
      }).catch(() => {});
    }
    if (recovered.recovered) nx.mainWindow.webContents.once('did-finish-load', () => sendToWindow('lab:recovered', recovered));
    if (process.platform === 'win32') nx.mainWindow.webContents.once('did-finish-load', () => { setTimeout(() => resumeRebootTest(process.argv.includes('--reboot-test'), APP_LAUNCHED_AT).catch(() => {}), 1500); });
    applyTray();
    // Cortex: memória eterna + ciclo. Falha aqui nunca impede o app de abrir (vira um Cortex desligado e um registro).
    startCortex().catch((error) => errorLog.record({ source: 'cortex', level: 'erro', message: `O Cortex não começou: ${error?.message || error}`, context: { etapa: 'abrir' } }));
    if (process.platform === 'win32' && peloInstalador(app)) setTimeout(() => autoSensorSetup().catch(() => {}), 5000);
    nx.perfisJogo.abrir().catch((error) => console.error('[observador de jogos]', error));

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
    return true;
  }).catch((error) => {
    // Falha ao abrir: fica no registro de erros (vai no próximo envio) e o app fecha em vez de ficar sem janela.
    errorLog.record({ source: 'principal', message: `O Nexo não conseguiu abrir: ${error?.message || error}`, stack: error?.stack });
    errorLog.idle?.().catch(() => {}).finally(() => app.quit());
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => diag.flush());
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch { /* já liberado */ } });
app.on('before-quit', (event) => {
  app.isQuitting = true;
  discord.close();
  if (labState.running) {
    // Nunca sair com o clone do laboratório ativo: cancela, espera a restauração e sai.
    event.preventDefault();
    labState.signal.cancelled = true;
    const wait = setInterval(() => { if (!labState.running) { clearInterval(wait); app.quit(); } }, 300);
    return;
  }
  watcher.stop();
  probe.stop();
  nx.pontoDeRetomada('fechar');
  // O Cortex no processo auxiliar grava e solta o banco (2,5 s no máximo), e o que mudou por causa de um jogo volta (1,5 s).
  const fechando = [nx.fecharCortex(), nx.jogoAberto.aoSair()].filter(Boolean);
  if (fechando.length) { event.preventDefault(); void Promise.allSettled(fechando).then(() => app.quit()); }
  nx.fecharEstado();
  // stop() do FPS é assíncrono: a falha ao fechar não pode virar rejeição sem tratamento na saída do app.
  Promise.resolve(fpsRunner.stop()).catch(() => {});
  nx.sensorHost?.kill();
});
