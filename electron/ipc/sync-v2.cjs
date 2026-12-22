/*
 * Processo principal · Sync 2.0 (fatia 17.3): liga o motor (electron/sync/) à janela. Tudo começa desligado: a
 * pessoa cria o cofre (ou entra nele) na tela de Sincronização. Depois disso o sync roda sozinho a cada 5 minutos,
 * pelo transporte escolhido (servidor do Nexo, Google Drive ou OneDrive) e, se ligado, também pela rede de casa.
 */
const { app, dialog, net, safeStorage } = require('electron');
const fs = require('fs/promises');
const fsSync = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const E2EE = require('../sync/e2ee.cjs');
const Delta = require('../sync/delta.cjs');
const Seed = require('../sync/portable-seed.cjs');
const Vault = require('../sync/vault-accounts.cjs');
const { openStore } = require('../sync/store.cjs');
const { createSyncEngine } = require('../sync/engine.cjs');
const { createServerTransport } = require('../sync/transport-server.cjs');
const { createFileTransport } = require('../sync/file-transport.cjs');
const { createOAuth } = require('../sync/cloud-oauth.cjs');
const { createDriveFiles } = require('../sync/drive-appdata.cjs');
const { createOneDriveFiles } = require('../sync/onedrive-approot.cjs');
const { createLanSync } = require('../sync/lan-p2p.cjs');
const Endpoints = require('../sync/endpoints.cjs');
const MemoryHealer = require('../../src/cortex/memory-healer.cjs');
const Local = require('../sync/local-sections.cjs');
const Externos = require('../external-whitelist.cjs');
const { t } = require('../../src/i18n.js');

const AUTO_MS = 5 * 60 * 1000;
const LAN_MS = 2 * 60 * 1000;
const TRANSPORTS = ['servidor', 'drive', 'onedrive'];

