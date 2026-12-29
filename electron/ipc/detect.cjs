/*
 * Processo principal · detecção de jogos: conexões (integrações), capas, conta Steam, biblioteca de jogos e o vigia
 * que percebe quando um jogo abre.
 */
const { app, shell, dialog, Notification, nativeImage, safeStorage } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const { createLibrary } = require('../games.cjs');
const { createWatcher } = require('../watcher.cjs');
const Steam = require('../steam-account.cjs');
const Covers = require('../covers.cjs');
const { createSteamDetails } = require('../steam-details.cjs');
const Xbox = require('../xbox.cjs');
const DiscordRpc = require('../discord.cjs');
const nodeNet = require('net');
const { createLinuxWatcher, defaultAlive } = require('../watcher.cjs');
const { createPorTipo } = require('../perf/tipos-de-app.cjs');
const { createLaunchers } = require('../detect/launchers.cjs');
const { createDetector } = require('../detect/index.cjs');
const fsSync = require('fs');
const { vaultDe, ehTemporario } = require('../vault-async.cjs');
const Externos = require('../external-whitelist.cjs');
const { t } = require('../../src/i18n.js');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const {
    IS_LINUX, abrirExterno, applySettings, createCoverResolver, createDiscord, detectImageExtension, fetchBytes,
    fetchJson, isFile, linux, noteInterruption, registerIpcHandler, runPowerShellCode,
    sendToWindow, shrink
  } = nx;

  // ---- Conexões (Steam deste PC, Xbox, Discord) e capas oficiais ----
  const CONNECTIONS_FILE = () => path.join(app.getPath('userData'), 'connections.bin');
  nx.connections = { steam: null, xbox: null, discord: { enabled: false, showGame: true, showNexo: false } };
  // connections.bin v2 (0.11.18, item 24): envelope { v: 2, backend, keyEncrypted, data }; os formatos antigos ainda abrem.
  const cofre = vaultDe(safeStorage);
  let connectionsTrancadas = false; // chaveiro trancado na leitura: não grava por cima do que está guardado
  async function loadConnections() {
    let raw;
    try { raw = await fs.readFile(CONNECTIONS_FILE()); } catch { return; } // nada conectado
    try {
      const { texto, reselar, legado } = await cofre.abrirEnvelope(raw);
      const parsed = JSON.parse(texto);
      nx.connections = { ...nx.connections, ...parsed, discord: { ...nx.connections.discord, ...(parsed.discord || {}) } };
      connectionsTrancadas = false;
      if (reselar || legado) await saveConnections().catch(() => {});
    } catch (e) { connectionsTrancadas = ehTemporario(e); if (connectionsTrancadas) { try { nx.errorLog?.record({ source: 'principal', level: 'aviso', message: e.message, context: { etapa: 'conexoes' } }); } catch { /* registro indisponível */ } } }
  }
  async function saveConnections() {
    if (connectionsTrancadas) throw Object.assign(new Error(t('biblioteca.main.chaveiroSistemaEstaTrancadoAgora')), { code: 'COFRE_TEMPORARIO' });
    await fs.writeFile(CONNECTIONS_FILE(), await cofre.envelope(JSON.stringify(nx.connections)));
  }
  async function integrationConfig() {
    const config = { discordAppId: process.env.NEXO_DISCORD_APP_ID || null, xboxClientId: process.env.NEXO_XBOX_CLIENT_ID || null };
    const files = [path.join(app.getPath('userData'), 'integrations.json'), app.isPackaged ? path.join(process.resourcesPath, 'config', 'integrations.json') : path.join(APP_DIR, 'config', 'integrations.json')];
    for (const file of files) {
      try {
        const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
        if (!config.discordAppId && DiscordRpc.APP_ID.test(String(parsed.discordAppId || ''))) config.discordAppId = String(parsed.discordAppId);
        if (!config.xboxClientId && Xbox.CLIENT_ID.test(String(parsed.xboxClientId || ''))) config.xboxClientId = String(parsed.xboxClientId);
      } catch { /* próximo */ }
    }
    if (!config.discordAppId) config.discordAppId = DiscordRpc.OFFICIAL_APP_ID;
    return config;
  }
  const COVERS_DIR = () => path.join(app.getPath('userData'), 'covers');
  const covers = createCoverResolver({
    fetchBytes, fetchJson,
    save: async (id, kind, bytes) => {
      const png = kind === 'logo';
      const data = shrink(nativeImage.createFromBuffer(bytes), kind === 'hero' ? 1600 : kind === 'logo' ? 640 : 360, png) || bytes;
      const file = path.join(COVERS_DIR(), `off-${id}-${kind}.${png ? 'png' : 'jpg'}`);
      await fs.mkdir(COVERS_DIR(), { recursive: true });
      await fs.writeFile(file, data);
      return file;
    }
  });
  const steamAccount = Steam.createSteamAccount({ fs, path, fetchJson });
  nx.ownedCache = { at: 0, key: null, games: [] };
  const discord = createDiscord({ connect: (pipe) => nodeNet.createConnection(pipe) });

  // ---- Biblioteca de jogos (Riot, Battle.net e Lutris pelos manifestos: detect/launchers.cjs) ----
  const launchers = createLaunchers({ fs, path, runPowerShell: runPowerShellCode });
  const library = createLibrary({
    fs, path, runPowerShell: runPowerShellCode, launchers,
    getFileIcon: (file) => app.getFileIcon(file, { size: 'large' }).then((image) => image.toDataURL()),
    coversDir: COVERS_DIR(),
    manualFile: path.join(app.getPath('userData'), 'games-manual.json'),
    downscale: async (source, target, width) => { const data = shrink(nativeImage.createFromPath(source), width, target.endsWith('.png')); if (!data) { return false; } await fs.writeFile(target, data); return true; },
    resolveOnline: (game) => covers.resolve(game),
    extras: async (steamRoot) => {
      const out = { xboxTitles: nx.connections.xbox?.titles || [] };
      const steam = nx.connections.steam;
      if (steam?.steamId) {
        out.steamPlaytime = await steamAccount.playtime(steamRoot, steam.steamId);
        const fresh = nx.ownedCache.key === steam.steamId && Date.now() - nx.ownedCache.at < 6 * 3600 * 1000;
        if (steam.apiKey) {
          if (!fresh) nx.ownedCache = { at: Date.now(), key: steam.steamId, games: await steamAccount.ownedGames(steam.apiKey, steam.steamId).catch(() => nx.ownedCache.games) };
          out.steamOwned = nx.ownedCache.games;
        } else if (steam.pass) {
          // Entrou com a Steam: os jogos da conta vêm pelo servidor do Nexo (chave do criador), sem chave da pessoa.
          if (!fresh) nx.ownedCache = { at: Date.now(), key: steam.steamId, games: await nx.steamServerLibrary().catch(() => (nx.ownedCache.key === steam.steamId ? nx.ownedCache.games : [])) };
          out.steamOwned = nx.ownedCache.games;
        }
      }
      return out;
    }
  });
  const fileUrl = (file, tag = '') => (file ? `${pathToFileURL(file).href}?v=${encodeURIComponent(tag)}` : null);
  const coverUrl = (list) => list.map((game) => ({ ...game, cover: fileUrl(game.cover, game.coverSource || ''), hero: fileUrl(game.hero, 'h'), logo: fileUrl(game.logo, 'l'), header: fileUrl(game.header, 'c') }));
  let artRunning = false;
  async function fetchOfficialArt(force = false) {
    if (artRunning) return 0;
    artRunning = true;
    try {
      const found = await library.fetchOfficialArt({ force, onProgress: (done, total) => sendToWindow('games:art-progress', { done, total }) });
      sendToWindow('games:updated', coverUrl(library.list()));
      return found;
    } finally { artRunning = false; sendToWindow('games:art-progress', null); }
  }
  registerIpcHandler('games:scan', async () => {
    const list = await library.scan();
    if (nx.settings.onlineCovers) fetchOfficialArt().catch(() => {});
    return coverUrl(list);
  });
  registerIpcHandler('games:fetch-art', async (_event, options) => {
    if (!nx.settings.onlineCovers) await applySettings({ onlineCovers: true });
    return { found: await fetchOfficialArt(Boolean(options?.force)) };
  });
  // Dados completos do jogo (loja, novidades e conquistas da Steam). Só com o conteúdo online permitido.
  const steamDetails = createSteamDetails({ fetchJson, fs, path, cacheDir: path.join(app.getPath('userData'), 'details') });
  registerIpcHandler('games:details', async (_event, id) => {
    const game = library.get(String(id));
    if (!game) throw new Error(t('biblioteca.main.jogoNaoEncontradoAtualizeBiblioteca'));
    if (!nx.settings.onlineCovers) return { consent: false };
    let appid = game.appid || null;
    let matched = false;
    if (!appid) { appid = await steamDetails.findAppid(game.name, Covers.exactSteamMatch).catch(() => null); matched = Boolean(appid); }
    if (!appid) return { consent: true, appid: null };
    const steam = nx.connections.steam;
    const [store, news, achievements] = await Promise.all([
      steamDetails.store(appid).catch(() => null),
      steamDetails.news(appid).catch(() => []),
      game.source === 'steam' ? steamDetails.achievements(appid, steam?.steamId, steam?.apiKey, steam?.pass ? (id) => nx.steamServer(`/v1/steam/achievements?appid=${id}`) : null).catch(() => ({ state: 'error', unlocked: 0, total: 0, list: [] })) : Promise.resolve({ state: 'other-store', unlocked: 0, total: 0, list: [] })
    ]);
    return { consent: true, appid, matched, store, news, achievements };
  });
  const STORE_URL = /^https:\/\/(store\.steampowered\.com|steamcommunity\.com|steamstore-a\.akamaihd\.net)\/[\w\-./?=&%#:]*$/;
  registerIpcHandler('app:open-store-url', async (_event, url) => {
    if (typeof url !== 'string' || !STORE_URL.test(url)) throw new Error(t('biblioteca.main.linkNaoPermitido'));
    await abrirExterno(url, Externos.REGRAS.loja);
    return { ok: true };
  });
  registerIpcHandler('games:list', async () => coverUrl(library.list()));
  registerIpcHandler('games:launch', async (_event, id) => {
    const game = library.get(String(id));
    if (!game) throw new Error(t('biblioteca.main.jogoNaoEncontradoAtualizeBiblioteca'));
    // Launcher: só os formatos exatos da regra lancador (steam://, Epic, Ubisoft).
    if (game.launchUri && Externos.conferir(game.launchUri, Externos.REGRAS.lancador)) { await abrirExterno(game.launchUri, Externos.REGRAS.lancador); return { ok: true, via: 'launcher' }; }
    if (game.exe && /\.exe$/i.test(game.exe) && await isFile(game.exe)) { const error = await shell.openPath(game.exe); if (error) { throw new Error(error); } return { ok: true, via: t('biblioteca.main.executavel') }; }
    throw new Error(t('biblioteca.main.esteJogoPrecisaSerAberto'));
  });
  registerIpcHandler('games:reveal', async (_event, id) => {
    const game = library.get(String(id));
    if (!game?.installDir) throw new Error(t('biblioteca.main.pastaJogoDesconhecida'));
    const error = await shell.openPath(game.installDir);
    if (error) throw new Error(error);
    return { ok: true };
  });
  registerIpcHandler('games:set-cover', async (_event, id) => {
    const game = library.get(String(id));
    if (!game) throw new Error(t('biblioteca.main.jogoNaoEncontrado'));
    const picked = await dialog.showOpenDialog(nx.mainWindow, { title: t('biblioteca.main.capa', { name: game.name }), properties: ['openFile'], filters: [{ name: t('biblioteca.main.imagens'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
    const bytes = await fs.readFile(picked.filePaths[0]);
    if (bytes.length > 8 * 1024 * 1024) throw new Error(t('biblioteca.main.useImagemAte8Mb'));
    const extension = detectImageExtension(bytes);
    if (!extension) throw new Error(t('biblioteca.main.useImagemPngJpegOu'));
    const dir = path.join(app.getPath('userData'), 'covers');
    await fs.mkdir(dir, { recursive: true });
    for (const name of await fs.readdir(dir)) if (name.startsWith(`custom-${game.id}.`)) await fs.rm(path.join(dir, name), { force: true });
    await fs.writeFile(path.join(dir, `custom-${game.id}.${extension}`), bytes);
    return { games: coverUrl(await library.scan()) };
  });
  const MANUAL_FILE = () => path.join(app.getPath('userData'), 'games-manual.json');
  registerIpcHandler('games:add', async () => {
    const picked = await dialog.showOpenDialog(nx.mainWindow, { title: t('biblioteca.main.escolhaExecutavelJogo'), properties: ['openFile'], filters: [{ name: t('biblioteca.main.programas'), extensions: ['exe'] }] });
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
    let list = [];
    try { list = JSON.parse(await fs.readFile(MANUAL_FILE(), 'utf8')); } catch { list = []; }
    const exe = picked.filePaths[0];
    if (!list.some((item) => item.exe === exe)) list.push({ name: path.basename(exe, path.extname(exe)), exe });
    await fs.writeFile(MANUAL_FILE(), JSON.stringify(list.slice(-200)), 'utf8');
    return { games: coverUrl(await library.scan()) };
  });
  registerIpcHandler('games:remove-manual', async (_event, id) => {
    const game = library.get(String(id));
    if (!game || game.source !== 'manual') throw new Error(t('biblioteca.main.soJogosAdicionadosVocePodem'));
    let list = [];
    try { list = JSON.parse(await fs.readFile(MANUAL_FILE(), 'utf8')); } catch { list = []; }
    await fs.writeFile(MANUAL_FILE(), JSON.stringify(list.filter((item) => item.exe !== game.exe)), 'utf8');
    return { games: coverUrl(await library.scan()) };
  });

  // ---- Observador de jogos (sessão automática; opcional) ----
  // Jogo pelo caminho; sem caminho (anticheat, loja), pelo nome do processo conhecido da biblioteca.
  const matchGame = Object.assign((exePath) => library.matchPath(exePath), { byName: (name) => library.matchName(name) });
  // Sem jogo aberto, um programa de criação na frente recebe quase o mesmo cuidado (perf/tipos-de-app.cjs).
  nx.porTipo = createPorTipo({
    ligado: () => nx.jogoAberto.quer() && nx.settings.arrumarCriacao, vivo: defaultAlive,
    comecou: (programa) => { void nx.jogoAberto.comecou(programa); void nx.criadorAbriu(programa); }, terminou: () => { void nx.jogoAberto.terminou(); }
  });
  const watcher = (IS_LINUX ? (options) => createLinuxWatcher({ linux, ...options }) : createWatcher)({
    eventos: nx.winEvents,
    match: matchGame,
    porTipo: nx.porTipo,
    onProblem: (kind, reason) => noteInterruption('observador-de-jogos', `${kind}: ${reason}`, { motivo: kind }, kind === 'desistiu' ? 'erro' : 'aviso'),
    onStart: (game) => {
      // O silêncio dá lugar ao jogo; depois o plano de energia dele, se a pessoa escolheu um, e o resto do PC, que depende de qual plano ficou.
      void nx.silencio.conferir().then(() => nx.perfisJogo.comecou(game)).then(() => nx.jogoAberto.comecou(game));
      void nx.ventoinhas.comecou(game);
      void nx.modoDeJogo.comecou(game);
      if (!nx.settings.autoSession) return;
      sendToWindow('watch:game', { type: 'start', name: game.name, gameId: game.gameId, pid: game.pid });
      // "Sem interrupções" (Cortex): nada de notificação no começo do jogo; a sessão é gravada do mesmo jeito.
      const quiet = (() => { try { return nx.cortex.settings()?.semInterrupcoes?.on === true; } catch { return false; } })();
      if (!quiet && !nx.mainWindow?.isVisible() && Notification.isSupported()) new Notification({ title: nx.tr('system.notify.sessionTitle', { game: game.name }, 'Gravando a sessão de {game}'), body: nx.tr('system.notify.sessionBody', null, 'O Nexo começou a observar o desempenho. O relatório fica pronto quando o jogo fechar.'), icon: path.join(APP_DIR, 'assets', 'icon.png') }).show();
    },
    onEnd: (game) => {
      void nx.ventoinhas.terminou();
      void nx.modoDeJogo.terminou();
      void nx.jogoAberto.terminou().then(() => nx.perfisJogo.terminou()).then(() => nx.silencio.conferir());
      sendToWindow('watch:game', { type: 'end', name: game.name, gameId: game.gameId, pid: game.pid });
    }
  });
  registerIpcHandler('watch:current', async () => watcher.current());

  // ---- Detecção 2.0: retrato do PC (jogos multi-sinal, anti-cheats, GPU híbrida, telas, apps) para a IA (pc_contexto) e guarda do Vanguard ----
  const detector = createDetector({ runPowerShell: runPowerShellCode, fs, run: (file, args) => nx.runCode(file, args, 8000), exists: (file) => fsSync.existsSync(file), library, launchers });
  registerIpcHandler('detect:vanguard', async () => detector.vanguard());
  registerIpcHandler('detect:vanguard-fix', async () => detector.corrigirVanguard((task, args) => nx.elevate(task, args)));
  Object.assign(nx, {
    detector, discord, fileUrl, integrationConfig, launchers, library, loadConnections, saveConnections, steamAccount, watcher
  });
};
