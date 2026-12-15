/*
 * Gravação, relatório e a lista: parte de src/view-sessions.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-sessions/gravacao'] = function instalar(ctx) {
  const {
    MAX_SECONDS, MIGRATED_KEY, PAGE, avg, bridge, clock, dec, drawLive, drawReportCharts, exportRecord, focusOf,
    fps, fpsHtml, load, onProbe, pct, persist, recordFromMemory, refreshAccess, refreshFps, renderRec,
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
    setAppStatus('Aguardando a permissão do Windows');
    try {
      const result = await bridge.grantFpsAccess();
      if (result.declined) { showToast('Você recusou a permissão no Windows; nada mudou.'); return false; }
      if (!result.ok) { showToast(`O Windows não aceitou: ${result.note || 'motivo desconhecido'}.`); return false; }
      if (result.changed) {
        Nexo.journal.record({ actionId: 'perf-log-users', title: 'Liberar a medição de FPS', risk: 'baixo', reversible: true, before: { member: false }, after: { member: true }, authorization: 'permissão de administrador (UAC) do Windows', detail: 'Usuário adicionado ao grupo Performance Log Users (S-1-5-32-559).' });
        Nexo.emit('journal');
        recordActivity('Acesso ao FPS liberado', 'Grupo Performance Log Users');
      }
      if (result.access?.needsRelogin) await Nexo.confirm({ title: 'Falta só um passo', body: 'O Windows só aplica a mudança de grupo depois que você sai e entra de novo (ou reinicia o PC). Até lá, o FPS só funciona com o Nexo aberto como administrador.', confirmLabel: 'Entendi', cancelLabel: 'Fechar' });
      else showToast('Medição de FPS liberada.');
      return true;
    } catch (error) { showToast(error.message || 'Não foi possível liberar o acesso.'); return false; }
    finally { setAppStatus('Monitoramento ativo'); refreshAccess(); }
  };
  Nexo.revokeFpsAccess = async function revokeFpsAccess() {
    let result;
    try { result = await bridge.revokeFpsAccess(); } catch (error) { showToast(error.message || 'Não foi possível tirar o acesso.'); return false; }
    if (result.declined) { showToast('Você recusou a permissão no Windows; nada mudou.'); return false; }
    if (!result.ok) { showToast(`O Windows não aceitou: ${result.note || 'motivo desconhecido'}.`); return false; }
    refreshAccess();
    showToast('O seu usuário saiu do grupo. Vale a partir da próxima entrada no Windows.');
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
        gpu3d: last.gpu3d ?? null, gpuClockRatio: last.gpuClockRatio ?? null, gpuPowerPct: last.gpuPowerPct ?? null, gpuLimits: last.gpuLimits ?? null, gpuHot: last.gpuHot ?? null, vramPct: last.vramPct ?? null };
      if (Number.isFinite(raw.cpu)) ctx.rec.samples.push(sample);
      ctx.rec.overheadCpu.push((raw.appCpu || 0) + (ctx.rec.probeSelf?.cpu || 0));
      ctx.rec.overheadMem.push((raw.appMemMB || 0) + (ctx.rec.probeSelf?.memMB || 0));
      setText('rec-clock', clock((Date.now() - ctx.rec.startedAt) / 1000));
      setText('live-cpu', pct(sample.cpu)); setText('live-core', pct(sample.maxCore)); setText('live-gpu', pct(sample.gpu)); setText('live-mem', pct(sample.mem));
      setText('live-temp', Number.isFinite(sample.temp) ? `${Math.round(sample.temp)} °C` : '--');
      setText('live-fps', Number.isFinite(ctx.rec.lastFps) ? dec(ctx.rec.lastFps, 0) : '--');
      setText('live-overhead', `Custo do Nexo nesta sessão: ${dec(avg(ctx.rec.overheadCpu), 1)}% da CPU e ${dec(avg(ctx.rec.overheadMem), 0)} MB (inclui a sonda e o serviço WMI que ela consulta; não inclui o PresentMon).`);
      drawLive();
      if (ctx.rec.samples.length >= MAX_SECONDS) void stop();
    } catch (error) { showLiveError(error.message || 'Falha ao ler o sistema.'); }
    finally { if (ctx.rec) ctx.rec.busy = false; }
  }

  async function start(options = {}) {
    if (ctx.rec || ctx.starting) return;
    ctx.starting = true;
    try { await beginRecording(options); } finally { ctx.starting = false; }
  }

  /** Começa uma sessão de observação (manual ou automática), com a sonda e o FPS se pedidos. */
  async function beginRecording(options) {
    if (!bridge?.sampleSession) { showToast('As sessões estão disponíveis no aplicativo desktop.'); return; }
    if (Nexo.state.labRunning || Nexo.state.rebootMeasuring) { showToast('O Nexo está medindo o PC agora; a sessão fica para depois.'); return; }
    const auto = options.auto === true;
    if (!fps.status) await refreshFps();
    let useFps = auto ? Boolean(fps.status?.available && fps.access?.ready) : document.getElementById('sess-fps').checked;
    if (!auto && useFps && fps.status?.available && fps.access && fps.access.platform === 'win32' && !fps.access.ready) {
      const choice = await new Promise((resolve) => {
        const dialog = Nexo.dialog({ title: 'Liberar a medição de FPS?', html: `<p>O PresentMon só lê os quadros se o seu usuário estiver no grupo “Performance Log Users”. O Nexo pode fazer isso agora, sozinho: o Windows vai pedir a sua permissão (UAC). ${fps.access.needsRelogin ? 'Você já está no grupo, mas precisa sair e entrar de novo no Windows para valer.' : 'Depois é preciso sair e entrar de novo no Windows.'}</p>`,
          actions: [{ id: 'nofps', label: 'Gravar sem FPS', onClick: () => resolve('nofps') }, ...(fps.access.needsRelogin ? [] : [{ id: 'grant', label: 'Liberar automaticamente', tone: 'primary', onClick: () => resolve('grant') }])] });
        dialog.done.then((answer) => { resolve(answer === 'dismiss' ? 'cancel' : answer); return answer; }).catch(() => resolve('cancel'));
      });
      if (choice === 'cancel') return;
      if (choice === 'grant') await Nexo.grantFpsAccess();
      useFps = Boolean(fps.access?.ready);
    }
    if (!auto && useFps && !fps.status?.available) {
      const proceed = await Nexo.confirm({ title: 'PresentMon não encontrado', body: 'Sem o componente, a sessão grava o sistema e os programas, mas não o FPS. Você pode escolher o arquivo em “Componentes”.', confirmLabel: 'Gravar sem FPS' });
      if (!proceed) return;
      useFps = false;
    }
    ctx.rec = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: String(options.name ?? document.getElementById('sess-name').value).trim().slice(0, 60), startedAt: Date.now(), profile: Nexo.profile.id || NexoProfiles.DEFAULT,
      samples: [], probes: [], overheadCpu: [], overheadMem: [], useProbe: auto ? true : document.getElementById('sess-probe').checked, useFps, lastFps: null, fpsResult: null, forcedGame: null, fg: null, probeSelf: null, busy: false,
      auto, gameId: options.gameId || null, watchPid: options.pid || null };
    showLiveError('');
    renderRec();
    setText('live-fg', ctx.rec.useProbe ? 'Aguardando o primeiro plano…' : 'Observação detalhada desligada');
    await bridge.sampleSession().catch(() => null); // marca o ponto de partida do uso por núcleo
    if (ctx.rec.useProbe) {
      ctx.stopProbeListener = bridge.onProbe(onProbe);
      const result = await bridge.startProbe().catch((error) => ({ ok: false, reason: error.message }));
      if (!result.ok) { ctx.rec.useProbe = false; showLiveError(result.reason || 'A sonda não pôde ser iniciada.'); }
    }
    ctx.timers = [setInterval(tick, 1000), setInterval(() => Nexo.refreshSensors?.(), 5000)];
    Nexo.refreshSensors?.();
    setAppStatus(auto ? `Gravando ${ctx.rec.name || 'a sessão'} (automático)` : 'Gravando sessão');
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
    setAppStatus('Analisando sessão');
    let { fpsResult } = finished;
    if (!fpsResult && (fps.active || finished.useFps)) { try { fpsResult = await bridge.stopFps(); } catch { fpsResult = null; } }
    fps.active = false;
    if (finished.useProbe) await bridge.stopProbe().catch(() => {});
    const endedAt = Date.now();
    const memory = finished.overheadMem.filter(Number.isFinite);
    const overhead = { cpuAvg: avg(finished.overheadCpu), cpuMax: finished.overheadCpu.length ? Math.max(...finished.overheadCpu) : null, memMB: avg(memory), note: 'Inclui o Nexo, a sonda e o serviço WMI que responde a ela; não inclui o PresentMon.' };
    const report = NexoSession.analyze({ name: finished.name, profile: finished.profile, startedAt: finished.startedAt, endedAt, samples: finished.samples, probes: finished.probes, fps: fpsResult?.summary || null,
      overhead, hasGpuSensor: finished.samples.some((sample) => Number.isFinite(sample.gpu)), forcedGame: finished.forcedGame, refreshHz: Nexo.refreshHz?.() ?? null });
    const label = finished.name || (report.game ? `${report.game.name}` : `Sessão de ${when(finished.startedAt)}`);
    const probeGame = (() => { const counts = new Map(); for (const probe of finished.probes) if (probe.fg?.gameId) { counts.set(probe.fg.gameId, (counts.get(probe.fg.gameId) || 0) + 1); } return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || null; })();
    const record = { id: finished.id, name: label, startedAt: finished.startedAt, endedAt, profile: finished.profile, report, auto: finished.auto, gameId: finished.gameId || probeGame, focus: focusOf(finished.probes),
      // Linha do tempo com no máximo ~600 pontos (sessão longa fica com pontos de 10 s, 20 s…), para caber no orçamento.
      timeline: NexoSession.compactTimeline(finished.samples, finished.startedAt, Math.max(5, Math.ceil((endedAt - finished.startedAt) / 1000 / 600))), fpsSeries: fpsResult?.series?.slice(0, 2000) || null };
    // Cortex: a sessão entra inteira na memória (o resumo eterno, a linha do tempo e as amostras para a câmera).
    // Mandou e esqueceu: nada espera e nada quebra a tela; a lista da sala relê depois.
    try { Promise.resolve(bridge?.cortexSession?.({ id: finished.id, summary: { game: report.game?.name || null, meta: report.meta, findings: report.findings, bottleneck: report.bottleneck, fps: report.fps }, record, samples: finished.samples })).then(() => renderList(), () => {}); } catch { /* sem ponte */ }
    const list = load(); list.unshift(record); persist(list);
    void renderList();
    recordActivity('Sessão de observação', `${label} · ${clock(report.meta.durationS)}`);
    setAppStatus('Monitoramento ativo');
    Nexo.emit('learned');
    Nexo.emit('session-state');
    // "Sem interrupções" (Cortex): o aviso pós-partida fica guardado para o resumo em vez de aparecer.
    // Sessão automática nunca abre o relatório sozinha: com o aviso guardado, nada aparece (antes caía no openReport).
    if (finished.auto) { if (!Nexo.cortexKeep?.(`O relatório da sessão de ${label} ficou pronto (Cortex → Sessões).`)) showToast(`Relatório da sessão de ${label} pronto.`, { label: 'Ver', run: () => { Nexo.go('sessions'); void openReport(record.id); } }); } else void openReport(record.id);
  }

  /* ---------- Relatório ---------- */
  const chip = (text, extra = '') => `<span class="chip ${extra}">${escapeHtml(text)}</span>`;
  const lineItem = (line) => `<li>${escapeHtml(line)}</li>`;

  function findingHtml(finding) {
    const limits = finding.limits?.length ? `<ul class="limits">${finding.limits.map(lineItem).join('')}</ul>` : '';
    return `<article class="insight" data-severity="${escapeHtml(finding.severity)}"><div class="insight-head"><span class="sev" aria-hidden="true"><svg><use href="#${finding.severity === 'info' ? 'i-spark' : 'i-alert'}"/></svg></span><strong>${escapeHtml(finding.title)}</strong><span>confiança ${Number(finding.confidence) || 0}%</span></div>
      <p>${escapeHtml(finding.detail)}</p><ul>${(finding.evidence || []).map(lineItem).join('')}</ul>
      ${limits}</article>`;
  }

  /** Monta o relatório de uma sessão gravada (conclusão, achados, FPS e programas). */
  function reportHtml(record) {
    const r = record.report;
    const m = r.meta;
    const fgItem = (item) => `<li><span>${escapeHtml(item.name)}</span><b>${clock(item.seconds)}</b>${item.isGame ? chip('jogo', 'risk-baixo') : ''}</li>`;
    const fg = r.foreground?.length ? `<ul class="fg-list">${r.foreground.map(fgItem).join('')}</ul>` : '<p class="muted">Sem dados de primeiro plano (observação detalhada desligada ou indisponível).</p>';
    r.background = r.background || {};
    const bg = [r.background.cpu ? `CPU: ${r.background.cpu.name} (média ${dec(r.background.cpu.avg)}% em ${dec(r.background.cpu.presence * 100, 0)}% das leituras)` : null, r.background.gpu ? `GPU: ${r.background.gpu.name} (média ${dec(r.background.gpu.avg)}%)` : null].filter(Boolean);
    const durationChip = chip(`${clock(m.durationS || 0)} de sessão`);
    const gameChip = r.game ? chip(`Jogo: ${r.game.name}`, 'risk-baixo') : '';
    const background = bg.length ? `<h4>Quem pesou em segundo plano</h4><ul>${bg.map(lineItem).join('')}</ul>` : '';
    const overhead = r.overhead ? `<h4>Custo do Nexo</h4><p>Média de ${dec(r.overhead.cpuAvg)}% da CPU (pico ${dec(r.overhead.cpuMax)}%) e ${dec(r.overhead.memMB, 0)} MB. ${escapeHtml(r.overhead.note)}</p>` : '';
    return `<div class="chips-row">${durationChip}${chip(NexoProfiles.get(record.profile).nome)}${gameChip}${chip(m.hasFps ? 'FPS medido' : 'Sem FPS')}${chip(m.hasGpuSensor ? 'Sensor de GPU' : 'Sem sensor de GPU')}</div>
      <p class="verdict">${escapeHtml(r.conclusion)}</p>
      <div class="findings">${(r.findings || []).map(findingHtml).join('')}</div>
      <h4>Linha do tempo</h4>${record.timeline?.length ? '<div class="chart-body rep-chart"><canvas id="rep-chart" role="img" aria-label="Uso de CPU, vídeo e memória ao longo da sessão"></canvas></div>' : '<p class="muted">A linha do tempo detalhada desta sessão já saiu da câmera do Cortex (ela guarda só os últimos 7 dias). O resumo acima fica para sempre.</p>'}
      ${r.fps ? fpsHtml(r.fps, record.fpsSeries?.length > 1) : ''}
      <h4>Programas em primeiro plano</h4>${fg}
      ${background}
      ${overhead}
      <p class="muted">${escapeHtml(r.limits)}</p>`;
  }

  /** Abre o relatório de uma sessão gravada numa janela (a cópia local, se ainda existir; senão, a memória do Cortex). */
  async function openReport(id) {
    let record = load().find((session) => session.id === id) || null;
    if (!record && bridge?.cortexSessionGet) { try { record = recordFromMemory(await bridge.cortexSessionGet(id)); } catch { record = null; } }
    if (!record) { showToast('Não achei esta sessão.'); return; }
    // Aberto no Cortex (a sala Sessões), o relatório ganha o traço dele (cortex.css: .cx-modal).
    Nexo.dialog({ title: record.name, wide: true, className: Nexo.state.view === 'cortex' ? 'cx-modal' : '', html: reportHtml(record), actions: [
      { id: 'export', label: 'Exportar JSON', keepOpen: true, onClick: () => exportRecord(record) }, { id: 'close', label: 'Fechar', tone: 'primary' }] });
    requestAnimationFrame(() => drawReportCharts(record));
  }

  /* ---------- Lista da sala: todas as sessões da memória do Cortex, em páginas ---------- */
  const listState = { items: [], next: null, total: 0, source: 'local', loading: false, token: 0 };
  /** O cartão da lista, do armazenamento local ou da memória (os dois viram o mesmo formato). */
  const cardOfLocal = (record) => ({ id: record.id, name: record.name, game: record.report.game?.name || null, startedAt: record.startedAt, durationS: record.report.meta.durationS, profile: record.profile, auto: record.auto,
    fpsAvg: record.report.fps ? record.report.fps.avgFps : null, conclusion: record.report.conclusion, findings: record.report.findings.filter((finding) => finding.severity !== 'info').slice(0, 3), hasResumo: true });
  function cardHtml(item) {
    const fpsText = Number.isFinite(item.fpsAvg) ? ` · ${dec(item.fpsAvg, 0)} FPS médios` : '';
    const findings = (item.findings || []).map((finding) => chip(finding.title, finding.severity === 'bad' ? 'risk-alto' : 'risk-moderado')).join('');
    const title = item.name || item.game || (Number.isFinite(item.startedAt) ? `Sessão de ${when(item.startedAt)}` : 'Sessão');
    const meta = [Number.isFinite(item.startedAt) ? when(item.startedAt) : null, Number.isFinite(item.durationS) ? clock(item.durationS) : null, item.profile ? NexoProfiles.get(item.profile).nome : null].filter(Boolean).map((parte) => escapeHtml(parte)).join(' · ');
    return `<article class="sheet sess-card" data-id="${escapeHtml(item.id)}"><header><strong>${escapeHtml(title)}</strong>${item.game ? chip('jogo', 'risk-baixo') : ''}${item.auto ? chip('automática') : ''}${item.hasResumo ? '' : chip('resumo curto')}</header>
        <div class="j-meta">${meta}${fpsText}</div>
        <p class="sess-concl">${escapeHtml(item.conclusion || '')}</p>
        <div class="chips-row">${findings}</div>
        <button class="btn sm" type="button" data-open="${escapeHtml(item.id)}">Ver relatório</button></article>`;
  }
  function paintList() {
    const box = document.getElementById('sess-list');
    const more = document.getElementById('sess-more');
    box.innerHTML = listState.items.length ? listState.items.map(cardHtml).join('') : `<div class="sheet empty-art">${Nexo.constellation()}<span>Nenhuma sessão gravada ainda. Inicie uma enquanto joga ou trabalha para ver onde está o limite do seu PC.</span></div>`;
    more.hidden = !listState.next;
    more.disabled = listState.loading;
    const count = listState.source === 'memoria'
      ? `${listState.total === 1 ? 'Uma sessão' : `${listState.total} sessões`} na memória do Cortex, das mais recentes para as mais antigas. O resumo de cada uma fica para sempre, só neste computador; a linha do tempo detalhada fica 7 dias.`
      : 'As 10 mais recentes ficam neste computador.';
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
    } catch (error) { showToast(error.message || 'Não consegui ler mais sessões agora.'); }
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
