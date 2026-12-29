/*
 * "Otimizar este PC" no Windows: lê o que o plano precisa (início, placas de rede, energia, o jogo escolhido),
 * aplica as mudanças com UMA permissão do Windows (UAC) para tudo que precisa de administrador, guarda o valor
 * anterior de cada uma e reverte quando pedido. Mede o ping até o roteador e até a internet.
 *
 * O registro das otimizações (com os valores anteriores) fica aqui no processo principal, em userData: a interface
 * pede "reverter a otimização X" e nunca manda o valor que vai ser gravado.
 */
'use strict';

const Actions = require('./optimizer-actions.cjs');
const { t } = require('../src/i18n.js');

const UTF8 = '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $ErrorActionPreference = \'SilentlyContinue\'\n';
const STORE_LIMIT = 12;
const GAME_SKIP = /^(unins\d*|uninstall|setup|install(er)?|vc_?redist.*|dxsetup|dotnet.*|crash.*|.*crashhandler.*|.*reporter.*|unitycrashhandler\d*|launcher|.*helper|.*updater|.*update|redist|ue4prereqsetup.*|easyanticheat.*|battleye.*|.*benchmark.*|cefprocess|.*webhelper|qtwebengineprocess)\.exe$/i;

/** Nome bonito de um app da Loja a partir da família do pacote. */
const PACKAGED_NAMES = [
  [/^MSTeams_/i, 'Microsoft Teams'], [/^MicrosoftTeams_/i, 'Microsoft Teams'], [/^SpotifyAB\.SpotifyMusic_/i, 'Spotify'], [/^5319275A\.WhatsAppDesktop_/i, 'WhatsApp'],
  [/^TelegramMessengerLLP\./i, 'Telegram'], [/^Microsoft\.YourPhone_/i, () => t('system.otimizador.vincularCelular')], [/^Microsoft\.GamingApp_/i, 'Xbox'], [/^Microsoft\.XboxApp_/i, 'Xbox'],
  [/^Microsoft\.Copilot_/i, 'Copilot'], [/^Microsoft\.MicrosoftEdge/i, 'Microsoft Edge'], [/^Microsoft\.549981C3F5F10_/i, 'Cortana'], [/^Discord/i, 'Discord'],
  [/^Microsoft\.OutlookForWindows_/i, 'Outlook'], [/^Microsoft\.Todos_/i, 'Microsoft To Do'], [/^Microsoft\.SkypeApp_/i, 'Skype'], [/^NVIDIACorp\./i, 'NVIDIA'],
  [/^AdvancedMicroDevicesInc/i, 'AMD Software'], [/^RealtekSemiconductorCorp\./i, 'Realtek Audio Console'], [/^AppUp\.IntelGraphicsExperience_/i, 'Intel Graphics Command Center'],
  [/^Microsoft\.SecHealthUI_/i, () => t('system.otimizador.segurancaWindows')], [/^Microsoft\.WindowsTerminal_/i, () => t('system.otimizador.terminalWindows')]
];
function packagedName(name) {
  const family = String(name).split('\\')[0];
  for (const [pattern, label] of PACKAGED_NAMES) if (pattern.test(family)) return typeof label === 'function' ? label() : label;
  return family.replace(/_[a-z0-9]{13}$/i, '').split('.').pop().replace(/([a-z])([A-Z])/g, '$1 $2');
}

