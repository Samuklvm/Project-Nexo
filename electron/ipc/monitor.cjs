/*
 * Processo principal · monitor ao vivo: a sonda (probe) com a Caixa-Preta, o contador de quadros (PresentMon e
 * MangoHud), os núcleos e as páginas de configurações do sistema.
 */
const { app, shell, powerMonitor, dialog } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createProbe } = require('../probe.cjs');
const { createFpsRunner } = require('../fps-runner.cjs');
const { createMangoRunner, launchOption: mangoLaunchOption } = require('../mangohud.cjs');
const { createLinuxProbe } = require('../probe.cjs');
const CaixaPreta = require('../../src/cortex/caixapreta.js');
const NexoSessionRules = require('../../src/session.js');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const { IS_LINUX, crumb, linux, registerIpcHandler } = nx;

  // ---- Sessões de observação: amostra do sistema, sonda de programas e medição de FPS ----
  const sendToWindow = (channel, payload) => {
    if (nx.mainWindow && !nx.mainWindow.isDestroyed()) nx.mainWindow.webContents.send(channel, payload);
  };
  const probeMatch = Object.assign((exePath) => nx.library.matchPath(exePath), { byName: (name) => nx.library.matchName(name) });
  // A última amostra da sonda também serve ao Cortex ("tem jogo aberto?") sem abrir outro PowerShell.
  nx.lastProbeSample = null;
  // "O culprit é um jogo?" para o Cortex: a biblioteca pelo nome, a regra de session.js e os jogos que a sonda já viu.
  const cortexIsGame = require('../cortex-host.cjs').createIsGame({ matchName: (name) => nx.library.matchName(name), classify: (fg) => NexoSessionRules.classifyForeground(fg) });
  const caixaPreta = CaixaPreta.criarCaixaPreta({ now: Date.now });
  function guardarIncidente(inc) {
    if (!inc) return null;
    const d = (() => { try { return nx.imunidade.peek?.() || null; } catch { return null; } })();
    return nx.cortex.observeIncidente(inc, { driverMudouEm: d?.driverMudouEm ?? null, aberturasDesde: d?.aberturasDesde ?? null });
  }
  function travouAgora() {
    const out = guardarIncidente(caixaPreta.marcar());
    crumb('caixa-preta', 'travou-agora', out ? String(out.n) : 'sem-memoria');
    return out ? { ok: true, id: out.id, n: out.n, sinais: out.sinais } : { ok: false, reason: 'Não consegui guardar agora: a memória do Cortex não está aberta.' };
  }
  const onProbeSample = (sample) => {
    nx.lastProbeSample = { at: Date.now(), sample };
    if (sample?.fg?.isGame === true && sample.fg.name) cortexIsGame.learn(sample.fg.name);
    try { guardarIncidente(caixaPreta.sonda(sample, { ocioso: powerMonitor?.getSystemIdleTime?.() })); } catch { /* a caixa-preta nunca derruba a sonda */ }
    sendToWindow('session:probe', sample);
  };
  const probe = IS_LINUX ? createLinuxProbe({ linux, emit: onProbeSample, match: probeMatch }) : createProbe({ emit: onProbeSample, match: probeMatch });
  const MANGO_DIR = () => path.join(app.getPath('userData'), 'mangohud');
  const fpsEmit = (channel, payload) => {
    if (channel === 'fps:update') { try { guardarIncidente(caixaPreta.fps(payload)); } catch { /* a caixa-preta nunca derruba o FPS */ } }
    sendToWindow(channel, payload);
  };
  const fpsRunner = IS_LINUX ? createMangoRunner({ fs, path, dir: MANGO_DIR(), emit: fpsEmit }) : createFpsRunner({ emit: fpsEmit });

  let previousCores = null;
  /** Uso por núcleo desde a chamada anterior; a primeira chamada só marca o ponto de partida. */
  function sampleCores() {
    const current = os.cpus().map((cpu) => ({ idle: cpu.times.idle, total: Object.values(cpu.times).reduce((sum, value) => sum + value, 0) }));
    let perCore = [];
    if (previousCores && previousCores.length === current.length) {
      perCore = current.map((core, index) => {
        const total = core.total - previousCores[index].total;
        const idle = core.idle - previousCores[index].idle;
        return total > 0 ? Math.min(100, Math.max(0, (1 - idle / total) * 100)) : 0;
      });
    }
    previousCores = current;
    return perCore;
  }

  registerIpcHandler('session:sample', async () => {
    const perCore = sampleCores();
    const cores = Math.max(1, os.cpus().length);
    const metrics = typeof app.getAppMetrics === 'function' ? app.getAppMetrics() : [];
    const appCpu = metrics.reduce((sum, item) => sum + (item.cpu?.percentCPUUsage || 0), 0) / cores;
    const appMemMB = metrics.reduce((sum, item) => sum + (item.memory?.workingSetSize || 0), 0) / 1024;
    return {
      t: Date.now(),
      cpu: perCore.length ? perCore.reduce((sum, value) => sum + value, 0) / perCore.length : null,
      maxCore: perCore.length ? Math.max(...perCore) : null,
      mem: (1 - os.freemem() / os.totalmem()) * 100,
      appCpu, appMemMB
    };
  });
  registerIpcHandler('session:probe-start', async () => probe.start());
  registerIpcHandler('session:probe-stop', async () => { caixaPreta.pausar(); return probe.stop(); });
  registerIpcHandler('cortex:travou-agora', async () => travouAgora());
  registerIpcHandler('cortex:incidentes', async () => nx.cortex.incidentes({ limit: 12 }));
  registerIpcHandler('session:probe-test', async () => probe.test());

  const PRESENTMON_PATH_FILE = () => path.join(app.getPath('userData'), 'presentmon.path');
  const isFile = (target) => fs.stat(target).then((stats) => stats.isFile()).catch(() => false);

  /** 1) executável escolhido pelo usuário; 2) o que o instalador embutiu (se a versão fixada foi baixada na build). */
  async function presentMonLocation() {
    try {
      const chosen = (await fs.readFile(PRESENTMON_PATH_FILE(), 'utf8')).trim();
      if (chosen && await isFile(chosen)) return { path: chosen, source: 'escolhido' };
    } catch { /* nada escolhido */ }
    const bundled = app.isPackaged ? path.join(process.resourcesPath, 'tools', 'PresentMon.exe') : path.join(APP_DIR, 'third-party', 'bin', 'PresentMon.exe');
    return (await isFile(bundled)) ? { path: bundled, source: 'embutido' } : null;
  }
  async function fpsStatus() {
    const location = await presentMonLocation();
    return { available: Boolean(location), source: location?.source || null, name: location ? path.basename(location.path) : null, platform: process.platform };
  }

  registerIpcHandler('fps:status', async () => {
    if (IS_LINUX) return { available: await linux.which('mangohud'), source: 'mangohud', name: 'MangoHud', platform: 'linux', launchOption: mangoLaunchOption(MANGO_DIR()) };
    return fpsStatus();
  });
  registerIpcHandler('fps:choose', async () => {
    if (IS_LINUX) throw new Error('No Linux o FPS vem do MangoHud: instale pelo gerenciador de pacotes e use a opção de inicialização mostrada.');
    const result = await dialog.showOpenDialog(nx.mainWindow, { title: 'Escolha o PresentMon', properties: ['openFile'], filters: [{ name: 'PresentMon', extensions: ['exe'] }] });
    if (result.canceled || !result.filePaths[0]) return { canceled: true, ...(await fpsStatus()) };
    const chosen = result.filePaths[0];
    if (!/^presentmon.*\.exe$/i.test(path.basename(chosen))) throw new Error('Escolha o executável do PresentMon (um arquivo PresentMon….exe).');
    await fs.writeFile(PRESENTMON_PATH_FILE(), chosen, 'utf8');
    return fpsStatus();
  });
  registerIpcHandler('fps:clear', async () => { await fs.rm(PRESENTMON_PATH_FILE(), { force: true }); return fpsStatus(); });
  registerIpcHandler('fps:start', async (_event, options) => {
    if (IS_LINUX) return fpsRunner.start();
    const location = await presentMonLocation();
    return fpsRunner.start({ exe: location?.path, pid: Number(options?.pid) });
  });
  registerIpcHandler('fps:stop', async () => fpsRunner.stop());


  const SETTINGS_PAGES = { startup: 'ms-settings:startupapps', power: 'ms-settings:powersleep', storage: 'ms-settings:storagesense', graphics: 'ms-settings:display-advancedgraphics',
    gamemode: 'ms-settings:gaming-gamemode', display: 'ms-settings:display-advanced', captures: 'ms-settings:gaming-gamedvr', recovery: 'ms-settings:recovery', coreisolation: 'windowsdefender://coreisolation',
    windowsupdate: 'ms-settings:windowsupdate', gamebar: 'ms-settings:gaming-gamebar', wifi: 'ms-settings:network-wifi', bluetooth: 'ms-settings:bluetooth', sound: 'ms-settings:sound',
    defaultapps: 'ms-settings:defaultapps', backgroundapps: 'ms-settings:privacy-backgroundapps', battery: 'ms-settings:batterysaver' };
  registerIpcHandler('system:open-settings', async (_event, page) => {
    if (IS_LINUX) throw new Error('Esta tela é das Configurações do Windows; no Linux, use as configurações do seu ambiente (GNOME, KDE…).');
    const uri = Object.hasOwn(SETTINGS_PAGES, String(page)) ? SETTINGS_PAGES[page] : null;
    if (!uri) throw new Error('Página de configurações não permitida.');
    await shell.openExternal(uri);
    return { ok: true };
  });
  Object.assign(nx, { caixaPreta, cortexIsGame, fpsRunner, isFile, probe, probeMatch, sendToWindow, travouAgora });
};
