/*
 * Memória de episódios (create): parte de src/brain.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['brain/episodios'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(parte) {
  const { Raciocinio } = parte;
  const MIN = 60 * 1000;
  const DAY = 24 * 60 * MIN;
  const BUCKETS = 168;
  const METRICS = ['cpu', 'mem', 'disk', 'gpu', 'temp'];
  const MAX_EPISODES = 120;
  const MAX_LEDGER = 60;
  const EPISODE_RETENTION = 30 * DAY;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  /** Clock em MHz que faz sentido (leitura absurda de sensor não vira régua). */
  const plausibleClock = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 300 && value <= 7000;
  const CLOCK_WINDOW = 240;
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const comma = (value, digits = 1) => value.toFixed(digits).replace('.', ',');
  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const bucketOf = (t) => { const d = new Date(t); return d.getDay() * 24 + d.getHours(); };

  const EPISODE_RULES = {
    cpu: { open: 3, close: 2, label: 'CPU alta' },
    memory: { open: 3, close: 2, label: 'Memória no limite' },
    thermal: { open: 2, close: 2, label: 'Temperatura alta' },
    throttle: { open: 2, close: 2, label: 'Queda de clock' }
  };

  function emptyState() {
    const grid = () => Array.from({ length: BUCKETS }, () => [0, 0, 0]);
    return {
      v: 1, firstSeen: 0, minutes: 0, maxClock: null, clocks: [],
      buckets: Object.fromEntries(METRICS.map((m) => [m, grid()])),
      episodes: [], ledger: {},
      // Sismógrafo (fase 3): quantis da temperatura com carga (t-digest) e mudança de patamar por hora (CUSUM).
      sismo: { temp: null, cusum: null, hora: null, regimes: [] }
    };
  }
  const SISMO_MIN_MINUTES = 10; // minutos com carga numa hora para a média da hora valer
  const MAX_REGIMES = 20;

  /**
   * Cria o aprendizado local (médias por hora da semana, lentidões e programas recorrentes) a partir do que foi salvo.
   * `onEpisode(episódio)` (opcional) é chamado quando uma lentidão fecha; o que ele lançar não derruba o aprendizado.
   */
  function create(saved, { onEpisode } = {}) {
    const state = emptyState();
    if (saved && saved.v === 1) {
      for (const metric of METRICS) {
        const stored = saved.buckets?.[metric];
        if (Array.isArray(stored) && stored.length === BUCKETS) state.buckets[metric] = stored.map((cell) => [Number(cell[0]) || 0, Number(cell[1]) || 0, Number(cell[2]) || 0]);
      }
      state.firstSeen = Number(saved.firstSeen) || 0;
      state.minutes = Number(saved.minutes) || 0;
      // Régua de clock: as últimas leituras COM CARGA (máx. 240 minutos). O maxClock antigo (que só subia) é descartado.
      state.clocks = Array.isArray(saved.clocks) ? saved.clocks.filter((value) => plausibleClock(value)).slice(-CLOCK_WINDOW) : [];
      state.maxClock = null;
      state.episodes = Array.isArray(saved.episodes) ? saved.episodes.filter((e) => e && finite(e.start)).slice(-MAX_EPISODES) : [];
      state.ledger = saved.ledger && typeof saved.ledger === 'object' ? saved.ledger : {};
      const sm = saved.sismo && typeof saved.sismo === 'object' ? saved.sismo : {};
      state.sismo = { temp: sm.temp || null, cusum: sm.cusum || null, hora: sm.hora || null, regimes: Array.isArray(sm.regimes) ? sm.regimes.filter((r) => r && finite(r.at)).slice(-MAX_REGIMES) : [] };
    }
    const sismo = Raciocinio ? {
      temp: Raciocinio.createDigest(100, state.sismo.temp),
      cusum: Raciocinio.createCusum({ warmup: 24, saved: state.sismo.cusum })
    } : null;
    /** Uma hora com carga fechou: a média dela entra no CUSUM (uma hora quente solta não muda patamar; dias seguidos, sim). */
    function closeHour(hora) {
      if (!sismo || !hora || hora.n < SISMO_MIN_MINUTES) return;
      const media = hora.sum / hora.n;
      const alarm = sismo.cusum.push(media);
      state.sismo.cusum = sismo.cusum.state();
      if (alarm) {
        state.sismo.regimes.push({ at: hora.end, metric: 'temp', dir: alarm.dir, antes: Math.round(alarm.antes * 10) / 10, depois: Math.round(media * 10) / 10 });
        state.sismo.regimes = state.sismo.regimes.slice(-MAX_REGIMES);
      }
    }
    function feedSismo(sample, cpuTemp) {
      if (!sismo) return;
      const loaded = (finite(sample.cpu) && sample.cpu >= 50) || (finite(sample.gpu) && sample.gpu >= 50);
      const temp = finite(cpuTemp) && cpuTemp > 5 && cpuTemp < 125 ? cpuTemp : null;
      if (!loaded || temp === null) return;
      sismo.temp.add(temp);
      state.sismo.temp = null; // serializa sob demanda (o digest guarda o estado)
      const h = Math.floor(sample.t / (60 * MIN));
      const cur = state.sismo.hora;
      if (!cur || cur.h !== h) { if (cur) closeHour(cur); state.sismo.hora = { h, sum: 0, n: 0, end: sample.t }; }
      state.sismo.hora.sum += temp; state.sismo.hora.n += 1; state.sismo.hora.end = sample.t;
    }
    const runtime = {}; // streaks e episódio aberto por tipo; vive só em memória

    function expected(metric, t) {
      const cell = state.buckets[metric]?.[bucketOf(t)];
      if (!cell || cell[0] < 8) return null;
      return { mean: cell[1], sd: Math.max(Math.sqrt(Math.max(cell[2], 0)), 5), n: cell[0] };
    }

    function zscore(metric, value, t) {
      const e = expected(metric, t);
      return e && finite(value) ? (value - e.mean) / e.sd : null;
    }

    function learnBucket(metric, value, t) {
      if (!finite(value)) return;
      const cell = state.buckets[metric][bucketOf(t)];
      cell[0] += 1;
      const alpha = Math.max(1 / cell[0], 0.03);
      const diff = value - cell[1];
      const increment = alpha * diff;
      cell[1] += increment;
      cell[2] = (1 - alpha) * (cell[2] + diff * increment);
    }

    function conditions(sample) {
      const zCpu = zscore('cpu', sample.cpu, sample.t);
      const zMem = zscore('mem', sample.mem, sample.t);
      // Queda de clock por calor: só com a temperatura do PROCESSADOR (uma GPU quente não diz nada sobre o clock da CPU).
      const cpuTemp = finite(sample.cpuTemp) ? sample.cpuTemp : sample.temp;
      const throttled = finite(sample.clockRatio) && sample.clockRatio <= 0.78 && sample.cpu >= 70 && finite(cpuTemp) && cpuTemp >= 80;
      return {
        cpu: finite(sample.cpu) && (sample.cpu >= 85 || (zCpu !== null && zCpu >= 3 && sample.cpu >= 60)),
        memory: finite(sample.mem) && (sample.mem >= 90 || (zMem !== null && zMem >= 3 && sample.mem >= 75)),
        thermal: finite(sample.temp) && sample.temp >= 90,
        throttle: Boolean(throttled)
      };
    }

    function peakFor(kind, sample) {
      if (kind === 'cpu') return sample.cpu;
      if (kind === 'memory') return sample.mem;
      if (kind === 'thermal') return sample.temp;
      return finite(sample.clockRatio) ? Math.round(sample.clockRatio * 100) : null;
    }

    /** Fecha uma lentidão em andamento: guarda duração, pico e o programa que mais pesou. */
    function closeEpisode(kind, endT) {
      const run = runtime[kind];
      if (!run?.open) return;
      const votes = Object.entries(run.votes).sort((a, b) => b[1] - a[1]);
      const episode = {
        kind, start: run.open.start, end: endT, peak: run.open.peak,
        minutes: Math.max(1, Math.round((endT - run.open.start) / MIN)),
        culprit: votes[0]?.[0] || null
      };
      state.episodes.push(episode);
      if (typeof onEpisode === 'function') { try { onEpisode({ ...episode }); } catch (_) { /* quem escuta não pode quebrar o aprendizado */ } }
      if (episode.culprit) {
        const entry = state.ledger[episode.culprit] || { events: 0, minutes: 0, last: 0 };
        entry.events += 1; entry.minutes += episode.minutes; entry.last = endT;
        state.ledger[episode.culprit] = entry;
        const names = Object.keys(state.ledger);
        if (names.length > MAX_LEDGER) {
          names.toSorted((a, b) => state.ledger[a].minutes - state.ledger[b].minutes).slice(0, names.length - MAX_LEDGER).forEach((n) => delete state.ledger[n]);
        }
      }
      state.episodes = state.episodes.filter((e) => e.end >= endT - EPISODE_RETENTION).slice(-MAX_EPISODES);
      run.open = null; run.votes = {}; run.lowStreak = 0;
    }

    /** Uma amostra por minuto: {t, cpu, mem, disk, gpu, temp, clockRatio, culprit} */
    function ingest(sample) {
      if (!finite(sample?.t)) return;
      if (!state.firstSeen) state.firstSeen = sample.t;
      state.minutes += 1;
      try { feedSismo(sample, finite(sample.cpuTemp) ? sample.cpuTemp : sample.temp); } catch { /* o sismógrafo nunca derruba o aprendizado */ }
      // Só minutos com carga entram na régua: o clock de "todos os núcleos ocupados" é o que importa para comparar.
      if (plausibleClock(sample.clock) && finite(sample.cpu) && sample.cpu >= 50) { state.clocks.push(Math.round(sample.clock)); if (state.clocks.length > CLOCK_WINDOW) state.clocks.splice(0, state.clocks.length - CLOCK_WINDOW); }

      const active = conditions(sample);
      for (const kind of Object.keys(EPISODE_RULES)) {
        const rule = EPISODE_RULES[kind];
        const run = runtime[kind] || (runtime[kind] = { high: 0, lowStreak: 0, open: null, votes: {}, firstT: 0, peak: null });
        if (active[kind]) {
          if (!run.high) run.firstT = sample.t;
          run.high += 1; run.lowStreak = 0;
          const peak = peakFor(kind, sample);
          run.peak = kind === 'throttle' ? (run.peak === null ? peak : Math.min(run.peak, peak ?? run.peak)) : Math.max(run.peak ?? 0, peak ?? 0);
          if (sample.culprit) run.votes[sample.culprit] = (run.votes[sample.culprit] || 0) + 1;
          if (!run.open && run.high >= rule.open) run.open = { start: run.firstT, peak: run.peak };
          if (run.open) run.open.peak = run.peak;
        } else {
          run.high = 0; run.peak = null;
          if (run.open) {
            run.lowStreak += 1;
            if (run.lowStreak >= rule.close) closeEpisode(kind, sample.t - rule.close * MIN);
          } else run.votes = {};
        }
      }
      // A rotina só aprende com minutos "normais", senão o pico viraria o padrão.
      const anyEpisode = Object.values(active).some(Boolean);
      for (const metric of METRICS) {
        if (metric === 'disk' || !anyEpisode) learnBucket(metric, sample[metric], sample.t);
      }
    }

    function recentEpisodes(sinceMs, now = Date.now(), kinds = null) {
      const open = Object.entries(runtime).filter(([, r]) => r.open).map(([kind, r]) => ({
        kind, start: r.open.start, end: now, peak: r.open.peak, minutes: Math.max(1, Math.round((now - r.open.start) / MIN)),
        culprit: Object.entries(r.votes).sort((a, b) => b[1] - a[1])[0]?.[0] || null, ongoing: true
      }));
      return [...state.episodes, ...open]
        .filter((e) => e.end >= now - sinceMs && (!kinds || kinds.includes(e.kind)))
        .sort((a, b) => b.start - a.start);
    }

    function ledger() {
      return Object.entries(state.ledger)
        .map(([name, v]) => ({ name, events: v.events, minutes: v.minutes, last: v.last }))
        .sort((a, b) => b.minutes - a.minutes || b.events - a.events);
    }

    function habitGrid(metric = 'cpu') {
      const cells = state.buckets[metric] || [];
      const grid = Array.from({ length: 7 }, (_, day) => Array.from({ length: 24 }, (_, hour) => {
        const cell = cells[day * 24 + hour];
        return cell && cell[0] >= 3 ? Math.round(cell[1] * 10) / 10 : null;
      }));
      const values = grid.flat().filter(finite);
      return { grid, max: values.length ? Math.max(...values) : 0, min: values.length ? Math.min(...values) : 0 };
    }

    function learning(now = Date.now()) {
      const known = state.buckets.cpu.filter((cell) => cell[0] >= 5).length;
      return {
        minutes: state.minutes,
        coverage: Math.round((known / BUCKETS) * 100),
        days: state.firstSeen ? Math.max(0, Math.floor((now - state.firstSeen) / DAY)) : 0,
        episodes: state.episodes.length,
        culprits: Object.keys(state.ledger).length
      };
    }

    /**
     * Régua do clock: o percentil 90 dos minutos com carga recentes (precisa de 10). Um turbo de um núcleo ou uma
     * leitura absurda não viram régua para sempre, e a régua acompanha o PC (pasta térmica nova, BIOS, plano).
     */
    function referenceClock() {
      if (state.clocks.length < 10) return null;
      const sorted = [...state.clocks].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
    }
    /** Quantis da temperatura com carga e as mudanças de patamar (mais recentes primeiro). */
    function sismografo() {
      const q = (p) => { const v = sismo ? sismo.temp.quantile(p) : null; return finite(v) ? Math.round(v * 10) / 10 : null; };
      return {
        temp: sismo && sismo.temp.count() ? { p50: q(0.5), p90: q(0.9), p99: q(0.99), p999: q(0.999), n: sismo.temp.count() } : null,
        regimes: state.sismo.regimes.slice().reverse()
      };
    }
    /** Episódios por dia nos últimos `days` dias (o mais antigo primeiro) e hoje, para a surpresa bayesiana. */
    function dailyCounts(kind, now = Date.now(), days = 30) {
      const today = Math.floor(now / DAY);
      const counts = Array(days).fill(0);
      let hoje = 0;
      const since = state.firstSeen ? Math.floor(state.firstSeen / DAY) : today;
      for (const e of recentEpisodes(days * DAY + DAY, now, [kind])) {
        const d = today - Math.floor(e.start / DAY);
        if (d === 0) hoje += 1; else if (d > 0 && d <= days) counts[days - d] += 1;
      }
      return { historico: counts.slice(Math.max(0, days - (today - since))), hoje };
    }
    return {
      ingest, expected, zscore, recentEpisodes, ledger, habitGrid, learning, referenceClock, sismografo, dailyCounts,
      clockRatio: (clock) => { const ref = referenceClock(); return ref && plausibleClock(clock) ? clamp(clock / ref, 0, 1.2) : null; },
      serialize: () => { if (sismo) state.sismo.temp = sismo.temp.toJSON(); return JSON.parse(JSON.stringify(state)); },
      reset: () => {
        Object.assign(state, emptyState());
        for (const k of Object.keys(runtime)) delete runtime[k];
        if (sismo) { sismo.temp = Raciocinio.createDigest(100); sismo.cusum = Raciocinio.createCusum({ warmup: 24 }); }
      }
    };
  }
  Object.assign(parte, { DAY, METRICS, MIN, clamp, comma, create, finite, pl });
});