/** Leitura do início: Run (usuário, PC e 32 bits), pastas Inicializar e apps da Loja, com o estado de cada um. */
const STARTUP_SCRIPT = UTF8 + String.raw`
$base = 'Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved'
function Approved($hive, $sub, $name) {
  try { $v = (Get-ItemProperty -LiteralPath "$($hive):\$base\$sub" -Name $name -ErrorAction Stop).$name; if ($v -is [byte[]]) { return ([BitConverter]::ToString($v) -replace '-', '') } } catch {}
  return $null
}
function ExeOf([string]$cmd) {
  $c = [Environment]::ExpandEnvironmentVariables($cmd).Trim()
  if ($c.StartsWith('"')) { $e = $c.IndexOf('"', 1); if ($e -gt 1) { return $c.Substring(1, $e - 1) } }
  $m = [regex]::Match($c, '^(.+?\.exe)(\s|$)', 'IgnoreCase'); if ($m.Success) { return $m.Groups[1].Value }
  return ($c -split '\s+')[0]
}
function Info([string]$file) {
  $o = @{ exe = ''; description = ''; company = ''; file = [string]$file }
  if (-not $file) { return $o }
  $o.exe = [IO.Path]::GetFileName($file)
  try { $vi = (Get-Item -LiteralPath $file -ErrorAction Stop).VersionInfo; $o.description = [string]$vi.FileDescription; $o.company = [string]$vi.CompanyName } catch {}
  return $o
}
$out = New-Object System.Collections.ArrayList
foreach ($s in @(@('user-run', 'HKCU', 'Software\Microsoft\Windows\CurrentVersion\Run', 'Run'), @('machine-run', 'HKLM', 'SOFTWARE\Microsoft\Windows\CurrentVersion\Run', 'Run'), @('machine-run32', 'HKLM', 'SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run', 'Run32'))) {
  $key = Get-Item -LiteralPath "$($s[1]):\$($s[2])"
  if (-not $key) { continue }
  foreach ($n in $key.GetValueNames()) {
    if (-not $n) { continue }
    $cmd = [string]$key.GetValue($n)
    $i = Info (ExeOf $cmd)
    $inner = [regex]::Match($cmd, '--processStart[= ]"?([^"\s]+\.exe)', 'IgnoreCase').Groups[1].Value
    [void]$out.Add([pscustomobject]@{ source = $s[0]; name = $n; exe = $i.exe; description = $i.description; company = $i.company; file = $i.file; inner = $inner; approved = (Approved $s[1] $s[3] $n) })
  }
}
foreach ($f in @(@('user-folder', 'HKCU', 'Startup'), @('machine-folder', 'HKLM', 'CommonStartup'))) {
  $dir = [Environment]::GetFolderPath($f[2])
  if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
  foreach ($file in Get-ChildItem -LiteralPath $dir -File) {
    if ($file.Name -eq 'desktop.ini') { continue }
    $target = $file.FullName
    if ($file.Extension -eq '.lnk') { try { $target = (New-Object -ComObject WScript.Shell).CreateShortcut($file.FullName).TargetPath } catch {} }
    $i = Info $target
    [void]$out.Add([pscustomobject]@{ source = $f[0]; name = $file.Name; exe = $i.exe; description = $i.description; company = $i.company; file = $i.file; approved = (Approved $f[1] 'StartupFolder' $file.Name) })
  }
}
$pk = 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData'
foreach ($fam in Get-ChildItem -LiteralPath $pk) {
  foreach ($task in Get-ChildItem -LiteralPath $fam.PSPath) {
    $st = (Get-ItemProperty -LiteralPath $task.PSPath -Name 'State').State
    if ($null -eq $st) { continue }
    [void]$out.Add([pscustomobject]@{ source = 'packaged'; name = ($fam.PSChildName + '\' + $task.PSChildName); exe = ''; description = ''; company = ''; approved = [string][int]$st })
  }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($out) -Compress -Depth 3))`;

/** Placas de rede em uso, com as propriedades avançadas do catálogo (só leitura, sem administrador). */
function nicScript() {
  const keywords = Actions.NIC_TWEAKS.map((item) => Actions.psQuote(item.keyword)).join(', ');
  return UTF8 + String.raw`
$kw = @(${keywords})
$out = New-Object System.Collections.ArrayList
foreach ($a in @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' })) {
  $media = 'outro'
  if ($a.NdisPhysicalMedium -eq 9 -or [string]$a.PhysicalMediaType -match '802\.11|Wireless') { $media = 'wifi' } elseif ($a.NdisPhysicalMedium -eq 14 -or [string]$a.PhysicalMediaType -match '802\.3') { $media = 'ethernet' }
  $props = @(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties | Where-Object { $kw -contains $_.RegistryKeyword } | ForEach-Object { [pscustomobject]@{ keyword = [string]$_.RegistryKeyword; value = [string](@($_.RegistryValue)[0]); display = [string]$_.DisplayValue; valid = @(@($_.ValidRegistryValues) | ForEach-Object { [string]$_ }) } })
  [void]$out.Add([pscustomobject]@{ guid = [string]$a.InterfaceGuid; name = [string]$a.InterfaceDescription; media = $media; props = $props })
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($out) -Compress -Depth 4))`;
}

