/*
 * Processo principal · vida do app (v0.11.18, itens 68 e 69): o escudo de energia e o vigia dos processos, ligados ao
 * Electron. As decisões moram em electron/lifecycle/.
 */
const { app, crashReporter, dialog, powerMonitor, powerSaveBlocker } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { createPowerShield } = require('../lifecycle/power-shield.cjs');
const { MEMORIA_CADA_MS, createWatchdog } = require('../lifecycle/watchdog.cjs');
const { createFaxina, guardarNexo, limparTela } = require('../lifecycle/faxina.cjs');
const Nativas = require('../lifecycle/quedas-nativas.cjs');

/** Ações que a pessoa começa e que não podem ser cortadas pela suspensão por inatividade. */
const LONGAS = new Set([
  'lab:run', 'opt:run', 'opt:fix', 'opt:revert', 'opt:after-boot-run', 'adiados:resolver', 'guardiao:resolver', 'inicio:tirar', 'analysis:deep-run', 'bench:cpu', 'bench:local',
  'reboot:start', 'reboot:continue', 'drives:optimize', 'system:repair', 'cleanup:run', 'criadores:limpar', 'scan:apply', 'rede-linux:testar', 'drivers:download',
  'drivers:install', 'drivers:backup', 'drivers:restore-backup', 'drivers:go-back', 'updates:download', 'sensors:service-install',
  'account:import-config', 'imunidade:limpar-shader', 'consertos:windows', 'som:reiniciar', 'usb:reiniciar', 'drivers:procurar', 'tela:trocar', 'tela:responder'
]);

