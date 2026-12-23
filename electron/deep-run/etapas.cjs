/*
 * Etapas da análise: parte de electron/deep-run.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { t, tp, fmtNumber, fmtDate } = require('../../src/i18n.js');

module.exports = function instalar(ctx) {
  const {
    Deep, HISTORY_LIMIT, Hardware, MEMTEST_MS, Scan, actionEvery, cancelBench, cancelled, classify, collectHealth,
    collectInventory, diskTest, drives, fact, facts, freeMemory, gpuStress, gpuWake, loadTest, match, memoryTotal,
    memtest, netQuality, node, now, observe, onBattery, pace, platform, publicHealth, publicProfile, publicTests,
    push, quiet, reinicioPendente, runPowerShellCode, screenDisplays, scriptWithEnv, selfPids, setAction, sleep, startup, store,
    until
  } = ctx;
  /* ---------------- etapas ---------------- */
  function textoDoDisco(p) {
    if (p.phase === 'jogo') return t('cortex.da.passo.lendoComoJogo');
    return p.phase === 'seq' ? t('cortex.da.passo.gravandoDiscoMb', { mb: p.mb }) : t('cortex.da.passo.gravacoesPequenasConfirmadas', { done: p.done });
  }
  const AREA_NODE = { processador: 'cpu', memoria: 'memory', video: 'gpu', disco: 'disk', windows: 'windows', energia: 'windows', fundo: 'windows', rede: 'network' };
  const levelOf = (findings, areas) => {
    const relevant = findings.filter((item) => areas.includes(item.area));
    if (relevant.some((item) => item.severity === 'alta' || item.severity === 'media')) return 'warn';
    return 'done';
  };
  const topLine = (findings, areas) => findings.filter((item) => areas.includes(item.area) && (item.severity === 'alta' || item.severity === 'media')).slice(0, 2).map((item) => ({ text: item.title, level: 'warn' }));
  const okLine = (findings, areas) => findings.filter((item) => areas.includes(item.area) && item.severity === 'ok').slice(0, 1).map((item) => ({ text: item.title, level: 'ok' }));
  const numero = (value) => (Number.isFinite(value) ? fmtNumber(value) : '—');
  const monthYear = (iso) => { const at = Date.parse(iso || ''); return Number.isFinite(at) ? fmtDate(at, { month: 'short', year: 'numeric' }).replace('.', '') : null; };

  function finishCancelled(state) {
    state.status = 'cancelled';
    setAction(state, t('cortex.da.passo.analiseCancelada'));
    return { cancelled: true };
  }

  /** options.origem 'cortex': a verificação que o Cortex fez sozinho (o relatório diz isso na tela). */
  async function run(options = {}) {
    if (ctx.current) throw Object.assign(new Error(t('cortex.da.passo.analiseProfundaJaEstaRodando')), { motivo: 'ocupado' });
    const origem = options && options.origem === 'cortex' ? 'cortex' : 'pessoa';
    const state = { id: `${now().toString(36)}`, status: 'running', startedAt: now(), stageIndex: 0, nodes: Object.fromEntries(Deep.NODES.map((item) => [item.id, 'pending'])), action: t('cortex.da.passo.comecando'), facts: [], extended: null, observed: null, cancel: false, announced: new Set(), selfPids: new Set(), verdicts: {} };
    state.aborted = new Promise((resolve) => { state.onAbort = () => resolve(null); });
    state.abort = typeof AbortController === 'function' ? new AbortController() : { signal: { aborted: false }, abort() { this.signal.aborted = true; } };
    ctx.current = state;
    const stage = (index, text) => { state.stageIndex = index; push(state); if (text) setAction(state, text); return now(); };
    try {
      state.selfPids = selfPids() || new Set();
      push(state);
      // Saúde, fatos, inicialização, discos e drivers correm em paralelo desde já; cada etapa usa o seu quando chega a vez.
      const healthP = quiet(collectHealth());
      const esperaP = quiet(reinicioPendente());
      const factsP = quiet(facts());
      const startupP = quiet(startup());
      const drivesP = quiet(drives());
      const driversP = platform === 'win32' ? quiet(runPowerShellCode(Scan.DRIVERS_SCRIPT, 90000).then((out) => Scan.parseDrivers(out.stdout))) : Promise.resolve(null);
      const battery = Boolean(onBattery());
      const signal = state.abort.signal;

      // 1. Peças
      let stageStart = now();
      node(state, 'board', 'active'); node(state, 'cpu', 'active');
      setAction(state, t('cortex.da.passo.lendoProcessadorPlacaMaeMemoria'));
      const inventory = await until(state, quiet(collectInventory()));
      if (cancelled(state)) return finishCancelled(state);
      if (inventory && Array.isArray(inventory.displays)) {
        // No Linux o modo atual vem do Electron (o /sys só tem a lista de modos). A ordem das telas difere entre os
        // dois, então o casamento é pela resolução nativa, e só quando uma única tela do Electron bate.
        const electron = screenDisplays() || [];
        for (const display of inventory.displays) {
          if (display.hz || !display.maxWidth) continue;
          const same = electron.filter((item) => item.width === display.maxWidth && item.height === display.maxHeight);
          if (same.length === 1) Object.assign(display, { hz: same[0].hz, width: same[0].width, height: same[0].height });
        }
      }
      const profile = Hardware.identify(inventory || {}, { now: now() });
      state.profile = profile;
      try { state.names = Hardware.shortNames(profile); } catch { state.names = {}; }
      const lines = Hardware.factLines(profile);
      const cpuText = lines.find((line) => line.node === 'cpu')?.text;
      const boardText = lines.find((line) => line.node === 'board')?.text;
      const chip = profile.board?.chipset;
      await pace(state, stageStart, Deep.STAGES[0].minMs, [
        cpuText && { node: 'cpu', text: cpuText },
        () => { node(state, 'cpu', 'done'); setAction(state, t('cortex.da.passo.decodificandoChipsetPlacaMae')); },
        boardText && { node: 'board', text: boardText },
        chip && { node: 'board', text: `${chip.id}: ${chip.pcie || chip.ddr}${chip.cpuOc === false ? t('cortex.da.passo.semOverclockProcessador') : ''}` },
        () => {
          node(state, 'board', 'done');
          for (const id of ['memory', 'gpu', 'disk', 'network', 'windows']) { node(state, id, 'seen'); }
          push(state);
        }
      ]);
      if (cancelled(state)) return finishCancelled(state);
      const [health, factsValue, drivesValue, espera] = await until(state, Promise.all([healthP, factsP, drivesP, esperaP])) || [];
      if (cancelled(state)) return finishCancelled(state);
      if (health && espera?.lido) health.rebootPending = { ...health.rebootPending, motivos: espera.motivos };
      const systemLetter = String(process.env.SystemDrive || 'C:').slice(0, 1).toUpperCase();
      const drivesMarked = (drivesValue || []).map((drive) => ({ ...drive, system: platform === 'win32' ? drive.driveLetter === systemLetter : drive.driveLetter === '/' || drive.id === '/' }));
      const tests = { memtest: null, gpuStress: null, diskTest: null, drivers: null, network: null, during: null };
      const provisional = (extra = {}) => Deep.buildFindings({ profile, health, facts: factsValue, drives: drivesMarked, startup: null, onBattery: battery, now: now(), ...tests, ...extra });

      // 2. Memória: o teste de estabilidade (padrões gravados e conferidos em boa parte da memória livre)
      stageStart = stage(1, t('cortex.da.passo.conferindoPentesCanaisVelocidadeNominal')); node(state, 'memory', 'active');
      const memoryText = lines.find((line) => line.node === 'memory')?.text || (profile.memory?.totalBytes ? t('cortex.da.passo.memoria', { totalBytes: Hardware.gbText(profile.memory.totalBytes), platform: platform === 'linux' ? ` ${t('cortex.da.passo.pentesSoAparecemAdministradorLinux')}` : '' }) : null);
      const rated = profile.memory?.modules?.find((module) => module.ratedSource === 'codigo');
      if (memoryText) fact(state, 'memory', memoryText);
      if (rated) fact(state, 'memory', t('cortex.da.passo.vendido', { part: rated.part, rated: rated.rated, cl: rated.cl ? ' CL' + rated.cl : '', jedec: rated.jedec ? ` ${t('cortex.da.passo.padraoSemPerfilXmp')}` : '' }));
      const free = Number(freeMemory()) || 0;
      const testMB = Math.max(64, Math.min(2048, Math.floor((free / 1048576) * 0.35)));
      const memAction = actionEvery(state);
      const memResult = await until(state, quiet(memtest({ totalMB: testMB, ms: MEMTEST_MS, signal, onProgress: (p) => memAction((p.errors ? t('cortex.da.passo.testeEstabilidadeMemoriaPassadaErro', { pass: p.pass, pattern: p.pattern, testedMB: Hardware.gbText(p.testedMB * 1048576), errors: p.errors }) : t('cortex.da.passo.testeEstabilidadeMemoriaPassadaNenhum', { pass: p.pass, pattern: p.pattern, testedMB: Hardware.gbText(p.testedMB * 1048576) }))) })));
      if (cancelled(state)) return finishCancelled(state);
      tests.memtest = memResult && memResult.testedMB ? memResult : null;
      if (tests.memtest) fact(state, 'memory', tests.memtest.errors ? tp('cortex.da.passo.errosTesteMemoria', tests.memtest.errors) : t('cortex.da.passo.testadosPassadasNenhumErro', { testedMB: Hardware.gbText(tests.memtest.testedMB * 1048576), passes: tests.memtest.passes }), tests.memtest.errors ? 'warn' : 'ok');
      let findings = provisional();
      await pace(state, stageStart, Deep.STAGES[1].minMs, [
        () => setAction(state, t('cortex.da.passo.conferindoArquivoPaginacaoMemoriaLivre')),
        ...[...topLine(findings, ['memoria']), ...okLine(findings, ['memoria'])].filter((line) => !/teste/.test(line.text)).map((line) => ({ node: 'memory', ...line })),
        () => node(state, 'memory', levelOf(findings, ['memoria']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 3. Vídeo e tela: placas, monitores e a placa sob carga
      stageStart = stage(2, t('cortex.da.passo.lendoPlacasVideoDriversMonitores')); node(state, 'gpu', 'active');
      for (const line of lines.filter((item) => item.node === 'gpu').slice(0, 3)) fact(state, 'gpu', line.text);
      const gpuRead = await gpuStress(state);
      if (cancelled(state)) return finishCancelled(state);
      tests.gpuStress = gpuRead.stress;
      if (Number.isFinite(tests.gpuStress?.tempPeak)) fact(state, 'gpu', (Number.isFinite(tests.gpuStress.clockEnd) ? t('cortex.da.passo.sobCargaCMhz', { tempPeak: tests.gpuStress.tempPeak, clockEnd: tests.gpuStress.clockEnd }) : t('cortex.da.passo.sobCargaC', { tempPeak: tests.gpuStress.tempPeak })));
      findings = provisional();
      await pace(state, stageStart, Deep.STAGES[2].minMs, [
        () => setAction(state, t('cortex.da.passo.comparandoTaxaMonitorMaximoEle')),
        ...[...topLine(findings, ['video']), ...okLine(findings, ['video'])].map((line) => ({ node: 'gpu', ...line })),
        () => node(state, 'gpu', levelOf(findings, ['video']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 4. Disco: gravação de verdade e gravações pequenas confirmadas
      stageStart = stage(3, t('cortex.da.passo.conferindoTipoSaudeLinkDiscos')); node(state, 'disk', 'active');
      for (const line of lines.filter((item) => item.node === 'disk').slice(0, 3)) fact(state, 'disk', line.text);
      const diskAction = actionEvery(state);
      const diskResult = await until(state, quiet(diskTest({ signal, onProgress: (p) => diskAction(textoDoDisco(p)) })));
      if (cancelled(state)) return finishCancelled(state);
      tests.diskTest = diskResult?.ok ? diskResult : null;
      if (tests.diskTest) fact(state, 'disk', (tests.diskTest.latency ? t('cortex.da.passo.gravacaoMbSRespostaMs', { seqWriteMBs: Math.round(tests.diskTest.seqWriteMBs), ms: fmtNumber(tests.diskTest.latency.p50Ms, { maximumFractionDigits: 2 }) }) : t('cortex.da.passo.gravacaoMbS', { seqWriteMBs: Math.round(tests.diskTest.seqWriteMBs) })));
      findings = provisional();
      await pace(state, stageStart, Deep.STAGES[3].minMs, [
        ...topLine(findings, ['disco']).map((line) => ({ node: 'disk', ...line })),
        ...okLine(findings, ['disco']).map((line) => ({ node: 'disk', ...line })),
        () => node(state, 'disk', levelOf(findings, ['disco']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 5. Drivers
      stageStart = stage(4, t('cortex.da.passo.lendoDriversInstaladosCadaPeca')); node(state, 'board', 'active');
      const driverList = await until(state, driversP);
      if (cancelled(state)) return finishCancelled(state);
      tests.drivers = Array.isArray(driverList) && driverList.length ? Deep.summarizeDrivers(driverList, now()) : null;
      const driverLine = (label, item) => item && { node: 'board', text: `${label}: ${item.name}${item.version ? ` ${item.version}` : ''}${monthYear(item.date) ? ` (${monthYear(item.date)})` : ''}` };
      findings = provisional();
      await pace(state, stageStart, Deep.STAGES[4].minMs, [
        driverLine(t('cortex.da.passo.video'), tests.drivers?.groups.gpu.find((item) => !/microsoft/i.test(item.provider || '')) || tests.drivers?.groups.gpu[0]),
        driverLine(t('cortex.da.passo.rede'), tests.drivers?.groups.net[0]),
        driverLine(t('cortex.da.passo.audio'), tests.drivers?.groups.audio[0]),
        tests.drivers && { node: 'board', text: t('cortex.da.passo.driversConferidos', { total: tests.drivers.total }) },
        ...findings.filter((item) => item.id.startsWith('driver-')).slice(0, 2).map((item) => ({ node: 'board', text: item.title, level: 'warn' })),
        () => node(state, 'board', 'done')
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 6. Windows: 30 dias de eventos
      stageStart = stage(5, t('cortex.da.passo.lendo30DiasEventosSistema')); node(state, 'windows', 'active');
      const startupValue = await until(state, startupP);
      if (cancelled(state)) return finishCancelled(state);
      findings = provisional({ startup: startupValue });
      const events = health?.events || {};
      const codes = (health?.bugCodes || []).map((item) => Deep.bugcheckOf(item.code)).filter((item) => item?.name).map((item) => item.name);
      const eventsText = health ? (platform === 'win32' ? [events.bugcheck?.count ? tp('cortex.da.passo.telasAzuis', events.bugcheck.count) : t('cortex.da.passo.nenhumaTelaAzul'), events.tdr?.count ? tp('cortex.da.passo.travadasDriverVideo', events.tdr.count) : null, (health.wheaIds || []).length ? t('cortex.da.passo.errosHardwareWhea') : null].filter(Boolean).join(', ') : health.journalReadable ? t('cortex.da.passo.diarioKernelLido') : t('cortex.da.passo.diarioKernelExigePermissaoNeste')) : null;
      await pace(state, stageStart, Deep.STAGES[5].minMs, [
        profile.os?.name && { node: 'windows', text: profile.os.name },
        eventsText && { node: 'windows', text: t('cortex.da.passo.em30Dias', { eventos: eventsText }) },
        codes.length && { node: 'windows', text: t('cortex.da.passo.codigos', { codes: [...new Set(codes)].slice(0, 3).join(', ') }), level: 'warn' },
        () => setAction(state, t('cortex.da.passo.conferindoReinicioPendenteInicializacaoPlano')),
        ...topLine(findings, ['windows', 'energia']).map((line) => ({ node: 'windows', ...line })),
        () => node(state, 'windows', levelOf(findings, ['windows', 'energia']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 7. Rede: um minuto medindo roteador, internet e DNS
      stageStart = stage(6, t('cortex.da.passo.medindoRedeRoteadorInternetDns')); node(state, 'network', 'active');
      for (const line of lines.filter((item) => item.node === 'network').slice(0, 2)) fact(state, 'network', line.text);
      const netAction = actionEvery(state);
      const net = await until(state, quiet(netQuality({ signal, onProgress: (p) => netAction(p.text || t('cortex.da.passo.medindoRede')) })));
      if (cancelled(state)) return finishCancelled(state);
      tests.network = net || null;
      if (net?.internet) fact(state, 'network', t('cortex.da.passo.internet', { ms: numero(net.internet.ms), jitter: numero(net.internet.jitter), loss: numero(net.internet.loss ?? 0) }));
      findings = provisional({ startup: startupValue });
      await pace(state, stageStart, Deep.STAGES[6].minMs, [
        ...[...topLine(findings, ['rede']), ...okLine(findings, ['rede'])].map((line) => ({ node: 'network', ...line })),
        () => node(state, 'network', levelOf(findings, ['rede']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 8. O que roda por trás
      stageStart = stage(7, t('cortex.da.passo.observandoRodaTrasProprioNexo'));
      const observed = await observe(state);
      const observation = Deep.summarizeObservation({ ...observed, selfPids: state.selfPids, match, classify, memoryTotalBytes: memoryTotal() });
      if (platform === 'linux') observation.system.psi = observed.ticks.map((tick) => tick.psi).filter(Boolean).pop() || null;
      await pace(state, stageStart, Deep.STAGES[7].minMs, []);
      if (cancelled(state)) return finishCancelled(state);

      // 9. Teste de carga do processador
      stageStart = stage(8, t('cortex.da.passo.preparandoTesteCarga'));
      const load = await loadTest(state, gpuRead);
      if (cancelled(state)) return finishCancelled(state);
      if (load?.temps?.cpuPeak) {
        const clockText = load.clock?.allCoreMHz ? t('cortex.da.passo.mhzTodosNucleos', { allCoreMHz: load.clock.allCoreMHz }) : '';
        fact(state, 'cpu', t('cortex.da.passo.sobCargaC2', { cpuPeak: Math.round(load.temps.cpuPeak), clockText }), 'info');
      }
      await pace(state, stageStart, Deep.STAGES[8].minMs, []);
      if (cancelled(state)) return finishCancelled(state);

      // 10. Juntando as pistas: erros que apareceram durante os testes e a causa provável
      stageStart = stage(9, t('cortex.da.passo.conferindoAlgoErrouDuranteTestes'));
      if (platform === 'win32') {
        const out = await until(state, quiet(scriptWithEnv(Scan.DURING_SCRIPT, { NEXO_SINCE: String(Math.round(state.startedAt)) }, 40000)));
        tests.during = out ? Scan.parseDuring(out) : null;
      }
      if (cancelled(state)) return finishCancelled(state);
      const draftAll = Deep.buildFindings({ profile, health, facts: factsValue, observation, load, drives: drivesMarked, startup: startupValue, onBattery: battery, now: now(), ...tests });
      const causes = draftAll.filter((item) => item.id.startsWith('causa-'));
      const serious = draftAll.filter((item) => item.severity === 'alta' || item.severity === 'media').length;
      await pace(state, stageStart, Deep.STAGES[9].minMs, [
        () => setAction(state, t('cortex.da.passo.relacionandoPistasTodasEtapas', { total: draftAll.length })),
        tests.during && (tests.during.whea || tests.during.tdr || tests.during.disk) ? { node: null, text: t('cortex.da.passo.erroRegistradoDuranteTestes'), level: 'warn' } : { node: null, text: t('cortex.da.passo.nenhumErroHardwareDuranteTestes'), level: 'ok' },
        ...causes.slice(0, 2).map((item) => ({ node: AREA_NODE[item.area] || null, text: item.title, level: 'warn' })),
        !causes.length && { node: null, text: serious ? tp('cortex.da.passo.pontosAjustar', serious) : t('cortex.da.passo.nadaGravePcEstaSaudavel'), level: serious ? 'info' : 'ok' }
      ]);
      while (!cancelled(state) && now() - state.startedAt < Deep.MIN_TOTAL_MS) { setAction(state, t('cortex.da.passo.juntandoTudo')); await sleep(500); }
      if (cancelled(state)) return finishCancelled(state);

      // Relatório
      setAction(state, t('cortex.da.passo.montandoRelatorio'));
      const history = (await quiet(store?.load())) || { runs: [] };
      const at = now();
      const draft = Deep.buildFindings({ profile, health, facts: factsValue, observation, load, drives: drivesMarked, startup: startupValue, onBattery: battery, now: at, ...tests });
      const record = Deep.runRecord({ at, durationMs: at - state.startedAt, profile, load, findings: draft, observation, onBattery: battery });
      const previous = (history.runs || []).filter((run) => run && run.at < at).sort((a, b) => b.at - a.at)[0] || null;
      const comparison = Deep.compareRuns(record, previous);
      const finalFindings = comparison ? Deep.buildFindings({ profile, health, facts: factsValue, observation, load, drives: drivesMarked, startup: startupValue, comparison, onBattery: battery, now: at, ...tests }) : draft;
      record.findings = finalFindings.map((item) => ({ id: item.id, severity: item.severity, title: item.title }));
      record.score = Deep.healthScore(finalFindings);
      const report = {
        id: state.id, at, durationMs: at - state.startedAt, platform, onBattery: battery, origem,
        profile: publicProfile(profile), lines, health: publicHealth(health), observation, load, findings: finalFindings,
        tests: publicTests(tests),
        score: record.score, comparison, history: [...(history.runs || []), record].filter((run) => run.fingerprint === record.fingerprint).slice(-8).map(({ at: when, scores, temps, score }) => ({ at: when, scores, temps, score: Number.isFinite(score) ? score : null }))
      };
      const runs = [...(history.runs || []), record].slice(-HISTORY_LIMIT);
      await quiet(store?.save({ version: 1, runs, last: report }));
      state.status = 'done'; state.stageIndex = Deep.STAGES.length;
      // A constelação final mostra o veredito completo, inclusive o que só o teste de carga revelou.
      for (const item of finalFindings) if ((item.severity === 'alta' || item.severity === 'media') && AREA_NODE[item.area]) state.verdicts[AREA_NODE[item.area]] = 'warn';
      for (const id of Object.keys(state.nodes)) state.nodes[id] = state.verdicts[id] === 'warn' || state.nodes[id] === 'warn' ? 'warn' : 'done';
      setAction(state, t('cortex.da.passo.pronto'));
      return report;
    } catch (error) {
      state.status = 'error';
      state.error = String(error?.message || error).slice(0, 200);
      push(state);
      throw error;
    } finally {
      try { gpuWake(0); } catch { /* nada desenhando */ }
      ctx.current = null;
    }
  }

  function cancel() {
    if (!ctx.current) return { ok: false };
    ctx.current.cancel = true;
    ctx.current.onAbort?.();
    try { ctx.current.abort?.abort(); } catch { /* testes já terminaram */ }
    try { gpuWake(0); } catch { /* nada desenhando */ }
    try { cancelBench(); } catch { /* nada rodando */ }
    return { ok: true };
  }
  Object.assign(ctx, { cancel, run });
};
