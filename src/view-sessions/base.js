/*
 * Base da página e componentes: parte de src/view-sessions.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-sessions/base'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const MAX_SESSIONS = 10;
  const PAGE = 12;
  const MIGRATED_KEY = 'nexo-sessoes-migradas-v1';
  const MAX_SECONDS = 4 * 3600;
  const bridge = desktopBridge;
  ctx.rec = null;
  // Outras páginas perguntam antes de rodar trabalho pesado (ex.: a leitura quieta dos drivers).
  Nexo.recording = () => Boolean(ctx.rec);
  ctx.starting = false; // evita duas gravações ao mesmo tempo (clique duplo, ou jogo abrindo enquanto a caixa de diálogo está aberta)
  ctx.timers = [];
  ctx.stopProbeListener = null;
  const fps = { status: null, active: false, access: null };
  const FPS_PREF = 'nexo-sess-fps';

  const load = () => { const stored = readJSON(Nexo.keys.sessions, []); return Array.isArray(stored) ? stored : []; };
  /*
   * Sessões têm orçamento próprio no armazenamento local (1,5 MB): se passar, saem primeiro as séries de FPS das mais
   * antigas e depois as sessões mais antigas — assim nunca disputam o espaço do histórico e do aprendizado.
   */
  const SESSIONS_BUDGET = 1.5 * 1024 * 1024;
  const persist = (list) => {
    let kept = list.slice(0, MAX_SESSIONS);
    const size = () => JSON.stringify(kept).length;
    for (let i = kept.length - 1; i > 0 && size() > SESSIONS_BUDGET; i -= 1) if (kept[i].fpsSeries) kept[i] = { ...kept[i], fpsSeries: null };
    while (kept.length > 1 && size() > SESSIONS_BUDGET) kept = kept.slice(0, -1);
    let ok = writeJSON(Nexo.keys.sessions, kept);
    while (!ok && kept.length > 1) { kept = kept.slice(0, -1); ok = writeJSON(Nexo.keys.sessions, kept); }
    if (!ok) showToast(t('cortex.sess.naoFoiPossivelGuardar'));
    else if (kept.length < Math.min(list.length, MAX_SESSIONS)) console.warn('[sessões] espaço local cheio: as sessões mais antigas saíram', { guardadas: kept.length });
  };
  const clock = (total) => {
    const s = Math.max(0, Math.round(total)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
    const minutesAndSeconds = `${String(m).padStart(h ? 2 : 1, '0').padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return h ? `${h}:${minutesAndSeconds}` : minutesAndSeconds;
  };
  const pct = (value) => (Number.isFinite(value) ? `${Math.round(value)}%` : '--');
  const dec = (value, digits = 1) => (Number.isFinite(value) ? numeroFixo(value, digits) : '--');
  const when = (at) => window.NexoI18n.fmtDate(at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const avg = (list) => { const v = list.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

  /* ---------- Acesso ao FPS: grupo "Performance Log Users", liberado automaticamente com o UAC ---------- */
  async function refreshAccess() {
    try { fps.access = await bridge.getFpsAccess(); } catch { fps.access = null; }
    const { access } = fps;
    const text = !access || access.platform !== 'win32' ? t('cortex.sess.disponivelSoWindows')
      : access.admin ? t('cortex.sess.nexoRodandoComoAdministrador')
      : access.inToken ? t('cortex.sess.liberadoUsuarioGrupoPerformance')
      : access.needsRelogin ? t('cortex.sess.quaseLaVoceJa')
      : t('cortex.sess.bloqueadoUsuarioNaoGrupo');
    setText('fps-access-text', text);
    document.getElementById('fps-grant').hidden = !access || access.platform !== 'win32' || access.ready || access.needsRelogin;
    document.getElementById('fps-revoke').hidden = !access || !(access.member || access.inToken);
  }

  /* ---------- Componentes ---------- */
  async function refreshFps() {
    try { fps.status = await bridge.getFpsStatus(); } catch { fps.status = { available: false, source: null, name: null, platform: 'desconhecida' }; }
    const { status } = fps;
    const where = status.source === 'escolhido' ? t('cortex.sess.escolhidoVoce') : t('cortex.sess.embutidoInstalador');
    setText('fps-note', status.available ? t('cortex.sess.componenteExigeGrupoPerformance', { name: status.name, where }) : status.platform && status.platform !== 'win32' ? t('cortex.sess.disponivelSoWindows') : t('cortex.sess.componenteNaoEncontradoEscolha'));
    const mudou = t(status.source === 'escolhido' ? 'cortex.sess.medidorEscolhidoMudou' : 'cortex.sess.medidorDaCasaMudou');
    const versao = t(status.conferido ? 'cortex.sess.medidorConferido' : 'cortex.sess.medidorOutraVersao');
    setText('fps-status-text', status.available ? `${status.name} · ${where} · ${versao}` : status.motivo === 'mudou' ? mudou : t('cortex.sess.naoEncontradoNestaInstalacao'));
    document.getElementById('fps-clear').hidden = status.source !== 'escolhido';
    if (status.platform === 'linux') {
      setText('fps-note', status.available ? t('cortex.sess.mangohudInstaladoRodeJogo') : t('cortex.sess.instaleMangohudPacoteMangohud'));
      setText('mango-status', status.available ? t('cortex.sess.instaladoSteamPropriedadesJogo') : t('cortex.sess.naoEncontradoInstalePacote'));
      setText('mango-launch', status.launchOption || '');
    }
    await refreshAccess();
    // Primeira vez: com o FPS pronto para medir, a opção já vem ligada. Depois vale a última escolha da pessoa.
    const toggle = document.getElementById('sess-fps');
    let stored = null;
    try { stored = localStorage.getItem(FPS_PREF); } catch { /* sem armazenamento */ }
    if (stored === null && !ctx.rec) toggle.checked = Boolean(status.available && (fps.access?.ready || status.platform === 'linux'));
    else if (stored !== null && !ctx.rec) toggle.checked = stored === '1';
  }

  /* ---------- Gravação ---------- */
  function showLiveError(message) {
    const box = document.getElementById('live-error');
    box.textContent = message || '';
    box.hidden = !message;
  }

  /** Atualiza o cartão da gravação em andamento (tempo, programa em primeiro plano, FPS). */
  function renderRec() {
    const recording = Boolean(ctx.rec);
    const button = document.getElementById('rec-toggle');
    button.classList.toggle('on', recording);
    button.setAttribute('aria-label', recording ? t('cortex.sess.pararAnalisarSessao') : t('cortex.sess.iniciarSessao'));
    setText('rec-label', recording ? t('cortex.sess.parar') : t('cortex.sess.gravar'));
    button.setAttribute('aria-pressed', String(recording));
    setText('rec-state', recording ? t('cortex.sess.gravandoSessao') : t('cortex.sess.prontoGravar'));
    setText('rec-sub', recording ? t('cortex.sess.usePcNormalmenteToque') : t('cortex.sess.escolhaOpcoesInicieVoce'));
    document.getElementById('rec-options').hidden = recording;
    document.getElementById('rec-live').hidden = !recording;
    if (!recording) setText('rec-clock', '00:00');
  }

  async function startFps(pid) {
    if (!ctx.rec?.useFps || fps.active || ctx.rec.fpsResult || !pid) return;
    fps.active = true;
    try { await bridge.startFps({ pid }); showLiveError(''); }
    catch (error) { fps.active = false; ctx.rec.useFps = false; showLiveError(error.message || t('cortex.sess.naoFoiPossivelIniciar')); }
  }

  /** Guarda uma leitura da sonda (programa em primeiro plano e quem mais pesa) na gravação. */
  function onProbe(sample) {
    if (!ctx.rec) return;
    ctx.rec.probes.push(sample);
    if (ctx.rec.probes.length > 3000) ctx.rec.probes.shift();
    ctx.rec.fg = sample.fg;
    ctx.rec.probeSelf = sample.self;
    const chip = document.getElementById('live-fg');
    chip.textContent = sample.fg ? t(sample.fg.isGame || ctx.rec.forcedGame === sample.fg.name ? 'cortex.sess.primeiroPlanoJogo' : 'cortex.sess.primeiroPlanoNome', { nome: sample.fg.name }) : t('cortex.sess.semProgramaPrimeiroPlano');
    chip.classList.toggle('risk-baixo', Boolean(sample.fg?.isGame || ctx.rec.forcedGame === sample.fg?.name));
    const isGame = Boolean(sample.fg?.isGame || (ctx.rec.forcedGame && ctx.rec.forcedGame === sample.fg?.name));
    document.getElementById('live-mark-game').hidden = !sample.fg || isGame;
    document.getElementById('live-fps-now').hidden = !(ctx.rec.useFps && sample.fg && !fps.active && !ctx.rec.fpsResult && !isGame);
    if (isGame) void startFps(sample.fg.pid);
  }

  function drawLive() {
    const tail = ctx.rec.samples.slice(-120);
    if (tail.length < 2) return;
    const colors = Nexo.charts.palette();
    const series = (key) => tail.map((sample) => [sample.t, sample[key]]);
    const lines = [{ label: 'CPU', color: colors.cpu, data: series('cpu') }, { label: t('cortex.sess.nucleo'), color: colors.acpi, data: series('maxCore') }, { label: t('cortex.sess.memoria'), color: colors.mem, data: series('mem') }];
    if (tail.some((sample) => Number.isFinite(sample.gpu))) lines.splice(2, 0, { label: t('cortex.sess.video'), color: colors.gpu, data: series('gpu') });
    Nexo.charts.render(document.getElementById('live-chart'), { from: tail[0].t, to: tail[tail.length - 1].t, yMin: 0, yMax: 100, unit: '%', fill: false, series: lines, bands: [{ from: 95, to: 100, color: 'rgba(224, 134, 131, 0.08)' }] }, null);
  }

  /**
   * O foco da sessão para a regra do jogo do Cortex: quantas leituras da sonda, quantas sem primeiro plano (nulo = jogo)
   * e quais programas ficaram em tela cheia ou janela sem borda (só nome e contagem).
   */
  function focusOf(probes) {
    const full = new Map();
    let nulo = 0;
    for (const probe of probes) {
      if (!probe.fg) { nulo += 1; continue; }
      if (probe.fg.fullscreen === true && probe.fg.name) full.set(probe.fg.name, (full.get(probe.fg.name) || 0) + 1);
    }
    return { probes: probes.length, nulo, telaCheia: [...full].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name: String(name).slice(0, 80), n })) };
  }

  function fpsHtml(summary, hasSeries = true) {
    const rows = [[t('cortex.sess.fpsMedio'), dec(summary.avgFps, 0)], [t('cortex.sess.umPorCentoBaixo'), dec(summary.p1LowFps, 0)], [t('cortex.sess.umDecimoBaixo'), dec(summary.p01LowFps, 0)], [t('cortex.sess.tempoQuadroMediana'), `${dec(summary.frameMs?.p50)} ms`], [t('cortex.sess.tempoQuadroP99'), `${dec(summary.frameMs?.p99)} ms`], [t('cortex.sess.quadrosLentos'), String(summary.stutterCount)]];
    if (summary.hasBusy) rows.push([t('cortex.sess.quadrosLimitadosPelaGpu'), `${dec(summary.gpuBoundShare * 100, 0)}%`], [t('cortex.sess.quadrosLimitadosPelaCpu'), `${dec(summary.cpuBoundShare * 100, 0)}%`]);
    if (Number.isFinite(summary.tela?.composto)) rows.push([t('cortex.sess.quadrosDiretos'), `${dec((1 - summary.tela.composto) * 100, 0)}%`]);
    const row = ([name, value]) => `<tr><th>${name}</th><td>${value}</td></tr>`;
    return `<h4>${t('cortex.sess.fpsTempoQuadro')}</h4><table class="exp"><tbody>${rows.map(row).join('')}</tbody></table>${hasSeries ? `<div class="chart-body rep-chart"><canvas id="rep-fps" role="img" aria-label="${t('cortex.sess.fpsAoLongo')}"></canvas></div>` : ''}
      <p class="muted">${t('cortex.sess.1BaixoFpsCorrespondente')}</p>`;
  }

  /** Desenha os gráficos do relatório (linha do tempo e FPS). */
  function drawReportCharts(record) {
    if (!record.timeline?.length && !(record.fpsSeries?.length > 1)) return; // a câmera já podou: só o resumo
    const colors = Nexo.charts.palette();
    const start = record.startedAt;
    const at = (point) => start + point.s * 1000;
    const series = (key) => record.timeline.map((point) => [at(point), point[key]]);
    const lines = [{ label: 'CPU', color: colors.cpu, data: series('cpu') }, { label: t('cortex.sess.nucleo'), color: colors.acpi, data: series('maxCore') }, { label: t('cortex.sess.memoria'), color: colors.mem, data: series('mem') }];
    if (record.timeline.some((point) => Number.isFinite(point.gpu))) lines.splice(2, 0, { label: t('cortex.sess.video'), color: colors.gpu, data: series('gpu') });
    const chart = document.getElementById('rep-chart');
    if (chart) Nexo.charts.render(chart, { from: start, to: record.endedAt, yMin: 0, yMax: 100, unit: '%', fill: false, key: `rep:${record.id}`, series: lines, bands: [{ from: 95, to: 100, color: 'rgba(224, 134, 131, 0.08)' }] }, null);
    const fpsCanvas = document.getElementById('rep-fps');
    if (fpsCanvas && record.fpsSeries?.length > 1) {
      const step = (record.endedAt - start) / record.fpsSeries.length;
      Nexo.charts.render(fpsCanvas, { from: start, to: record.endedAt, unit: ' fps', fill: true, key: `fps:${record.id}`, series: [{ label: 'FPS', color: colors.gpu, data: record.fpsSeries.map((value, index) => [start + index * step, value]) }] }, null);
    }
  }

  function exportRecord(record) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexo-sessao-${new Date(record.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(t('cortex.sess.sessaoExportadaArquivoLocal'));
  }

  /**
   * Uma sessão da memória do Cortex no formato do relatório: o resumo eterno e, se a câmera ainda tiver, a linha do
   * tempo e o FPS por segundo. Sessão antiga que o Cortex só tinha pela metade vira um relatório curto.
   */
  function recordFromMemory(got) {
    if (!got?.card) return null;
    const card = got.card;
    const resumo = got.resumo;
    const report = resumo?.report || { meta: { durationS: card.durationS || 0, hasFps: Number.isFinite(card.fpsAvg), hasGpuSensor: false }, summary: {}, game: card.game ? { name: card.game } : null, foreground: [], findings: [], background: {},
      fps: null, overhead: null, conclusion: t('cortex.sess.destaSessaoSoResumo'), limits: '' };
    return { id: card.id, name: card.name || card.game || t('cortex.sess.sessao4', { startedAt: when(card.startedAt) }), startedAt: card.startedAt, endedAt: card.endedAt, profile: card.profile || NexoProfiles.DEFAULT, auto: card.auto, report,
      timeline: Array.isArray(got.timeline) ? got.timeline : [], fpsSeries: Array.isArray(got.fpsSeries) && got.fpsSeries.length ? got.fpsSeries : null, serieGone: got.serieGone === true, forja: resumo?.forja || null };
  }
  Object.assign(ctx, {
    FPS_PREF, MAX_SECONDS, MIGRATED_KEY, PAGE, avg, bridge, clock, dec, drawLive, drawReportCharts, exportRecord,
    focusOf, fps, fpsHtml, load, onProbe, pct, persist, recordFromMemory, refreshAccess, refreshFps, renderRec,
    showLiveError, startFps, when
  });
};
