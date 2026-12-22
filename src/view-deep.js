/*
 * Análise profunda na tela: a constelação do PC (cada peça acende quando é examinada), a linha do que o Nexo está
 * fazendo agora, as últimas descobertas e o relatório no fim. A coleta e as regras ficam no processo principal
 * (electron/deep-run.cjs) e em src/deep-analysis.js; aqui só desenha.
 * Movimento reduzido do sistema ou modo Leve: a constelação fica parada (só as cores mudam).
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const ctx = {}; // as partes (src/view-deep/) leem e escrevem aqui
  const bridge = desktopBridge;
  const panel = document.getElementById('deep-panel');
  if (!panel) return;

  Object.assign(ctx, { bridge, panel });
  ['constelacao', 'progresso', 'relatorio'].map((nome) => window.NexoPartes[`view-deep/${nome}`]).forEach((instalar) => instalar(ctx)); // constelacao, progresso, relatorio
  const {
    AREA_NODE, CHART, NODES, buildSky, calm, chartSvg, drawSky, factsList, gpuWake, pageSpace, pageView,
    paintStates, renderProgress, renderReport, reportBox, scoreOf, show, space, spaceMotion, tickClock, veilLabels
  } = ctx;

  /* ---------------- Fluxo ---------------- */
  /** Depois de cancelar ou falhar: volta ao último relatório guardado, ou à apresentação. */
  function backToRest() {
    if (ctx.lastReport) renderReport(ctx.lastReport, { fromDisk: true });
    else show('intro');
  }

  async function start() {
    if (ctx.running) return;
    if (!bridge?.runDeepAnalysis) { showToast(t('cortex.deep.verificacaoCompletaDisponivelAplicativo')); return; }
    ctx.running = true;
    panel.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    factsList.innerHTML = '';
    factsList.dataset.key = '';
    renderProgress({ status: 'running', stageIndex: 0, nodes: {}, facts: [], action: 'começando…', elapsedMs: 0 });
    clearInterval(ctx.clock);
    ctx.clock = setInterval(tickClock, 1000);
    setAppStatus(t('cortex.deep.analisandoFundo'));
    document.getElementById('run-diagnosis')?.setAttribute('disabled', '');
    try {
      const report = await bridge.runDeepAnalysis();
      if (report?.cancelled) {
        showToast(t('cortex.deep.analiseCancelada'));
        backToRest();
        return;
      }
      renderReport(report);
      const bad = report.findings.filter((item) => item.severity === 'alta' || item.severity === 'media').length;
      recordActivity('Verificação completa', bad ? t('cortex.deep.ajustarNota', { bad, bad2: bad > 1 ? 'pontos' : 'ponto', report: scoreOf(report) }) : `nada importante · nota ${scoreOf(report)}`);
      showToast(bad ? t('cortex.deep.verificacaoCompletaConcluidaAjustar', { bad, bad2: bad > 1 ? 'pontos' : 'ponto' }) : t('cortex.deep.verificacaoCompletaConcluidaNada'));
      Nexo.emit?.('deep-analysis', report);
    } catch (error) {
      showToast(error.message || t('cortex.deep.naoConseguiTerminarVerificacao'));
      backToRest();
    } finally {
      ctx.running = false;
      clearInterval(ctx.clock);
      setAppStatus(t('cortex.deep.monitoramentoAtivo'));
      document.getElementById('run-diagnosis')?.removeAttribute('disabled');
    }
  }

  /** Constelação parada na apresentação: as peças "esperando" para serem conhecidas. */
  function paintIntro() {
    const intro = document.getElementById('deep-intro-sky');
    buildSky(intro);
    paintStates(intro, Object.fromEntries(NODES.map((item) => [item.id, 'done'])));
  }

  async function loadLast() {
    if (ctx.loadedLast || ctx.running) return;
    ctx.loadedLast = true;
    drawSky();
    paintIntro();
    try {
      const status = await bridge?.getDeepAnalysisStatus?.();
      if (status && status.status === 'running') { renderProgress(status); return; }
      const last = await bridge?.getLastDeepAnalysis?.();
      if (last) { renderReport(last, { fromDisk: true }); setText('deep-last-info', ''); return; }
    } catch { /* sem relatório guardado */ }
    show('intro');
  }

  Nexo.runDeepAnalysis = start;
  /** O que a otimização reaproveita daqui: a carta celeste, o fundo, a troca de telas e o último relatório. */
  Nexo.deepView = {
    show, report: () => ctx.lastReport, back: () => backToRest(), space, veil: veilLabels, AREA_NODE, NODES, CHART,
    chart: (report, nodes = {}, counts = {}, prefix = 'opt-chart') => {
      let names = {};
      try { names = NexoHardware.shortNames(report?.profile || {}); } catch { names = {}; }
      return chartSvg(names, { ...Object.fromEntries(NODES.map((item) => [item.id, 'done'])), ...nodes }, counts, report?.platform || report?.profile?.os?.platform, prefix);
    }
  };
  document.getElementById('deep-start')?.addEventListener('click', start);
  document.getElementById('deep-cancel')?.addEventListener('click', () => { bridge?.cancelDeepAnalysis?.(); setText('deep-action', 'cancelando…'); });
  reportBox.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest?.('.deep-star')) { event.preventDefault(); event.target.closest('.deep-star').dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });
  reportBox.addEventListener('click', (event) => {
    const star = event.target.closest('.deep-star');
    if (star) {
      const row = reportBox.querySelector(`.pc-list > li[data-node="${star.dataset.node}"]`);
      if (row) { row.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
      return;
    }
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.jump) {
      const where = { findings: '.deep-findings', more: '.deep-more', ok: '.deep-ok' }[target.dataset.jump];
      const box = where ? reportBox.querySelector(where) : null;
      if (box?.tagName === 'DETAILS') box.open = true;
      box?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    if (target.dataset.deepAgain) void start();
    else if (target.dataset.deepOptimize) Nexo.openOptimizer?.();
    else if (target.dataset.deepSettings) bridge?.openWindowsSettings?.(target.dataset.deepSettings).catch((error) => showToast(error.message));
    else if (target.dataset.deepGoto) Nexo.go(target.dataset.deepGoto);
    else if (target.dataset.deepTaskmgr) bridge?.openTaskManager?.().catch((error) => showToast(error.message));
  });
  bridge?.onAnalysisProgress?.((progress) => {
    if (ctx.running || progress?.status === 'running') { renderProgress(progress); return; }
    // A verificação que o Cortex começou sozinho terminou ou foi cortada: sai da tela de progresso.
    if (panel.dataset.mode === 'run' && ['done', 'cancelled', 'error'].includes(progress?.status)) { ctx.loadedLast = false; void loadLast(); }
  });
  bridge?.onGpuWake?.((payload) => { try { gpuWake(payload?.ms); } catch { /* sem WebGL: o link fica o do repouso */ } });
  Nexo.on('view', (view) => { if (view === pageView) void loadLast(); spaceMotion(); });
  // O Cortex rodou a verificação completa sozinho (ritmo profundo): o relatório novo aparece aqui.
  Nexo.on('cortex-analise', (info) => { if (info?.origem !== 'cortex' || ctx.running) return; ctx.loadedLast = false; if (Nexo.state.view === pageView) void loadLast(); });
  document.addEventListener('visibilitychange', spaceMotion);
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => { if (document.getElementById('space-page')?.querySelector('canvas')) pageSpace(); });
  // Modo Leve ligado ou desligado: o fundo troca (com ou sem a textura da nebulosa).
  Nexo.on('effects', () => { if (document.getElementById('space-page')?.dataset.lite) pageSpace(); for (const [id, kind] of [['deep-intro-sky', 'mini'], ['deep-sky', 'sky'], ['deep-report-sky', 'chart']]) { const target = document.getElementById(id); if (target?.dataset.ready || id === 'deep-report-sky') space(target, kind); } });
  if (Nexo.state.view === pageView) void loadLast();
})();
