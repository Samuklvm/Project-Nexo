// Carrega o main.cjs real com um Electron simulado e exercita os handlers de IPC.
// Roda em qualquer sistema: força a plataforma "linux" para não chamar PowerShell/reg/powercfg.
// O Cortex abre a memória (node:sqlite), que ainda avisa "experimental" no Node 22: só esse aviso é silenciado.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(w);
});
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { fitWorkArea } = require('../electron/window-bounds.cjs');
const netCalls = [];

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ipc-'));
const tmp = path.join(sandbox, 'tmp'); const local = path.join(sandbox, 'local'); const userData = path.join(sandbox, 'userData');
for (const dir of [tmp, local, userData]) fs.mkdirSync(dir, { recursive: true });
process.env.TMPDIR = tmp; process.env.TEMP = tmp; process.env.TMP = tmp; process.env.LOCALAPPDATA = local;
const cache = path.join(sandbox, 'cache'); const data = path.join(sandbox, 'data'); const config = path.join(sandbox, 'config');
process.env.XDG_CACHE_HOME = cache; process.env.XDG_DATA_HOME = data; process.env.XDG_CONFIG_HOME = config; process.env.HOME = sandbox;
Object.defineProperty(process, 'platform', { value: 'linux' });

const abertos = [];
const handlers = new Map();
const appEvents = {};
let loadedUrl = null;
const electronStub = {
  app: {
    isPackaged: false, getVersion: () => '0.2.0-test', getAppMetrics: () => [{ cpu: { percentCPUUsage: 2 }, memory: { workingSetSize: 51200 } }], getPath: () => userData, requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(), on(event, fn) { (appEvents[event] ||= []).push(fn); }, quit() {}, setAppUserModelId() {}
  },
  BrowserWindow: class { constructor() { this.webContents = { on() {}, setWindowOpenHandler() {}, send() {} }; } once() {} on() {} isDestroyed() { return false; } isVisible() { return true; } loadURL(url) { loadedUrl = url; } static getAllWindows() { return []; } },
  ipcMain: { handle: (channel, fn) => handlers.set(channel, fn), on() {} },
  shell: { openExternal: async (url) => { abertos.push(url); } }, Menu: { setApplicationMenu() {} }, powerMonitor: { isOnBatteryPower: () => false, on() {} }, dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true }) },
  Tray: class { setToolTip() {} on() {} setContextMenu() {} destroy() {} }, Notification: class { static isSupported() { return false; } show() {} },
  nativeImage: { createFromPath: () => ({ resize: () => ({}) }) }, net: { fetch: async (url) => { netCalls.push(String(url)); return { ok: false, status: 503, json: async () => ({}) }; } }, safeStorage: cofreFalso({ disponivel: () => false })
};
const updaterStub = { autoUpdater: { on() {}, autoDownload: false, autoInstallOnAppQuit: false, checkForUpdates: async () => null, logger: null } };
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return electronStub;
  if (request === 'electron-updater') return updaterStub;
  return originalLoad.call(this, request, ...rest);
};
// O main.cjs anota os erros fatais e segue: sem isto, um erro ao abrir sairia com código 0 e o arquivo contaria como aprovado.
try { require('../main.cjs'); } catch (erro) { process.exitCode = 1; throw erro; }
Module._load = originalLoad;

