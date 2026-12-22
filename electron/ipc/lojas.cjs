/*
 * Processo principal · lojas e presença: entrar com a Steam, conta Xbox e o status no Discord.
 */
const { app, dialog, net } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const SteamLogin = require('../steam-login.cjs');
const Xbox = require('../xbox.cjs');
const DiscordRpc = require('../discord.cjs');
const http = require('http');
const Externos = require('../external-whitelist.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const {
    connectionsView, detectImageExtension, discord, fetchBytes, integrationConfig, library, registerIpcHandler,
    saveConnections, steamAccount
  } = nx;

  // ---- Entrar com a Steam (login oficial pelo servidor do Nexo; jogos e conquistas pela chave do criador) ----
  let steamLoginBusy = false;
  async function steamServer(route) {
    const steam = nx.connections.steam;
    if (!steam?.pass) throw new Error(t('conta.lojas.entreSteamPrimeiro'));
    const base = await nx.serverUrl();
    try {
      return await SteamLogin.api({ serverUrl: base, fetchImpl: (url, init) => net.fetch(url, init), pass: steam.pass, route, version: app.getVersion() });
    } catch (error) {
      // Passe vencido ou recusado: volta a ser a conta lida deste PC, e a tela pede para entrar de novo.
      if (error.status === 401 && nx.connections.steam === steam) { steam.pass = null; await saveConnections(); }
      throw error;
    }
  }
  async function steamServerLibrary() {
    const data = await steamServer('/v1/steam/library');
    if (nx.connections.steam) nx.connections.steam.visible = data.visible === true;
    return (Array.isArray(data.games) ? data.games : []).filter((game) => /^\d{1,9}$/.test(String(game.appid)) && game.name).map((game) => ({
      appid: String(game.appid), name: String(game.name).slice(0, 120), playtimeMin: Number(game.playtimeMin) || 0, lastPlayed: Number(game.lastPlayed) || null, twoWeeksMin: Number(game.twoWeeksMin) || 0
    }));
  }
  registerIpcHandler('steam:sign-in', async () => {
    if (steamLoginBusy) throw new Error(t('conta.lojas.jaExisteLoginSteamAberto'));
    const base = await nx.serverUrl();
    if (!base) throw new Error(t('conta.steam.servidorNexoNaoEstaConfigurado'));
    steamLoginBusy = true;
    try {
      const { pass, steamId } = await SteamLogin.signIn({ serverUrl: base, createServer: http.createServer, openExternal: (url) => nx.abrirLogin(url) });
      const same = nx.connections.steam?.steamId === steamId ? nx.connections.steam : null;
      nx.connections.steam = { steamId, personaName: same?.personaName || 'Steam', apiKey: same?.apiKey || null, pass, avatarFile: same?.avatarFile || null, visible: null, at: Date.now() };
      nx.ownedCache = { at: 0, key: null, games: [] };
      try {
        const profile = await steamServer('/v1/steam/me');
        if (profile.personaName) nx.connections.steam.personaName = String(profile.personaName).slice(0, 64);
        if (profile.avatar) {
          const bytes = await fetchBytes(profile.avatar);
          const ext = detectImageExtension(bytes);
          if (ext) { await fs.mkdir(nx.ACCOUNT_DIR(), { recursive: true }); const file = path.join(nx.ACCOUNT_DIR(), `steam.${ext}`); await fs.writeFile(file, bytes); nx.connections.steam.avatarFile = file; }
        }
      } catch { /* sem perfil agora: fica o nome da Steam deste PC, se houver */ }
      const local = (await steamAccount.detect(library.steamRoot()).catch(() => ({ users: [] }))).users.find((user) => user.steamId === steamId);
      if (local && nx.connections.steam.personaName === 'Steam') nx.connections.steam.personaName = local.personaName;
      await saveConnections();
      try { nx.ownedCache = { at: Date.now(), key: steamId, games: await steamServerLibrary() }; await saveConnections(); } catch { /* a Biblioteca tenta de novo */ }
      nx.mainWindow?.show(); nx.mainWindow?.focus();
      return connectionsView();
    } finally { steamLoginBusy = false; }
  });
  registerIpcHandler('steam:set-key', async (_event, key) => {
    if (!nx.connections.steam) throw new Error(t('conta.lojas.conecteContaSteamPrimeiro'));
    const clean = String(key || '').trim();
    if (!clean) { nx.connections.steam.apiKey = null; nx.ownedCache = { at: 0, key: null, games: [] }; await saveConnections(); return connectionsView(); }
    const games = await steamAccount.ownedGames(clean, nx.connections.steam.steamId);
    nx.connections.steam.apiKey = clean.toUpperCase();
    nx.ownedCache = { at: Date.now(), key: nx.connections.steam.steamId, games };
    await saveConnections();
    return connectionsView();
  });
  let xboxBusy = false;
  registerIpcHandler('xbox:sign-in', async () => {
    if (xboxBusy) throw new Error(t('conta.lojas.jaExisteLoginMicrosoftAndamento'));
    const config = await integrationConfig();
    xboxBusy = true;
    try {
      const result = await Xbox.signIn({ clientId: config.xboxClientId, createServer: http.createServer, openExternal: (url) => nx.abrirLogin(url), fetch: (url, init) => net.fetch(url, init) });
      let pictureFile = null;
      if (result.profile.picture) {
        try { const bytes = await fetchBytes(`${result.profile.picture}&w=128`.replace(/\?&/, '?')); if (detectImageExtension(bytes)) { await fs.mkdir(nx.ACCOUNT_DIR(), { recursive: true }); pictureFile = path.join(nx.ACCOUNT_DIR(), `xbox.${detectImageExtension(bytes)}`); await fs.writeFile(pictureFile, bytes); } } catch { /* sem foto */ }
      }
      nx.connections.xbox = { gamertag: result.profile.gamertag, pictureFile, titles: result.titles, at: Date.now() };
      await saveConnections();
      nx.mainWindow?.show(); nx.mainWindow?.focus();
      return connectionsView();
    } finally { xboxBusy = false; }
  });
  registerIpcHandler('xbox:sign-out', async () => {
    if (nx.connections.xbox?.pictureFile) await fs.rm(nx.connections.xbox.pictureFile, { force: true });
    nx.connections.xbox = null; await saveConnections(); return connectionsView();
  });
  let presence = null;
  async function pushPresence() {
    const config = await integrationConfig();
    if (!config.discordAppId) return;
    const prefs = nx.connections.discord;
    if (!prefs.enabled) { await discord.clear(config.discordAppId).catch(() => {}); return; }
    if (presence?.kind === 'game' && prefs.showGame) await discord.setActivity(config.discordAppId, { details: t('conta.lojas.jogando', { name: presence.name }), state: t('conta.lojas.desempenhoMedidoPeloNexo'), startedAt: presence.startedAt });
    else if (prefs.showNexo) await discord.setActivity(config.discordAppId, { details: t('conta.lojas.cuidandoPcNexo'), state: presence?.kind === 'lab' ? t('conta.lojas.laboratorioAcao') : undefined });
    else await discord.clear(config.discordAppId);
  }
  registerIpcHandler('discord:set', async (_event, patch) => {
    for (const key of ['enabled', 'showGame', 'showNexo']) if (typeof patch?.[key] === 'boolean') nx.connections.discord[key] = patch[key];
    await saveConnections();
    try { await pushPresence(); } catch (error) { if (nx.connections.discord.enabled) throw error; }
    return connectionsView();
  });
  registerIpcHandler('presence:update', async (_event, state) => {
    presence = state && ['game', 'lab'].includes(state.kind) ? { kind: state.kind, name: String(state.name || '').slice(0, 80), startedAt: Number(state.startedAt) || Date.now() } : null;
    await pushPresence().catch(() => {});
    return { ok: true };
  });
  registerIpcHandler('integrations:import', async () => {
    const picked = await dialog.showOpenDialog(nx.mainWindow, { title: t('conta.lojas.configuracaoIntegracoesJson'), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (picked.canceled || !picked.filePaths[0]) return connectionsView();
    let parsed;
    try { parsed = JSON.parse(await fs.readFile(picked.filePaths[0], 'utf8')); } catch { throw new Error(t('conta.lojas.arquivoJsonInvalido')); }
    const clean = {};
    if (DiscordRpc.APP_ID.test(String(parsed.discordAppId || ''))) clean.discordAppId = String(parsed.discordAppId);
    if (Xbox.CLIENT_ID.test(String(parsed.xboxClientId || ''))) clean.xboxClientId = String(parsed.xboxClientId);
    if (!Object.keys(clean).length) throw new Error('Esperado: { "discordAppId": "…", "xboxClientId": "…" }.');
    await fs.writeFile(path.join(app.getPath('userData'), 'integrations.json'), JSON.stringify(clean), 'utf8');
    return connectionsView();
  });

  // ---- Custo do próprio Nexo e nível do hardware (para o modo leve automático) ----
  registerIpcHandler('app:self-metrics', async () => {
    // 0.11.18 (item 16): a telemetria interna (electron/runtime/app-metrics.cjs) com o heap do V8 e o resumo p50/p95.
    const a = nx.appMetrics ? nx.appMetrics.amostra() : null;
    if (!a) return { cpu: 0, memMB: 0, processes: 0 };
    return { cpu: a.cpu ?? 0, memMB: a.memMB ?? 0, processes: a.processos, heapMB: a.principal.heapUsadoMB, porTipo: a.porTipo, resumo: nx.appMetrics.resumo() };
  });
  registerIpcHandler('system:tier', async () => {
    const cores = os.cpus().length;
    const memGB = os.totalmem() / 1024 ** 3;
    const tier = cores <= 4 || memGB < 7.5 ? 'fraco' : cores <= 8 || memGB < 15 ? 'medio' : 'forte';
    return { cores, memGB: Math.round(memGB * 10) / 10, tier };
  });
  Object.assign(nx, { steamServer, steamServerLibrary });
};
