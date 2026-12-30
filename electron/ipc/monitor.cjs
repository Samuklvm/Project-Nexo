/*
 * Processo principal · monitor ao vivo: a sonda (probe) com a Caixa-Preta, o contador de quadros (PresentMon e
 * MangoHud), os núcleos e as páginas de configurações do sistema.
 */
const { app, powerMonitor, dialog, screen } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createBlocos } = require('../detect/blocos.cjs');
const { createProbe } = require('../probe.cjs');
const { createFpsRunner } = require('../fps-runner.cjs');
const { createMangoRunner, launchOption: mangoLaunchOption } = require('../mangohud.cjs');
const { createLinuxProbe } = require('../probe.cjs');
const CaixaPreta = require('../../src/cortex/caixapreta.js');
const BlackboxRing = require('../../src/blackbox-ring.js');
const { createPgStreamer } = require('../runtime/pg-streamer.cjs');
const { createAppMetrics } = require('../runtime/app-metrics.cjs');
const NexoSessionRules = require('../../src/session.js');
const Externos = require('../external-whitelist.cjs');
const Nexotrace = require('../../src/cortex/nexotrace.js');
const { createPresentMon } = require('../presentmon-conferido.cjs');
const PRESENTMON_LOCK = require('../../third-party/presentmon.lock.json');
const { t } = require('../../src/i18n.js');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const { IS_LINUX, crumb, errorLog, linux, registerIpcHandler } = nx;

  // ---- Sessões de observação: amostra do sistema, sonda de programas e medição de FPS ----
  const sendToWindow = (channel, payload) => {
    if (nx.mainWindow && !nx.mainWindow.isDestroyed()) nx.mainWindow.webContents.send(channel, payload);
  };
  const probeMatch = Object.assign((exePath) => nx.library.matchPath(exePath), { byName: (name) => nx.library.matchName(name) });
  // A última amostra da sonda também serve ao Cortex ("tem jogo aberto?") sem abrir outro PowerShell.
  nx.lastProbeSample = null;
  // "O culprit é um jogo?" para o Cortex: a biblioteca pelo nome, a regra de session.js e os jogos que a sonda já viu.
  const cortexIsGame = require('../cortex-host.cjs').createIsGame({ matchName: (name) => nx.library.matchName(name), classify: (fg) => NexoSessionRules.classifyForeground(fg) });
  // 0.11.18 (itens 4 e 5): o anel da Caixa-Preta é o de memória compartilhada (16.384 amostras, zero lixo de memória),
  // e cada incidente grava o anel inteiro em disco aos pedaços, sem travar a sonda (caixa-preta/anel.bin).
  const anelCaixaPreta = BlackboxRing.criar();
  /** A taxa do monitor principal, onde os jogos abrem: ela diz o que é um quadro ruim. */
  const hz = () => { try { return screen.getPrimaryDisplay().displayFrequency || null; } catch { return null; } };
  const caixaPreta = CaixaPreta.criarCaixaPreta({ now: Date.now, anel: anelCaixaPreta, hz });
  const pgStreamer = createPgStreamer();
  const appMetrics = createAppMetrics({ app });
  /** O jogo da frente, se a sonda acabou de dizer qual é. */
  function nomeDoJogo(inc) {
    const { at, sample } = nx.lastProbeSample || {};
    return inc.jogo && sample?.fg?.isGame && Date.now() - at < 15000 ? String(sample.fg.name || '').slice(0, 80) || null : null;
  }
  async function guardarIncidente(inc) {
    if (!inc) return null;
    await nx.travadas?.colher();
    inc.marcas = nx.travadas?.perto(inc) || [];
    inc.nome = nomeDoJogo(inc);
    const d = (() => { try { return nx.imunidade.peek?.() || null; } catch { return null; } })();
    // A placa logo depois da travada (nvidia-smi, só em jogo: fora dele ela pode estar dormindo).
    const placa = inc.jogo ? await nx.lerNvidia().then(([p]) => (p ? { ...p, at: Date.now() } : null)).catch(() => null) : null;
    inc.marcas.push(...((await nx.travadas?.doIncidente(inc, placa)) || []));
    const out = await nx.cortex.observeIncidente(inc, { driverMudouEm: d?.driverMudouEm ?? null, aberturasDesde: d?.aberturasDesde ?? null, placa });
    if (out) { anelPorGravar = anelCaixaPreta.exportar(); foraDoJogo(!inc.jogo); }
    return out;
  }
  // A cópia inteira do anel (1,3 MB) só vai para o disco quando o jogo sai da frente: gravar no meio dele poderia travar de novo.
  let anelPorGravar = null;
  function foraDoJogo(fora) {
    if (!fora || !anelPorGravar) return;
    const bytes = anelPorGravar;
    anelPorGravar = null;
    void pgStreamer.gravar(path.join(app.getPath('userData'), 'caixa-preta', 'anel.bin'), bytes)
      .then((r) => { if (!r.ok && !r.cancelada) crumb('caixa-preta', 'anel-disco', r.erro); });
  }
  /** A caixa sempre armada (0.11.20): cada leitura do pulso entra no anel, com ou sem sessão gravando. */
  function pulsoNaCaixa(linha, onde, seguida) {
    const inc = caixaPreta.pulso(linha, onde, seguida);
    if (inc) void guardarIncidente(inc);
    foraDoJogo(linha[onde.jogo] !== 1);
  }
  app.on('before-quit', () => pgStreamer.cancelarTudo());
  async function travouAgora() {
    const inc = caixaPreta.marcar();
    const out = await guardarIncidente(inc);
    crumb('caixa-preta', 'travou-agora', out ? String(out.n) : 'sem-memoria');
    return out ? { ok: true, id: out.id, n: out.n, sinais: out.sinais } : { ok: false, reason: t('monitor.naoConseguiGuardarAgoraMemoria') };
  }
  const onProbeSample = (sample) => {
    nx.lastProbeSample = { at: Date.now(), sample };
    nx.focoDeJogo?.(sample?.fg?.isGame);
    nx.travadas?.gasto(sample?.self?.cpu);
    if (sample?.fg?.isGame === true && sample.fg.name) cortexIsGame.learn(sample.fg.name);
    try { void guardarIncidente(caixaPreta.sonda(sample, { ocioso: powerMonitor?.getSystemIdleTime?.() })); } catch { /* a caixa-preta nunca derruba a sonda */ }
    sendToWindow('session:probe', sample);
  };
  const probe = IS_LINUX ? createLinuxProbe({ linux, anel: nx.anel, emit: onProbeSample, match: probeMatch }) : createProbe({ eventos: nx.winEvents, emit: onProbeSample, match: probeMatch });
  const MANGO_DIR = () => path.join(app.getPath('userData'), 'mangohud');
  const fpsEmit = (channel, payload) => {
    if (channel === 'fps:update') { try { void guardarIncidente(caixaPreta.fps(payload)); nx.travadas?.quadros(payload?.frames); } catch { /* a caixa-preta nunca derruba o FPS */ } }
    sendToWindow(channel, payload);
  };
  const fpsRunner = IS_LINUX ? createMangoRunner({ fs, path, dir: MANGO_DIR(), emit: fpsEmit }) : createFpsRunner({ emit: fpsEmit, hz });

  const blocos = createBlocos();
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
    const self = appMetrics.amostra(); // item 16: o custo do próprio Nexo, a mesma leitura de Ajustes
    const appCpu = self.cpu ?? 0;
    const appMemMB = self.memMB ?? 0;
    return {
      t: Date.now(),
      cpu: perCore.length ? perCore.reduce((sum, value) => sum + value, 0) / perCore.length : null,
      maxCore: perCore.length ? Math.max(...perCore) : null,
      blocos: blocos.ler(perCore),
      mem: (1 - os.freemem() / os.totalmem()) * 100,
      appCpu, appMemMB
    };
  });
  registerIpcHandler('session:probe-start', async () => probe.start());
  registerIpcHandler('session:probe-stop', async () => { caixaPreta.pausar(); return probe.stop(); });
  registerIpcHandler('cortex:travou-agora', async () => travouAgora());
  registerIpcHandler('cortex:incidentes', async () => nx.cortex.incidentes({ limit: 12 }));
  registerIpcHandler('cortex:incidente', async (_event, id) => {
    const linha = await nx.cortex.linhaDoTempo(Number(id));
    if (linha) delete linha.cru;
    return linha;
  });
  /** As placas pelo código do fabricante e do modelo: diz qual é, sem número de série. */
  async function placasDeVideo() {
    const { gpuDevice = [] } = await app.getGPUInfo('basic').catch(() => ({}));
    const hexa = (n) => Number(n || 0).toString(16).padStart(4, '0');
    return gpuDevice.map((g) => `${hexa(g.vendorId)}:${hexa(g.deviceId)}`);
  }
  registerIpcHandler('cortex:incidente-exportar', async (_event, id) => {
    const linha = await nx.cortex.linhaDoTempo(Number(id));
    if (!linha) throw new Error(t('monitor.travadaNaoEstaNaMemoria'));
    const picked = await dialog.showSaveDialog(nx.mainWindow, {
      title: t('monitor.salvarTravada'), defaultPath: path.join(app.getPath('documents'), `nexo-${linha.id}.nexotrace`), filters: [{ name: 'Nexo', extensions: ['nexotrace'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, cancelled: true };
    const pc = { sistema: `${os.type()} ${os.release()}`, processador: os.cpus()[0]?.model, nucleos: os.cpus().length, memoriaGb: Math.round(os.totalmem() / 1073741824), placas: await placasDeVideo() };
    await fs.writeFile(picked.filePath, JSON.stringify(Nexotrace.montar({ linha, pc, nexo: app.getVersion(), leia: t('monitor.nexotraceLeia'), redigir: errorLog.redact }), null, 1), 'utf8');
    return { ok: true, file: picked.filePath };
  });
  registerIpcHandler('session:probe-test', async () => probe.test());

  const PRESENTMON_PATH_FILE = () => path.join(app.getPath('userData'), 'presentmon.path');
  const isFile = (target) => fs.stat(target).then((stats) => stats.isFile()).catch(() => false);

  const presentMon = createPresentMon({
    fs, crypto: require('node:crypto'), lock: PRESENTMON_LOCK, anotado: PRESENTMON_PATH_FILE,
    embutido: () => (app.isPackaged ? path.join(process.resourcesPath, 'tools', 'PresentMon.exe') : path.join(APP_DIR, 'third-party', 'bin', 'PresentMon.exe'))
  });
  async function fpsStatus() {
    const { path: exe, source, conferido, motivo } = await presentMon.achar();
    return { available: Boolean(exe), source, conferido, motivo, name: exe ? path.basename(exe) : null, platform: process.platform };
  }

  registerIpcHandler('fps:status', async () => {
    if (IS_LINUX) return { available: await linux.which('mangohud'), source: 'mangohud', name: 'MangoHud', platform: 'linux', launchOption: mangoLaunchOption(MANGO_DIR()) };
    return fpsStatus();
  });
  registerIpcHandler('fps:choose', async () => {
    if (IS_LINUX) throw new Error(t('monitor.linuxFpsVemMangohudInstale'));
    const result = await dialog.showOpenDialog(nx.mainWindow, { title: t('monitor.escolhaPresentmon'), properties: ['openFile'], filters: [{ name: 'PresentMon', extensions: ['exe'] }] });
    if (result.canceled || !result.filePaths[0]) return { canceled: true, ...(await fpsStatus()) };
    const chosen = result.filePaths[0];
    if (!/^presentmon.*\.exe$/i.test(path.basename(chosen))) throw new Error(t('monitor.escolhaExecutavelPresentmonArquivoPresentmon'));
    await presentMon.escolher(chosen);
    return fpsStatus();
  });
  registerIpcHandler('fps:clear', async () => { await presentMon.esquecer(); return fpsStatus(); });
  registerIpcHandler('fps:start', async (_event, options) => {
    if (IS_LINUX) return fpsRunner.start();
    const { path: exe, source, motivo } = await presentMon.achar();
    if (motivo === 'mudou') throw new Error(t(source === 'escolhido' ? 'cortex.sess.medidorEscolhidoMudou' : 'cortex.sess.medidorDaCasaMudou'));
    return fpsRunner.start({ exe, pid: Number(options?.pid) });
  });
  registerIpcHandler('fps:stop', async () => fpsRunner.stop());


  const SETTINGS_PAGES = { startup: 'ms-settings:startupapps', power: 'ms-settings:powersleep', storage: 'ms-settings:storagesense', graphics: 'ms-settings:display-advancedgraphics',
    gamemode: 'ms-settings:gaming-gamemode', display: 'ms-settings:display-advanced', captures: 'ms-settings:gaming-gamedvr', recovery: 'ms-settings:recovery', coreisolation: 'windowsdefender://coreisolation',
    windowsupdate: 'ms-settings:windowsupdate', gamebar: 'ms-settings:gaming-gamebar', wifi: 'ms-settings:network-wifi', bluetooth: 'ms-settings:bluetooth', sound: 'ms-settings:sound',
    defaultapps: 'ms-settings:defaultapps', backgroundapps: 'ms-settings:privacy-backgroundapps', battery: 'ms-settings:batterysaver', store: 'ms-windows-store://downloadsandupdates' };
  registerIpcHandler('system:open-settings', async (_event, page) => {
    if (IS_LINUX) throw new Error(t('monitor.estaTelaConfiguracoesWindowsLinux'));
    const uri = Object.hasOwn(SETTINGS_PAGES, String(page)) ? SETTINGS_PAGES[page] : null;
    if (!uri) throw new Error(t('monitor.paginaConfiguracoesNaoPermitida'));
    await nx.abrirExterno(uri, Externos.REGRAS.configuracoes);
    return { ok: true };
  });
  Object.assign(nx, { appMetrics, caixaPreta, cortexIsGame, fpsRunner, isFile, probe, probeMatch, pulsoNaCaixa, sendToWindow, travouAgora });
};