const call = (channel, ...args) => handlers.get(channel)({ senderFrame: { url: loadedUrl || require('node:url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href } }, ...args);
const daysAgo = (days) => new Date(Date.now() - days * 86400000);
function touch(file, ageDays, size = 100) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(size, 1));
  fs.utimesSync(file, daysAgo(ageDays), daysAgo(ageDays));
}

test('registra todos os canais esperados', () => {
  for (const channel of ['cleanup:scan', 'cleanup:run', 'power:list', 'power:set', 'startup:list', 'wallpaper:set', 'wallpaper:get', 'wallpaper:reset', 'privacy:get', 'privacy:set', 'app:uninstall', 'app:info', 'app:open-link', 'system:open-settings']) {
    assert.ok(handlers.has(channel), `faltou ${channel}`);
  }
});

test('janelas do app respeitam workArea em telas pequenas e preservam limites em telas maiores', () => {
  assert.deepEqual(fitWorkArea({ width: 800, height: 600 }), { width: 800, height: 600, minWidth: 800, minHeight: 600 });
  assert.deepEqual(fitWorkArea({ width: 1920, height: 1080 }), { width: 1500, height: 980, minWidth: 1100, minHeight: 700 });
  assert.deepEqual(fitWorkArea({ width: 1024, height: 768 }), { width: 1024, height: 768, minWidth: 1024, minHeight: 700 });
  assert.deepEqual(fitWorkArea({ width: 0, height: -1 }), { width: 1500, height: 980, minWidth: 1100, minHeight: 700 });
});

test('Cortex: os 14 canais existem e cortex:stats responde', async () => {
  for (const channel of ['cortex:minute', 'cortex:event', 'cortex:session', 'cortex:import-legacy', 'cortex:list', 'cortex:get', 'cortex:stats', 'cortex:settings', 'cortex:set-settings', 'cortex:approve', 'cortex:deny', 'cortex:rhythm', 'cortex:arm-extremo', 'cortex:test-now', 'cortex:cancel-active']) {
    assert.ok(handlers.has(channel), `faltou ${channel}`);
  }
  const stats = await call('cortex:stats');
  assert.equal(typeof stats.ativo, 'boolean');
  assert.equal(typeof (await call('cortex:rhythm')).state, 'string');
  assert.ok(['observar', 'pedir', 'sozinho'].includes((await call('cortex:settings')).permission));
});

test('Cortex: o que a pessoa começa (lab, benchmark, análise, otimização, correção, conferência pós-reinício, teste com reinício) corta o teste dele; a otimização conta como ocupado', () => {
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  const bodyOf = (channel) => {
    const at = main.indexOf(`registerIpcHandler('${channel}'`);
    assert.ok(at >= 0, channel);
    const next = main.indexOf('registerIpcHandler(', at + 10);
    return main.slice(at, next < 0 ? undefined : next);
  };
  for (const channel of ['lab:run', 'bench:cpu', 'bench:local', 'analysis:deep-run', 'opt:run', 'opt:fix', 'opt:after-boot-run', 'reboot:start']) {
    assert.match(bodyOf(channel), /await (?:nx\.)?yieldCortex\(\)/, `${channel} não corta o teste do Cortex`);
  }
  assert.match(main, /createBusy\(\{[^}]*optRunning: \(\) => (?:nx\.)?optState\.running/, 'a otimização não conta como ocupado');
  assert.match(main, /createGameInForeground\(\{[^}]*lastProbe/, 'o primeiro plano não usa a sonda');
});

test('rejeita chamadas vindas de outra origem', async () => {
  await assert.rejects(async () => handlers.get('cleanup:scan')({ senderFrame: { url: 'https://exemplo.com' } }), /Origem não autorizada/);
});

test('limpeza (Linux): só arquivos antigos do usuário, miniaturas recursivas, Lixeira freedesktop', async () => {
  touch(path.join(tmp, 'velho.tmp'), 10, 1000);
  touch(path.join(tmp, 'recente.tmp'), 1, 500);
  touch(path.join(tmp, 'subpasta', 'fundo-velho.tmp'), 30);                 // temp não é recursivo: deve ficar
  touch(path.join(cache, 'thumbnails', 'large', 'a.png'), 20, 4000);         // miniaturas: recursivo
  touch(path.join(cache, 'thumbnails', 'normal', 'novo.png'), 0, 4000);
  touch(path.join(data, 'Trash', 'files', 'apagado.txt'), 3, 700);
  touch(path.join(data, 'Trash', 'info', 'apagado.txt.trashinfo'), 3, 60);
  try { fs.symlinkSync(path.join(tmp, 'velho.tmp'), path.join(tmp, 'link.tmp')); } catch { /* sem permissão para symlink */ }

  const scan = await call('cleanup:scan');
  const byId = Object.fromEntries(scan.categories.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(byId), ['temp', 'thumbnails', 'crash', 'recycle']);
  assert.equal(byId.temp.fileCount, 1);
  assert.equal(byId.temp.bytes, 1000);
  assert.equal(byId.thumbnails.fileCount, 1);
  assert.equal(byId.recycle.destructive, true);
  assert.equal(byId.recycle.fileCount, 1);
  assert.equal(byId.recycle.bytes, 700);

  const result = await call('cleanup:run', ['temp', 'thumbnails', 'recycle', 'categoria-inventada']);
  assert.equal(result.removedCount, 3);
  assert.equal(result.bytesFreed, 5700);
  assert.ok(!fs.existsSync(path.join(tmp, 'velho.tmp')));
  assert.ok(fs.existsSync(path.join(tmp, 'recente.tmp')));
  assert.ok(fs.existsSync(path.join(tmp, 'subpasta', 'fundo-velho.tmp')));
  assert.ok(fs.existsSync(path.join(cache, 'thumbnails', 'normal', 'novo.png')));
  assert.ok(!fs.existsSync(path.join(cache, 'thumbnails', 'large')), 'pasta vazia deveria ser podada');
  assert.equal(fs.readdirSync(path.join(data, 'Trash', 'info')).length, 0);
});

test('papel de parede: valida o tipo real, grava, lê e restaura', async () => {
  await assert.rejects(() => call('wallpaper:set', Buffer.from('isto não é uma imagem')), /PNG, JPEG ou WebP/);
  await assert.rejects(() => call('wallpaper:set', Buffer.alloc(13 * 1024 * 1024, 0x89)), /12 MB/);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  const { url } = await call('wallpaper:set', new Uint8Array(png));
  assert.match(url, /^file:.*wallpaper\.png\?v=\d+$/);
  assert.equal((await call('wallpaper:get')).url, url);
  assert.equal((await call('wallpaper:reset')).url, null);
  assert.equal((await call('wallpaper:get')).url, null);
});

test('energia, inicialização e privacidade têm retorno seguro fora do Windows', async () => {
  assert.ok(Array.isArray(await call('power:list')));
  await assert.rejects(() => call('power:set', '00000000-0000-0000-0000-000000000000'), /não reconhecido/);
  fs.mkdirSync(path.join(config, 'autostart'), { recursive: true });
  fs.writeFileSync(path.join(config, 'autostart', 'chat.desktop'), '[Desktop Entry]\nName=Chat\nExec=/usr/bin/chat --tray\n');
  fs.writeFileSync(path.join(config, 'autostart', 'oculto.desktop'), '[Desktop Entry]\nName=Oculto\nExec=x\nHidden=true\n');
  const startup = await call('startup:list');
  assert.ok(startup.some((item) => item.name === 'Chat' && item.location === 'Usuário'));
  assert.ok(!startup.some((item) => item.name === 'Oculto'));
  assert.deepEqual(await call('privacy:get'), { shareWithCreator: false });
});

test('links e páginas do Windows só aceitam o que está na lista', async () => {
  await assert.rejects(() => call('app:open-link', 'https://malicioso.exemplo'), /não permitido/);
  await assert.rejects(() => call('system:open-settings', 'startup'), /Windows/);
  assert.deepEqual(await call('app:open-link', 'repo'), { ok: true });
  assert.deepEqual(await call('app:openSupportLink', 'https://malicioso.exemplo'), { ok: true }); // o endereço é fixo
  assert.equal(abertos.at(-1), 'https://www.patreon.com/c/samuklvm/membership');
});

test('documentação: só abre páginas oficiais da Microsoft', async () => {
  assert.deepEqual(await call('app:open-doc', 'https://learn.microsoft.com/powershell/module/storage/optimize-volume'), { ok: true });
  assert.deepEqual(await call('app:open-doc', 'https://support.microsoft.com/kb/929833'), { ok: true });
  for (const bad of ['http://learn.microsoft.com/x', 'https://learn.microsoft.com.evil.com/x', 'https://exemplo.com', 'file:///C:/Windows/notepad.exe', 42]) {
    await assert.rejects(() => call('app:open-doc', bad), /não permitido/, String(bad));
  }
});

test('desinstalação completa só existe na versão instalada', async () => {
  await assert.rejects(() => call('app:uninstall'), /versão instalada/);
  const info = await call('app:info');
  assert.equal(info.version, '0.2.0-test');
  assert.equal(info.packaged, false);
});

test('benchmark de CPU: valida o modo, mede em um e vários núcleos e pode ser cancelado', async () => {
  await assert.rejects(() => call('bench:cpu', { mode: 'estresse' }), /inválido/);
  const single = await call('bench:cpu', { mode: 'single', ms: 200 });
  assert.equal(single.threads, 1);
  assert.ok(single.mopsPerSec > 1, `taxa implausível: ${single.mopsPerSec}`);
  const multi = await call('bench:cpu', { mode: 'multi', ms: 200 });
  assert.ok(multi.threads >= 1 && multi.mopsPerSec > 1);
  const pending = call('bench:cpu', { mode: 'single', ms: 3000 });
  await new Promise((resolve) => { setTimeout(resolve, 150); });
  await assert.rejects(() => call('bench:cpu', { mode: 'single', ms: 200 }), /em andamento/);
  await call('bench:cancel');
  await assert.rejects(() => pending, /cancelado/);
  assert.deepEqual(await call('system:power-source'), { onBattery: false });
});

test('benchmark local de memória e disco valida os modos, mede e limpa o arquivo temporário', async () => {
  await assert.rejects(() => call('bench:local', { mode: 'network' }), /inválido/);
  const memory = await call('bench:local', { mode: 'memory', ms: 200 });
  assert.equal(memory.mode, 'memory');
  assert.ok(memory.detail.readsPerUs > 0);
  const disk = await call('bench:local', { mode: 'disk', ms: 200 });
  assert.equal(disk.mode, 'disk');
  assert.ok(disk.detail.samples > 0);
  assert.deepEqual(fs.readdirSync(path.join(userData, 'lab')).filter((name) => /^disk-probe-.*\.bin$/.test(name)), []);
  const pending = call('bench:local', { mode: 'disk', ms: 2000 });
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  await call('bench:cancel');
  await assert.rejects(() => pending, /cancelado/);
  assert.deepEqual(fs.readdirSync(path.join(userData, 'lab')).filter((name) => /^disk-probe-.*\.bin$/.test(name)), []);
});

test('sessão: amostra do sistema por núcleo, sonda e FPS têm retorno seguro fora do Windows', async () => {
  const first = await call('session:sample');
  assert.equal(first.cpu, null, 'a primeira leitura só marca o ponto de partida');
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  const second = await call('session:sample');
  assert.ok(Number.isFinite(second.cpu) && second.cpu >= 0 && second.cpu <= 100);
  assert.ok(second.maxCore >= second.cpu - 1e-9);
  assert.ok(second.mem > 0 && second.mem < 100);
  assert.equal(second.appMemMB, 50);
  assert.equal((await call('session:probe-start')).ok, true, 'no Linux a sonda roda em Node');
  assert.equal((await call('session:probe-stop')).ok, true);
  const fps = await call('fps:status');
  assert.equal(fps.source, 'mangohud');
  assert.match(fps.launchOption, /^MANGOHUD_CONFIG="output_folder=.*mangohud,autostart_log=1,log_interval=0" mangohud %command%$/);
  await assert.rejects(() => call('fps:choose'), /MangoHud/);
  assert.equal((await call('fps:start', { pid: 1234 })).ok, true);
  assert.equal((await call('fps:stop')).frames, 0);
});

test.after(() => {
  // Fecha como o app de verdade: o before-quit fecha a memória do Cortex e o will-quit, a fila de envio (envio.db).
  // No Windows um arquivo aberto não pode ser apagado, e a limpeza abaixo derruba a montagem do instalador.
  for (const evento of ['before-quit', 'will-quit']) {
    for (const fn of appEvents[evento] || []) { try { fn({ preventDefault() {} }); } catch { /* o resto ainda fecha */ } }
  }
  const presos = bancosAbertosEm(sandbox);
  fs.rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  assert.deepEqual(presos, [], 'o app saiu deixando banco aberto');
});

/**
 * Bancos SQLite que este processo ainda segura na pasta. Só o Linux conta (/proc), e assim o erro do Windows aparece aqui.
 * Um arquivo comum no meio da gravação não entra: ele fecha sozinho e o rmSync tenta de novo.
 */
function bancosAbertosEm(pasta) {
  let ids = [];
  try { ids = fs.readdirSync('/proc/self/fd'); } catch { return []; }
  return ids.map((id) => { try { return fs.readlinkSync(`/proc/self/fd/${id}`); } catch { return ''; } }).filter((alvo) => alvo.startsWith(pasta) && /\.db(-wal|-shm)?$/.test(alvo));
}

test('0.5.0: canais novos de laboratório, biblioteca, conta, acesso ao FPS e preferências', async () => {
  for (const channel of ['lab:status', 'lab:preflight', 'lab:run', 'lab:cancel', 'lab:recover', 'games:scan', 'games:list', 'games:launch', 'games:set-cover', 'games:add', 'account:get', 'account:sign-in', 'account:sign-out', 'account:import-config', 'fps:access', 'fps:service-grant', 'fps:grant', 'fps:revoke', 'settings:get', 'settings:set', 'system:facts', 'watch:current']) {
    assert.ok(handlers.has(channel), `faltou ${channel}`);
  }
  const status = await call('lab:status');
  assert.equal(status.running, false);
  assert.deepEqual(status.space.map((knob) => knob.id), ['ppd', 'gamemode', 'cpulinux', 'agendadordisco', 'mglru', 'pagecluster', 'zramtipo'], 'os ajustes do laboratório no Linux');
  const pre = await call('lab:preflight');
  assert.equal(pre.platform, 'linux');
  const run = await call('lab:run', { consent: { acknowledged: true, phrase: 'ENTENDO O RISCO' } });
  assert.equal(run.status, 'aborted', 'sem power-profiles-daemon e sem sensor, não roda');
  assert.ok(['sem-temperatura', 'sem-ajustes', 'bateria', 'quente', 'ocupado'].includes(run.guard), run.guard);
  assert.deepEqual(await call('games:scan'), []);
  const account = await call('account:get');
  assert.equal(account.configured, false);
  assert.equal(account.profile, null);
  await assert.rejects(call('account:sign-in'), /não foi configurado/);
  const settings = await call('settings:set', { tray: false, autoSession: false, bogus: true, openAtLogin: 'sim' });
  assert.equal(settings.openAtLogin, false);
  assert.equal('bogus' in settings, false);
  assert.equal((await call('fps:access')).ready, true, 'no Linux o MangoHud não precisa de grupo');
  await assert.rejects(call('bench:cpu', { mode: 'turbo' }), /inválido/);
  await assert.rejects(call('system:open-settings', 'graphics'), /Windows/);
});

test('0.6.0: conexões, capas oficiais e leveza', async () => {
  for (const channel of ['connections:get', 'steam:connect', 'steam:disconnect', 'steam:set-key', 'xbox:sign-in', 'xbox:sign-out', 'discord:set', 'presence:update', 'integrations:import', 'games:fetch-art', 'games:details', 'app:open-store-url', 'app:self-metrics', 'system:tier']) assert.ok(handlers.has(channel), `faltou ${channel}`);
  const view = await call('connections:get');
  assert.equal('nintendo' in view, false);
  assert.equal(view.xbox.configured, false);
  assert.equal(view.discord.configured, true, 'o app oficial do Discord vem embutido');
  await assert.rejects(call('xbox:sign-in'), /não foi configurada/);
  await assert.rejects(call('steam:connect', '76561198000000002'), /não entrou/);
  assert.ok(['fraco', 'medio', 'forte'].includes((await call('system:tier')).tier));
  assert.ok(Number.isFinite((await call('app:self-metrics')).memMB));
  assert.deepEqual(await call('presence:update', { kind: 'game', name: 'X' }), { ok: true });
  await assert.rejects(call('app:open-store-url', 'https://evil.example/x'), /não permitido/);
  await assert.rejects(call('games:details', 'steam-1'), /não encontrado/);
});

test('0.8.0: Raio-X e teste com reinício registrados e seguros fora do Windows', async () => {
  for (const channel of ['scan:run', 'scan:apply', 'reboot:status', 'reboot:start', 'reboot:continue', 'reboot:restart', 'reboot:abort-restart', 'reboot:cancel', 'reboot:ack']) {
    assert.ok(handlers.has(channel), `faltou ${channel}`);
  }
  const scan = await call('scan:run');
  assert.equal(scan.supported, false);
  assert.ok(scan.stats.catalog.options >= 280);
  await assert.rejects(call('scan:apply', [{ id: 'priosep', values: [38] }]), /Windows/);
  const status = await call('reboot:status');
  assert.equal(status.supported, false);
  assert.equal(status.state, null);
  await assert.rejects(call('reboot:start', { changes: [{ id: 'priosep', before: [2], after: [38] }] }), /Windows/);
  assert.equal((await call('reboot:continue')).supported, false);
});

test('registro de erros: canais, falha de ação vira aviso e a tela recebe o erro igual', async () => {
  for (const channel of ['log:list', 'log:export', 'log:clear', 'log:open-folder']) assert.ok(handlers.has(channel), `faltou ${channel}`);
  await call('log:clear');
  await assert.rejects(call('bench:cpu', { mode: 'turbo' }), /inválido/);
  const list = await call('log:list');
  const failure = list.groups.find((group) => group.source === 'ipc' && /inválido/.test(group.message));
  assert.ok(failure, 'a falha da ação foi registrada');
  assert.equal(failure.level, 'aviso');
  assert.match(failure.context, /bench:cpu/);
  assert.match(await call('log:export'), /Nexo Device Care/);
});

test('servidor do Nexo: canais registrados; sincronização e telemetria desligadas por padrão; relatórios de erro sempre ligados', async () => {
  for (const channel of ['cloud:status', 'cloud:set', 'cloud:connect', 'cloud:disconnect', 'cloud:delete-remote', 'cloud:push', 'cloud:devices', 'cloud:pull', 'cloud:forget', 'cloud:telemetry', 'cloud:send-errors', 'cloud:admin']) assert.ok(handlers.has(channel), `faltou ${channel}`);
  const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'server.json'), 'utf8')).url;
  assert.match(shipped, /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/, 'endereço do servidor só por HTTPS');
  const before = netCalls.length;
  const status = await call('cloud:status');
  assert.equal(status.configured, true);
  for (const key of ['sync', 'telemetry', 'connected', 'asked']) assert.equal(status[key], false, key);
  assert.equal(status.errors, true, 'relatórios de erro ligados por padrão');
  assert.deepEqual(await call('cloud:telemetry', { day: '2026-01-01', data: { usage: { views: { home: 1 } } } }), { skipped: true }, 'telemetria desligada não sai');
  assert.equal((await call('cloud:set', { errors: false })).errors, false, 'a pessoa desliga os relatórios de erro pela tela');
  assert.deepEqual(await call('cloud:send-errors'), { skipped: true }, 'desligados, nada sai');
  assert.equal((await call('cloud:set', { errors: true })).errors, true, 'e liga de novo');
  assert.equal((await call('cloud:set', { sync: true, extra: 'x' })).sync, false, 'sincronização só liga conectando');
  await assert.rejects(call('cloud:push', 'não é objeto'), /Nada para sincronizar/);
  assert.deepEqual(await call('cloud:push', { perfil: 'jogos' }), { skipped: true });
  await assert.rejects(call('cloud:devices'), /sincronização/);
  await assert.rejects(call('cloud:admin'), /sincronização/);
  assert.equal(netCalls.length, before, 'nenhum pedido ao servidor');
  // Os relatórios de erro vão para o endereço do servidor (um erro do servidor não derruba nada).
  const errorsResult = await call('cloud:send-errors').catch((error) => ({ failed: String(error?.message || error) }));
  assert.ok(!errorsResult?.skipped, `relatórios de erro não ficam parados: ${JSON.stringify(errorsResult)}`);
  // Ligada, a telemetria vai para o endereço do servidor (e um erro do servidor não derruba nada).
  await call('cloud:set', { telemetry: true });
  assert.deepEqual(await call('cloud:telemetry', { day: new Date().toISOString().slice(0, 10), data: { usage: { views: { home: 1 } } } }), { sent: true });
  assert.ok(fs.existsSync(path.join(userData, 'envio.db')), 'espera na fila, no disco');
  for (let i = 0; i < 150 && !(await call('cloud:status')).telemetryProblem; i += 1) await new Promise((resolve) => { setTimeout(resolve, 100); });
  assert.match((await call('cloud:status')).telemetryProblem?.message || '', /503/);
  assert.equal(netCalls.at(-1), `${shipped}/v1/ingest`);
  await call('cloud:set', { telemetry: false });
});

test('drivers com um clique: canais existem, só aceitam id e fora do Windows não fazem nada', async () => {
  for (const channel of ['drivers:download', 'drivers:cancel', 'drivers:install', 'drivers:downloads', 'drivers:show-file']) assert.ok(handlers.has(channel), `faltou ${channel}`);
  const before = netCalls.length;
  await assert.rejects(call('drivers:download', { url: 'https://evil.example/x.exe' }), /Cartão inválido/);
  await assert.rejects(call('drivers:download', 'x'.repeat(201)), /Cartão inválido/);
  assert.deepEqual(await call('drivers:download', 'video-NVIDIA GeForce RTX 4070'), { ok: false, note: 'Só no Windows.' });
  assert.deepEqual(await call('drivers:install', 'video-NVIDIA GeForce RTX 4070', { restorePoint: true }), { ok: false, note: 'Só no Windows.' });
  assert.deepEqual(await call('drivers:downloads'), []);
  assert.equal(netCalls.length, before, 'nenhuma ida à internet');
});

test('Cortex: cortex:export grava uma cópia que abre e tem as mesmas contagens; cancelar e o arquivo vivo são recusados', async () => {
  assert.ok(handlers.has('cortex:export'), 'faltou cortex:export');
  for (let i = 0; i < 100 && !(await call('cortex:stats')).ativo; i += 1) await new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.equal((await call('cortex:stats')).ativo, true, 'o Cortex abriu a memória');
  const { DatabaseSync } = require('node:sqlite');
  const live = path.join(userData, 'cortex', 'memoria.db');
  const out = path.join(sandbox, 'copia-cortex.db');
  let asked = null;
  electronStub.dialog.showSaveDialog = async (_win, options) => { asked = options; return { canceled: false, filePath: out }; };
  const result = await call('cortex:export');
  assert.deepEqual(result, { ok: true, file: out });
  assert.match(path.basename(asked.defaultPath), /^nexo-cortex-memoria-\d{4}-\d{2}-\d{2}\.db$/);
  const count = (file) => { const db = new DatabaseSync(file, { readOnly: true }); try { return db.prepare('SELECT COUNT(*) n FROM registros').get().n; } finally { db.close(); } };
  assert.equal(count(out), count(live), 'mesmas contagens de registros');
  electronStub.dialog.showSaveDialog = async () => ({ canceled: true });
  assert.deepEqual(await call('cortex:export'), { ok: false, cancelled: true });
  electronStub.dialog.showSaveDialog = async () => ({ canceled: false, filePath: live });
  const refused = await call('cortex:export');
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /memória viva|própria memória/);
  assert.ok(count(live) >= 0, 'a memória viva continua abrindo');
  electronStub.dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(sandbox, 'nao-existe', 'x.db') });
  const broken = await call('cortex:export');
  assert.equal(broken.ok, false);
  assert.equal(typeof broken.reason, 'string');
});
