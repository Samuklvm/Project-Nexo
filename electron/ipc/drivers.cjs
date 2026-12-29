/*
 * Processo principal · links externos e drivers: endereços confiáveis, página de drivers, fontes oficiais dos
 * fabricantes, downloads com assinatura conferida, site da AMD, cópias de segurança de drivers e ícones.
 */
const { app, BrowserWindow, shell, net, screen } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { fitWorkArea } = require('../window-bounds.cjs');
const DriversPage = require('../drivers.cjs');
const { createPnp } = require('../drivers/pnp.cjs');
const DriverRules = require('../../src/drivers.js');
const DriverSig = require('../driver-signature.cjs');
const AmdSite = require('../amd-site.cjs');
const Externos = require('../external-whitelist.cjs');
const { t } = require('../../src/i18n.js');

const WINDOWS_UPDATE = 'drivers-windows-update'; // a última busca, guardada no estado do app

module.exports = function instalar(nx) {
  const { errorLog, registerIpcHandler, runPowerShellCode, sendToWindow, withTimeout } = nx;

  /* Links externos: tudo passa por external-whitelist.cjs (API de URL, https sem usuário, senha nem porta, host da regra). */
  const { abrirExterno } = nx;
  registerIpcHandler('app:open-doc', async (_event, url) => { await abrirExterno(url, Externos.REGRAS.docs); return { ok: true }; });

  /* Sites oficiais de fabricantes (drivers, BIOS, suporte): só https, só estes domínios e os subdomínios deles. */
  const VENDOR_DOMAINS = ['nvidia.com', 'amd.com', 'intel.com', 'asus.com', 'msi.com', 'gigabyte.com', 'asrock.com', 'biostar.com.tw', 'lenovo.com', 'hp.com', 'dell.com', 'acer.com', 'samsung.com',
    'realtek.com', 'microsoft.com', 'xbox.com', 'evga.com', 'zotac.com', 'sapphiretech.com', 'westerndigital.com', 'crucial.com', 'kingston.com', 'seagate.com', 'corsair.com', 'logitech.com', 'logitechg.com', 'razer.com', 'steelseries.com',
    // Página de Drivers: permalinks oficiais da Microsoft (Visual C++) e fabricantes de placas de rede e de notebooks.
    'aka.ms', 'intel.com.br', 'geforce.com', 'qualcomm.com', 'mediatek.com', 'broadcom.com', 'lg.com', 'positivotecnologia.com.br', 'avell.com.br', 'vaio.com', 'gigabyte.com.br', 'msi.com.br'];
  // Além da lista acima, os sites oficiais dos fabricantes de drivers (src/vendors.js), para o botão de cada driver.
  const DRIVER_VENDOR_DOMAINS = require('../../src/vendors.js').LIST.map((vendor) => vendor.domain);
  const REGRA_FABRICANTE = Externos.comHosts({}, { dominios: [...VENDOR_DOMAINS, ...DRIVER_VENDOR_DOMAINS] });
  registerIpcHandler('app:open-vendor', async (_event, url) => {
    try { await abrirExterno(url, REGRA_FABRICANTE); } catch { throw new Error(t('system.drivers.soSitesOficiaisFabricantes')); }
    return { ok: true };
  });
  // Ícone de arquivo local (o que o Windows mostra para o programa): só caminho que existe, nunca de rede.
  const driverFileIcon = async (file) => {
    if (typeof file !== 'string' || !/^[A-Za-z]:\\/.test(file) || file.startsWith('\\\\')) return null;
    try { if (!(await fs.stat(file)).isFile()) return null; } catch { return null; }
    const image = await app.getFileIcon(file, { size: 'large' });
    return image && !image.isEmpty() ? image.toDataURL() : null;
  };
  /** Catálogo do fabricante: HTTPS, só no domínio oficial (conferido de novo depois de redirecionar) e com limite de tamanho. */
  const oemFetchBytes = async (url, { maxBytes = 30 * 1024 * 1024, domains = [], timeoutMs = 60000 } = {}) => {
    const { official } = require('../oem-sources.cjs');
    if (!official(url, domains)) throw new Error(t('system.drivers.enderecoForaSiteOficial'));
    const response = await net.fetch(url, { signal: withTimeout(Math.min(Math.max(Number(timeoutMs) || 60000, 5000), 120000)), redirect: 'follow' });
    if (!official(response.url || url, domains)) throw new Error(t('system.drivers.redirecionouForaSiteOficial'));
    // O código HTTP vai junto: 404 no arquivo do modelo quer dizer "o fabricante não tem lista para ele", não "fora do ar".
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    if (Number(response.headers.get('content-length')) > maxBytes) throw new Error(t('system.drivers.arquivoGrandeDemais'));
    const chunks = [];
    let total = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { await reader.cancel().catch(() => {}); throw new Error(t('system.drivers.arquivoGrandeDemais')); }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  };
  /** Catálogo da Microsoft (parte 3): só www.catalog.update.microsoft.com, GET da busca ou POST do diálogo de download. */
  const catalogFetchText = async (url, { method = 'GET', body = null, hosts = [] } = {}) => {
    const allowed = (value) => { try { const u = new URL(value); return u.protocol === 'https:' && hosts.includes(u.hostname.toLowerCase()); } catch { return false; } };
    if (!allowed(url) || (method !== 'GET' && method !== 'POST')) throw new Error(t('system.drivers.enderecoForaCatalogoMicrosoft'));
    const response = await net.fetch(url, { method, signal: withTimeout(30000), redirect: 'follow', ...(method === 'POST' ? { body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : {}) });
    if (!allowed(response.url || url)) throw new Error(t('system.drivers.redirecionouForaCatalogoMicrosoft'));
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    // Lê aos pedaços e para em 3 MB (uma página gigante nunca vai inteira para a memória).
    const reader = response.body?.getReader?.();
    if (!reader) return (await response.text()).slice(0, 3 * 1024 * 1024);
    const parts = [];
    let size = 0;
    while (size < 3 * 1024 * 1024) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.byteLength;
    }
    reader.cancel().catch(() => {});
    return Buffer.concat(parts.map((p) => Buffer.from(p))).subarray(0, 3 * 1024 * 1024).toString('utf8');
  };
  // Os aparelhos do PC e os drivers deles: a página de Drivers e a verificação completa leem daqui.
  nx.pnp = createPnp({ coletor: async () => (await nx.runCode(nx.coletor, ['--drivers'], 20000)).stdout });
  const windowsUpdate = {
    coletor: async () => (await nx.runCode(nx.coletor, ['--wu-drivers'], 240000)).stdout,
    ler: () => nx.abrirEstado().load(WINDOWS_UPDATE)?.value ?? null, gravar: (busca) => nx.abrirEstado().save(WINDOWS_UPDATE, busca)
  };
  const driversPage = DriversPage.createDrivers({ runPowerShellCode, pnp: nx.pnp, windowsUpdate, fileIcon: driverFileIcon, fetchBytes: oemFetchBytes, fetchText: catalogFetchText, fs,
    // Vizinha da pasta de downloads de drivers (LOCALAPPDATA), calculada na hora: o .cab só é aberto ali dentro.
    catalogDir: () => path.join(path.dirname(require('../driver-download.cjs').downloadsDir(process.env, app.getPath('userData'), path)), 'driver-catalogs'),
    fetchJson: async (url) => {
    const response = await net.fetch(url, { signal: withTimeout(12000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 2 * 1024 * 1024) throw new Error(t('system.drivers.respostaGrandeDemais'));
    return JSON.parse(body);
  } });
  let lastDriversModel = null;
  registerIpcHandler('drivers:scan', async (_event, options = {}) => {
    const result = await driversPage.scan({ force: options?.force === true, online: options?.online !== false });
    try { lastDriversModel = DriverRules.build(result, Date.now()); } catch { lastDriversModel = null; }
    watchDriverSource(result?.latest?.oem?.error).catch(() => {});
    return result;
  });
  // Vigia: a fonte de drivers de um fabricante (Dell, HP, Lenovo, ASUS) falhando. No máximo um aviso por fonte por dia.
  let driverSourceDaily = null;
  async function watchDriverSource(error) {
    if (!error || typeof error.source !== 'string') return;
    // Lembrança em disco: reiniciar o app não faz o vigia avisar de novo no mesmo dia.
    if (!driverSourceDaily) driverSourceDaily = require('../once-a-day.cjs').createOnceADay({ file: path.join(app.getPath('userData'), 'vigia-fonte-de-driver.json') });
    if (!(await driverSourceDaily.take(error.source).catch(() => false))) return;
    errorLog.record({ source: 'principal', level: 'aviso', message: t('system.drivers.fonteDriversFalhando', { source: error.source }), context: { fonte: error.source, etapa: String(error.stage || ''), codigo: String(error.code || ''), vigia: 'fonte-de-driver' } });
  }
  const DRIVER_DOWNLOADS_DIR = () => require('../driver-download.cjs').downloadsDir(process.env, app.getPath('userData'), path);
  /** Pedido HTTPS em partes pelo net do Electron (proxy e certificados do sistema), sem seguir redirecionamento sozinho. */
  function driverRequest(url, { headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const req = net.request({ url, redirect: 'manual', useSessionCookies: false });
      let settled = false;
      const done = (fn, value) => { if (!settled) { settled = true; clearTimeout(timer); fn(value); } };
      const timer = setTimeout(() => { try { req.abort(); } catch { /* já fechou */ } done(reject, Object.assign(new Error(t('system.drivers.tempoEsgotado')), { code: 'ETIMEDOUT' })); }, 30000);
      for (const [key, value] of Object.entries(headers)) req.setHeader(key, String(value));
      req.on('redirect', (status, _method, location) => {
        done(resolve, { status, headers: {}, location, abort: () => {}, body: (async function* empty() {})() });
        try { req.abort(); } catch { /* já fechou */ }
      });
      req.on('response', (res) => {
        const flat = {};
        for (const [key, value] of Object.entries(res.headers || {})) flat[key.toLowerCase()] = Array.isArray(value) ? String(value[0]) : String(value);
        done(resolve, { status: res.statusCode, headers: flat, location: flat.location || null, abort: () => { try { req.abort(); } catch { /* já fechou */ } }, body: res });
      });
      req.on('error', (error) => done(reject, error));
      req.end();
    });
  }
  const driverDownloads = require('../driver-download.cjs').createDriverDownloads({
    request: driverRequest, fs, path, crypto: require('crypto'), dir: DRIVER_DOWNLOADS_DIR(), runPowerShell: runPowerShellCode,
    elevate: (task, args) => nx.elevate(task, args), emit: (channel, payload) => sendToWindow(channel, payload), guarda: nx.guarda
  });
  const ONLY_WINDOWS = Object.freeze({ ok: false, get note() { return t('system.drivers.soWindows'); } });
  const cardId = (id) => { if (typeof id !== 'string' || !id || id.length > 200) throw new Error(t('system.drivers.cartaoInvalido')); return id; };
  let amdSite = null;
  let amdToken = 0;
  function openAmdSite(id, plan, auto) {
    // Uma página da AMD por vez: abrir outra cancelaria a primeira sem a pessoa perceber.
    if (amdSite && amdSite.id !== id) throw new Error(t('system.drivers.termineOutroDownloadAmdPrimeiro'));
    const token = `amd-${++amdToken}`;
    // O pedido entra no motor ANTES da janela: se esse cartão já tem página aberta, nada de janela nova.
    const snap = driverDownloads.external(id, plan, { auto, token });
    if (!snap?.created) return snap;
    const { session } = require('electron');
    const ses = session.fromPartition('nexo-amd-site');
    AmdSite.lockSession(ses);
    const video = AmdSite.hiddenFor(id);
    const bounds = fitWorkArea(screen?.getDisplayMatching?.(nx.mainWindow?.getBounds?.() || {})?.workAreaSize, { width: 1180, height: 820, minWidth: 640, minHeight: 480 });
    const win = new BrowserWindow({
      show: !video, parent: nx.mainWindow || undefined, ...bounds, backgroundColor: '#0b1020', autoHideMenuBar: true,
      title: t('system.drivers.siteAmdNexoInstalaDriver'),
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false, spellcheck: false }
    });
    const wc = win.webContents;
    let started = false;
    let dlItem = null;
    let timer = null;
    let poll = null;
    const stopTimers = () => { clearTimeout(timer); clearInterval(poll); };
    const detach = () => { stopTimers(); ses.removeListener('will-download', onDownload); if (amdSite?.token === token) amdSite = null; };
    const close = () => { detach(); try { dlItem?.cancel(); } catch { /* já terminou */ } if (!win.isDestroyed()) win.destroy(); };
    const reveal = () => { stopTimers(); if (!win.isDestroyed() && !started) { win.show(); win.focus(); } };
    function onDownload(_event, item, contents) {
      if (contents !== wc) return;
      const url = item.getURL();
      const name = item.getFilename();
      if (started || !AmdSite.allowedDownload(url, name, { video })) { item.cancel(); if (!started) reveal(); return; }
      started = true;
      stopTimers();
      dlItem = item;
      const target = path.join(DRIVER_DOWNLOADS_DIR(), name);
      require('fs').mkdirSync(DRIVER_DOWNLOADS_DIR(), { recursive: true });
      item.setSavePath(target);
      if (!win.isDestroyed()) win.hide();
      item.on('updated', () => { if (!item.isPaused()) driverDownloads.progress(id, item.getReceivedBytes(), item.getTotalBytes(), token); });
      let acabou = false;
      void nx.guarda.vigiar(id, { parou: () => acabou, pausar: (motivo) => { item.pause(); driverDownloads.esperando(id, motivo, token); }, continuar: () => item.resume() });
      item.once('done', (_e, state) => {
        acabou = true;
        nx.guarda.largar(id);
        dlItem = null;
        if (state === 'completed') driverDownloads.arrived(id, { file: target, url, profile: AmdSite.profileFor(name), token }).catch(() => {});
        else driverDownloads.failed(id, state === 'cancelled' ? 'canceled' : 'offline', token);
        close();
      });
    }
    ses.on('will-download', onDownload);
    wc.setWindowOpenHandler(({ url }) => {
      const action = AmdSite.popupAction(url, { visible: !win.isDestroyed() && win.isVisible() });
      if (action === 'stay') win.loadURL(url).catch(() => {});
      else if (action === 'external') abrirExterno(url, Externos.REGRAS.link).catch(() => {});
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => { if (!AmdSite.allowedNav(url)) event.preventDefault(); });
    wc.on('will-redirect', (event, url) => { if (!AmdSite.allowedNav(url)) event.preventDefault(); });
    // A página não abriu (sem internet, AMD fora do ar): o cartão volta com o aviso, sem janela de erro do navegador.
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3 || started) return;
      driverDownloads.failed(id, 'site', token);
      close();
    });
    win.on('closed', () => { if (!started) driverDownloads.failed(id, 'canceled', token); detach(); });
    if (video) {
      timer = setTimeout(reveal, AmdSite.HIDDEN_MS);
      wc.on('did-finish-load', () => {
        if (poll || started) return;
        let tries = 0;
        poll = setInterval(() => {
          tries += 1;
          if (started || win.isDestroyed()) { clearInterval(poll); return; }
          wc.executeJavaScript(AmdSite.PICK_SCRIPT, true).then((href) => { if (href) clearInterval(poll); }).catch(() => {});
          if (tries >= 20) clearInterval(poll);
        }, 1500);
      });
    }
    amdSite = { id, token, close };
    driverDownloads.setCancel(id, close, token);
    win.loadURL(AmdSite.PAGE).catch(() => {});
    return snap;
  }
  registerIpcHandler('drivers:download', async (_event, id, options = {}) => {
    cardId(id);
    if (process.platform !== 'win32') return { ...ONLY_WINDOWS };
    const plan = DriverRules.downloadFor(lastDriversModel, id);
    if (!plan) throw new Error(t('system.drivers.esteDriverNaoTemDownload'));
    // "Baixar e instalar": o motor instala sozinho quando o arquivo fica pronto (com ou sem ponto, como a chave manda).
    const auto = options?.install === true ? { restorePoint: options?.restorePoint === true, window: options?.window === true } : null;
    if (plan.via === 'amd-site') return openAmdSite(id, plan, auto);
    return driverDownloads.start(id, plan, { auto });
  });
  registerIpcHandler('drivers:cancel', async (_event, id) => (process.platform === 'win32' ? driverDownloads.cancel(cardId(id)) : { ...ONLY_WINDOWS }));
  registerIpcHandler('drivers:continue', async (_event, id) => { nx.guarda.seguir(cardId(id)); return { ok: true }; }); // "baixar assim mesmo"
  registerIpcHandler('drivers:install', async (_event, id, options = {}) => {
    cardId(id);
    if (process.platform !== 'win32') return { ...ONLY_WINDOWS };
    const result = await driverDownloads.install(id, { restorePoint: options?.restorePoint === true, window: options?.window === true });
    // Marco para o Cortex ("o que mudou"): só o cartão e a versão, nunca o caminho do arquivo.
    if (result?.ok) nx.cortex.observeEvent({ kind: 'driver', at: Date.now(), data: { id: id.slice(0, 120), versao: driverVersionOf(id), reiniciar: result.restart === true } });
    return result;
  });
  /** Versão do driver que o cartão oferecia (da última leitura da página de drivers). */
  function driverVersionOf(id) {
    for (const group of lastDriversModel?.groups || []) for (const item of group.items || []) if (item.id === id) return typeof item.latest?.version === 'string' ? item.latest.version.slice(0, 40) : null;
    return null;
  }
  registerIpcHandler('drivers:downloads', async () => (process.platform === 'win32' ? driverDownloads.list() : []));
  registerIpcHandler('drivers:show-file', async (_event, id) => {
    cardId(id);
    const file = process.platform === 'win32' ? driverDownloads.fileOf(id) : null;
    if (!file || !DriverSig.insideDir(file, DRIVER_DOWNLOADS_DIR())) return { ok: false };
    shell.showItemInFolder(file);
    return { ok: true };
  });
  if (process.platform === 'win32') setTimeout(() => { driverDownloads.cleanup().catch(() => {}); }, 30000).unref?.();
  // Backup dos drivers (parte 4): Documentos\Nexo\Backup de drivers, pelo pnputil, com administrador.
  const driverBackups = require('../driver-backup.cjs').createDriverBackups({
    fs: require('node:fs/promises'), path, root: () => require('../driver-backup.cjs').backupRootFor({ documents: app.getPath('documents'), home: app.getPath('home') }),
    elevate: (task, args) => nx.elevate(task, args), openPath: (dir) => shell.openPath(dir)
  });
  registerIpcHandler('drivers:backup', async () => (process.platform === 'win32' ? driverBackups.create() : { ...ONLY_WINDOWS }));
  registerIpcHandler('drivers:backups', async () => (process.platform === 'win32' ? driverBackups.list() : []));
  registerIpcHandler('drivers:restore-backup', async (_event, name) => (process.platform === 'win32' ? driverBackups.restore(String(name || '')) : { ...ONLY_WINDOWS }));
  registerIpcHandler('drivers:open-backup', async (_event, name) => (process.platform === 'win32' ? driverBackups.open(String(name || '')) : { ...ONLY_WINDOWS }));
  // Ícones oficiais dos fabricantes (buscados no site de cada um, guardados por 30 dias). Só domínios da lista oficial.
  const vendorIcons = require('../vendor-icons.cjs').createVendorIcons({ dir: path.join(app.getPath('userData'), 'vendor-icons'), fetchRaw: async (url, max) => {
    const response = await net.fetch(url, { signal: withTimeout(9000), headers: { Accept: 'text/html,image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5' } });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > max) throw new Error(t('system.drivers.grandeDemais'));
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { try { await reader.cancel(); } catch { /* já fechou */ } throw new Error(t('system.drivers.grandeDemais')); }
      chunks.push(Buffer.from(value));
    }
    return { url: response.url || url, bytes: Buffer.concat(chunks) };
  } });
  registerIpcHandler('drivers:icons', async (_event, keys) => vendorIcons.icons(keys));
  /* Diagnóstico de Memória do Windows (a ferramenta oficial): agenda o teste para o próximo reinício. */
  registerIpcHandler('system:memtest', async () => {
    if (process.platform !== 'win32') throw new Error(t('system.drivers.testeMemoriaWindowsSoWindows'));
    const tool = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'MdSched.exe');
    const error = await shell.openPath(tool);
    if (error) throw new Error(t('system.drivers.naoConseguiAbrirDiagnosticoMemoria'));
    return { ok: true };
  });

  const EXTERNAL_LINKS = {
    repo: 'https://github.com/Samuklvm/Project-Nexo',
    presentmon: 'https://github.com/GameTechDev/PresentMon/releases',
    steamkey: 'https://steamcommunity.com/dev/apikey',
    steamprivacy: 'https://steamcommunity.com/my/edit/settings',
    openrouterkeys: 'https://openrouter.ai/settings/keys',
    groqkeys: 'https://console.groq.com/keys',
    nvidiakeys: 'https://build.nvidia.com/settings/api-keys',
    geminikeys: 'https://aistudio.google.com/apikey',
    mistralkeys: 'https://console.mistral.ai/api-keys',
    zaikeys: 'https://z.ai/manage-apikey/apikey-list',
    cloudflarekeys: 'https://dash.cloudflare.com/profile/api-tokens',
    llamacpp: 'https://github.com/ggml-org/llama.cpp/tree/master/tools/server',
    openaikeys: 'https://platform.openai.com/api-keys',
    anthropickeys: 'https://platform.claude.com/docs/pt-BR/get-api-key',
    openrouterprivacy: 'https://openrouter.ai/settings/privacy',
    privacy: 'https://github.com/Samuklvm/Project-Nexo/blob/main/PRIVACIDADE.md',
    creator: 'https://github.com/Samuklvm',
    issues: 'https://github.com/Samuklvm/Project-Nexo/issues',
    releases: 'https://github.com/Samuklvm/Project-Nexo/releases'
  };
  registerIpcHandler('app:open-link', async (_event, key) => {
    const url = Object.hasOwn(EXTERNAL_LINKS, String(key)) ? EXTERNAL_LINKS[key] : null;
    if (!url) throw new Error(t('system.drivers.linkNaoPermitido'));
    await abrirExterno(url, Externos.REGRAS.fixos);
    return { ok: true };
  });

  // Apoio ao projeto: um endereço só, com regra própria. O canal não recebe nada da tela.
  registerIpcHandler('app:openSupportLink', async () => {
    await abrirExterno('https://www.patreon.com/c/samuklvm/membership', Externos.REGRAS.apoio);
    return { ok: true };
  });

  async function directorySize(directory) {
    let total = 0;
    let entries = [];
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return 0; }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) total += await directorySize(full);
      else if (entry.isFile()) { try { total += (await fs.stat(full)).size; } catch { /* ignorado */ } }
    }
    return total;
  }

  registerIpcHandler('app:info', async () => ({
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    userDataBytes: await directorySize(app.getPath('userData'))
  }));
};