module.exports = function instalar(nx) {
  const { APP_LAUNCHED_AT, crumb, diag, errorLog } = nx;
  const abriuEm = APP_LAUNCHED_AT || Date.now();
  if (crashReporter) Nativas.ligar(crashReporter);

  const energia = createPowerShield({
    blocker: powerSaveBlocker,
    registrar: (texto) => errorLog.record({ source: 'principal', level: 'aviso', message: `Energia: ${texto}` })
  });
  /** Em volta de cada ação da tela: as longas seguram o PC acordado enquanto rodam. */
  async function comEnergia(canal, f) {
    if (!LONGAS.has(canal)) return f();
    // No Linux, segurar a suspensão não segura o desligamento: um repair no meio também não pode ser cortado por ele.
    const soltar = nx.reinicioSeguro?.inibidores?.segurar(nx.tr('system.reinicio.trabalhoEmAndamento'));
    try { return await energia.durante(canal, f); } finally { soltar?.(); }
  }

  /*
   * O PC vai dormir. A ordem importa: primeiro corta o que está medindo (uma medição que atravessa a suspensão não
   * vale), depois o plano de energia da pessoa volta e, por fim, os modos vão para o state.db.
   */
  energia.aoDormir('parar testes', () => {
    const motivo = nx.tr('system.sleep.stopped', null, 'O PC foi suspenso, então o teste parou.');
    for (const estado of [nx.labState, nx.optState]) if (estado?.signal) { estado.signal.motivo = motivo; estado.signal.cancelled = true; }
    if (nx.activeBench) { nx.activeBench.cancelled = true; for (const worker of nx.activeBench.workers || []) worker.terminate(); }
    if (nx.deepAnalysis?.isRunning()) nx.deepAnalysis.cancel();
    Promise.resolve(nx.cortex?.cancelActive?.()).catch(() => {});
  });
  energia.aoDormir('plano de energia', (resta) => { nx.labSystem?.restoreNow?.(resta); });
  energia.aoDormir('modos', () => { nx.pontoDeRetomada('dormir'); });

  const janela = () => (nx.mainWindow && !nx.mainWindow.isDestroyed() ? nx.mainWindow : null);
  const t = (chave, texto) => nx.tr(`system.watchdog.${chave}`, null, texto);
  async function perguntar(tipo) {
    const caiu = tipo === 'caiu';
    const { response } = await dialog.showMessageBox({
      type: 'warning', noLink: true, title: 'Nexo Device Care', defaultId: 0, cancelId: 1,
      message: caiu ? t('crashedTitle', 'A tela do Nexo fechou várias vezes') : t('frozenTitle', 'A tela do Nexo não está respondendo'),
      detail: caiu ? t('crashedBody', 'Seus dados estão guardados. Reabrir o Nexo costuma resolver.') : t('frozenBody', 'Você pode esperar ou recarregar a tela. O que ainda não foi salvo nela se perde.'),
      buttons: caiu ? [t('reopen', 'Reabrir o Nexo'), t('close', 'Fechar')] : [t('reload', 'Recarregar a tela'), t('wait', 'Esperar')]
    });
    if (caiu) return response === 0 ? 'reabrir' : 'esperar';
    return response === 0 ? 'recarregar' : 'esperar';
  }
  const vigia = createWatchdog({
    tela: {
      recarregar: () => janela()?.webContents.reload(),
      derrubar: () => janela()?.webContents.forcefullyCrashRenderer(),
      naFrente: () => Boolean(janela()?.isFocused()),
      visivel: () => Boolean(janela()?.isVisible())
    },
    utility: { status: () => nx.utility?.status() || {}, sumiu: (motivo) => nx.utility?.sumiu(motivo), reiniciar: () => nx.utility?.reiniciar() },
    registrar: (entrada) => errorLog.record({ ...entrada, context: { ...entrada.context, minutosAberto: Math.round((Date.now() - abriuEm) / 60000) } }),
    crumb, perguntar, metricas: () => app.getAppMetrics(), saindo: () => Boolean(app.isQuitting),
    podeReiniciar: () => !nx.labState?.running && !nx.cortex?.rhythm?.().testando,
    reabrir: () => { app.relaunch(); app.quit(); }
  });

  app.on('render-process-gone', (_event, contents, details) => { if (contents === janela()?.webContents) vigia.telaCaiu(details); });
  app.on('child-process-gone', (_event, details) => { vigia.processoCaiu(details); });
  app.on('browser-window-created', (_event, win) => {
    win.on('unresponsive', vigia.travou);
    win.on('responsive', vigia.voltou);
    win.on('show', vigia.mostrou);
  });
  // A tela devolve de tempos em tempos a memória de que não precisa (faxina.cjs). Durante um teste ou medição, espera.
  const faxina = createFaxina({
    limpar: async (guardar) => {
      await limparTela(janela()?.webContents);
      if (!guardar || process.platform !== 'win32') return;
      // Só os processos do próprio Nexo: os do Electron e os dois coletores que ele abre.
      const pids = [...app.getAppMetrics().map((m) => m.pid), nx.sensorHost?.pid, nx.winEvents?.pid()];
      guardarNexo({ carregar: () => require(nx.pecaDoAnel), pids });
    },
    podeLimpar: () => !nx.labState?.running && !nx.optState?.running && !nx.activeBench && !nx.deepAnalysis?.isRunning?.() && !nx.cortex?.rhythm?.()?.testando
  });
  app.on('browser-window-created', (_event, win) => {
    const principal = (f) => () => { if (win === janela()) f(); };
    for (const nome of ['hide', 'minimize']) win.on(nome, principal(faxina.escondeu));
    for (const nome of ['show', 'restore', 'focus']) win.on(nome, principal(faxina.voltou));
    win.on('blur', principal(faxina.saiu));
    // Aberto direto na bandeja: a janela nunca avisa que se escondeu.
    win.webContents.once('did-finish-load', principal(() => { if (nx.startHidden && !win.isVisible()) faxina.escondeu(); else faxina.abriu(); }));
  });
  setInterval(vigia.conferirMemoria, MEMORIA_CADA_MS).unref?.();

  app.whenReady().then(() => {
    try { powerMonitor.on('suspend', () => { vigia.dormiu(); nx.caixaPreta?.pausar(); const r = energia.dormir(); crumb('energia', 'antes de dormir', `${r.ms}ms`); }); } catch { /* sem powerMonitor */ }
    setTimeout(async () => {
      try {
        const marca = path.join(app.getPath('userData'), 'quedas-nativas.json');
        const desde = Number(JSON.parse(await fs.readFile(marca, 'utf8').catch(() => '{}')).at) || 0;
        const { novas } = await Nativas.conferir({ fs, path, dir: app.getPath('crashDumps'), desde });
        await fs.writeFile(marca, JSON.stringify({ at: Date.now() }), 'utf8');
        if (!novas) return;
        diag.count('quedaNativa');
        errorLog.record({ source: 'processo', level: 'aviso', message: 'Um processo do Nexo caiu no código nativo desde a última abertura', context: { quedas: novas, vigia: 'queda-nativa' } });
      } catch { /* a conferência nunca atrapalha a abertura */ }
    }, 20000).unref?.();
  }).catch(() => {});

  Object.assign(nx, { comEnergia, energia, vigia });
};
module.exports.LONGAS = LONGAS;