/** Estado atual do que o jogo escolhido pode mudar (preferência de placa, prioridade, QoS). */
// `alheia`: a rede já tem prioridades de outra pessoa (regras de QoS que o Nexo não fez) ou o PC é de empresa. Nada muda nela.
function gameStateScript(game) {
  const exe = Actions.psQuote(game.exeName);
  const ifeo = Actions.psQuote(`${Actions.IFEO_BASE}\\${game.exeName}\\PerfOptions`);
  const gpu = game.exe ? `try { $p = Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences' -ErrorAction Stop; $o.gpu = [string]$p.PSObject.Properties[${Actions.psQuote(game.exe)}].Value } catch {}` : '';
  return UTF8 + String.raw`
$o = @{ gpu = $null; priority = $null; qos = $false; nla = $null; alheia = $false }
${gpu}
try { $o.priority = [int](Get-ItemProperty -LiteralPath ${ifeo} -Name 'CpuPriorityClass' -ErrorAction Stop).CpuPriorityClass } catch {}
try { $o.qos = [bool](Get-NetQosPolicy -Name ('Nexo - ' + ${exe}) -ErrorAction Stop) } catch {}
try { $o.nla = [string](Get-ItemProperty -LiteralPath ${Actions.psQuote(Actions.QOS_KEY)} -Name 'Do not use NLA' -ErrorAction Stop).'Do not use NLA' } catch {}
$o.alheia = [bool](Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue).PartOfDomain -or
  @(Get-ChildItem -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\CloudDomainJoin\JoinInfo' -ErrorAction SilentlyContinue).Count -gt 0 -or
  @(Get-NetQosPolicy -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike 'Nexo - *' }).Count -gt 0
[Console]::Out.Write(($o | ConvertTo-Json -Compress))`;
}

const parseJson = (text, fallback) => { try { const value = JSON.parse(String(text || '').replace(/^﻿/, '').trim() || 'null'); return value ?? fallback; } catch { return fallback; } };
const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const clean = (value, max = 120) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

// As partes de createOptimizerSystem (electron/optimizer-system/), instaladas na ordem do código original.
const PARTES = [require('./optimizer-system/leituras.cjs'), require('./optimizer-system/execucao.cjs')];

