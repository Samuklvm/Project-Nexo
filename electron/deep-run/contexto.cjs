/*
 * Estado, progresso e coleta: parte de electron/deep-run.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { t, fmtNumber } = require('../../src/i18n.js');
const { daVerificacao } = require('../drivers/pnp.cjs');

module.exports = function instalar(ctx) {
  const { Deep, GPU_STRESS_MS, Hardware, LOAD_MULTI_MS, LOAD_SINGLE_MS, Scan, deps, wait } = ctx;
  const {
    platform = process.platform, now = Date.now, sleep = wait,
    runPowerShellCode, spawnFn, linuxCollector = null, linuxProcesses = null, linuxSystem = null,
    saudeDosDiscos = async () => null, reinicioPendente = async () => null, portasUsb = async () => null, ftpm = async () => null, aparelhos = async () => null, inchando = () => [],
    sensors = async () => null, nvidia = async () => [], limitesDaPlaca = async () => null, bench = async () => null, cancelBench = () => {}, facts = async () => null,
    startup = async () => null, drives = async () => [], screenDisplays = () => [], selfPids = () => new Set(),
    match = null, classify = null, onBattery = () => false, gpuWake = () => {}, emit = () => {}, store = null, memoryTotal = () => null,
    // Testes da verificação completa (cada um recebe { signal, onProgress } e devolve o resultado, ou null).
    memtest = async () => null, diskTest = async () => null, netQuality = async () => null, freeMemory = () => null
  } = deps;
  ctx.current = null;

  /* ---------------- estado do progresso ---------------- */
  function snapshot(state) {
    return {
      runId: state.id, status: state.status, stageIndex: state.stageIndex, total: Deep.STAGES.length,
      stages: Deep.STAGES.map((stage, index) => ({ id: stage.id, label: stage.label, state: index < state.stageIndex ? 'done' : index === state.stageIndex && state.status === 'running' ? 'active' : state.status === 'done' ? 'done' : 'pending' })),
      nodes: { ...state.nodes }, names: { ...(state.names || {}) }, action: state.action, facts: state.facts.slice(-5), elapsedMs: now() - state.startedAt, minMs: Deep.MIN_TOTAL_MS,
      extended: state.extended, observed: state.observed, error: state.error || null
    };
  }
  const push = (state) => { try { emit(snapshot(state)); } catch { /* tela fechada */ } };
  const setAction = (state, text) => { state.action = text; push(state); };
  const node = (state, id, value) => {
    const order = { pending: 0, seen: 1, active: 2, done: 3, warn: 3 };
    // O veredito de uma etapa (algo para ajustar) fica: o teste de carga reacende a peça, mas ela volta amarela.
    if (value === 'warn') state.verdicts[id] = 'warn';
    const next = value === 'done' && state.verdicts[id] === 'warn' ? 'warn' : value;
    if (next === 'active' || (order[next] || 0) >= (order[state.nodes[id]] || 0) || state.nodes[id] === 'active') state.nodes[id] = next;
  };
  const fact = (state, nodeId, text, level = 'info') => { if (text) { state.facts.push({ node: nodeId, text: String(text).slice(0, 160), level }); push(state); } };
  const cancelled = (state) => state.cancel === true;
  /** Espera um passo, mas volta na hora se a análise for cancelada (o passo termina sozinho em segundo plano). */
  const until = (state, promise) => Promise.race([Promise.resolve(promise).catch(() => null), state.aborted]);

  /** Espera o resto do tempo mínimo da etapa, mostrando as descobertas aos poucos (cancelável). */
  async function pace(state, stageStart, minMs, reveal = []) {
    const items = reveal.filter(Boolean);
    const step = items.length ? Math.max(500, (minMs - (now() - stageStart)) / (items.length + 1)) : 0;
    for (const item of items) {
      if (cancelled(state)) return;
      await until(state, sleep(Math.min(step, Math.max(0, minMs - (now() - stageStart)))));
      if (typeof item === 'function') item(); else fact(state, item.node, item.text, item.level);
    }
    while (!cancelled(state) && now() - stageStart < minMs) await sleep(Math.min(400, minMs - (now() - stageStart)));
  }

  /* ---------------- coleta ---------------- */
  const comUsb = (inventario, usb) => (inventario ? { ...inventario, usb } : inventario);
  async function collectInventory() {
    if (platform === 'linux' && linuxCollector) return comUsb(...await Promise.all([linuxCollector.inventory(), portasUsb()]));
    if (platform !== 'win32') return null;
    const [result, saude, usb] = await Promise.all([runPowerShellCode(Scan.INVENTORY_SCRIPT, 60000), saudeDosDiscos(), portasUsb()]);
    return comUsb(Scan.parseInventory(result.stdout, saude), usb);
  }
  async function collectHealth() {
    if (platform === 'linux' && linuxCollector) return { ...await linuxCollector.health(), inchando: inchando() };
    if (platform !== 'win32') return null;
    const [result, tpm] = await Promise.all([runPowerShellCode(Scan.HEALTH_SCRIPT, 60000), quiet(ftpm())]);
    const health = Scan.parseHealth(result.stdout);
    return health && { ...health, ftpm: tpm, inchando: inchando() };
  }
  const quiet = (promise) => Promise.resolve(promise).catch(() => null);

  /** Descobertas ao vivo durante a observação: jogo reconhecido e quem está pesando. */
  function liveObservation(state, ticks, procs, services, probePid, cores) {
    const summary = Deep.summarizeObservation({ ticks, procs, services, probePid, selfPids: state.selfPids, match, classify, cores, memoryTotalBytes: memoryTotal() });
    state.liveSummary = summary;
    for (const game of summary.games) if (!state.announced.has(`g:${game.label}`)) { state.announced.add(`g:${game.label}`); fact(state, null, t('cortex.da.passo.abertoJogoFicaForaLista', { label: game.label }), 'info'); }
    for (const program of summary.background.filter((item) => item.impact === 'alto' || item.impact === 'medio')) {
      if (state.announced.has(`b:${program.label}`)) continue;
      state.announced.add(`b:${program.label}`);
      const what = program.cpuAvg >= 1 ? t('cortex.da.passo.processador', { pct: fmtNumber(program.cpuAvg) }) : program.ioAvg >= 1048576 ? t('cortex.da.passo.mbSDisco', { ioAvg: Math.round(program.ioAvg / 1048576) }) : t('cortex.da.passo.placaVideo', { pct: fmtNumber(program.gpuAvg) });
      const who = program.kind === 'desconhecido' ? program.label : `${program.label} (${program.name})`;
      fact(state, null, `${who}: ${what}`, 'warn');
    }
    const done = state.observed?.done || 0;
    setAction(state, t('cortex.da.passo.observandoRodaTrasLeitura', { done, of: state.observed?.of || 30 }));
  }

  /** Observação do que roda por trás: no Windows, o PowerShell residente; no Linux, /proc a cada 3 s. */
  async function observe(state) {
    const ticks = [];
    const procs = new Map();
    let services = new Map();
    let probePid = null;
    let cores = null;
    // Verificação completa: 30 leituras (~90 s), até 40 quando algo acabou de aparecer e precisa ser confirmado.
    const baseTicks = 30;
    const maxTicks = 40;
    const stageStart = now();
    if (platform === 'win32') {
      let resolveEnd;
      const ended = new Promise((resolve) => { resolveEnd = resolve; });
      let limit = baseTicks;
      const stream = Scan.streamScript({
        spawnFn, script: Scan.OBSERVE_SCRIPT, env: { NEXO_TICKS: String(maxTicks), NEXO_WAIT_MS: '3000' }, timeoutMs: 220000,
        onLine: (line) => {
          const parsed = Scan.parseObserveLine(line);
          if (!parsed) return;
          if (parsed.kind === 'meta') {
            services = parsed.services; probePid = parsed.self; cores = parsed.cores;
            for (const [pid, info] of parsed.procs) { procs.set(pid, info); }
            return;
          }
          if (parsed.kind === 'end') { resolveEnd(); return; }
          if (parsed.kind !== 'tick') return;
          for (const [pid, info] of parsed.fresh) procs.set(pid, info);
          ticks.push(parsed);
          const done = ticks.filter((tick) => tick.i !== 0).length;
          state.observed = { done, of: limit, seconds: Math.round((now() - stageStart) / 1000) };
          liveObservation(state, ticks, procs, services, probePid, cores);
          if (done >= limit) {
            const reason = limit < maxTicks ? Deep.needsMoreTime(ticks, (limit - baseTicks) / 5) : null;
            if (reason) { limit += 5; state.extended = reason; fact(state, null, reason, 'info'); state.observed.of = limit; push(state); }
            else resolveEnd();
          }
        }
      });
      const flags = { finished: false };
      const watchdog = (async () => {
        while (!cancelled(state) && !flags.finished) { await sleep(300); }
        resolveEnd();
      })();
      await Promise.race([ended, stream.done]);
      flags.finished = true;
      stream.stop();
      await watchdog;
    } else if (platform === 'linux' && linuxProcesses) {
      let previous = null;
      let previousCpu = null;
      let limit = baseTicks;
      for (let i = 0; i <= maxTicks && !cancelled(state); i += 1) {
        const at = now();
        const [sample, system] = await until(state, Promise.all([quiet(linuxProcesses()), quiet(linuxSystem ? linuxSystem() : null)])) || [];
        if (cancelled(state)) break;
        const rows = [];
        if (previous && sample) {
          const seconds = Math.max(0.5, (at - previous.at) / 1000);
          const count = Math.max(1, cores || require('os').cpus().length);
          for (const proc of sample.values()) {
            const before = previous.map.get(proc.pid);
            if (!before) continue;
            const pct = ((proc.ticks - before.ticks) / 100 / seconds / count) * 100;
            if (pct > 0.2 || proc.rssPages > 50000) rows.push({ pid: proc.pid, cpu: Math.round(pct * 100) / 100, io: 0, mem: proc.rssPages * 4096 });
          }
        }
        if (sample) for (const proc of sample.values()) if (!procs.has(proc.pid)) procs.set(proc.pid, { name: proc.name, path: null, window: false });
        const cpuNow = system?.cpu || null;
        let cpuTick = { total: null, dpc: null, irq: null };
        if (previousCpu && cpuNow) {
          const total = cpuNow.total - previousCpu.total;
          if (total > 0) cpuTick = { total: (1 - (cpuNow.idle - previousCpu.idle) / total) * 100, dpc: ((cpuNow.softirq - previousCpu.softirq) / total) * 100, irq: ((cpuNow.irq - previousCpu.irq) / total) * 100 };
        }
        previousCpu = cpuNow;
        previous = sample ? { map: sample, at } : previous;
        ticks.push({ kind: 'tick', i, t: at, procs: rows.toSorted((a, b) => b.cpu - a.cpu).slice(0, 40), gpu: [], cpu: cpuTick, mem: { availMB: system?.availMB ?? null, hardFaults: system?.majorFaults ?? null }, disk: { busy: system?.diskBusy ?? null }, sys: {}, psi: system?.psi || null });
        const done = ticks.filter((tick) => tick.i !== 0).length;
        state.observed = { done, of: limit, seconds: Math.round((now() - stageStart) / 1000) };
        liveObservation(state, ticks, procs, services, probePid, cores);
        if (done >= limit) {
          const reason = limit < maxTicks ? Deep.needsMoreTime(ticks, (limit - baseTicks) / 5) : null;
          if (!reason) break;
          limit += 5; state.extended = reason; fact(state, null, reason, 'info');
        }
        await until(state, sleep(3000));
      }
    }
    return { ticks, procs, services, probePid, cores };
  }

  /** Teste de carga do processador: todos os núcleos por 75 s e um só por 15 s, com sensores a cada 3 s. */
  async function loadTest(state, gpuRead) {
    const phases = {};
    const sensorReads = [];
    const ticks = [];
    const linuxFreq = [];
    const benchOut = {};
    const readSensors = async (phase) => { const snapshotValue = await until(state, quiet(sensors())); if (snapshotValue) sensorReads.push({ phase, snapshot: snapshotValue }); };
    const idleSensors = await until(state, quiet(sensors()));
    let stream = null;
    if (platform === 'win32') stream = Scan.streamScript({ spawnFn, script: Scan.LOAD_SCRIPT, env: { NEXO_TICKS: '110' }, timeoutMs: 160000, onLine: (line) => { const parsed = Scan.parseLoadLine(line); if (parsed?.kind === 'tick') ticks.push(parsed); } });
    const freq = { on: true };
    const freqLoop = platform === 'linux' && linuxCollector ? (async () => {
      while (freq.on && !cancelled(state)) {
        const values = await until(state, quiet(linuxCollector.frequencies()));
        const at = now();
        const phase = Object.entries(phases).find(([, range]) => at >= range.start && (!range.end || at <= range.end))?.[0] || 'idle';
        if (values) linuxFreq.push({ phase, values });
        await sleep(1000);
      }
    })() : null;
    try {
      await sleep(1500);
      if (cancelled(state)) return null;
      node(state, 'cpu', 'active');
      phases.multi = { start: now() };
      const multi = bench('multi', LOAD_MULTI_MS);
      const multiSensors = (async () => {
        for (let i = 0; i < LOAD_MULTI_MS / 3000 && !cancelled(state); i += 1) {
          await sleep(3000);
          await readSensors('multi');
          const cpu = Deep.summarizeLoad({ sensors: sensorReads.slice(-1) }).temps;
          const left = Math.max(0, Math.round((LOAD_MULTI_MS - (now() - phases.multi.start)) / 1000));
          setAction(state, t('cortex.da.passo.todosNucleosMaximoFaltamS', { cpuPeak: Number.isFinite(cpu?.cpuPeak) ? ` · ${Math.round(cpu.cpuPeak)} °C` : '', left }));
        }
      })();
      setAction(state, t('cortex.da.passo.todosNucleosMaximoSegundos', { seconds: Math.round(LOAD_MULTI_MS / 1000) }));
      const multiResult = await until(state, quiet(multi));
      await until(state, multiSensors);
      phases.multi.end = now();
      benchOut.multi = multiResult?.mopsPerSec ?? null;
      benchOut.threads = multiResult?.threads ?? null;
      if (cancelled(state)) return null;
      setAction(state, t('cortex.da.passo.nucleoSoVerTurbo'));
      phases.single = { start: now() };
      const single = bench('single', LOAD_SINGLE_MS);
      await sleep(2500);
      await readSensors('single');
      const singleResult = await until(state, quiet(single));
      phases.single.end = now();
      benchOut.single = singleResult?.mopsPerSec ?? null;
      node(state, 'cpu', 'done');
    } finally {
      freq.on = false;
      stream?.stop();
      if (freqLoop !== null) await until(state, freqLoop);
      if (cancelled(state)) cancelBench();
    }
    // A placa de vídeo já foi medida acordada na etapa de vídeo (link PCIe, clock e motivo do clock baixo).
    for (const entry of gpuRead?.sensors || []) sensorReads.push(entry);
    return Deep.summarizeLoad({ ticks, phases, sensors: sensorReads, bench: benchOut, nvidia: gpuRead?.nvidia || [], links: gpuRead?.links || [], idleSensors, platform, linuxFreq });
  }

  /** Placa de vídeo sob carga (~45 s): a tela desenha um sombreador pesado e o Nexo lê temperatura, clock e energia. */
  async function gpuStress(state) {
    const samples = [];
    const sensorEntries = [];
    let nvidiaRows = [];
    let links = [];
    const started = now();
    try { gpuWake(GPU_STRESS_MS); } catch { /* sem janela: só o que os sensores mostrarem */ }
    await until(state, sleep(2500));
    let linkDone = false;
    while (!cancelled(state) && now() - started < GPU_STRESS_MS) {
      const [rows, snap, linkOut] = await until(state, Promise.all([quiet(nvidia()), quiet(sensors()), !linkDone && platform === 'win32' ? quiet(runPowerShellCode(Scan.LINK_SCRIPT, 20000)) : null])) || [];
      if (cancelled(state)) break;
      if (linkOut && !linkDone) { linkDone = true; links = Scan.parseLinks(linkOut.stdout).map((item) => ({ name: Hardware.cleanName(item.name), link: Hardware.decodeLink(item.link) })); }
      const nv = Array.isArray(rows) ? rows.find((row) => row && Number.isFinite(row.temp)) || rows[0] : null;
      if (Array.isArray(rows) && rows.length) nvidiaRows = rows;
      if (snap) sensorEntries.push({ phase: 'gpu', snapshot: snap });
      const sensorTemp = snap ? Deep.summarizeLoad({ sensors: [{ phase: 'gpu', snapshot: snap }] }).temps?.gpuPeak : null;
      const sample = { t: now() - started, temp: Number.isFinite(nv?.temp) ? nv.temp : sensorTemp ?? null, clock: nv?.clock ?? null, power: nv?.power ?? null, powerLimit: nv?.powerLimit ?? null, limits: nv?.limits || null };
      if (Number.isFinite(sample.temp) || Number.isFinite(sample.clock)) samples.push(sample);
      const parts = [Number.isFinite(sample.temp) ? `${Math.round(sample.temp)} °C` : null, Number.isFinite(sample.clock) ? `${sample.clock} MHz` : null, Number.isFinite(sample.power) ? `${Math.round(sample.power)} W` : null].filter(Boolean);
      const left = Math.max(0, Math.round((GPU_STRESS_MS - (now() - started)) / 1000));
      setAction(state, t('cortex.da.passo.placaVideoTrabalhandoFaltamS', { parts: parts.length ? ` · ${parts.join(' · ')}` : '', left }));
      await until(state, sleep(3000));
    }
    const limites = cancelled(state) ? null : await quiet(limitesDaPlaca()); // com a placa ainda quente
    try { gpuWake(0); } catch { /* já parou */ }
    const vendor = (state.profile?.gpus || []).find((item) => item.discrete)?.vendor || null;
    const stress = Deep.summarizeGpuStress({ samples, seconds: Math.round((now() - started) / 1000), vendor });
    return { stress: stress && { ...stress, limites }, nvidia: nvidiaRows, links, sensors: sensorEntries };
  }

  /** Script com parâmetro (sempre por variável de ambiente, nunca montando código a partir de texto). */
  function scriptWithEnv(script, env, timeoutMs) {
    const lines = [];
    const stream = Scan.streamScript({ spawnFn, script, env, timeoutMs, onLine: (line) => lines.push(line) });
    return stream.done.then(() => lines.join('\n'));
  }

  /** Os drivers das peças principais, pelo coletor; sem ele, pelo PowerShell (bem mais lento). */
  async function lerDrivers() {
    const lista = await aparelhos();
    return Scan.parseDrivers(lista ? JSON.stringify(daVerificacao(lista)) : (await runPowerShellCode(Scan.DRIVERS_SCRIPT, 90000)).stdout);
  }

  /** Throttle do texto de ação vindo dos testes (o worker manda progresso várias vezes por segundo). */
  const actionEvery = (state, ms = 900) => { let last = 0; return (text) => { const at = now(); if (at - last >= ms) { last = at; setAction(state, text); } }; };
  Object.assign(ctx, {
    actionEvery, cancelBench, cancelled, classify, collectHealth, collectInventory, diskTest, drives, fact, facts,
    freeMemory, gpuStress, gpuWake, lerDrivers, loadTest, match, memoryTotal, memtest, netQuality, node, now, observe,
    onBattery, pace, platform, push, quiet, reinicioPendente, screenDisplays, scriptWithEnv, selfPids, setAction,
    sleep, snapshot, startup, store, until
  });
};
