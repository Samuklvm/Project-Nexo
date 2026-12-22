/* Limpeza segura por categorias, plano de energia e programas de inicialização (na tela Manutenção). */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const AUTO_THRESHOLD = 90;
  const AUTO_SAMPLES = 4;
  const AUTO_MIN_PERSISTENCE_MS = 60 * 1000;
  const AUTO_COOLDOWN_MS = 60 * 60 * 1000;
  let categories = [];
  let busy = false;
  let autoEnabled = localStorage.getItem(Nexo.keys.autoClean) === 'true';
  let highSamples = 0;
  let highSince = 0;

  const list = () => document.getElementById('cleanup-list');
  const runButton = () => document.getElementById('run-cleanup');
  const selectedIds = () => $$('input[type="checkbox"]:checked', list()).map((input) => input.closest('li').dataset.id);

  function updateTotals() {
    const chosen = categories.filter((category) => selectedIds().includes(category.id));
    const bytes = chosen.reduce((total, category) => total + (category.bytes || 0), 0);
    const files = chosen.reduce((total, category) => total + (category.fileCount || 0), 0);
    setText('cleanup-total', formatBytes(bytes));
    setText('cleanup-total-detail', chosen.length ? t('cortex.opt.itensCategoria', { files: files.toLocaleString('pt-BR'), chosen: chosen.length, chosen2: chosen.length > 1 ? 's' : '' }) : 'nada selecionado');
    runButton().disabled = busy || !chosen.some((category) => category.fileCount > 0);
  }

  /** Desenha a lista de categorias da limpeza (marcadas, tamanhos e o que não pode ser desfeito). */
  function renderCleanup() {
    list().innerHTML = categories.map((category) => {
      const empty = !category.fileCount;
      const checked = !empty && !category.destructive;
      const count = empty ? t('cortex.opt.nadaLimpar') : t('cortex.opt.itens', { fileCount: category.fileCount.toLocaleString('pt-BR') });
      return `<li data-id="${category.id}"><label class="check"><input type="checkbox" ${checked ? 'checked' : ''} ${empty ? 'disabled' : ''} aria-label="${escapeHtml(category.label)}"><i></i></label>
        <div><strong>${escapeHtml(category.label)}<button class="info" type="button" data-op="cleanup-${category.id}" aria-label="Detalhes da operação: ${escapeHtml(category.label)}">i</button>${category.destructive ? `<span class="warn-tag">${t('cortex.opt.naoPodeSerDesfeito')}</span>` : ''}</strong><small>${escapeHtml(category.description)}</small></div>
        <div class="size">${empty ? '—' : formatBytes(category.bytes)}<small>${count}</small></div></li>`;
    }).join('');
    $$('input', list()).forEach((input) => input.addEventListener('change', updateTotals));
    Nexo.state.cleanupTotals = categories.filter((category) => !category.destructive).reduce((total, category) => ({ bytes: total.bytes + (category.bytes || 0), fileCount: total.fileCount + (category.fileCount || 0) }), { bytes: 0, fileCount: 0 });
    updateTotals();
  }

  /** Mede o que a limpeza pode tirar, sem apagar nada. */
  async function scan() {
    if (!desktopBridge?.scanCleanup) { list().innerHTML = '<li class="empty">' + t('cortex.opt.limpezaDisponivelAplicativoDesktop') + '</li>'; return; }
    const button = document.getElementById('cleanup-rescan');
    setButtonBusy(button, true, t('cortex.opt.calculando'));
    try {
      const result = await desktopBridge.scanCleanup();
      categories = result.categories || [];
      renderCleanup();
    } catch (error) {
      list().innerHTML = `<li class="empty">${escapeHtml(error.message || t('cortex.opt.naoFoiPossivelCalcular'))}</li>`;
    } finally { setButtonBusy(button, false); }
  }

  /** Limpa as categorias marcadas depois da confirmação e registra no Diário e na atividade. */
  async function runCleanup() {
    const ids = selectedIds();
    const chosen = categories.filter((category) => ids.includes(category.id) && category.fileCount > 0);
    if (!chosen.length || busy) return;
    const confirmed = await Nexo.confirm({
      title: t('cortex.opt.limparItensSelecionados'),
      body: t('cortex.opt.estesItensSeraoRemovidos'),
      items: chosen.map((category) => t('cortex.opt.itens2', { label: category.label, bytes: formatBytes(category.bytes), fileCount: category.fileCount.toLocaleString('pt-BR'), destructive: category.destructive ? ' — definitivo' : '' })),
      confirmLabel: t('cortex.opt.limparAgora')
    });
    if (!confirmed) return;
    busy = true;
    setButtonBusy(runButton(), true, t('cortex.opt.limpando'));
    setAppStatus(t('cortex.opt.limpandoArquivosAntigos'));
    try {
      const result = await desktopBridge.runCleanup(chosen.map((category) => category.id));
      const message = result.removedCount ? t('cortex.opt.itensRemovidosLiberados', { removedCount: result.removedCount.toLocaleString('pt-BR'), bytesFreed: formatBytes(result.bytesFreed) }) : t('cortex.opt.nadaPrecisouSerRemovido');
      showToast(message);
      recordActivity('limpeza-segura', t('cortex.opt.itens3', { removedCount: result.removedCount, bytesFreed: formatBytes(result.bytesFreed) }));
      for (const item of result.results || []) {
        if (!item.removedCount && !item.bytesFreed) continue;
        const info = NexoCatalog.get(`cleanup-${item.id}`);
        Nexo.journal.record({ actionId: `cleanup-${item.id}`, title: info?.titulo || 'Limpeza', risk: info?.risco || 'baixo', reversible: false, after: { removedCount: item.removedCount, bytesFreed: item.bytesFreed } });
      }
      Nexo.emit('journal');
      markCleanupRun();
    } catch (error) {
      showToast(error.message || t('cortex.opt.limpezaNaoPodeSer'));
    } finally {
      busy = false;
      setButtonBusy(runButton(), false);
      setAppStatus(t('cortex.opt.monitoramentoAtivo'));
      await scan();
    }
  }

  /* ---------- Limpeza automática (somente temporários antigos) ---------- */
  function markCleanupRun() {
    highSamples = 0; highSince = 0;
    try { localStorage.setItem(Nexo.keys.autoCleanLastRun, String(Date.now())); } catch { /* ignorado */ }
  }

  /** Limpeza automática (só temporários antigos), se a pessoa ligou e já passou o intervalo escolhido. */
  async function maybeAutoClean(snapshot) {
    if (!autoEnabled || busy || !desktopBridge?.getCleanupPreview) return;
    if (!snapshot.primaryDrive || snapshot.primaryDrive.usedPercent < AUTO_THRESHOLD) { highSamples = 0; highSince = 0; return; }
    if (!highSamples) highSince = Date.now();
    highSamples += 1;
    if (highSamples < AUTO_SAMPLES || Date.now() - highSince < AUTO_MIN_PERSISTENCE_MS) return;
    const lastRun = Number(localStorage.getItem(Nexo.keys.autoCleanLastRun)) || 0;
    if (Date.now() - lastRun < AUTO_COOLDOWN_MS) { highSamples = 0; highSince = 0; return; }
    busy = true;
    highSamples = 0; highSince = 0;
    try {
      const preview = await desktopBridge.getCleanupPreview();
      if (!preview.fileCount) { markCleanupRun(); return; }
      const result = await desktopBridge.cleanupTempFiles();
      markCleanupRun();
      if (result.removedCount > 0) {
        showToast(t('cortex.opt.limpezaAutomaticaTemporariosRemovidos', { removedCount: result.removedCount, bytesFreed: formatBytes(result.bytesFreed) }));
        recordActivity('limpeza-automatica', plural('common.atividade.arquivos', result.removedCount));
        Nexo.journal.record({ actionId: 'cleanup-temp', title: t('cortex.opt.limpezaAutomaticaTemporarios'), risk: 'baixo', reversible: false, after: { removedCount: result.removedCount, bytesFreed: result.bytesFreed }, authorization: t('cortex.opt.limpezaAutomaticaConsentimentoDado') });
        Nexo.emit('journal');
      }
    } catch (error) {
      showToast(error.message || t('cortex.opt.limpezaAutomaticaNaoPode'));
    } finally { busy = false; }
  }

  const autoToggle = document.getElementById('auto-clean-toggle');
  autoToggle.checked = autoEnabled;
  autoToggle.addEventListener('change', async () => {
    if (autoToggle.checked) {
      const confirmed = await Nexo.confirm({
        title: t('cortex.opt.ativarLimpezaAutomatica'),
        body: t('cortex.opt.appSoFaraLimpeza'),
        items: [t('cortex.opt.removeAte5000'), t('cortex.opt.aconteceMaximoVezHora'), t('cortex.opt.naoFechaProgramasNem')],
        confirmLabel: 'Ativar'
      });
      if (!confirmed) { autoToggle.checked = false; return; }
    }
    autoEnabled = autoToggle.checked;
    highSamples = 0; highSince = 0;
    try { localStorage.setItem(Nexo.keys.autoClean, String(autoEnabled)); } catch { autoEnabled = false; autoToggle.checked = false; showToast(t('cortex.opt.naoFoiPossivelSalvar')); return; }
    showToast(autoEnabled ? t('cortex.opt.limpezaAutomaticaAtivada') : t('cortex.opt.limpezaAutomaticaDesativada'));
  });

  /* ---------- Plano de energia ---------- */
  const planNote = (name) => {
    if (/alto|high|máxim|ultimate|ultra/i.test(name)) return t('cortex.opt.maximoDesempenhoConsomeMais');
    if (/equilibr|balanced/i.test(name)) return t('cortex.opt.equilibrioEntreDesempenhoConsumo');
    if (/econom|saver/i.test(name)) return t('cortex.opt.poupaEnergiaPodeLimitar');
    return t('cortex.opt.planoPersonalizado');
  };

  function renderPower() {
    const box = document.getElementById('power-list');
    const plans = Nexo.state.power?.plans || [];
    box.innerHTML = plans.length ? plans.map((plan) => `<button class="power-item" type="button" role="radio" aria-checked="${plan.active === true}" data-guid="${escapeHtml(plan.guid)}"><span class="radio"></span><span><strong>${escapeHtml(plan.name)}</strong><small>${planNote(plan.name)}</small></span></button>`).join('')
      : '<p class="empty">' + t('cortex.opt.windowsNaoInformouPlanos') + '</p>';
  }

  Nexo.loadPower = async function loadPower() {
    if (!desktopBridge?.listPowerPlans) return;
    try {
      const plans = await desktopBridge.listPowerPlans();
      Nexo.state.power = { plans, active: plans.find((plan) => plan.active) || null };
      renderPower();
    } catch { Nexo.state.power = { plans: [], active: null }; renderPower(); }
  };

  /** Troca o plano e registra no Diário, com o plano anterior guardado para a reversão. */
  Nexo.switchPowerPlan = async function switchPowerPlan(target, { notify = true } = {}) {
    const before = Nexo.state.power?.active;
    const result = await desktopBridge.setPowerPlan(target.guid);
    Nexo.state.power = { plans: result.plans, active: result.plans.find((plan) => plan.active) || null };
    const entry = Nexo.journal.record({ actionId: 'power-plan-switch', title: t('cortex.opt.planoEnergia'), risk: 'baixo', reversible: true, before: before ? { guid: before.guid, name: before.name } : null, after: { guid: target.guid, name: target.name } });
    renderPower();
    Nexo.emit('journal');
    recordActivity('plano-de-energia', target.name);
    if (notify) showToast(t('cortex.opt.planoEnergia2', { name: target.name }), before ? { label: 'Desfazer', run: () => Nexo.revertJournal(entry.id) } : null);
    return entry;
  };

  document.getElementById('power-list').addEventListener('click', async (event) => {
    const item = event.target.closest('[data-guid]');
    if (!item || item.getAttribute('aria-checked') === 'true') return;
    const plan = Nexo.state.power.plans.find((candidate) => candidate.guid === item.dataset.guid);
    const current = Nexo.state.power.active;
    if (!plan) return;
    const info = NexoCatalog.get('power-plan-switch');
    const currentName = current ? ` (${escapeHtml(current.name)})` : '';
    const choice = await Nexo.dialog({
      title: t('cortex.opt.trocar', { name: plan.name }), wide: true,
      html: `<p>${escapeHtml(info.oQueAltera)}</p>
        <ul><li><strong>${t('cortex.opt.reversivel', { risco: NexoCatalog.RISK_LABEL[info.risco] })}</strong> ${t('cortex.opt.ficaGuardadoDiarioVoce', { v: t('cortex.opt.planoAtual'), currentName })}</li>
        <li><strong>${t('cortex.opt.podeNaoAjudar')}</strong> ${escapeHtml(info.quandoNaoAjuda)}</li>
        <li><strong>${t('cortex.opt.querSaberAjudaNeste')}</strong> ${t('cortex.opt.trocarMedirComparaVelocidade')}</li></ul>`,
      actions: [{ id: 'no', label: 'Cancelar' }, { id: 'switch', label: t('cortex.opt.soTrocar') }, { id: 'measure', label: t('cortex.opt.trocarMedir'), tone: 'primary' }]
    }).done;
    if (choice === 'switch') {
      $$('.power-item').forEach((button) => { button.disabled = true; });
      try { await Nexo.switchPowerPlan(plan); } catch (error) { showToast(error.message || t('cortex.opt.naoFoiPossivelTrocar')); }
      renderPower();
    } else if (choice === 'measure') {
      await Nexo.experimentPowerPlan(plan);
      renderPower();
    }
  });
  Nexo.on('power', renderPower);

  /* ---------- Início com o Windows ---------- */
  async function loadStartup() {
    const box = document.getElementById('startup-list');
    if (!desktopBridge?.listStartupItems) { box.innerHTML = '<li class="empty">' + t('cortex.opt.disponivelAplicativoDesktop') + '</li>'; return; }
    try {
      const items = await desktopBridge.listStartupItems();
      box.innerHTML = items.length ? items.map((item) => `<li><strong>${escapeHtml(item.name)}</strong><small title="${escapeHtml(item.command)}">${escapeHtml(item.command)}</small></li>`).join('') : '<li class="empty">' + t('cortex.opt.nenhumProgramaInicio') + '</li>';
    } catch { box.innerHTML = '<li class="empty">' + t('cortex.opt.naoFoiPossivelLer') + '</li>'; }
  }

  document.getElementById('cleanup-rescan').addEventListener('click', scan);
  runButton().addEventListener('click', runCleanup);
  document.getElementById('open-startup-settings').addEventListener('click', () => desktopBridge?.openWindowsSettings?.('startup'));
  Nexo.on('snapshot', maybeAutoClean);
  Nexo.on('sala', (part) => { if (part === 'saude') { void scan(); Nexo.loadPower(); void loadStartup(); } });
  Nexo.scanCleanup = scan;
})();
