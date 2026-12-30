/* Ajustes: papel de parede, efeitos, privacidade, dados locais e desinstalação completa. */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const root = document.documentElement;
  const fileInput = document.getElementById('wallpaper-file');
  const resetButton = document.getElementById('reset-wallpaper');

  function applyWallpaper(url) {
    if (url) root.style.setProperty('--wallpaper-image', `url("${url}")`);
    else root.style.removeProperty('--wallpaper-image');
    Nexo.emit?.('wallpaper', Boolean(url));
    resetButton.hidden = !url;
  }

  /** Reduz a imagem para no máximo 2560 px de largura antes de guardar (WebP). */
  async function shrinkImage(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2560 / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/webp', 0.86); });
    return blob ? blob.arrayBuffer() : file.arrayBuffer();
  }

  /* Papel de parede pronto "Ruínas" (arte própria do Nexo, no clima de fantasia sombria). Só vale sem imagem sua. */
  const PRESET_KEY = 'nexo-wallpaper-preset';
  // Endereço completo: dentro de uma variável de CSS, um caminho relativo seria lido a partir do style.css.
  const presetUrl = () => new URL(`${window.__assetBase || ''}assets/wallpaper-santuario.webp`, location.href).href;
  const setPreset = (id) => { try { if (id) localStorage.setItem(PRESET_KEY, id); else localStorage.removeItem(PRESET_KEY); } catch { /* só nesta sessão */ } };
  const preset = () => { try { return localStorage.getItem(PRESET_KEY); } catch { return null; } };
  document.getElementById('wallpaper-santuario').addEventListener('click', async () => {
    try { await desktopBridge?.resetWallpaper?.(); } catch { /* sem imagem própria guardada */ }
    setPreset('santuario');
    applyWallpaper(presetUrl());
    showToast(t('settings.wallpaper.ruinsOn'));
    recordActivity('papel-de-parede', t('settings.data.ruinas'));
  });

  document.getElementById('choose-wallpaper').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { showToast(t('settings.data.useImagemPngJpeg')); return; }
    try {
      const bytes = await shrinkImage(file);
      setPreset(null);
      if (desktopBridge?.setWallpaper) applyWallpaper((await desktopBridge.setWallpaper(bytes)).url);
      else applyWallpaper(URL.createObjectURL(new Blob([bytes])));
      showToast(t('settings.data.papelParedeAtualizado'));
      recordActivity('papel-de-parede', t('common.atividade.imagemPersonalizada'));
    } catch (error) { showToast(error.message || t('settings.data.naoFoiPossivelUsar')); }
  });
  resetButton.addEventListener('click', async () => {
    try { await desktopBridge?.resetWallpaper?.(); } catch { /* o padrão volta de qualquer forma */ }
    setPreset(null);
    applyWallpaper(null);
    showToast(t('settings.data.papelParedePadraoRestaurado'));
  });

  $$('[data-effects]').forEach((button) => button.addEventListener('click', () => Nexo.setEffects(button.dataset.effects)));
  $$('[data-live-rate]').forEach((button) => button.addEventListener('click', () => Nexo.setLiveRate(button.dataset.liveRate)));

  // Telemetria e relatórios de erro: src/view-cloud.js.

  document.getElementById('export-data').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(Nexo.store.exportAll(), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexo-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(t('settings.data.arquivoSalvoLocalmente'));
  });

  // A memória eterna do Cortex não tem botão de apagar: só dá para exportar uma cópia (o arquivo vai para onde a pessoa escolher).
  const exportCortex = document.getElementById('export-cortex');
  if (exportCortex && typeof desktopBridge?.cortexExport === 'function') {
    exportCortex.hidden = false;
    exportCortex.addEventListener('click', async () => {
      exportCortex.disabled = true;
      try {
        const result = await desktopBridge.cortexExport();
        if (result?.ok) showToast(t('settings.data.copiaMemoriaCortexSalva'));
        else if (!result?.cancelled) showToast(result?.reason || t('settings.data.naoConseguiExportarMemoria'));
      } catch (error) { showToast(error.message || t('settings.data.naoConseguiExportarMemoria')); }
      exportCortex.disabled = false;
    });
  }

  document.getElementById('erase-learning').addEventListener('click', async () => {
    const confirmed = await Nexo.confirm({
      title: t('settings.data.apagarAprendizadoHistorico'),
      body: t('settings.data.nexoEsqueceRotinaLentidoes'),
      confirmLabel: t('settings.data.eraseDo'), tone: 'danger'
    });
    if (!confirmed) return;
    Nexo.store.eraseLearning();
    showToast(t('settings.data.aprendizadoHistoricoApagados'));
    recordActivity('dados-locais', t('common.atividade.aprendizadoApagado'));
    void refreshInfo();
  });

  document.getElementById('open-privacy').addEventListener('click', () => desktopBridge?.openLink?.('privacy'));
  $$('[data-support]').forEach((button) => button.addEventListener('click', () => desktopBridge?.openSupportLink?.()));
  $$('[data-link]').forEach((button) => button.addEventListener('click', () => desktopBridge?.openLink?.(button.dataset.link)));

  const commonItems = () => [t('settings.uninstall.i1'), t('settings.uninstall.i2'), t('settings.uninstall.i7'), t('settings.uninstall.i8')];
  let daLoja = false; // versão da Microsoft Store: quem tira o programa é o Windows
  function pedidoDeDesinstalar() {
    if (Nexo.platform === 'linux') return { body: t('settings.uninstall.linux'), items: commonItems() };
    if (daLoja) return { body: t('settings.uninstall.store'), items: [t('settings.uninstall.i2'), t('settings.uninstall.i4'), t('settings.uninstall.i7'), t('settings.uninstall.i8')] };
    return { body: t('settings.uninstall.askWin'), items: [...commonItems(), t('settings.uninstall.i3'), t('settings.uninstall.i4'), t('settings.uninstall.i5'), t('settings.uninstall.i6')] };
  }
  document.getElementById('uninstall-app').addEventListener('click', async () => {
    const confirmed = await Nexo.confirm({
      title: t('settings.uninstall.askTitle'),
      ...pedidoDeDesinstalar(),
      confirmLabel: t('settings.uninstall.do'), tone: 'danger'
    });
    if (!confirmed) return;
    // O grupo "Performance Log Users" é uma permissão do Windows; tirar exige UAC, então perguntamos antes.
    const granted = Nexo.journal.list().some((entry) => entry.actionId === 'perf-log-users' && entry.status === 'applied');
    if (granted && await Nexo.confirm({ title: t('settings.data.tirarTambemLiberacaoFps'), body: t('settings.data.nexoColocouUsuarioGrupo'), confirmLabel: t('settings.data.tirarGrupo'), cancelLabel: t('settings.data.keep') })) await Nexo.revokeFpsAccess?.();
    try { await desktopBridge.uninstallApp(); }
    catch (error) { showToast(error.message || t('settings.data.naoFoiPossivelIniciar')); }
  });

  /** Mostra a versão, o tamanho dos dados e a pasta do app em Ajustes. */
  async function refreshInfo() {
    if (!desktopBridge?.getAppInfo) { setText('about-version', t('settings.about.dev')); return; }
    try {
      const info = await desktopBridge.getAppInfo();
      setText('about-version', info.version);
      setText('updates-current-version', info.version);
      setText('data-size', formatBytes(info.userDataBytes));
      setText('data-path', info.userDataPath);
      daLoja = info.loja === true;
      const texto = document.querySelector('[data-i18n="settings.uninstall.win"]');
      if (daLoja && texto) { texto.dataset.i18n = 'settings.uninstall.store'; texto.textContent = t('settings.uninstall.store'); }
      document.getElementById('uninstall-app').disabled = !info.packaged;
      document.getElementById('uninstall-app').title = info.packaged ? '' : t('settings.data.disponivelVersaoInstalada');
    } catch { /* informações opcionais */ }
  }

  Nexo.initSettings = async function initSettings() {
    Nexo.setEffects(localStorage.getItem(Nexo.keys.effects) === 'lite' ? 'lite' : 'full');
    Nexo.setLiveRate(Nexo.liveRate, { save: false });
    let custom = null;
    try { custom = (await desktopBridge?.getWallpaper?.())?.url || null; } catch { custom = null; }
    applyWallpaper(custom || (preset() === 'santuario' ? presetUrl() : null));

    void refreshInfo();
  };
  Nexo.on('view', (view) => { if (view === 'settings') void refreshInfo(); });
})();
