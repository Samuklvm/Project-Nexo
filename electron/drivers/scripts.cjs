/*
 * O que a página de Drivers lê do PC pelo PowerShell: os componentes dos jogos, a placa-mãe e os programas dos fabricantes.
 * Os drivers em si vêm do coletor (electron/drivers/pnp.cjs); ALL_DRIVERS_SCRIPT e a lista de aparelhos sem driver do
 * RUNTIMES_SCRIPT ficam só para quando ele não responde.
 */
'use strict';
const { PS_HEAD } = require('../deep-scan/scripts-windows.cjs');

/** Os aparelhos que o Windows não conseguiu ligar. */
const SEM_DRIVER = String.raw`$bad = @(Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode <> 0' | Select-Object -First 12 | ForEach-Object {
  $hw = [string](@($_.HardwareID)[0])
  $ids = ''
  if ($hw -match '(VEN|VID)_([0-9A-Fa-f]{4}).*?(DEV|PID)_([0-9A-Fa-f]{4})') { $ids = ($Matches[2] + ':' + $Matches[4]).ToUpper() }
  @{ name = [string]$_.Name; code = [int]$_.ConfigManagerErrorCode; cls = [string]$_.PNPClass; ids = $ids; hwids = @($_.HardwareID | Select-Object -First 6 | ForEach-Object { [string]$_ }) }
})
`;

const componentes = (semDriver) => PS_HEAD + String.raw`
$cs = Get-CimInstance Win32_ComputerSystem
$bb = Get-CimInstance Win32_BaseBoard
$csp = Get-CimInstance Win32_ComputerSystemProduct
$bios = Get-CimInstance Win32_BIOS
$os = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
function VC($arch) {
  foreach ($base in @('HKLM:\SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes', 'HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes')) {
    $k = Get-ItemProperty "$base\$arch"
    if ($k -and [int]$k.Installed -eq 1) { return [string]$k.Version }
  }
  return $null
}
# Runtimes, e os programas oficiais que atualizam drivers (assistente da Intel, G HUB, GG, Synapse, iCUE, AMD).
$un = @(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
  Where-Object { [string]$_.DisplayName -match 'Visual C\+\+ .*Redistributable|PhysX|Logitech G HUB|SteelSeries GG|Razer Synapse|iCUE|Driver & Support Assistant|AMD Software|AMD Chipset Software' } |
  Sort-Object { if ([string]$_.DisplayName -match 'Visual C\+\+') { 1 } else { 0 } } |
  ForEach-Object { @{ name = [string]$_.DisplayName; version = [string]$_.DisplayVersion } } | Select-Object -First 80)
# Programas instalados com ícone (DisplayIcon): o ícone de verdade de cada componente e de cada fabricante vem daqui.
$apps = @(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  Where-Object { $_.DisplayName -and $_.DisplayIcon } |
  ForEach-Object { @{ name = [string]$_.DisplayName; publisher = [string]$_.Publisher; icon = [string]$_.DisplayIcon } } | Select-Object -First 400)
$sys = "$env:SystemRoot\System32"
$wow = "$env:SystemRoot\SysWOW64"
$dx = @{ d3dx9 = [bool]((Test-Path "$sys\d3dx9_43.dll") -or (Test-Path "$wow\d3dx9_43.dll")); xinput13 = [bool]((Test-Path "$sys\xinput1_3.dll") -or (Test-Path "$wow\xinput1_3.dll")); x3daudio = [bool]((Test-Path "$sys\X3DAudio1_7.dll") -or (Test-Path "$wow\X3DAudio1_7.dll")) }
$ndp = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full'
$desk = @()
$pf86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
foreach ($root in @("$env:ProgramFiles\dotnet\shared\Microsoft.WindowsDesktop.App", "$pf86\dotnet\shared\Microsoft.WindowsDesktop.App")) {
  if (Test-Path $root) { $desk += @(Get-ChildItem $root -Directory | ForEach-Object { [string]$_.Name }) }
}
$vk = $null
$vkf = Get-Item "$sys\vulkan-1.dll"
if ($vkf) { $vk = [string]$vkf.VersionInfo.ProductVersion }
# A versão do Adrenalin fica na chave do driver de vídeo; as mais antigas também deixam em AMD\CN.
$amd = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' | Where-Object { $_.RadeonSoftwareVersion } | Select-Object -First 1
if (-not $amd) { $amd = Get-ItemProperty 'HKLM:\SOFTWARE\AMD\CN' }
` + semDriver + String.raw`$out = @{
  os = @{ build = [int]$os.CurrentBuild; name = [string]$os.ProductName; display = [string]$os.DisplayVersion }
  board = @{ maker = [string]$bb.Manufacturer; product = [string]$bb.Product; systemMaker = [string]$cs.Manufacturer; model = [string]$cs.Model; mobile = ([int]$cs.PCSystemType -eq 2); sku = [string]$cs.SystemSKUNumber; version = [string]$csp.Version; bios = [string]$bios.SMBIOSBIOSVersion }
  vc = @{ x64 = (VC 'X64'); x86 = (VC 'X86'); arm64 = (VC 'ARM64') }
  uninstall = $un
  dx = $dx
  netfx = [int]$ndp.Release
  desktop = $desk
  vulkan = $vk
  amd = [string]$amd.RadeonSoftwareVersion
  missing = $bad
  apps = $apps
  systemRoot = [string]$env:SystemRoot
  programFiles = [string]$env:ProgramFiles
}
[Console]::Out.Write((ConvertTo-Json -InputObject $out -Depth 4 -Compress))`;

