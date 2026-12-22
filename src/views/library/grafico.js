/* Jogos → gráfico do FPS por sessão (página do jogo, aba Desempenho): barra do FPS médio e risco do 1% baixo. */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const dec = (value) => (Number.isFinite(value) ? Math.round(value).toString() : '--');
  const when = (at) => new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });

  function fpsChart(sessions) {
    const points = sessions.filter((session) => session.report?.fps).slice(0, 12).reverse();
    if (points.length < 1) return '<p class="muted">' + t('library.graveSessaoFpsVer') + '</p>';
    const max = Math.max(...points.map((session) => session.report.fps.avgFps)) * 1.15;
    const width = 100 / Math.max(points.length, 8); // no mínimo 8 vagas: uma sessão só não vira um bloco gigante
    const bars = points.map((session, index) => {
      const { fps } = session.report;
      const avg = (fps.avgFps / max) * 100;
      const low = (fps.p1LowFps / max) * 100;
      return `<g><rect x="${index * width + width * 0.18}" y="${100 - avg}" width="${width * 0.64}" height="${avg}" rx="1.2" class="fps-bar"/><rect x="${index * width + width * 0.18}" y="${100 - low}" width="${width * 0.64}" height="0.9" class="fps-low"/><title>${t('library.fpsMedios1Baixo', { startedAt: when(session.startedAt), avgFps: dec(fps.avgFps), p1LowFps: dec(fps.p1LowFps) })}</title></g>`;
    }).join('');
    return `<svg class="fps-chart" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="FPS médio e 1% baixo por sessão">${bars}</svg><div class="fps-legend"><span><i class="fps-bar"></i>${t('library.fpsMedio')}</span><span><i class="fps-low"></i>1% baixo</span><span>${plural('library.nSessoes', points.length)}</span></div>`;
  }

  window.NexoFpsChart = fpsChart;
})();