function createOptimizerSystem({ runPowerShell, run, elevate, systemScan, fs, path, platform = process.platform, now = Date.now, storeFile, env = process.env,
  bench, connectTime, findGateway, labPreflight, labRun, powerPlans, setPowerPlan, library = () => [], deepLast = async () => null, copiar = async () => null }) {
  const ctx = {
    Actions, GAME_SKIP, STARTUP_SCRIPT, asList, clean, copiar, deepLast, elevate, env, fs, gameStateScript, library,
    nicScript, now, packagedName, parseJson, path, platform, powerPlans, run, runPowerShell, setPowerPlan,
    systemScan
  };
  PARTES.forEach((instalar) => instalar(ctx)); // leituras, execucao
  const { execute, games, interpretRestore, readGameState, readNics, readPower, readStartup, resolveGame } = ctx;

  /* ---------- Rede: ping até o roteador e até a internet ---------- */
  const INTERNET = [['1.1.1.1', 443], ['8.8.8.8', 443]]; // NOSONAR: DNS públicos (Cloudflare e Google) só para medir o ping até a internet
  async function series(host, port, count = 16, gapMs = 60) {
    const values = [];
    let lost = 0;
    for (let i = 0; i < count; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- um pacote de cada vez: medir latência em paralelo mediria a fila
      const us = await connectTime(host, port);
      if (Number.isFinite(us)) values.push(us / 1000); else lost += 1;
      // eslint-disable-next-line no-await-in-loop -- pausa curta entre as tentativas, como num jogo
      await new Promise((resolve) => { setTimeout(resolve, gapMs); });
    }
    if (values.length < count / 2) return { ms: null, jitter: null, loss: lost / count };
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted[Math.floor(sorted.length / 2)];
    let jitter = 0;
    for (let i = 1; i < values.length; i += 1) jitter += Math.abs(values[i] - values[i - 1]);
    return { ms: Math.round(mid * 100) / 100, jitter: Math.round((jitter / Math.max(1, values.length - 1)) * 100) / 100, loss: lost / count };
  }
  async function ping() {
    const gateway = await findGateway().catch(() => null);
    const local = gateway ? await series(gateway.host, gateway.port) : null;
    let remote = null;
    for (const [host, port] of INTERNET) {
      // eslint-disable-next-line no-await-in-loop -- tenta o segundo servidor só se o primeiro não respondeu
      remote = await series(host, port);
      if (Number.isFinite(remote.ms)) break;
    }
    return { gatewayMs: local?.ms ?? null, gatewayJitter: local?.jitter ?? null, internetMs: remote?.ms ?? null, internetJitter: remote?.jitter ?? null, loss: remote?.loss ?? null };
  }
  async function waitNetwork(timeoutMs = 25000) {
    const started = now();
    await new Promise((resolve) => { setTimeout(resolve, 3000); });
    while (now() - started < timeoutMs) {
      // eslint-disable-next-line no-await-in-loop -- espera a placa voltar, uma tentativa por vez
      const ok = Number.isFinite(await connectTime(INTERNET[0][0], INTERNET[0][1]));
      if (ok) return true;
      // eslint-disable-next-line no-await-in-loop -- idem
      await new Promise((resolve) => { setTimeout(resolve, 1500); });
    }
    return false;
  }

  /* ---------- Registro das otimizações (para reverter depois, até pelo Diário) ---------- */
  async function loadStore() { try { const data = JSON.parse(await fs.readFile(storeFile, 'utf8')); return { runs: Array.isArray(data?.runs) ? data.runs : [] }; } catch { return { runs: [] }; } }
  async function saveStore(data) { await fs.mkdir(path.dirname(storeFile), { recursive: true }); await fs.writeFile(`${storeFile}.tmp`, JSON.stringify({ version: 1, runs: data.runs.slice(-STORE_LIMIT) })); await fs.rename(`${storeFile}.tmp`, storeFile); }
  async function saveRun(run) { const data = await loadStore(); data.runs = [...data.runs.filter((item) => item.id !== run.id), run]; await saveStore(data); return run; }
  async function revertRun(runId, ids = null) {
    const data = await loadStore();
    const runRecord = data.runs.find((item) => item.id === String(runId));
    if (!runRecord) throw new Error(t('system.otimizador.essaOtimizacaoNaoEstaMais'));
    const wanted = Array.isArray(ids) ? new Set(ids.map(String)) : null;
    const targets = runRecord.records.filter((record) => record.ok && !record.undone && (!wanted || wanted.has(record.id)));
    if (!targets.length) return { reverted: 0, failed: 0, declined: false, remaining: 0 };
    const outcome = await execute(targets.map((record) => ({ ...record })), { revert: true });
    let reverted = 0;
    for (const result of outcome.records) {
      const original = runRecord.records.find((record) => record.id === result.id);
      if (original && result.ok) { original.undone = true; original.undoneAt = now(); reverted += 1; }
    }
    await saveStore(data);
    const remaining = runRecord.records.filter((record) => record.ok && !record.undone).length;
    return { reverted, failed: targets.length - reverted, declined: outcome.declined, remaining };
  }

  return {
    readStartup, readNics, readPower, games, resolveGame, readGameState, execute, ping, waitNetwork, saveRun, loadStore, revertRun,
    preflight: async () => labPreflight(), bench, lab: labRun, interpretRestore
  };
}

module.exports = { createOptimizerSystem, STARTUP_SCRIPT, nicScript, gameStateScript, packagedName, GAME_SKIP };
