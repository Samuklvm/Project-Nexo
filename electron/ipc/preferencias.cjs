/*
 * Processo principal · preferências: papel de parede, privacidade (o que compartilhar e a contagem), código do PC,
 * ajustes do app, bandeja, início com o sistema, serviço de sensores e o que o app pode acessar.
 */
const { app, Menu, Tray, Notification, nativeImage } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { createElevator, PAWNIO } = require('../elevate.cjs');
const { comBroker, createBroker, podeUsar } = require('../broker/broker-client.cjs');
const { createLeituras } = require('../broker/leituras.cjs');
const { createAjudante } = require('../broker/ajudante-linux.cjs');
const { createManutencao } = require('../broker/manutencao.cjs');
const { createModoSozinho } = require('../broker/modo-sozinho.cjs');
const { createSemAdmin, criarAviso, marcaEmArquivo } = require('../broker/sem-admin.cjs');
const { createSemJanela } = require('../broker/sem-janela.cjs');
const { systemTool } = require('../system-path.cjs');
const { createSensorService } = require('../sensor-service.cjs');
const { createCanal } = require('../sensor-canal.cjs');
const nodeNet = require('net');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

const { LANGUAGES } = require('../i18n-main.cjs');
const Flags = require('../runtime/flags-locais.cjs');
const { NA_LOJA, peloInstalador } = require('../loja-microsoft.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const {
    IS_LINUX, UTF8_PS, WALLPAPER_MAX_BYTES, createWindow, crumb, execFileAsync, fetchBytes, linux, registerIpcHandler,
    runCode, runPowerShellCode, sendToWindow, temperatureCache, travouAgora
  } = nx;

  // ---- Wallpaper personalizado: arquivo em userData em vez de base64 no localStorage ----
  const WALLPAPER_EXTENSIONS = ['webp', 'png', 'jpg'];
  const wallpaperFile = (extension) => path.join(app.getPath('userData'), `wallpaper.${extension}`);

  function detectImageExtension(bytes) {
    if (bytes.length > 12 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
    if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
    if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    return null;
  }

  async function currentWallpaperUrl() {
    for (const extension of WALLPAPER_EXTENSIONS) {
      try {
        const stats = await fs.stat(wallpaperFile(extension));
        return `${pathToFileURL(wallpaperFile(extension)).href}?v=${Math.round(stats.mtimeMs)}`;
      } catch { /* tenta a próxima extensão */ }
    }
    return null;
  }

  registerIpcHandler('wallpaper:get', async () => ({ url: await currentWallpaperUrl() }));

  registerIpcHandler('wallpaper:set', async (_event, data) => {
    const bytes = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
    if (!bytes.length || bytes.length > WALLPAPER_MAX_BYTES) throw new Error(t('ajustes.main.escolhaImagemAte12Mb'));
    const extension = detectImageExtension(bytes);
    if (!extension) throw new Error(t('biblioteca.main.useImagemPngJpegOu'));
    for (const other of WALLPAPER_EXTENSIONS) await fs.rm(wallpaperFile(other), { force: true });
    await fs.writeFile(wallpaperFile(extension), bytes);
    return { url: await currentWallpaperUrl() };
  });

  registerIpcHandler('wallpaper:reset', async () => {
    for (const extension of WALLPAPER_EXTENSIONS) await fs.rm(wallpaperFile(extension), { force: true });
    return { url: null };
  });

  // ---- Preferência de compartilhamento opcional (Registro do Windows, como no instalador) ----
  const PRIVACY_KEY = 'HKCU\\Software\\NexoDeviceCare\\Privacy';
  const PRIVACY_FILE = () => path.join(app.getPath('userData'), 'privacy.json');
  /** A caixa "Ajudar a melhorar o Nexo" do instalador (Windows) ou a escolha guardada (Linux). */
  async function readSharePreference() {
    if (IS_LINUX) { try { return { shareWithCreator: JSON.parse(await fs.readFile(PRIVACY_FILE(), 'utf8')).shareWithCreator === true }; } catch { return { shareWithCreator: false }; } }
    if (process.platform !== 'win32') return { shareWithCreator: false };
    try {
      const { stdout } = await execFileAsync(systemTool('reg'), ['query', PRIVACY_KEY, '/v', 'DeveloperTelemetryOptIn'], { windowsHide: true, timeout: 5000 });
      return { shareWithCreator: /0x1\b/i.test(stdout) };
    } catch { return { shareWithCreator: false }; }
  }
  /** Grava um campo do arquivo de privacidade (Linux) sem apagar os outros. */
  async function writePrivacyField(key, value) {
    let current = {};
    try { current = JSON.parse(await fs.readFile(PRIVACY_FILE(), 'utf8')) || {}; } catch { current = {}; }
    await fs.writeFile(PRIVACY_FILE(), JSON.stringify({ ...current, [key]: value }), 'utf8');
  }
  async function writeSharePreference(enabled) {
    if (IS_LINUX) { await writePrivacyField('shareWithCreator', Boolean(enabled)); return { shareWithCreator: Boolean(enabled) }; }
    if (process.platform !== 'win32') return { shareWithCreator: false };
    await execFileAsync(systemTool('reg'), ['add', PRIVACY_KEY, '/v', 'DeveloperTelemetryOptIn', '/t', 'REG_DWORD', '/d', enabled ? '1' : '0', '/f'], { windowsHide: true, timeout: 5000 });
    return { shareWithCreator: Boolean(enabled) };
  }
  /** A caixa "Contar esta instalação" do instalador (Windows: CountOptIn) ou a escolha guardada (Linux). null = nunca respondeu. */
  async function readCountPreference() {
    if (IS_LINUX) { try { const value = JSON.parse(await fs.readFile(PRIVACY_FILE(), 'utf8')).count; return typeof value === 'boolean' ? value : null; } catch { return null; } }
    if (process.platform !== 'win32') return null;
    try {
      const { stdout } = await execFileAsync(systemTool('reg'), ['query', PRIVACY_KEY, '/v', 'CountOptIn'], { windowsHide: true, timeout: 5000 });
      if (/0x0\b/i.test(stdout)) return false;
      if (/0x1\b/i.test(stdout)) return true;
      return null;
    } catch { return null; }
  }
  async function writeCountPreference(enabled) {
    if (IS_LINUX) { await writePrivacyField('count', Boolean(enabled)); return; }
    if (process.platform !== 'win32') return;
    await execFileAsync(systemTool('reg'), ['add', PRIVACY_KEY, '/v', 'CountOptIn', '/t', 'REG_DWORD', '/d', enabled ? '1' : '0', '/f'], { windowsHide: true, timeout: 5000 });
  }
  /**
   * Identificador do sistema para o código do PC (sai do computador só embaralhado: SHA-256 com o prefixo do Nexo).
   * Windows: MachineGuid (visão de 64 bits). Linux: machine-id. Sem ele, o app usa um código reserva aleatório.
   */
  async function machineId() {
    if (process.platform === 'win32') {
      try {
        const { stdout } = await execFileAsync(systemTool('reg'), ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { windowsHide: true, timeout: 5000 });
        const match = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{20,64})/.exec(stdout);
        return match ? match[1] : null;
      } catch { return null; }
    }
    for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      try { const id = (await fs.readFile(file, 'utf8')).trim(); if (/^[0-9a-f]{16,64}$/i.test(id)) return id; } catch { /* tenta o próximo */ }
    }
    return null;
  }
  registerIpcHandler('privacy:get', async () => readSharePreference());
  registerIpcHandler('privacy:set', async (_event, enabled) => writeSharePreference(enabled));

  // ---- Preferências do processo principal (bandeja, início com o Windows, observador, capas online) ----
  const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'nexo-settings.json');
  const SETTINGS_DEFAULTS = { autoSession: false, arrumarJogo: true, arrumarCriacao: true, limparEspera: false, dnsReserva: false, placaFria: false, nvidiaStudio: false, pedirGameMode: false, tray: false, openAtLogin: false, onlineCovers: false, uiLanguage: '', flags: {} };
  const settingOk = (key, value) => (key === 'flags' ? value && typeof value === 'object' && !Array.isArray(value) : key === 'uiLanguage' ? value === '' || LANGUAGES.includes(value) : key in SETTINGS_DEFAULTS && typeof value === 'boolean');
  nx.settings = { ...SETTINGS_DEFAULTS };
  nx.tray = null;
  const startHidden = process.argv.includes('--hidden');
  const shownOnce = new Set();
  function notifyOnce(key, title, body) {
    if (shownOnce.has(key) || !Notification.isSupported()) return;
    shownOnce.add(key);
    new Notification({ title, body, icon: path.join(APP_DIR, 'assets', 'icon.png') }).show();
  }
  async function loadSettings() {
    try { nx.settings = { ...SETTINGS_DEFAULTS, ...JSON.parse(await fs.readFile(SETTINGS_FILE(), 'utf8')) }; } catch { nx.settings = { ...SETTINGS_DEFAULTS }; }
    for (const key of Object.keys(nx.settings)) if (!settingOk(key, nx.settings[key])) delete nx.settings[key];
    nx.settings = { ...SETTINGS_DEFAULTS, ...nx.settings, flags: Flags.limpar(nx.settings.flags) };
  }
  function showWindow() {
    if (!nx.mainWindow) { createWindow(); return; }
    if (nx.mainWindow.isMinimized()) nx.mainWindow.restore();
    nx.mainWindow.show();
    nx.mainWindow.focus();
  }
  // "Travou agora!" (fase 4): um atalho do sistema todo, que funciona com o jogo na frente.
  const TRAVOU_ATALHO = 'Control+Alt+F11';
  function notifyTravou(r) {
    try {
      if (Notification.isSupported()) new Notification({ title: nx.tr('system.notify.travouTitle', null, 'Nexo: caixa-preta guardada'), body: r?.ok ? (r.sinais?.length ? nx.tr('system.notify.travouSignal', { signal: r.sinais[0].texto.slice(0, 120) }, 'Guardei os últimos 2 minutos: {signal}') : nx.tr('system.notify.travouSaved', null, 'Guardei os últimos 2 minutos. Veja em Cortex, Sessões.')) : r?.reason || nx.tr('system.notify.travouFailed', null, 'Não consegui guardar agora.'), silent: true }).show();
    } catch { /* sem notificação */ }
    sendToWindow('cortex:update', { incidente: r?.id ?? null, travouAgora: true });
  }
  function buildTrayMenu() {
    return Menu.buildFromTemplate([
      { label: nx.tr('system.tray.open', null, 'Abrir o Nexo'), click: showWindow },
      { label: nx.tr('system.tray.autoSession', null, 'Gravar sessões de jogo sozinho'), type: 'checkbox', checked: nx.settings.autoSession, click: (item) => applySettings({ autoSession: item.checked }) },
      { label: nx.tr('system.tray.travou', null, 'Travou agora! (guardar a caixa-preta)'), accelerator: TRAVOU_ATALHO, click: async () => { notifyTravou(await travouAgora()); } },
      { type: 'separator' },
      { label: nx.tr('system.tray.quit', null, 'Sair do Nexo'), click: () => { app.isQuitting = true; app.quit(); } }
    ]);
  }
  function applyTray() {
    if (nx.settings.tray && !nx.tray) {
      nx.tray = new Tray(nativeImage.createFromPath(path.join(APP_DIR, 'assets', 'icon.png')).resize({ width: 16, height: 16 }));
      nx.tray.setToolTip('Nexo Device Care');
      nx.tray.on('click', showWindow);
    }
    if (!nx.settings.tray && nx.tray) { nx.tray.destroy(); nx.tray = null; }
    nx.tray?.setContextMenu(buildTrayMenu());
  }
  async function applySettings(patch) {
    const { autoSession: gravava, arrumarJogo: arrumava, placaFria: esfriava, pedirGameMode: pedia } = nx.settings;
    for (const [key, value] of Object.entries(patch || {})) if (settingOk(key, value)) nx.settings[key] = key === 'flags' ? { ...nx.settings.flags, ...Flags.limpar(value) } : value;
    nx.flags?.aplicar(nx.settings.flags); // kill switch (item 28): vale na hora, sem reabrir o app
    await fs.writeFile(SETTINGS_FILE(), JSON.stringify(nx.settings), 'utf8');
    if (process.platform === 'win32' && peloInstalador(app)) app.setLoginItemSettings({ openAtLogin: nx.settings.openAtLogin, name: 'NexoDeviceCare', args: ['--hidden'] });
    if (IS_LINUX && app.isPackaged) await setLinuxAutostart(nx.settings.openAtLogin);
    applyTray();
    const jogo = nx.watcher.current();
    await nx.vigiarJogos({ recomecar: nx.settings.autoSession && !gravava });
    if (!nx.settings.arrumarJogo || !nx.settings.arrumarCriacao) nx.porTipo.parar();
    if (nx.settings.arrumarJogo !== arrumava) void nx.jogoAberto.conferir(jogo);
    if (nx.settings.pedirGameMode !== pedia) void nx.modoDeJogo.conferir(jogo);
    if (nx.settings.placaFria !== esfriava) void nx.ventoinhas.conferir(jogo);
    nx.dns.conferir(); // ligar já confere; desligar devolve o DNS da rede
    sendToWindow('settings:changed', { ...nx.settings });
    return { ...nx.settings, packaged: app.isPackaged, loja: NA_LOJA, platform: process.platform };
  }
  /** Linux: o Electron não cria entrada de inicialização; o Nexo grava o .desktop padrão do freedesktop. */
  const AUTOSTART_FILE = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'nexo-device-care.desktop');
  async function setLinuxAutostart(enabled) {
    if (!enabled) { await fs.rm(AUTOSTART_FILE(), { force: true }); return; }
    const exec = process.env.APPIMAGE || process.execPath;
    await fs.mkdir(path.dirname(AUTOSTART_FILE()), { recursive: true });
    await fs.writeFile(AUTOSTART_FILE(), `[Desktop Entry]\nType=Application\nName=Nexo Device Care\nExec="${exec.replace(/"/g, '')}" --hidden\nIcon=nexo-device-care\nX-GNOME-Autostart-enabled=true\nComment=Inicia o Nexo escondido na bandeja\n`, 'utf8');
  }
  registerIpcHandler('settings:get', async () => ({ ...nx.settings, packaged: app.isPackaged, loja: NA_LOJA, platform: process.platform }));
  registerIpcHandler('settings:set', async (_event, patch) => applySettings(patch));

  // ---- Elevação centralizada: o serviço do Nexo faz o que conhece; o resto (ou sem o serviço) pede a permissão (UAC) ----
  const { elevate: pedirUac, semJanela } = createSemJanela(createElevator({ runPowerShell: runPowerShellCode, fs, path, dir: path.join(app.getPath('userData'), 'elevate') }));
  const broker = podeUsar({ app }) && !NA_LOJA ? createBroker({ net: nodeNet, run: (file, args) => runCode(file, args, 5000) }) : null;
  const elevate = broker ? comBroker({ broker, elevate: pedirUac, registrar: (nota) => crumb('servico', nota) }) : pedirUac;
  const leituras = createLeituras({ broker });
  const manutencao = process.platform === 'linux' ? createAjudante() : createManutencao({ broker });
  const modoSozinho = createModoSozinho({ broker, elevate: pedirUac });
  const marca = marcaEmArquivo({ fs, file: path.join(app.getPath('userData'), 'medir-fps-liberado') });
  const servicoBasta = createSemAdmin({ broker, marca, registrar: (nota) => crumb('admin', nota) });

  // ---- Serviço de sensores (temperatura do processador com o driver PawnIO) ----
  const sensorService = process.platform === 'win32' && !NA_LOJA ? createSensorService({
    net: nodeNet, fs, path, crypto: require('crypto'), run: (file, args) => runCode(file, args, 8000), fetchBuffer: fetchBytes, elevate,
    userData: app.getPath('userData'), pawnio: PAWNIO,
    hostDir: app.isPackaged ? path.join(process.resourcesPath, 'sensor-host') : path.join(APP_DIR, 'sensor-host', 'publish'),
    canal: createCanal({ ligado: () => nx.flags?.valor('telemetry.canalBinario') !== false })
  }) : null;
  nx.serviceReadable = true;
  nx.serviceCheckedAt = 0;
  let sensorSetupRunning = false;
  const SENSOR_SETUP_FILE = () => path.join(app.getPath('userData'), 'sensor-setup.json');
  async function runSensorSetup(trigger) {
    if (!sensorService || sensorSetupRunning) return { ok: false, note: t('ajustes.main.indisponivel') };
    sensorSetupRunning = true;
    sendToWindow('sensors:setup', { phase: 'start', trigger });
    try {
      const result = await sensorService.install().catch((error) => ({ ok: false, note: error.message }));
      await fs.writeFile(SENSOR_SETUP_FILE(), JSON.stringify({ at: Date.now(), declined: Boolean(result.declined), ok: Boolean(result.ok) }), 'utf8').catch(() => {});
      if (result.ok) { nx.serviceReadable = true; nx.serviceCheckedAt = 0; temperatureCache.expiresAt = 0; }
      sendToWindow('sensors:setup', { phase: 'done', trigger, ...result });
      return result;
    } finally { sensorSetupRunning = false; }
  }
  /** Sempre ativo: na primeira abertura (e quando o serviço muda de versão) o Nexo instala o serviço; o Windows pede a permissão. */
  async function autoSensorSetup() {
    if (!sensorService || !app.isPackaged) return;
    // Sem administrador, instalar abre a janela do Windows: na bandeja, espera a pessoa abrir o Nexo.
    if (nx.nexoAdminCache !== true && !nx.mainWindow?.isVisible()) { nx.mainWindow?.once('show', () => { setTimeout(() => autoSensorSetup().catch(() => {}), 5000); }); return; }
    const state = await sensorService.status().catch(() => null);
    if (!state?.needsInstall) return;
    const last = JSON.parse(await fs.readFile(SENSOR_SETUP_FILE(), 'utf8').catch(() => '{}'));
    if (last.declined && Date.now() - (Number(last.at) || 0) < 3 * 86400e3) return;
    await runSensorSetup('auto');
  }
  registerIpcHandler('sensors:service-status', async () => (sensorService ? { supported: true, setupRunning: sensorSetupRunning, ...(await sensorService.status()) } : { supported: false }));
  registerIpcHandler('sensors:service-install', async () => runSensorSetup('manual'));

  // ---- Acesso ao FPS: grupo "Performance Log Users" (SID S-1-5-32-559), automático com a permissão da pessoa ----
  const ACCESS_SCRIPT = String.raw`$id=[Security.Principal.WindowsIdentity]::GetCurrent(); $pr=New-Object Security.Principal.WindowsPrincipal($id); $in=[bool](@($id.Groups | Where-Object { $_.Value -eq 'S-1-5-32-559' }).Count); $member=$false; try { $member=[bool](@(Get-LocalGroupMember -SID 'S-1-5-32-559' -ErrorAction Stop | Where-Object { $_.SID.Value -eq $id.User.Value }).Count) } catch {}; [pscustomobject]@{ sid=$id.User.Value; inToken=$in; member=$member; admin=$pr.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } | ConvertTo-Json -Compress`;
  async function readAccess() {
    if (IS_LINUX) return { platform: 'linux', inToken: true, member: false, admin: false, sid: null };
    if (process.platform !== 'win32') return { platform: process.platform, inToken: false, member: false, admin: false, sid: null };
    const result = await runPowerShellCode(ACCESS_SCRIPT, 15000);
    try { const parsed = JSON.parse(result.stdout); return { platform: 'win32', inToken: Boolean(parsed.inToken), member: Boolean(parsed.member) || Boolean(parsed.inToken), admin: Boolean(parsed.admin), sid: parsed.sid }; }
    catch { return { platform: 'win32', inToken: false, member: false, admin: false, sid: null }; }
  }
  const publicAccess = ({ sid, ...rest }) => ({ ...rest, ready: rest.inToken || rest.admin, needsRelogin: rest.member && !rest.inToken && !rest.admin });
  registerIpcHandler('fps:access', async () => publicAccess(await readAccess()));
  const avisoDeAcesso = criarAviso(marca);
  registerIpcHandler('fps:service-grant', async (_event, anotado) => avisoDeAcesso(anotado === true));
  for (const [channel, action] of [['fps:grant', 'add'], ['fps:revoke', 'remove']]) {
    registerIpcHandler(channel, async () => {
      const before = await readAccess();
      if (!before.sid) throw new Error(t('ajustes.main.naoConseguiIdentificarSeuUsuario'));
      const elevated = await elevate('perf-log-users', { action, sid: before.sid });
      const after = await readAccess();
      return { declined: elevated.declined, ok: Boolean(elevated.result?.ok), changed: Boolean(elevated.result?.changed), note: String(elevated.result?.note || '').slice(0, 200), access: publicAccess(after) };
    });
  }

  // ---- Fatos do sistema (somente leitura) para o Atlas de opções ----
  const FACTS_SCRIPT = UTF8_PS + String.raw`
$mem = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { [pscustomobject]@{ speed = [int]$_.Speed; configured = [int]$_.ConfiguredClockSpeed; capacity = [double]$_.Capacity } })
$disp = @(Get-CimInstance Win32_VideoController | ForEach-Object { [pscustomobject]@{ name = [string]$_.Name; current = [int]$_.CurrentRefreshRate; max = [int]$_.MaxRefreshRate } })
$hags = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers' -Name HwSchMode).HwSchMode
$gm = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\GameBar' -Name AutoGameModeEnabled).AutoGameModeEnabled
$cap = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR' -Name AppCaptureEnabled).AppCaptureEnabled
$hist = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR' -Name HistoricalCaptureEnabled).HistoricalCaptureEnabled
$dg = Get-CimInstance -Namespace root\Microsoft\Windows\DeviceGuard -ClassName Win32_DeviceGuard
$vbs = $null; $hvci = $null
if ($dg) { $vbs = [int]$dg.VirtualizationBasedSecurityStatus; $hvci = [bool](@($dg.SecurityServicesRunning) -contains 2) }
$fsk = 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem'
$trim = (Get-ItemProperty -LiteralPath $fsk -Name DisableDeleteNotification).DisableDeleteNotification
$mpo = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\Dwm' -Name OverlayTestMode).OverlayTestMode
$ovl = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers' -Name DisableOverlays).DisableOverlays
$ssd = @(Get-PhysicalDisk | Where-Object { [string]$_.MediaType -eq 'SSD' } | ForEach-Object { [string]$_.DeviceId })
$parts = @(Get-Partition | Where-Object { $ssd -contains [string]$_.DiskNumber } | ForEach-Object {
  $l = if ([int]$_.DriveLetter -gt 0) { [string]$_.DriveLetter } else { '' }
  $v = if ($l) { Get-Volume -DriveLetter $l } else { $null }
  [pscustomobject]@{ letra = $l; inicio = [double]$_.Offset; tamanho = if ($v) { [double]$v.Size } else { 0 }; livre = if ($v) { [double]$v.SizeRemaining } else { 0 } }
})
[pscustomobject]@{ memory = $mem; displays = $disp; hags = $hags; gameMode = $gm; capture = $cap; historical = $hist; vbs = $vbs; hvci = $hvci; build = [Environment]::OSVersion.Version.Build; mpo = $mpo; overlays = $ovl; semTrim = $trim; ssds = $parts } | ConvertTo-Json -Depth 4 -Compress`;
  async function readSystemFacts() {
    if (IS_LINUX) {
      const [profiles, mangohud, gamemode, governor] = await Promise.all([linux.powerProfiles(), linux.which('mangohud'), linux.which('gamemoded'), fs.readFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor', 'utf8').then((text) => text.trim()).catch(() => null)]);
      // Driver de vídeo em uso: a NVIDIA publica a versão; AMD e Intel vêm com o kernel (e o Mesa da distribuição).
      const nvidia = await fs.readFile('/sys/module/nvidia/version', 'utf8').then((text) => text.trim().slice(0, 20)).catch(() => null);
      const [modulo] = nvidia ? [] : (await Promise.all(['amdgpu', 'xe', 'i915', 'nouveau', 'radeon'].map((name) => fs.access(`/sys/module/${name}`).then(() => name).catch(() => null)))).filter(Boolean);
      return { platform: 'linux', gpuDriver: nvidia ? `NVIDIA ${nvidia}` : modulo || null, session: process.env.XDG_SESSION_TYPE || null, kernel: os.release(), powerProfile: profiles.find((profile) => profile.active)?.guid || null, ppd: profiles.length > 0, mangohud, gamemode, governor };
    }
    if (process.platform !== 'win32') return { platform: process.platform };
    const result = await runPowerShellCode(FACTS_SCRIPT, 20000);
    try { return { platform: 'win32', ...JSON.parse(result.stdout) }; } catch { return { platform: 'win32' }; }
  }
  registerIpcHandler('system:facts', readSystemFacts);
  Object.assign(nx, {
    AUTOSTART_FILE, TRAVOU_ATALHO, applySettings, applyTray, autoSensorSetup, broker, detectImageExtension, elevate,
    leituras, loadSettings, machineId, manutencao, modoSozinho, notifyOnce, notifyTravou, readCountPreference, readSharePreference, readSystemFacts,
    semJanela, sensorService, servicoBasta, showWindow, startHidden, writeCountPreference, writeSharePreference
  });
};
