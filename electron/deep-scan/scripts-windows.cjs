/*
 * Scripts do Windows (PowerShell): parte de electron/deep-scan.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */

const PS_HEAD = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function D($v) { if ($v -is [datetime]) { return $v.ToString('yyyy-MM-dd') }; return $null }
function DU($v) { if ($v -is [datetime]) { return $v.ToUniversalTime().ToString('yyyy-MM-dd') }; return $null }
function Link($id) {
  if (-not $id -or -not ([string]$id).StartsWith('PCI\')) { return $null }
  $r = @{}
  $pid2 = @{ '9' = 'CurrentSpeed'; '10' = 'CurrentWidth'; '11' = 'MaxSpeed'; '12' = 'MaxWidth' }
  foreach ($p in @(Get-PnpDeviceProperty -InstanceId $id)) {
    $k = [string]$p.KeyName
    if ($k -match 'PciDevice_(Current|Max)Link(Speed|Width)$') { $r[$Matches[1] + $Matches[2]] = [int]$p.Data }
    elseif ($k -match '^\{3ab22e31-8264-4b4e-9af5-a8d2d8e33e62\}\s+(9|10|11|12)$') { $r[$pid2[$Matches[1]]] = [int]$p.Data }
  }
  if ($r.Count -eq 0) { return $null }
  return @{ curSpeed = $r['CurrentSpeed']; maxSpeed = $r['MaxSpeed']; curWidth = $r['CurrentWidth']; maxWidth = $r['MaxWidth'] }
}
`;

const INVENTORY_SCRIPT = PS_HEAD + String.raw`
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class NexoDisp {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DISPLAY_DEVICE { public int cb; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString; public int StateFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName; public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra; public int dmFields;
    public int dmPositionX; public int dmPositionY; public int dmDisplayOrientation; public int dmDisplayFixedOutput;
    public short dmColor; public short dmDuplex; public short dmYResolution; public short dmTTOption; public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName; public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight; public int dmDisplayFlags; public int dmDisplayFrequency;
    public int dmICMMethod; public int dmICMIntent; public int dmMediaType; public int dmDitherType; public int dmReserved1; public int dmReserved2; public int dmPanningWidth; public int dmPanningHeight;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool EnumDisplayDevices(string device, uint index, ref DISPLAY_DEVICE info, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE info);
  public static List<string[]> List() {
    var result = new List<string[]>();
    for (uint i = 0; i < 16; i++) {
      var d = new DISPLAY_DEVICE(); d.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
      if (!EnumDisplayDevices(null, i, ref d, 0)) break;
      if ((d.StateFlags & 1) == 0) continue;
      var mon = new DISPLAY_DEVICE(); mon.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
      string monId = "";
      if (EnumDisplayDevices(d.DeviceName, 0, ref mon, 0)) monId = mon.DeviceID ?? "";
      var cur = new DEVMODE(); cur.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
      if (!EnumDisplaySettings(d.DeviceName, -1, ref cur)) continue;
      int maxHz = 0, maxW = 0, maxH = 0;
      for (int m = 0; m < 4000; m++) {
        var dm = new DEVMODE(); dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
        if (!EnumDisplaySettings(d.DeviceName, m, ref dm)) break;
        if (dm.dmPelsWidth == cur.dmPelsWidth && dm.dmPelsHeight == cur.dmPelsHeight && dm.dmDisplayFrequency > maxHz) maxHz = dm.dmDisplayFrequency;
        if ((long)dm.dmPelsWidth * dm.dmPelsHeight > (long)maxW * maxH) { maxW = dm.dmPelsWidth; maxH = dm.dmPelsHeight; }
      }
      result.Add(new string[] { d.DeviceString ?? "", monId, cur.dmPelsWidth.ToString(), cur.dmPelsHeight.ToString(), cur.dmDisplayFrequency.ToString(), maxHz.ToString(), maxW.ToString(), maxH.ToString(), ((d.StateFlags & 4) != 0) ? "1" : "0" });
    }
    return result;
  }
}
'@
$procs = @(Get-CimInstance Win32_Processor)
$p = $procs | Select-Object -First 1
$cpu = @{ name = [string]$p.Name; manufacturer = [string]$p.Manufacturer; cores = [int](($procs | Measure-Object NumberOfCores -Sum).Sum); threads = [int](($procs | Measure-Object NumberOfLogicalProcessors -Sum).Sum); baseMHz = [int]$p.MaxClockSpeed; l3KB = [int]$p.L3CacheSize; socket = [string]$p.SocketDesignation }
$b = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$bi = Get-CimInstance Win32_BIOS | Select-Object -First 1
$cs = Get-CimInstance Win32_ComputerSystem
$en = Get-CimInstance Win32_SystemEnclosure | Select-Object -First 1
$mods = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { @{ capacity = [double]$_.Capacity; speed = [int]$_.Speed; configured = [int]$_.ConfiguredClockSpeed; manufacturer = ([string]$_.Manufacturer).Trim(); part = ([string]$_.PartNumber).Trim(); type = [int]$_.SMBIOSMemoryType; formFactor = [int]$_.FormFactor; locator = [string]$_.DeviceLocator; bank = [string]$_.BankLabel } })
$arr = @(Get-CimInstance Win32_PhysicalMemoryArray | Where-Object { $_.Use -eq 3 })
$vram = @{}
foreach ($k in @(Get-ChildItem -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}')) {
  try {
    $props = Get-ItemProperty -LiteralPath $k.PSPath
    $q = $props.'HardwareInformation.qwMemorySize'
    if ($q -is [byte[]]) { $q = [BitConverter]::ToUInt64($q, 0) }
    if (-not $q) { $q = $props.'HardwareInformation.MemorySize'; if ($q -is [byte[]]) { $q = [BitConverter]::ToUInt32($q, 0) } }
    $mid = ([string]$props.MatchingDeviceId).ToUpper()
    if ($q -and $mid) { $vram[$mid] = [double]$q }
  } catch {}
}
$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object {
  $pnp = [string]$_.PNPDeviceID
  $ven = $null; $dev = $null
  if ($pnp -match 'VEN_([0-9A-Fa-f]{4})') { $ven = $Matches[1] }
  if ($pnp -match 'DEV_([0-9A-Fa-f]{4})') { $dev = $Matches[1] }
  $mem = $null
  foreach ($key in $vram.Keys) { if ($pnp.ToUpper().StartsWith($key)) { $mem = $vram[$key] } }
  if (-not $mem -and $_.AdapterRAM) { try { $mem = [double][uint32]$_.AdapterRAM } catch {} }
  @{ name = [string]$_.Name; vendorId = $ven; deviceId = $dev; driverVersion = [string]$_.DriverVersion; driverDate = (DU $_.DriverDate); vramBytes = $mem; link = (Link $pnp); problem = [int]$_.ConfigManagerErrorCode }
})
$nvme = @(Get-CimInstance Win32_PnPEntity -Filter "PNPClass='SCSIAdapter'" | Where-Object { ([string]$_.PNPDeviceID).StartsWith('PCI\') -and ([string]$_.Name -match 'NVM|NVMe') } | ForEach-Object { @{ name = [string]$_.Name; link = (Link ([string]$_.PNPDeviceID)) } })
$monName = @{}
foreach ($m in @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID)) {
  if ([string]$m.InstanceName -match '^DISPLAY\\([^\\]+)\\') { $monName[$Matches[1].ToUpper()] = -join (@($m.UserFriendlyName) | Where-Object { $_ -gt 0 } | ForEach-Object { [char]$_ }) }
}
$monOut = @{}
foreach ($c in @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorConnectionParams)) {
  if ([string]$c.InstanceName -match '^DISPLAY\\([^\\]+)\\') { $monOut[$Matches[1].ToUpper()] = [int64]$c.VideoOutputTechnology }
}
$displays = @()
try {
  foreach ($row in [NexoDisp]::List()) {
    $code = $null
    if ($row[1] -match '^MONITOR\\([^\\]+)\\') { $code = $Matches[1].ToUpper() }
    $displays += @{ adapter = $row[0]; code = $code; name = $monName[$code]; output = $monOut[$code]; width = [int]$row[2]; height = [int]$row[3]; hz = [int]$row[4]; maxHz = [int]$row[5]; maxWidth = [int]$row[6]; maxHeight = [int]$row[7]; primary = ($row[8] -eq '1') }
  }
} catch {}
$sysNum = $null
try { $sysNum = [string](Get-Partition -DriveLetter ([string]$env:SystemDrive).Substring(0, 1) -ErrorAction Stop).DiskNumber } catch {}
$disks = @(Get-PhysicalDisk | ForEach-Object {
  $h = @{ n = [string]$_.DeviceId; model = [string]$_.FriendlyName; media = [string]$_.MediaType; bus = [string]$_.BusType; size = [double]$_.Size; health = [string]$_.HealthStatus; rpm = [double]$_.SpindleSpeed; system = ([string]$_.DeviceId -eq $sysNum) }
  try { $r = Get-StorageReliabilityCounter -PhysicalDisk $_ -ErrorAction Stop; $h.wear = $r.Wear; $h.tempC = $r.Temperature; $h.powerOnHours = $r.PowerOnHours; $h.readErrors = $r.ReadErrorsUncorrected } catch {}
  $h
})
$net = @(Get-NetAdapter -Physical | ForEach-Object { @{ name = [string]$_.Name; description = [string]$_.InterfaceDescription; up = ([string]$_.Status -eq 'Up'); linkMbps = [Math]::Round([double]$_.ReceiveLinkSpeed / 1000000); ndis = [int]$_.NdisPhysicalMedium } })
$wlan = ''
try { $wlan = (& "$env:SystemRoot\System32\netsh.exe" wlan show interfaces) -join [Environment]::NewLine } catch {}
$battery = $null
$bs = Get-CimInstance -Namespace root\wmi -ClassName BatteryStaticData | Select-Object -First 1
$bf = Get-CimInstance -Namespace root\wmi -ClassName BatteryFullChargedCapacity | Select-Object -First 1
if ($bs -and $bs.DesignedCapacity) { $battery = @{ designWh = [double]$bs.DesignedCapacity / 1000; fullWh = [double]$bf.FullChargedCapacity / 1000 } }
elseif (Get-CimInstance Win32_Battery) { $battery = @{ present = $true } }
$os = Get-CimInstance Win32_OperatingSystem
$out = @{
  cpu = $cpu
  board = @{ manufacturer = [string]$b.Manufacturer; product = [string]$b.Product; version = [string]$b.Version }
  bios = @{ vendor = [string]$bi.Manufacturer; version = [string]$bi.SMBIOSBIOSVersion; date = (D $bi.ReleaseDate) }
  system = @{ manufacturer = [string]$cs.Manufacturer; model = [string]$cs.Model; family = [string]$cs.SystemFamily; mobile = ([int]$cs.PCSystemType -eq 2); chassis = @($en.ChassisTypes | ForEach-Object { [int]$_ }) }
  memory = @{ modules = $mods; slots = [int](($arr | Measure-Object MemoryDevices -Sum).Sum); maxBytes = [double](($arr | Measure-Object MaxCapacityEx -Sum).Sum) * 1024 }
  gpus = $gpus; nvme = $nvme; displays = $displays; disks = $disks; network = $net; wlan = $wlan; battery = $battery
  os = @{ caption = [string]$os.Caption; build = [int]$os.BuildNumber; lastBoot = (D $os.LastBootUpTime); installDate = (D $os.InstallDate) }
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 6 -Compress))`;

const HEALTH_SCRIPT = PS_HEAD + String.raw`
$since = (Get-Date).AddDays(-30)
function Ev($log, $providers, $ids) {
  $all = @()
  foreach ($prov in $providers) {
    $f = @{ LogName = $log; ProviderName = $prov; StartTime = $since }
    if ($ids) { $f.Id = $ids }
    try { $all += @(Get-WinEvent -FilterHashtable $f -MaxEvents 300 -ErrorAction Stop) } catch {}
  }
  return @($all | Sort-Object TimeCreated -Descending)
}
function Sum($list) {
  if ($list.Count -eq 0) { return @{ count = 0 } }
  return @{ count = $list.Count; last = $list[0].TimeCreated.ToString('o'); first = $list[$list.Count - 1].TimeCreated.ToString('o') }
}
$bug = Ev 'System' @('Microsoft-Windows-WER-SystemErrorReporting', 'BugCheck') @(1001)
$kp = Ev 'System' @('Microsoft-Windows-Kernel-Power') @(41)
$whea = Ev 'System' @('Microsoft-Windows-WHEA-Logger') $null
$tdr = Ev 'System' @('Display') @(4101)
$disk = Ev 'System' @('disk') @(7, 51, 153)
$stor = Ev 'System' @('stornvme', 'storahci', 'iaStorAC', 'iaStorA', 'iaStorAVC', 'nvme') @(129)
$ntfs = Ev 'System' @('Ntfs') @(55)
$fw = Ev 'System' @('Microsoft-Windows-Kernel-Processor-Power') @(37)
$app = Ev 'Application' @('Application Error') @(1000)
$hang = Ev 'Application' @('Application Hang') @(1002)
$wu = Ev 'System' @('Microsoft-Windows-WindowsUpdateClient') @(20)
$res = Ev 'System' @('Microsoft-Windows-Resource-Exhaustion-Detector') @(2004)
$nvx = Ev 'System' @('nvlddmkm') @(13, 14, 153)
# Código de cada tela azul (o 1001 traz "0x0000001a (...)" na mensagem, em qualquer idioma) e, no desligamento
# inesperado (Kernel-Power 41), se houve tela azul, botão de ligar segurado (o PC travou) ou nada (queda de energia).
$bugCodes = @($bug | ForEach-Object { if ([string]$_.Message -match '\b0x[0-9a-fA-F]{8}\b') { $Matches[0].ToLower() } } | Group-Object | ForEach-Object { @{ code = [string]$_.Name; count = [int]$_.Count } })
$kpCodes = @()
$kpInfo = @{ bugcheck = 0; button = 0; sleep = 0; silent = 0 }
foreach ($e in $kp) {
  try {
    $x = [xml]$e.ToXml(); $d = @{}
    foreach ($n in @($x.Event.EventData.Data)) { $d[[string]$n.Name] = [string]$n.'#text' }
    [int64]$code = 0; [void][int64]::TryParse([string]$d['BugcheckCode'], [ref]$code)
    [int64]$button = 0; [void][int64]::TryParse([string]$d['PowerButtonTimestamp'], [ref]$button)
    if ($code -ne 0) { $kpInfo.bugcheck++; $kpCodes += ('0x{0:x8}' -f $code) }
    elseif ($button -ne 0 -or $d['LongPowerButtonPressDetected'] -eq 'true') { $kpInfo.button++ }
    elseif ([string]$d['SleepInProgress'] -notin @('', '0', 'false')) { $kpInfo.sleep++ }
    else { $kpInfo.silent++ }
  } catch {}
}
$kpCodes = @($kpCodes | Group-Object | ForEach-Object { @{ code = [string]$_.Name; count = [int]$_.Count } })
$crashes = @($app | ForEach-Object { [pscustomobject]@{ app = [string]$_.Properties[0].Value; module = [string]$_.Properties[3].Value } } | Group-Object app | Sort-Object Count -Descending | Select-Object -First 8 | ForEach-Object { @{ app = [string]$_.Name; count = [int]$_.Count; modules = @($_.Group | Group-Object module | Sort-Object Count -Descending | Select-Object -First 2 | ForEach-Object { [string]$_.Name }) } })
$hangs = @($hang | ForEach-Object { [pscustomobject]@{ app = [string]$_.Properties[0].Value } } | Group-Object app | Sort-Object Count -Descending | Select-Object -First 6 | ForEach-Object { @{ app = [string]$_.Name; count = [int]$_.Count } })
$wheaIds = @($whea | Group-Object Id | ForEach-Object { @{ id = [int]$_.Name; count = [int]$_.Count } })
$tdrDrivers = @($tdr | ForEach-Object { [pscustomobject]@{ d = [string]$_.Properties[0].Value } } | Group-Object d | ForEach-Object { @{ driver = [string]$_.Name; count = [int]$_.Count } })
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$pf = @(Get-CimInstance Win32_PageFileUsage | ForEach-Object { @{ drive = ([string]$_.Name).Substring(0, 1); allocMB = [int]$_.AllocatedBaseSize; usedMB = [int]$_.CurrentUsage; peakMB = [int]$_.PeakUsage } })
$plan = ''
try { $plan = (& "$env:SystemRoot\System32\powercfg.exe" /getactivescheme) -join ' ' } catch {}
$ov = Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes'
$bad = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.ConfigManagerErrorCode -and @(0, 22, 45) -notcontains [int]$_.ConfigManagerErrorCode } | Select-Object -First 12 | ForEach-Object { @{ name = [string]$_.Name; code = [int]$_.ConfigManagerErrorCode } })
$soft = @(Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' | ForEach-Object { [string]$_.DisplayName } | Where-Object { $_ -match '^(AMD Chipset Software|Intel\(R\) Chipset Device Software|AMD Software|NVIDIA Graphics Driver|NVIDIA App|NVIDIA GeForce Experience|Wallpaper Engine|MSI Afterburner|RivaTuner|Armoury Crate|iCUE|NZXT CAM|Razer Synapse|Logitech G HUB|SteelSeries GG|MSI Center|Nahimic)' } | Select-Object -Unique -First 20)
# Sem permissão para perguntar, o processo da compressão à vista já responde que ela está ligada.
$mc = $null
try { $mc = [bool](Get-MMAgent -ErrorAction Stop).MemoryCompression } catch { if (Get-Process -Name 'Memory Compression') { $mc = $true } }
$out = @{
  events = @{ bugcheck = (Sum $bug); unexpected = (Sum $kp); whea = (Sum $whea); wheaIds = $wheaIds; tdr = (Sum $tdr); tdrDrivers = $tdrDrivers; disk = (Sum $disk); storReset = (Sum $stor); ntfs = (Sum $ntfs); firmwareLimit = (Sum $fw); appCrash = (Sum $app); appHang = (Sum $hang); updateFail = (Sum $wu); lowMemory = (Sum $res); gpuErrors = (Sum $nvx) }
  bugCodes = $bugCodes; kpCodes = $kpCodes; powerLoss = $kpInfo
  crashes = $crashes; hangs = $hangs
  rebootPending = @{ servicing = (Test-Path -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending'); update = (Test-Path -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') }
  fastStartup = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' -Name HiberbootEnabled).HiberbootEnabled
  hibernate = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Power' -Name HibernateEnabled).HibernateEnabled
  lastBoot = $os.LastBootUpTime.ToString('o')
  memory = @{ totalKB = [double]$os.TotalVisibleMemorySize; freeKB = [double]$os.FreePhysicalMemory; virtualKB = [double]$os.TotalVirtualMemorySize; freeVirtualKB = [double]$os.FreeVirtualMemory }
  pagefile = @{ automatic = [bool]$cs.AutomaticManagedPagefile; files = $pf }
  compression = $mc; sysmain = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Services\SysMain' -Name Start).Start
  plan = $plan; overlayAc = [string]$ov.ActiveOverlayAcPowerScheme; overlayDc = [string]$ov.ActiveOverlayDcPowerScheme
  problemDevices = $bad
  vcacheService = [bool](Get-Service -Name 'amd3dvcache*')
  gameBar = [bool](Get-AppxPackage -Name 'Microsoft.XboxGamingOverlay')
  software = $soft
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))`;

/* Observação residente: NEXO_TICKS leituras com NEXO_WAIT_MS entre elas (conferidos aqui dentro). */
const OBSERVE_SCRIPT = PS_HEAD + String.raw`
$ticks = [int]$env:NEXO_TICKS; if ($ticks -lt 1 -or $ticks -gt 80) { $ticks = 12 }
$wait = [int]$env:NEXO_WAIT_MS; if ($wait -lt 500 -or $wait -gt 10000) { $wait = 3000 }
$cores = [Math]::Max(1, [Environment]::ProcessorCount)
$svc = @{}
foreach ($s in @(Get-CimInstance Win32_Service -Filter "State='Running'")) { $id = [string][int]$s.ProcessId; if ($id -ne '0') { if (-not $svc.ContainsKey($id)) { $svc[$id] = @() }; $svc[$id] += [string]$s.Name } }
$known = @{}
function Fresh() {
  $out = @{}
  foreach ($p in @(Get-Process)) {
    $k = [string]$p.Id
    if (-not $known.ContainsKey($k)) {
      $known[$k] = 1
      $path = $null; try { $path = $p.Path } catch {}
      $out[$k] = @{ name = [string]$p.ProcessName; path = $path; window = ($p.MainWindowHandle -ne [IntPtr]::Zero) }
    }
  }
  return $out
}
[Console]::Out.WriteLine((@{ kind = 'meta'; self = $PID; cores = $cores; services = $svc; procs = (Fresh) } | ConvertTo-Json -Depth 4 -Compress))
[Console]::Out.Flush()
for ($i = 0; $i -le $ticks; $i++) {
  try {
    $rows = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -gt 0 } | ForEach-Object { [pscustomobject]@{ pid = [int]$_.IDProcess; cpu = [Math]::Round([double]$_.PercentProcessorTime / $cores, 2); io = [double]$_.IODataBytesPersec; mem = [double]$_.WorkingSetPrivate } })
    $top = @($rows | Sort-Object cpu -Descending | Select-Object -First 25) + @($rows | Sort-Object io -Descending | Select-Object -First 12) + @($rows | Sort-Object mem -Descending | Select-Object -First 8)
    $gpu = @()
    $motores = @()
    try {
      $by = @{}
      $usoDe = @{}
      foreach ($e in @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop | Where-Object { $_.UtilizationPercentage -gt 0 })) {
        if ($e.Name -match 'pid_(\d+)_(.*)_engtype_(.+)$') {
          $k = [int]$Matches[1]; $type = [string]$Matches[3]; $motor = [string]$Matches[2]
          if (-not $usoDe.ContainsKey($motor)) { $usoDe[$motor] = @{ tipo = $type; uso = 0.0; donos = @() } }
          $usoDe[$motor].uso += [double]$e.UtilizationPercentage
          $usoDe[$motor].donos += @{ pid = $k; uso = [double]$e.UtilizationPercentage }
          if (-not $by.ContainsKey($k)) { $by[$k] = @{} }
          if (-not $by[$k].ContainsKey($type)) { $by[$k][$type] = 0.0 }
          $by[$k][$type] += [double]$e.UtilizationPercentage
        }
      }
      foreach ($m in $usoDe.Keys) { if ($usoDe[$m].uso -ge 20) { $motores += @{ id = $m; tipo = $usoDe[$m].tipo; uso = $usoDe[$m].uso; donos = @($usoDe[$m].donos | Sort-Object { $_.uso } -Descending | Select-Object -First 8) } } }
      foreach ($k in $by.Keys) {
        $best = 0.0; $bestType = ''; $d3 = 0.0
        foreach ($t in $by[$k].Keys) { $v = $by[$k][$t]; if ($v -gt $best) { $best = $v; $bestType = $t }; if ($t -eq '3D') { $d3 = $v } }
        $gpu += @{ pid = $k; util = [Math]::Round([Math]::Min(100, $best), 1); engine = $bestType; d3 = [Math]::Round([Math]::Min(100, $d3), 1) }
      }
    } catch {}
    $pi = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'"
    $mm = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
    $dk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'"
    $sy = Get-CimInstance Win32_PerfFormattedData_PerfOS_System
    $line = @{
      kind = 'tick'; i = $i; t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); procs = $top; gpu = $gpu; motores = $motores; fresh = (Fresh)
      cpu = @{ total = [double]$pi.PercentProcessorTime; dpc = [double]$pi.PercentDPCTime; irq = [double]$pi.PercentInterruptTime; maxFreq = [double]$pi.PercentofMaximumFrequency; perf = [double]$pi.PercentProcessorPerformance; limit = [double]$pi.PercentPerformanceLimit; mhz = [double]$pi.ProcessorFrequency }
      mem = @{ availMB = [double]$mm.AvailableMBytes; hardFaults = [double]$mm.PagesInputPersec; commit = [double]$mm.CommittedBytes; limit = [double]$mm.CommitLimit }
      disk = @{ busy = [Math]::Max(0, 100 - [double]$dk.PercentIdleTime); queue = [double]$dk.CurrentDiskQueueLength; bytes = [double]$dk.DiskBytesPersec }
      sys = @{ queue = [double]$sy.ProcessorQueueLength; switches = [double]$sy.ContextSwitchesPersec }
    }
    [Console]::Out.WriteLine(($line | ConvertTo-Json -Depth 4 -Compress))
  } catch { [Console]::Out.WriteLine('{"kind":"error"}') }
  [Console]::Out.Flush()
  if ($i -lt $ticks) { Start-Sleep -Milliseconds $wait }
}
[Console]::Out.WriteLine('{"kind":"end"}')`;

/* Durante o teste de carga: desempenho de cada núcleo (% do nominal) e limites do firmware, uma vez por segundo. */
const LOAD_SCRIPT = PS_HEAD + String.raw`
$ticks = [int]$env:NEXO_TICKS; if ($ticks -lt 1 -or $ticks -gt 120) { $ticks = 15 }
for ($i = 0; $i -le $ticks; $i++) {
  try {
    $all = @(Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation)
    $tot = $all | Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1
    $cores = @($all | Where-Object { $_.Name -notmatch '_Total' } | ForEach-Object { @{ perf = [double]$_.PercentProcessorPerformance; busy = [double]$_.PercentProcessorTime } })
    $line = @{ kind = 'tick'; i = $i; t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); mhz = [double]$tot.ProcessorFrequency; perf = [double]$tot.PercentProcessorPerformance; maxFreq = [double]$tot.PercentofMaximumFrequency; limit = [double]$tot.PercentPerformanceLimit; flags = [double]$tot.PerformanceLimitFlags; busy = [double]$tot.PercentProcessorTime; cores = $cores }
    [Console]::Out.WriteLine(($line | ConvertTo-Json -Depth 3 -Compress))
  } catch { [Console]::Out.WriteLine('{"kind":"error"}') }
  [Console]::Out.Flush()
  if ($i -lt $ticks) { Start-Sleep -Milliseconds 1000 }
}
[Console]::Out.WriteLine('{"kind":"end"}')`;

/* Link PCIe das placas de vídeo de novo (com a placa acordada, a geração real aparece). */
const LINK_SCRIPT = PS_HEAD + String.raw`
$out = @(Get-CimInstance Win32_VideoController | ForEach-Object { @{ name = [string]$_.Name; link = (Link ([string]$_.PNPDeviceID)) } })
[Console]::Out.Write((ConvertTo-Json -InputObject $out -Depth 4 -Compress))`;

module.exports = { HEALTH_SCRIPT, INVENTORY_SCRIPT, LINK_SCRIPT, LOAD_SCRIPT, OBSERVE_SCRIPT, PS_HEAD };
