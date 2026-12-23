/*
 * Observação do que roda por trás: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/observacao'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { MB, avg, base, classifyProcess, finite, max, min, round } = ctx;
  /* ======================================================================================================
   * Observação: do que roda por trás
   * ==================================================================================================== */
  const PRESENCE_KINDS = new Set(['gravacao', 'rgb', 'audio', 'overlay', 'papel-de-parede', 'virtualizacao', 'mineracao', 'download']);
  const score = (program) => program.cpuAvg * 2 + program.cpuPeak * 0.3 + program.gpuAvg * 1.5 + program.ioAvg / MB + (program.impact === 'presenca' ? 1 : 0);
  function impactOf(program, memoryTotalBytes) {
    if (program.role === 'self' || program.role === 'game' || program.role === 'launcher' || program.role === 'anticheat') return 'nenhum';
    if (program.cpuAvg >= 8 || program.ioAvg >= 20 * MB || program.gpuAvg >= 15) return 'alto';
    if (program.cpuAvg >= 3 || program.cpuPeak >= 20 || program.ioAvg >= 4 * MB || program.gpuAvg >= 5) return 'medio';
    if (program.cpuAvg >= 1 || program.gpuAvg >= 2 || program.ioAvg >= MB) return 'baixo';
    const bigMemory = memoryTotalBytes ? program.memBytes >= Math.max(1.5 * 1024 * MB, memoryTotalBytes * 0.12) : program.memBytes >= 2 * 1024 * MB;
    if (bigMemory) return 'memoria';
    if (PRESENCE_KINDS.has(program.kind)) return 'presenca';
    return 'nenhum';
  }
  const publicProgram = (program) => ({
    name: program.name, label: program.label, role: program.role, kind: program.kind, tip: program.tip, protect: program.protect, settings: program.settings, goto: program.goto,
    known: program.known, count: program.count, cpuAvg: program.cpuAvg, cpuPeak: program.cpuPeak, ioAvg: program.ioAvg, gpuAvg: program.gpuAvg, gpuPeak: program.gpuPeak,
    memBytes: program.memBytes, engine: program.engine, impact: program.impact, spiky: program.spiky, services: program.services
  });

  /**
   * Junta as leituras (a primeira é aquecimento do contador e é descartada) por programa e classifica cada um.
   * `procs` = Map pid → { name, path, window }; `ticks` = leituras já saneadas.
   */
  function summarizeObservation({ ticks = [], procs = new Map(), services = new Map(), probePid = null, selfPids = new Set(), match = null, classify = null, cores = null, memoryTotalBytes = null } = {}) {
    const samples = ticks.filter((tick) => tick && tick.kind === 'tick' && tick.i !== 0);
    const n = samples.length;
    const byPid = new Map();
    const gpuByPid = new Map();
    for (const tick of samples) {
      for (const row of tick.procs || []) {
        const entry = byPid.get(row.pid) || { cpu: [], io: [], mem: 0, present: 0 };
        entry.cpu.push(row.cpu); entry.io.push(row.io); entry.mem = Math.max(entry.mem, row.mem || 0); entry.present += 1;
        byPid.set(row.pid, entry);
      }
      for (const row of tick.gpu || []) {
        const entry = gpuByPid.get(row.pid) || { util: [], d3: [], engines: new Map() };
        entry.util.push(row.util); entry.d3.push(finite(row.d3) ? row.d3 : 0);
        if (row.engine) entry.engines.set(row.engine, (entry.engines.get(row.engine) || 0) + row.util);
        gpuByPid.set(row.pid, entry);
      }
    }
    const programs = new Map();
    const pids = new Set([...byPid.keys(), ...gpuByPid.keys()]);
    for (const pid of pids) {
      const info = procs.get(pid) || { name: `PID ${pid}`, path: null, window: false };
      const cpuRows = byPid.get(pid);
      const gpuRows = gpuByPid.get(pid);
      const gpu3d = gpuRows ? max(gpuRows.d3) || 0 : 0;
      const role = classifyProcess({ ...info, pid }, { selfPids, probePid, services, match, classify, gpu3d });
      const key = role.svchost ? `svchost:${role.label}` : `${role.role}:${role.kind || ''}:${role.label}`.toLowerCase();
      const program = programs.get(key) || { key, name: base(info.name), label: role.label, role: role.role, kind: role.kind || null, tip: role.tip || null, protect: Boolean(role.protect), settings: role.settings || null, goto: role.goto || null, watch: role.watch || null, known: role.known !== false, guessed: Boolean(role.guessed), services: role.services || null, count: 0, cpuSeries: new Array(n).fill(0), ioSeries: new Array(n).fill(0), gpuSeries: new Array(n).fill(0), mem: 0, engine: null, present: 0 };
      program.count += 1;
      program.mem += cpuRows ? cpuRows.mem : 0;
      program.present = Math.max(program.present, cpuRows ? cpuRows.present : 0, gpuRows ? gpuRows.util.length : 0);
      programs.set(key, program);
    }
    // Séries alinhadas por leitura (somando os processos do mesmo programa, como o Gerenciador de Tarefas).
    samples.forEach((tick, index) => {
      const sumBy = new Map();
      for (const row of tick.procs || []) {
        const info = procs.get(row.pid) || { name: `PID ${row.pid}`, path: null, window: false };
        const gpu3d = gpuByPid.get(row.pid) ? max(gpuByPid.get(row.pid).d3) || 0 : 0;
        const role = classifyProcess({ ...info, pid: row.pid }, { selfPids, probePid, services, match, classify, gpu3d });
        const key = role.svchost ? `svchost:${role.label}` : `${role.role}:${role.kind || ''}:${role.label}`.toLowerCase();
        const acc = sumBy.get(key) || { cpu: 0, io: 0, gpu: 0 };
        acc.cpu += row.cpu; acc.io += row.io;
        sumBy.set(key, acc);
      }
      for (const row of tick.gpu || []) {
        const info = procs.get(row.pid) || { name: `PID ${row.pid}`, path: null, window: false };
        const role = classifyProcess({ ...info, pid: row.pid }, { selfPids, probePid, services, match, classify, gpu3d: max(gpuByPid.get(row.pid)?.d3 || []) || 0 });
        const key = role.svchost ? `svchost:${role.label}` : `${role.role}:${role.kind || ''}:${role.label}`.toLowerCase();
        const acc = sumBy.get(key) || { cpu: 0, io: 0, gpu: 0 };
        acc.gpu = Math.min(100, acc.gpu + row.util);
        sumBy.set(key, acc);
      }
      for (const [key, acc] of sumBy) {
        const program = programs.get(key);
        if (!program) continue;
        program.cpuSeries[index] = Math.min(100, acc.cpu);
        program.ioSeries[index] = acc.io;
        program.gpuSeries[index] = acc.gpu;
      }
    });
    for (const [pid, rows] of gpuByPid) {
      const info = procs.get(pid);
      if (!info) continue;
      const top = [...rows.engines.entries()].sort((a, b) => b[1] - a[1])[0];
      for (const program of programs.values()) if (program.name === base(info.name) && top) program.engine = top[0];
    }
    const list = [...programs.values()].map((program) => {
      const cpuAvg = n ? program.cpuSeries.reduce((a, b) => a + b, 0) / n : 0;
      const ioAvg = n ? program.ioSeries.reduce((a, b) => a + b, 0) / n : 0;
      const gpuAvg = n ? program.gpuSeries.reduce((a, b) => a + b, 0) / n : 0;
      const cpuPeak = Math.max(0, ...program.cpuSeries);
      const lastPeak = n >= 2 ? Math.max(program.cpuSeries[n - 1], program.cpuSeries[n - 2]) : 0;
      return { ...program, cpuAvg: round(cpuAvg, 1), cpuPeak: round(cpuPeak, 1), ioAvg: Math.round(ioAvg), ioPeak: Math.round(Math.max(0, ...program.ioSeries)), gpuAvg: round(gpuAvg, 1), gpuPeak: round(Math.max(0, ...program.gpuSeries), 1), memBytes: program.mem, spiky: cpuPeak >= 15 && cpuAvg < cpuPeak / 3, recentSpike: lastPeak >= 15 && lastPeak > cpuAvg * 3 };
    });
    for (const program of list) program.impact = impactOf(program, memoryTotalBytes);
    const totals = (pick) => samples.map(pick);
    const system = {
      cpuAvg: avg(totals((tick) => tick.cpu?.total)), cpuPeak: max(totals((tick) => tick.cpu?.total)),
      dpcAvg: avg(totals((tick) => tick.cpu?.dpc)), dpcPeak: max(totals((tick) => tick.cpu?.dpc)), irqAvg: avg(totals((tick) => tick.cpu?.irq)), irqPeak: max(totals((tick) => tick.cpu?.irq)),
      maxFreqAvg: avg(totals((tick) => tick.cpu?.maxFreq)), perfLimitPeak: max(totals((tick) => tick.cpu?.limit)),
      hardFaultsAvg: avg(totals((tick) => tick.mem?.hardFaults)), hardFaultsPeak: max(totals((tick) => tick.mem?.hardFaults)), availMBMin: min(totals((tick) => tick.mem?.availMB)),
      commitPct: max(samples.map((tick) => (tick.mem?.commit && tick.mem?.limit ? (tick.mem.commit / tick.mem.limit) * 100 : null))),
      diskBusyAvg: avg(totals((tick) => tick.disk?.busy)), diskBusyPeak: max(totals((tick) => tick.disk?.busy)), diskQueueAvg: avg(totals((tick) => tick.disk?.queue)),
      queueAvg: avg(totals((tick) => tick.sys?.queue)), psi: null
    };
    const seconds = samples.length >= 2 ? Math.round((samples[samples.length - 1].t - samples[0].t) / 1000) + 3 : samples.length * 3;
    const role = (name) => list.filter((program) => program.role === name).sort((a, b) => b.cpuAvg + b.gpuAvg - (a.cpuAvg + a.gpuAvg));
    const background = list.filter((program) => program.role === 'background' || (program.role === 'system' && program.watch && (program.cpuAvg >= program.watch.cpu || (program.watch.gpu && program.gpuAvg >= program.watch.gpu))))
      .filter((program) => program.impact !== 'nenhum').sort((a, b) => score(b) - score(a));
    const self = list.filter((program) => program.role === 'self').reduce((acc, program) => ({ cpuAvg: round(acc.cpuAvg + program.cpuAvg, 1), memBytes: acc.memBytes + program.memBytes }), { cpuAvg: 0, memBytes: 0 });
    // O processador "dos outros": o total menos o que a própria medição do Nexo usou.
    system.cpuOthersAvg = finite(system.cpuAvg) ? round(Math.max(0, system.cpuAvg - self.cpuAvg), 1) : null;
    const quem = (pid) => {
      const info = procs.get(pid) || { name: `PID ${pid}`, path: null, window: false };
      const { label, role } = classifyProcess({ ...info, pid }, { selfPids, probePid, services, match, classify, gpu3d: max(gpuByPid.get(pid)?.d3 || []) || 0 });
      const nome = base(info.name);
      return { role, label: role === 'game' || label.toLowerCase() === nome.toLowerCase() ? label : `${label} (${nome})` };
    };
    return {
      seconds, samples: n, cores, system, disputa: ctx.disputaNaPlaca(samples, quem), games: role('game'), launchers: role('launcher'), anticheat: role('anticheat'), self,
      background: background.slice(0, 12).map(publicProgram), quietCount: list.filter((program) => program.role === 'background' && program.impact === 'nenhum').length
    };
  }

  /** Mais tempo quando um pico acabou de aparecer (para confirmar que não foi um instante) — no máximo 2 vezes. */
  function needsMoreTime(ticks, extensions = 0) {
    if (extensions >= 2) return null;
    const samples = ticks.filter((tick) => tick && tick.kind === 'tick' && tick.i !== 0);
    if (samples.length < 4) return null;
    const last = samples.slice(-2);
    const before = samples.slice(0, -2);
    const cpuBefore = avg(before.map((tick) => tick.cpu?.total)) || 0;
    const cpuNow = max(last.map((tick) => tick.cpu?.total)) || 0;
    if (cpuNow >= 30 && cpuNow > cpuBefore * 2) return t('cortex.da.obs.processadorSubiuAgoraObservandoMais');
    const dpcNow = max(last.map((tick) => tick.cpu?.dpc)) || 0;
    if (dpcNow >= 6 && dpcNow > (avg(before.map((tick) => tick.cpu?.dpc)) || 0) * 3) return t('cortex.da.obs.apareceuPicoInterrupcoesDpcConfirmando');
    const diskNow = max(last.map((tick) => tick.disk?.busy)) || 0;
    if (diskNow >= 85 && diskNow > (avg(before.map((tick) => tick.disk?.busy)) || 0) * 2) return t('cortex.da.obs.discoFicouOcupadoAgoraVendo');
    return null;
  }

  /* ======================================================================================================
   * Teste de carga
   * ==================================================================================================== */
  const isLimitSensor = (name) => /warning|critical|limit|threshold|shutdown|t\s*j\s*max|distance/i.test(String(name || ''));
  function cpuSensors(snapshot) {
    const devices = (snapshot?.devices || []).filter((device) => device.type === 'Cpu');
    const sensors = devices.flatMap((device) => device.sensors || []);
    const temps = sensors.filter((sensor) => sensor.type === 'Temperature' && !isLimitSensor(sensor.name) && finite(sensor.value) && sensor.value > 5 && sensor.value < 125);
    const pkg = temps.find((sensor) => /package|tctl|tdie|core max|(?:cpu$)/i.test(sensor.name)) || null;
    const power = sensors.find((sensor) => sensor.type === 'Power' && /package/i.test(sensor.name) && finite(sensor.value));
    const clocks = sensors.filter((sensor) => sensor.type === 'Clock' && /core #?\d+|p-core|e-core/i.test(sensor.name) && finite(sensor.value) && sensor.value > 100);
    return { temp: pkg ? pkg.value : max(temps.map((sensor) => sensor.value)), powerW: power ? power.value : null, clockAvg: avg(clocks.map((sensor) => sensor.value)), clockMax: max(clocks.map((sensor) => sensor.value)) };
  }
  function gpuSensors(snapshot) {
    const devices = (snapshot?.devices || []).filter((device) => /^Gpu/.test(device.type));
    const sensors = devices.flatMap((device) => device.sensors || []);
    const temp = sensors.find((sensor) => sensor.type === 'Temperature' && /core|(?:gpu$)/i.test(sensor.name) && !isLimitSensor(sensor.name) && finite(sensor.value));
    return { temp: temp ? temp.value : null };
  }

  /**
   * Junta o que foi medido no teste: % de desempenho por núcleo (Windows), sensores, pontuação do teste e, na placa de
   * vídeo acordada, link PCIe e motivo do clock baixo (nvidia-smi).
   */
  function summarizeLoad({ ticks = [], phases = {}, sensors = [], bench = {}, nvidia = [], links = [], idleSensors = null, platform = 'win32', linuxFreq = [] } = {}) {
    const inPhase = (name) => { const phase = phases[name]; return phase ? ticks.filter((tick) => tick.t >= phase.start && tick.t <= phase.end) : []; };
    const multi = inPhase('multi');
    const single = inPhase('single');
    const eff = (tick, pick) => (finite(tick.mhz) && tick.mhz > 0 && finite(pick) ? (tick.mhz * pick) / 100 : null);
    const multiClock = multi.map((tick) => eff(tick, avg(tick.cores.filter((core) => (core.busy || 0) >= 50).map((core) => core.perf)) ?? tick.perf));
    const singleClock = single.map((tick) => eff(tick, max(tick.cores.map((core) => core.perf))));
    const third = Math.max(1, Math.floor(multiClock.length / 3));
    const start = avg(multiClock.slice(0, third));
    const end = avg(multiClock.slice(-third));
    const loadSensors = sensors.filter((entry) => entry.phase === 'multi' || entry.phase === 'single').map((entry) => cpuSensors(entry.snapshot));
    const gpuLoadSensors = sensors.filter((entry) => entry.phase === 'gpu').map((entry) => gpuSensors(entry.snapshot));
    const idle = idleSensors ? cpuSensors(idleSensors) : null;
    const nv = nvidia.find((row) => row && finite(row.pcieGen)) || nvidia[0] || null;
    let linuxClock = null;
    if (platform === 'linux' && linuxFreq.length) linuxClock = { multi: avg(linuxFreq.filter((row) => row.phase === 'multi').flatMap((row) => row.values.map((value) => value.mhz))), maxMhz: max(linuxFreq.flatMap((row) => row.values.map((value) => value.maxMhz))) };
    return {
      multiSeconds: phases.multi ? Math.round((phases.multi.end - phases.multi.start) / 1000) : null,
      bench: { single: finite(bench.single) ? round(bench.single, 1) : null, multi: finite(bench.multi) ? round(bench.multi, 1) : null, threads: bench.threads || null },
      clock: {
        allCoreMHz: finite(avg(multiClock)) ? Math.round(avg(multiClock)) : linuxClock?.multi ? Math.round(linuxClock.multi) : null,
        singleMHz: finite(avg(singleClock)) ? Math.round(avg(singleClock)) : null,
        startMHz: finite(start) ? Math.round(start) : null, endMHz: finite(end) ? Math.round(end) : null,
        dropPct: finite(start) && finite(end) && start > 0 ? round(Math.max(0, (1 - end / start) * 100), 1) : null,
        sensorAvgMHz: finite(avg(loadSensors.map((entry) => entry.clockAvg))) ? Math.round(avg(loadSensors.map((entry) => entry.clockAvg))) : null
      },
      limits: { maxFreqMin: min(multi.map((tick) => tick.maxFreq)), maxFreqAvg: avg(multi.map((tick) => tick.maxFreq)), perfLimitPeak: max(multi.map((tick) => tick.limit)), flags: max(multi.map((tick) => tick.flags)) },
      temps: { cpuIdle: idle?.temp ?? null, cpuPeak: max(loadSensors.map((entry) => entry.temp)), cpuPowerPeak: max(loadSensors.map((entry) => entry.powerW)), gpuPeak: max([...gpuLoadSensors.map((entry) => entry.temp), ...nvidia.map((row) => row?.temp)]) },
      gpu: nv ? { pcieGen: nv.pcieGen ?? null, pcieGenMax: nv.pcieGenMax ?? null, pcieGenHostMax: nv.pcieGenHostMax ?? null, pcieWidth: nv.pcieWidth ?? null, pcieWidthMax: nv.pcieWidthMax ?? null, clockMHz: nv.clock ?? null, clockMaxMHz: nv.clockMax ?? null, powerW: nv.power ?? null, powerLimitW: nv.powerLimit ?? null, limits: nv.limits || null, bar1MB: nv.bar1MB ?? null, vramMB: nv.vramMB ?? null } : null,
      links: links.filter((item) => item.link)
    };
  }
  Object.assign(ctx, { cpuSensors, impactOf, needsMoreTime, summarizeLoad, summarizeObservation });
});
