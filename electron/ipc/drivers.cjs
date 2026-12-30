/*
 * Processo principal · links externos e drivers: endereços confiáveis, página de drivers, fontes oficiais dos
 * fabricantes, downloads com assinatura conferida, site da AMD, cópias de segurança de drivers e ícones.
 */
const { app, BrowserWindow, session, shell, net, screen } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { fitWorkArea } = require('../window-bounds.cjs');
const DriversPage = require('../drivers.cjs');
const { createPnp } = require('../drivers/pnp.cjs');
const { createAnteriores } = require('../drivers/anterior.cjs');
const { createDepois } = require('../drivers/depois.cjs');
const { createMalha } = require('../drivers/malha.cjs');
const { createLinuxEngine } = require('../drivers/linux-engine.cjs');
const { linuxTool } = require('../system-path.cjs');
const DriverRules = require('../../src/drivers.js');
const DriverSig = require('../driver-signature.cjs');
const { createJanelaAmd } = require('../drivers/janela-amd.cjs');
const Externos = require('../external-whitelist.cjs');
const { NA_LOJA } = require('../loja-microsoft.cjs');
const { t } = require('../../src/i18n.js');

const SEGURADOS = 'drivers-segurados'; // as versões de que a pessoa voltou: { cartão: versão }
const REINICIAR = 'drivers-esperando-reinicio'; // instalados que só valem depois de reiniciar
const MALHA = 'drivers-malha'; // como os drivers instalados aqui se saíram (electron/drivers/malha.cjs)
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
  const linux = createLinuxEngine({ run: nx.runCode, readFile: fs.readFile, readDir: fs.readdir, tool: linuxTool, release: os.release });
  const driversPage = DriversPage.createDrivers({ runPowerShellCode, linux, pnp: nx.pnp, windowsUpdate, nvidiaStudio: () => nx.settings.nvidiaStudio === true, fileIcon: driverFileIcon, fetchBytes: oemFetchBytes, fetchText: catalogFetchText, dicasDoCatalogo: (hwids) => malha.dicas(hwids), fs,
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
  let aparelhos = []; // os da última leitura, com os códigos de cada peça
  registerIpcHandler('drivers:scan', async (_event, options = {}) => {
    const result = await driversPage.scan({ force: options?.force === true, online: options?.online !== false });
    if (process.platform === 'win32') Object.assign(result, { anteriores: await anteriores.listar().catch(() => []), segurados: anteriores.segurados() });
    aparelhos = [...result.devices, ...result.others, ...result.genericDevices, ...(result.runtimes?.missing || [])];
    result.problemas = malha.problemas(aparelhos);
    result.esperando = depois.esperando();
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
  /** Marco para o Cortex ("o que mudou"): só o cartão e a versão, nunca o caminho do arquivo. */
  const marcar = (id, data) => nx.cortex.observeEvent({ kind: 'driver', at: Date.now(), data: { id: id.slice(0, 120), ...data } });
  const cartao = nx.cartaoDeDriver = (id) => (lastDriversModel?.groups || []).flatMap((group) => group.items || []).find((item) => item.id === id) || null;
  const driverVersionOf = (id) => { const versao = cartao(id)?.latest?.version; return typeof versao === 'string' ? versao.slice(0, 40) : null; };
  const pastaDosDrivers = () => ({ documents: app.getPath('documents'), home: app.getPath('home') });
  const anteriores = createAnteriores({
    fs, path, pnp: nx.pnp, cartao, pecasDe: DriverRules.pecasDe, elevate: (task, args) => nx.elevate(task, args),
    raiz: () => path.join(path.dirname(require('../driver-backup.cjs').backupRootFor(pastaDosDrivers())), 'Drivers anteriores'),
    ler: () => nx.abrirEstado().load(SEGURADOS)?.value, gravar: (segurados) => nx.abrirEstado().save(SEGURADOS, segurados),
    aoVoltar: ({ cartao: id, versao, como }) => naMalha('deuErrado', id, { versao, como })
  });
  // Os outros PCs que têm a mesma peça: o que deu problema lá, e o que dá certo ou não aqui (só com a telemetria ligada).
  const malhaLigada = () => nx.flags?.valor('drivers.malha') !== false;
  const malha = createMalha({
    ler: () => nx.abrirEstado().load(MALHA)?.value, gravar: (relatos) => nx.abrirEstado().save(MALHA, relatos),
    doc: () => (malhaLigada() ? nx.cdn?.guardada('drivers.json') : null), videoParou: () => nx.imunidade?.peek?.()?.eventos?.tdr?.map((evento) => evento.at) ?? null,
    telemetria: async () => malhaLigada() && Boolean((await (await nx.withCloud()).status())?.telemetry), enviar: async (relatos) => (await nx.withCloud()).driversMesh(relatos)
  });
  function naMalha(oque, id, extra = {}) {
    const item = cartao(id);
    const pecas = item ? aparelhos.filter((a) => DriverRules.pecasDe(item).includes(a.name)) : [];
    malha[oque]({ cartao: id, pecas: pecas.map((a) => a.hwids), versao: item?.latest?.version, guid: item?.guid, video: id.startsWith('video-'), ...extra }).catch(() => { /* sem o estado ou o servidor, este relato fica de fora */ });
  }
  async function rodarMalha() {
    if (!malhaLigada()) return;
    await nx.cdn?.ler('drivers.json');
    await malha.rodar();
  }
  const depois = createDepois({
    pnp: nx.pnp, ligadoDesde: () => Date.now() - os.uptime() * 1000, ler: () => nx.abrirEstado().load(REINICIAR)?.value, gravar: (lista) => nx.abrirEstado().save(REINICIAR, lista),
    avisar: ({ id, nome }) => { naMalha('deuErrado', id, { como: 'parou', versao: null }); return nx.notifyOnce(`driver-parado-${id}-${new Date().toDateString()}`, t('system.drivers.paradoTitulo'), t('system.drivers.paradoTexto', { nome })); }
  });
  const marco = (id, data) => {
    if (!data.voltou) naMalha('instalou', id);
    if (data.reiniciar) depois.anotar({ id, pecas: data.voltou ? [] : DriverRules.pecasDe(cartao(id)) });
    return marcar(id, data);
  };
  /** O fim de uma instalação. A que falhou e voltou ao driver de antes também pode pedir o reinício. */
  const terminou = (id, result) => {
    if (result?.ok) marco(id, { versao: driverVersionOf(id), reiniciar: result.restart === true });
    else if (result?.restart === true) depois.anotar({ id, pecas: [] });
  };
  /** O "Baixar e instalar" termina aqui dentro, sem passar pelo pedido da tela: o Cortex também precisa saber. */
  function avisarTela(channel, payload) {
    if (channel === 'drivers:auto-installed') terminou(payload.id, payload.result);
    sendToWindow(channel, payload);
  }
  const driverDownloads = require('../driver-download.cjs').createDriverDownloads({
    request: driverRequest, fs, path, crypto: require('crypto'), dir: DRIVER_DOWNLOADS_DIR(), runPowerShell: runPowerShellCode,
    elevate: (task, args) => nx.elevate(task, args), emit: avisarTela, guarda: nx.guarda, anteriores, portao: nx.portao
  });
  const ONLY_WINDOWS = Object.freeze({ ok: false, get note() { return t('system.drivers.soWindows'); } });
  const cardId = (id) => { if (typeof id !== 'string' || !id || id.length > 200) throw new Error(t('system.drivers.cartaoInvalido')); return id; };
  const janelaAmd = createJanelaAmd({
    BrowserWindow, session: () => session.fromPartition('nexo-amd-site'), downloads: driverDownloads, guarda: nx.guarda, dir: DRIVER_DOWNLOADS_DIR,
    titulo: () => t('system.drivers.siteAmdNexoInstalaDriver'), pai: () => nx.mainWindow, abrirForaDoApp: (url) => { abrirExterno(url, Externos.REGRAS.link).catch(() => {}); },
    medidas: () => fitWorkArea(screen?.getDisplayMatching?.(nx.mainWindow?.getBounds?.() || {})?.workAreaSize, { width: 1180, height: 820, minWidth: 640, minHeight: 480 })
  });
  /** Driver de disco, firmware ou chip de segurança com o BitLocker ligado: só depois de a pessoa confirmar que tem a chave. */
  const faltaChave = async (id, options) => (options?.key === true || !(await nx.portao.precisaDaChave(id)) ? null : { ok: false, key: true, note: t('system.drivers.confirmeChaveBitlocker') });
  registerIpcHandler('drivers:needs-key', async (_event, ids) => {
    if (process.platform !== 'win32' || !Array.isArray(ids)) return [];
    const pedem = [];
    for (const id of ids.slice(0, 60)) if (await nx.portao.precisaDaChave(cardId(id))) pedem.push(id);
    return pedem;
  });
  registerIpcHandler('drivers:download', async (_event, id, options = {}) => {
    cardId(id);
    if (process.platform !== 'win32') return { ...ONLY_WINDOWS };
    const plan = DriverRules.downloadFor(lastDriversModel, id);
    if (!plan) throw new Error(t('system.drivers.esteDriverNaoTemDownload'));
    // "Baixar e instalar": o motor instala sozinho quando o arquivo fica pronto (com ou sem ponto, como a chave manda).
    const falta = options?.install === true && await faltaChave(id, options);
    if (falta) return falta;
    const auto = options?.install === true ? { restorePoint: options?.restorePoint === true, window: options?.window === true } : null;
    if (plan.via === 'amd-site') return janelaAmd.abrir(id, plan, auto);
    return driverDownloads.start(id, plan, { auto });
  });
  registerIpcHandler('drivers:cancel', async (_event, id) => (process.platform === 'win32' ? driverDownloads.cancel(cardId(id)) : { ...ONLY_WINDOWS }));
  registerIpcHandler('drivers:continue', async (_event, id) => { nx.guarda.seguir(cardId(id)); return { ok: true }; }); // "baixar assim mesmo"
  registerIpcHandler('drivers:install', async (_event, id, options = {}) => {
    cardId(id);
    if (process.platform !== 'win32') return { ...ONLY_WINDOWS };
    const falta = await faltaChave(id, options);
    if (falta) return falta;
    const result = await driverDownloads.install(id, { restorePoint: options?.restorePoint === true, window: options?.window === true });
    terminou(id, result);
    return result;
  });
  /** Trocar driver com um jogo aberto apaga a tela dele: a volta e o backup também esperam. */
  const comJogo = () => (nx.guarda.jogo() ? { ok: false, restart: false, note: t('system.drivers.fecheJogo') } : null);
  registerIpcHandler('drivers:go-back', async (_event, name) => {
    if (process.platform !== 'win32') return { ...ONLY_WINDOWS };
    const result = comJogo() || await anteriores.voltar(String(name || ''));
    if (result.ok) marco(result.cartao || 'driver', { voltou: true, reiniciar: result.restart });
    return result;
  });
  registerIpcHandler('drivers:forget-previous', async () => (process.platform === 'win32' ? anteriores.limpar() : { ...ONLY_WINDOWS }));
  registerIpcHandler('drivers:downloads', async () => (process.platform === 'win32' ? driverDownloads.list() : []));
  registerIpcHandler('drivers:show-file', async (_event, id) => {
    cardId(id);
    const file = process.platform === 'win32' ? driverDownloads.fileOf(id) : null;
    if (!file || !DriverSig.insideDir(file, DRIVER_DOWNLOADS_DIR())) return { ok: false };
    shell.showItemInFolder(file);
    return { ok: true };
  });
  if (process.platform === 'win32') setTimeout(() => { driverDownloads.cleanup().catch(() => {}); depois.conferir().catch(() => {}); }, 30000).unref?.();
  if (process.platform === 'win32') {
    const malhaDoDia = () => { rodarMalha().catch(() => { /* sem internet ou no limite do dia: fica para a próxima vez */ }); };
    setTimeout(malhaDoDia, 6 * 60 * 1000).unref?.();
    setInterval(malhaDoDia, 24 * 3600 * 1000).unref?.();
  }
  // Backup dos drivers (parte 4): Documentos\Nexo\Backup de drivers, pelo pnputil, com administrador.
  const driverBackups = require('../driver-backup.cjs').createDriverBackups({
    fs: require('node:fs/promises'), path, root: () => require('../driver-backup.cjs').backupRootFor(pastaDosDrivers()),
    elevate: (task, args) => nx.elevate(task, args), openPath: (dir) => shell.openPath(dir)
  });
  registerIpcHandler('drivers:backup', async () => (process.platform === 'win32' ? driverBackups.create() : { ...ONLY_WINDOWS }));
  registerIpcHandler('drivers:backups', async () => (process.platform === 'win32' ? driverBackups.list() : []));
  registerIpcHandler('drivers:restore-backup', async (_event, name) => {
    if (process.platform !== 'win32') return { ...ONLY_WINDOWS };
    const result = comJogo() || await driverBackups.restore(String(name || ''));
    if (result.restart) depois.anotar({ id: 'backup', pecas: [] });
    return result;
  });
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
    loja: NA_LOJA,
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    userDataBytes: await directorySize(app.getPath('userData'))
  }));
};
