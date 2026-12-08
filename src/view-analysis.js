/*
 * Análise (parte "Análise e otimização" do Cortex): o que o Nexo encontrou, lentidões, culpados e a rotina semanal.
 * Com o Cortex, os painéis vêm da memória eterna dele (cortexViews: lentidões, quem mais atrapalha, a rotina de 28 dias
 * e observações da memória); sem ele, do cérebro antigo de 7 dias. A análise rápida vai para a memória (cortexQuick).
 * Tudo o que vem da memória passa por escapeHtml.
 */
(function () {
  const bridge = desktopBridge;
  const t = (key, fallback = key) => window.NexoI18n?.t(key, fallback) || fallback;
  const message = (key, values, fallback) => Object.entries(values).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    t(key, fallback)
  );
  const locale = () => window.NexoI18n?.locale || 'pt-BR';
  const relativeTime = (timestamp) => {
    const delta = (timestamp - Date.now()) / 1000;
    const formatter = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
    if (Math.abs(delta) < 60) return formatter.format(Math.round(delta), 'second');
    if (Math.abs(delta) < 3600) return formatter.format(Math.round(delta / 60), 'minute');
    if (Math.abs(delta) < 86400) return formatter.format(Math.round(delta / 3600), 'hour');
    return formatter.format(Math.round(delta / 86400), 'day');
  };
  const durationMinutes = (value) => new Intl.NumberFormat(locale(), { style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(value);
  let memory = null; // vistas da memória do Cortex (ou null)
  async function loadMemory() {
    if (typeof bridge?.cortexViews !== 'function') { memory = null; return; }
    try { memory = await bridge.cortexViews(); } catch { memory = null; }
  }
  const KIND_KEYS = { cpu: 'insight.cpu.title', memory: 'insight.memory.title', thermal: 'insight.thermal.title', throttle: 'insight.throttle.title' };
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const dayShort = () => Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(window.NexoI18n?.locale || 'pt-BR', { weekday: 'short' }).format(new Date(2024, 0, 7 + day)));
  let habitMetric = 'cpu';

  /** Mostra os programas que mais usam processador e memória agora. */
  function renderProcesses(result) {
    const list = document.getElementById('process-insights-list');
    if (!list || !result) return;
    const byId = new Map();
    for (const process of [...(result.byCpu || []), ...(result.byMemory || [])]) {
      const id = Number(process.processId) || 0;
      if (!id) continue;
      const existing = byId.get(id) || { processId: id, name: String(process.name || 'Processo'), cpuPercent: 0, memoryBytes: 0, memoryPercent: 0 };
      existing.cpuPercent = Math.max(existing.cpuPercent, Number(process.cpuPercent) || 0);
      existing.memoryBytes = Math.max(existing.memoryBytes, Number(process.memoryBytes) || 0);
      existing.memoryPercent = Math.max(existing.memoryPercent, Number(process.memoryPercent) || 0);
      byId.set(id, existing);
    }
    const rows = [...byId.values()].sort((a, b) => Math.max(b.cpuPercent, b.memoryPercent) - Math.max(a.cpuPercent, a.memoryPercent)).slice(0, 6);
    const seen = new Map((memory?.ledger || []).map((row) => [String(row.name).toLowerCase(), row]));
    const memoryNote = (name) => { const row = seen.get(String(name).replace(/\.exe$/i, '').toLowerCase()) || seen.get(String(name).toLowerCase()); return row ? ` · ${Number(row.events)} ${t(row.events === 1 ? 'analysis.savedSlowdown' : 'analysis.savedSlowdowns')}` : ''; };
    list.innerHTML = rows.length ? rows.map((p) => `<div class="process-row">
      <div class="process-identity"><strong>${escapeHtml(p.name)}</strong><small>PID ${p.processId}${escapeHtml(memoryNote(p.name))}</small></div>
      <div class="process-metric"><span>CPU ${Math.round(p.cpuPercent)}%</span><span class="process-track"><i data-css="width:${Math.min(100, p.cpuPercent)}%"></i></span></div>
      <div class="process-metric"><span>RAM ${formatBytes(p.memoryBytes)}</span><span class="process-track memory-track"><i data-css="width:${Math.min(100, p.memoryPercent)}%"></i></span></div></div>`).join('')
      : `<p class="empty">${escapeHtml(t('analysis.noProcesses'))}</p>`;
  }

  function renderLearning() {
    const brain = Nexo.store.brain.learning();
    const mem = memory?.learning;
    const pick = (key) => Math.max(Number(brain[key]) || 0, Number(mem?.[key]) || 0);
    setText('learn-days', String(pick('days')));
    setText('learn-coverage', `${pick('coverage')}%`);
    setText('learn-episodes', String(pick('episodes')));
    setText('learn-culprits', String(pick('culprits')));
    const locale = window.NexoI18n?.locale || 'pt-BR';
    const memoryNote = mem ? t(mem.days === 1 ? 'analysis.memoryDays' : 'analysis.memoryDaysPlural').replace('{days}', String(mem.days)) : '';
    setText('diagnosis-learning-status', message('analysis.learningStatus', {
      samples: Nexo.store.history().length.toLocaleString(locale), feedback: Nexo.store.feedback().length.toLocaleString(locale), memory: memoryNote
    }));
  }

  function renderEpisodes() {
    // Da memória do Cortex (fechadas, 14 dias) mais a que está em andamento agora (só o cérebro de 7 dias sabe).
    const live = Nexo.store.brain.recentEpisodes(14 * 24 * 3600e3);
    const fromMemory = (memory?.episodes || []).map((e) => ({ kind: e.kind, start: e.start, peak: e.peak, minutes: Number.isFinite(e.minutes) ? e.minutes : Math.max(1, Math.round((e.end - e.start) / 60000)), culprit: e.culprit, ongoing: false }));
    const episodes = (memory ? [...live.filter((e) => e.ongoing), ...fromMemory] : live).slice(0, 8);
    const weekdays = dayShort();
    const episodeItem = (e) => {
      const peak = (e.peak ?? null) !== null ? `${t(e.kind === 'throttle' ? 'analysis.minimum' : 'analysis.peak')} ${Math.round(e.peak)}${e.kind === 'thermal' ? ' °C' : '%'} · ` : '';
      const culprit = e.culprit ? ` · ${escapeHtml(e.culprit)}` : '';
      return `<li data-kind="${escapeHtml(e.kind)}"><i class="dot"></i><div><strong>${escapeHtml(t(KIND_KEYS[e.kind], e.kind))}${e.ongoing ? ` · ${escapeHtml(t('analysis.ongoing'))}` : ''}</strong><small>${peak}${durationMinutes(e.minutes)}${culprit}</small></div><time>${escapeHtml(relativeTime(e.start))}</time></li>`;
    };
    document.getElementById('episode-list').innerHTML = episodes.length ? episodes.map(episodeItem).join('')
      : `<li class="empty-art">${Nexo.constellation()}<span>${escapeHtml(t('analysis.noEpisodes'))}</span></li>`;
  }

  function renderLedger() {
    const ledger = (memory?.ledger?.length ? memory.ledger : Nexo.store.brain.ledger()).slice(0, 6);
    const top = ledger[0]?.minutes || 1;
    document.getElementById('ledger-list').innerHTML = ledger.length ? ledger.map((e) => `<li><div class="row"><strong>${escapeHtml(e.name)}</strong><span>${e.events.toLocaleString(locale())} ${escapeHtml(t('analysis.episodesCount'))} · ${durationMinutes(e.minutes)}</span></div><div class="bar"><i data-css="width:${Math.max(6, (e.minutes / top) * 100)}%"></i></div></li>`).join('')
      : `<li class="empty-art">${Nexo.constellation()}<span>${escapeHtml(t('analysis.noLedger'))}</span></li>`;
  }

  /** Desenha o mapa de uso médio por dia da semana e hora. */
  function renderHabit() {
    // A grade da memória do Cortex (28 dias) quando ela já conhece mais da semana que o cérebro de 7 dias.
    const fromBrain = Nexo.store.brain.habitGrid(habitMetric);
    const fromMemory = memory?.habit?.[habitMetric];
    const useMemory = fromMemory && fromMemory.coverage >= Nexo.store.brain.learning().coverage;
    const { grid, max } = useMemory ? fromMemory : fromBrain;
    const weekdays = dayShort();
    const rgb = habitMetric === 'cpu' ? '90, 215, 255' : '160, 140, 255';
    const now = new Date();
    const hourLabel = (_, hour) => `<span class="h-hour">${hour % 3 === 0 ? hour : ''}</span>`;
    let html = `<span></span>${Array.from({ length: 24 }, hourLabel).join('')}`;
    for (const day of DAY_ORDER) {
      html += `<span class="h-label">${weekdays[day]}</span>`;
      for (let hour = 0; hour < 24; hour += 1) {
        const value = grid[day][hour];
        const isNow = day === now.getDay() && hour === now.getHours();
        const alpha = value === null ? 0.05 : 0.14 + Math.min(1, value / Math.max(40, max)) * 0.78;
        const average = value === null ? t('analysis.noData') : `${t('analysis.avg')} ${Math.round(value)}%`;
        html += `<span class="cell${isNow ? ' now' : ''}" data-css="background:rgba(${rgb},${alpha.toFixed(2)})" title="${weekdays[day]} ${String(hour).padStart(2, '0')}h — ${average}"></span>`;
      }
    }
    document.getElementById('habit-grid').innerHTML = html;
    const info = useMemory ? { coverage: fromMemory.coverage } : Nexo.store.brain.learning();
    setText('habit-caption', message(info.coverage < 5 ? 'analysis.coverageLow' : 'analysis.coverageHigh', { coverage: info.coverage }));
  }

  /** Observações da memória do Cortex (quem mais atrapalha, a verificação completa) junto com as do cérebro. */
  const memoryInsights = () => (memory?.insights || []).filter((i) => i && typeof i.title === 'string').map((i) => ({
    category: String(i.category || 'cortex'), severity: ['info', 'warn', 'bad'].includes(i.severity) ? i.severity : 'info', confidence: Number(i.confidence) || 50,
    title: i.title, summary: String(i.summary || ''), evidence: (i.evidence || []).map(String).slice(0, 5), actions: (i.actions || []).filter((a) => a && a.type === 'task-manager'), votes: 0
  }));
  function renderInsights() {
    if (!Nexo.state.snapshot) return;
    const brain = Nexo.currentInsights();
    const extra = memoryInsights().filter((i) => !brain.some((b) => b.title === i.title));
    Nexo.renderInsights(document.getElementById('insight-list'), [...extra, ...brain], { withFeedback: true });
  }

  function renderNow() { renderLearning(); renderInsights(); renderEpisodes(); renderLedger(); renderHabit(); }
  let loading = null;
  /** Desenha já com o que tem e de novo quando a memória do Cortex responde. */
  function renderAll() {
    renderNow();
    if (!loading) loading = loadMemory().then(() => { if (open()) renderNow(); }).finally(() => { loading = null; });
    return loading;
  }

  /** Mede os programas que mais pesam, a pedido (botão "Medir agora"). */
  async function measureProcesses(button) {
    if (!desktopBridge?.getTopProcesses) { showToast(t('analysis.desktopOnly', 'A leitura de processos está disponível no aplicativo desktop.')); return null; }
    setButtonBusy(button, true, t('analysis.measuring', 'Medindo…'));
    try {
      const result = await desktopBridge.getTopProcesses();
      Nexo.state.processes = result;
      renderProcesses(result);
      return result;
    } catch (error) {
      showToast(error.message || t('analysis.measureFailed', 'Não foi possível ler os processos.'));
      return null;
    } finally { setButtonBusy(button, false); }
  }

  /** "Analisar agora" de qualquer lugar do app = análise profunda (src/view-deep.js); a rápida continua no botão "Rápida". */
  Nexo.runAnalysis = function runAnalysis() { return Nexo.runDeepAnalysis ? Nexo.runDeepAnalysis() : Nexo.quickAnalysis(); };

  /** A análise rápida na memória do Cortex: as observações (categoria e gravidade), os programas e a leitura de agora. */
  async function sendQuick(result, insights) {
    if (typeof bridge?.cortexQuick !== 'function') return null;
    const snap = Nexo.state.snapshot || {};
    const programs = [...(result?.byCpu || [])].sort((a, b) => (Number(b.cpuPercent) || 0) - (Number(a.cpuPercent) || 0)).slice(0, 6).map((p) => ({ name: String(p.name || ''), cpu: Number(p.cpuPercent) || 0, memPct: Number(p.memoryPercent) || 0 }));
    const last = Nexo.store.live?.().slice(-1)[0] || {};
    try {
      return await bridge.cortexQuick({ insights: insights.map((i) => ({ id: i.id || i.category, category: i.category, severity: i.severity })), programs,
        cpu: snap.cpuUsage, mem: snap.memoryPercent, cpuTemp: Number.isFinite(last.cpuSensorTemperature) ? last.cpuSensorTemperature : null });
    } catch { return null; }
  }

  Nexo.quickAnalysis = async function quickAnalysis() {
    const button = document.getElementById('run-quick');
    setAppStatus('Analisando');
    const result = await measureProcesses(button);
    const saved = await sendQuick(result, Nexo.currentInsights());
    if (saved?.curiosidades?.length) showToast('O Cortex viu um problema real nos últimos minutos e abriu uma investigação.');
    await renderAll();
    const count = Nexo.currentInsights().length;
    setAppStatus('Monitoramento ativo');
    recordActivity('Análise inteligente', count ? `${count} ${count > 1 ? 'observações' : 'observação'}` : 'nada preocupante');
    showToast(count ? `Análise concluída: ${count} ${count > 1 ? 'observações' : 'observação'}.` : 'Análise concluída: nada preocupante.');
  };

  document.getElementById('run-diagnosis')?.addEventListener('click', () => Nexo.runAnalysis());
  document.getElementById('run-quick')?.addEventListener('click', () => Nexo.quickAnalysis());
  document.getElementById('refresh-processes')?.addEventListener('click', (event) => measureProcesses(event.currentTarget).then(renderInsights));
  $$('[data-habit]').forEach((button) => button.addEventListener('click', () => {
    habitMetric = button.dataset.habit;
    $$('[data-habit]').forEach((option) => option.setAttribute('aria-pressed', String(option === button)));
    renderHabit();
  }));
  // A parte de análise mora no Cortex: só desenha com ela aberta (aba "Análise e otimização").
  const open = () => Nexo.state.view === 'cortex' && (!Nexo.cortexPart || Nexo.cortexPart() === 'analise');
  Nexo.on('view', () => { if (open()) renderAll(); });
  Nexo.on('cortex-part', () => { if (open()) renderAll(); });
  Nexo.on('learned', () => { if (open()) renderAll(); });
  Nexo.on('processes', (result) => { renderProcesses(result); if (open()) renderInsights(); });
  document.addEventListener('nexo:language-changed', () => { if (open()) renderNow(); });
  document.addEventListener('nexo:language-changed', () => {
    const buttons = document.querySelectorAll('[data-habit]');
    buttons.forEach((button) => { button.textContent = t(button.dataset.habit === 'cpu' ? 'analysis.cpu' : 'analysis.memory'); });
  });
})();