const RUNTIMES_SCRIPT = componentes(SEM_DRIVER);
/** O mesmo, sem perguntar dos aparelhos ao Windows: o coletor já respondeu. */
const COMPONENTES_SCRIPT = componentes('$bad = @()\n');

/*
 * Todos os drivers numa leitura só (Win32_PnPSignedDriver é lento): as classes principais (como na verificação
 * completa), o resto dos dispositivos com driver de fabricante e quantos usam só o driver do próprio Windows.
 */
const ALL_DRIVERS_SCRIPT = PS_HEAD + String.raw`
$main = @('DISPLAY', 'NET', 'MEDIA', 'SYSTEM', 'HDC', 'SCSIADAPTER', 'BLUETOOTH')
$skip = @('PROCESSOR', 'VOLUME', 'VOLUMESNAPSHOT', 'LEGACYDRIVER', 'COMPUTER', 'SOFTWAREDEVICE', 'SOFTWARECOMPONENT', 'EXTENSION', 'PRINTQUEUE', 'AUDIOENDPOINT')
function Row($d) {
  $hw = [string](@($d.HardWareID)[0])
  $ids = ''
  if ($hw -match '(VEN|VID)_([0-9A-Fa-f]{4}).*?(DEV|PID)_([0-9A-Fa-f]{4})') { $ids = ($Matches[2] + ':' + $Matches[4]).ToUpper() }
  @{ name = [string]$d.DeviceName; cls = ([string]$d.DeviceClass).ToUpper(); provider = [string]$d.DriverProviderName; maker = [string]$d.Manufacturer; version = [string]$d.DriverVersion; date = (DU $d.DriverDate); ids = $ids; signed = [bool]$d.IsSigned; hwids = @(@($(if ($ent.ContainsKey([string]$d.DeviceID)) { $ent[[string]$d.DeviceID] } else { $d.HardWareID })) | Select-Object -First 6 | ForEach-Object { [string]$_ }); inf = [string]$d.InfName }
}
# Win32_PnPSignedDriver só traz o primeiro código de hardware; a lista inteira vem do Win32_PnPEntity (pelo DeviceID).
$ent = @{}
Get-CimInstance Win32_PnPEntity | ForEach-Object { if ($_.PNPDeviceID) { $ent[[string]$_.PNPDeviceID] = @($_.HardwareID) } }
$all = @(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName -and $_.DeviceClass })
$devices = @($all | Where-Object { $c = ([string]$_.DeviceClass).ToUpper(); $main -contains $c -and ($c -ne 'SYSTEM' -or [string]$_.DriverProviderName -notmatch '^Microsoft') } | Select-Object -First 220 | ForEach-Object { Row $_ })
$rest = @($all | Where-Object { $c = ([string]$_.DeviceClass).ToUpper(); $main -notcontains $c -and $skip -notcontains $c })
$others = @($rest | Where-Object { [string]$_.DriverProviderName -notmatch '^Microsoft' } | Select-Object -First 160 | ForEach-Object { Row $_ })
$genericAll = @($rest | Where-Object { [string]$_.DriverProviderName -match '^Microsoft' })
$generic = $genericAll.Count
# Os de driver da Microsoft não ganham cartão próprio, mas entram no casamento com os pacotes do fabricante do PC.
$genericDevices = @($genericAll | Select-Object -First 300 | ForEach-Object { Row $_ })
[Console]::Out.Write((ConvertTo-Json -InputObject @{ devices = $devices; others = $others; generic = $generic; genericDevices = $genericDevices } -Depth 4 -Compress))`;

module.exports = { ALL_DRIVERS_SCRIPT, COMPONENTES_SCRIPT, RUNTIMES_SCRIPT };
