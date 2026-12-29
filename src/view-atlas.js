/* Atlas de opções: catálogo amplo e honesto, com o que já foi conferido neste PC. */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const state = { status: 'all', selo: '', query: '', findings: {}, checked: false };
  const STATE_LABEL = { get ok() { return t('atlas.estado.ok'); }, get atencao() { return t('atlas.estado.atencao'); }, get info() { return t('atlas.estado.info'); }, get desconhecido() { return t('atlas.naoFoiPossivelConferir'); } };

  /** O botão diz para onde leva: um "Abrir" solto não contava nada. */
  function goLabel(item) {
    if (item.status === 'laboratorio') return t('atlas.testarLaboratorio');
    return t(`atlas.ir.${item.goto}`);
  }

  function renderStats() {
    const counts = NexoAtlas.counts(Nexo.platform);
    const order = ['laboratorio', 'acao', 'guia', 'mito', 'bloqueado'];
    // Os números já são o filtro: tocar em "Mito: não use" mostra só os mitos, tocar de novo volta para tudo.
    document.getElementById('atlas-status').innerHTML = order.map((status) => `<button type="button" class="atlas-stat" data-status="${status}" data-atlas="${status}" aria-pressed="${state.status === status}"><strong>${counts[status] || 0}</strong><span>${escapeHtml(NexoAtlas.STATUS[status])}</span></button>`).join('');
    const look = Object.values(state.findings).filter((finding) => finding?.state === 'atencao').length;
    const extra = [['all', t('atlas.tudo', { count: order.reduce((sum, status) => sum + (counts[status] || 0), 0) })], ...(look ? [['atencao', t('atlas.valeOlharAqui', { count: look })]] : [])];
    document.getElementById('atlas-extra').innerHTML = extra.map(([id, label]) => `<button type="button" data-atlas="${id}" aria-pressed="${state.status === id}">${escapeHtml(label)}</button>`).join('');
    document.getElementById('atlas-selos').innerHTML = Object.entries(NexoAtlas.SELO).map(([id, label]) => `<button type="button" data-atlas-selo="${id}" data-selo="${id}" title="${escapeHtml(t(`atlas.seloExplica.${id}`))}" aria-pressed="${state.selo === id}">${escapeHtml(label)}</button>`).join('');
  }

  /** Desenha os cartões do Atlas de opções conforme o filtro e a busca. */
  function renderGrid() {
    const query = state.query.toLocaleLowerCase();
    const items = NexoAtlas.forPlatform(Nexo.platform).filter((item) => {
      if (state.status === 'atencao') { if (state.findings[item.fact]?.state !== 'atencao') return false; }
      else if (state.status !== 'all' && item.status !== state.status) return false;
      if (state.selo && item.selo !== state.selo) return false;
      return !query || NexoAtlas.busca(item).includes(query);
    });
    // O que pede atenção neste PC vem primeiro; o resto mantém a ordem do catálogo.
    const first = (item) => (state.findings[item.fact]?.state === 'atencao' ? 0 : 1);
    items.sort((a, b) => first(a) - first(b));
    document.getElementById('atlas-grid').innerHTML = items.length ? items.map((item) => {
      const finding = item.fact ? state.findings[item.fact] : null;
      const action = item.guia ? `<button class="btn sm" type="button" data-guia="${item.guia}">${escapeHtml(t(`atlas.${item.guia}.abrir`))}</button>` : item.page && Nexo.platform === 'linux' && !item.goto ? '' : item.goto ? `<button class="btn sm" type="button" data-goto-view="${item.goto}">${escapeHtml(goLabel(item))}</button>` : item.page ? `<button class="btn sm ghost" type="button" data-settings="${item.page}">${t('atlas.abrirWindows')}</button>` : '';
      let findingHtml = '';
      if (finding) findingHtml = `<div class="atlas-finding" data-state="${finding.state}"><b>${STATE_LABEL[finding.state]}</b><span>${escapeHtml(finding.text)}</span></div>`;
      else if (item.fact && !state.checked) findingHtml = '<div class="atlas-finding" data-state="pending"><b>' + t('atlas.aindaNaoConferido') + '</b><span>' + t('atlas.useConferirPc') + '</span></div>';
      const actionRow = action ? `<div class="btn-row">${action}</div>` : '';
      return `<article class="atlas-card" data-status="${item.status}">
        <header><span class="atlas-tag">${escapeHtml(NexoAtlas.STATUS[item.status])}</span><span class="atlas-meta">${escapeHtml(NexoAtlas.AREA[item.area])}, ${escapeHtml(window.NexoI18n.lowerFirst(NexoAtlas.FAME[item.fama]))}</span></header>
        <h3>${escapeHtml(item.titulo)}</h3><p>${escapeHtml(item.resumo)}</p><p class="muted">${escapeHtml(item.porque)}</p>
        <p class="atlas-selo" data-selo="${item.selo}"><b>${escapeHtml(NexoAtlas.SELO[item.selo])}</b><span>${escapeHtml(t(`atlas.seloExplica.${item.selo}`))}</span></p>
        ${findingHtml}
        ${actionRow}</article>`;
    }).join('') : '<p class="empty">' + t('atlas.nadaEsseFiltro') + '</p>';
  }

  async function check() {
    if (!bridge?.getSystemFacts) return;
    const button = document.getElementById('atlas-refresh');
    setButtonBusy(button, true, t('atlas.conferindo'));
    try { state.findings = NexoAtlas.evaluateFacts(await bridge.getSystemFacts()); state.checked = true; }
    catch (error) { showToast(error.message || t('atlas.naoFoiPossivelLer')); }
    finally { setButtonBusy(button, false); renderStats(); renderGrid(); }
  }

  const filter = (event) => {
    const chip = event.target.closest('[data-atlas]');
    if (!chip) return;
    state.status = chip.dataset.atlas === state.status ? 'all' : chip.dataset.atlas;
    renderStats();
    renderGrid();
    document.querySelector(`[data-atlas="${state.status}"]`)?.focus({ preventScroll: true });
  };
  document.getElementById('atlas-status').addEventListener('click', filter);
  document.getElementById('atlas-extra').addEventListener('click', filter);
  document.getElementById('atlas-selos').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-atlas-selo]');
    if (!chip) return;
    const { atlasSelo } = chip.dataset;
    state.selo = atlasSelo === state.selo ? '' : atlasSelo;
    renderStats();
    renderGrid();
    document.querySelector(`[data-atlas-selo="${atlasSelo}"]`)?.focus({ preventScroll: true });
  });
  document.getElementById('atlas-search').addEventListener('input', (event) => { state.query = event.target.value.trim(); renderGrid(); });
  document.getElementById('atlas-refresh').addEventListener('click', check);
  document.getElementById('atlas-grid').addEventListener('click', (event) => {
    if (event.target.closest('[data-guia="vrr"]')) void Nexo.guiaVrr();
    const go = event.target.closest('[data-goto-view]'); if (go) Nexo.go(go.dataset.gotoView);
    const page = event.target.closest('[data-settings]'); if (page) bridge?.openWindowsSettings?.(page.dataset.settings).catch((error) => showToast(error.message));
  });
  Nexo.on('view', (view) => { if (view === 'atlas' && !state.checked) void check(); });
  Nexo.commands.push({ get label() { return t('atlas.abrirAtlasOpcoes'); }, get hint() { return t('nav.atlas'); }, run: () => Nexo.go('atlas') });
  document.addEventListener('nexo:locale-changed', () => { if (state.checked) void check(); renderStats(); renderGrid(); });
  renderStats();
  renderGrid();
})();
