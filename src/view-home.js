/* Início: índice Nexo, medições ao vivo, gráficos e observações. */
(function () {
  let range = '5m';
  let metric = 'cpu'; // a medição aberta no gráfico grande
  let countedScore = 0;
  let countTimer = 0;
  let lastHealth = null;
  const t = (key, fallback = key) => window.NexoI18n?.t(key, fallback) || fallback;
  const formatMessage = (key, values, fallback) => Object.entries(values).reduce(
    (message, [name, value]) => message.replaceAll(`{${name}}`, value),
    t(key, fallback)
  );
  const localizedBytes = (bytes) => {
    const formatted = formatBytes(bytes);
    const match = formatted.match(/^([\d.,]+)(.*)$/);
    if (!match) return formatted;
    const value = Number(match[1].replace(',', '.'));
    return `${new Intl.NumberFormat(window.NexoI18n?.locale || 'pt-BR', { maximumFractionDigits: 1 }).format(value)}${match[2]}`;
  };

  function localizedFactorDetail(factor) {
    const value = factor.detail.match(/\d+(?:\.\d+)?/)?.[0];
    if (factor.id === 'cpu' && value) return formatMessage('home.factorCpu', { value }, factor.detail);
    if (factor.id === 'memory' && value) return formatMessage('home.factorMemory', { value }, factor.detail);
    if (factor.id === 'disk' && value) {
      const days = factor.detail.match(/cheio em cerca de (\d+) dias?/)?.[1];
      return days ? formatMessage('home.factorDiskForecast', { value, days }, factor.detail) : formatMessage('home.factorDisk', { value }, factor.detail);
    }
    if (factor.id === 'thermal' && value) return formatMessage('home.factorTemp', { value }, factor.detail);
    if (factor.id === 'throttle') {
      const count = factor.detail.match(/^(\d+) quedas? de clock/)?.[1];
      return count ? formatMessage('home.factorThrottle', { count }, factor.detail) : t('home.factorThrottleNone', factor.detail);
    }
    if (factor.id === 'slowdowns') {
      const count = factor.detail.match(/^(\d+) episódios?/)?.[1];
      return count ? formatMessage('home.factorSlow', { count }, factor.detail) : t('home.factorSlowNone', factor.detail);
    }
    if (factor.id === 'uptime') {
      if (factor.detail.startsWith('menos de')) return t('home.factorUptimeLess', factor.detail);
      const days = factor.detail.match(/^(\d+)/)?.[1];
      if (days) return formatMessage('home.factorUptime', { days }, factor.detail);
    }
    return factor.detail;
  }

  const colors = () => Nexo.charts.palette();
  const pct = (value) => (Number.isFinite(value) ? `${Math.round(value)}%` : '--');
  const deg = (value) => (Number.isFinite(value) ? `${Math.round(value)} °C` : '--');

  function animateScore(target) {
    clearInterval(countTimer);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || Math.abs(target - countedScore) < 2) { countedScore = target; setText('health-score', String(target)); return; }
    const step = target > countedScore ? 1 : -1;
    countTimer = setInterval(() => {
      countedScore += step;
      setText('health-score', String(countedScore));
      if (countedScore === target) clearInterval(countTimer);
    }, 14);
  }

  /** Atualiza o índice, o veredito e os fatores. */
  function renderHealth() {
    const { snapshot } = Nexo.state;
    if (!snapshot) return;
    const history = Nexo.store.brainHistory();
    const sample = Nexo.store.fresh(Nexo.store.live().slice(-1)[0]);
    const forecast = NexoBrain.forecastDisk(history);
    const health = NexoBrain.healthScore({
      brain: Nexo.store.brain, weights: NexoProfiles.weights(Nexo.profile?.id), history, forecast, cpu: snapshot.cpuUsage, mem: snapshot.memoryPercent,
      disk: snapshot.primaryDrive?.usedPercent, temp: sample ? Nexo.store.hottest(sample) : null, uptimeSeconds: snapshot.uptimeSeconds
    });
    lastHealth = health;
    Nexo.state.health = health;
    const tone = health.score >= 75 ? 'good' : health.score >= 55 ? 'warn' : 'bad';
    const box = document.getElementById('health');
    box.dataset.tone = tone;
    Nexo.setTone?.(tone);
    Nexo.lightTicks?.(health.score);
    document.getElementById('ring-head').style.transform = `rotate(${(health.score * 3.6).toFixed(1)}deg)`;
    document.getElementById('ring-arc').setAttribute('stroke-dasharray', `${health.score} 100`);
    animateScore(health.score);
    const verdicts = {
      'Tudo certo': 'home.verdictExcellent',
      'Bom, com pontos de atenção': 'home.verdictGood',
      'Merece atenção': 'home.verdictAttention',
      'Precisa de cuidado': 'home.verdictCare'
    };
    setText('health-verdict', t(verdicts[health.verdict], health.verdict));
    const worst = health.factors.find((factor) => factor.points > 0);
    const labelKeys = {
      cpu: 'home.cpu', memory: 'home.memory', disk: 'home.storage', thermal: 'home.temperature',
      throttle: 'home.factorThrottleTitle', slowdowns: 'home.factorSlowTitle', uptime: 'home.uptime'
    };
    const label = worst ? t(labelKeys[worst.id], worst.label).toLocaleLowerCase(window.NexoI18n?.locale || 'pt-BR') : '';
    const detail = worst ? localizedFactorDetail(worst) : '';
    setText('health-sub', worst ? formatMessage('home.heaviest', { label, detail }, `O que mais pesa agora: ${label}. ${detail}.`) : t('home.noAttention'));
    document.getElementById('health-factors').innerHTML = health.factors.slice(0, 4).map((factor) =>
      `<li data-status="${factor.status}" title="${escapeHtml(localizedFactorDetail(factor))}"><strong>${escapeHtml(t(labelKeys[factor.id], factor.label))}</strong><span class="tag">${escapeHtml(t(`home.factor${factor.status[0].toUpperCase()}${factor.status.slice(1)}`))}</span><em>${escapeHtml(localizedFactorDetail(factor))}</em></li>`).join('');
  }

  /** Atualiza os números ao vivo do Início (processador, memória, disco, temperaturas) a partir da última leitura. */
  function renderLive() {
    const { snapshot } = Nexo.state;
    if (!snapshot) return;
    const sample = Nexo.store.live().slice(-1)[0] || {};
    Nexo.num('cpu-usage-value', snapshot.cpuUsage, (v) => `${Math.round(v)}%`);
    const cpuLoadKey = snapshot.cpuUsage >= 85 ? 'home.cpuHigh' : snapshot.cpuUsage >= 60 ? 'home.cpuModerate' : 'home.cpuIdle';
    setText('cpu-usage-state', `${snapshot.logicalCpuCount || '--'} ${t('home.threads', 'threads')} · ${t(cpuLoadKey)}`);
    Nexo.num('memory-usage-value', snapshot.memoryPercent, (v) => `${Math.round(v)}%`);
    setText('memory-usage-state', `${localizedBytes(snapshot.memoryUsedBytes)} ${t('home.of', 'de')} ${localizedBytes(snapshot.memoryTotalBytes)}`);
    const drive = snapshot.primaryDrive;
    Nexo.num('disk-usage-value', drive?.usedPercent, (v) => `${Math.round(v)}%`);
    setText('disk-usage-state', drive ? `${drive.driveLetter}: · ${localizedBytes(drive.freeBytes)} ${t('home.free', 'livres')}` : t('home.noDrive'));
    Nexo.num('gpu-usage-value', sample.gpu, (v) => `${Math.round(v)}%`);
    setText('gpu-usage-state', Number.isFinite(sample.gpu) ? (Number.isFinite(sample.gpuTemperature) ? `${deg(sample.gpuTemperature)} · ${t('home.inUse')}` : t('home.inUse')) : t('home.sensorMissing'));
    const hot = Nexo.store.hottest(sample);
    Nexo.num('system-temperature-value', hot, (v) => `${Math.round(v)} °C`);
    setText('system-temperature-state', Number.isFinite(hot) ? (hot >= 85 ? t('home.aboveIdeal') : t('home.withinExpected')) : t('home.noCompatibleSensor'));
    setText('uptime-value', formatUptime(snapshot.uptimeSeconds));
    const sinceDate = new Date(Date.now() - snapshot.uptimeSeconds * 1000).toLocaleDateString(window.NexoI18n?.locale || 'pt-BR', { day: '2-digit', month: '2-digit' });
    setText('uptime-detail', formatMessage('home.since', { date: sinceDate }, `Desde ${sinceDate}`));
    setText('rail-host', snapshot.hostname || 'Device Care');
    $$('.metric').forEach((metric, index) => metric.classList.toggle('is-elevated', (index === 0 && snapshot.cpuUsage >= 85) || (index === 1 && snapshot.memoryPercent >= 85) || (index === 2 && drive?.usedPercent >= 90)));
    const live = Nexo.store.recent();
    const sparkMap = { cpu: ['cpu', colors().cpu], memory: ['memory', colors().mem], disk: ['disk', colors().disk], gpu: ['gpu', colors().gpu], temp: [null, colors().acpi] };
    $$('.spark').forEach((canvas) => {
      const [key, color] = sparkMap[canvas.dataset.spark] || [];
      Nexo.charts.spark(canvas, live.map((sample) => (key ? sample[key] : Nexo.store.hottest(sample))), color);
    });
  }

  /** Desenha os gráficos dos últimos minutos do Início com o histórico em memória. */
  function drawCharts() {
    const { from, to, samples } = Nexo.store.range(range);
    const c = colors();
    const series = (key) => samples.map((sample) => [sample.timestamp, sample[key]]);
    // 0 °C gravado por versões antigas (sensor sem acesso) não vira ponto no gráfico.
    const tempSeries = (key) => samples.map((sample) => [sample.timestamp, sample[key] > 5 && sample[key] < 125 ? sample[key] : null]);
    const tip = (id) => document.getElementById(id)?.parentElement.querySelector('.chart-tip') || (() => {
      const box = document.createElement('div'); box.className = 'chart-tip'; box.hidden = true;
      document.getElementById(id).parentElement.append(box); return box;
    })();
    const alert = (low) => [{ from: low, to: 100, color: 'rgba(224, 134, 131, 0.07)', line: 'rgba(224, 134, 131, 0.4)' }];
    const draw = (id, options) => { const canvas = document.getElementById(id); if (canvas && id === `chart-${metric}`) Nexo.charts.render(canvas, { from, to, key: `${id}:${range}`, ...options }, tip(id)); };
    draw('chart-cpu', { series: [{ label: t('home.cpu'), color: c.cpu, data: series('cpu') }], yMin: 0, yMax: 100, unit: '%', bands: alert(85) });
    draw('chart-memory', { series: [{ label: t('home.memory'), color: c.mem, data: series('memory') }], yMin: 0, yMax: 100, unit: '%', bands: alert(85) });
    draw('chart-gpu', { series: [{ label: t('home.video'), color: c.gpu, data: series('gpu') }], yMin: 0, yMax: 100, unit: '%' });
    draw('chart-disk', { series: [{ label: t('home.disk'), color: c.disk, data: series('disk') }], yMin: 0, yMax: 100, unit: '%', bands: alert(90) });
    draw('chart-temperature', { unit: '°C', bands: [{ from: 85, to: 120, color: 'rgba(224, 134, 131, 0.07)', line: 'rgba(224, 134, 131, 0.4)' }], series: [
      { label: t('home.cpu'), color: c.cpu, data: tempSeries('cpuSensorTemperature') },
      { label: t('home.video'), color: c.gpu, data: tempSeries('gpuTemperature') },
      { label: 'ACPI', color: c.acpi, data: tempSeries('acpiTemperature') }
    ].filter((serie) => serie.data.some((point) => Number.isFinite(point[1]))) });

    const stats = (key) => {
      const values = samples.map((sample) => sample[key]).filter(Number.isFinite);
      return values.length ? { last: values[values.length - 1], avg: values.reduce((a, v) => a + v, 0) / values.length, max: Math.max(...values) } : null;
    };
    const summary = (id, valueId, key, formatter, emptyText) => {
      const s = stats(key);
      setText(valueId, s ? formatter(s.last) : '--');
      setText(id, s ? formatMessage('home.averagePeak', { average: formatter(s.avg), peak: formatter(s.max) }) : emptyText);
    };
    summary('chart-cpu-summary', 'chart-cpu-value', 'cpu', pct, t('home.waitingSamples'));
    summary('chart-memory-summary', 'chart-memory-value', 'memory', pct, t('home.waitingSamples'));
    summary('chart-gpu-summary', 'chart-gpu-value', 'gpu', pct, t('home.sensorUnavailable'));
    summary('chart-disk-summary', 'chart-disk-value', 'disk', pct, t('home.waitingSamples'));
    const temps = samples.map((sample) => Nexo.store.hottest(sample)).filter(Number.isFinite);
    setText('chart-temperature-value', temps.length ? deg(temps[temps.length - 1]) : '--');
    setText('chart-temperature-summary', temps.length ? formatMessage('home.averagePeak', { average: deg(temps.reduce((a, v) => a + v, 0) / temps.length), peak: deg(Math.max(...temps)) }) : t('home.sensorUnavailable'));
    const drive = Nexo.state.snapshot?.primaryDrive;
    setText('chart-disk-name', drive ? `${t('home.disk')} ${drive.driveLetter}:` : t('home.disk'));
    const label = t(({ '5m': 'home.range5m', '30m': 'home.range30m', '24h': 'home.range24h', '7d': 'home.range7d' })[range]);
    $$('[data-history-window]').forEach((element) => { element.textContent = label; });
  }

  /** Cartões de insight, usados na Início e na Análise. */
  Nexo.renderInsights = function renderInsights(container, insights, { limit = 99, withFeedback = false } = {}) {
    if (!insights.length) {
      container.innerHTML = `<div class="all-good"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><div><strong>${escapeHtml(t('home.insightEmptyTitle'))}</strong><div class="muted">${escapeHtml(t('home.insightEmptyBody'))}</div></div></div>`;
      return;
    }
    const evidenceItem = (line) => `<li>${escapeHtml(line)}</li>`;
    const actionButton = (action) => `<button class="btn sm" type="button" data-insight-action="${action.type}">${escapeHtml(action.label)}</button>`;
    const feedback = (insight) => (withFeedback ? `<span class="ask">${escapeHtml(t('home.insightFeedback'))}</span><button class="btn sm ghost" type="button" data-feedback="${insight.category}" data-helpful="1">${escapeHtml(t('home.yes'))}</button><button class="btn sm ghost" type="button" data-feedback="${insight.category}" data-helpful="0">${escapeHtml(t('home.no'))}</button>` : '');
    const card = (insight) => {
      const votes = insight.votes >= 3 ? formatMessage('home.insightVotes', { count: insight.votes }) : '';
      const actions = insight.actions.length || withFeedback ? `<div class="insight-actions">${insight.actions.map(actionButton).join('')}${feedback(insight)}</div>` : '';
      return `<article class="insight" data-severity="${insight.severity}">
      <div class="insight-head"><span class="sev" aria-hidden="true"><svg><use href="#${insight.severity === 'info' ? 'i-spark' : 'i-alert'}"/></svg></span><strong>${escapeHtml(insight.title)}</strong><span>${escapeHtml(formatMessage('home.insightConfidence', { value: insight.confidence }))}${escapeHtml(votes)}</span></div>
      <p>${escapeHtml(insight.summary)}</p>
      <ul>${insight.evidence.map(evidenceItem).join('')}</ul>
      ${actions}
    </article>`;
    };
    container.innerHTML = insights.slice(0, limit).map(card).join('');
  };

  Nexo.currentInsights = function currentInsights() {
    return NexoBrain.buildInsights({
      brain: Nexo.store.brain, snapshot: Nexo.state.snapshot, processes: Nexo.state.processes, cleanup: Nexo.state.cleanupTotals,
      power: Nexo.state.power, history: Nexo.store.brainHistory(), feedback: Nexo.store.feedback(),
      boost: NexoProfiles.boost(Nexo.profile?.id), sessions: Nexo.sessions?.recent() || [],
      sensors: Nexo.store.deepMetrics(), temp: Nexo.state.snapshot ? Nexo.store.hottest(Nexo.store.fresh(Nexo.store.live().slice(-1)[0]) || {}) : null,
      t, locale: window.NexoI18n?.locale || 'pt-BR'
    });
  };

  function renderHomeInsights() {
    if (!Nexo.state.snapshot) return;
    Nexo.renderInsights(document.getElementById('home-insights'), Nexo.currentInsights(), { limit: 3 });
  }

  document.addEventListener('click', (event) => {
    const action = event.target.closest('[data-insight-action]');
    if (action) {
      if (action.dataset.insightAction === 'task-manager') desktopBridge?.openTaskManager?.()?.catch((error) => showToast(error.message));
      if (action.dataset.insightAction === 'goto-optimize') Nexo.go('maintenance');
    }
    const feedback = event.target.closest('[data-feedback]');
    if (feedback) Nexo.store.addFeedback(feedback.dataset.feedback, feedback.dataset.helpful === '1');
  });

  $$('.metric[data-metric]').forEach((button) => button.addEventListener('click', () => {
    metric = button.dataset.metric;
    $$('.metric[data-metric]').forEach((option) => {
      option.setAttribute('aria-pressed', String(option === button));
      document.getElementById(option.getAttribute('aria-controls')).hidden = option !== button;
    });
    drawCharts();
  }));
  $$('[data-history-range]').forEach((button) => button.addEventListener('click', () => {
    range = button.dataset.historyRange;
    $$('[data-history-range]').forEach((option) => option.setAttribute('aria-pressed', String(option === button)));
    drawCharts();
  }));
  $('#hero-analyze')?.addEventListener('click', () => { Nexo.go('analysis'); Nexo.runAnalysis?.(); });
  $('#hero-clean')?.addEventListener('click', () => Nexo.go('maintenance'));
  $('#why-score')?.addEventListener('click', () => Nexo.confirm({
    title: t('home.scoreDialogTitle'),
    body: t('home.scoreDialogBody'),
    items: ['home.scoreItemCpu', 'home.scoreItemDisk', 'home.scoreItemThermal', 'home.scoreItemUptime'].map((key) => t(key)),
    confirmLabel: t('home.understood'), cancelLabel: t('home.close')
  }));

  Nexo.on('snapshot', () => {
    renderLive();
    if (Nexo.state.view === 'home') drawCharts();
  });
  Nexo.on('samples', () => { renderHealth(); renderHomeInsights(); });
  Nexo.on('learned', () => { renderHealth(); renderHomeInsights(); });
  Nexo.on('processes', renderHomeInsights);
  Nexo.on('view', (view) => { if (view === 'home') Nexo.refreshHome(); });
  Nexo.refreshHome = () => { renderHealth(); renderLive(); drawCharts(); renderHomeInsights(); };
  document.addEventListener('nexo:language-changed', () => { if (Nexo.state.view === 'home') Nexo.refreshHome(); });
  // Redimensionar dispara dezenas de eventos por segundo: redesenha no máximo uma vez por quadro.
  let resizeFrame = 0;
  addEventListener('resize', () => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; if (Nexo.state.view === 'home') { drawCharts(); renderLive(); } });
  });
})();
