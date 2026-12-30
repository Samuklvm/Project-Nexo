/* Atualizações: verificação, download e instalação via GitHub (electron-updater). */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const updateButton = document.getElementById('update-app');
  const installUpdatePageButton = document.getElementById('install-update-page');
  const downloadUpdateButton = document.getElementById('download-update');
  const deferUpdateButton = document.getElementById('defer-update');
  const updatePanel = document.getElementById('update-panel');
  const checkUpdatesButton = document.getElementById('check-updates');
  let currentUpdateStatus = { state: 'checking' };
  let lastCheckAt = 0;
  let deferred = null; // versão que a pessoa deixou para depois: os avisos somem até o próximo começo do app
  Nexo.updateState = () => ({ ...currentUpdateStatus, checkedAt: lastCheckAt || null });

  function formatUpdateEta(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '';
    const remaining = Math.ceil(seconds);
    if (remaining < 60) return t('settings.update.etaSeconds', { n: remaining });
    return t('settings.update.etaMinutes', { n: Math.floor(remaining / 60) });
  }

  /** Traduz o erro do atualizador para uma frase que a pessoa entende. */
  function getUpdateErrorMessage(message) {
    const raw = String(message || '');
    const normalized = raw.toLowerCase();
    if (/enotfound|econn|timed? ?out|network|internet/.test(normalized)) {
      return t('settings.update.errNet');
    }
    if (/404|not found|latest\.yml/.test(normalized)) {
      return t('settings.update.err404');
    }
    if (/signature|publisher|certificate/.test(normalized)) {
      return t('settings.update.errSign');
    }
    return raw || t('settings.update.errGeneric');
  }

  /** Mostra as notas da versão nova (do GitHub) no cartão de atualização. */
  function renderUpdateReleaseNotes(status) {
    const section = document.getElementById('update-release-notes');
    const list = document.getElementById('update-release-list');
    if (!section || !list) return;
    const shouldShow = ['available', 'downloading', 'downloaded'].includes(status.state)
      || (status.state === 'error' && status.canRetry);
    if (!shouldShow || !status.version) {
      section.hidden = true;
      list.replaceChildren();
      return;
    }

    setText('update-release-heading', t('settings.update.notesOf', { v: status.version }));
    const blocks = NexoReleaseNotes.parse(status.releaseNotes);
    list.replaceChildren();
    if (!blocks.length) blocks.push({ type: 'text', text: t('settings.update.noNotes') });
    for (const block of blocks) {
      const item = document.createElement('li');
      item.className = `note-${block.type}`;
      item.textContent = block.text;
      list.append(item);
    }
    section.hidden = false;
  }

  /** Atualiza o cartão de atualização conforme o estado (procurando, disponível, baixando, pronta, erro). */
  function renderUpdateStatus(status) {
    const errorMessage = status.state === 'error' ? getUpdateErrorMessage(status.message) : '';
    const v = { v: status.version || t('settings.update.latest') };
    const details = {
      checking: [t('settings.update.checking'), t('settings.update.checkingBody')],
      available: [t('settings.update.available'), t('settings.update.availableBody', v)],
      downloading: [t('settings.update.downloading'), t('settings.update.downloadingBody', v)],
      current: [t('settings.update.current'), t('settings.update.currentBody')],
      downloaded: [t('settings.update.ready'), t('settings.update.readyBody', v)],
      development: [t('settings.update.dev'), t('settings.update.devBody')],
      store: [t('settings.update.store'), t('settings.update.storeBody')],
      error: [t('settings.update.failed'), errorMessage]
    };
    const [heading, detail] = Object.hasOwn(details, status.state) ? details[status.state] : [t('settings.update.unknown'), t('settings.update.unknownBody')];
    const percent = Math.max(0, Math.min(100, Number(status.percent) || 0));
    const isAvailable = status.state === 'available';
    const isDownloading = status.state === 'downloading';
    const isChecking = status.state === 'checking';
    const isDownloaded = status.state === 'downloaded';
    const canRetryDownload = status.state === 'error' && status.canRetry;
    const hasInterruptedDownload = canRetryDownload && Number(status.total) > 0;
    currentUpdateStatus = status;
    if (['current', 'available', 'error'].includes(status.state)) lastCheckAt = Date.now();

    setText('update-status', isDownloading ? `${heading} ${percent}%` : heading);
    setText('update-state-heading', heading);
    setText('update-state-detail', detail);
    const progressLabel = () => (hasInterruptedDownload ? t('settings.update.interrupted') : t('settings.update.package'));
    setText('update-progress-label', isChecking ? details.checking[0] : progressLabel());
    setText('update-progress-percent', isChecking ? '…' : `${percent}%`);

    const versionChip = document.getElementById('update-version-chip');
    if (versionChip) {
      const releaseDate = status.releaseDate ? new Date(status.releaseDate) : null;
      const dateLabel = releaseDate && Number.isFinite(releaseDate.getTime())
        ? `, ${releaseDate.toLocaleDateString(window.NexoI18n?.locale)}`
        : '';
      versionChip.textContent = status.version ? t('settings.update.version', { v: status.version + dateLabel }) : '';
      versionChip.hidden = !status.version || !['available', 'downloading', 'downloaded', 'error'].includes(status.state);
    }
    renderUpdateReleaseNotes(status);
    if (updatePanel) updatePanel.dataset.state = status.state;

    const progressWrap = document.getElementById('update-progress-wrap');
    const progressTrack = document.getElementById('update-progress-track');
    const progressFill = document.getElementById('update-progress-fill');
    const showProgress = isChecking || isDownloading || hasInterruptedDownload;
    if (progressWrap) progressWrap.hidden = !showProgress;
    if (progressTrack) progressTrack.setAttribute('aria-valuenow', String(isChecking ? 0 : percent));
    if (progressFill) progressFill.style.width = isChecking ? '34%' : `${percent}%`;
    if (isChecking) {
      setText('update-progress-size', t('settings.update.connecting'));
      setText('update-progress-speed', '');
    } else if (Number(status.total) > 0) {
      setText('update-progress-size', t('settings.update.size', { done: formatBytes(Number(status.transferred) || 0), total: formatBytes(Number(status.total)) }));
      const speed = Number(status.bytesPerSecond) || 0;
      const eta = speed > 0 ? formatUpdateEta((status.total - (status.transferred || 0)) / speed) : '';
      const etaText = eta ? `, ${eta}` : '';
      setText('update-progress-speed', speed > 0 ? `${formatBytes(speed)}/s${etaText}` : t('settings.update.speed'));
    } else {
      setText('update-progress-size', isDownloading ? t('settings.update.preparing') : '');
      setText('update-progress-speed', '');
    }

    updateButton.hidden = !isAvailable && !isDownloaded && !canRetryDownload;
    updateButton.querySelector('span:last-child').textContent = isDownloaded
      ? t('settings.update.installV', { v: status.version || '' }).trim()
      : t('settings.update.see', { v: status.version || '' }).trim();
    downloadUpdateButton.hidden = !isAvailable && !canRetryDownload;
    downloadUpdateButton.dataset.idleText = canRetryDownload ? t('settings.update.retryDownload') : t('settings.update.download');
    if (!downloadUpdateButton.disabled) downloadUpdateButton.textContent = downloadUpdateButton.dataset.idleText;
    checkUpdatesButton.disabled = isChecking || isDownloading || isDownloaded;
    const checkText = { error: 'settings.update.retryCheck', store: 'settings.update.storeOpen' }[status.state] || 'settings.update.check';
    checkUpdatesButton.textContent = t(checkText);
    deferUpdateButton.hidden = !isAvailable || deferred === status.version;
    installUpdatePageButton.hidden = !isDownloaded;
    const foot = document.querySelector('[data-i18n="settings.update.foot"]');
    if (foot) foot.hidden = status.state === 'store'; // na Store não é o Nexo que baixa
    const updateIndicator = document.getElementById('update-nav-indicator');
    const waiting = (isAvailable && deferred !== status.version) || isDownloaded || canRetryDownload;
    if (updateIndicator) updateIndicator.hidden = !waiting;
    const tabDot = document.getElementById('aj-update-dot');
    if (tabDot) tabDot.hidden = !waiting;
    if (deferred && deferred === status.version && isAvailable) updateButton.hidden = true;
  }

  async function checkForUpdates() {
    if (!desktopBridge?.checkForUpdates) {
      renderUpdateStatus({ state: 'development' });
      return;
    }
    try {
      renderUpdateStatus(await desktopBridge.checkForUpdates());
    } catch (error) {
      renderUpdateStatus({ state: 'error', message: error.message });
    }
  }

  if (desktopBridge?.onUpdateStatus) desktopBridge.onUpdateStatus(renderUpdateStatus);

  updateButton.addEventListener('click', async () => {
    if (currentUpdateStatus.state !== 'downloaded') {
      Nexo.go('updates');
      return;
    }
    await installDownloadedUpdate();
  });

  async function installDownloadedUpdate() {
    if (!desktopBridge?.installUpdate) return;
    try {
      await desktopBridge.installUpdate();
    } catch (error) {
      showToast(error.message || t('settings.update.installFail'));
    }
  }

  installUpdatePageButton.addEventListener('click', installDownloadedUpdate);

  downloadUpdateButton.addEventListener('click', async () => {
    if (!desktopBridge?.downloadUpdate) return;
    setButtonBusy(downloadUpdateButton, true, t('settings.update.downloadingShort'));
    try {
      let resposta = await desktopBridge.downloadUpdate();
      if (resposta?.confirmar) {
        if (!await Nexo.confirm({ title: t('settings.update.medidaTitulo'), body: t('settings.update.medidaTexto'), confirmLabel: t('settings.update.medidaBaixar') })) return;
        resposta = await desktopBridge.downloadUpdate(true);
      }
      renderUpdateStatus(resposta);
    } catch (error) {
      renderUpdateStatus({
        state: 'error',
        message: error.message || t('settings.update.downloadFail'),
        version: currentUpdateStatus.version,
        releaseName: currentUpdateStatus.releaseName,
        releaseDate: currentUpdateStatus.releaseDate,
        releaseNotes: currentUpdateStatus.releaseNotes,
        canRetry: true
      });
    } finally {
      setButtonBusy(downloadUpdateButton, false);
      renderUpdateStatus(currentUpdateStatus);
    }
  });

  deferUpdateButton.addEventListener('click', () => {
    deferred = currentUpdateStatus.version || null;
    renderUpdateStatus(currentUpdateStatus);
    showToast(t('settings.update.deferred'));
  });

  checkUpdatesButton.addEventListener('click', async () => {
    if (currentUpdateStatus.state === 'store') {
      try { await desktopBridge.openWindowsSettings('store'); } catch (error) { showToast(error.message); }
      return;
    }
    setButtonBusy(checkUpdatesButton, true, t('settings.update.checkingShort'));
    await checkForUpdates();
    setButtonBusy(checkUpdatesButton, false);
    // setButtonBusy reabilita o botão e volta o texto antigo; o estado atual decide (ex.: desabilitado com a versão já baixada).
    renderUpdateStatus(currentUpdateStatus);
  });


  Nexo.checkForUpdates = checkForUpdates;
  document.addEventListener('nexo:language-changed', () => renderUpdateStatus(currentUpdateStatus));
  Nexo.commands.push({ get label() { return t('settings.update.command'); }, get hint() { return t('page.settings'); }, run: () => { Nexo.go('updates'); checkUpdatesButton.click(); } });

  setTimeout(checkForUpdates, 10000);
  setInterval(checkForUpdates, 5 * 60 * 1000);
})();
