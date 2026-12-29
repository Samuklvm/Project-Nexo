/*
 * Processo principal · sensores: temperaturas (nvidia-smi, WMI), o host de sensores (LibreHardwareMonitor), o retrato
 * do sistema e os processos que mais pesam.
 */
const { app } = require('electron');
const { spawn } = require('child_process');
const { createWinEvents } = require('../win-events-s1.cjs');
const { createShmReader } = require('../shm-reader.cjs');
const { createLinuxAnel } = require('../linux/anel.cjs');
const { createGpuSysfs } = require('../linux/gpu-sysfs.cjs');
const { createConexaoPlaca } = require('../conexao-placa.cjs');
const { criarMemoriaDaPlaca } = require('../memoria-da-placa.cjs');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createCanal } = require('../sensor-canal.cjs');
const { nvidiaSmi } = require('../system-path.cjs');
const { t } = require('../../src/i18n.js');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const {
    IS_LINUX, TEMPERATURE_CACHE_TTL_MS, execFileAsync, getCachedDrives, getCpuUsage, linux, noteInterruption,
    runPowerShell, temperatureCache
  } = nx;

  const NVIDIA_FULL_QUERY = 'temperature.gpu,utilization.gpu,memory.used,memory.total,clocks.gr,clocks.max.gr,power.draw,power.limit,clocks_throttle_reasons.active,utilization.memory,pcie.link.gen.current,pcie.link.gen.max,pcie.link.width.current,name';
  let nvidiaQueryMode = null;
  nx.nvidiaSmiFile = undefined; // undefined = ainda não procurado; null = este PC não tem o nvidia-smi
  /** As placas NVIDIA agora, pelo nvidia-smi. Sem PowerShell: também serve logo depois de uma travada (0.11.19). */
  async function lerNvidia() {
    // Consulta completa (clock, energia e o MOTIVO do clock baixo: limite de energia, calor…); driver antigo que não
    // conhece algum campo cai para a consulta básica, e o modo que funcionou fica guardado.
    if (nx.nvidiaSmiFile === undefined) nx.nvidiaSmiFile = nvidiaSmi();
    if (!nx.nvidiaSmiFile) return [];
    const run = (fields) => execFileAsync(nx.nvidiaSmiFile, [`--query-gpu=${fields}`, '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 3000, maxBuffer: 64 * 1024 });
    const num = (value) => { const n = Number(String(value ?? '').trim()); return Number.isFinite(n) ? n : null; };
    try {
      let stdout = '';
      if (nvidiaQueryMode !== 'basic') {
        try { ({ stdout } = await run(NVIDIA_FULL_QUERY)); nvidiaQueryMode = 'full'; } catch (error) { if (error?.code === 'ENOENT') { throw error; } nvidiaQueryMode = 'basic'; }
      }
      if (nvidiaQueryMode === 'basic') ({ stdout } = await run('temperature.gpu,utilization.gpu,memory.used,memory.total'));
      return stdout.trim().split(/\r?\n/).filter(Boolean).map((line, index) => {
        const [temperature, usage, memoryUsed, memoryTotal, clock, clockMax, powerDraw, powerLimit, reasons, memUtil, pcieGen, pcieGenMax, pcieWidth, modelo] = line.split(',');
        const reasonBits = /^0x[0-9a-f]+$/i.test(String(reasons || '').trim()) ? Number.parseInt(String(reasons).trim(), 16) : null;
        return {
          name: `GPU ${index + 1}`,
          temperatureCelsius: num(temperature),
          usagePercent: num(usage) === null ? null : Math.max(0, Math.min(100, num(usage))),
          memoryUsedMb: num(memoryUsed),
          memoryTotalMb: num(memoryTotal),
          clockMhz: num(clock), clockMaxMhz: num(clockMax), powerW: num(powerDraw), powerLimitW: num(powerLimit), memoryBusyPercent: num(memUtil), pcieGen: num(pcieGen), pcieGenMax: num(pcieGenMax), pcieWidth: num(pcieWidth), modelo: modelo?.trim() || null,
          // Bits do nvidia-smi: 0x4 limite de energia (software), 0x8 desaceleração de hardware, 0x20/0x40 calor, 0x80 freio de energia.
          limits: reasonBits === null ? null : { power: Boolean(reasonBits & 0x4 || reasonBits & 0x80), thermal: Boolean(reasonBits & 0x20 || reasonBits & 0x40), hardware: Boolean(reasonBits & 0x8), idle: Boolean(reasonBits & 0x1) }
        };
      });
    } catch {
      return [];
    }
  }

  // A conexão com a placa-mãe ao longo do tempo: a memória fica no estado do Nexo (electron/conexao-placa.cjs).
  const CHAVE_CONEXAO = 'placa.conexao';
  nx.conexaoPlaca = createConexaoPlaca({ carregar: () => nx.abrirEstado().load(CHAVE_CONEXAO)?.value, guardar: (placas) => nx.abrirEstado().save(CHAVE_CONEXAO, placas) });
  const daNvidia = (p) => ({ modelo: p.modelo, gen: p.pcieGen, largura: p.pcieWidth, uso: p.usagePercent, clock: p.clockMhz, clockMax: p.clockMaxMhz });
  const placaDoLinux = IS_LINUX ? createGpuSysfs({ fs, path }) : null;
  nx.placaDoLinux = placaDoLinux;

  async function getTemperatureReadings() {
    if (process.platform !== 'win32' && !IS_LINUX) return { acpiSensors: [], gpuSensors: [] };

    const [acpiSensors, gpuSensors] = await Promise.all([
      (async () => {
        if (IS_LINUX) return linux.temperatures();
        // O anel do coletor (sem PowerShell e sem administrador); o WMI só entra se ele não funciona neste PC.
        const anel = await nx.anel.ler();
        if (anel) return (anel.zonas || []).map((celsius, index) => ({ name: t('sensores.zonaAcpi', { index: index + 1 }), celsius }));
        const script = String.raw`
$sensors = @(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | ForEach-Object {
  $celsius = [Math]::Round(([double]$_.CurrentTemperature / 10) - 273.15, 1)
  if ($celsius -gt 5 -and $celsius -le 125) {  # 0 °C (2732 décimos de kelvin) = zona sem sensor de verdade
    [pscustomobject]@{ name = [string]$_.InstanceName; celsius = $celsius }
  }
})
$sensors | ConvertTo-Json -Compress
`;
        try {
          const { stdout } = await runPowerShell(script, 5000);
          if (!stdout.trim()) return [];
          const result = JSON.parse(stdout);
          return (Array.isArray(result) ? result : [result]).map((sensor, index) => ({
            name: t('sensores.zonaAcpi', { index: index + 1 }),
            celsius: Number(sensor.celsius)
          })).filter((sensor) => Number.isFinite(sensor.celsius));
        } catch {
          return [];
        }
      })(),
      lerNvidia()
    ]);

    nx.conexaoPlaca.anotar(gpuSensors.length ? gpuSensors.map(daNvidia) : [await placaDoLinux?.conexao()].filter(Boolean));
    return { acpiSensors, gpuSensors };
  }

  async function getCachedTemperatureReadings() {
    if (temperatureCache.value && Date.now() < temperatureCache.expiresAt) return temperatureCache.value;
    if (temperatureCache.pending) return temperatureCache.pending;

    temperatureCache.pending = getTemperatureReadings().then((readings) => {
      temperatureCache.value = readings;
      temperatureCache.expiresAt = Date.now() + TEMPERATURE_CACHE_TTL_MS;
      return readings;
    }).finally(() => {
      temperatureCache.pending = null;
    });
    return temperatureCache.pending;
  }

  const helperPath = app.isPackaged
    ? path.join(process.resourcesPath, 'sensor-host', 'Nexo.SensorHost.exe')
    : path.join(APP_DIR, 'sensor-host', 'publish', 'Nexo.SensorHost.exe');
  /** O mesmo coletor também avisa a troca de janela e faz a sonda de sessão (0.11.18, item 51). */
  nx.coletor = helperPath;
  /** Os planos de energia pelo coletor (electron/windows/energia.cjs); fora do Windows, null. */
  nx.energiaNativa = process.platform === 'win32' ? (args) => nx.runCode(helperPath, ['--power', ...args]) : null;
  nx.winEvents = process.platform === 'win32' ? createWinEvents({ exe: helperPath }) : null;
  const pecaDoAnel = app.isPackaged ? path.join(process.resourcesPath, 'shm', 'nexo_shm.node') : path.join(APP_DIR, 'native', 'shm', 'dist', 'nexo_shm.node');
  nx.pecaDoAnel = pecaDoAnel; // o pulso do PC (vigia.cjs) usa a mesma peça
  nx.anel = IS_LINUX ? createLinuxAnel({ fs, gpu: placaDoLinux }) : createShmReader({ eventos: nx.winEvents, carregar: () => require(pecaDoAnel) });

  /** Depois da primeira leitura inteira, o coletor manda só os números (a flag telemetry.canalBinario volta ao JSON). */
  const canalLigado = () => nx.flags?.valor('telemetry.canalBinario') !== false;
  const canal = createCanal({ ligado: canalLigado });

  function startSensorHost() {
    if (nx.sensorHost) return nx.sensorHost;
    if (process.platform !== 'win32') {
      nx.sensorHostStatus = 'unsupported';
      return null;
    }

    const spawnedHost = spawn(helperPath, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    nx.sensorHost = spawnedHost;
    nx.sensorHostStatus = 'starting';
    spawnedHost.stdout.on('data', canal.receptor((leitura) => {
      if (nx.sensorHost !== spawnedHost) return;
      if (!nx.sensorRequestPending) return;
      nx.sensorRequestPending.resolve(leitura || { status: 'error', devices: [], sensorCount: 0, issues: [{ device: t('sensores.coletor'), message: t('sensores.respostaSensorInvalida') }] });
      clearTimeout(nx.sensorRequestPending.timeout);
      nx.sensorRequestPending = null;
    }));
    spawnedHost.once('error', () => {
      if (nx.sensorHost !== spawnedHost) return;
      nx.sensorHostStatus = 'unavailable';
      nx.sensorHost = null;
      if (nx.sensorRequestPending) {
        clearTimeout(nx.sensorRequestPending.timeout);
        nx.sensorRequestPending.resolve({ status: 'unavailable', devices: [], sensorCount: 0, issues: [{ device: t('sensores.coletor'), message: t('sensores.coletorSensoresNaoFoiEncontrado') }] });
        nx.sensorRequestPending = null;
      }
    });
    spawnedHost.once('exit', () => {
      if (nx.sensorHost !== spawnedHost) return;
      nx.sensorHostStatus = 'unavailable';
      nx.sensorHost = null;
      if (nx.sensorRequestPending) {
        clearTimeout(nx.sensorRequestPending.timeout);
        nx.sensorRequestPending.resolve({ status: 'unavailable', devices: [], sensorCount: 0, issues: [{ device: t('sensores.coletor'), message: t('sensores.coletorSensoresFoiEncerrado') }] });
        nx.sensorRequestPending = null;
      }
    });
    return spawnedHost;
  }

  async function getHardwareSensors() {
    if (IS_LINUX) {
      const [readings, temps] = await Promise.all([linux.sensors(), getCachedTemperatureReadings().catch(() => ({ gpuSensors: [] }))]);
      temps.gpuSensors.forEach((gpu, index) => {
        const sensors = [];
        if (Number.isFinite(gpu.temperatureCelsius)) sensors.push({ name: 'GPU Core', type: 'Temperature', value: gpu.temperatureCelsius, min: gpu.temperatureCelsius, max: gpu.temperatureCelsius, unit: '°C', advanced: false });
        if (Number.isFinite(gpu.usagePercent)) sensors.push({ name: 'GPU Core', type: 'Load', value: gpu.usagePercent, min: gpu.usagePercent, max: gpu.usagePercent, unit: '%', advanced: false });
        if (sensors.length) readings.devices.push({ name: `NVIDIA GPU ${index + 1}`, type: 'GpuNvidia', path: `/nvidia/${index}`, sensors });
      });
      readings.sensorCount = readings.devices.reduce((sum, device) => sum + device.sensors.length, 0);
      if (readings.sensorCount) { readings.status = 'ready'; readings.issues = []; }
      return readings;
    }
    if (process.platform !== 'win32') {
      return { status: 'unsupported', collectedAt: new Date().toISOString(), devices: [], sensorCount: 0, issues: [] };
    }
    // Primeiro o serviço (com o driver PawnIO, lê a temperatura do processador); se não houver, o coletor comum.
    if (nx.sensorService && (nx.serviceReadable || Date.now() - nx.serviceCheckedAt > 60000)) {
      const fromService = await nx.sensorService.read();
      nx.serviceCheckedAt = Date.now();
      if (fromService && typeof fromService.status === 'string') {
        nx.serviceReadable = true;
        if (nx.sensorHost) { nx.sensorHost.kill(); nx.sensorHost = null; }
        return fromService;
      }
      nx.serviceReadable = false;
    }
    if (nx.sensorRequestPending) return nx.sensorRequestPending.promise;
    const host = startSensorHost();
    if (!host) return { status: nx.sensorHostStatus, collectedAt: new Date().toISOString(), devices: [], sensorCount: 0, issues: [] };

    let resolvePending;
    const promise = new Promise((resolve) => { resolvePending = resolve; });
    const pending = { promise, resolve: resolvePending, timeout: null };
    nx.sensorRequestPending = pending;
    pending.timeout = setTimeout(() => {
      if (nx.sensorRequestPending !== pending) return;
      nx.sensorRequestPending = null;
      nx.sensorHost?.kill();
      nx.sensorHost = null;
      noteInterruption('sensores', 'a leitura detalhada passou de 20 s e foi interrompida', { fonte: 'coletor' }, 'aviso');
      pending.resolve({ status: 'timeout', collectedAt: new Date().toISOString(), devices: [], sensorCount: 0, issues: [{ device: t('sensores.coletor'), message: t('sensores.leituraSensoresDemorouDemaisFoi') }] });
    }, 20000);
    host.stdin.write(canal.pedido(), (error) => {
      if (!error || nx.sensorRequestPending !== pending) return;
      clearTimeout(pending.timeout);
      nx.sensorRequestPending = null;
      pending.resolve({ status: 'unavailable', collectedAt: new Date().toISOString(), devices: [], sensorCount: 0, issues: [{ device: t('sensores.coletor'), message: t('sensores.naoFoiPossivelIniciarLeitura') }] });
    });
    return promise;
  }

  async function getSystemSnapshot() {
    const [cpuUsage, drives, temperatureReadings] = await Promise.all([
      getCpuUsage(),
      getCachedDrives().catch(() => []),
      getCachedTemperatureReadings()
    ]);
    const memoryTotalBytes = os.totalmem();
    const cpuInformation = os.cpus();
    const memoryFreeBytes = os.freemem();
    const memoryUsedBytes = memoryTotalBytes - memoryFreeBytes;
    const addresses = Object.values(os.networkInterfaces()).flat().filter(Boolean);
    const networkConnected = addresses.some((address) =>
      !address.internal && (address.family === 'IPv4' || address.family === 4)
    );
    const systemDrive = process.platform === 'win32'
      ? String(process.env.SystemDrive || path.parse(process.execPath).root || 'C:').slice(0, 1).toUpperCase()
      : '';
    const primaryDrive = drives.find((drive) => drive.driveLetter === systemDrive) || drives[0] || null;

    return {
      hostname: os.hostname(),
      operatingSystem: `${os.type()} ${os.release()}`,
      cpuModel: cpuInformation[0]?.model || t('linux.processador'),
      logicalCpuCount: cpuInformation.length,
      cpuUsage,
      cpuMaxCore: nx.lastMaxCore,
      memoryTotalBytes,
      memoryUsedBytes,
      memoryPercent: memoryTotalBytes ? Math.round((memoryUsedBytes / memoryTotalBytes) * 100) : 0,
      networkConnected,
      temperatureReadings,
      uptimeSeconds: os.uptime(),
      drives,
      primaryDrive,
      version: app.getVersion()
    };
  }

  // "Quem está usando mais agora" (0.11.16): PowerShell só lê números crus em prioridade baixa; a conta é feita aqui
  // (electron/top-processes.cjs), com uma leitura só para pedidos simultâneos.
  const winTopProcesses = require('../top-processes.cjs').createTopProcesses({
    run: async (script, timeout) => (await runPowerShell(script, timeout)).stdout,
    totalMem: () => os.totalmem()
  });
  async function getTopProcesses() {
    if (IS_LINUX) return linux.topProcesses();
    if (process.platform !== 'win32') return { byCpu: [], byMemory: [] };
    return winTopProcesses();
  }
  nx.memoriaDaPlaca = criarMemoriaDaPlaca({ nvidia: lerNvidia, linux: async () => placaDoLinux?.ler(), sensores: getHardwareSensors });
  Object.assign(nx, { getHardwareSensors, getSystemSnapshot, getTemperatureReadings, getTopProcesses, lerNvidia });
};
