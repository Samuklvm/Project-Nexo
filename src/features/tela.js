/*
 * A tela dos recursos: parte de src/features.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por compartilhado.
 */
(window.NexoPartes = window.NexoPartes || {})['features/tela'] = function instalar(compartilhado) {
  const {
    GROUPS, H, HOSTED, REG, SOURCES, add, cache, expandedOf, filterOf, forView, health, icon, invalidate, lastHtml,
    message, pins, regOf, saveExpanded, saveFilter, savePins, search, sectionOf, t, tileHtml
  } = compartilhado;
  /** Devolve o dado de uma fonte dos cartões, do cache se ainda vale; senão pede de novo (sem bloquear a tela). */
  function source(name) {
    const spec = SOURCES[name];
    if (!spec) return undefined;
    const entry = cache[name];
    const fresh = entry && Date.now() - entry.at < spec.ttl;
    if (!fresh && !entry?.loading && !Nexo.isIdle?.()) {
      cache[name] = { ...(entry || {}), loading: true, at: entry?.at || 0 };
      const started = performance.now();
      health.sources[name] ??= [0, 0, 0]; // certas, falhas, ms somados
      const stat = health.sources[name];
      Promise.resolve().then(() => spec.load()).then((value) => {
        stat[0] += 1;
        stat[2] += Math.round(performance.now() - started);
        Nexo.watchers?.sourceResult(name, true, performance.now() - started);
        cache[name] = { value, at: Date.now(), loading: false };
        schedule(true);
        return value;
      }).catch((error) => {
        stat[1] += 1;
        stat[2] += Math.round(performance.now() - started);
        Nexo.watchers?.sourceResult(name, false, performance.now() - started, error?.message || error);
        cache[name] = { value: entry?.value, error: String(error?.message || error), at: Date.now(), loading: false };
      });
    }
    return entry?.value;
  }

  /* ---------- Contexto de cada desenho (memorizado) ---------- */
  function makeContext() {
    const memo = {};
    const once = (key, fn) => {
      if (!(key in memo)) memo[key] = fn();
      return memo[key];
    };
    const ctx = {
      H, now: Date.now(),
      get snap() { return Nexo.state.snapshot; },
      get live() { return once('live', () => Nexo.store?.live?.() || []); },
      get hist() { return once('hist', () => Nexo.store?.history?.() || []); },
      get deep() { return once('deep', () => Nexo.store?.deepMetrics?.() || {}); },
      get brain() { return Nexo.store?.brain; },
      get journal() { return once('journal', () => [...(Nexo.journal?.list?.() || [])].sort((a, b) => (b.at || 0) - (a.at || 0))); },
      get sessions() { return once('sessions', () => Nexo.sessions?.list?.() || readJSON(Nexo.keys.sessions, []) || []); },
      get activity() { return once('activity', () => { const a = readJSON(Nexo.keys.activity, []); return Array.isArray(a) ? a : []; }); },
      get lab() { return once('lab', () => readJSON('nexo-lab-v1', null) || { evidence: {}, tabu: [], runs: [] }); },
      get feedback() { return once('feedback', () => Nexo.store?.feedback?.() || []); },
      get processes() { return Nexo.state.processes || Nexo.store?.lastProcesses?.() || null; },
      get platform() { return Nexo.platform; },
      /** Amostras do histórico (1 por minuto) das últimas `ms`. */
      since: (ms) => (Nexo.store?.history?.() || []).filter((s) => s.timestamp >= Date.now() - ms),
      /** Todos os sensores do serviço, achatados. */
      sensors: () => once('sensors', () => {
        const snap = Nexo.state.sensors;
        const devices = snap?.status === 'ready' ? snap.devices || [] : [];
        return devices.flatMap((device) => (device.sensors || []).map((sensor) => ({ device: device.name, deviceType: device.type, ...sensor })));
      }),
      devices: () => { const snap = Nexo.state.sensors; return snap?.status === 'ready' ? snap.devices || [] : []; },
      src: source,
      hottest: (sample) => Nexo.store?.hottest?.(sample) ?? null
    };
    return ctx;
  }

  /** Cria a seção de recursos no fim da tela, uma vez, com filtros e busca. */
  function ensureSection(view) {
    const panel = document.querySelector(`[data-feats-host="${view}"]`) || document.querySelector(`[data-view-panel="${view}"]`);
    if (!panel) return null;
    let section = panel.querySelector(':scope > .feats');
    if (section) return section;
    section = document.createElement('section');
    section.className = 'feats';
    section.dataset.feats = view;
    const filterButton = ([id, key]) => `<button type="button" data-filter="${id}" aria-pressed="false">${escapeHtml(t(key))}</button>`;
    const filters = [['todos', 'features.all'], ['leitura', 'features.readings'], ['ferramenta', 'features.tools'], ['acao', 'features.actions'], ['fixados', 'features.pinned']].map(filterButton).join('');
    section.innerHTML = `<header class="feats-head"><div><h2>${escapeHtml(t('features.resources'))} <span class="feats-count"></span></h2><p>${escapeHtml(t('features.description'))}</p></div>
      <div class="feats-tools"><div class="segmented sm" role="group" aria-label="${escapeHtml(t('features.filter'))}">${filters}</div>
      <input type="search" placeholder="${escapeHtml(t('features.search'))}" aria-label="${escapeHtml(t('features.search'))}" data-feat-search /></div></header>
      <div class="feats-body"></div>`;
    panel.append(section);
    section.addEventListener('click', (event) => onClick(view, event));
    section.querySelector('[data-feat-search]').addEventListener('input', (event) => { search[view] = event.target.value.trim().toLowerCase(); render(view); });
    // Para a telemetria conta só QUE houve uma busca (nunca o texto buscado).
    section.querySelector('[data-feat-search]').addEventListener('change', () => Nexo.emit('feat-use', { kind: 'busca', view }));
    section.addEventListener('pointermove', (event) => {
      const tile = event.target.closest('.feat');
      if (!tile) return;
      const box = tile.getBoundingClientRect();
      tile.style.setProperty('--fx', `${event.clientX - box.left}px`);
      tile.style.setProperty('--fy', `${event.clientY - box.top}px`);
    }, { passive: true });
    return section;
  }

  /** Desenha os grupos de cartões da tela, em partes pequenas para não travar a rolagem. */
  function render(view) {
    const defs = forView(view);
    if (!defs.length) return; // tela sem recursos (ex.: Drivers): nada de seção vazia
    const section = ensureSection(view);
    if (!section) return;
    const pinned = pins()[view] || [];
    const filter = filterOf(view);
    const query = search[view] || '';
    section.querySelectorAll('[data-filter]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filter === filter)));
    section.querySelector('.feats-count').textContent = String(defs.length);
    for (const name of new Set(defs.flatMap((def) => def.needs || []))) source(name);
    const ctx = makeContext();
    const list = defs
      .filter((def) => filter === 'todos' || (filter === 'fixados' ? pinned.includes(def.id) : def.kind === filter))
      .filter((def) => !query || `${def.title} ${def.hint || ''}`.toLowerCase().includes(query))
      .sort((a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)));
    const body = section.querySelector('.feats-body');
    const htmlOf = new Map(list.map((def) => [def.id, tileHtml(def, ctx, pinned.includes(def.id)).trim()]));
    const grid = (defs2) => `<div class="feats-grid" role="list">${defs2.map((def) => htmlOf.get(def.id)).join('')}</div>`;
    if (!list.length) {
      body.innerHTML = `<div class="feats-empty">${escapeHtml(t(filter === 'fixados' ? 'features.noPinned' : 'features.noMatch'))}</div>`;
    } else if (filter !== 'todos' || query) {
      // Filtro ou busca: tudo o que bate, numa grade só.
      body.innerHTML = grid(list);
    } else {
      // Sem filtro: em grupos (fixados, leituras, ferramentas, ações), cada um mostrando 6 e o resto num "ver mais".
      const open = expandedOf(view);
      // Duas linhas cheias, quantas colunas couberem (3 numa tela comum, 4 numa larga).
      const width = body.clientWidth || section.clientWidth;
      const GROUP_LIMIT = width ? Math.max(2, Math.floor((width + 16) / (290 + 16))) * 2 : 6;
      const groups = [['fixados', 'features.pinned', 'features.pinnedDescription', list.filter((def) => pinned.includes(def.id))]]
        .concat(GROUPS.map(([kind, titleKey, textKey]) => [kind, titleKey, textKey, list.filter((def) => def.kind === kind && !pinned.includes(def.id))]))
        .filter(([, , , defs2]) => defs2.length);
      body.innerHTML = groups.map(([kind, titleKey, textKey, defs2]) => {
        const all = kind === 'fixados' || open.includes(kind) || defs2.length <= GROUP_LIMIT + 2;
        const shown = all ? defs2 : defs2.slice(0, GROUP_LIMIT);
        const rest = defs2.length - GROUP_LIMIT;
        const title = t(titleKey);
        const moreLabel = all ? t('features.showLess') : message('features.more', { count: rest, group: title.toLocaleLowerCase(window.NexoI18n?.locale || 'pt-BR') });
        const more = defs2.length > GROUP_LIMIT + 2 && kind !== 'fixados'
          ? `<button class="feats-more-btn" type="button" data-more="${kind}" aria-expanded="${String(all)}">${escapeHtml(moreLabel)}</button>` : '';
        return `<div class="feats-group" data-group="${kind}"><div class="feats-group-head"><h3>${escapeHtml(title)} <span>${defs2.length}</span></h3><p>${escapeHtml(t(textKey))}</p></div>${grid(shown)}${more}</div>`;
      }).join('');
    }
    body.querySelectorAll('.feat').forEach((tile) => { const html = htmlOf.get(tile.dataset.id); if (html) lastHtml.set(tile, html); });
  }
  function refresh(view, { sync = false } = {}) {
    const section = document.querySelector(`[data-feats="${view}"]`);
    if (!section) return render(view);
    compartilhado.pass += 1;
    const token = compartilhado.pass;
    const ctx = makeContext();
    const pinned = pins()[view] || [];
    const queue = [...section.querySelectorAll('.feat')];
    /** Desenha cartões da fila enquanto houver tempo no quadro; o resto fica para o próximo. */
    const step = (deadline) => {
      if (token !== compartilhado.pass) return; // outra atualização começou: esta para
      // Tempo do quadro: atualização síncrona (ou sem requestIdleCallback) vai até o fim; senão, até sobrar 2 ms.
      const hasTime = () => sync || !deadline || deadline.timeRemaining() > 2;
      while (queue.length && hasTime()) {
        const tile = queue.shift();
        if (!tile.isConnected || (tile.contains(document.activeElement) && document.activeElement.matches('.feat-action'))) continue;
        const def = forView(view).find((item) => item.id === tile.dataset.id);
        if (!def) continue;
        const html = tileHtml(def, ctx, pinned.includes(def.id));
        if (lastHtml.get(tile) === html) continue;
        const holder = document.createElement('div');
        holder.innerHTML = html;
        const next = holder.firstElementChild;
        next.style.cssText = tile.style.cssText;
        tile.replaceWith(next);
        lastHtml.set(next, html);
      }
      if (queue.length) (window.requestIdleCallback || ((fn) => setTimeout(fn, 16)))(step, { timeout: 500 });
    };
    if (sync || !window.requestIdleCallback) step(null); else requestIdleCallback(step, { timeout: 500 });
  }

  /** Cliques na seção de recursos: fixar, filtrar, ver mais e rodar a ação de um cartão. */
  async function onClick(view, event) {
    const more = event.target.closest('[data-more]');
    if (more) {
      const open = expandedOf(view);
      const kind = more.dataset.more;
      saveExpanded(view, open.includes(kind) ? open.filter((k) => k !== kind) : [...open, kind]);
      render(view);
      if (!open.includes(kind)) Nexo.emit('feat-use', { kind: 'expandir', view, id: kind });
      else sectionOf(view)?.querySelector(`[data-group="${kind}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const filter = event.target.closest('[data-filter]');
    if (filter) { saveFilter(view, filter.dataset.filter); render(view); Nexo.emit('feat-use', { kind: 'filtro', view, id: filter.dataset.filter }); return; }
    const pin = event.target.closest('[data-pin]');
    if (pin) {
      const all = pins(); const list = all[view] || [];
      all[view] = list.includes(pin.dataset.pin) ? list.filter((id) => id !== pin.dataset.pin) : [pin.dataset.pin, ...list];
      savePins(all); render(view); Nexo.emit('feat-use', { kind: 'fixar', view, id: pin.dataset.pin }); return;
    }
    const act = event.target.closest('[data-act]');
    if (act) {
      const def = forView(view).find((item) => item.id === act.dataset.act);
      if (!def?.action) return;
      Nexo.emit('feat-use', { kind: 'acao', view, id: def.id });
      act.disabled = true;
      try {
        const message = await def.action.run(makeContext(), act);
        if (message) showToast(message);
        for (const name of def.action.invalidates || def.needs || []) invalidate(name);
      } catch (error) { showToast(error?.message || 'Não deu certo.'); }
      finally { act.disabled = false; setTimeout(() => refresh(view, { sync: true }), 200); }
      const tile = document.querySelector(`[data-feats="${view}"] .feat[data-id="${def.id}"]`);
      tile?.classList.add('flash');
    }
  }
  /** Agenda uma atualização dos cartões da tela aberta (no máximo a cada 3 s; nunca com o app ocioso ou escondido). */
  function schedule(soon = false) {
    if (compartilhado.timer) return;
    const wait = soon ? 250 : Math.max(0, 3000 - (Date.now() - compartilhado.lastAt));
    compartilhado.timer = setTimeout(() => {
      compartilhado.timer = null;
      if (Nexo.isIdle?.() || document.hidden) return;
      const view = regOf(Nexo.state.view);
      if (!REG[view]) return;
      compartilhado.lastAt = Date.now();
      refresh(view);
    }, wait);
  }

  /*
   * Salas do Cortex: sem grade de cartões. As leituras da antiga página viram o que a vigília do Cortex mostra (ícone,
   * valor e o que significa) e as ações e ferramentas viram habilidades da câmara, oferecidas num menu discreto.
   * forSala(sala) -> { readings: [{ id, icon, title, value, detail, tone }], skills: [{ id, icon, title, label, hint, kind }] }
   */
  function forSala(sala) {
    const view = Object.hasOwn(HOSTED, sala) ? HOSTED[sala] : null;
    if (!view || !REG[view]) return { readings: [], skills: [] };
    const defs = forView(view);
    for (const name of new Set(defs.flatMap((def) => def.needs || []))) source(name);
    const ctx = makeContext();
    const readings = [];
    const skills = [];
    for (const def of defs) {
      let out = null;
      try { out = def.compute(ctx); } catch (error) { console.error(`[recurso ${def.view}/${def.id}]`, error); health.crashed.add(`${def.view}.${def.id}`); }
      const empty = !out || out.value === undefined || out.value === null || out.value === '';
      if (def.kind === 'leitura' && !empty) readings.push({ id: def.id, icon: def.icon, title: def.title, value: `${out.value}${out.unit ? ` ${out.unit}` : ''}`, detail: out.detail || def.hint || '', tone: out.tone || '' });
      const hidden = def.action && def.action.when && !def.action.when(ctx, out);
      if (def.action && !hidden) skills.push({ id: def.id, icon: def.icon, title: def.title, label: typeof def.action.label === 'function' ? def.action.label(ctx, out) : def.action.label, hint: def.hint || '', kind: def.kind });
    }
    return { readings, skills };
  }
  /** Usa uma habilidade da câmara (a mesma ação do antigo cartão). -> mensagem para o aviso, ou null. */
  async function runSkill(sala, id) {
    const view = Object.hasOwn(HOSTED, sala) ? HOSTED[sala] : null;
    const def = view ? forView(view).find((item) => item.id === id) : null;
    if (!def?.action) return null;
    Nexo.emit('feat-use', { kind: 'acao', view, id: def.id });
    try {
      const message = await def.action.run(makeContext(), null);
      for (const name of def.action.invalidates || def.needs || []) invalidate(name);
      return message || null;
    } catch (error) { return error?.message || 'Não deu certo.'; }
  }
  Nexo.on('view', (page) => { const view = regOf(page); if (REG[view]) { render(view); } });
  Nexo.on('cortex-part', () => { const view = regOf(Nexo.state.view); if (Nexo.state.view === 'cortex' && REG[view]) { render(view); } });
  Nexo.on('snapshot', () => schedule());
  Nexo.on('sensors', () => schedule());
  Nexo.on('learned', () => schedule(true));
  Nexo.on('idle', (idle) => { if (!idle) schedule(true); });
  document.addEventListener('nexo:language-changed', () => {
    const view = regOf(Nexo.state.view);
    if (REG[view]) render(view);
  });

  window.NexoFeatures = { add, forView, forSala, runSkill, render, refresh, helpers: H, icon, sources: SOURCES, makeContext, all: () => REG, invalidate,
    /** Para a telemetria: fontes (certas, falhas, ms), cartões vistos e vazios por tela, e ids de cartões que quebraram. */
    health: () => ({ sources: JSON.parse(JSON.stringify(health.sources)), tiles: { ...health.tiles }, crashed: [...health.crashed] }) };
};
