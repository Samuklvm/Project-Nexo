/* Ajustes: papel de parede, efeitos, privacidade, dados locais e desinstalação completa. */
(function () {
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

  /* Papel de parede pronto "Santuário" (arte própria do Nexo, no clima de fantasia sombria). Só vale sem imagem sua. */
  const PRESET_KEY = 'nexo-wallpaper-preset';
  // Endereço completo: dentro de uma variável de CSS, um caminho relativo seria lido a partir do style.css.
  const presetUrl = () => new URL(`${window.__assetBase || ''}assets/wallpaper-santuario.webp`, location.href).href;
  const setPreset = (id) => { try { if (id) localStorage.setItem(PRESET_KEY, id); else localStorage.removeItem(PRESET_KEY); } catch { /* só nesta sessão */ } };
  const preset = () => { try { return localStorage.getItem(PRESET_KEY); } catch { return null; } };
  document.getElementById('wallpaper-santuario').addEventListener('click', async () => {
    try { await desktopBridge?.resetWallpaper?.(); } catch { /* sem imagem própria guardada */ }
    setPreset('santuario');
    applyWallpaper(presetUrl());
    showToast('Papel de parede: Santuário.');
    recordActivity('Papel de parede', 'Santuário');
  });

  document.getElementById('choose-wallpaper').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { showToast('Use uma imagem PNG, JPEG ou WebP.'); return; }
    try {
      const bytes = await shrinkImage(file);
      setPreset(null);
      if (desktopBridge?.setWallpaper) applyWallpaper((await desktopBridge.setWallpaper(bytes)).url);
      else applyWallpaper(URL.createObjectURL(new Blob([bytes])));
      showToast('Papel de parede atualizado.');
      recordActivity('Papel de parede', 'imagem personalizada');
    } catch (error) { showToast(error.message || 'Não foi possível usar esta imagem.'); }
  });
  resetButton.addEventListener('click', async () => {
    try { await desktopBridge?.resetWallpaper?.(); } catch { /* o padrão volta de qualquer forma */ }
    setPreset(null);
    applyWallpaper(null);
    showToast('Papel de parede padrão restaurado.');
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
    showToast('Arquivo salvo localmente.');
  });

  // A memória eterna do Cortex não tem botão de apagar: só dá para exportar uma cópia (o arquivo vai para onde a pessoa escolher).
  const exportCortex = document.getElementById('export-cortex');
  if (exportCortex && typeof desktopBridge?.cortexExport === 'function') {
    exportCortex.hidden = false;
    exportCortex.addEventListener('click', async () => {
      exportCortex.disabled = true;
      try {
        const result = await desktopBridge.cortexExport();
        if (result?.ok) showToast('Cópia da memória do Cortex salva.');
        else if (!result?.cancelled) showToast(result?.reason || 'Não consegui exportar a memória agora.');
      } catch (error) { showToast(error.message || 'Não consegui exportar a memória agora.'); }
      exportCortex.disabled = false;
    });
  }

  document.getElementById('erase-learning').addEventListener('click', async () => {
    const confirmed = await Nexo.confirm({
      title: 'Apagar o aprendizado e o histórico?',
      body: 'O Nexo esquece a sua rotina, as lentidões registradas, os programas identificados, o histórico de 7 dias, as cópias locais das sessões de observação e do laboratório e as suas avaliações. Ele volta a aprender do zero. O Diário de alterações é mantido, porque é o que permite reverter. A memória do Cortex também fica, com o resumo das sessões, o que o laboratório aprendeu e as manutenções: ela é eterna, só vive neste PC e não tem botão de apagar (dá para exportar uma cópia). Por isso o laboratório continua sabendo o que aprendeu, e a sala dele volta a mostrar isso quando é aberta.',
      confirmLabel: 'Apagar', tone: 'danger'
    });
    if (!confirmed) return;
    Nexo.store.eraseLearning();
    showToast('Aprendizado e histórico apagados.');
    recordActivity('Dados locais', 'aprendizado apagado');
    refreshInfo();
  });

  document.getElementById('open-privacy').addEventListener('click', () => desktopBridge?.openLink?.('privacy'));
  $$('[data-link]').forEach((button) => button.addEventListener('click', () => desktopBridge?.openLink?.(button.dataset.link)));

  document.getElementById('uninstall-app').addEventListener('click', async () => {
    const confirmed = await Nexo.confirm({
      title: 'Desinstalar o Nexo completamente?',
      body: 'O Nexo vai fechar e abrir o desinstalador do Windows. Siga as etapas na janela que aparecer; se cancelar, o programa continuará instalado.',
      items: ['O programa e todos os arquivos da instalação.', 'Seus dados e preferências: histórico, aprendizado, sessões, capas de jogos, conta, papel de parede.', 'Atalhos, entradas do Registro (inclusive iniciar com o Windows) e o cache de atualizações.', 'Planos de energia criados pelo laboratório (o Windows volta ao Equilibrado se um deles estiver ativo).', 'O serviço de sensores e o driver PawnIO, se foi o Nexo que instalou (o Windows pede permissão para remover).', 'Rastros que o Windows guarda sobre o Nexo (MuiCache, UserAssist e Recentes).', 'Nada além disso: outros programas, arquivos pessoais e pontos de restauração do Windows não são tocados.', 'Se você usa a sincronização, as cópias no servidor do Nexo ficam lá: para apagar, use antes “Apagar meus dados do servidor”, na seção Conta, no topo dos Ajustes.'],
      confirmLabel: 'Desinstalar', tone: 'danger'
    });
    if (!confirmed) return;
    // O grupo "Performance Log Users" é uma permissão do Windows; tirar exige UAC, então perguntamos antes.
    const granted = Nexo.journal.list().some((entry) => entry.actionId === 'perf-log-users' && entry.status === 'applied');
    if (granted && await Nexo.confirm({ title: 'Tirar também a liberação do FPS?', body: 'O Nexo colocou o seu usuário no grupo “Performance Log Users”. Para não deixar rastro, dá para tirar agora (o Windows pede permissão).', confirmLabel: 'Tirar do grupo', cancelLabel: 'Manter' })) await Nexo.revokeFpsAccess?.();
    try { await desktopBridge.uninstallApp(); }
    catch (error) { showToast(error.message || 'Não foi possível iniciar a desinstalação.'); }
  });

  /** Mostra a versão, o tamanho dos dados e a pasta do app em Ajustes. */
  async function refreshInfo() {
    if (!desktopBridge?.getAppInfo) { setText('about-version', 'desenvolvimento'); return; }
    try {
      const info = await desktopBridge.getAppInfo();
      setText('about-version', info.version);
      setText('updates-current-version', info.version);
      setText('data-size', formatBytes(info.userDataBytes));
      setText('data-path', info.userDataPath);
      document.getElementById('uninstall-app').disabled = !info.packaged;
      document.getElementById('uninstall-app').title = info.packaged ? '' : 'Disponível na versão instalada';
    } catch { /* informações opcionais */ }
  }

  Nexo.initSettings = async function initSettings() {
    Nexo.setEffects(localStorage.getItem(Nexo.keys.effects) === 'lite' ? 'lite' : 'full');
    Nexo.setLiveRate(Nexo.liveRate, { save: false });
    let custom = null;
    try { custom = (await desktopBridge?.getWallpaper?.())?.url || null; } catch { custom = null; }
    applyWallpaper(custom || (preset() === 'santuario' ? presetUrl() : null));

    refreshInfo();
  };
  Nexo.on('view', (view) => { if (view === 'settings') refreshInfo(); });
})();
