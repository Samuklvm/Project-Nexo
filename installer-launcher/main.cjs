const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');

const PRODUCT = 'Nexo Device Care';   // igual ao productName do app principal
const EXPECTED_MB = 330;              // tamanho aproximado da pasta instalada: meça uma vez e ajuste
// O Nexo instala por máquina (perMachine no package.json): a pasta padrão é a de Arquivos de Programas, e o NSIS põe o
// app em "Nexo Device Care\App" (a pasta de cima guarda o serviço de sensores).
const PROGRAM_FILES = process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files';
const DEFAULT_DIR = path.join(PROGRAM_FILES, PRODUCT);

let win, installing = false, lastExe = null;
// Pasta escolhida na janela do Windows (pick-dir). A instalação só aceita ESTA ou a padrão: o que a tela manda é só
// um "use a escolhida", nunca um caminho que vá direto para a linha de comando do instalador.
let pickedDir = null;
const SYSTEM32 = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32');
const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** A pessoa disse "Não" no UAC (ERROR_CANCELLED). */
const UAC_CANCELLED = 1223;
// O Nexo-Setup é por máquina e pede administrador no manifesto: abrir direto (CreateProcess) falha com o erro 740 e o
// spawn devolvia -1 na hora. Ele abre pelo ShellExecute com "runas" (o UAC aparece uma vez); caminho e argumentos vão por
// variáveis de ambiente, nunca colados no texto do comando. Lê o Handle antes de esperar para o ExitCode não vir vazio.
const ELEVATED_RUN = [
  "$ErrorActionPreference = 'Stop'",
  'try { $p = Start-Process -FilePath $env:NEXO_SETUP -ArgumentList $env:NEXO_SETUP_ARGS -Verb RunAs -PassThru }',
  'catch { exit ' + UAC_CANCELLED + ' }',
  '$null = $p.Handle; $p.WaitForExit(); exit $p.ExitCode'
].join('\n');
function runElevated(setup, args) {
  return new Promise(res => {
    try {
      const c = spawn(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', ELEVATED_RUN], {
        windowsHide: true, stdio: 'ignore',
        env: { ...process.env, NEXO_SETUP: setup, NEXO_SETUP_ARGS: args.join(' ') }
      });
      c.on('error', () => res(-1));
      c.on('exit', x => res(x ?? -1));
    } catch {
      res(-1);
    }
  });
}
/** Onde ficou o executável: o padrão por máquina usa a subpasta App; uma pasta escolhida recebe o app direto. */
function installedExe(target) {
  const inApp = path.join(target, 'App', PRODUCT + '.exe');
  return fs.existsSync(inApp) ? inApp : path.join(target, PRODUCT + '.exe');
}
const APP_LANGUAGES = new Set(['en', 'pt-BR', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh-CN', 'ru']);
/** Pasta de instalação segura para ir no /D= do NSIS: absoluta, local (C:\…), sem aspas nem caracteres de controle. */
function safeInstallDir(dir) {
  if (typeof dir !== 'string' || dir.length < 4 || dir.length > 240) return null;
  const normal = path.win32.normalize(dir);
  if (!/^[A-Za-z]:\\/.test(normal) || /["%\r\n\t\0*?<>|]/.test(normal) || normal.includes('..')) return null;
  return normal;
}
if (!app.requestSingleInstanceLock()) app.quit();

const setupPath = () => path.join(app.isPackaged ? process.resourcesPath : __dirname, 'payload', 'Nexo-Setup.exe');

function createWindow() {
  win = new BrowserWindow({
    width: 920, height: 575, useContentSize: true, resizable: false, maximizable: false,
    frame: false, show: false, backgroundColor: '#060919', title: 'Nexo Device Care',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.on('close', e => { if (installing) e.preventDefault(); });   // não fecha no meio da instalação
  win.once('ready-to-show', () => win.show());
  void win.loadFile('index.html');
}
app.whenReady().then(createWindow).catch(() => app.quit()); // sem janela não há instalação: fecha em vez de ficar aberto à toa
app.on('window-all-closed', () => app.quit());

async function dirSize(dir) {
  let total = 0, entries = [];
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else if (e.isFile()) { try { total += (await fs.promises.stat(p)).size; } catch {} }
  }
  return total;
}

// O instalador (installer.nsh) lê esta chave no customInit; no modo silencioso as páginas não aparecem.
const setTelemetry = on => new Promise(r => { execFile(path.join(SYSTEM32, 'reg.exe'),
  ['add', 'HKCU\\Software\\NexoDeviceCare\\Privacy', '/v', 'DeveloperTelemetryOptIn', '/t', 'REG_DWORD', '/d', on ? '1' : '0', '/f'],
  () => r()); });

// Contagem de uso (ligada por padrão): o NSIS lê CountOptIn no customInit e manda o aviso (ou o "+1 desligou").
const setCount = on => new Promise(r => { execFile(path.join(SYSTEM32, 'reg.exe'),
  ['add', 'HKCU\\Software\\NexoDeviceCare\\Privacy', '/v', 'CountOptIn', '/t', 'REG_DWORD', '/d', on ? '1' : '0', '/f'],
  () => r()); });

// A escolha já gravada (Ajustes do app ou uma instalação anterior): só um 0 explícito desliga; sem a chave, ligada.
const readCount = () => new Promise(r => { execFile(path.join(SYSTEM32, 'reg.exe'),
  ['query', 'HKCU\\Software\\NexoDeviceCare\\Privacy', '/v', 'CountOptIn'],
  { windowsHide: true, timeout: 3000 }, (err, out) => r(err ? true : !/CountOptIn\s+REG_DWORD\s+0x0\b/i.test(String(out)))); });

const readInstallLanguage = () => new Promise(r => { execFile(path.join(SYSTEM32, 'reg.exe'),
  ['query', 'HKCU\\Software\\NexoDeviceCare', '/v', 'InterfaceLanguage'],
  { windowsHide: true, timeout: 3000 }, (_err, out) => {
    const match = String(out || '').match(/InterfaceLanguage\s+REG_SZ\s+([A-Za-z-]+)/i);
    r(APP_LANGUAGES.has(match?.[1]) ? match[1] : null);
  }); });
const setInstallLanguage = language => new Promise((resolve, reject) => {
  if (!APP_LANGUAGES.has(language)) { reject(new TypeError('Idioma do Nexo inválido.')); return; }
  execFile(path.join(SYSTEM32, 'reg.exe'),
    ['add', 'HKCU\\Software\\NexoDeviceCare', '/v', 'InterfaceLanguage', '/t', 'REG_SZ', '/d', language, '/f'],
    { windowsHide: true, timeout: 3000 }, error => error ? reject(new Error(`Não consegui salvar o idioma escolhido (${error.code || 'registro'}).`)) : resolve());
});

ipcMain.handle('info', async () => ({ defaultDir: DEFAULT_DIR, version: app.getVersion(), countOn: await readCount(), language: await readInstallLanguage() }));

ipcMain.handle('pick-dir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: path.dirname(DEFAULT_DIR) });
  if (r.canceled || !r.filePaths[0]) return null;
  const d = r.filePaths[0];
  const chosen = safeInstallDir(path.basename(d) === PRODUCT ? d : path.join(d, PRODUCT));
  if (!chosen) return null;
  pickedDir = chosen;
  return chosen;
});

ipcMain.handle('install', async (_e, input) => {
  const o = input && typeof input === 'object' ? input : {};
  if (!APP_LANGUAGES.has(o.language)) return { ok: false, code: 'Idioma do Nexo inválido.' };
  const setup = setupPath();
  if (!fs.existsSync(setup)) return { ok: false, code: 'setup ausente' };
  // Só a pasta que o próprio processo principal guardou (pick-dir); qualquer outro texto vindo da tela é ignorado.
  const custom = o.dir && pickedDir && o.dir === pickedDir ? pickedDir : null;
  const target = custom || DEFAULT_DIR;
  const lnk = path.join(app.getPath('desktop'), PRODUCT + '.lnk');
  const hadLnk = fs.existsSync(lnk);
  installing = true;
  let timer = null;
  let done = false;
  let code;
  // Qualquer falha no meio (o instalador não abrir, por exemplo) solta a trava de "instalando" e o relógio do progresso.
  try {
    await setInstallLanguage(o.language);
    await setTelemetry(o.telemetry === true); // só um "sim" explícito liga
    await setCount(o.count !== false); // ligada por padrão: só um "não" explícito desliga

    const args = ['/S'];
    if (custom) args.push('/D=' + custom);   // NSIS: /D= precisa ser o último argumento e sem aspas

    // O NSIS silencioso não informa progresso: estimamos pelo tamanho da pasta de destino.
    const t0 = Date.now();
    let pct = 0, busy = false;
    timer = setInterval(async () => {
      if (busy || done) return;
      busy = true;
      try {
        const bySize = Math.min(0.95, (await dirSize(target)) / (EXPECTED_MB * 1024 * 1024));
        const byTime = Math.min(0.12, (Date.now() - t0) / 90000);
        pct = Math.max(pct, bySize, byTime);
        if (!done && win && !win.isDestroyed()) {
          win.setProgressBar(pct);
          win.webContents.send('progress', Math.floor(pct * 100));
        }
      } finally {
        busy = false;
      }
    }, 600);

    code = await runElevated(setup, args);
  } finally {
    done = true;
    clearInterval(timer);
    installing = false;
    if (win && !win.isDestroyed()) win.setProgressBar(-1);
  }
  if (code === UAC_CANCELLED) return { ok: false, code: 'uac' };
  if (code !== 0) return { ok: false, code };

  if (!o.desktop && !hadLnk) fs.rmSync(lnk, { force: true });
  lastExe = installedExe(target); // pasta conferida acima + nome fixo do produto
  return { ok: true };
});

ipcMain.handle('open-app', () => {
  // Abre só o executável que esta instalação acabou de colocar (caminho montado aqui, sem nada vindo da tela).
  const exe = lastExe && [DEFAULT_DIR, pickedDir].filter(Boolean).some((dir) => [dir, path.join(dir, 'App')].includes(path.dirname(lastExe))) ? lastExe : null;
  if (exe && fs.existsSync(exe)) spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
  app.quit();
});
const LINKS = { privacy: 'https://github.com/Samuklvm/Project-Nexo/blob/main/PRIVACIDADE.md', repo: 'https://github.com/Samuklvm/Project-Nexo' };
ipcMain.handle('open-link', (_e, key) => { if (Object.hasOwn(LINKS, String(key))) return shell.openExternal(LINKS[key]); });
ipcMain.on('win', (_e, a) => { if (a === 'min') win.minimize(); else win.close(); });
