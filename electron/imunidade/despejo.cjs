/*
 * Leitor do despejo de memória e triagem: parte de electron/imunidade.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
const os = require('os');

const DAY = 86400000;
const MAX_DUMP_BYTES = 16 * 1024 * 1024;
const MAX_DUMPS = 12;

/* ======================================================================================================
 * Leitor do despejo de kernel (tela azul)
 * ==================================================================================================== */
const KERNEL_HI = 0xffff800000000000n;

/** Lista de drivers + pilha do despejo pequeno. Auto-calibra o passo das entradas e a posição de DllBase/SizeOfImage. */
function triageModules(buf, is64) {
  const T = is64 ? 0x2000 : 0x1000;
  if (buf.length < T + 0x50) return [];
  const u32 = (o) => (o >= 0 && o + 4 <= buf.length ? buf.readUInt32LE(o) : null);
  const stackOff = u32(T + 0x28); const stackSize = u32(T + 0x2c);
  const listOff = u32(T + 0x30); const count = u32(T + 0x34);
  const poolOff = u32(T + 0x38); const poolSize = u32(T + 0x3c);
  const inFile = (o, n = 1) => o !== null && o > 0 && o + n <= buf.length;
  if (!inFile(listOff) || !inFile(poolOff, poolSize) || !count || count > 1024 || !inFile(stackOff, stackSize) || stackSize > 1024 * 1024) return [];
  const nameAt = (o) => {
    if (!(o >= poolOff && o + 4 <= poolOff + poolSize)) return null;
    const len = buf.readUInt32LE(o);
    if (!len || len > 260 || o + 4 + len * 2 > buf.length) return null;
    const name = buf.toString('utf16le', o + 4, o + 4 + len * 2);
    return /^[\w.\- ]+\.(sys|dll|exe)$/i.test(name) ? name : null;
  };
  // Passo: o tamanho da entrada (ULONG nome + KLDR_DATA_TABLE_ENTRY), conferido em TODAS as entradas.
  let stride = null;
  for (let s = 0x60; s <= 0x180; s += 8) {
    if (!inFile(listOff, s * count)) break;
    let ok = true;
    for (let i = 0; i < count && ok; i++) ok = nameAt(buf.readUInt32LE(listOff + i * s)) !== null;
    if (ok) { stride = s; break; }
  }
  if (!stride) return [];
  const ptr = (o) => (is64 ? buf.readBigUInt64LE(o) : BigInt(buf.readUInt32LE(o)));
  const W = is64 ? 8 : 4;
  // DllBase: o campo que é endereço de kernel em todas as entradas, com SizeOfImage plausível 2 ou 1 campo depois.
  let baseAt = null; let sizeAt = null;
  for (let o = W; o + 3 * W <= stride && baseAt === null; o += W) {
    for (const gap of [2 * W, W]) {
      let ok = true;
      for (let i = 0; i < count && ok; i++) {
        const e = listOff + i * stride;
        const base = ptr(e + o);
        const size = buf.readUInt32LE(e + o + gap);
        ok = (is64 ? base >= KERNEL_HI : base >= 0x80000000n) && size >= 0x1000 && size <= 0x10000000;
      }
      if (ok) { baseAt = o; sizeAt = o + gap; break; }
    }
  }
  if (baseAt === null) return [];
  const mods = [];
  for (let i = 0; i < count; i++) {
    const e = listOff + i * stride;
    const base = ptr(e + baseAt);
    mods.push({ nome: nameAt(buf.readUInt32LE(e)), base, fim: base + BigInt(buf.readUInt32LE(e + sizeAt)), hits: 0 });
  }
  for (let o = stackOff; o + W <= stackOff + stackSize; o += W) {
    const v = ptr(o);
    const m = mods.find((x) => v >= x.base && v < x.fim);
    if (m) m.hits += 1;
  }
  return mods.filter((m) => m.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, 8).map((m) => ({ nome: m.nome, hits: m.hits }));
}
/**
 * buf: Buffer do arquivo .dmp. Devolve { bits, bugcheck, params, tipo, modulos: [{ nome, hits }] } ou null.
 * Formato: DUMP_HEADER64 ("PAGE" "DU64", código de parada em 0x38, parâmetros em 0x40..0x58, DumpType em 0xF98) e, no
 * despejo pequeno, o TRIAGE_DUMP em 0x2000 (offsets do arquivo: pilha em 0x28/0x2C, lista de drivers em 0x30/0x34,
 * área de nomes em 0x38/0x3C). 32 bits: DUMP_HEADER32 ("PAGEDUMP", código em 0x28, triage em 0x1000).
 */
