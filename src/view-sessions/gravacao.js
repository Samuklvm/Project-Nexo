/*
 * Gravação, relatório e a lista: parte de src/view-sessions.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-sessions/gravacao'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const {
    MAX_SECONDS, MIGRATED_KEY, PAGE, avg, bridge, clock, dec, drawLive, drawReportCharts, exportRecord, focusOf,
    fps, fpsHtml, load, mostrarFluidez, onProbe, pct, persist, recordFromMemory, refreshAccess, refreshFps, renderRec,
    showLiveError, startFps, when
  } = ctx;
  Nexo.sessions = {
    list: load,
    recent: () => load().slice(0, 4).map((session) => ({ at: session.startedAt, findings: (session.report?.findings || []).filter((finding) => finding.severity !== 'info').map((finding) => finding.id) })),
    isRecording: () => Boolean(ctx.rec),
    current: () => (ctx.rec ? { name: ctx.rec.name, gameId: ctx.rec.gameId, auto: ctx.rec.auto, startedAt: ctx.rec.startedAt } : null),
    forGame: (gameId, name) => load().filter((session) => (gameId && session.gameId === gameId) || (name && session.report?.game?.name && session.report.game.name.toLowerCase() === String(name).toLowerCase())),
    open: (id) => openReport(id),
    start: (options) => start(options),
    stop: () => stop(),
    /** Apaga só a cópia local (Ajustes > apagar aprendizado): a memória do Cortex não tem botão de apagar. */
    clear() { persist([]); void renderList(); Nexo.emit('learned'); }
  };

  /** Pede ao Windows (UAC) para colocar o usuário no grupo Performance Log Users, que a medição de FPS exige. */
  Nexo.grantFpsAccess = async function grantFpsAccess() {
    setAppStatus(t('cortex.sess.aguardandoPermissaoWindows'));
    try {
      const result = await bridge.grantFpsAccess();
      if (result.declined) { showToast(t('cortex.sess.voceRecusouPermissaoWindows')); return false; }
      if (!result.ok) { showToast(t('cortex.sess.windowsNaoAceitou', { note: result.note || t('cortex.sess.motivoDesconhecido') })); return false; }
      if (result.changed) {
        Nexo.journal.record({ actionId: 'perf-log-users', title: t('cortex.sess.liberarMedicaoFps'), risk: 'baixo', reversible: true, before: { member: false }, after: { member: true }, authorization: t('cortex.sess.permissaoAdministradorUacWindows'), detail: t('cortex.sess.usuarioAdicionadoGrupoPerformance') });
        Nexo.emit('journal');
        recordActivity('acesso-ao-fps-liberado', t('cortex.sess.grupoPerformanceLogUsers'));
      }
      if (result.access?.needsRelogin) await Nexo.confirm({ title: t('cortex.sess.faltaSoPasso'), body: t('cortex.sess.windowsSoAplicaMudanca'), confirmLabel: t('cortex.sess.entendi'), cancelLabel: t('window.close') });
      else showToast(t('cortex.sess.medicaoFpsLiberada'));
      return true;
    } catch (error) { showToast(error.message || t('cortex.sess.naoFoiPossivelLiberar')); return false; }
    finally { setAppStatus(t('cortex.sess.monitoramentoAtivo')); refreshAccess(); }
  };
  Nexo.revokeFpsAccess = async function revokeFpsAccess() {
    let result;
    try { result = await bridge.revokeFpsAccess(); } catch (error) { showToast(error.message || t('cortex.sess.naoFoiPossivelTirar')); return false; }
    if (result.declined) { showToast(t('cortex.sess.voceRecusouPermissaoWindows')); return false; }
    if (!result.ok) { showToast(t('cortex.sess.windowsNaoAceitou', { note: result.note || t('cortex.sess.motivoDesconhecido') })); return false; }
    refreshAccess();
    showToast(t('cortex.sess.usuarioSaiuGrupoVale'));
    return true;
  };

  /** Uma amostra por segundo da gravação (CPU, núcleo, memória, GPU, temperaturas). */
  async function tick() {
    if (!ctx.rec || ctx.rec.busy) return;
    ctx.rec.busy = true;
    try {
      const raw = await bridge.sampleSession();
      const deep = Nexo.store.deepMetrics();
      // Detalhes da GPU (clock x máximo, energia x limite, memória de vídeo, motivo do driver) da leitura mais recente.
      const last = Nexo.store.fresh(Nexo.store.live().slice(-1)[0], 5000) || {};
      // temp = PROCESSADOR (o alarme de queda de clock da CPU não pode disparar por uma GPU quente); a GPU fica em gpuTemp.
      const cpuTemp = Number.isFinite(deep.cpuTemperature) ? deep.cpuTemperature : (Number.isFinite(last.acpiTemperature) ? last.acpiTemperature : null);
      const sample = { t: raw.t, cpu: raw.cpu, maxCore: raw.maxCore, mem: raw.mem, gpu: Number.isFinite(deep.gpuLoad) ? deep.gpuLoad : (Number.isFinite(last.gpu) ? last.gpu : null), temp: cpuTemp,
        gpuTemp: Number.isFinite(deep.gpuTemperature) ? deep.gpuTemperature : (last.gpuTemperature ?? null), clockRatio: Nexo.store.brain.clockRatio(deep.cpuClock), fps: ctx.rec.lastFps ?? null,
        gpu3d: last.gpu3d ?? null, gpuClockRatio: last.gpuClockRatio ?? null, gpuPowerPct: last.gpuPowerPct ?? null, gpuLimits: last.gpuLimits ?? null, gpuHot: last.gpuHot ?? null, vramPct: last.vramPct ?? null, blocos: raw.blocos ?? null, ...ctx.rec.quadro };
      if (Number.isFinite(raw.cpu)) ctx.rec.samples.push(sample);
      ctx.rec.overheadCpu.push((raw.appCpu || 0) + (ctx.rec.probeSelf?.cpu || 0));
      ctx.rec.overheadMem.push((raw.appMemMB || 0) + (ctx.rec.probeSelf?.memMB || 0));
      setText('rec-clock', clock((Date.now() - ctx.rec.startedAt) / 1000));
      setText('live-cpu', pct(sample.cpu)); setText('live-core', pct(sample.maxCore)); setText('live-gpu', pct(sample.gpu)); setText('live-mem', pct(sample.mem));
      setText('live-temp', Number.isFinite(sample.temp) ? `${Math.round(sample.temp)} °C` : '--');
      setText('live-fps', Number.isFinite(ctx.rec.lastFps) ? dec(ctx.rec.lastFps, 0) : '--');
      setText('live-overhead', t('cortex.sess.custoNexoNestaSessao', { overheadCpu: dec(avg(ctx.rec.overheadCpu), 1), overheadMem: dec(avg(ctx.rec.overheadMem), 0) }));
      drawLive();
      if (ctx.rec.samples.length >= MAX_SECONDS) void stop();
    } catch (error) { showLiveError(error.message || t('cortex.sess.falhaLerSistema')); }
    finally { if (ctx.rec) ctx.rec.busy = false; }
  }

  async function start(options = {}) {
    if (ctx.rec || ctx.starting) return;
    ctx.starting = true;
    try { await beginRecording(options); } finally { ctx.starting = false; }
  }

  /** Com qual plano de energia o jogo rodou. Lido uma vez, meio minuto depois de abrir; se mudar no meio, a sessão fica sem ele. */
  function lerPlano(rec) {
    setTimeout(async () => {
      if (ctx.rec !== rec) return;
      const plano = await bridge.activePowerPlan().catch(() => null);
      if (ctx.rec === rec && rec.plano !== false) rec.plano = plano;
    }, 30000);
  }
  /** As primeiras partidas depois de um driver ou Proton novo refazem os shaders: o relatório avisa que o engasgo é disso. */
  async function lerForja(rec) { rec.forja = await window.NexoForja.ler({ id: rec.gameId || '', nome: rec.name }); }
  const planoMudou = () => { if (ctx.rec && 'plano' in ctx.rec) ctx.rec.plano = false; };
  bridge?.onGameProfile?.((mudanca) => { if (mudanca.tipo !== 'voltou') planoMudou(); });
  Nexo.on('power', planoMudou);

  /** Começa uma sessão de observação (manual ou automática), com a sonda e o FPS se pedidos. */
  async function beginRecording(options) {
    if (!bridge?.sampleSession) { showToast(t('cortex.sess.sessoesEstaoDisponiveisAplicativo')); return; }
    if (Nexo.state.labRunning || Nexo.state.rebootMeasuring) { showToast(t('cortex.sess.nexoMedindoPcAgora')); return; }
    const auto = options.auto === true;
    if (!fps.status) await refreshFps();
    let useFps = auto ? Boolean(fps.status?.available && fps.access?.ready) : document.getElementById('sess-fps').checked;
    if (!auto && useFps && fps.status?.available && fps.access && fps.access.platform === 'win32' && !fps.access.ready) {
      const choice = await new Promise((resolve) => {
        const dialog = Nexo.dialog({ title: t('cortex.sess.liberarMedicaoFps2'), html: `<p>${t('cortex.sess.presentmonSoLeQuadros')} ${fps.access.needsRelogin ? t('cortex.sess.voceJaGrupoMas') : t('cortex.sess.depoisPrecisoSairEntrar')}</p>`,
          actions: [{ id: 'nofps', label: t('cortex.sess.gravarSemFps'), onClick: () => resolve('nofps') }, ...(fps.access.needsRelogin ? [] : [{ id: 'grant', label: t('cortex.sess.liberarAutomaticamente'), tone: 'primary', onClick: () => resolve('grant') }])] });
        dialog.done.then((answer) => { resolve(answer === 'dismiss' ? 'cancel' : answer); return answer; }).catch(() => resolve('cancel'));
      });
      if (choice === 'cancel') return;
      if (choice === 'grant') await Nexo.grantFpsAccess();
      useFps = Boolean(fps.access?.ready);
    }
    if (!auto && useFps && !fps.status?.available) {
      const proceed = await Nexo.confirm({ title: t('cortex.sess.presentmonNaoEncontrado'), body: t('cortex.sess.semComponenteSessaoGrava'), confirmLabel: t('cortex.sess.gravarSemFps') });
      if (!proceed) return;
      useFps = false;
    }
    ctx.rec = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: String(options.name ?? document.getElementById('sess-name').value).trim().slice(0, 60), startedAt: Date.now(), profile: Nexo.profile.id || NexoProfiles.DEFAULT,
      samples: [], probes: [], overheadCpu: [], overheadMem: [], useProbe: auto ? true : document.getElementById('sess-probe').checked, useFps, lastFps: null, fpsResult: null, forcedGame: null, fg: null, probeSelf: null, busy: false,
      auto, gameId: options.gameId || null, watchPid: options.pid || null };
    showLiveError('');
    renderRec();
    setText('live-fg', ctx.rec.useProbe ? t('cortex.sess.aguardandoPrimeiroPlano') : t('cortex.sess.observacaoDetalhadaDesligada'));
    await bridge.sampleSession().catch(() => null); // marca o ponto de partida do uso por núcleo
    if (ctx.rec.useProbe) {
      ctx.stopProbeListener = bridge.onProbe(onProbe);
      const result = await bridge.startProbe().catch((error) => ({ ok: false, reason: error.message }));
      if (!result.ok) { ctx.rec.useProbe = false; showLiveError(result.reason || t('cortex.sess.sondaNaoPodeSer')); }
    }
    if (auto || ctx.rec.gameId) { lerPlano(ctx.rec); void lerForja(ctx.rec); }
    ctx.timers = [setInterval(tick, 1000), setInterval(() => Nexo.refreshSensors?.(), 5000)];
    Nexo.refreshSensors?.();
    setAppStatus(auto ? t('cortex.sess.gravandoAutomatico', { name: ctx.rec.name || t('cortex.sess.sessao') }) : t('cortex.sess.gravandoSessao2'));
    if (auto && ctx.rec.useFps && ctx.rec.watchPid) startFps(ctx.rec.watchPid);
    if (ctx.rec.gameId || auto) Promise.resolve(bridge.updatePresence?.({ kind: 'game', name: ctx.rec.name, startedAt: ctx.rec.startedAt })).catch(() => {});
    Nexo.emit('session-state');
  }

  /** Para a gravação, analisa e guarda o relatório da sessão. */
  async function stop() {
    if (!ctx.rec) return;
    const finished = ctx.rec;
    ctx.rec = null;
    ctx.timers.forEach(clearInterval); ctx.timers = [];
    Promise.resolve(bridge.updatePresence?.(null)).catch(() => {});
    ctx.stopProbeListener?.(); ctx.stopProbeListener = null;
    renderRec();
    setAppStatus(t('cortex.sess.analisandoSessao'));
    let { fpsResult } = finished;
    if (!fpsResult && (fps.active || finished.useFps)) { try { fpsResult = await bridge.stopFps(); } catch { fpsResult = null; } }
    fps.active = false;
    if (finished.useProbe) await bridge.stopProbe().catch(() => {});
    const endedAt = Date.now();
    const memory = finished.overheadMem.filter(Number.isFinite);
    const overhead = { cpuAvg: avg(finished.overheadCpu), cpuMax: finished.overheadCpu.length ? Math.max(...finished.overheadCpu) : null, memMB: avg(memory), note: t('cortex.sess.incluiNexoSondaServico') };
    const report = NexoSession.analyze({ name: finished.name, profile: finished.profile, startedAt: finished.startedAt, endedAt, samples: finished.samples, probes: finished.probes, fps: fpsResult?.summary || null,
      overhead, hasGpuSensor: finished.samples.some((sample) => Number.isFinite(sample.gpu)), forcedGame: finished.forcedGame, refreshHz: Nexo.refreshHz?.() ?? null });
    const label = finished.name || (report.game ? `${report.game.name}` : t('cortex.sess.sessao4', { startedAt: when(finished.startedAt) }));
    const probeGame = (() => { const counts = new Map(); for (const probe of finished.probes) if (probe.fg?.gameId) { counts.set(probe.fg.gameId, (counts.get(probe.fg.gameId) || 0) + 1); } return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || null; })();
    const record = { id: finished.id, name: label, startedAt: finished.startedAt, endedAt, profile: finished.profile, report, auto: finished.auto, gameId: finished.gameId || probeGame, focus: focusOf(finished.probes), plano: finished.plano || null, forja: finished.forja || null,
      // Linha do tempo com no máximo ~600 pontos (sessão longa fica com pontos de 10 s, 20 s…), para caber no orçamento.
      timeline: NexoSession.compactTimeline(finished.samples, finished.startedAt, Math.max(5, Math.ceil((endedAt - finished.startedAt) / 1000 / 600))), fpsSeries: fpsResult?.series?.slice(0, 2000) || null };
    // Cortex: a sessão entra inteira na memória (o resumo eterno, a linha do tempo e as amostras para a câmera).
    // Mandou e esqueceu: nada espera e nada quebra a tela; a lista da sala relê depois.
    try { Promise.resolve(bridge?.cortexSession?.({ id: finished.id, summary: { game: report.game?.name || null, meta: report.meta, findings: report.findings, bottleneck: report.bottleneck, fps: report.fps }, record, samples: finished.samples })).then(() => renderList(), () => {}); } catch { /* sem ponte */ }
    const list = load(); list.unshift(record); persist(list);
    void renderList();
    recordActivity('sessao-de-observacao', `${label} · ${clock(report.meta.durationS)}`);
    setAppStatus(t('cortex.sess.monitoramentoAtivo'));
    Nexo.emit('learned');
    Nexo.emit('session-state');
    // "Sem interrupções" (Cortex): o aviso pós-partida fica guardado para o resumo em vez de aparecer.
    // Sessão automática nunca abre o relatório sozinha: com o aviso guardado, nada aparece (antes caía no openReport).
    if (finished.auto) { if (!Nexo.cortexKeep?.(t('cortex.sess.relatorioSessaoFicouPronto', { label }))) showToast(t('cortex.sess.relatorioSessaoPronto', { label }), { label: t('cortex.sess.ver'), run: () => { Nexo.go('sessions'); void openReport(record.id); } }); } else void openReport(record.id);
  }

  /* ---------- Relatório ---------- */
  const chip = (text, extra = '') => `<span class="chip ${extra}">${escapeHtml(text)}</span>`;
  const lineItem = (line) => `<li>${escapeHtml(line)}</li>`;

  function findingHtml(finding) {
    const limits = finding.limits?.length ? `<ul class="limits">${finding.limits.map(lineItem).join('')}</ul>` : '';
    return `<article class="insight" data-severity="${escapeHtml(finding.severity)}"><div class="insight-head"><span class="sev" aria-hidden="true"><svg><use href="#${finding.severity === 'info' ? 'i-spark' : 'i-alert'}"/></svg></span><strong>${escapeHtml(finding.title)}</strong><span>${t('cortex.sess.confianca', { confidence: Number(finding.confidence) || 0 })}</span></div>
      <p>${escapeHtml(finding.detail)}</p><ul>${(finding.evidence || []).map(lineItem).join('')}</ul>
      ${limits}</article>`;
  }

  /** Monta o relatório de uma sessão gravada (conclusão, achados, FPS e programas). */
  function reportHtml(record) {
    const r = record.report;
    const m = r.meta;
    const fgItem = (item) => `<li><span>${escapeHtml(item.name)}</span><b>${clock(item.seconds)}</b>${item.isGame ? chip(t('cortex.sess.jogo'), 'risk-baixo') : ''}</li>`;
    const fg = r.foreground?.length ? `<ul class="fg-list">${r.foreground.map(fgItem).join('')}</ul>` : `<p class="muted">${t('cortex.sess.semDadosPrimeiroPlano')}</p>`;
    r.background = r.background || {};
    const bg = [r.background.cpu ? t('cortex.sess.cpuMediaLeituras', { name: r.background.cpu.name, avg: dec(r.background.cpu.avg), presence: dec(r.background.cpu.presence * 100, 0) }) : null, r.background.gpu ? t('cortex.sess.gpuMedia', { name: r.background.gpu.name, avg: dec(r.background.gpu.avg) }) : null].filter(Boolean);
    const durationChip = chip(t('cortex.sess.sessao5', { durationS: clock(m.durationS || 0) }));
    const gameChip = r.game ? chip(t('cortex.sess.jogoNome', { nome: r.game.name }), 'risk-baixo') : '';
    const background = bg.length ? `<h4>${t('cortex.sess.quemPesouSegundoPlano')}</h4><ul>${bg.map(lineItem).join('')}</ul>` : '';
    const overhead = r.overhead ? `<h4>${t('cortex.sess.custoNexo')}</h4><p>${t('cortex.sess.cpuPicoMb', { cpuAvg: dec(r.overhead.cpuAvg), cpuMax: dec(r.overhead.cpuMax), memMB: dec(r.overhead.memMB, 0), note: escapeHtml(r.overhead.note) })}</p>` : '';
    return `<div class="chips-row">${durationChip}${chip(NexoProfiles.nome(record.profile))}${gameChip}${chip(m.hasFps ? t('cortex.sess.fpsMedido') : t('cortex.sess.semFps'))}${chip(m.hasGpuSensor ? t('cortex.sess.sensorGpu') : t('cortex.sess.semSensorGpu'))}</div>
      <p class="verdict">${escapeHtml(r.conclusion)}</p>${window.NexoForja.frase(record.forja)}
      <div class="findings">${(r.findings || []).map(findingHtml).join('')}</div>
      <h4>${t('cortex.sess.linhaTempo')}</h4>${record.timeline?.length ? `<div class="chart-body rep-chart"><canvas id="rep-chart" role="img" aria-label="${t('cortex.sess.graficoLinhaTempo')}"></canvas></div>` : `<p class="muted">${t('cortex.sess.linhaTempoDetalhadaDesta')}</p>`}
      ${r.fps ? `${fpsHtml(r.fps, record.fpsSeries?.length > 1)}<div id="rep-fluidez"></div>` : ''}
      <h4>${t('cortex.sess.programasPrimeiroPlano')}</h4>${fg}
      ${background}
      ${overhead}
      <p class="muted">${escapeHtml(r.limits)}</p>`;
  }

  /** Abre o relatório de uma sessão gravada numa janela (a cópia local, se ainda existir; senão, a memória do Cortex). */
  async function openReport(id) {
    let record = load().find((session) => session.id === id) || null;
    let guardada; // a leitura do Cortex, quando a sessão veio dele
    if (!record && bridge?.cortexSessionGet) { try { guardada = await bridge.cortexSessionGet(id); record = recordFromMemory(guardada); } catch { record = null; } }
    if (!record) { showToast(t('cortex.sess.naoAcheiSessao')); return; }
    Nexo.dialog({ title: record.name, wide: true, html: reportHtml(record), actions: [
      { id: 'export', label: t('cortex.sess.exportarJson'), keepOpen: true, onClick: () => exportRecord(record) }, { id: 'close', label: t('window.close'), tone: 'primary' }] });
    requestAnimationFrame(() => drawReportCharts(record));
    void mostrarFluidez(id, guardada?.fluidez);
  }

  /* ---------- Lista da sala: todas as sessões da memória do Cortex, em páginas ---------- */
  const listState = { items: [], next: null, total: 0, source: 'local', loading: false, token: 0 };
  /** O cartão da lista, do armazenamento local ou da memória (os dois viram o mesmo formato). */
  const cardOfLocal = (record) => ({ id: record.id, name: record.name, game: record.report.game?.name || null, startedAt: record.startedAt, durationS: record.report.meta.durationS, profile: record.profile, auto: record.auto,
    fpsAvg: record.report.fps ? record.report.fps.avgFps : null, conclusion: record.report.conclusion, findings: record.report.findings.filter((finding) => finding.severity !== 'info').slice(0, 3), hasResumo: true });
  function cardHtml(item) {
    const fpsText = Number.isFinite(item.fpsAvg) ? ` · ${t('cortex.sess.fpsMedios', { fpsAvg: dec(item.fpsAvg, 0) })}` : '';
    const findings = (item.findings || []).map((finding) => chip(finding.title, finding.severity === 'bad' ? 'risk-alto' : 'risk-moderado')).join('');
    const title = item.name || item.game || (Number.isFinite(item.startedAt) ? t('cortex.sess.sessao4', { startedAt: when(item.startedAt) }) : t('cortex.sess.sessao2'));
    const meta = [Number.isFinite(item.startedAt) ? when(item.startedAt) : null, Number.isFinite(item.durationS) ? clock(item.durationS) : null, item.profile ? NexoProfiles.nome(item.profile) : null].filter(Boolean).map((parte) => escapeHtml(parte)).join(' · ');
    // A conclusão só entra quando diz algo que os achados ainda não dizem.
    const repeated = (item.findings || []).some((finding) => String(item.conclusion || '').includes(finding.title));
    return `<article class="sess-card" data-id="${escapeHtml(item.id)}"><div class="sess-main"><strong>${escapeHtml(title)}</strong>
        <p class="j-meta">${meta}${fpsText}${item.auto ? ` · ${t('cortex.sess.automatica')}` : ''}${item.hasResumo ? '' : ` · ${t('cortex.sess.resumoCurto')}`}</p>
        ${item.conclusion && !repeated ? `<p class="sess-concl">${escapeHtml(item.conclusion)}</p>` : ''}</div>${findings ? `<div class="chips-row">${findings}</div>` : `<span></span>`}
        <button class="btn sm" type="button" data-open="${escapeHtml(item.id)}">${t('cortex.sess.verRelatorio')}</button></article>`;
  }
  function paintList() {
    const box = document.getElementById('sess-list');
    const more = document.getElementById('sess-more');
    box.innerHTML = listState.items.length ? listState.items.map(cardHtml).join('') : `<div class="empty-art">${Nexo.constellation()}<span>${t('cortex.sess.nenhumaSessaoGravadaAinda')}</span></div>`;
    more.hidden = !listState.next;
    more.disabled = listState.loading;
    const count = listState.source === 'memoria'
      ? plural('cortex.sess.naMemoriaDoCortex', listState.total)
      : t('cortex.sess.10MaisRecentesFicam');
    setText('sess-count', count);
  }
  /** Desenha a lista: a primeira página da memória do Cortex (sem ela, o armazenamento local). */
  async function renderList() {
    const token = ++listState.token;
    if (!bridge?.cortexSessionsPage) { Object.assign(listState, { items: load().map(cardOfLocal), next: null, total: load().length, source: 'local' }); paintList(); return; }
    let page = null;
    try { page = await bridge.cortexSessionsPage({ limit: PAGE }); } catch { page = null; }
    if (token !== listState.token) return; // outra leitura começou depois desta
    if (!page || !Array.isArray(page.items)) Object.assign(listState, { items: load().map(cardOfLocal), next: null, total: load().length, source: 'local' });
    else Object.assign(listState, { items: page.items, next: page.next, total: Number(page.total) || page.items.length, source: 'memoria' });
    paintList();
  }
  /** A próxima página (o botão "Mostrar mais sessões"). */
  async function loadMore() {
    if (!listState.next || listState.loading || !bridge?.cortexSessionsPage) return;
    listState.loading = true; paintList();
    const token = listState.token;
    try {
      const page = await bridge.cortexSessionsPage({ limit: PAGE, before: listState.next });
      if (token === listState.token && Array.isArray(page?.items)) {
        const seen = new Set(listState.items.map((item) => item.id));
        listState.items.push(...page.items.filter((item) => !seen.has(item.id)));
        listState.next = page.next;
      }
    } catch (error) { showToast(error.message || t('cortex.sess.naoConseguiLerMais')); }
    listState.loading = false; paintList();
  }
  /** Migração única: as sessões do armazenamento local entram na memória do Cortex (o Cortex não duplica). */
  async function migrateOnce() {
    try {
      if (localStorage.getItem(MIGRATED_KEY) || !bridge?.cortexMigrateSessions) return;
      const result = await bridge.cortexMigrateSessions(load());
      if (result?.ok === true) { localStorage.setItem(MIGRATED_KEY, String(Date.now())); void renderList(); }
    } catch { /* tenta de novo na próxima abertura; nada local é apagado */ }
  }
  Object.assign(ctx, { chip, loadMore, migrateOnce, openReport, renderList, start, stop });
};
