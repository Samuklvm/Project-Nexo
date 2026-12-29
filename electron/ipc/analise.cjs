/*
 * Processo principal · análise profunda: placa de vídeo, testes de memória e disco em worker e qualidade da rede.
 */
const { app, powerMonitor } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { nvidiaSmi } = require('../system-path.cjs');
const NexoSessionRules = require('../../src/session.js');
const DeepScan = require('../deep-scan.cjs');
const { doColetor: ssdDoColetor } = require('../deep-scan/ssd.cjs');
const { createDeepAnalysis, createLinuxSystemReader } = require('../deep-run.cjs');
const { t } = require('../../src/i18n.js');
const NetDoctor = require('../net-doctor.cjs');
const { createUsbDissector } = require('../usb-dissector.cjs');

module.exports = function instalar(nx) {
  const {
    IS_LINUX, connectTime, crumb, execFileAsync, findGateway, getHardwareSensors, labState, library, linux,
    listDrives, listStartupItems, probe, readSystemFacts, registerIpcHandler, runCode, runCpuBench,
    runPowerShellCode, sendToWindow, workerFile
  } = nx;
  const DEEP_FILE = () => path.join(app.getPath('userData'), 'analise-profunda.json');
  /** nvidia-smi com a placa acordada: link PCIe (atual, o da placa e o do slot), clock, energia, motivo do clock baixo e BAR1. */
  async function deepNvidia() {
    if (nx.nvidiaSmiFile === undefined) nx.nvidiaSmiFile = nvidiaSmi();
    if (!nx.nvidiaSmiFile) return [];
    const query = (fields) => execFileAsync(nx.nvidiaSmiFile, [`--query-gpu=${fields}`, '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000, maxBuffer: 64 * 1024 }).then((out) => String(out.stdout || '').trim().split(/\r?\n/).filter(Boolean).map((line) => line.split(',').map((cell) => cell.trim()))).catch(() => []);
    const value = (cell) => { const n = Number(cell); return Number.isFinite(n) ? n : null; };
    const [main, extra, memory] = await Promise.all([
      query('pcie.link.gen.current,pcie.link.gen.max,pcie.link.width.current,pcie.link.width.max,clocks.gr,clocks.max.gr,temperature.gpu,power.draw,power.limit,clocks_throttle_reasons.active,memory.total'),
      query('pcie.link.gen.gpumax,pcie.link.gen.hostmax'),
      execFileAsync(nx.nvidiaSmiFile, ['-q', '-d', 'MEMORY'], { windowsHide: true, timeout: 5000, maxBuffer: 256 * 1024 }).then((out) => String(out.stdout || '')).catch(() => '')
    ]);
    const bar1 = DeepScan.parseBar1(memory);
    return main.map((cells, index) => {
      const bits = /^0x[0-9a-f]+$/i.test(cells[9] || '') ? Number.parseInt(cells[9], 16) : null;
      return {
        pcieGen: value(cells[0]), pcieGenSlotMax: value(cells[1]), pcieWidth: value(cells[2]), pcieWidthMax: value(cells[3]), clock: value(cells[4]), clockMax: value(cells[5]), temp: value(cells[6]), power: value(cells[7]), powerLimit: value(cells[8]),
        limits: bits === null ? null : { power: Boolean(bits & 0x4 || bits & 0x80), thermal: Boolean(bits & 0x20 || bits & 0x40), hardware: Boolean(bits & 0x8) },
        vramMB: value(cells[10]), pcieGenMax: value(extra[index]?.[0]), pcieGenHostMax: value(extra[index]?.[1]) ?? value(cells[1]), bar1MB: index === 0 ? bar1 : null
      };
    });
  }
  /** Os limites de energia e o giro das ventoinhas, só para ler: NVIDIA pelo nvidia-smi, AMD no Linux pelo /sys. */
  async function limitesDaPlaca() {
    if (!nx.nvidiaSmiFile) return nx.placaDoLinux?.limites() ?? null;
    const { stdout } = await execFileAsync(nx.nvidiaSmiFile, ['--query-gpu=power.limit,power.default_limit,power.max_limit,fan.speed', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 });
    return DeepScan.lerLimites(stdout);
  }
  /*
   * Testes da verificação completa. Cada um roda num worker (o app continua respondendo), para na hora com o Cancelar e
   * devolve só medidas. O de disco grava numa pasta temporária do próprio app e apaga no fim.
   */
  const MEMTEST_WORKER = workerFile('memtest.cjs');
  const DISKTEST_WORKER = workerFile('disktest.cjs');
  function deepWorker(file, workerData, { signal, onProgress } = {}) {
    return new Promise((resolve) => {
      if (signal?.aborted) { resolve(null); return; }
      let worker;
      try { worker = new Worker(file, { workerData }); } catch { resolve(null); return; }
      let settled = false;
      const finish = (value) => { if (settled) return; settled = true; signal?.removeEventListener?.('abort', stop); worker.terminate().catch(() => {}); resolve(value); };
      const stop = () => finish(null);
      signal?.addEventListener?.('abort', stop, { once: true });
      worker.on('message', (message) => {
        if (message?.kind === 'progress') { try { onProgress?.(message); } catch { /* tela fechada */ } }
        else if (message?.kind === 'done') finish(message);
      });
      worker.once('error', () => finish(null));
      worker.once('exit', () => finish(null));
    });
  }
  /** Rede por ~45 s: série de conexões ao roteador e à internet ao mesmo tempo, mais o diagnóstico de DNS e proxy. */
  async function deepNetQuality({ signal, onProgress } = {}) {
    const Deep = require('../../src/deep-analysis.js');
    const gateway = await findGateway().catch(() => null);
    const say = (text) => { try { onProgress?.({ text }); } catch { /* tela fechada */ } };
    const series = async (host, port, count, gapMs, contar) => {
      const values = [];
      let lost = 0;
      for (let i = 0; i < count && !signal?.aborted; i += 1) {
        // eslint-disable-next-line no-await-in-loop -- um pacote de cada vez (em paralelo mediria a fila)
        const us = await connectTime(host, port);
        if (Number.isFinite(us)) values.push(us / 1000); else lost += 1;
        if (contar && i % 10 === 0) say(t('cortex.da.passo.medindoRedePacotes', { feitos: i, total: count }));
        // eslint-disable-next-line no-await-in-loop -- pausa entre as tentativas, como num jogo (cancelar acorda na hora)
        await new Promise((resolve) => {
          const timer = setTimeout(done, gapMs);
          function done() { clearTimeout(timer); signal?.removeEventListener?.('abort', done); resolve(); }
          signal?.addEventListener?.('abort', done, { once: true });
        });
      }
      return Deep.summarizePings(values, lost);
    };
    const internetHost = await (async () => {
      for (const [host, port] of [['1.1.1.1', 443], ['8.8.8.8', 443]]) { // NOSONAR: DNS públicos (Cloudflare e Google) só para medir o ping até a internet
        // eslint-disable-next-line no-await-in-loop -- tenta o segundo só se o primeiro não respondeu
        for (let attempt = 0; attempt < 3 && !signal?.aborted; attempt += 1) if (Number.isFinite(await connectTime(host, port))) return [host, port];
        if (signal?.aborted) return null;
      }
      return null;
    })();
    const [local, remote] = await Promise.all([
      gateway ? series(gateway.host, gateway.port, 90, 350, false) : null,
      // Sem resposta nenhuma da internet: vira "100% perdido" (o diagnóstico abaixo confirma se é bloqueio ou queda).
      internetHost ? series(internetHost[0], internetHost[1], 90, 350, true) : Deep.summarizePings([], 6)
    ]);
    if (signal?.aborted) return null;
    say(t('cortex.da.passo.conferindoDns'));
    let doctor = null;
    try { doctor = NetDoctor.analyze(await nx.netDoctor.measure()); } catch { doctor = null; }
    return { gateway: local, internet: remote, doctor: doctor ? { checks: doctor.checks, fixes: doctor.fixes } : null };
  }
  /** O disco lido como um jogo lê. O arquivo é apagado pelo Windows quando o coletor acaba, mesmo cancelado no meio. */
  async function caminhoDoSsd(dir, sizeMB, { signal, onProgress }) {
    onProgress?.({ phase: 'jogo' });
    return execFileAsync(nx.coletor, ['--ssd-path', dir, String(sizeMB)], { windowsHide: true, timeout: 45000, signal }).then((r) => ssdDoColetor(r.stdout), () => null);
  }
  const usbDissector = createUsbDissector({ fs, path, coletor: async () => (await runCode(nx.coletor, ['--usb-map'], 15000)).stdout });
  const deepAnalysis = createDeepAnalysis({
    platform: process.platform, runPowerShellCode, spawnFn: spawn,
    saudeDosDiscos: () => nx.leituras.saude(), reinicioPendente: () => nx.reinicioSeguro.pendente(),
    portasUsb: () => usbDissector.ler(), ftpm: () => nx.ftpm.ler(), aparelhos: () => nx.pnp.ler(), inchando: () => nx.memoriaDoPc.inchando(),
    linuxCollector: IS_LINUX ? DeepScan.createLinuxCollector({ fs, path, os, run: (file, args) => runCode(file, args) }) : null,
    linuxProcesses: IS_LINUX ? () => linux.processSample() : null,
    linuxSystem: IS_LINUX ? createLinuxSystemReader({ fs }) : null,
    sensors: () => getHardwareSensors(), nvidia: deepNvidia, limitesDaPlaca,
    bench: (mode, ms) => runCpuBench(mode, ms, 'deep'),
    cancelBench: () => { if (nx.activeBench) { nx.activeBench.cancelled = true; for (const worker of nx.activeBench.workers) worker.terminate(); } },
    facts: readSystemFacts, startup: listStartupItems, drives: listDrives,
    screenDisplays: () => { try { return require('electron').screen.getAllDisplays().map((display) => ({ hz: Math.round(display.displayFrequency || 0) || null, width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor), internal: display.internal === true })); } catch { return []; } },
    selfPids: () => new Set([process.pid, ...(typeof app.getAppMetrics === 'function' ? app.getAppMetrics().map((metric) => metric.pid) : []), probe.pid?.()].filter(Boolean)),
    match: (exePath) => library.matchPath(exePath), classify: NexoSessionRules.classifyForeground,
    onBattery: () => Boolean(powerMonitor?.isOnBatteryPower?.()),
    gpuWake: (ms) => sendToWindow('analysis:gpu-wake', { ms }),
    emit: (progress) => sendToWindow('analysis:progress', progress),
    memoryTotal: () => os.totalmem(),
    freeMemory: () => os.freemem(),
    memtest: ({ totalMB, ms, signal, onProgress }) => deepWorker(MEMTEST_WORKER, { totalMB, ms }, { signal, onProgress }),
    diskTest: async ({ signal, onProgress }) => {
      const dir = path.join(app.getPath('userData'), 'teste-disco');
      // Nunca enche o disco: com menos de 2 GB livres o teste grava menos; com menos de 600 MB, não grava.
      let freeMB = null;
      try { const st = await fs.statfs(app.getPath('userData')); freeMB = (Number(st.bavail) * Number(st.bsize)) / 1048576; } catch { freeMB = null; }
      if (freeMB !== null && freeMB < 600) return null;
      const sizeMB = freeMB !== null && freeMB < 2048 ? 64 : 256;
      try {
        const medido = await deepWorker(DISKTEST_WORKER, { dir, sizeMB, smallCount: 300, ms: 40000 }, { signal, onProgress });
        return medido?.ok && !IS_LINUX ? { ...medido, caminho: await caminhoDoSsd(dir, sizeMB, { signal, onProgress }) } : medido;
      }
      finally {
        // Cancelado no meio, o worker não chega a apagar: apaga aqui.
        for (const name of ['nexo-teste-disco.tmp', 'nexo-teste-disco-4k.tmp']) await fs.rm(path.join(dir, name), { force: true }).catch(() => {});
      }
    },
    netQuality: (options) => deepNetQuality(options),
    store: {
      load: async () => JSON.parse(await fs.readFile(DEEP_FILE(), 'utf8')),
      save: async (data) => { const file = DEEP_FILE(); await fs.writeFile(`${file}.tmp`, JSON.stringify(data)); await fs.rename(`${file}.tmp`, file); }
    }
  });
  registerIpcHandler('analysis:deep-run', async () => {
    await nx.yieldCortex();
    if (labState.running) throw new Error(t('cortex.da.passo.labMedindo'));
    if (nx.activeBench) throw new Error(t('cortex.da.passo.desempenhoAndamento'));
    if (await nx.rebootTest.active()) throw new Error(t('cortex.da.passo.reinicioAndamento'));
    const result = await deepAnalysis.run();
    crumb('analise', result?.cancelled ? 'profunda-cancelada' : 'profunda', result?.findings ? String(result.findings.length) : '');
    nx.cortex.observeDeep(result, 'pessoa'); // os achados entram na memória do Cortex (só ids e gravidade)
    return result;
  });
  registerIpcHandler('analysis:deep-cancel', async () => deepAnalysis.cancel());
  registerIpcHandler('analysis:deep-status', async () => deepAnalysis.status());
  registerIpcHandler('analysis:usb-ports', async () => usbDissector.ler());
  registerIpcHandler('analysis:deep-last', async () => deepAnalysis.last());
  Object.assign(nx, { deepAnalysis });
};
