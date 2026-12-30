/*
 * Processo principal · registro de erros e diagnóstico: o log de erros, o diag (contadores anônimos), a trilha de
 * migalhas, as interrupções narradas, os IPCs lentos e os tratadores de exceção e de processo filho que caiu.
 */
const { app, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { pathToFileURL } = require('url');
const { parseList: parseLabPlanList } = require('../lab-system.cjs');
const NexoLab = require('../../src/lab.js');
const DeepLab = require('../deep-lab.cjs');
const Covers = require('../covers.cjs');
const DiscordRpc = require('../discord.cjs');
const { createErrorLog } = require('../error-log.cjs');
const { createDiag } = require('../diag.cjs');
const Externos = require('../external-whitelist.cjs');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const APP_LAUNCHED_AT = Date.now();
  const LabParsers = { parseList: parseLabPlanList };
  if (process.platform === 'win32') NexoLab.registerKnobs(DeepLab.deepKnobs(), DeepLab.GROUPS);
  const { createCoverResolver } = Covers;
  const { createDiscord } = DiscordRpc;
  const IS_LINUX = process.platform === 'linux';

  const execFileAsync = promisify(execFile);
  const CLEANUP_MAX_FILES = 5000;
  const WALLPAPER_MAX_BYTES = 12 * 1024 * 1024;
  const CLEANUP_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const DRIVE_CACHE_TTL_MS = 30 * 1000;
  const TEMPERATURE_CACHE_TTL_MS = 15 * 1000;
  const trustedDocumentUrl = pathToFileURL(path.join(APP_DIR, 'index.html')).href;
  nx.mainWindow = undefined;
  nx.installUiLanguage = null;
  const errorLog = createErrorLog({
    fs, path, dir: path.join(app.getPath('userData'), 'logs'), version: app.getVersion(), home: os.homedir(),
    user: (() => { try { return os.userInfo().username; } catch { return ''; } })()
  });
  const recordRaw = errorLog.record.bind(errorLog);
  const diagErrorsSeen = new Set();
  const diag = createDiag({
    fs: require('fs'), path, file: path.join(app.getPath('userData'), 'diag.json'),
    // Uma vez por tipo e por sessão, direto no registro (sem passar pela contagem do diag, para não entrar em laço).
    onError: (kind, error) => { if (diagErrorsSeen.has(kind)) { return; } diagErrorsSeen.add(kind); try { recordRaw({ source: 'principal', level: 'aviso', message: `Diagnóstico do app: falha ao ${kind} (${error?.code || error?.message || error})`, context: { etapa: `diag.${kind}` } }); } catch { /* registro indisponível */ } }
  });
  setInterval(() => diag.flush(), 5 * 60 * 1000).unref?.();
  /*
   * Trilha (breadcrumbs): as últimas ações do app (canal IPC, resultado e tempo; telas; energia), só nomes fixos.
   * Vai junto com cada ERRO no contexto ("trilha"), para dar para reconstruir o que levou a ele. Nada do conteúdo.
   */
  const trail = [];
  function crumb(kind, name, extra = '') {
    trail.push(`${Math.round((Date.now() - APP_LAUNCHED_AT) / 1000)}s ${kind} ${String(name).slice(0, 40)}${extra ? ` ${String(extra).slice(0, 30)}` : ''}`);
    if (trail.length > 30) trail.splice(0, trail.length - 30);
  }
  errorLog.record = (entry = {}) => {
    diag.count(`erro.${String(entry.source || 'outro').replace(/[^a-z]/gi, '') || 'outro'}`);
    // Erros e avisos levam a trilha dos últimos passos (o aviso que já tem a sua, como o do laço travado, fica com ela).
    if ((entry.context === undefined || (entry.context && typeof entry.context === 'object' && !Array.isArray(entry.context))) && !entry.context?.trilha) {
      entry = { ...entry, context: { ...(entry.context || {}), trilha: trail.slice(-12) } };
    }
    return recordRaw(entry);
  };
  const UI_LANGUAGES = new Set(['en', 'pt-BR', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh-CN', 'ru']);
  async function readInstalledUiLanguage() {
    if (process.platform !== 'win32') return null;
    try {
      const reg = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'reg.exe');
      const { stdout } = await execFileAsync(reg, ['query', 'HKCU\\Software\\NexoDeviceCare', '/v', 'InterfaceLanguage'], { windowsHide: true, timeout: 3000 });
      const match = String(stdout || '').match(/InterfaceLanguage\s+REG_SZ\s+([A-Za-z-]+)/i);
      return UI_LANGUAGES.has(match?.[1]) ? match[1] : null;
    } catch (error) {
      if (error?.code !== 1) errorLog.record({ source: 'principal', level: 'aviso', message: `Não consegui ler o idioma salvo pelo instalador (${error?.code || 'registro'}).`, context: { etapa: 'idioma-instalador' } });
      return null;
    }
  }
  /** Interrupção que não foi a pessoa que pediu (guarda, prazo, falha de serviço): vai para o registro como erro. */
  const INTERRUPTION_LABEL = { laboratorio: 'Otimização extrema', 'teste-com-reinicio': 'Teste com reinício', sensores: 'Leitura de sensores', powershell: 'Comando do Windows', atualizacao: 'Atualização do app', 'observador-de-jogos': 'Observador de jogos' };
  function noteInterruption(what, reason, context = {}, level = 'erro') {
    crumb('parou', what);
    diag.count(`interrompido.${what}`);
    errorLog.record({ source: 'servico', level, message: `${INTERRUPTION_LABEL[what] || what} interrompido(a): ${String(reason || 'motivo desconhecido').slice(0, 300)}`, context: { etapa: what, ...context } });
  }
  /** Erro de programação (TypeError, ReferenceError…) é bug nosso; recusa do UAC, cancelamento e rede, não. */
  const isBug = (error) => ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'URIError', 'EvalError'].includes(error?.name) || error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError;
  /*
   * Ação lenta vira aviso no registro. Limite por canal (ms); Infinity = espera a pessoa (login, UAC) ou é longa por natureza.
   * O resto usa 30 s. Só o nome do canal e o tempo vão para o registro.
   */
  const SLOW_IPC_MS = {
    'system:snapshot': 15000, 'sensors:snapshot': 15000, 'watch:current': 5000, 'cloud:status': 8000, 'app:self-metrics': 5000, 'settings:get': 5000, 'privacy:get': 5000,
    'window:minimize': 3000, 'window:toggle-maximize': 3000, 'window:close': 3000, 'window:get-state': 3000, 'games:scan': 120000, 'games:fetch-art': 90000, 'scan:run': 120000,
    'cleanup:scan': 120000, 'cleanup:preview': 90000, 'criadores:ver': 60000, 'net:diagnose': 90000, 'net:carga': 70000, 'lab:preflight': 60000, 'updates:check': 60000, 'session:probe-test': 60000, 'steam:connect': 60000, 'opt:plan': 120000, 'inicio:ver': 60000, 'inicio:testar': 90000, 'opt:games': 60000, 'drivers:scan': 150000, 'drivers:icons': 60000,
    'ia:connect': 330000, 'ia:test': 150000, 'ia:set-key': 30000, 'ia:set-groq-key': 30000, 'ia:set-provider-key': 30000, 'ia:refresh-models': 90000, 'conversa:send': 420000, 'conversa:ponto': 120000,
    'imunidade:scan': 180000, 'imunidade:adiar': 40000, 'imunidade:desfazer': 40000, 'imunidade:limpar-shader': 180000
  };
  for (const channel of ['analysis:deep-run', 'opt:after-boot-run', 'bench:cpu', 'bench:local', 'lab:run', 'lab:adopt', 'lab:desfazer', 'lab:recover', 'reboot:start', 'reboot:continue', 'reboot:restart', 'account:sign-in', 'steam:sign-in', 'xbox:sign-in', 'cloud:connect', 'net:fix', 'rede-linux:testar', 'rede-linux:desfazer', 'scan:apply',
    'cleanup:run', 'criadores:limpar', 'drives:optimize', 'system:repair', 'consertos:windows', 'som:reiniciar', 'usb:reiniciar', 'drivers:procurar', 'opt:run', 'opt:fix', 'opt:revert', 'adiados:resolver', 'guardiao:resolver', 'inicio:tirar', 'system:restart', 'updates:download', 'updates:install', 'sensors:service-install', 'fps:access', 'fps:choose', 'app:uninstall', 'account:import-config', 'integrations:import', 'games:add', 'games:set-cover']) SLOW_IPC_MS[channel] = Infinity;
  const slowSeen = new Map();
  function noteSlowIpc(channel, ms) {
    const hour = Math.floor(Date.now() / 3600000);
    if (slowSeen.get(channel) === hour) return; // uma vez por canal por hora
    slowSeen.set(channel, hour);
    diag.count(`lento.${channel}`);
    errorLog.record({ source: 'ipc', level: 'aviso', message: `Ação lenta: ${channel} levou ${(ms / 1000).toFixed(1)} s`, context: { acao: channel, ms: Math.round(ms), limite: SLOW_IPC_MS[channel] ?? 30000, vigia: 'acao-lenta' } });
  }
  /* Processo principal travado (laço de eventos parado): mede o atraso e registra trechos acima de 1,5 s. */
  try {
    const { monitorEventLoopDelay } = require('perf_hooks');
    const loop = monitorEventLoopDelay({ resolution: 50 });
    loop.enable();
    setInterval(() => {
      const maxMs = loop.max / 1e6;
      if (maxMs >= 1500) {
        diag.count('principalTravou');
        errorLog.record({ source: 'principal', level: 'aviso', message: `O processo principal ficou travado por ${(maxMs / 1000).toFixed(1)} s`, context: { p99ms: Math.round(loop.percentile(99) / 1e6), trilha: trail.slice(-8), vigia: 'processo-travado' } });
      }
      loop.reset();
    }, 60000).unref?.();
  } catch { /* sem perf_hooks: segue sem essa medida */ }
  process.on('uncaughtException', (error) => { errorLog.record({ source: 'principal', message: error?.message || String(error), stack: error?.stack }); });
  process.on('unhandledRejection', (reason) => { errorLog.record({ source: 'principal', message: reason?.message || String(reason), stack: reason?.stack }); });
  app.on('render-process-gone', (_event, _contents, details) => { diag.count('telaFechou'); errorLog.record({ source: 'processo', message: `A tela do Nexo fechou sozinha (${details?.reason || 'motivo desconhecido'})`, context: { codigo: details?.exitCode } }); });
  /*
   * Processo de vídeo caiu (0.11.16, item 37): o Chromium sobe outro sozinho, mas a janela pode ficar com o quadro velho
   * (ou em branco) até algo pedir para redesenhar. 1,5 s depois manda redesenhar; se a tela também caiu, recarrega.
   */
  function recoverAfterGpuCrash() {
    try {
      if (!nx.mainWindow || nx.mainWindow.isDestroyed()) return;
      const contents = nx.mainWindow.webContents;
      if (contents.isCrashed()) { crumb('gpu', 'recuperacao', 'recarregou a tela'); contents.reload(); return; }
      contents.invalidate();
      crumb('gpu', 'recuperacao', 'redesenhou');
    } catch { /* a recuperação nunca derruba o processo principal */ }
  }
  app.on('child-process-gone', (_event, details) => { if (details?.type === 'GPU' && details?.reason !== 'clean-exit') setTimeout(recoverAfterGpuCrash, 1500); });
  app.on('child-process-gone', (_event, details) => { if (details?.reason !== 'clean-exit') { diag.count(details?.type === 'GPU' ? 'gpuCaiu' : 'processoCaiu'); } if (details?.reason !== 'clean-exit') errorLog.record({ source: 'processo', level: details?.type === 'GPU' ? 'aviso' : 'erro', message: `Processo ${details?.type || '?'} do Nexo caiu (${details?.reason || 'motivo desconhecido'})`, context: { codigo: details?.exitCode, nome: details?.name } }); });
  // Único caminho para abrir algo fora do app: tudo passa pela lista de external-whitelist.cjs.
  const abrirExterno = Externos.criarAbridor({
    shell,
    log: (motivo, host) => errorLog.record({ source: 'principal', level: 'aviso', message: `Link externo ${motivo}.`, context: { host } })
  });
  Object.assign(nx, {
    abrirExterno, APP_LAUNCHED_AT, CLEANUP_MAX_FILES, CLEANUP_MIN_AGE_MS, DRIVE_CACHE_TTL_MS, IS_LINUX, LabParsers, SLOW_IPC_MS,
    TEMPERATURE_CACHE_TTL_MS, WALLPAPER_MAX_BYTES, createCoverResolver, createDiscord, crumb, diag, errorLog,
    execFileAsync, isBug, noteInterruption, noteSlowIpc, readInstalledUiLanguage, trail, trustedDocumentUrl
  });
};
