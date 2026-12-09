/*
 * Imunidade: a coleta (só leitura) e as duas ações com volta. A análise mora em src/cortex/imunidade.js (pura), que a
 * tela roda com o hábito do cérebro e os minutos do "o que limitou".
 *
 * Windows (o Nexo roda como administrador):
 *  - NVMe: registro de saúde lido direto do controlador (IOCTL_STORAGE_QUERY_PROPERTY, protocolo NVMe, página de log
 *    02h, 512 bytes). Controlador atrás do Intel RST (erro 1117, sem stornvme): cai para o WMI/CIM
 *    (Get-StorageReliabilityCounter).
 *  - Tela azul: os arquivos de %SystemRoot%\Minidump lidos aqui mesmo em Node (parseKernelDump). Despejo de kernel não
 *    é o formato MDMP do MiniDumpReadDumpStream (esse é para programas): o cabeçalho é o "PAGEDU64" e o código de
 *    parada fica nele. No despejo pequeno (triage), a lista de drivers e a pilha também: os endereços da pilha que
 *    caem dentro de um driver apontam o suspeito. O leitor se calibra (passo e posição dos campos conferidos em todos
 *    os drivers); se algo não fecha, fica só o código de parada.
 *  - Eventos de 30 dias: WHEA-Logger, Display 4101 (driver de vídeo que parou), Kernel-Processor-Power 37 (7 dias).
 *  - Drivers carregados: assinatura Authenticode (Get-AuthenticodeSignature), HVCI rodando (Win32_DeviceGuard), lista
 *    de bloqueio (VulnerableDriverBlocklistEnable), EnableCertPaddingCheck. Só o NOME do arquivo sai daqui.
 *  - Cache de shader: tamanho e quantidade de arquivos de cada pasta conhecida. Driver de vídeo: versão (a data em que o
 *    Nexo viu a versão mudar começa a carência).
 *  - Windows Update: próximas execuções das tarefas do UpdateOrchestrator, serviço trabalhando, reinício pendente,
 *    despertadores, adiamento atual.
 * Linux: /proc/sys/kernel/tainted e /sys/module/<m>/taint; nvme-cli (smart-log em JSON) quando existe; caches do Mesa,
 * da NVIDIA e da Steam.
 *
 * Ações (sempre a pedido da pessoa):
 *  - adiar(horas): adia o Windows Update por algumas horas (os mesmos valores que a tela de Configurações grava),
 *    guardando o que havia antes; desfazer() devolve. Nunca desliga o Windows Update.
 *  - limparShader(id): apaga só os ARQUIVOS de dentro de um cache (nunca a pasta raiz), e só se o oráculo deixar.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { streamScript } = require('./deep-scan.cjs');

const DAY = 86400000;
const MAX_DUMP_BYTES = 16 * 1024 * 1024;
const MAX_DUMPS = 12;

/* ======================================================================================================
 * Leitor do despejo de kernel (tela azul)
 * ==================================================================================================== */
const KERNEL_HI = 0xffff800000000000n;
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

/* ======================================================================================================
 * Saneamento (o que sai daqui para a tela)
 * ==================================================================================================== */
const num = (v, min = -Infinity, max = Infinity) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const text = (v, max = 80) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').slice(0, max) : null);
const list = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);
const fileName = (v) => { const t = text(String(v || '').split(/[\\/]/).pop(), 80); return t && /^[\w.\- ()]+$/.test(t) ? t : null; };

