/*
 * Processo principal · laboratório: temperatura do processador, estado e medições do laboratório de ajustes.
 */
const { app, powerMonitor } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createLabSystem } = require('../lab-system.cjs');
const NexoLab = require('../../src/lab.js');
const { createLinuxLabSystem } = require('../lab-linux.cjs');
const { createAjustesLinux } = require('../linux/ajustes-lab.cjs');
const { createGameMode } = require('../linux/gamemode.cjs');
const { createMesa } = require('../linux/mesa.cjs');
const { systemTool } = require('../system-path.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const {
    IS_LINUX, crumb, elevate, findGateway, getCpuUsage, getHardwareSensors, getTemperatureReadings, isHybridCpu,
    linux, noteInterruption, registerIpcHandler, runCode, runLabBench, runPowerShellCode, sendToWindow
  } = nx;

  // ---- Laboratório (Otimização extrema, beta) ----
  /**
   * Maior temperatura do processador nas leituras do LibreHardwareMonitor. Ficam de fora os sensores que não são
   * leitura de temperatura: limites e distâncias ("Tj Max", "Distance to TjMax", "warning", "critical", "shutdown").
   */
  function maxTemperature(readings) {
    const values = [];
    for (const device of readings?.devices || []) {
      if (!/cpu/i.test(String(device.type))) continue;
      for (const sensor of device.sensors || []) if (sensor.type === 'Temperature' && Number.isFinite(sensor.value) && sensor.value > 5 && sensor.value < 125 && !/warning|critical|limit|threshold|shutdown|t\s*j\s*max/i.test(String(sensor.name || ''))) values.push(sensor.value);
    }
    return values.length ? Math.max(...values) : null;
  }
  async function readCpuTemperature() {
    const detailed = maxTemperature(await getHardwareSensors().catch(() => null));
    if (Number.isFinite(detailed)) return detailed;
    const acpi = (await getTemperatureReadings().catch(() => ({ acpiSensors: [] }))).acpiSensors.map((sensor) => sensor.celsius).filter((value) => Number.isFinite(value) && value > 5 && value < 125);
    return acpi.length ? Math.max(...acpi) : null;
  }
  const labState = { running: false, signal: null };
  const LAB_BENCH_MS = { disk: 2400, network: 2400, frames: 1500, memory: 1000, aperto: 2000 };
  const labBench = (mode) => runLabBench(mode, LAB_BENCH_MS[mode] || 1200);
  const labBenchSupport = async () => ({ network: Boolean(await findGateway().catch(() => null)) });
  /** Ambiente do laboratório para o TPE (0.11.15): versão do Windows + driver de vídeo (classe de vídeo, 0000), lido a cada 10 min. */
  let labEnvCache = null;
  async function labEnvTag() {
    if (labEnvCache && Date.now() - labEnvCache.at < 10 * 60 * 1000) return labEnvCache.value;
    const result = await runCode('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0000', '/v', 'DriverVersion'], 5000).catch(() => null);
    const gpu = (/DriverVersion\s+REG_SZ\s+([^\r\n]+)/i.exec(result?.stdout || '') || [])[1]?.trim() || '';
    const value = `win ${os.release()}${gpu ? ` | video ${gpu.slice(0, 40)}` : ''}`;
    labEnvCache = { at: Date.now(), value };
    return value;
  }
  // Disco ocupado também suja a referência de "PC parado" (0.11.16): o quiet() do lab olha processador e disco.
  const labDiskBusy = require('../disk-busy.cjs').createDiskBusy({ platform: process.platform, runPowerShell: runPowerShellCode, fs });
  const labDir = path.join(app.getPath('userData'), 'lab');
  const pecasLinux = () => {
    const mesa = createMesa();
    app.on('will-quit', () => { void mesa.fechar(); });
    return { mesa, ajustes: createAjustesLinux({ fs, run: runCode, mesa, gamemode: createGameMode({ run: runCode }), memoria: nx.memoriaLinux, aperto: nx.aperto, pasta: app.getPath('userData'), temPerfis: async () => (await linux.powerProfiles()).length >= 2 }) };
  };
  const labSystem = IS_LINUX ? createLinuxLabSystem({ linux, ...pecasLinux(), pedirGameMode: (liga) => nx.applySettings({ pedirGameMode: liga }), run: runCode, bench: labBench, readTemp: () => readCpuTemperature(), cpuLoad: getCpuUsage, diskBusy: labDiskBusy, onBattery: async () => Boolean(powerMonitor?.isOnBatteryPower?.()), fs, path, dir: labDir }) : createLabSystem({
    run: runCode, nativo: nx.energiaNativa, runPowerShell: runPowerShellCode, diskBusy: labDiskBusy,
    runSync: (file, args, timeout) => execFileSync(systemTool(file), args, { timeout, windowsHide: true, stdio: 'ignore' }),
    bench: labBench, isHybrid: isHybridCpu, benchSupport: labBenchSupport, envTag: labEnvTag,
    readTemp: readCpuTemperature, cpuLoad: getCpuUsage, onBattery: async () => Boolean(powerMonitor?.isOnBatteryPower?.()),
    elevate, fs, path, dir: labDir, exePath: process.execPath, isPackaged: app.isPackaged
  });
  registerIpcHandler('lab:status', async () => ({ running: labState.running, pending: await labSystem.hasPendingLock(), platform: process.platform, space: NexoLab.spaceFor(process.platform).map(({ id, group, label, values, risk, novelty, hidden, what, unit, names, affects, hybrid, senha }) => ({ id, group, label, values, risk, novelty, hidden, what, unit, names, affects, hybrid, senha })) }));
  registerIpcHandler('lab:preflight', async (_event, options) => {
    if (labState.running) throw new Error(t('system.laboratorio.laboratorioJaEstaRodando'));
    // Só leitura: marcar "com senha" aqui mostra o que entraria, sem pedir senha nenhuma.
    labSystem.pelaPessoa?.({ senha: options?.senha === true });
    try { return { ...await labSystem.preflight(), activeGuid: undefined }; } finally { await labSystem.encerrar?.(); }
  });
  registerIpcHandler('lab:run', async (_event, options) => {
    await nx.yieldCortex();
    if (labState.running) throw new Error(t('system.laboratorio.laboratorioJaEstaRodando'));
    if (await nx.rebootTest.active()) throw new Error(t('system.laboratorio.haTesteReinicioAndamentoTermine'));
    if (nx.activeBench) throw new Error(t('system.laboratorio.haTesteDesempenhoAndamento'));
    if (nx.deepAnalysis.isRunning()) throw new Error(t('system.laboratorio.analiseProfundaEstaRodandoEspere'));
    // O motor lê a memória do laboratório da memória eterna do Cortex, migrando antes a cópia local que a tela manda;
    // enquanto a migração não der certo, usa a cópia local (como antes da fusão).
    const source = await nx.cortex.labForRun({ evidence: options?.evidence, tabu: options?.tabu, runs: options?.runs });
    const memory = NexoLab.sanitizeMemory(source.evidence, source.tabu);
    labState.running = true;
    labState.signal = { cancelled: false };
    labSystem.pelaPessoa?.({ senha: options?.senha === true });
    try {
      const result = await NexoLab.run(labSystem, {
        consent: { acknowledged: options?.consent?.acknowledged === true, phrase: String(options?.consent?.phrase || '').slice(0, 40) },
        autonomy: options?.autonomy === 'autonomo' ? 'autonomo' : 'assistido',
        allowRisk: ['baixo', 'moderado', 'alto'].includes(options?.allowRisk) ? options.allowRisk : 'moderado',
        maxArms: Math.max(1, Math.min(48, Math.round(Number(options?.maxArms) || 4))),
        goal: ['jogos', 'geral', 'pesado', 'resposta'].includes(options?.goal) ? options.goal : 'geral',
        combos: Math.max(0, Math.min(8, Math.round(Number(options?.combos) || 0))),
        wild: options?.wild === true,
        limits: { budgetMs: Math.max(5, Math.min(120, Math.round(Number(options?.budgetMin) || 20))) * 60 * 1000 },
        requireRestorePoint: options?.requireRestorePoint !== false,
        evidence: memory.evidence, tabu: memory.tabu, signal: labState.signal,
        emit: (event) => sendToWindow('lab:event', event.type === 'done' ? { type: 'done' } : event)
      });
      // Guardas e falhas do laboratório vão para o registro (cancelar pela pessoa, não).
      if (result.status === 'aborted') noteInterruption('laboratorio', result.reason, { guarda: result.guard || 'erro', ajustes: result.arms.length, aquecimento: result.thermal?.idle ?? null, referencia: Math.max(0, ...Object.values(result.thermal?.reference || {}).filter(Number.isFinite)) || null });
      if (result.restoreFailed) noteInterruption('laboratorio', t('system.laboratorio.naoConseguiVoltarPlanoEnergia'), { etapa: 'restaurar' });
      if (result.noisy) crumb('lab', 'medicoes-ruidosas', String(result.noisy));
      // O que a rodada aprendeu vai para a memória eterna (só acréscimo) e, concluída, vira prova experimental no mapa.
      nx.cortex.labRemember(memory, result, 'pessoa');
      return result;
    } finally {
      await labSystem.encerrar?.();
      labState.running = false;
      labState.signal = null;
    }
  });
  Object.assign(nx, { labBench, labState, labSystem });
};
