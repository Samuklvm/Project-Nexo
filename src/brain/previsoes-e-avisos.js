/*
 * Previsões, nota de saúde e avisos: parte de src/brain.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['brain/previsoes-e-avisos'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(parte) {
  const { DAY, MIN, Raciocinio, clamp, finite } = parte;
  const { t, tp, fmtNumber, fmtBytes, fmtDate } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const comma = (value, digits = 1) => fmtNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  /** Previsão linear de ocupação do disco principal (amostras {t, disk}). */
  function forecastDisk(history, now = Date.now()) {
    const points = history.filter((s) => finite(s.disk) && s.t >= now - 7 * DAY).map((s) => [(s.t - now) / DAY, s.disk]);
    if (points.length < 200) return null;
    const span = points[points.length - 1][0] - points[0][0];
    if (span < 1.5) return null;
    const n = points.length;
    const sx = points.reduce((a, p) => a + p[0], 0), sy = points.reduce((a, p) => a + p[1], 0);
    const sxx = points.reduce((a, p) => a + p[0] * p[0], 0), sxy = points.reduce((a, p) => a + p[0] * p[1], 0);
    const denom = n * sxx - sx * sx;
    if (!denom) return null;
    const slope = (n * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / n;
    const meanY = sy / n;
    const ssTot = points.reduce((a, p) => a + (p[1] - meanY) ** 2, 0);
    const ssRes = points.reduce((a, p) => a + (p[1] - (intercept + slope * p[0])) ** 2, 0);
    const r2 = ssTot ? 1 - ssRes / ssTot : 0;
    const current = intercept;
    if (slope < 0.05 || r2 < 0.35) return { slopePerDay: slope, daysToFull: null, r2, spanDays: span, current };
    const days = (100 - current) / slope;
    return { slopePerDay: slope, daysToFull: days > 0 && days < 365 ? days : null, r2, spanDays: span, current };
  }

  function average(history, key, windowMs, now) {
    const values = history.filter((s) => s.t >= now - windowMs && finite(s[key])).map((s) => s[key]);
    return values.length >= 3 ? values.reduce((a, v) => a + v, 0) / values.length : null;
  }

  const NOME = { cpu: 'home.cpu', memory: 'home.memory', disk: 'home.storage', thermal: 'home.temperature', throttle: 'home.factorThrottleTitle', slowdowns: 'home.factorSlowTitle', uptime: 'home.factorUptimeTitle' };
  const VEREDITO = { otimo: 'home.verdictExcellent', bom: 'home.verdictGood', atencao: 'home.verdictAttention', cuidado: 'home.verdictCare' };
  /**
   * Índice Nexo: heurístico, explicável, sem promessa de desempenho. Cada fator traz id, pontos, estado e o texto já no
   * idioma; `soLeitura` = o detalhe só repete a leitura de agora, que a tela já mostra em outro lugar.
   */
  function healthScore(ctx) {
    const now = ctx.now ?? Date.now();
    const history = ctx.history || [];
    const factors = [];
    const weights = ctx.weights || {};
    const add = (id, points, detail, { warnAt = 4, badAt = 10, soLeitura = false } = {}) => {
      const rounded = Math.round(points * (weights[id] ?? 1));
      factors.push({ id, label: t(NOME[id]), points: rounded, status: rounded >= badAt ? 'bad' : rounded >= warnAt ? 'warn' : 'ok', detail, soLeitura });
    };
    const cpuAvg = average(history, 'cpu', 30 * MIN, now) ?? ctx.cpu;
    const memAvg = average(history, 'mem', 30 * MIN, now) ?? ctx.mem;
    if (finite(cpuAvg)) add('cpu', clamp((cpuAvg - 60) / 40, 0, 1) * 20 + (ctx.cpu >= 90 ? 3 : 0), t('home.factorCpu', { value: Math.round(cpuAvg) }));
    if (finite(memAvg)) add('memory', clamp((memAvg - 70) / 30, 0, 1) * 22, t('home.factorMemory', { value: Math.round(memAvg) }));
    if (finite(ctx.disk)) {
      const f = ctx.forecast;
      const soon = (f?.daysToFull ?? null) !== null ? (f.daysToFull <= 3 ? 10 : f.daysToFull <= 14 ? 6 : 0) : 0;
      add('disk', clamp((ctx.disk - 80) / 20, 0, 1) * 18 + soon, soon ? tp('home.factorDiskForecast', Math.max(1, Math.round(f.daysToFull))) : t('home.factorDisk', { value: Math.round(ctx.disk) }), { soLeitura: !soon });
    }
    if (finite(ctx.temp)) add('thermal', clamp((ctx.temp - 75) / 20, 0, 1) * 18, t('home.factorTemp', { value: Math.round(ctx.temp) }), { soLeitura: true });
    const day = 24 * 60 * MIN;
    const { brain } = ctx;
    const throttles = brain ? brain.recentEpisodes(day, now, ['throttle']).length : 0;
    if (brain) add('throttle', throttles ? 8 : 0, throttles ? tp('home.factorThrottle', throttles) : t('home.factorThrottleNone'));
    const slow = brain ? brain.recentEpisodes(day, now, ['cpu', 'memory']).length : 0;
    if (brain) add('slowdowns', Math.min(slow, 5) * 2, slow ? tp('home.factorSlow', slow) : t('home.factorSlowNone'));
    if (finite(ctx.uptimeSeconds)) {
      const days = ctx.uptimeSeconds / 86400;
      add('uptime', days > 30 ? 6 : days > 14 ? 3 : 0, days >= 1 ? tp('home.factorUptime', Math.floor(days)) : t('home.factorUptimeLess'), { warnAt: 3, badAt: 6 });
    }
    const total = factors.reduce((sum, f) => sum + f.points, 0);
    const score = Math.round(clamp(100 - total, 5, 100));
    const nivel = score >= 90 ? 'otimo' : score >= 75 ? 'bom' : score >= 55 ? 'atencao' : 'cuidado';
    return { score, nivel, verdict: t(VEREDITO[nivel]), factors: factors.toSorted((a, b) => b.points - a.points) };
  }

  const SEVERITY_RANK = { bad: 0, warn: 1, info: 2 };

  function confidenceWith(feedback, category, base) {
    const entries = (feedback || []).filter((e) => e?.category === category && typeof e.helpful === 'boolean').slice(-30);
    if (entries.length < 3) return { value: base, votes: entries.length };
    const rate = (entries.filter((e) => e.helpful).length + 1) / (entries.length + 2);
    return { value: Math.round(base * 0.7 + rate * 100 * 0.3), votes: entries.length };
  }

  /** Explicações com evidência. ctx: {brain, snapshot, processes, cleanup, sensors, power, history, feedback, now} */
  function buildInsights(ctx) {
    const now = ctx.now ?? Date.now();
    const s = ctx.snapshot || {};
    const { brain } = ctx;
    const history = ctx.history || [];
    const out = [];
    const push = (item) => {
      const c = confidenceWith(ctx.feedback, item.category, item.confidence);
      out.push({ ...item, confidence: c.value, votes: c.votes });
    };
    const cpuLead = ctx.processes?.byCpu?.[0];
    const memLead = ctx.processes?.byMemory?.[0];
    const cpuAvg = average(history, 'cpu', 30 * MIN, now);
    const zCpu = brain && finite(s.cpuUsage) ? brain.zscore('cpu', s.cpuUsage, now) : null;
    const expectedCpu = brain?.expected('cpu', now);

    if (s.cpuUsage >= 85 || (zCpu !== null && zCpu >= 3 && s.cpuUsage >= 60)) {
      const evidence = [t('insight.cpu.evidence.now', { value: Math.round(s.cpuUsage) })];
      if (expectedCpu) evidence.push(t('insight.cpu.evidence.expected', { value: Math.round(expectedCpu.mean), count: expectedCpu.n }));
      if (cpuLead && cpuLead.cpuPercent >= 5) evidence.push(t('insight.cpu.evidence.lead', { name: cpuLead.name, value: Math.round(cpuLead.cpuPercent) }));
      push({
        id: 'cpu-now', category: 'cpu', severity: s.cpuUsage >= 95 ? 'bad' : 'warn', title: t('insight.cpu.title'),
        summary: cpuLead && cpuLead.cpuPercent >= 5 ? t('insight.cpu.summary.lead', { name: cpuLead.name }) : t('insight.cpu.summary.shared'),
        evidence, actions: [{ type: 'task-manager', label: t('insight.action.processes') }],
        confidence: cpuLead && cpuLead.cpuPercent >= 5 ? (zCpu >= 3 ? 82 : 70) : 48
      });
    }
    if (s.memoryPercent >= 85) {
      const evidence = [t('insight.memory.evidence.usage', { value: Math.round(s.memoryPercent), used: fmtBytes(s.memoryUsedBytes), total: fmtBytes(s.memoryTotalBytes) })];
      if (memLead) evidence.push(t('insight.memory.evidence.lead', { name: memLead.name, value: fmtBytes(memLead.memoryBytes) }));
      push({
        id: 'memory-now', category: 'memory', severity: s.memoryPercent >= 93 ? 'bad' : 'warn', title: t('insight.memory.title'),
        summary: t('insight.memory.summary'),
        evidence, actions: [{ type: 'task-manager', label: t('insight.action.processes') }], confidence: memLead ? 72 : 52
      });
    }
    const disk = s.primaryDrive?.usedPercent;
    const forecast = ctx.forecast ?? forecastDisk(history, now);
    if (finite(disk) && (disk >= 90 || ((forecast?.daysToFull ?? null) !== null && forecast.daysToFull <= 21))) {
      const evidence = [t('insight.disk.evidence.usage', { drive: s.primaryDrive.driveLetter, value: Math.round(disk), free: fmtBytes(s.primaryDrive.freeBytes) })];
      if ((forecast?.daysToFull ?? null) !== null) evidence.push(tp('insight.disk.evidence.forecast', Math.max(1, Math.round(forecast.daysToFull)), { span: comma(forecast.spanDays), slope: comma(forecast.slopePerDay, 2) }));
      if (ctx.cleanup?.bytes > 0) evidence.push(t('insight.disk.evidence.cleanup', { value: fmtBytes(ctx.cleanup.bytes) }));
      push({
        id: 'disk-space', category: 'disk', severity: disk >= 95 || ((forecast?.daysToFull ?? null) !== null && forecast.daysToFull <= 5) ? 'bad' : 'warn',
        title: t((forecast?.daysToFull ?? null) !== null && disk < 90 ? 'insight.disk.title.filling' : 'insight.disk.title.low'),
        summary: t('insight.disk.summary'),
        evidence, actions: ctx.cleanup?.bytes > 0 ? [{ type: 'goto-optimize', label: t('insight.action.cleanup') }] : [], confidence: (forecast?.daysToFull ?? null) !== null ? clamp(Math.round(55 + forecast.r2 * 35), 55, 90) : 70
      });
    }
    const hotLimit = ctx.sensors?.cpuTemperature ?? ctx.sensors?.gpuTemperature ?? ctx.temp;
    if (finite(hotLimit) && hotLimit >= 85) {
      push({
        id: 'thermal', category: 'thermal', severity: hotLimit >= 92 ? 'bad' : 'warn', title: t('insight.thermal.title'),
        summary: t('insight.thermal.summary'),
        evidence: [t('insight.thermal.evidence.value', { value: Math.round(hotLimit) }), t('insight.thermal.evidence.limit')],
        actions: [], confidence: 66
      });
    }
    const throttled = brain ? brain.recentEpisodes(24 * 60 * MIN, now, ['throttle']) : [];
    if (throttled.length) {
      const [last] = throttled;
      push({
        id: 'throttle', category: 'throttle', severity: 'warn', title: t('insight.throttle.title'),
        summary: t('insight.throttle.summary'),
        evidence: [
          tp('insight.throttle.evidence.count', throttled.length, { minutes: last.minutes }),
          (last.peak ?? null) !== null ? t('insight.throttle.evidence.clock', { value: last.peak }) : t('insight.throttle.evidence.fallback')
        ],
        actions: [], confidence: 58
      });
    }
    if (brain) {
      const ledger = brain.ledger().filter((e) => e.events >= 2);
      if (ledger.length) {
        const [top] = ledger;
        push({
          id: 'culprit', category: 'culprit', severity: 'info', title: t('insight.culprit.title', { name: top.name }),
          summary: t('insight.culprit.summary'),
          evidence: [t('insight.culprit.evidence', { count: top.events, minutes: top.minutes })], actions: [{ type: 'task-manager', label: t('insight.action.processes') }],
          confidence: clamp(50 + top.events * 6, 50, 88)
        });
      }
      const grid = brain.habitGrid('cpu');
      let peak = null;
      grid.grid.forEach((row, day) => row.forEach((v, hour) => { if (v !== null && v >= 55 && (!peak || v > peak.v)) peak = { v, day, hour }; }));
      if (peak && brain.learning(now).coverage >= 20) {
        const weekday = fmtDate(new Date(2024, 0, 7 + peak.day), { weekday: 'long' });
        const hour = String(peak.hour).padStart(2, '0');
        push({
          id: 'habit', category: 'habit', severity: 'info', title: t('insight.habit.title', { weekday, hour }),
          summary: t('insight.habit.summary'),
          evidence: [t('insight.habit.evidence', { value: Math.round(peak.v) })], actions: [], confidence: 60
        });
      }
    }
    if (finite(s.uptimeSeconds) && s.uptimeSeconds > 14 * 86400) {
      const days = Math.floor(s.uptimeSeconds / 86400);
      push({
        id: 'uptime', category: 'uptime', severity: 'info', title: t('insight.uptime.title'),
        summary: t('insight.uptime.summary'),
        evidence: [t('insight.uptime.evidence', { days })], actions: [], confidence: 62
      });
    }
    const plan = ctx.power?.active?.name || '';
    // O nome do plano muda com o idioma do Windows; o GUID, não.
    const economia = String(ctx.power?.active?.guid || '').toLowerCase() === 'a1841308-3541-4fab-bc81-f71556f20b4a' || /econom|saver/i.test(plan);
    if (economia && (cpuAvg ?? s.cpuUsage) >= 55) {
      const average = Math.round(cpuAvg ?? s.cpuUsage);
      push({
        id: 'power-saver', category: 'power', severity: 'info', title: t('insight.power.title'),
        summary: t('insight.power.summary', { plan }),
        evidence: [t('insight.power.evidence', { value: average })], actions: [{ type: 'goto-optimize', label: t('insight.action.powerPlan') }], confidence: 64
      });
    }
    // Sessões de observação: o mesmo gargalo em várias sessões vira uma observação própria.
    const recent = (ctx.sessions || []).slice(0, 4);
    const SESSION_TEXT = { 'gpu-limited': 'gpu', 'cpu-thread-limited': 'cpu', 'memory-pressure': 'memory', thermal: 'thermal' };
    for (const [findingId, chave] of Object.entries(SESSION_TEXT)) {
      const hits = recent.filter((session) => (session.findings || []).includes(findingId));
      if (hits.length >= 2) {
        push({ id: `session-${findingId}`, category: 'session', severity: 'info', title: t(`insight.session.${chave}.title`), summary: t(`insight.session.${chave}.summary`),
          evidence: [
            t('insight.session.evidence.count', { count: hits.length, total: recent.length }),
            t('insight.session.evidence.limit')
          ], actions: [], confidence: clamp(48 + hits.length * 9, 48, 80) });
      }
    }
    // Mudança de patamar (CUSUM sobre a média de cada hora com carga): o PC passou a esquentar mais (ou menos) que antes.
    const regime = brain?.sismografo?.().regimes.find((r) => r.metric === 'temp' && r.dir === 'sobe' && now - r.at <= 7 * DAY);
    if (regime) {
      const q = brain.sismografo().temp;
      push({ id: 'regime-temp', category: 'thermal', severity: 'warn', title: t('insight.regime.title'),
        summary: t('insight.regime.summary', { antes: comma(regime.antes), depois: comma(regime.depois) }),
        evidence: [
          t('insight.regime.evidence.when', { date: fmtDate(regime.at, { dateStyle: 'short' }) }),
          ...(q && q.p99 !== null ? [t('insight.regime.evidence.quantis', { p50: comma(q.p50), p99: comma(q.p99) })] : [])
        ], actions: [], confidence: 70, surprise: 3 });
    }
    // Surpresa bayesiana: o quanto o dia de hoje foge do costume deste PC (Gamma-Poisson sobre episódios por dia).
    const KIND = { thermal: 'thermal', throttle: 'throttle', cpu: 'cpu', memory: 'memory' };
    if (Raciocinio && brain?.dailyCounts) {
      for (const item of out) {
        if (finite(item.surprise) || !KIND[item.category]) continue;
        const { historico, hoje } = brain.dailyCounts(KIND[item.category], now);
        if (historico.length >= 3) item.surprise = Math.round(Raciocinio.surpresaContagem(historico, Math.max(1, hoje)) * 1000) / 1000;
      }
    }
    const boost = ctx.boost || {};
    // A surpresa desempata dentro da mesma gravidade: o que é rotina deste PC desce, o que é novo sobe.
    const priorityOf = (item) => item.confidence + (boost[item.category] || 0) + (finite(item.surprise) ? clamp(item.surprise, 0, 4) * 4 - 4 : 0);
    return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || priorityOf(b) - priorityOf(a));
  }
  Object.assign(parte, { buildInsights, confidenceWith, forecastDisk, healthScore });
});