function parseWindows(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    admin: r.admin === true,
    nvme: list(r.nvme).slice(0, 6).map((d) => ({
      n: num(d.n, 0, 64), model: text(d.model, 60), serial: text(d.serial, 40),
      hex: typeof d.hex === 'string' && /^[0-9A-F]{1024}$/i.test(d.hex) ? d.hex : null, err: text(String(d.err ?? ''), 20) || null,
      wmi: d.wmi && typeof d.wmi === 'object' ? { wear: num(d.wmi.wear, 0, 255), temp: num(d.wmi.temp, 0, 150), poh: num(d.wmi.poh, 0, 1e7), readErr: num(d.wmi.readErr, 0, 1e9), writeErr: num(d.wmi.writeErr, 0, 1e9) } : null
    })),
    whea: list(r.whea).slice(0, 300).map((e) => ({ at: num(e.t, 0), id: num(e.id, 0, 100000) })).filter((e) => e.at),
    tdr: list(r.tdr).slice(0, 100).map((e) => ({ at: num(e.t, 0), driver: fileName(e.d) })).filter((e) => e.at),
    fw37: num(r.fw37, 0, 100000) || 0,
    drivers: list(r.drivers).slice(0, 300).map((d) => ({ nome: fileName(d.n), status: text(d.s, 30), assinante: text(d.sig, 80) })).filter((d) => d.nome),
    hvci: r.hvci && typeof r.hvci === 'object' ? { configured: r.hvci.cfg === true, running: r.hvci.run === true, emulado: r.hvci.run === true && r.hvci.mbec === false } : null,
    blocklist: r.blocklist === 1 || r.blocklist === '1' ? true : r.blocklist === 0 || r.blocklist === '0' ? false : null,
    certPadding: String(r.certPadding ?? '') === '1' ? true : null,
    gpus: list(r.gpus).slice(0, 4).map((g) => ({ name: text(g.name, 80), ver: text(g.ver, 40) })),
    tarefas: list(r.tasks).slice(0, 80).map((t) => ({ nome: text(t.n, 80), proxima: num(t.next, 0) })).filter((t) => t.proxima),
    servicing: { reinicioPendente: r.reboot === true, trabalhando: r.tiworker === true },
    waketimers: num(r.waketimers, 0, 100) || 0,
    pausadoAte: typeof r.pause === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(r.pause) ? Date.parse(r.pause) || null : null,
    discoLivreGB: num(r.freeGB, 0, 1e6)
  };
}

/* ======================================================================================================
 * Coletor
 * ==================================================================================================== */
