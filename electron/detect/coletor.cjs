/*
 * Coletor da Detecção 2.0 (v0.11.17): UMA leitura do sistema por vez, só leitura, em prioridade baixa.
 *  - Windows: um PowerShell que devolve JSON com processos (pid, pai, nome, caminho quando o Windows mostra), serviços
 *    e drivers de anti-cheat por nome (filtro fechado), placas de vídeo, preferências de GPU do DirectX, bateria,
 *    BIOS/placa-mãe, a ponte LPC/eSPI (chipset) e, se pedido, os contadores de motor 3D da GPU por processo.
 *  - Linux: /proc/<pid>/stat, /sys/class/drm, /sys/bus/pci, /sys/class/dmi/id, /sys/class/power_supply e `xrandr --props`.
 * Nada de OpenProcess, nada de ler memória de outro processo.
 */
const { NOMES_SERVICO, PADROES_DRIVER } = require('./anticheat.cjs');
const { lerStatLinux } = require('./process-tree.cjs');

const psLista = (itens) => itens.map((i) => `'${String(i).replace(/['\u2018\u2019\u201A\u201B]/g, (q) => q + q)}'`).join(',');
const filtroDriver = PADROES_DRIVER.map((p) => `Name LIKE '${p.replace(/\*/g, '%')}'`).join(' OR ');

const SCRIPT_WINDOWS = String.raw`
try { [System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal' } catch {}
$r = [ordered]@{}
$r.processos = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,ExecutablePath,CreationDate -ErrorAction SilentlyContinue | ForEach-Object { @{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; nome = $_.Name; caminho = $_.ExecutablePath; inicio = if ($_.CreationDate) { [long]([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { $null } } })
$r.servicos = @(Get-Service -Name @(${psLista(NOMES_SERVICO)}) -ErrorAction SilentlyContinue | ForEach-Object { @{ nome = $_.Name; estado = [string]$_.Status } })
$r.drivers = @(Get-CimInstance Win32_SystemDriver -Filter "${filtroDriver}" -ErrorAction SilentlyContinue | ForEach-Object { @{ nome = $_.Name; estado = $_.State } })
$r.gpus = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object Name,PNPDeviceID,AdapterRAM,CurrentRefreshRate)
$r.prefs = @{}
try { $k = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\DirectX\UserGpuPreferences' -ErrorAction Stop; $k.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { $r.prefs[$_.Name] = [string]$_.Value } } catch {}
$r.baterias = @(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object BatteryStatus,EstimatedChargeRemaining)
$b = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue | Select-Object -First 1
$p = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue | Select-Object -First 1
$r.bios = @{ fabricante = $b.Manufacturer; versao = $b.SMBIOSBIOSVersion; data = [string]$b.ReleaseDate; placa = $p.Product; fabricantePlaca = $p.Manufacturer }
if ($b.ReleaseDate -is [datetime]) { $r.bios.data = $b.ReleaseDate.ToString('yyyyMMdd') }
$r.pontes = @(Get-CimInstance Win32_PnPEntity -Filter "PNPClass='System' AND DeviceID LIKE 'PCI%'" -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'LPC|eSPI|ISA' } | Select-Object -First 3 | ForEach-Object { @{ nome = $_.Name; id = $_.DeviceID } })
$r.gpu3d = @()
if (__GPU3D__) { try { $r.gpu3d = @((Get-Counter '\GPU Engine(*engtype_3D)\Utilization Percentage' -ErrorAction Stop).CounterSamples | Where-Object { $_.CookedValue -gt 1 } | ForEach-Object { @{ caminho = $_.Path; valor = [double]$_.CookedValue } }) } catch {} }
$r | ConvertTo-Json -Depth 4 -Compress`;

/** O script do Windows; os contadores de GPU por processo custam ~1 s e só entram quando pedidos. */
const scriptWindows = (gpu3d = false) => SCRIPT_WINDOWS.replace('__GPU3D__', gpu3d ? '$true' : '$false');