function parseKernelDump(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x1000) return null;
  const sig = buf.toString('latin1', 0, 8);
  const is64 = sig === 'PAGEDU64';
  if (!is64 && sig !== 'PAGEDUMP') return null;
  const out = { bits: is64 ? 64 : 32, bugcheck: null, params: [], tipo: null, modulos: [] };
  if (is64) {
    out.bugcheck = buf.readUInt32LE(0x38);
    for (let i = 0; i < 4; i++) out.params.push('0x' + buf.readBigUInt64LE(0x40 + i * 8).toString(16));
    if (buf.length >= 0xf9c) out.tipo = buf.readUInt32LE(0xf98);
  } else {
    out.bugcheck = buf.readUInt32LE(0x28);
    for (let i = 0; i < 4; i++) out.params.push('0x' + buf.readUInt32LE(0x2c + i * 4).toString(16));
  }
  try { out.modulos = triageModules(buf, is64); } catch { out.modulos = []; }
  return out;
}

/* ======================================================================================================
 * Script do Windows (um JSON numa linha)
 * ==================================================================================================== */
const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Ms($d) { if ($d -is [datetime]) { return [int64](($d.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds) }; return $null }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class NexoNvme {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sa, uint c, uint f, IntPtr t);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inb, int inl, byte[] outb, int outl, out int ret, IntPtr ov);
  public static string Health(int disk) {
    using (SafeFileHandle h = CreateFile("\\\\.\\PhysicalDrive" + disk, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return "E" + Marshal.GetLastWin32Error();
      int last = 0;
      foreach (int prop in new int[] { 50, 49 }) {
        int len = 8 + 40 + 512; byte[] buf = new byte[len];
        BitConverter.GetBytes(prop).CopyTo(buf, 0);
        BitConverter.GetBytes(3).CopyTo(buf, 8);
        BitConverter.GetBytes(2).CopyTo(buf, 12);
        BitConverter.GetBytes(2).CopyTo(buf, 16);
        BitConverter.GetBytes(40).CopyTo(buf, 24);
        BitConverter.GetBytes(512).CopyTo(buf, 28);
        int ret;
        if (!DeviceIoControl(h, 0x2D1400, buf, len, buf, len, out ret, IntPtr.Zero)) { last = Marshal.GetLastWin32Error(); continue; }
        int off = BitConverter.ToInt32(buf, 8 + 16); int dl = BitConverter.ToInt32(buf, 8 + 20);
        if (off <= 0 || dl < 512 || 8 + off + 512 > len) { last = 0; continue; }
        return BitConverter.ToString(buf, 8 + off, 512).Replace("-", "");
      }
      return "E" + last;
    }
  }
}
'@
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
$admin = (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$nvme = @()
foreach ($d in @(Get-PhysicalDisk | Where-Object { [string]$_.BusType -eq 'NVMe' -or [int]$_.BusType -eq 17 } | Select-Object -First 6)) {
  $n = [int]$d.DeviceId
  $hex = $null; $err = $null
  if ($admin) { $r = [NexoNvme]::Health($n); if ($r.StartsWith('E')) { $err = $r.Substring(1) } else { $hex = $r } } else { $err = 'admin' }
  $w = $null
  if (-not $hex) {
    $c = $d | Get-StorageReliabilityCounter
    if ($c) { $w = @{ wear = $c.Wear; temp = $c.Temperature; poh = $c.PowerOnHours; readErr = $c.ReadErrorsUncorrected; writeErr = $c.WriteErrorsUncorrected } }
  }
  $nvme += @{ n = $n; model = [string]$d.FriendlyName; serial = ([string]$d.SerialNumber).Trim(); hex = $hex; err = $err; wmi = $w }
}
$since = (Get-Date).AddDays(-30)
$whea = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WHEA-Logger'; StartTime = $since } -MaxEvents 300 | ForEach-Object { @{ t = (Ms $_.TimeCreated); id = $_.Id } })
$tdr = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Display'; Id = 4101; StartTime = $since } -MaxEvents 100 | ForEach-Object { @{ t = (Ms $_.TimeCreated); d = [string]$_.Properties[0].Value } })
$fw37 = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-Processor-Power'; Id = 37; StartTime = (Get-Date).AddDays(-7) } -MaxEvents 500).Count
$drivers = @()
foreach ($d in @(Get-CimInstance Win32_SystemDriver -Filter "State='Running'" | Select-Object -First 300)) {
  $p = [string]$d.PathName
  $p = $p -replace '^\\\?\?\\', ''
  $p = $p -replace '^(?i)\\SystemRoot', $env:SystemRoot
  if ($p -match '^(?i)system32\\') { $p = Join-Path $env:SystemRoot $p }
  $s = 'NotFound'; $sig = $null
  if ($p -and (Test-Path -LiteralPath $p)) {
    $a = Get-AuthenticodeSignature -LiteralPath $p
    $s = [string]$a.Status
    if ($a.SignerCertificate) { $sig = $a.SignerCertificate.GetNameInfo('SimpleName', $false) }
  }
  $drivers += @{ n = [IO.Path]::GetFileName($p); s = $s; sig = $sig }
}
$dg = Get-CimInstance -Namespace root\Microsoft\Windows\DeviceGuard -ClassName Win32_DeviceGuard
$hvci = $null
if ($dg) { $hvci = @{ cfg = [bool](@($dg.SecurityServicesConfigured) -contains 2); run = [bool](@($dg.SecurityServicesRunning) -contains 2); mbec = [bool](@($dg.AvailableSecurityProperties) -contains 7) } }
$bl = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Config').VulnerableDriverBlocklistEnable
$pad = (Get-ItemProperty 'HKLM:\Software\Microsoft\Cryptography\Wintrust\Config').EnableCertPaddingCheck
$gpus = @(Get-CimInstance Win32_VideoController | Where-Object { [string]$_.AdapterCompatibility -notmatch 'Microsoft' } | ForEach-Object { @{ name = [string]$_.Name; ver = [string]$_.DriverVersion } })
$tasks = @()
foreach ($tp in @('\Microsoft\Windows\UpdateOrchestrator\', '\Microsoft\Windows\WindowsUpdate\', '\Microsoft\Windows\TaskScheduler\')) {
  foreach ($t in @(Get-ScheduledTask -TaskPath $tp | Where-Object { [string]$_.State -ne 'Disabled' })) {
    $i = $t | Get-ScheduledTaskInfo
    if ($i -and $i.NextRunTime -is [datetime] -and $i.NextRunTime -gt (Get-Date)) { $tasks += @{ n = [string]$t.TaskName; next = (Ms $i.NextRunTime) } }
  }
}
$reboot = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
$ti = [bool](Get-Process -Name TiWorker)
$wt = @((& powercfg /waketimers) | Where-Object { $_ -match '(Timer set by|Temporizador|Minuteur)' }).Count
$pause = [string](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings').PauseUpdatesExpiryTime
$free = $null
$sys = Get-CimInstance Win32_LogicalDisk -Filter ("DeviceID='" + $env:SystemDrive + "'")
if ($sys) { $free = [math]::Round($sys.FreeSpace / 1GB, 1) }
@{ admin = $admin; nvme = $nvme; whea = $whea; tdr = $tdr; fw37 = $fw37; drivers = $drivers; hvci = $hvci; blocklist = $bl; certPadding = $pad; gpus = $gpus; tasks = $tasks; reboot = $reboot; tiworker = $ti; waketimers = $wt; pause = $pause; freeGB = $free } | ConvertTo-Json -Compress -Depth 6
`;

/** Adiar o Windows Update por NEXO_HOURS horas (1 a 8), guardando os valores de antes (JSON na saída). */
const PAUSE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$h = [int]$env:NEXO_HOURS
if ($h -lt 1 -or $h -gt 8) { throw 'horas' }
$k = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
$names = @('PauseUpdatesStartTime','PauseUpdatesExpiryTime','PauseFeatureUpdatesStartTime','PauseFeatureUpdatesEndTime','PauseQualityUpdatesStartTime','PauseQualityUpdatesEndTime')
$before = @{}
$p = Get-ItemProperty $k
foreach ($n in $names) { $v = $p.$n; if ($null -ne $v) { $before[$n] = [string]$v } }
$now = (Get-Date).ToUniversalTime()
$s = $now.ToString('yyyy-MM-ddTHH:mm:ssZ'); $e = $now.AddHours($h).ToString('yyyy-MM-ddTHH:mm:ssZ')
foreach ($n in $names) { Set-ItemProperty -Path $k -Name $n -Value ($(if ($n -match 'Start') { $s } else { $e })) -Type String }
@{ ok = $true; before = $before; until = $e } | ConvertTo-Json -Compress
`;
/** Desfaz: volta cada valor ao de antes (o que não existia é apagado). Os valores vêm por NEXO_BEFORE (JSON conferido). */
const UNPAUSE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$k = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
$names = @('PauseUpdatesStartTime','PauseUpdatesExpiryTime','PauseFeatureUpdatesStartTime','PauseFeatureUpdatesEndTime','PauseQualityUpdatesStartTime','PauseQualityUpdatesEndTime')
$b = $env:NEXO_BEFORE | ConvertFrom-Json
foreach ($n in $names) {
  $v = $b.$n
  if ($null -ne $v -and ([string]$v) -match '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$') { Set-ItemProperty -Path $k -Name $n -Value ([string]$v) -Type String }
  else { Remove-ItemProperty -Path $k -Name $n -ErrorAction SilentlyContinue }
}
@{ ok = $true } | ConvertTo-Json -Compress
`;

module.exports = {
  DAY, MAX_DUMPS, MAX_DUMP_BYTES, PAUSE_SCRIPT, UNPAUSE_SCRIPT, WINDOWS_SCRIPT, parseKernelDump, triageModules
};