module.exports = function instalar(nx) {
  const { errorLog, registerIpcHandler } = nx;
  const DIR = () => path.join(app.getPath('userData'), 'sync');
  const log = (etapa, error) => { try { errorLog.record({ source: 'servico', level: 'aviso', message: `Sync 2.0: ${String(error?.message || error).slice(0, 240)}`, context: { etapa } }); } catch { /* registro indisponível */ } };
  const fetch = (url, init) => net.fetch(url, init);
  let ready = null;
  /** Erro vira resposta `{ error: { code, message } }`: o IPC perde o `code`, e a tela precisa dele para explicar. */
  const handle = (channel, fn) => registerIpcHandler(channel, async (...args) => {
    try { return await fn(...args); } catch (error) {
      if (!error?.code && !error?.offline) log(channel, error);
      return { error: { code: error?.code || null, message: String(error?.message || error).slice(0, 200), status: error?.status || null, offline: Boolean(error?.offline) } };
    }
  });

  /** Abre store, chave e motor uma vez (na primeira chamada). */
  function boot() {
    if (ready) return ready;
    ready = (async () => {
      await fs.mkdir(DIR(), { recursive: true });
      const cloud = await nx.withCloud();
      const cred = await cloud.credentials();
      const store = openStore({ file: path.join(DIR(), 'sync.db') });
      const keyring = E2EE.createKeyring({ fs, file: path.join(DIR(), 'chave.bin'), safeStorage });
      const memoryFile = path.join(app.getPath('userData'), 'cortex', 'memoria.db');
      const memoryReader = Delta.createMemoryReader({ file: memoryFile, exists: (file) => fsSync.existsSync(file) });
      const server = createServerTransport({ credentials: () => cloud.credentials(), fetchImpl: fetch });
      const engine = createSyncEngine({ store, keyring, transport: server, deviceId: cred.deviceId, name: os.hostname(), appVersion: app.getVersion(), memoryReader, log });
      // a memória do Cortex foi restaurada de uma cópia (auto-cura): o que o sync já tinha guardado depois dela volta
      try { await MemoryHealer.repullDoSync({ dir: path.dirname(memoryFile), store, memory: nx.cortexMemory, deviceId: cred.deviceId }); } catch (error) { log('sync:repull', error); }
      const oauthStore = (name) => E2EE.createKeyring({ fs, file: path.join(DIR(), `${name}.bin`), safeStorage });
      const oauth = {
        drive: async () => createOAuth({ provider: 'google', client: await nx.googleConfig(), store: oauthStore('drive'), fetch, createServer: http.createServer, openExternal: (url) => nx.abrirLogin(url) }),
        onedrive: async () => { const config = await nx.integrationConfig(); return createOAuth({ provider: 'microsoft', client: { clientId: config.onedriveClientId || config.xboxClientId || null }, store: oauthStore('onedrive'), fetch, createServer: http.createServer, openExternal: (url) => nx.abrirLogin(url) }); }
      };
      async function transportOf(kind) {
        if (kind === 'drive') return createFileTransport({ files: createDriveFiles({ oauth: await oauth.drive(), fetch }), deviceId: cred.deviceId });
        if (kind === 'onedrive') return createFileTransport({ files: createOneDriveFiles({ oauth: await oauth.onedrive(), fetch }), deviceId: cred.deviceId });
        return server;
      }
      engine.setTransport(await transportOf(store.meta('transporte', 'servidor')));
      const lan = createLanSync({ engine, store, deviceId: cred.deviceId, hostName: `nexo-${cred.deviceId}`, log });
      return { store, engine, server, oauth, transportOf, lan, cloud };
    })();
    ready.catch(() => { ready = null; });
    return ready;
  }

  /* ---------- Contas no cofre ---------- */
  const sources = () => Vault.sourcesFrom({
    ia: nx.ia ? { exportKeys: () => nx.ia.exportKeys(), importKey: (id, key) => nx.ia.importKey(id, key) } : null,
    steam: {
      get: async () => nx.connections?.steam || null,
      set: async (value) => { nx.connections.steam = { steamId: value.steamId, personaName: value.personaName || 'Steam', apiKey: value.apiKey || null, pass: value.pass, avatarFile: null, visible: null, at: Date.now() }; await nx.saveConnections(); }
    }
  });

  /** Endereços pelo manifesto assinado (item 67), uma vez por dia e só com o sync ligado. Por ora só registra o que
   *  achou; trocar de servidor por ele é da fatia 17.6. */
  async function refreshEndpoints(store) {
    const last = store.meta('endpoints', null);
    if (last && Date.now() - (last.at || 0) < 24 * 3600 * 1000) return;
    const found = await Endpoints.resolveEndpoints({ fs, file: path.join(DIR(), 'endpoints.json'), keys: Endpoints.pinnedKeys(), fetch, fallback: await nx.serverUrl() });
    store.setMeta('endpoints', { ...found, at: Date.now() });
  }
  async function runOnce(sections) {
    const { engine, store, lan } = await boot();
    const cofre = engine.categories().cofre === true;
    if (cofre && (await engine.unlock())) await Vault.captureAccounts({ engine, sources: sources() }).catch((error) => log('cofre', error));
    const local = await Local.captureLocal({ settings: nx.settings, readConversa: async () => JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'conversa.json'), 'utf8')) });
    const result = await engine.syncOnce({ sections: { ...(sections || {}), ...local } });
    const contas = cofre && result.ok ? await Vault.applyAccounts({ store, sources: sources(), open: engine.openVault }).catch(() => []) : [];
    refreshEndpoints(store).catch((error) => log('endpoints', error));
    const merged = engine.merged();
    const patch = Local.settingsPatch(merged.preferenciasapp, nx.settings);
    if (Object.keys(patch).length) await nx.applySettings(patch).catch((error) => log('preferencias', error));
    return { result, contas: contas.filter((item) => item.result === 'importado').length, merged, lan: lan.running() };
  }
  async function view() {
    const { engine, store, lan, server, oauth } = await boot();
    const status = engine.status();
    const conectado = {};
    for (const kind of ['drive', 'onedrive']) { try { conectado[kind] = await (await oauth[kind]()).connected(); } catch { conectado[kind] = false; } } // eslint-disable-line no-await-in-loop
    let remoto = null;
    if (status.unlocked && status.transport === 'servidor') { try { remoto = await server.status(); } catch { remoto = null; } }
    return { ...status, transporte: store.meta('transporte', 'servidor'), conectado, lan: { on: store.meta('lan', false) === true, running: lan.running(), peers: lan.peers().map((p) => p.deviceId) }, cofre: Vault.summary(store), remoto, endpoints: store.meta('endpoints', null) };
  }

  handle('sync2:status', view);
  nx.sync2Status = async () => (await boot()).engine.status(); // 0.11.17: a ferramenta sync_estado da Conversa (só leitura)
  handle('sync2:create-vault', async (_event, lang) => (await boot()).engine.createVault({ lang: lang === 'en' ? 'en' : 'pt' }));
  handle('sync2:join-phrase', async (_event, words) => (await boot()).engine.joinWithPhrase(String(words || '').slice(0, 400)));
  handle('sync2:request-join', async () => (await boot()).engine.requestJoin());
  handle('sync2:check-approval', async () => (await boot()).engine.checkApproval());
  handle('sync2:devices', async () => (await boot()).engine.listDevices());
  handle('sync2:approve', async (_event, deviceId, publicKey) => (await boot()).engine.approveDevice(String(deviceId || ''), String(publicKey || '')));
  handle('sync2:revoke', async (_event, deviceId) => (await boot()).server.revoke(String(deviceId || '')));
  handle('sync2:phrase', async (_event, lang) => (await boot()).engine.phrase(lang === 'en' ? 'en' : 'pt'));
  handle('sync2:run', async (_event, sections) => runOnce(sections && typeof sections === 'object' && !Array.isArray(sections) ? sections : null));
  handle('sync2:verify', async () => (await boot()).engine.verify());
  handle('sync2:categories', async (_event, patch) => (await boot()).engine.setCategories(patch || {}));
  handle('sync2:transport', async (_event, kind) => {
    const { engine, store, transportOf, oauth } = await boot();
    if (!TRANSPORTS.includes(kind)) throw Object.assign(new Error(t('sincronia.transporteDesconhecido')), { code: 'transporte' });
    if (kind !== 'servidor') { const auth = await oauth[kind](); if (!(await auth.connected())) await auth.signIn(); }
    store.setMeta('transporte', kind);
    engine.setTransport(await transportOf(kind));
    return view();
  });
  handle('sync2:disconnect-drive', async (_event, kind) => { const { oauth } = await boot(); if (oauth[kind]) await (await oauth[kind]()).signOut(); return view(); });
  handle('sync2:lan', async (_event, on) => {
    const { store, lan } = await boot();
    store.setMeta('lan', on === true);
    if (on === true) await lan.start(); else await lan.stop();
    return view();
  });
  handle('sync2:seed-export', async (_event, options) => {
    const { engine, store } = await boot();
    if (!(await engine.unlock())) throw Object.assign(new Error(t('sincronia.crieCofreOuEntreNele')), { code: 'sem-cofre' });
    const picked = await dialog.showSaveDialog(nx.mainWindow, { title: t('sincronia.backupPortatilNexo'), defaultPath: `nexo-${new Date().toISOString().slice(0, 10)}.nexoseed`, filters: [{ name: 'Nexo', extensions: ['nexoseed'] }] });
    if (picked.canceled || !picked.filePath) return { canceled: true };
    const file = await Seed.exportSeed({ store, master: engine.keys().master, password: String(options?.password || ''), deviceName: os.hostname(), appVersion: app.getVersion(), withVault: options?.withVault === true });
    await fs.writeFile(picked.filePath, file);
    return { ok: true, bytes: file.length };
  });
  handle('sync2:seed-import', async (_event, options) => {
    const { engine, store } = await boot();
    const picked = await dialog.showOpenDialog(nx.mainWindow, { title: t('sincronia.abrirBackupNexoseed'), properties: ['openFile'], filters: [{ name: 'Nexo', extensions: ['nexoseed'] }] });
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
    const opened = await Seed.openSeed(await fs.readFile(picked.filePaths[0]), String(options?.password || ''));
    // PC novo: entra no mesmo cofre (com o servidor, a prova da chave já aprova este PC; sem servidor, só guarda a chave).
    if (!(await engine.unlock())) {
      try { await engine.joinWithKey(opened.master); }
      catch (error) { if (error?.offline || [401, 404].includes(error?.status) || error?.code === 'sem-servidor') await engine.adoptKey(opened.master); else throw error; }
    }
    const result = Seed.applySeed({ store, records: opened.records });
    return { ok: true, ...result, info: opened.info, merged: engine.merged() };
  });

  /* ---------- Sozinho: a cada 5 min (nuvem) e 2 min (LAN), só com o cofre aberto ---------- */
  const ligada = (chave) => !nx.flags || nx.flags.valor(chave); // kill switches locais (item 28)
  async function tick() {
    if (!ligada('sync.automatico')) return;
    try {
      const { engine } = await boot();
      if (await engine.unlock()) await runOnce(null);
    } catch (error) { log('automatico', error); }
  }
  async function lanTick() {
    if (!ligada('sync.lan')) return;
    try {
      const { engine, store, lan } = await boot();
      if (store.meta('lan', false) !== true || !(await engine.unlock())) return;
      if (!lan.running()) await lan.start();
      for (const peer of await lan.browse()) await lan.syncWith(peer).catch((error) => log('lan', error)); // eslint-disable-line no-await-in-loop
    } catch (error) { log('lan', error); }
  }
  setTimeout(tick, 90 * 1000).unref?.();
  setInterval(tick, AUTO_MS).unref?.();
  setInterval(lanTick, LAN_MS).unref?.();
  app.on('before-quit', () => { ready?.then(({ lan, store }) => { lan.stop().catch(() => {}); store.close(); }).catch(() => {}); });
};
