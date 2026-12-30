/*
 * Processo principal · conta e sincronização: Google, servidor do Nexo, nuvem, contagem de usuários, telemetria
 * opcional e o envio dos relatórios de erro.
 */
const { app, dialog, net, safeStorage } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { pulseRefused } = require('../watch-main.cjs');
const Account = require('../account.cjs');
const http = require('http');
const { createCloud, fitTelemetry } = require('../cloud.cjs');
const { createOutbox } = require('../telemetria/outbox.cjs');
const { createMedidas } = require('../telemetria/medidas.cjs');
const { createColetaRapida } = require('../telemetria/ingest-client.cjs');
const { vaultDe } = require('../vault-async.cjs');
const Externos = require('../external-whitelist.cjs');
const { NA_LOJA } = require('../loja-microsoft.cjs');
const { t } = require('../../src/i18n.js');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const {
    APP_LAUNCHED_AT, IS_LINUX, applySettings, detectImageExtension, diag, errorLog, getHardwareSensors,
    getSystemSnapshot, machineId, readCountPreference, readSharePreference, registerIpcHandler, sendToWindow,
    writeCountPreference, writeSharePreference
  } = nx;

  // ---- Conta Google (opcional) ----
  const ACCOUNT_DIR = () => path.join(app.getPath('userData'), 'account');
  async function googleConfig() {
    if (process.env.NEXO_GOOGLE_CLIENT_ID) return Account.parseClientConfig({ clientId: process.env.NEXO_GOOGLE_CLIENT_ID, clientSecret: process.env.NEXO_GOOGLE_CLIENT_SECRET });
    const candidates = [path.join(app.getPath('userData'), 'google-oauth.json'), app.isPackaged ? path.join(process.resourcesPath, 'config', 'google-oauth.json') : path.join(APP_DIR, 'config', 'google-oauth.json')];
    for (const file of candidates) {
      try { const parsed = Account.parseClientConfig(JSON.parse(await fs.readFile(file, 'utf8'))); if (parsed) return { ...parsed, source: file.startsWith(app.getPath('userData')) ? 'importado' : 'build' }; } catch { /* próximo */ }
    }
    return null;
  }
  const cofre = vaultDe(safeStorage); // perfil da conta no envelope v2, cofre só assíncrono (0.11.18)
  async function readProfile() {
    const dir = ACCOUNT_DIR();
    try {
      const { texto, reselar } = await cofre.abrirEnvelope(await fs.readFile(path.join(dir, 'profile.bin')));
      if (reselar) await fs.writeFile(path.join(dir, 'profile.bin'), await cofre.envelope(texto)).catch(() => {}); // formato antigo ou chave nova
      return JSON.parse(texto);
    } catch { return null; }
  }
  async function accountView() {
    const [config, profile] = await Promise.all([googleConfig(), readProfile()]);
    let avatar = null;
    if (profile?.avatarFile) { try { const stats = await fs.stat(profile.avatarFile); avatar = `${pathToFileURL(profile.avatarFile).href}?v=${Math.round(stats.mtimeMs)}`; } catch { /* sem foto */ } }
    return { configured: Boolean(config), configSource: config?.source || null, encrypted: await cofre.disponivel(), profile: profile ? { name: profile.name, email: profile.email, signedInAt: profile.signedInAt } : null, avatar };
  }
  registerIpcHandler('account:get', accountView);
  let signingIn = false;
  let freshIdToken = null;

  // ---- Servidor do Nexo: sincronização e telemetria (desligadas por padrão) e relatórios de erro (sempre ligados) ----
  async function serverUrl() {
    if (process.env.NEXO_SERVER_URL) return process.env.NEXO_SERVER_URL;
    const candidates = [path.join(app.getPath('userData'), 'server.json'), app.isPackaged ? path.join(process.resourcesPath, 'config', 'server.json') : path.join(APP_DIR, 'config', 'server.json')];
    for (const file of candidates) { try { const url = JSON.parse(await fs.readFile(file, 'utf8')).url; if (typeof url === 'string' && url) return url; } catch { /* próximo */ } }
    return null;
  }
  // E-mail da conta Google entrada no app: vai com os erros (marcado como "informado pelo app") quando a pessoa marcou
  // "incluir meu e-mail" e não ligou a sincronização (sem ela o servidor não tem como confirmar o e-mail).
  const accountEmail = async () => { const profile = await readProfile().catch(() => null); return profile?.email || null; };
  // A fila do envio único (0.11.18): se o SQLite não abrir, o cloud manda direto, como antes. Com um jogo na frente, espera.
  let outbox = { ok: false };
  function abrirFila() {
    outbox = createOutbox({ file: path.join(app.getPath('userData'), 'envio.db') });
    if (outbox.ok) nx.medidas = createMedidas({ outbox });
    else errorLog.record({ source: 'principal', level: 'aviso', message: `A fila de envio não abriu: ${String(outbox.error).slice(0, 200)}`, context: { etapa: 'envio', vigia: 'fila-de-envio' } });
    return outbox;
  }
  const emJogo = async () => (nx.cortexGameInForeground ? nx.cortexGameInForeground() : false);
  app.on('will-quit', () => { cloud.ingest?.parar(); try { nx.medidas?.gravar(); } catch { /* disco cheio: perde os últimos minutos */ } outbox.close?.(); });
  let cloud = createCloud({ fs, path, dir: app.getPath('userData'), serverUrl: null, fetchImpl: (url, init) => net.fetch(url, init), safeStorage, version: app.getVersion(), errorLog, accountEmail, machineId, readCountPreference });
  const cloudReady = serverUrl().then(async (url) => {
    cloud = createCloud({ fs, path, dir: app.getPath('userData'), serverUrl: url, fetchImpl: (url2, init) => net.fetch(url2, init), safeStorage, version: app.getVersion(), errorLog, accountEmail, machineId, readCountPreference, outbox: url ? abrirFila() : null, emJogo });
    // Quem marcou "Ajudar a melhorar o Nexo" no instalador já respondeu: liga a telemetria e o app não pergunta de novo.
    // (Os relatórios de erro vêm ligados por padrão e têm o próprio interruptor em Ajustes; não dependem dessa caixa.)
    const status = await cloud.status();
    if (status.configured && !status.asked && (await readSharePreference()).shareWithCreator) await cloud.setOptions({ telemetry: true, asked: true });
    nx.medidas?.ligar((await cloud.status()).telemetry);
    cloud.ingest?.acordar(60 * 1000); // o que ficou na fila da última vez
    return cloud;
  }).catch(() => {});
  const withCloud = async () => { await cloudReady; return cloud; };
  // O servidor do Nexo (painel, login da Steam) e os logins no navegador: só os hosts de external-whitelist.cjs mais o do servidor.
  const regraServidor = async (base = {}) => Externos.comHosts(base, { hosts: [Externos.hostDe(await serverUrl().catch(() => null))].filter(Boolean) });
  const abrirLogin = async (url) => nx.abrirExterno(url, await regraServidor(Externos.REGRAS.oauth));
  // Contagem de uso: o sinal de vida do dia 1 min depois de abrir e a cada hora (o próprio cloud decide se já mandou hoje).
  // Vigia "contagem-recusada": o servidor recusou o sinal de vida (4xx, não falta de rede); um aviso por abertura.
  let pulseRefusedNoted = false;
  const pulseSoon = () => withCloud().then((target) => target.sendPulse()).then((result) => {
    if (pulseRefused(result) && !pulseRefusedNoted) {
      pulseRefusedNoted = true;
      errorLog.record({ source: 'principal', level: 'aviso', message: 'O servidor recusou a contagem de uso deste PC', context: { status: result.status, vigia: 'contagem-recusada' } });
    }
  }).catch(() => {});
  setTimeout(() => { void pulseSoon(); setInterval(() => { void pulseSoon(); }, 60 * 60 * 1000).unref?.(); }, 60 * 1000).unref?.();
  /**
   * Telemetria: o que dá para saber do PC sem nada pessoal. Hardware (fabricante e modelo do processador e da placa
   * de vídeo, núcleos, memória), monitores (resolução, escala e taxa de atualização), discos (quantos e tamanho) e o
   * estado dos sensores. Nada de nome do PC, do usuário, de pastas ou de programas.
   */
  async function telemetryHardware() {
    const cpus = os.cpus();
    const model = String(cpus[0]?.model || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    let gpuVendor = null;
    let gpuModels = [];
    let sensors = null;
    try {
      const readings = await getHardwareSensors();
      const devices = readings?.devices || [];
      const types = devices.map((device) => String(device.type));
      gpuVendor = types.includes('GpuNvidia') ? 'NVIDIA' : types.includes('GpuAmd') ? 'AMD' : types.includes('GpuIntel') ? 'Intel' : null;
      gpuModels = [...new Set(devices.filter((device) => /^Gpu/.test(String(device.type))).map((device) => String(device.name || '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, 3);
      const temps = devices.flatMap((device) => (device.sensors || []).filter((sensor) => sensor.type === 'Temperature' && Number.isFinite(sensor.value)).map(() => String(device.type)));
      sensors = { status: String(readings?.status || 'desconhecido').slice(0, 20), source: String(readings?.source || '').slice(0, 20) || null, count: Number(readings?.sensorCount) || 0, devices: devices.length, cpuTemp: temps.includes('Cpu'), gpuTemp: temps.some((type) => /^Gpu/.test(type)), storageTemp: temps.includes('Storage') };
    } catch { gpuVendor = null; }
    let displays = [];
    try {
      const { screen } = require('electron');
      displays = screen.getAllDisplays().slice(0, 4).map((display) => ({ w: Math.round(display.size.width * display.scaleFactor), h: Math.round(display.size.height * display.scaleFactor), scale: Math.round(display.scaleFactor * 100) / 100, hz: Math.round(display.displayFrequency || 0) || null }));
    } catch { displays = []; }
    let drives = null;
    try {
      const snapshot = await getSystemSnapshot();
      const list = Array.isArray(snapshot?.drives) ? snapshot.drives : [];
      drives = { count: list.length, totalGB: Math.round(list.reduce((sum, drive) => sum + (Number(drive.sizeBytes) || 0), 0) / 1024 ** 3), systemUsedPct: Number.isFinite(snapshot?.primaryDrive?.usedPercent) ? Math.round(snapshot.primaryDrive.usedPercent) : null };
    } catch { drives = null; }
    return {
      hw: { cpuVendor: /amd|ryzen/i.test(model) ? 'AMD' : /intel/i.test(model) ? 'Intel' : model ? 'Outro' : null, cpuModel: model || null, cores: cpus.length, ramGB: Math.round(os.totalmem() / 1024 ** 3), gpuVendor, gpuModels, osBuild: os.release(), arch: process.arch, displays, drives },
      sensors,
      system: { locale: String(app.getLocale?.() || '').slice(0, 12), electron: process.versions.electron, channel: IS_LINUX ? (process.env.APPIMAGE ? 'appimage' : 'deb') : NA_LOJA ? 'loja' : app.isPackaged ? 'instalador' : 'dev', autostart: Boolean(nx.settings.openAtLogin), tray: Boolean(nx.settings.tray), autoSession: Boolean(nx.settings.autoSession), onlineCovers: Boolean(nx.settings.onlineCovers), uptimeH: Math.round(os.uptime() / 3600) }
    };
  }
  /** Só as partes conhecidas do resumo que a interface montou (o servidor confere de novo). */
  const TELEMETRY_PARTS = ['usage', 'features', 'app', 'perf', 'health', 'settings', 'library', 'lab', 'feats', 'bottleneck', 'imunidade'];
  registerIpcHandler('cloud:status', async () => {
    const target = await withCloud();
    // Entrou ou saiu da equipe do painel depois do login: confere sem segurar a tela e avisa se mudou.
    target.refreshRole().then((changed) => {
      if (changed) { sendToWindow('cloud:changed', {}); }
      return changed;
    }).catch(() => {});
    return target.status();
  });
  registerIpcHandler('cloud:set', async (_event, options) => {
    const status = await (await withCloud()).setOptions({ telemetry: options?.telemetry, errors: options?.errors, errorEmail: options?.errorEmail, sync: options?.sync, asked: options?.asked, count: options?.count });
    nx.medidas?.ligar(status.telemetry);
    // O Registro acompanha a escolha, para o instalador mostrar a caixa certa numa reinstalação.
    if (typeof options?.telemetry === 'boolean') writeSharePreference(status.telemetry).catch(() => {});
    if (typeof options?.count === 'boolean') writeCountPreference(status.count).catch(() => {});
    return status;
  });
  /** Liga a sincronização: usa o login recente ou abre o login do Google de novo. */
  registerIpcHandler('cloud:connect', async () => {
    const target = await withCloud();
    if (!target.configured) throw new Error(t('conta.steam.servidorNexoNaoEstaConfigurado'));
    if ((await target.status()).connected) return target.setOptions({ sync: true });
    if (!freshIdToken || Date.now() - freshIdToken.at > 50 * 60 * 1000) {
      if (signingIn) throw new Error(t('sincronia.jaExisteLoginAndamentoNavegador'));
      const config = await googleConfig();
      if (!config) throw new Error(t('sincronia.loginGoogleAindaNaoFoi'));
      signingIn = true;
      try { const result = await Account.signIn({ config, createServer: http.createServer, openExternal: abrirLogin, fetch: (url, init) => net.fetch(url, init) }); freshIdToken = result.idToken ? { value: result.idToken, at: Date.now() } : null; }
      finally { signingIn = false; nx.mainWindow?.show(); nx.mainWindow?.focus(); }
    }
    const token = freshIdToken?.value;
    freshIdToken = null; // uso único
    return target.connect(token);
  });
  registerIpcHandler('cloud:disconnect', async () => (await withCloud()).disconnect());
  registerIpcHandler('cloud:delete-remote', async () => (await withCloud()).deleteRemote());
  registerIpcHandler('cloud:push', async (_event, sections) => {
    if (!sections || typeof sections !== 'object' || Array.isArray(sections)) throw new Error(t('sincronia.nadaSincronizar'));
    const clean = {};
    for (const [name, value] of Object.entries(sections).slice(0, 12)) if (/^[a-z][a-z0-9]{1,23}$/.test(name)) clean[name] = value;
    // Preferências do processo principal vão junto (só as que fazem sentido em outro PC).
    clean.preferenciasapp = { tray: nx.settings.tray, autoSession: nx.settings.autoSession, onlineCovers: nx.settings.onlineCovers };
    return (await withCloud()).push({ name: os.hostname(), sections: clean });
  });
  registerIpcHandler('cloud:devices', async () => (await withCloud()).devices());
  registerIpcHandler('cloud:pull', async (_event, deviceId, only) => {
    const data = await (await withCloud()).pull(String(deviceId || ''), Array.isArray(only) ? only.map(String).slice(0, 12) : []);
    // Preferências do app vêm aplicadas aqui; o resto a interface aplica (ela é quem guarda).
    const prefs = data?.sections?.preferenciasapp;
    if (prefs && typeof prefs === 'object') {
      const patch = {};
      for (const key of ['tray', 'autoSession', 'onlineCovers']) if (typeof prefs[key] === 'boolean') patch[key] = prefs[key];
      await applySettings(patch).catch(() => {});
    }
    return data;
  });
  registerIpcHandler('cloud:forget', async (_event, deviceId) => (await withCloud()).forget(String(deviceId || '')));
  registerIpcHandler('cloud:telemetry', async (_event, packet) => {
    const target = await withCloud();
    const status = await target.status();
    if (!status.telemetry) return { skipped: true };
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(packet?.day || '')) ? packet.day : null;
    if (!day) throw new Error(t('sincronia.diaInvalido'));
    const partial = packet?.partial === true;
    const summary = packet?.data && typeof packet.data === 'object' && !Array.isArray(packet.data) ? packet.data : {};
    const data = Object.fromEntries(TELEMETRY_PARTS.filter((key) => summary[key] && typeof summary[key] === 'object').map((key) => [key, summary[key]]));
    const extra = await telemetryHardware();
    diag.flush();
    // Cabe no limite do servidor: se passar, saem primeiro os detalhes menos importantes (antes o pacote todo era recusado).
    const fitted = fitTelemetry({ ...data, hw: extra.hw, sensors: extra.sensors, system: extra.system, diag: diag.summary(day) || undefined, sketches: nx.medidas?.doDia(day) });
    try { return await target.sendTelemetry(fitted.data, day, { partial }); }
    catch (error) {
      // Telemetria que não chega precisa aparecer no registro: 4xx = algo errado no pacote (vai como erro); sem rede = aviso.
      errorLog.record({ source: 'servico', level: error?.offline || error?.status === 429 ? 'aviso' : 'erro', message: `Telemetria não foi enviada: ${error?.message || error}`, context: { etapa: 'telemetria', status: error?.status || null, bytes: fitted.bytes, cortado: fitted.trimmed.join(',') || null, parcial: partial } });
      throw error;
    }
  });
  registerIpcHandler('cloud:send-errors', async () => (await withCloud()).sendErrors());
  /** Envio periódico dos relatórios: falha de rede é esperada (aviso local), recusa do servidor é erro de verdade. */
  async function sendErrorsQuietly() {
    try { await (await withCloud()).sendErrors(); }
    catch (error) { if (!error?.offline) errorLog.record({ source: 'servico', level: 'aviso', message: `Relatórios de erro não foram enviados: ${error?.message || error}`, context: { etapa: 'relatorios', status: error?.status || null } }); }
  }
  registerIpcHandler('cloud:admin', async () => {
    const link = await (await withCloud()).adminLink();
    if (!/^https:\/\/[A-Za-z0-9.-]+\/painel\/entrar\?c=[A-Za-z0-9_-]+$/.test(String(link?.url || ''))) throw new Error(t('sincronia.servidorDevolveuLinkEstranhoNao'));
    await nx.abrirExterno(link.url, await regraServidor());
    return { ok: true };
  });
  // Relatórios de erro (se ligados): 2 minutos depois de abrir e a cada 30 minutos.
  setTimeout(sendErrorsQuietly, 2 * 60 * 1000).unref?.();
  setInterval(sendErrorsQuietly, 30 * 60 * 1000).unref?.();
  // Erro novo sai em segundos (item 56); se vierem muitos, no máximo uma leva a cada 15 min.
  errorLog.onRecord(createColetaRapida({ coletar: sendErrorsQuietly }));

  registerIpcHandler('account:sign-in', async () => {
    if (signingIn) throw new Error(t('sincronia.jaExisteLoginAndamentoNavegador'));
    const config = await googleConfig();
    if (!config) throw new Error(t('sincronia.loginGoogleAindaNaoFoi'));
    signingIn = true;
    try {
      const { profile, avatar, idToken } = await Account.signIn({ config, createServer: http.createServer, openExternal: abrirLogin, fetch: (url, init) => net.fetch(url, init) });
      // Guardado só na memória por 50 minutos: se a pessoa ligar a sincronização logo depois, não precisa entrar de novo.
      freshIdToken = idToken ? { value: idToken, at: Date.now() } : null;
      const dir = ACCOUNT_DIR();
      await fs.mkdir(dir, { recursive: true });
      let avatarFile = null;
      const extension = avatar ? detectImageExtension(avatar) : null;
      if (extension && avatar.length < 2 * 1024 * 1024) { avatarFile = path.join(dir, `avatar.${extension}`); await fs.writeFile(avatarFile, avatar); }
      const record = JSON.stringify({ sub: profile.sub, name: profile.name, email: profile.email, avatarFile, signedInAt: Date.now() });
      await fs.writeFile(path.join(dir, 'profile.bin'), await cofre.envelope(record));
      nx.mainWindow?.show(); nx.mainWindow?.focus();
      return accountView();
    } finally { signingIn = false; }
  });
  registerIpcHandler('account:sign-out', async () => { await cloud.disconnect().catch(() => {}); freshIdToken = null; await fs.rm(ACCOUNT_DIR(), { recursive: true, force: true }); return accountView(); });
  registerIpcHandler('account:import-config', async () => {
    const picked = await dialog.showOpenDialog(nx.mainWindow, { title: t('sincronia.credenciaisOauthGoogleCloudJson'), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (picked.canceled || !picked.filePaths[0]) return accountView();
    let parsed = null;
    try { parsed = Account.parseClientConfig(JSON.parse(await fs.readFile(picked.filePaths[0], 'utf8'))); } catch { parsed = null; }
    if (!parsed) throw new Error(t('sincronia.esseArquivoNaoPareceJson'));
    await fs.writeFile(path.join(app.getPath('userData'), 'google-oauth.json'), JSON.stringify({ installed: { client_id: parsed.clientId, client_secret: parsed.clientSecret } }), 'utf8');
    return accountView();
  });
  Object.assign(nx, { ACCOUNT_DIR, abrirLogin, serverUrl, googleConfig, withCloud }); // googleConfig e withCloud: Sync 2.0 (ipc/sync-v2.cjs)
};
