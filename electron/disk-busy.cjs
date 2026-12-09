'use strict';
/*
 * Quanto os discos estão ocupados agora (0–100 %, o disco mais ocupado), para a referência de "PC parado" do
 * laboratório e do Cortex: processador calmo com o disco a 100 % (atualização, antivírus, indexação) ainda suja a
 * medição. Lê duas vezes com 1 s de intervalo e devolve null quando não dá para ler (aí só o processador decide).
 *
 * Windows: contadores brutos Win32_PerfRawData_PerfDisk_PhysicalDisk (PercentIdleTime e Timestamp_Sys100NS), que não
 * dependem do idioma do Windows (Get-Counter e typeperf usam nomes traduzidos). Linux: /proc/diskstats (io_ticks).
 */
const WIN_SCRIPT = [
  "$q = { @(Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk -ErrorAction Stop | Where-Object { $_.Name -ne '_Total' }) }",
  '$a = & $q; Start-Sleep -Milliseconds 1000; $b = & $q; $max = $null',
  'foreach ($d in $b) { $o = $a | Where-Object { $_.Name -eq $d.Name } | Select-Object -First 1; if (-not $o) { continue }',
  '  $dt = [double]$d.Timestamp_Sys100NS - [double]$o.Timestamp_Sys100NS; if ($dt -le 0) { continue }',
  '  $busy = 100 - 100 * ([double]$d.PercentIdleTime - [double]$o.PercentIdleTime) / $dt; if ($max -eq $null -or $busy -gt $max) { $max = $busy } }',
  'if ($max -ne $null) { [Console]::Out.Write([Math]::Round([Math]::Max(0, [Math]::Min(100, $max)), 1).ToString([Globalization.CultureInfo]::InvariantCulture)) }'
].join('\n');

/** Disco inteiro (não partição): sda, vda, xvda, nvme0n1, mmcblk0. */
const WHOLE_DISK = /^(?:[shv]d[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+)$/;

/** io_ticks (ms com E/S em andamento) de cada disco inteiro de um /proc/diskstats. */
function ioTicks(text) {
  const out = new Map();
  for (const line of String(text || '').split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 13 || !WHOLE_DISK.test(parts[2])) continue;
    const ticks = Number(parts[12]);
    if (Number.isFinite(ticks)) out.set(parts[2], ticks);
  }
  return out;
}

/** O disco mais ocupado entre duas leituras do diskstats, em % do intervalo. null sem disco em comum. */
function busyFromDiskstats(before, after, ms) {
  if (!(ms > 0)) return null;
  const a = ioTicks(before);
  let max = null;
  for (const [name, ticks] of ioTicks(after)) {
    if (!a.has(name)) continue;
    const busy = Math.min(100, Math.max(0, ((ticks - a.get(name)) / ms) * 100));
    if (max == null || busy > max) max = busy;
  }
  return max == null ? null : Math.round(max * 10) / 10;
}

function createDiskBusy({ platform = process.platform, runPowerShell, fs, sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }), now = Date.now } = {}) {
  if (platform === 'win32') {
    return async () => {
      try {
        const out = await runPowerShell(WIN_SCRIPT, 10000);
        const value = Number.parseFloat(String(out && out.stdout).trim());
        return Number.isFinite(value) ? value : null;
      } catch { return null; }
    };
  }
  if (platform === 'linux') {
    return async () => {
      try {
        const t0 = now();
        const before = await fs.readFile('/proc/diskstats', 'utf8');
        await sleep(1000);
        const after = await fs.readFile('/proc/diskstats', 'utf8');
        return busyFromDiskstats(before, after, now() - t0);
      } catch { return null; }
    };
  }
  return async () => null;
}

module.exports = { createDiskBusy, busyFromDiskstats, ioTicks, WIN_SCRIPT };
