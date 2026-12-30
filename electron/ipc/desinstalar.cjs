/*
 * Processo principal · desinstalar: o roteiro que remove o Nexo e o que ele criou (com aspas seguras no PowerShell).
 */
const { app } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { systemTool } = require('../system-path.cjs');
const { linuxPrivileged } = require('../elevate.cjs');
const { NA_LOJA } = require('../loja-microsoft.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const { AUTOSTART_FILE, IS_LINUX, labRecover, registerIpcHandler } = nx;

  // ---- Desinstalação completa ----
  // A lista de alvos abaixo precisa ficar alinhada com `customUnInstall` em installer/installer.nsh.
  const psQuote = (value) => `'${String(value).replace(/['\u2018\u2019\u201A\u201B]/g, (q) => q + q)}'`;

  /** Planos de energia criados pelo laboratório: volta ao Equilibrado se um deles estiver ativo e apaga todos. */
  const APAGAR_PLANOS = String.raw`$active = (powercfg /getactivescheme | Out-String)
foreach ($line in (powercfg /list)) { if ($line -match 'Nexo (Lab|.{1,3}Ajustado)' -and $line -match '([0-9a-fA-F]{8}-[0-9a-fA-F-]{27})') { $g = $Matches[1]; if ($active -match $g) { powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e | Out-Null }; powercfg /delete $g | Out-Null } }`;

  /** Versão da Microsoft Store: quem tira o programa é o Windows. O Nexo apaga o que é dele e abre a lista de aplicativos. */
  const buildStoreScript = ({ pid }) => String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Wait-Process -Id ${pid} -Timeout 60
Start-Sleep -Milliseconds 800
foreach ($d in @((Join-Path $env:APPDATA 'nexo-device-care'), (Join-Path $env:LOCALAPPDATA 'nexo-device-care'))) { Remove-Item -LiteralPath $d -Recurse -Force }
Remove-Item -LiteralPath 'HKCU:\Software\NexoDeviceCare' -Recurse -Force
Remove-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce' -Name 'NexoLabRecovery' -Force
${APAGAR_PLANOS}
Start-Process 'ms-settings:appsfeatures'
`;

  function buildRemovalScript({ installDir, uninstaller, pid }) {
    return String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Wait-Process -Id ${pid} -Timeout 60
Start-Sleep -Milliseconds 800
Get-Process -Name 'Nexo.SensorHost' | Stop-Process -Force
$dir = ${psQuote(installDir)}
$un = ${psQuote(uninstaller)}
$env:NEXO_PURGE = '1'
Remove-Item -LiteralPath 'Env:\NEXO_KEEP' -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $un) {
  $uninstallArgs = '"_?=' + $dir.Replace('"', '""') + '"'
  $uninstall = Start-Process -FilePath $un -ArgumentList $uninstallArgs -Wait -PassThru
  if ($uninstall.ExitCode -ne 0) { exit }
}
Remove-Item -LiteralPath $un -Force
if ($dir.Length -gt 15) { Remove-Item -LiteralPath $dir -Recurse -Force }

$roaming = $env:APPDATA; $local = $env:LOCALAPPDATA
$targets = @(
  (Join-Path $roaming 'nexo-device-care'), (Join-Path $roaming 'Nexo Device Care'),
  (Join-Path $local 'nexo-device-care'), (Join-Path $local 'nexo-device-care-updater'),
  (Join-Path $roaming 'Microsoft\Windows\Start Menu\Programs\Nexo Device Care'),
  (Join-Path $roaming 'Microsoft\Windows\Start Menu\Programs\Nexo Device Care.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Nexo Device Care.lnk')
)
foreach ($t in $targets) { Remove-Item -LiteralPath $t -Recurse -Force }
Get-ChildItem -LiteralPath (Join-Path $roaming 'Microsoft\Windows\Recent') -Filter 'Nexo*' | Remove-Item -Force
Remove-Item -LiteralPath 'HKCU:\Software\NexoDeviceCare' -Recurse -Force
Remove-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'NexoDeviceCare' -Force
Remove-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run' -Name 'NexoDeviceCare' -Force
Remove-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce' -Name 'NexoLabRecovery' -Force
${APAGAR_PLANOS}

# Caches do próprio Windows que guardam o caminho do programa
$caches = @(
  'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache',
  'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Compatibility Assistant\Store',
  'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers'
)
foreach ($k in $caches) {
  $item = Get-Item -LiteralPath $k
  if ($item) { foreach ($n in $item.GetValueNames()) { if ($n.StartsWith($dir, 'OrdinalIgnoreCase')) { Remove-ItemProperty -LiteralPath $k -Name $n -Force } } }
}
foreach ($guid in (Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist')) {
  $count = Join-Path $guid.PSPath 'Count'
  $key = Get-Item -LiteralPath $count
  if ($key) {
    foreach ($n in $key.GetValueNames()) {
      $decoded = -join ($n.ToCharArray() | ForEach-Object { if ($_ -cmatch '[a-z]') { [char]((([int][char]$_ - 97 + 13) % 26) + 97) } elseif ($_ -cmatch '[A-Z]') { [char]((([int][char]$_ - 65 + 13) % 26) + 65) } else { $_ } })
      if ($decoded -like '*Nexo Device Care*') { Remove-ItemProperty -LiteralPath $count -Name $n -Force }
    }
  }
}

$left = @()
foreach ($t in (@($dir) + $targets + @('HKCU:\Software\NexoDeviceCare'))) { if (Test-Path -LiteralPath $t) { $left += $t } }
Add-Type -AssemblyName PresentationFramework
if ($left.Count -eq 0) {
  [void][System.Windows.MessageBox]::Show('O Nexo Device Care foi removido por completo: programa, dados, atalhos e entradas do Registro.', 'Nexo Device Care')
} else {
  [void][System.Windows.MessageBox]::Show(('O Nexo foi removido, mas estes itens não puderam ser apagados:' + [Environment]::NewLine + ($left -join [Environment]::NewLine)), 'Nexo Device Care')
}
`;
  }

  registerIpcHandler('app:uninstall', async () => {
    if (IS_LINUX && app.isPackaged) {
      // Apaga dados, inicialização, a própria AppImage (se for o caso) ou remove o pacote .deb (pkexec pede a senha).
      const quote = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;
      const removePackage = !process.env.APPIMAGE && process.execPath.startsWith('/opt/') ? linuxPrivileged('remove-deb') : null;
      const script = [`while kill -0 ${process.pid} 2>/dev/null; do sleep 0.5; done`,
        `rm -rf ${quote(app.getPath('userData'))} ${quote(path.join(os.homedir(), '.cache', 'nexo-device-care'))} ${quote(path.join(os.homedir(), '.cache', 'nexo-device-care-updater'))} ${quote(AUTOSTART_FILE())}`,
        process.env.APPIMAGE ? `rm -f ${quote(process.env.APPIMAGE)}` : '',
        removePackage ? removePackage.map(quote).join(' ') : ''].filter(Boolean).join('; ');
      spawn(systemTool('sh'), ['-c', script], { detached: true, stdio: 'ignore' }).unref();
      await labRecover().catch(() => {});
      setTimeout(() => app.quit(), 400);
      return { ok: true };
    }
    if (process.platform !== 'win32' || !app.isPackaged) {
      throw new Error(t('desinstalar.desinstalacaoCompletaSoEstaDisponivel'));
    }
    await nx.dns.devolver().catch(() => {}); // o DNS da rede de volta
    await nx.inicioRapido.parar().catch(() => {}); // um teste no meio deixaria o valor dele no Registro
    const abrir = (script) => {
      spawn(systemTool('powershell.exe'), ['-NoLogo', '-NoProfile', '-WindowStyle', 'Hidden', '-Command', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      setTimeout(() => app.quit(), 400);
      return { ok: true };
    };
    if (NA_LOJA) { await labRecover().catch(() => {}); return abrir(buildStoreScript({ pid: process.pid })); }
    const installDir = path.dirname(process.execPath);
    const names = await fs.readdir(installDir);
    const uninstallerName = names.find((name) => /^Uninstall .*\.exe$/i.test(name));
    if (!uninstallerName) throw new Error(t('desinstalar.naoEncontreiDesinstaladorDestaInstalacao'));
    return abrir(buildRemovalScript({ installDir, uninstaller: path.join(installDir, uninstallerName), pid: process.pid }));
  });
};