function createImunidade({ platform = process.platform, userData, spawnFn, readDir = fs.promises.readdir, readFile = fs.promises.readFile, stat = fs.promises.stat, unlink = fs.promises.unlink, env = process.env, home = os.homedir(), now = Date.now, gameSessionsSince = () => null, gameRunning = () => false, run } = {}) {
  const statePath = userData ? path.join(userData, 'imunidade.json') : null;
  let state = { nvme: {}, driver: null, pausa: null };
  try { if (statePath) state = { ...state, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) }; } catch { /* primeira vez */ }
  const save = () => { try { if (statePath) fs.writeFileSync(statePath, JSON.stringify(state)); } catch { /* sem disco: só perde a história */ } };

  const runScript = run || ((script, envExtra = {}, timeoutMs = 150000) => new Promise((resolve) => {
    let line = '';
    const s = streamScript({ spawnFn, script, env: envExtra, timeoutMs, onLine: (l) => { if (l.trim().startsWith('{')) line = l; } });
    s.done.then(() => { try { resolve(JSON.parse(line)); } catch { resolve(null); } }).catch(() => resolve(null));
  }));

  /** Caches de shader conhecidos deste sistema (caminho completo fica aqui; a tela recebe id, nome, tamanho). */
  function shaderDirs() {
    if (platform === 'win32') {
      const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
      return [
        ['d3d', 'DirectX (D3DSCache)', path.join(local, 'D3DSCache')],
        ['nv-dx', 'NVIDIA DXCache', path.join(local, 'NVIDIA', 'DXCache')],
        ['nv-gl', 'NVIDIA GLCache', path.join(local, 'NVIDIA', 'GLCache')],
        ['nv-cache', 'NVIDIA NV_Cache', path.join(local, 'NVIDIA Corporation', 'NV_Cache')],
        ['amd-dx', 'AMD DxCache', path.join(local, 'AMD', 'DxCache')],
        ['amd-dxc', 'AMD DxcCache', path.join(local, 'AMD', 'DxcCache')],
        ['amd-gl', 'AMD GLCache', path.join(local, 'AMD', 'GLCache')],
        ['amd-vk', 'AMD VkCache', path.join(local, 'AMD', 'VkCache')],
        ['intel', 'Intel ShaderCache', path.join(local, 'Intel', 'ShaderCache')]
      ];
    }
    return [
      ['mesa', 'Mesa (mesa_shader_cache)', path.join(home, '.cache', 'mesa_shader_cache')],
      ['mesa-db', 'Mesa (mesa_shader_cache_db)', path.join(home, '.cache', 'mesa_shader_cache_db')],
      ['nv-gl', 'NVIDIA GLCache', path.join(home, '.cache', 'nvidia', 'GLCache')],
      ['steam', 'Steam (shadercache)', path.join(home, '.local', 'share', 'Steam', 'steamapps', 'shadercache')]
    ];
  }
  /** Tamanho e arquivos de uma pasta, com teto de entradas (cache grande não trava a coleta). */
  async function sizeOf(dir, budgetIn = null) {
    const budget = budgetIn || { left: 20000 };
    let bytes = 0; let files = 0;
    let entries;
    try { entries = await readDir(dir, { withFileTypes: true }); } catch { return null; }
    for (const e of entries) {
      if (budget.left-- <= 0) break;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { const s = await sizeOf(p, budget); if (s) { bytes += s.bytes; files += s.files; } } else if (e.isFile()) { try { bytes += (await stat(p)).size; files += 1; } catch { /* sumiu */ } }
    }
    return { bytes, files };
  }
  async function shaders() {
    const out = [];
    for (const [id, nome, dir] of shaderDirs()) {
      const s = await sizeOf(dir);
      if (s) out.push({ id, nome, bytes: s.bytes, arquivos: s.files });
    }
    return out;
  }

  async function minidumps() {
    const dir = path.join(env.SystemRoot || env.windir || 'C:\\Windows', 'Minidump');
    let names;
    try { names = (await readDir(dir)).filter((n) => /\.dmp$/i.test(String(n))); } catch { return []; }
    const withTime = [];
    for (const n of names) { try { const s = await stat(path.join(dir, n)); if (s.size <= MAX_DUMP_BYTES && now() - s.mtimeMs <= 180 * DAY) withTime.push({ n, at: s.mtimeMs }); } catch { /* sem acesso */ } }
    const out = [];
    for (const { n, at } of withTime.sort((a, b) => b.at - a.at).slice(0, MAX_DUMPS)) {
      try {
        const d = parseKernelDump(await readFile(path.join(dir, n)));
        if (d) out.push({ arquivo: fileName(n), at, bugcheck: d.bugcheck, params: d.params, modulos: d.modulos });
      } catch { /* arquivo preso ou sem permissão */ }
    }
    return out;
  }

  /** Histórico de desgaste por SSD (1 ponto por dia, 400 dias). */
  function noteWear(serial, used, tb) {
    if (!serial || !Number.isFinite(used)) return [];
    const h = Array.isArray(state.nvme[serial]) ? state.nvme[serial] : [];
    const day = Math.floor(now() / DAY);
    if (!h.length || Math.floor(h[h.length - 1].at / DAY) !== day) h.push({ at: now(), used, tb: Number.isFinite(tb) ? tb : null });
    state.nvme[serial] = h.slice(-400);
    return state.nvme[serial].slice(0, -1);
  }
  /** A versão do driver de vídeo mudou? A data em que o Nexo viu a troca começa a carência do cache de shader. */
  function noteDriver(ver) {
    if (!ver) return state.driver;
    if (!state.driver || state.driver.versao !== ver) state.driver = { versao: ver, desde: state.driver ? now() : null };
    return state.driver;
  }

  async function windows() {
    const raw = parseWindows(await runScript(WINDOWS_SCRIPT));
    const nvme = raw.nvme.map((d) => {
      const log = d.hex ? { ...hexLog(d.hex) } : d.wmi ? { fonte: 'wmi', used: d.wmi.wear, tempC: d.wmi.temp, powerOnHours: d.wmi.poh, mediaErrors: d.wmi.readErr } : null;
      const hist = log ? noteWear(d.serial, log.used, log.unitsWritten ? (log.unitsWritten * 512000) / 1e12 : null) : [];
      return { id: d.serial ? `s${hashLite(d.serial)}` : `n${d.n}`, nome: d.model, log, historico: hist, err: d.err };
    });
    const ver = raw.gpus.map((g) => g.ver).filter(Boolean).join('|');
    const drv = noteDriver(ver || null);
    save();
    const dumps = await minidumps();
    return {
      platform: 'win32', admin: raw.admin, nvme, dumps, eventos: { whea: raw.whea, tdr: raw.tdr, firmware37: raw.fw37 },
      drivers: { platform: 'win32', drivers: raw.drivers, hvci: raw.hvci, blocklist: raw.blocklist, certPadding: raw.certPadding,
        pawnio: (() => { const p = raw.drivers.find((d) => /^pawnio/i.test(d.nome)); return p ? { presente: true, assinado: /^valid$/i.test(p.status || '') } : null; })() },
      gpus: raw.gpus, driverMudouEm: drv && drv.desde ? drv.desde : null, aberturasDesde: drv && drv.desde ? gameSessionsSince(drv.desde) : null,
      shaders: await shaders(), discoLivreGB: raw.discoLivreGB,
      windowsUpdate: { tarefas: raw.tarefas, servicing: raw.servicing, waketimers: raw.waketimers, pausadoAte: raw.pausadoAte, nexoPausou: Boolean(state.pausa && state.pausa.ate > now()) }
    };
  }

  async function linux() {
    const read = async (p) => { try { return String(await readFile(p, 'utf8')).trim(); } catch { return null; } };
    const tainted = Number(await read('/proc/sys/kernel/tainted'));
    const modulos = [];
    try {
      for (const m of (await readDir('/sys/module')).slice(0, 600)) {
        const t = await read(`/sys/module/${m}/taint`);
        if (t) modulos.push({ nome: text(String(m), 60), letras: text(t, 20) });
      }
    } catch { /* sem /sys */ }
    const nvme = [];
    const smart = await new Promise((resolve) => {
      const nvmeBin = ['/usr/sbin/nvme', '/usr/bin/nvme', '/sbin/nvme'].find((b) => { try { return fs.existsSync(b); } catch { return false; } });
      if (!nvmeBin) { resolve(null); return; }
      try { execFile(nvmeBin, ['smart-log', '/dev/nvme0', '-o', 'json'], { timeout: 8000 }, (e, out) => resolve(e ? null : out)); } catch { resolve(null); }
    });
    try {
      const j = smart ? JSON.parse(smart) : null;
      if (j) {
        const log = { fonte: 'nvme-cli', critical: num(j.critical_warning, 0, 255), tempC: num(j.temperature, 0, 500) !== null ? j.temperature - 273 : null, spare: num(j.avail_spare, 0, 255), spareThreshold: num(j.spare_thresh, 0, 255),
          used: num(j.percent_used, 0, 255), unitsRead: num(j.data_units_read, 0), unitsWritten: num(j.data_units_written, 0), powerOnHours: num(j.power_on_hours, 0), unsafeShutdowns: num(j.unsafe_shutdowns, 0), mediaErrors: num(j.media_errors, 0), powerCycles: num(j.power_cycles, 0) };
        nvme.push({ id: 'nvme0', nome: 'nvme0', log, historico: noteWear('linux-nvme0', log.used, null), err: null });
        save();
      }
    } catch { /* nvme-cli sem JSON */ }
    return { platform: 'linux', admin: false, nvme, dumps: [], eventos: { whea: [], tdr: [], firmware37: 0 },
      drivers: { platform: 'linux', tainted: { valor: Number.isInteger(tainted) ? tainted : null, modulos } }, gpus: [], driverMudouEm: null, aberturasDesde: null,
      shaders: await shaders(), discoLivreGB: null, windowsUpdate: null };
  }

  let last = null; let lastAt = 0; let running = null;
  async function scan({ force = false } = {}) {
    if (!force && last && now() - lastAt < 10 * 60000) return last;
    if (running) return running;
    running = (async () => {
      try {
        last = platform === 'win32' ? await windows() : platform === 'linux' ? await linux() : { platform, nvme: [], dumps: [], eventos: {}, drivers: {}, shaders: [] };
        last.at = now();
        lastAt = now();
        return last;
      } finally { running = null; }
    })();
    return running;
  }

  async function adiar(horas = 2) {
    if (platform !== 'win32') return { ok: false, reason: 'Só no Windows.' };
    const h = Math.max(1, Math.min(8, Math.round(Number(horas) || 2)));
    const r = await runScript(PAUSE_SCRIPT, { NEXO_HOURS: String(h) }, 30000);
    if (!r || r.ok !== true) return { ok: false, reason: 'O Windows não deixou adiar (o Nexo precisa estar como administrador).' };
    const before = {};
    for (const [k, v] of Object.entries(r.before || {})) if (/^Pause\w+Time$/.test(k) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)) before[k] = v;
    // Adiar de novo por cima de um adiamento do Nexo: o "antes" continua sendo o de antes do primeiro.
    const antes = state.pausa && state.pausa.ate > now() ? state.pausa.antes : before;
    state.pausa = { antes, ate: Date.parse(r.until) || now() + h * 3600000 };
    save();
    last = null;
    return { ok: true, ate: state.pausa.ate };
  }
  async function desfazer() {
    if (platform !== 'win32' || !state.pausa) return { ok: false, reason: 'Não há adiamento do Nexo para desfazer.' };
    const r = await runScript(UNPAUSE_SCRIPT, { NEXO_BEFORE: JSON.stringify(state.pausa.antes || {}) }, 30000);
    if (!r || r.ok !== true) return { ok: false, reason: 'O Windows não deixou desfazer agora.' };
    state.pausa = null;
    save();
    last = null;
    return { ok: true };
  }

  /** Apaga só os arquivos de dentro de um cache (nunca pastas), se o oráculo deixar. `pode` vem da análise pura. */
  async function limparShader(id, { pode } = {}) {
    const hit = shaderDirs().find(([cid]) => cid === id);
    if (!hit) return { ok: false, reason: 'Cache desconhecido.' };
    if (pode !== true) return { ok: false, reason: 'O oráculo do cache de shader não libera a limpeza agora.' };
    if ((await gameRunning()) === true) return { ok: false, reason: 'Tem um jogo aberto: limpo depois que ele fechar.' };
    let apagados = 0; let presos = 0; let bytes = 0; let budget = 50000;
    async function walk(dir) {
      let entries;
      try { entries = await readDir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (budget-- <= 0) return;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.isFile()) { try { const s = await stat(p); await unlink(p); apagados += 1; bytes += s.size; } catch { presos += 1; } }
      }
    }
    await walk(hit[2]);
    last = null;
    return { ok: true, apagados, presos, bytes };
  }

  /** A última leitura, sem coletar de novo (a Conversa usa: uma pergunta nunca espera o PowerShell). */
  const peek = () => last;

  return { scan, peek, adiar, desfazer, limparShader, _state: () => state };
}

/** Os 512 bytes em hexadecimal → o registro de saúde (pela função pura da Imunidade). */
function hexLog(hex) {
  const Imunidade = require('../src/cortex/imunidade.js');
  return Imunidade.nvmeLog(Buffer.from(hex, 'hex'));
}
/** Identificador curto (o número de série não sai daqui). */
function hashLite(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

module.exports = { createImunidade, parseKernelDump, triageModules, parseWindows, WINDOWS_SCRIPT, PAUSE_SCRIPT, UNPAUSE_SCRIPT, hashLite };
