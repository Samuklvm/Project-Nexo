/*
 * Processo principal · testes de desempenho: os workers que sempre terminam (processador, rajada, latência, disco,
 * quadros, timer e memória), o gateway da rede e o teste de CPU com dono.
 */
const { app, powerMonitor, utilityProcess } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const nodeNet = require('net');
const { workerResult, runWorkers, latencyPair } = require('../bench-worker.cjs');
const { createAperto } = require('../linux/aperto.cjs');
const { createMemoriaLinux } = require('../linux/zram-mglru.cjs');
const { t } = require('../../src/i18n.js');
const APP_DIR = path.join(__dirname, '..', '..'); // a pasta do app (a do main.cjs): os caminhos continuam relativos a ela

module.exports = function instalar(nx) {
  const { errorLog, getHardwareSensors, registerIpcHandler, runCode } = nx;

  /*
   * Trabalhos de medição em arquivos próprios (electron/workers/*.cjs), nunca código montado em texto (nada de eval).
   * Ficam fora do app.asar (asarUnpack no package.json) porque o worker_threads lê o arquivo direto do disco.
   */
  const workerFile = (name) => path.join(APP_DIR, 'electron', 'workers', name).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  // ---- Benchmark curto de CPU (experimento A/B do plano de energia) ----
  // Carga determinística de inteiros; mede iterações por segundo em cada worker. Sempre iniciado pelo usuário.
  const BENCH_WORKER = workerFile('bench.cjs');
  // Rajadas: 30 ms de trabalho depois de 70 ms parado, repetido. Mede o quão rápido o processador "acorda" e acelera,
  // que é o que planos e políticas de energia mais mudam (resposta a cliques, carregamentos curtos, quadros irregulares).
  const BURST_WORKER = workerFile('burst.cjs');
  /*
   * Latência para acordar um núcleo: um trabalhador dorme (Atomics.wait sem prazo) e o outro o acorda depois de uma pausa
   * de 0,5 a 3 ms, medindo a ida e volta no próprio relógio. Isso é o que estados ociosos, estacionamento de núcleos e
   * dicas de latência mudam (e não depende da resolução do timer do Windows, porque o acordar vem de um aviso, não do relógio).
   * Pontuação: quanto maior, mais rápido (1.000.000 / média do percentil 50 e 90 em µs).
   */
  const LATENCY_WORKER = workerFile('latency.cjs');
  /*
   * Disco: gravações de 4 KB com fsync (a gravação só termina quando o disco confirma) num arquivo de 4 MB do próprio
   * laboratório, com pausas de 3, 30 e 150 ms entre elas, para o SSD/link ter tempo de entrar em economia. Mede o que as
   * opções de energia de SATA, NVMe e PCI Express mudam: o atraso da primeira operação depois de uma pausa.
   * Pontuação: 1.000.000 / média em µs. O arquivo é apagado no fim da sessão.
   */
  const DISK_WORKER = workerFile('disk.cjs');
  /*
   * Ritmo de quadros: simula um jogo a 60 quadros por segundo. Cada quadro faz a mesma quantidade de trabalho e depois
   * espera o próximo quadro (o processador fica livre e pode baixar a frequência, como num jogo de verdade).
   * Pontuação: 1000 / percentil 95 do tempo de trabalho por quadro em ms (os quadros lentos é que dão engasgo).
   */
  const FRAMES_WORKER = workerFile('frames.cjs');
  /* Precisão do timer: pede para dormir 1 ms e mede quanto passou de verdade. Pontuação: 1000 / (atraso médio + p95) em ms. */
  const TIMER_WORKER = workerFile('timer.cjs');
  /* Latência da memória: percorre 32 MB em ordem aleatória (cada leitura depende da anterior, sem ajuda do cache). Pontuação: leituras por µs. */
  const MEMORY_WORKER = workerFile('memory.cjs');
  /* Memória apertada, só no Linux: páginas por ms com mais dados do que cabem no grupo dele (electron/linux/aperto.cjs). */
  const memoriaLinux = createMemoriaLinux({ fs });
  const aperto = process.platform === 'linux' ? createAperto({ fs, run: runCode, memoria: memoriaLinux, abrir: abrirAperto }) : null;
  function abrirAperto() {
    const filho = utilityProcess.fork(workerFile('aperto.cjs'), [], { serviceName: 'Nexo Aperto', stdio: 'ignore' });
    const saiu = new Promise((_, reject) => { filho.once('exit', () => reject(new Error('aperto-saiu'))); });
    saiu.catch(() => { /* sair depois da resposta é o normal */ });
    return new Promise((resolve, reject) => {
      saiu.catch(reject);
      filho.once('spawn', () => resolve({
        pid: filho.pid, encerrar: () => { filho.kill(); },
        pedir: (dados) => Promise.race([saiu, new Promise((pronto) => { filho.once('message', pronto); filho.postMessage(dados); })])
      }));
    });
  }
  nx.activeBench = null;
  let framesWork = 0;
  const PRIVATE_IP = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d{1,3}\.\d{1,3}(\.\d{1,3})?$/;
  let gatewayProbe = null;
  async function findGateway() {
    if (gatewayProbe) return gatewayProbe;
    gatewayProbe = (async () => {
      if (process.platform !== 'win32') return null;
      const result = await runCode('route', ['print', '-4', '0.0.0.0']).catch(() => ({ stdout: '' }));
      const line = String(result.stdout).split(/\r?\n/).map((row) => row.trim().split(/\s+/)).find((cols) => cols[0] === '0.0.0.0' && cols[1] === '0.0.0.0' && PRIVATE_IP.test(cols[2] || ''));
      if (!line) return null;
      for (const port of [80, 443, 53]) if (Number.isFinite(await connectTime(line[2], port))) return { host: line[2], port };
      return null;
    })();
    const found = await gatewayProbe;
    if (!found) gatewayProbe = null; // sem roteador agora: tenta de novo na próxima vez
    return found;
  }
  function connectTime(host, port) {
    return new Promise((resolve) => {
      const start = performance.now();
      const socket = nodeNet.connect({ host, port });
      const done = (value) => { socket.destroy(); resolve(value); };
      socket.setTimeout(800, () => done(null));
      socket.once('connect', () => done((performance.now() - start) * 1000));
      socket.once('error', () => done(null));
    });
  }
  const BENCH_WATCHDOG_MARGIN_MS = 60000; // folga além da duração pedida antes de dar o worker como travado
  function runWorker(source, workerData, state) {
    const worker = new Worker(source, { workerData });
    state.workers.push(worker);
    return workerResult(worker, { state, watchdogMs: (Number(workerData?.ms) || 0) + BENCH_WATCHDOG_MARGIN_MS });
  }

  /** Testes extras do laboratório. A pontuação segue a regra dos outros: maior é melhor. */
  async function runLabBench(mode, ms) {
    if (!['latency', 'disk', 'frames', 'timer', 'memory', 'network', 'aperto'].includes(mode)) return runCpuBench(mode, ms);
    if (nx.activeBench) throw new Error(t('system.bench.jaExisteTesteAndamento'));
    const state = { workers: [], cancelled: false };
    nx.activeBench = state;
    let diskProbeFile = null;
    try {
      if (mode === 'latency') {
        const buffer = new SharedArrayBuffer(8);
        const waker = await latencyPair(() => runWorker(LATENCY_WORKER, { role: 'sleeper', buffer }, state), () => runWorker(LATENCY_WORKER, { role: 'waker', buffer, ms }, state));
        const us = Math.max(0.05, (waker.p50 + waker.p90) / 2);
        return { mode, threads: 2, ms, mopsPerSec: 1e6 / us, detail: waker };
      }
      if (mode === 'frames') {
        // Trabalho fixo por quadro (~5 ms neste PC): calibrado uma vez e igual em todas as medições da sessão.
        if (!framesWork) framesWork = Math.max(20000, Math.round((await runWorker(FRAMES_WORKER, { calibrate: true }, state)).perMs * 5));
        const result = await runWorker(FRAMES_WORKER, { ms, work: framesWork }, state);
        return { mode, threads: 1, ms, mopsPerSec: 1000 / Math.max(0.01, result.p95), detail: result };
      }
      if (mode === 'timer') {
        const result = await runWorker(TIMER_WORKER, { ms }, state);
        return { mode, threads: 1, ms, mopsPerSec: 1000 / Math.max(0.01, result.meanMs + result.p95), detail: result };
      }
      if (mode === 'memory') {
        const result = await runWorker(MEMORY_WORKER, { ms }, state);
        return { mode, threads: 1, ms, mopsPerSec: result.readsPerUs, detail: result };
      }
      if (mode === 'aperto') {
        const result = await aperto.medir(ms);
        return { mode, threads: 1, ms, mopsPerSec: result.porMs, detail: result };
      }
      if (mode === 'network') {
        const target = await findGateway();
        if (!target) throw new Error(t('system.bench.semRoteadorRedeLocalMedir'));
        const times = [];
        const end = performance.now() + ms;
        while (performance.now() < end && !state.cancelled) {
          const value = await connectTime(target.host, target.port);
          if (Number.isFinite(value)) times.push(value);
          await new Promise((resolve) => { setTimeout(resolve, 120); });
        }
        if (state.cancelled) throw new Error(t('system.bench.testeCancelado'));
        times.sort((a, b) => a - b);
        if (times.length < 3) throw new Error(t('system.bench.roteadorParouResponder'));
        const p50 = times[Math.floor(times.length / 2)];
        const p90 = times[Math.min(times.length - 1, Math.floor(times.length * 0.9))];
        return { mode, threads: 0, ms, mopsPerSec: 1e6 / Math.max(1, (p50 + p90) / 2), detail: { samples: times.length, p50, p90 } };
      }
      const dir = path.join(app.getPath('userData'), 'lab');
      await fs.mkdir(dir, { recursive: true });
      diskProbeFile = path.join(dir, `disk-probe-${crypto.randomUUID()}.bin`);
      const result = await runWorker(DISK_WORKER, { file: diskProbeFile, ms }, state);
      return { mode, threads: 1, ms, mopsPerSec: 1e6 / Math.max(1, result.meanUs), detail: result };
    } finally {
      try {
        await Promise.all(state.workers.map((worker) => worker.terminate()));
        if (diskProbeFile) await fs.rm(diskProbeFile, { force: true });
      } finally { nx.activeBench = null; }
    }
  }

  /** Processador híbrido (núcleos P e E): os sensores mostram "P-Core"/"E-Core"; sem sensores, o modelo da Intel entrega. */
  async function isHybridCpu() {
    const sensors = await getHardwareSensors().catch(() => null);
    const names = (sensors?.devices || []).filter((device) => device.type === 'Cpu').flatMap((device) => (device.sensors || []).map((sensor) => sensor.name));
    if (names.some((name) => /\bE-Core\b/i.test(name))) return true;
    if (names.some((name) => /\bCore #\d+/i.test(name))) {
      const model = os.cpus()[0]?.model || '';
      return /Core\(TM\) Ultra|1[2-4]th Gen Intel|i[3579]-1[2-4]\d{3}/i.test(model) ? true : false;
    }
    return null;
  }

  /** owner 'deep': o teste da análise profunda (a vigia da verificação do Cortex não conta esse como "ocupado"). */
  async function runCpuBench(mode, ms, owner = null) {
    if (nx.activeBench) throw new Error(t('system.bench.jaExisteTesteAndamento'));
    const threads = mode === 'multi' ? Math.max(1, os.cpus().length - 1) : 1;
    const state = { workers: [], cancelled: false, owner };
    nx.activeBench = state;
    try {
      const results = await runWorkers(state, threads, () => new Worker(mode === 'burst' ? BURST_WORKER : BENCH_WORKER, { workerData: { ms } }), { watchdogMs: ms + BENCH_WATCHDOG_MARGIN_MS });
      const mopsPerSec = results.reduce((sum, item) => sum + item.iterations / item.seconds, 0) / 1e6;
      return { mode, threads, ms, mopsPerSec };
    } catch (error) {
      // Worker que morreu sem resultado ou travou: o teste falha (e não fica preso); fica no registro de erros.
      if (error?.benchFailed) errorLog.record({ source: 'principal', level: 'aviso', message: error.message, context: { etapa: 'teste-de-desempenho', modo: mode, dono: owner || 'pessoa' } });
      throw error;
    } finally {
      nx.activeBench = null;
      for (const worker of state.workers) worker.terminate();
    }
  }

  registerIpcHandler('bench:cpu', async (_event, options) => {
    const mode = options?.mode;
    if (!['single', 'multi', 'burst'].includes(mode)) throw new Error(t('system.bench.modoTesteInvalido'));
    await nx.yieldCortex();
    if (nx.labState.running) throw new Error(t('system.bench.laboratorioEstaMedindoAgoraEspere'));
    const ms = Math.min(3000, Math.max(200, Math.round(Number(options.ms) || 1200)));
    return runCpuBench(mode, ms);
  });
  registerIpcHandler('bench:local', async (_event, options) => {
    const mode = options?.mode;
    if (!['memory', 'disk'].includes(mode)) throw new Error(t('system.bench.modoTesteInvalido'));
    await nx.yieldCortex();
    if (nx.labState.running) throw new Error(t('system.bench.laboratorioEstaMedindoAgoraEspere'));
    const ms = Math.min(2000, Math.max(200, Math.round(Number(options.ms) || 1000)));
    return runLabBench(mode, ms);
  });
  registerIpcHandler('bench:cancel', async () => {
    if (nx.activeBench) {
      nx.activeBench.cancelled = true;
      for (const worker of nx.activeBench.workers) worker.terminate();
    }
    return { ok: true };
  });
  registerIpcHandler('system:power-source', async () => ({ onBattery: Boolean(powerMonitor?.isOnBatteryPower?.()) }));
  Object.assign(nx, { aperto, memoriaLinux, connectTime, findGateway, isHybridCpu, runCpuBench, runLabBench, workerFile });
};
