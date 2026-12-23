/*
 * Processo principal · utilitários do sistema: PowerShell e programas com tempo-limite, uso do processador, unidades
 * (com o modelo dos discos) e os pedidos HTTP com tempo-limite (fetchBytes/fetchJson).
 */
const { net } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { systemTool } = require('../system-path.cjs');
const { DISK_MODEL_SCRIPT, parseDiskModels } = require('../disk-models.cjs');
const { createLinux } = require('../linux.cjs');
const { createWaylandToplevel } = require('../linux/wayland-toplevel.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const { DRIVE_CACHE_TTL_MS, IS_LINUX, execFileAsync, noteInterruption } = nx;
  nx.updateDownloaded = false;
  nx.updateAvailableVersion = null;
  nx.updateDownloadInProgress = false;
  nx.updateCheckInProgress = false;
  nx.updateReleaseInfo = null;
  nx.updateProgress = null;
  const driveCache = { expiresAt: 0, value: null, pending: null };
  const temperatureCache = { expiresAt: 0, value: null, pending: null };
  nx.sensorHost = null;
  nx.sensorRequestPending = null;
  nx.sensorHostStatus = 'starting';

  /** Saída do PowerShell em UTF-8: sem isso, nomes com acento (rótulos de disco, programas, planos) chegam quebrados. */
  const PS_UTF8_OUTPUT = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ';
  /** Nome curto do comando para o registro (o primeiro cmdlet do script): nunca o script inteiro. */
  const scriptLabel = (script) => (/\b(?:Get|Set|Start|Stop|Invoke|New|Remove|Test|Optimize|Repair|Clear|Disable|Enable|Restart)-[A-Za-z]+/.exec(String(script)) || ['powershell'])[0];
  /** PowerShell que estourou o prazo (o Windows matou o processo): é lentidão, vai para o registro. */
  function notePowerShellTimeout(error, script, timeout) {
    if (!error?.killed && error?.signal !== 'SIGTERM') return;
    noteInterruption('powershell', `${scriptLabel(script)} passou de ${Math.round(timeout / 1000)} s e foi encerrado`, { comando: scriptLabel(script), prazoS: Math.round(timeout / 1000) }, 'aviso');
  }
  function runPowerShell(script, timeout = 15000) {
    if (process.platform !== 'win32') {
      throw new Error(t('sistema.estaOperacaoEstaDisponivelSomente'));
    }

    return execFileAsync(systemTool('powershell.exe'), [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      PS_UTF8_OUTPUT + script
    ], {
      windowsHide: true,
      timeout,
      maxBuffer: 2 * 1024 * 1024
    }).catch((error) => { notePowerShellTimeout(error, script, timeout); throw error; });
  }

  /** Igual ao runPowerShell, mas nunca lança: devolve { code, stdout } (o laboratório decide o que fazer com o código). */
  function runPowerShellCode(script, timeout = 15000) {
    return new Promise((resolve) => {
      if (process.platform !== 'win32') { resolve({ code: -1, stdout: '' }); return; }
      execFile(systemTool('powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', PS_UTF8_OUTPUT + script], { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
        if (error) notePowerShellTimeout(error, script, timeout);
        resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout || '') });
      });
    });
  }
  /** Nunca lança: { code, stdout, rodou }. `rodou` é falso quando o programa não abriu ou passou do tempo (o código vira 1). */
  function runCode(file, args, timeout = 20000) {
    return new Promise((resolve) => {
      execFile(systemTool(file), args, { windowsHide: true, timeout, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
        resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout || ''), rodou: !error || typeof error.code === 'number' });
      });
    });
  }

  const linux = createLinux({ fs, path, os, run: (file, args) => runCode(file, args), wayland: IS_LINUX ? createWaylandToplevel() : null });

  function getCpuSample() {
    return os.cpus().reduce((sample, cpu) => {
      const total = Object.values(cpu.times).reduce((sum, value) => sum + value, 0);
      sample.total += total;
      sample.idle += cpu.times.idle;
      sample.cores.push([total, cpu.times.idle]);
      return sample;
    }, { total: 0, idle: 0, cores: [] });
  }
  /** Núcleo mais ocupado na última leitura (%): mostra jogo/programa preso numa thread mesmo com a CPU total baixa. */
  nx.lastMaxCore = null;

  // Leitura contínua: compara com a amostra anterior em vez de esperar 250 ms a cada chamada. Assim o painel pode ler
  // a cada segundo sem custo extra (só a primeira chamada, ou uma depois de muito tempo parado, espera um pouco).
  let lastCpuSample = null;
  async function getCpuUsage() {
    const reusable = lastCpuSample && Date.now() - lastCpuSample.at >= 400 && Date.now() - lastCpuSample.at < 10000;
    const before = reusable ? lastCpuSample : { ...getCpuSample(), at: Date.now() };
    if (!reusable) await new Promise((resolve) => { setTimeout(resolve, 250); });
    const after = { ...getCpuSample(), at: Date.now() };
    lastCpuSample = after;
    const totalDelta = after.total - before.total;
    if (before.cores?.length === after.cores.length) {
      let busiest = 0;
      after.cores.forEach(([total, idle], index) => { const dt = total - before.cores[index][0]; if (dt > 0) busiest = Math.max(busiest, (1 - (idle - before.cores[index][1]) / dt) * 100); });
      nx.lastMaxCore = Math.round(Math.max(0, Math.min(100, busiest)) * 10) / 10;
    }

    if (totalDelta <= 0) return 0;
    const usage = (1 - (after.idle - before.idle) / totalDelta) * 100;
    return Math.round(Math.max(0, Math.min(100, usage)) * 10) / 10;
  }

  function normalizeDrive(item) {
    const driveLetter = String(item.letter || '').toUpperCase();
    const sizeBytes = Math.max(0, Number(item.sizeBytes) || 0);
    const freeBytes = Math.min(sizeBytes, Math.max(0, Number(item.freeBytes) || 0));
    const usedBytes = Math.max(0, sizeBytes - freeBytes);
    const label = String(item.label || '').trim();

    return {
      id: driveLetter,
      driveLetter,
      name: `${driveLetter}: ${label || t('sistema.unidadeLocal')}`,
      fileSystem: String(item.fileSystem || t('sistema.desconhecido')),
      sizeBytes,
      freeBytes,
      usedBytes,
      usedPercent: sizeBytes ? Math.round((usedBytes / sizeBytes) * 100) : 0,
      // Modelo do disco físico (para achar a temperatura do SSD nos sensores) e tipo de conexão.
      model: typeof item.model === 'string' && item.model.trim() ? item.model.trim().slice(0, 80) : null,
      bus: typeof item.bus === 'string' && item.bus ? item.bus.slice(0, 20) : null,
      media: typeof item.media === 'string' && item.media ? item.media.slice(0, 20) : null
    };
  }

  /* Letra → disco físico. Muda quase nunca e a consulta custa caro: fica guardada por 10 minutos e nunca atrasa a leitura. */
  const DISK_MODEL_TTL_MS = 10 * 60 * 1000;
  const diskModels = { value: null, at: 0, pending: null };

  function refreshDiskModels() {
    if (process.platform !== 'win32' || diskModels.pending) return diskModels.pending;
    diskModels.pending = runPowerShellCode(DISK_MODEL_SCRIPT, 20000).then(({ stdout }) => {
      diskModels.value = parseDiskModels(stdout);
      diskModels.at = Date.now();
      return diskModels.value;
    }).finally(() => { diskModels.pending = null; });
    return diskModels.pending;
  }
  function cachedDiskModels() {
    if (!diskModels.value || Date.now() - diskModels.at > DISK_MODEL_TTL_MS) refreshDiskModels()?.catch(() => {});
    return diskModels.value || {};
  }

  async function listDrives() {
    if (IS_LINUX) return linux.drives();
    if (process.platform === 'win32') {
      const script = "$drives = Get-CimInstance Win32_LogicalDisk -Filter \"DriveType=3\" | Select-Object @{Name='letter';Expression={$_.DeviceID.Substring(0,1)}}, @{Name='label';Expression={$_.VolumeName}}, @{Name='fileSystem';Expression={$_.FileSystem}}, @{Name='sizeBytes';Expression={[double]$_.Size}}, @{Name='freeBytes';Expression={[double]$_.FreeSpace}}; $drives | ConvertTo-Json -Compress";
      const { stdout } = await runPowerShell(script);
      if (!stdout.trim()) return [];

      const result = JSON.parse(stdout);
      const models = cachedDiskModels();
      return (Array.isArray(result) ? result : [result]).map((item) => normalizeDrive({ ...item, ...(models[String(item.letter || '').toUpperCase()] || {}) }));
    }

    const root = path.parse(os.homedir()).root || path.parse(process.cwd()).root;
    const stats = await fs.statfs(root, { bigint: true });
    return [normalizeDrive({
      letter: root || '/',
      label: t('sistema.volumePrincipal'),
      fileSystem: t('sistema.desconhecido'),
      sizeBytes: Number(stats.blocks * stats.bsize),
      freeBytes: Number(stats.bavail * stats.bsize)
    })];
  }

  async function getCachedDrives() {
    if (driveCache.value && Date.now() < driveCache.expiresAt) return driveCache.value;
    if (driveCache.pending) return driveCache.pending;

    driveCache.pending = listDrives().then((drives) => {
      driveCache.value = drives;
      driveCache.expiresAt = Date.now() + DRIVE_CACHE_TTL_MS;
      return drives;
    }).finally(() => {
      driveCache.pending = null;
    });
    return driveCache.pending;
  }
  const withTimeout = (ms) => (typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(ms) : undefined);
  async function fetchBytes(url) {
    const response = await net.fetch(url, { signal: withTimeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }
  async function fetchJson(url) {
    const response = await net.fetch(url, { signal: withTimeout(15000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }
  /** Reduz a imagem para a largura exibida (capas 360 px, fundos 1600 px). Menos RAM e decodificação mais rápida. */
  function shrink(image, width, asPng) {
    if (image.isEmpty()) return null;
    const size = image.getSize();
    const out = size.width > width ? image.resize({ width, quality: 'good' }) : image;
    return asPng ? out.toPNG() : out.toJPEG(86);
  }
  Object.assign(nx, {
    fetchBytes, fetchJson, getCachedDrives, getCpuUsage, linux, listDrives, runCode, runPowerShell,
    runPowerShellCode, shrink, temperatureCache, withTimeout
  });
};
