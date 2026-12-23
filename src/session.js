/*
 * Sessões de observação: análise de uma gravação (sistema a 1 Hz, sonda de programas a cada ~5 s, FPS opcional).
 * Cada achado carrega evidência, confiança e LIMITES. Sem FPS, nenhum achado afirma queda de quadros.
 * Funções puras; a coleta fica na interface e no processo principal.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./profiles.js'), require('./bottleneck.js'), require('./tela.js'));
  else root.NexoSession = factory(root.NexoProfiles, root.NexoBottleneck, root.NexoTela);
})(typeof self !== 'undefined' ? self : this, function (Profiles, Bottleneck, Tela) {
  const { t, tp, fmtNumber } = typeof module === 'object' && module.exports ? require('./i18n.js') : self.NexoI18n;
  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const round1 = (value) => Math.round(value * 10) / 10;
  const comma = (value, digits = 0) => fmtNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  // WmiPrvSE responde às consultas da própria sonda do Nexo: não é "programa pesando em segundo plano".
  const IGNORED_PROCESSES = /^(idle|system|registry|memory compression|powershell|pwsh|conhost|nexo.*|dwm|csrss|svchost|audiodg|searchhost|runtimebroker|wmiprvse)$/i;

  /* ---------- Detecção de jogo (heurística por pasta de biblioteca; nunca lê a memória do jogo) ---------- */
  const GAME_FOLDERS = [/\\steamapps\\common\\/i, /\\epic games\\(?!launcher)/i, /\\gog galaxy\\games\\/i, /\\gog games\\/i, /\\riot games\\/i,
    /\\ubisoft game launcher\\games\\/i, /\\ea games\\/i, /\\origin games\\/i, /\\xboxgames\\/i, /\\rockstar games\\/i, /\\blizzard\\/i,
    /\/steamapps\/common\//i, /\/games\/heroic\//i, /\/heroic\/(legendary|gog)?/i, /\/lutris\//i, /\/games\/(epic|gog)\//i];
  const NOT_GAMES = /^(steam|steamwebhelper|heroic|lutris|gamescope|wineserver|explorer\.exe|epicgameslauncher|galaxyclient|riotclientservices|riotclientux|battle\.net|ubisoftconnect|upc|eadesktop|origin|xboxapp|gamingservices|chrome|msedge|firefox|brave|opera|vivaldi|explorer|discord|code|devenv|obs64|launcher|vlc|mpc-hc64|mpc-hc|mpc-be64|potplayermini64|mpv|wmplayer|video\.ui|microsoft\.media\.player|netflix|spotify|powerpnt|winword|excel|acrord32|acrobat|applicationframehost|msedgewebview2|lockapp|searchapp|shellexperiencehost|startmenuexperiencehost|textinputhost|taskmgr|mstsc|vmware|virtualboxvm|teams|ms-teams|zoom)$/i;

  /**
   * Jogo ou não. Sem caminho (o Windows esconde o executável de jogos com anticheat e de alguns da loja), um programa
   * em TELA CHEIA que não é navegador, player ou ferramenta conhecida conta como jogo — antes ele simplesmente não existia.
   */
  function classifyForeground(foreground) {
    if (!foreground || !foreground.name) return { isGame: false, reason: t('cortex.analiseSessao.semProgramaPrimeiroPlano') };
    const name = String(foreground.name);
    if (NOT_GAMES.test(name.replace(/\.exe$/i, ''))) return { isGame: false, reason: t('cortex.analiseSessao.programaConhecidoNaoJogo') };
    if (foreground.path && GAME_FOLDERS.some((pattern) => pattern.test(String(foreground.path)))) return { isGame: true, reason: t('cortex.analiseSessao.estaNumaPastaBibliotecaJogos') };
    if (!foreground.path && foreground.fullscreen === true) return { isGame: true, reason: t('cortex.analiseSessao.telaCheiaCaminhoProtegidoPelo') };
    return { isGame: false, reason: foreground.path ? t('cortex.analiseSessao.naoEstaNumaPastaBiblioteca') : t('cortex.analiseSessao.caminhoProtegidoForaTelaCheia') };
  }

  /* ---------- Estatística ---------- */
  function stats(values) {
    const list = values.filter(finite).sort((a, b) => a - b);
    if (!list.length) return null;
    const at = (p) => list[Math.min(list.length, Math.max(1, Math.ceil((p / 100) * list.length))) - 1];
    return { n: list.length, avg: list.reduce((a, v) => a + v, 0) / list.length, min: list[0], max: list[list.length - 1], p50: at(50), p95: at(95), p99: at(99) };
  }
  const shareOf = (values, predicate) => { const list = values.filter(finite); return list.length ? list.filter(predicate).length / list.length : 0; };

  /** Reduz a série de 1 Hz para buckets de `bucketSeconds` (média; máximo para o núcleo mais ocupado). */
  function compactTimeline(samples, startedAt, bucketSeconds = 5) {
    const buckets = new Map();
    for (const sample of samples) {
      const index = Math.floor((sample.t - startedAt) / (bucketSeconds * 1000));
      if (index < 0) continue;
      const bucket = buckets.get(index) || { n: 0, cpu: [], maxCore: [], mem: [], gpu: [], temp: [], fps: [] };
      bucket.n += 1;
      for (const key of ['cpu', 'maxCore', 'mem', 'gpu', 'temp', 'fps']) if (finite(sample[key])) bucket[key].push(sample[key]);
      buckets.set(index, bucket);
    }
    const avg = (list) => (list.length ? round1(list.reduce((a, v) => a + v, 0) / list.length) : null);
    return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([index, b]) => ({
      s: index * bucketSeconds, cpu: avg(b.cpu), maxCore: b.maxCore.length ? round1(Math.max(...b.maxCore)) : null, mem: avg(b.mem), gpu: avg(b.gpu), temp: avg(b.temp), fps: avg(b.fps)
    }));
  }

  /** Trechos contínuos em que `test` vale por pelo menos `minSeconds`. */
  function episodes(samples, kind, test, value, minSeconds = 8) {
    const out = [];
    let start = null;
    let last = null;
    let peak = null;
    const flush = () => { if (start !== null && last - start >= (minSeconds - 1) * 1000) { out.push({ kind, startMs: start, endMs: last, seconds: Math.round((last - start) / 1000) + 1, peak }); } start = null; peak = null; };
    for (const sample of samples) {
      if (test(sample)) { if (start === null) { start = sample.t; } last = sample.t; const v = value(sample); if (finite(v)) peak = peak === null ? v : Math.max(peak, v); } else flush();
    }
    flush();
    return out;
  }

  /** Segundos em que cada programa esteve em primeiro plano, a partir das leituras da sonda. */
  function foregroundSummary(probes) {
    if (!probes.length) return [];
    const gaps = probes.slice(1).map((probe, i) => probe.t - probes[i].t).filter((gap) => gap > 0 && gap < 60000).sort((a, b) => a - b);
    const step = gaps.length ? gaps[Math.floor(gaps.length / 2)] / 1000 : 5;
    const totals = new Map();
    for (const probe of probes) {
      if (!probe.fg?.name) continue;
      const entry = totals.get(probe.fg.name) || { name: probe.fg.name, seconds: 0, isGame: false };
      entry.seconds += step; entry.isGame = entry.isGame || Boolean(probe.fg.isGame);
      totals.set(probe.fg.name, entry);
    }
    return [...totals.values()].map((entry) => ({ ...entry, seconds: Math.round(entry.seconds) })).sort((a, b) => b.seconds - a.seconds);
  }

  /** Quem pesou fora do primeiro plano: média e presença por programa. */
  function backgroundLoad(probes, field, valueKey, threshold) {
    if (!probes.length) return null;
    const totals = new Map();
    for (const probe of probes) {
      const fgName = probe.fg?.name;
      for (const item of probe[field] || []) {
        if (!item?.name || IGNORED_PROCESSES.test(item.name) || item.name === fgName) continue;
        const entry = totals.get(item.name) || { name: item.name, sum: 0, ticks: 0 };
        if (item[valueKey] >= threshold) { entry.sum += item[valueKey]; entry.ticks += 1; }
        totals.set(item.name, entry);
      }
    }
    const [best] = [...totals.values()].filter((entry) => entry.ticks > 0).map((entry) => ({ name: entry.name, avg: entry.sum / entry.ticks, presence: entry.ticks / probes.length })).sort((a, b) => b.presence * b.avg - a.presence * a.avg);
    return best || null;
  }

  /** Analisa uma sessão gravada e devolve o relatório: o que limitou, achados com evidência, FPS e o custo do próprio Nexo. */
  function analyze(input) {
    const { name = '', profile = 'geral', startedAt, endedAt, samples = [], probes = [], fps = null, overhead = null, hasGpuSensor = false, forcedGame = null, refreshHz = null } = input;
    const durationS = Math.max(0, Math.round((endedAt - startedAt) / 1000));
    const foreground = foregroundSummary(probes);
    const gameEntry = forcedGame ? foreground.find((entry) => entry.name === forcedGame) || { name: forcedGame, seconds: 0, isGame: true } : foreground.find((entry) => entry.isGame && entry.seconds >= 20);
    const game = gameEntry ? { name: gameEntry.name, seconds: gameEntry.seconds } : null;

    // Quando há jogo, os achados valem para os momentos em que ele estava em primeiro plano.
    let active = samples;
    if (game && probes.length) {
      const windows = probes.filter((probe) => probe.fg?.name === game.name).map((probe) => probe.t);
      if (windows.length) active = samples.filter((sample) => windows.some((t) => Math.abs(sample.t - t) <= 3000));
      if (active.length < 15) active = samples;
    }
    const col = (key, list = active) => list.map((sample) => sample[key]);
    const summary = { cpu: stats(col('cpu', samples)), maxCore: stats(col('maxCore', samples)), mem: stats(col('mem', samples)), gpu: stats(col('gpu', samples)), temp: stats(col('temp', samples)), gpuTemp: stats(col('gpuTemp', samples)) };
    // O que limitou (cruza carga do núcleo 3D, clock e energia da GPU, núcleo mais ocupado, FPS x monitor e o PresentMon).
    const limit = Bottleneck ? Bottleneck.summarize(active.map((sample) => ({ ...sample, cpuTemp: sample.temp, cpuClockRatio: sample.clockRatio, refreshHz })), { fps, refreshHz }) : null;
    const activeSeconds = active.length;
    const findings = [];
    const add = (finding) => findings.push({ confidence: 60, limits: [], ...finding });

    if (!samples.length || durationS < 15) {
      add({ id: 'too-short', severity: 'info', title: t('cortex.analiseSessao.sessaoCurtaDemaisConcluir'), detail: t('cortex.analiseSessao.gravePeloMenos1Minuto'), evidence: [t('cortex.analiseSessao.duracaoS', { durationS })], confidence: 90 });
    } else {
      const gpuShare = shareOf(col('gpu'), (v) => v >= 95);
      const gpuHigh = shareOf(col('gpu'), (v) => v >= 90);
      const coreShare = shareOf(col('maxCore'), (v) => v >= 95);
      const cpuShare = shareOf(col('cpu'), (v) => v >= 90);
      const memShare = shareOf(col('mem'), (v) => v >= 90);
      const cpuAvg = summary.cpu?.avg ?? 0;
      const fpsLimit = fps ? [] : [t('cortex.analiseSessao.semFpsMedido')];

      // Achados da placa de vídeo usam o lado da GPU (a RAM no limite ao mesmo tempo não apaga o da GPU).
      const verdict = limit?.verdict === 'limite-de-quadros' ? 'limite-de-quadros' : limit?.gpuVerdict;
      const gpuEvidence = [t('cortex.analiseSessao.gpu95OuMaisTempo', { gpuShare: comma(gpuShare * 100) }), t('cortex.analiseSessao.nucleoMaisOcupado95Ou', { coreShare: comma(coreShare * 100), cpuAvg: comma(cpuAvg) })];
      if (finite(limit?.gpu?.clockRatioP50)) gpuEvidence.push(t('cortex.analiseSessao.clockGpuCargaMaximoDela', { clockRatioP50: comma(limit.gpu.clockRatioP50 * 100) }));
      if (finite(limit?.gpu?.powerPctP50)) gpuEvidence.push(t('cortex.analiseSessao.energiaGpuCargaLimite', { powerPctP50: comma(limit.gpu.powerPctP50) }));
      if (finite(limit?.gpu?.frameBoundShare)) gpuEvidence.push(t('cortex.analiseSessao.quadrosSeguradosPelaGpuPresentmon', { frameBoundShare: comma(limit.gpu.frameBoundShare * 100) }));
      if (hasGpuSensor && verdict === 'gpu-baixo-clock') {
        add({ id: 'gpu-low-clock', severity: 'warn', title: t('cortex.analiseSessao.gpuMarcou100MasTrabalhou'), detail: t('cortex.analiseSessao.contadorUsoDizOcupadaMas'),
          evidence: gpuEvidence, limits: [t('cortex.analiseSessao.usoGpuWindowsMedeTempo'), ...fpsLimit], confidence: 70 });
      } else if (hasGpuSensor && verdict === 'gpu-calor') {
        add({ id: 'gpu-thermal', severity: 'warn', title: t('cortex.analiseSessao.placaVideoFoiSeguradaPelo'), detail: t('cortex.analiseSessao.gpuQuenteDriverReduziuClock'),
          evidence: [...gpuEvidence, finite(summary.gpuTemp?.max) ? t('cortex.analiseSessao.temperaturaGpuPicoC', { max: comma(summary.gpuTemp.max) }) : t('cortex.analiseSessao.driverInformouLimitacaoTemperatura')], limits: fpsLimit, confidence: 72 });
      } else if (hasGpuSensor && verdict === 'gpu-vram') {
        add({ id: 'gpu-vram', severity: 'warn', title: t('cortex.analiseSessao.memoriaVideoEncheu'), detail: t('cortex.analiseSessao.memoriaPlacaCheiaTexturasVao'),
          evidence: [t('cortex.analiseSessao.memoriaVideoPico', { vramPctMax: comma(limit.gpu.vramPctMax ?? 0) }), ...gpuEvidence.slice(0, 1)], limits: fpsLimit, confidence: 74 });
      } else if (verdict === 'limite-de-quadros') {
        add({ id: 'frame-cap', severity: 'info', title: t('cortex.analiseSessao.fpsFicouLimiteQuadros'), detail: t('cortex.analiseSessao.quadrosFicaramColadosTaxaMonitor'),
          evidence: [t('cortex.analiseSessao.fpsMedioMonitorHz', { avgFps: comma(fps?.avgFps ?? 0), refreshHz: comma(refreshHz ?? 0) })], confidence: 76 });
      } else if (hasGpuSensor && ['gpu', 'gpu-energia'].includes(verdict) && coreShare < 0.3) {
        add({ id: 'gpu-limited', severity: 'warn', title: verdict === 'gpu-energia' ? t('cortex.analiseSessao.placaVideoTrabalhouMaximoEnergia') : t('cortex.analiseSessao.placaVideoFicouLimite'),
          detail: t(verdict === 'gpu-energia' ? 'cortex.analiseSessao.gpuTetoEnergia' : 'cortex.analiseSessao.gpuNoMaximo'),
          evidence: gpuEvidence, limits: fpsLimit, confidence: fps?.gpuBoundShare >= 0.5 ? 85 : finite(limit?.gpu?.clockRatioP50) ? 74 : 66 });
      }
      if (coreShare >= 0.35 && gpuHigh < 0.5 && cpuAvg < 75) {
        add({ id: 'cpu-thread-limited', severity: 'warn', title: t('cortex.analiseSessao.nucleoProcessadorFicouLimite'), detail: t('cortex.analiseSessao.unicoNucleoChegouMaximoEnquanto'),
          evidence: [t('cortex.analiseSessao.nucleoMaisOcupado95Ou2', { coreShare: comma(coreShare * 100) }), t('cortex.analiseSessao.usoTotalMedioCpu', { cpuAvg: comma(cpuAvg) }), hasGpuSensor ? t('cortex.analiseSessao.gpu90OuMaisTempo', { gpuHigh: comma(gpuHigh * 100) }) : t('cortex.analiseSessao.semSensorGpuComparar')], limits: fpsLimit, confidence: fps?.cpuBoundShare >= 0.5 ? 80 : hasGpuSensor ? 66 : 50 });
      }
      if (cpuShare >= 0.25) {
        add({ id: 'cpu-saturated', severity: cpuShare >= 0.5 ? 'bad' : 'warn', title: t('cortex.analiseSessao.processadorFicouSaturado'), detail: t('cortex.analiseSessao.usoTotalPassou90Boa'),
          evidence: [t('cortex.analiseSessao.cpu90OuMaisTempo', { cpuShare: comma(cpuShare * 100), cpuAvg: comma(cpuAvg) })], confidence: 74 });
      }
      // Um segundo de pico não marca a sessão: precisa de 10% do tempo acima de 90% ou 5 s seguidos acima de 96%.
      const memSpikes = episodes(active, 'memory', (s) => finite(s.mem) && s.mem >= 96, (s) => s.mem, 5);
      if (memShare >= 0.1 || memSpikes.length) {
        add({ id: 'memory-pressure', severity: memShare >= 0.3 ? 'bad' : 'warn', title: t('cortex.analiseSessao.memoriaChegouLimite'), detail: t('cortex.analiseSessao.poucaRamLivreWindowsUsa'),
          evidence: [t('cortex.analiseSessao.ram90OuMaisTempo', { memShare: comma(memShare * 100), max: comma(summary.mem?.max ?? 0) })], confidence: 72 });
      }
      // temp = temperatura do PROCESSADOR (a da GPU fica em gpuTemp e tem achado próprio).
      const heat = episodes(samples, 'thermal', (s) => finite(s.temp) && s.temp >= 90, (s) => s.temp, 15);
      const throttle = episodes(samples, 'throttle', (s) => finite(s.clockRatio) && s.clockRatio <= 0.78 && s.cpu >= 70 && finite(s.temp) && s.temp >= 80, (s) => Math.round(s.clockRatio * 100), 10);
      if (heat.length || throttle.length) {
        const evidence = [];
        if (heat.length) evidence.push(tp('cortex.analiseSessao.trechosQuentes', heat.length, { pico: comma(Math.max(...heat.map((e) => e.peak))) }));
        if (throttle.length) evidence.push(tp('cortex.analiseSessao.trechosClock', throttle.length));
        add({ id: 'thermal', severity: 'warn', title: t('cortex.analiseSessao.calorPodeTerLimitadoDesempenho'), detail: t('cortex.analiseSessao.temperaturaAltaOuQuedaFrequencia'), evidence, limits: [t('cortex.analiseSessao.indicioNaoProvaClockTambem')], confidence: throttle.length ? 66 : 58 });
      }
      const bgCpu = backgroundLoad(probes, 'cpu', 'cpu', 5);
      if (bgCpu && bgCpu.avg >= 8 && bgCpu.presence >= 0.4) {
        add({ id: 'background-load', severity: 'warn', title: t('cortex.analiseSessao.pesouSegundoPlano', { name: bgCpu.name }), detail: t('cortex.analiseSessao.programaNaoEstavaPrimeiroPlano'),
          evidence: [t('cortex.analiseSessao.mediaCpuLeituras', { name: bgCpu.name, avg: comma(bgCpu.avg), presence: comma(bgCpu.presence * 100) })], limits: [t('cortex.analiseSessao.percentualTotalCpuMedidoCada')], confidence: 70 });
      }
      const bgGpu = backgroundLoad(probes, 'gpu', 'util', 10);
      if (bgGpu && bgGpu.avg >= 15 && bgGpu.presence >= 0.3) {
        add({ id: 'gpu-other-process', severity: 'info', title: t('cortex.analiseSessao.tambemUsouGpu', { name: bgGpu.name }), detail: t('cortex.analiseSessao.outroProgramaDividiuPlacaVideo'),
          evidence: [t('cortex.analiseSessao.mediaUsoGpuLeituras', { name: bgGpu.name, avg: comma(bgGpu.avg), presence: comma(bgGpu.presence * 100) })], limits: [t('cortex.analiseSessao.contadorWindowsProgramaMotorGpu')], confidence: 60 });
      }
      if (fps) {
        if (fps.p1LowFps < 0.6 * fps.avgFps) add({ id: 'fps-stutter', severity: 'warn', title: t('cortex.analiseSessao.quadrosVariaramBastante'), detail: t('cortex.analiseSessao.1BaixoFicouBemAbaixo'),
          evidence: [t('cortex.analiseSessao.fpsMedio1Baixo0', { avgFps: comma(fps.avgFps), p1LowFps: comma(fps.p1LowFps), p01LowFps: comma(fps.p01LowFps) }), tp('cortex.analiseSessao.quadrosLentos', fps.stutterCount)], confidence: 76 });
        if (fps.avgFps < 30) add({ id: 'fps-low', severity: 'warn', title: t('cortex.analiseSessao.fpsMedioFicouBaixo'), detail: t('cortex.analiseSessao.abaixo30QuadrosSegundoMovimento'), evidence: [t('cortex.analiseSessao.fpsMedioQuadros', { avgFps: comma(fps.avgFps), frames: fps.frames })], confidence: 80 });
      } else if (game) {
        add({ id: 'no-fps', severity: 'info', title: t('cortex.analiseSessao.fpsTempoQuadroNaoForam'), detail: t('cortex.analiseSessao.ativeMedirFpsPresentmonProxima'), evidence: [t('cortex.analiseSessao.jogoDetectado', { name: game.name })], confidence: 90 });
      }
      // O caminho do quadro até a tela, o Alt+Tab, as sobreposições e os dois blocos do processador (0.11.20).
      for (const achado of Tela?.achados({ samples, active, probes, jogo: game?.name ?? null, fps, hz: refreshHz }) ?? []) add(achado);
      if (!findings.some((f) => f.severity !== 'info')) {
        add({ id: 'ok', severity: 'info', title: t('cortex.analiseSessao.nenhumGargaloEvidenteMedicoesSistema'), detail: t('cortex.analiseSessao.cpuGpuMemoriaTemperaturaFicaram'), evidence: [t('cortex.analiseSessao.segundosAnalisados', { segundos: activeSeconds })], limits: fpsLimit, confidence: 70 });
      }
    }

    const ranked = Profiles ? Profiles.rankFindings(profile, findings) : findings;
    const headline = ranked.filter((f) => f.severity !== 'info').slice(0, 2).map((f) => f.title);
    return {
      meta: { name, profile, startedAt, endedAt, durationS, samples: samples.length, probes: probes.length, hasGpuSensor, hasFps: Boolean(fps), activeSeconds },
      summary, game, foreground: foreground.slice(0, 8), findings: ranked,
      bottleneck: limit ? { verdict: limit.verdict, label: limit.label, explain: Bottleneck.explain(limit), limiter: limit.limiter, gpu: limit.gpu, cpu: limit.cpu } : null,
      background: { cpu: backgroundLoad(probes, 'cpu', 'cpu', 5), gpu: backgroundLoad(probes, 'gpu', 'util', 10) },
      fps, overhead,
      conclusion: headline.length ? `${headline.join('. ')}.` : t('cortex.analiseSessao.nenhumGargaloEvidenteMedicoesSistema2'),
      limits: t(fps ? 'cortex.analiseSessao.medidoComFps' : 'cortex.analiseSessao.medidoSemFps')
    };
  }

  return { analyze, classifyForeground, stats, compactTimeline, episodes, foregroundSummary, backgroundLoad };
});
