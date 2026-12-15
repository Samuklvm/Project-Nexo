/*
 * Etapas da análise: parte de electron/deep-run.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
module.exports = function instalar(ctx) {
  const {
    Deep, HISTORY_LIMIT, Hardware, MEMTEST_MS, Scan, actionEvery, cancelBench, cancelled, classify, collectHealth,
    collectInventory, diskTest, drives, fact, facts, freeMemory, gpuStress, gpuWake, loadTest, match, memoryTotal,
    memtest, netQuality, node, now, observe, onBattery, pace, platform, publicHealth, publicProfile, publicTests,
    push, quiet, runPowerShellCode, screenDisplays, scriptWithEnv, selfPids, setAction, sleep, startup, store,
    until
  } = ctx;
  /* ---------------- etapas ---------------- */
  const AREA_NODE = { processador: 'cpu', memoria: 'memory', video: 'gpu', disco: 'disk', windows: 'windows', energia: 'windows', fundo: 'windows', rede: 'network' };
  const levelOf = (findings, areas) => {
    const relevant = findings.filter((item) => areas.includes(item.area));
    if (relevant.some((item) => item.severity === 'alta' || item.severity === 'media')) return 'warn';
    return 'done';
  };
  const topLine = (findings, areas) => findings.filter((item) => areas.includes(item.area) && (item.severity === 'alta' || item.severity === 'media')).slice(0, 2).map((item) => ({ text: item.title, level: 'warn' }));
  const okLine = (findings, areas) => findings.filter((item) => areas.includes(item.area) && item.severity === 'ok').slice(0, 1).map((item) => ({ text: item.title, level: 'ok' }));
  const monthYear = (iso) => { const at = Date.parse(iso || ''); return Number.isFinite(at) ? new Date(at).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '') : null; };

  function finishCancelled(state) {
    state.status = 'cancelled';
    setAction(state, 'análise cancelada');
    return { cancelled: true };
  }

  /** options.origem 'cortex': a verificação que o Cortex fez sozinho (o relatório diz isso na tela). */
  async function run(options = {}) {
    if (ctx.current) throw new Error('A análise profunda já está rodando.');
    const origem = options && options.origem === 'cortex' ? 'cortex' : 'pessoa';
    const state = { id: `${now().toString(36)}`, status: 'running', startedAt: now(), stageIndex: 0, nodes: Object.fromEntries(Deep.NODES.map((item) => [item.id, 'pending'])), action: 'começando…', facts: [], extended: null, observed: null, cancel: false, announced: new Set(), selfPids: new Set(), verdicts: {} };
    state.aborted = new Promise((resolve) => { state.onAbort = () => resolve(null); });
    state.abort = typeof AbortController === 'function' ? new AbortController() : { signal: { aborted: false }, abort() { this.signal.aborted = true; } };
    ctx.current = state;
    const stage = (index, text) => { state.stageIndex = index; push(state); if (text) setAction(state, text); return now(); };
    try {
      state.selfPids = selfPids() || new Set();
      push(state);
      // Saúde, fatos, inicialização, discos e drivers correm em paralelo desde já; cada etapa usa o seu quando chega a vez.
      const healthP = quiet(collectHealth());
      const factsP = quiet(facts());
      const startupP = quiet(startup());
      const drivesP = quiet(drives());
      const driversP = platform === 'win32' ? quiet(runPowerShellCode(Scan.DRIVERS_SCRIPT, 90000).then((out) => Scan.parseDrivers(out.stdout))) : Promise.resolve(null);
      const battery = Boolean(onBattery());
      const signal = state.abort.signal;

      // 1. Peças
      let stageStart = now();
      node(state, 'board', 'active'); node(state, 'cpu', 'active');
      setAction(state, 'lendo processador, placa-mãe, memória, vídeo, discos e rede…');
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
        () => { node(state, 'cpu', 'done'); setAction(state, 'decodificando o chipset da placa-mãe…'); },
        boardText && { node: 'board', text: boardText },
        chip && { node: 'board', text: `${chip.id}: ${chip.pcie || chip.ddr}${chip.cpuOc === false ? '; sem overclock do processador' : ''}` },
        () => {
          node(state, 'board', 'done');
          for (const id of ['memory', 'gpu', 'disk', 'network', 'windows']) { node(state, id, 'seen'); }
          push(state);
        }
      ]);
      if (cancelled(state)) return finishCancelled(state);
      const [health, factsValue, drivesValue] = await until(state, Promise.all([healthP, factsP, drivesP])) || [];
      if (cancelled(state)) return finishCancelled(state);
      const systemLetter = String(process.env.SystemDrive || 'C:').slice(0, 1).toUpperCase();
      const drivesMarked = (drivesValue || []).map((drive) => ({ ...drive, system: platform === 'win32' ? drive.driveLetter === systemLetter : drive.driveLetter === '/' || drive.id === '/' }));
      const tests = { memtest: null, gpuStress: null, diskTest: null, drivers: null, network: null, during: null };
      const provisional = (extra = {}) => Deep.buildFindings({ profile, health, facts: factsValue, drives: drivesMarked, startup: null, onBattery: battery, now: now(), ...tests, ...extra });

      // 2. Memória: o teste de estabilidade (padrões gravados e conferidos em boa parte da memória livre)
      stageStart = stage(1, 'conferindo pentes, canais e a velocidade nominal…'); node(state, 'memory', 'active');
      const memoryText = lines.find((line) => line.node === 'memory')?.text || (profile.memory?.totalBytes ? `${Hardware.gbText(profile.memory.totalBytes)} de memória${platform === 'linux' ? ' (os pentes só aparecem para o administrador no Linux)' : ''}` : null);
      const rated = profile.memory?.modules?.find((module) => module.ratedSource === 'código do pente');
      if (memoryText) fact(state, 'memory', memoryText);
      if (rated) fact(state, 'memory', `${rated.part}: vendido para ${rated.rated}${rated.cl ? ' CL' + rated.cl : ''}${rated.jedec ? ' (padrão, sem perfil XMP)' : ''}`);
      const free = Number(freeMemory()) || 0;
      const testMB = Math.max(64, Math.min(2048, Math.floor((free / 1048576) * 0.35)));
      const memAction = actionEvery(state);
      const memResult = await until(state, quiet(memtest({ totalMB: testMB, ms: MEMTEST_MS, signal, onProgress: (p) => memAction(`teste de estabilidade da memória: passada ${p.pass} (${p.pattern}) em ${Hardware.gbText(p.testedMB * 1048576)}${p.errors ? ` · ${p.errors} erro(s)!` : ' · nenhum erro'}`) })));
      if (cancelled(state)) return finishCancelled(state);
      tests.memtest = memResult && memResult.testedMB ? memResult : null;
      if (tests.memtest) fact(state, 'memory', tests.memtest.errors ? `${tests.memtest.errors} erro(s) no teste de memória` : `${Hardware.gbText(tests.memtest.testedMB * 1048576)} testados em ${tests.memtest.passes} passadas: nenhum erro`, tests.memtest.errors ? 'warn' : 'ok');
      let findings = provisional();
      await pace(state, stageStart, Deep.STAGES[1].minMs, [
        () => setAction(state, 'conferindo o arquivo de paginação e a memória livre…'),
        ...[...topLine(findings, ['memoria']), ...okLine(findings, ['memoria'])].filter((line) => !/teste/.test(line.text)).map((line) => ({ node: 'memory', ...line })),
        () => node(state, 'memory', levelOf(findings, ['memoria']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 3. Vídeo e tela: placas, monitores e a placa sob carga
      stageStart = stage(2, 'lendo placas de vídeo, drivers e monitores…'); node(state, 'gpu', 'active');
      for (const line of lines.filter((item) => item.node === 'gpu').slice(0, 3)) fact(state, 'gpu', line.text);
      const gpuRead = await gpuStress(state);
      if (cancelled(state)) return finishCancelled(state);
      tests.gpuStress = gpuRead.stress;
      if (Number.isFinite(tests.gpuStress?.tempPeak)) fact(state, 'gpu', `sob carga: ${tests.gpuStress.tempPeak} °C${Number.isFinite(tests.gpuStress.clockEnd) ? `, ${tests.gpuStress.clockEnd} MHz` : ''}`);
      findings = provisional();
      await pace(state, stageStart, Deep.STAGES[2].minMs, [
        () => setAction(state, 'comparando a taxa do monitor com o máximo que ele aceita…'),
        ...[...topLine(findings, ['video']), ...okLine(findings, ['video'])].map((line) => ({ node: 'gpu', ...line })),
        () => node(state, 'gpu', levelOf(findings, ['video']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 4. Disco: gravação de verdade e gravações pequenas confirmadas
      stageStart = stage(3, 'conferindo tipo, saúde e link dos discos…'); node(state, 'disk', 'active');
      for (const line of lines.filter((item) => item.node === 'disk').slice(0, 3)) fact(state, 'disk', line.text);
      const diskAction = actionEvery(state);
      const diskResult = await until(state, quiet(diskTest({ signal, onProgress: (p) => diskAction(p.phase === 'seq' ? `gravando no disco: ${p.mb} MB…` : `gravações pequenas confirmadas: ${p.done}…`) })));
      if (cancelled(state)) return finishCancelled(state);
      tests.diskTest = diskResult?.ok ? diskResult : null;
      if (tests.diskTest) fact(state, 'disk', `gravação: ${Math.round(tests.diskTest.seqWriteMBs)} MB/s${tests.diskTest.latency ? ` · resposta ${String(tests.diskTest.latency.p50Ms).replace('.', ',')} ms` : ''}`);
      findings = provisional();
      await pace(state, stageStart, Deep.STAGES[3].minMs, [
        ...topLine(findings, ['disco']).map((line) => ({ node: 'disk', ...line })),
        ...okLine(findings, ['disco']).map((line) => ({ node: 'disk', ...line })),
        () => node(state, 'disk', levelOf(findings, ['disco']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 5. Drivers
      stageStart = stage(4, 'lendo os drivers instalados de cada peça…'); node(state, 'board', 'active');
      const driverList = await until(state, driversP);
      if (cancelled(state)) return finishCancelled(state);
      tests.drivers = Array.isArray(driverList) && driverList.length ? Deep.summarizeDrivers(driverList, now()) : null;
      const driverLine = (label, item) => item && { node: 'board', text: `${label}: ${item.name}${item.version ? ` ${item.version}` : ''}${monthYear(item.date) ? ` (${monthYear(item.date)})` : ''}` };
      findings = provisional();
      await pace(state, stageStart, Deep.STAGES[4].minMs, [
        driverLine('vídeo', tests.drivers?.groups.gpu.find((item) => !/microsoft/i.test(item.provider || '')) || tests.drivers?.groups.gpu[0]),
        driverLine('rede', tests.drivers?.groups.net[0]),
        driverLine('áudio', tests.drivers?.groups.audio[0]),
        tests.drivers && { node: 'board', text: `${tests.drivers.total} drivers conferidos` },
        ...findings.filter((item) => item.id.startsWith('driver-')).slice(0, 2).map((item) => ({ node: 'board', text: item.title, level: 'warn' })),
        () => node(state, 'board', 'done')
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 6. Windows: 30 dias de eventos
      stageStart = stage(5, 'lendo 30 dias de eventos do sistema…'); node(state, 'windows', 'active');
      const startupValue = await until(state, startupP);
      if (cancelled(state)) return finishCancelled(state);
      findings = provisional({ startup: startupValue });
      const events = health?.events || {};
      const codes = (health?.bugCodes || []).map((item) => Deep.bugcheckOf(item.code)).filter((item) => item?.name).map((item) => item.name);
      const eventsText = health ? (platform === 'win32' ? [events.bugcheck?.count ? `${events.bugcheck.count} tela(s) azul(is)` : 'nenhuma tela azul', events.tdr?.count ? `${events.tdr.count} travada(s) do driver de vídeo` : null, (health.wheaIds || []).length ? 'erros de hardware (WHEA)' : null].filter(Boolean).join(', ') : health.journalReadable ? 'diário do kernel lido' : 'o diário do kernel exige permissão neste Linux') : null;
      await pace(state, stageStart, Deep.STAGES[5].minMs, [
        profile.os?.name && { node: 'windows', text: profile.os.name },
        eventsText && { node: 'windows', text: `30 dias: ${eventsText}` },
        codes.length && { node: 'windows', text: `códigos: ${[...new Set(codes)].slice(0, 3).join(', ')}`, level: 'warn' },
        () => setAction(state, 'conferindo reinício pendente, inicialização e plano de energia…'),
        ...topLine(findings, ['windows', 'energia']).map((line) => ({ node: 'windows', ...line })),
        () => node(state, 'windows', levelOf(findings, ['windows', 'energia']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 7. Rede: um minuto medindo roteador, internet e DNS
      stageStart = stage(6, 'medindo a rede: roteador, internet e DNS…'); node(state, 'network', 'active');
      for (const line of lines.filter((item) => item.node === 'network').slice(0, 2)) fact(state, 'network', line.text);
      const netAction = actionEvery(state);
      const net = await until(state, quiet(netQuality({ signal, onProgress: (p) => netAction(p.text || 'medindo a rede…') })));
      if (cancelled(state)) return finishCancelled(state);
      tests.network = net || null;
      if (net?.internet) fact(state, 'network', `internet: ${String(net.internet.ms ?? '—').replace('.', ',')} ms · oscila ${String(net.internet.jitter ?? '—').replace('.', ',')} ms · perdeu ${String(net.internet.loss ?? 0).replace('.', ',')}%`);
      findings = provisional({ startup: startupValue });
      await pace(state, stageStart, Deep.STAGES[6].minMs, [
        ...[...topLine(findings, ['rede']), ...okLine(findings, ['rede'])].map((line) => ({ node: 'network', ...line })),
        () => node(state, 'network', levelOf(findings, ['rede']))
      ]);
      if (cancelled(state)) return finishCancelled(state);

      // 8. O que roda por trás
      stageStart = stage(7, 'observando o que roda por trás (o próprio Nexo, jogos e launchers ficam de fora)…');
      const observed = await observe(state);
      const observation = Deep.summarizeObservation({ ...observed, selfPids: state.selfPids, match, classify, memoryTotalBytes: memoryTotal() });
      if (platform === 'linux') observation.system.psi = observed.ticks.map((tick) => tick.psi).filter(Boolean).pop() || null;
      await pace(state, stageStart, Deep.STAGES[7].minMs, []);
      if (cancelled(state)) return finishCancelled(state);

      // 9. Teste de carga do processador
      stageStart = stage(8, 'preparando o teste de carga…');
      const load = await loadTest(state, gpuRead);
      if (cancelled(state)) return finishCancelled(state);
      if (load?.temps?.cpuPeak) {
        const clockText = load.clock?.allCoreMHz ? `, ${load.clock.allCoreMHz} MHz em todos os núcleos` : '';
        fact(state, 'cpu', `sob carga: ${Math.round(load.temps.cpuPeak)} °C${clockText}`, 'info');
      }
      await pace(state, stageStart, Deep.STAGES[8].minMs, []);
      if (cancelled(state)) return finishCancelled(state);

      // 10. Juntando as pistas: erros que apareceram durante os testes e a causa provável
      stageStart = stage(9, 'conferindo se algo errou durante os testes…');
      if (platform === 'win32') {
        const out = await until(state, quiet(scriptWithEnv(Scan.DURING_SCRIPT, { NEXO_SINCE: String(Math.round(state.startedAt)) }, 40000)));
        tests.during = out ? Scan.parseDuring(out) : null;
      }
      if (cancelled(state)) return finishCancelled(state);
      const draftAll = Deep.buildFindings({ profile, health, facts: factsValue, observation, load, drives: drivesMarked, startup: startupValue, onBattery: battery, now: now(), ...tests });
      const causes = draftAll.filter((item) => item.id.startsWith('causa-'));
      const serious = draftAll.filter((item) => item.severity === 'alta' || item.severity === 'media').length;
      await pace(state, stageStart, Deep.STAGES[9].minMs, [
        () => setAction(state, `relacionando ${draftAll.length} pistas de todas as etapas…`),
        tests.during && (tests.during.whea || tests.during.tdr || tests.during.disk) ? { node: null, text: 'erro registrado durante os testes', level: 'warn' } : { node: null, text: 'nenhum erro de hardware durante os testes', level: 'ok' },
        ...causes.slice(0, 2).map((item) => ({ node: AREA_NODE[item.area] || null, text: item.title, level: 'warn' })),
        !causes.length && { node: null, text: serious ? `${serious} ponto(s) para ajustar, sem sinal de defeito` : 'nada de grave: o PC está saudável', level: serious ? 'info' : 'ok' }
      ]);
      while (!cancelled(state) && now() - state.startedAt < Deep.MIN_TOTAL_MS) { setAction(state, 'juntando tudo…'); await sleep(500); }
      if (cancelled(state)) return finishCancelled(state);

      // Relatório
      setAction(state, 'montando o relatório…');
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
      setAction(state, 'pronto');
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
