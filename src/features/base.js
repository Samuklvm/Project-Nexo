/*
 * Registro, chaves e mensagens: parte de src/features.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por compartilhado.
 */
(window.NexoPartes = window.NexoPartes || {})['features/base'] = function instalar(compartilhado) {
  const bridge = desktopBridge;
  const REG = {};
  const PIN_KEY = 'nexo-feats-pins';
  const FILTER_KEY = 'nexo-feats-filter';
  const { t, fmtDate, fmtNumber, fmtRelative } = window.NexoI18n;
  const message = t;
  const KINDS = { leitura: 'features.kindReading', ferramenta: 'features.kindTool', acao: 'features.kindAction' };
  // Recursos que moram dentro do Cortex: os de cada antiga página ficam na sala dela (sala → recursos).
  const HOSTED = { analise: 'analysis', sessoes: 'sessions', laboratorio: 'lab', saude: 'maintenance' };
  // Só a sala aberta: nas outras salas os cartões ficam escondidos e não precisam redesenhar.
  const regOf = (view) => {
    if (view !== 'cortex') return view;
    const sala = Nexo.cortexPart ? Nexo.cortexPart() : 'analise';
    return Object.hasOwn(HOSTED, sala) ? HOSTED[sala] : null;
  };

  /* ---------- Formatos e contas ---------- */
  const fin = Number.isFinite;
  const H = {
    fin,
    // Arredonda antes de formatar: -0,04 vira "0,0", nunca "-0,0".
    nf: (value, digits = 0) => { if (!fin(value)) { return '--'; } let v = Number(Number(value).toFixed(digits)); if (v === 0) { v = 0; } return fmtNumber(v, { minimumFractionDigits: digits, maximumFractionDigits: digits }); },
    /** Programas (processos de mesmo nome somados), do serviço se ele já mandar, senão agrupados aqui. */
    programs(result, by = 'cpu') {
      const ready = by === 'cpu' ? result?.programsByCpu : result?.programsByMemory;
      if (Array.isArray(ready) && ready.length) return ready;
      const map = new Map();
      for (const p of (by === 'cpu' ? result?.byCpu : result?.byMemory) || []) {
        const key = String(p.name || '').toLowerCase();
        const g = map.get(key) || { name: p.name, cpuPercent: 0, memoryBytes: 0, count: 0 };
        g.cpuPercent += fin(p.cpuPercent) ? p.cpuPercent : 0; g.memoryBytes += fin(p.memoryBytes) ? p.memoryBytes : 0; g.count += 1;
        map.set(key, g);
      }
      return [...map.values()].sort((a, b) => (by === 'cpu' ? b.cpuPercent - a.cpuPercent : b.memoryBytes - a.memoryBytes));
    },
    /** Número com sinal: "+1,2", "-0,8" ou "0,0" (sem "+0,0" nem "-0,0"). */
    signed: (value, digits = 0) => { if (!fin(value)) { return '--'; } const v = Number(Number(value).toFixed(digits)); return `${v > 0 ? '+' : ''}${H.nf(v, digits)}`; },
    bytes(value) {
      if (!fin(value) || value < 0) return '--';
      const units = ['B', 'KB', 'MB', 'GB', 'TB'];
      let n = value; let i = 0;
      while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
      return `${H.nf(n, n < 10 && i >= 2 ? 1 : 0)} ${units[i]}`;
    },
    dur(seconds) {
      if (!fin(seconds) || seconds < 0) return '--';
      const s = Math.round(seconds);
      if (s < 60) return t('common.tempo.s', { s });
      const m = Math.floor(s / 60); if (m < 60) return t('common.tempo.min', { min: m });
      const h = Math.floor(m / 60); if (h < 48) return m % 60 ? t('common.tempo.hMin', { h, min: m % 60 }) : t('common.tempo.h', { h });
      return t('common.tempo.dH', { d: Math.floor(h / 24), h: h % 24 });
    },
    ago(ts, now = Date.now()) {
      if (!fin(ts) || ts <= 0) return t('common.tempo.nunca');
      const ms = Math.max(0, now - ts);
      return ms < 60e3 ? t('common.tempo.agoraMesmo') : fmtRelative(-ms);
    },
    when: (ts) => (fin(ts) ? fmtDate(ts, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--'),
    time: (ts) => fmtDate(ts, { hour: '2-digit', minute: '2-digit' }),
    /** Hora cheia do dia (0 a 23), como a pessoa lê: "14:00", "2:00 PM". */
    hour: (h) => fmtDate(new Date(2023, 0, 1, h), { hour: '2-digit', minute: '2-digit' }),
    of: (part, total) => t('recursos.parteDeTotal', { parte: part, total }),
    vals: (list, key) => (list || []).map((item) => (typeof key === 'function' ? key(item) : item?.[key])).filter(fin),
    avg: (list) => (list.length ? list.reduce((a, v) => a + v, 0) / list.length : null),
    max: (list) => (list.length ? Math.max(...list) : null),
    min: (list) => (list.length ? Math.min(...list) : null),
    sum: (list) => list.reduce((a, v) => a + v, 0),
    sd(list) { if (list.length < 2) { return null; } const m = H.sum(list) / list.length; return Math.sqrt(H.sum(list.map((v) => (v - m) ** 2)) / list.length); },
    pct(list, p) { if (!list.length) { return null; } const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; },
    slope(points) { // regressão simples: [[x, y]] → inclinação por unidade de x
      if (points.length < 3) return null;
      const n = points.length; const mx = H.avg(points.map((p) => p[0])); const my = H.avg(points.map((p) => p[1]));
      const num = H.sum(points.map(([x, y]) => (x - mx) * (y - my))); const den = H.sum(points.map(([x]) => (x - mx) ** 2));
      return den ? num / den : null;
    },
    clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
    tone: (value, warn, bad, higherIsWorse = true) => (!fin(value) ? undefined : higherIsWorse ? (value >= bad ? 'bad' : value >= warn ? 'warn' : 'good') : (value <= bad ? 'bad' : value <= warn ? 'warn' : 'good')),
    weekday: (i) => fmtDate(new Date(2023, 0, 1 + i), { weekday: 'long' }), // 01/01/2023 foi um domingo
    since: (ms) => Date.now() - ms,
    count(list, keyFn) { const out = new Map(); for (const item of list) { const k = keyFn(item); if (k !== null && k !== undefined && k !== '') out.set(k, (out.get(k) || 0) + 1); } return [...out.entries()].sort((a, b) => b[1] - a[1]); },
    copy: async (text) => { try { await window.nexoDesktop.copyText(text); return true; } catch { return false; } },
    download(name, text, type = 'application/json') {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const link = document.createElement('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    },
    stamp: () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
  };

  /* ---------- Fontes de dados (lentas ficam em cache e só carregam com a tela aberta) ---------- */
  const SOURCES = {
    facts: { ttl: 15 * 60e3, load: () => bridge?.getSystemFacts?.() },
    power: { ttl: 60e3, load: () => bridge?.getPowerSource?.() },
    self: { ttl: 4e3, load: () => bridge?.getSelfMetrics?.() },
    games: { ttl: 60e3, load: () => bridge?.listGames?.() },
    errors: { ttl: 30e3, load: () => bridge?.listErrors?.({ limit: 300 }) },
    cloud: { ttl: 20e3, load: () => bridge?.cloudStatus?.() },
    app: { ttl: 5 * 60e3, load: () => bridge?.getAppInfo?.() },
    connections: { ttl: 2 * 60e3, load: () => bridge?.getConnections?.() },
    settings: { ttl: 30e3, load: () => bridge?.getSettings?.() },
    labStatus: { ttl: 60e3, load: () => bridge?.getLabStatus?.() },
    startup: { ttl: 5 * 60e3, load: () => bridge?.listStartupItems?.() },
    plans: { ttl: 60e3, load: () => bridge?.listPowerPlans?.() },
    tier: { ttl: 60 * 60e3, load: () => bridge?.getHardwareTier?.() },
    sensorService: { ttl: 60e3, load: () => bridge?.getSensorService?.() },
    fps: { ttl: 2 * 60e3, load: () => bridge?.getFpsStatus?.() },
    fpsAccess: { ttl: 2 * 60e3, load: () => bridge?.getFpsAccess?.() },
    reboot: { ttl: 30e3, load: () => bridge?.rebootStatus?.() },
    account: { ttl: 60e3, load: () => bridge?.getAccount?.() },
    privacy: { ttl: 5 * 60e3, load: () => bridge?.getPrivacy?.() },
    wallpaper: { ttl: 5 * 60e3, load: () => bridge?.getWallpaper?.() },
    watching: { ttl: 10e3, load: () => bridge?.currentWatchedGame?.() },
    processes: { ttl: 45e3, load: () => bridge?.getTopProcesses?.().then((result) => { Nexo.state.processes = result; return result; }) }
  };
  const cache = {};
  // Saúde dos recursos (para a telemetria, só números e ids do código): fontes que demoram ou falham,
  // cartões que ficam sem dado e cartões cujo cálculo quebrou.
  const health = { sources: {}, tiles: {}, crashed: new Set() };
  const invalidate = (name) => { if (cache[name]) cache[name].at = 0; };

  /* ---------- Registro ---------- */
  // Cada tela entrega uma função que devolve os recursos dela: quando o idioma muda, a lista é montada de novo.
  const montagens = [];
  let idioma = window.NexoI18n.locale;
  function montar(view, defs) {
    const list = (REG[view] ||= []);
    for (const def of defs()) {
      if (!def.id || !def.title || typeof def.compute !== 'function') throw new Error(`recurso inválido em ${view}: ${def.id}`);
      if (list.some((item) => item.id === def.id)) throw new Error(`recurso repetido em ${view}: ${def.id}`);
      list.push({ kind: 'leitura', icon: 'spark', ...def, view });
    }
  }
  function add(view, defs) { montagens.push([view, defs]); montar(view, defs); }
  function forView(view) {
    if (idioma !== window.NexoI18n.locale) {
      idioma = window.NexoI18n.locale;
      for (const nome of Object.keys(REG)) REG[nome] = [];
      for (const [nome, defs] of montagens) montar(nome, defs);
    }
    return (REG[view] || []).filter((item) => !item.os || item.os === Nexo.platform);
  }

  /* ---------- Ícones (traço simples, 24×24) ---------- */
  const ICONS = {
    cpu: 'M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 9h6v6H9z',
    mem: 'M3 8h18v8H3zM7 8v8M11 8v8M15 8v8M5 16v3M19 16v3',
    disk: 'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    gpu: 'M2 7h18v10H2zM20 10h2M6 17v3M10 17v3M8 12a2 2 0 1 0 0.01 0M14 12a2 2 0 1 0 0.01 0',
    temp: 'M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0zM12 9v7',
    clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0.01 0',
    fan: 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 10c-1-4 1-7 4-6s2 4-2 6M14 12c4-1 7 1 6 4s-4 2-6-2M12 14c1 4-1 7-4 6s-2-4 2-6M10 12c-4 1-7-1-6-4s4-2 6 2',
    bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
    chart: 'M3 20h18M6 16l4-5 3 3 5-7',
    star: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z',
    moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
    quiet: 'M8.7 3.6A6 6 0 0 1 18 8c0 3.2.6 5.2 1.4 6.4M17 17H4.5C5.8 15.6 6 12.7 6 8M10 20a2 2 0 0 0 4 0M3 3l18 18',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    broom: 'M14 4l6 6M9 9l6 6M4 20l6-6M10 14c-2 0-5 1-6 6 5-1 6-4 6-6',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    game: 'M6 9h4M8 7v4M15 9h.01M18 11h.01M5 6h14a3 3 0 0 1 3 3l-1 7a3 3 0 0 1-5 2l-2-2h-4l-2 2a3 3 0 0 1-5-2L2 9a3 3 0 0 1 3-3z',
    trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4',
    flask: 'M9 3h6M10 3v6L4 19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2l-6-10V3M7 14h10',
    map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
    book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19a2 2 0 0 1 2-2h13',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.8-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    cloud: 'M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z',
    bug: 'M8 8a4 4 0 0 1 8 0M7 10h10v5a5 5 0 0 1-10 0zM4 12h3M17 12h3M5 18l2-2M19 18l-2-2M5 7l2 2M19 7l-2 2M12 10v10',
    download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 8v4l3 2',
    spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
    target: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 12h.01',
    wave: 'M2 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0',
    plug: 'M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4',
    wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
    battery: 'M3 8h15v8H3zM21 11v2M6 11h6',
    eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    timer: 'M10 2h4M12 14l3-3M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
    calendar: 'M4 5h16v16H4zM4 9h16M8 3v4M16 3v4',
    fire: 'M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-5 5-5 8-1-1-2-2-2-4-2 2-2 5-2 8 0 4 3 7 7 7z',
    snow: 'M12 2v20M4 6l16 12M20 6 4 18M9 4l3 2 3-2M9 20l3-2 3 2',
    leaf: 'M5 21c0-9 5-16 16-16 0 11-7 16-16 16zM5 21l8-8',
    rocket: 'M5 15c-1 1-2 4-2 6 2 0 5-1 6-2M9 15l-3-3c2-5 6-9 13-9 0 7-4 11-9 13zM15 9h.01',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    folder: 'M3 6h6l2 2h10v11H3z',
    palette: 'M12 3a9 9 0 0 0 0 18c1 0 2-.8 2-2 0-1.5 1-2 2-2h2a3 3 0 0 0 3-3c0-6-4-11-9-11zM7.5 12h.01M9.5 7.5h.01M14.5 7.5h.01',
    heart: 'M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z',
    layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 18l10 5 10-5',
    pulse: 'M3 12h4l2-6 4 12 2-6h6',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    dice: 'M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01M12 12h.01',
    link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
    screen: 'M3 4h18v12H3zM8 20h8M12 16v4',
    lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4'
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ICONS.spark}"/></svg>`;
  Object.assign(compartilhado, {
    FILTER_KEY, H, HOSTED, KINDS, PIN_KEY, REG, SOURCES, add, cache, fin, forView, health, icon, invalidate,
    message, regOf, t
  });
};