/** Lê o JSON do PowerShell com tolerância (lista vazia vira [], objeto único vira [objeto]). */
function lerJsonWindows(texto) {
  let dados = {};
  try { dados = JSON.parse(String(texto || '').replace(/^﻿/, '')) || {}; } catch { dados = {}; }
  const lista = (v) => {
    if (Array.isArray(v)) return v;
    return v && typeof v === 'object' ? [v] : [];
  };
  return {
    processos: lista(dados.processos), servicos: lista(dados.servicos), drivers: lista(dados.drivers), gpus: lista(dados.gpus),
    prefs: dados.prefs && typeof dados.prefs === 'object' ? dados.prefs : {}, baterias: lista(dados.baterias), bios: dados.bios || null,
    pontes: lista(dados.pontes), gpu3d: lista(dados.gpu3d)
  };
}

/** Linux: tudo por arquivos do kernel + xrandr. deps: { fs (promises), run(file, args) -> { code, stdout }, exists(file) } */
async function coletarLinux({ fs, run, exists, maxProcessos = 4000 }) {
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').then((t) => t.trim()).catch(() => null);
  const pastas = async (dir) => (await fs.readdir(dir).catch(() => []));
  const processos = [];
  for (const nome of (await pastas('/proc')).filter((n) => /^\d+$/.test(n)).slice(0, maxProcessos)) {
    const stat = lerStatLinux(await ler(`/proc/${nome}/stat`));
    if (!stat) continue;
    const caminho = await fs.readlink(`/proc/${nome}/exe`).catch(() => null);
    processos.push({ ...stat, caminho });
  }
  const cartoes = [];
  for (const card of (await pastas('/sys/class/drm')).filter((n) => /^card\d+$/.test(n))) {
    const dir = `/sys/class/drm/${card}/device`;
    cartoes.push({ vendor: await ler(`${dir}/vendor`), device: await ler(`${dir}/device`), subsystem_vendor: await ler(`${dir}/subsystem_vendor`), subsystem_device: await ler(`${dir}/subsystem_device`), boot_vga: await ler(`${dir}/boot_vga`) });
  }
  const pci = [];
  for (const dev of await pastas('/sys/bus/pci/devices')) {
    const dir = `/sys/bus/pci/devices/${dev}`;
    const classe = await ler(`${dir}/class`);
    if (!classe || !/^0x0601/i.test(classe)) continue;
    pci.push({ vendor: await ler(`${dir}/vendor`), device: await ler(`${dir}/device`), class: classe, revision: await ler(`${dir}/revision`) });
  }
  const dmi = (campo) => ler(`/sys/class/dmi/id/${campo}`);
  const bios = { fabricante: await dmi('bios_vendor'), versao: await dmi('bios_version'), data: await dmi('bios_date'), placa: await dmi('board_name'), fabricantePlaca: await dmi('board_vendor') };
  let acOnline = null;
  let temBateria = false;
  for (const fonte of await pastas('/sys/class/power_supply')) {
    const tipo = await ler(`/sys/class/power_supply/${fonte}/type`);
    if (tipo === 'Mains') acOnline = (await ler(`/sys/class/power_supply/${fonte}/online`)) === '1';
    if (tipo === 'Battery') temBateria = true;
  }
  let xrandr = null;
  const bin = ['/usr/bin/xrandr', '/bin/xrandr'].find((f) => exists(f));
  if (bin && run) { const r = await run(bin, ['--props']).catch(() => null); if (r?.code === 0) xrandr = r.stdout; }
  return { processos, cartoes, pci, bios, energia: temBateria ? { baterias: [{}], acOnline } : { baterias: [], acOnline: null }, xrandr };
}

module.exports = { SCRIPT_WINDOWS, scriptWindows, lerJsonWindows, coletarLinux };
