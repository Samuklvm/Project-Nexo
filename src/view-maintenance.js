/* Saúde (sala do Cortex, a antiga Manutenção): otimização de unidades e verificação de arquivos do sistema (SFC). */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const select = document.getElementById('drive-select');
  const optimizeButton = document.getElementById('drive-optimize');
  const repairButton = document.getElementById('run-repair');

  const BUS = { get NVMe() { return t('cortex.saude.ssdNvme'); }, SATA: 'SATA', get USB() { return t('cortex.saude.discoUsb'); }, RAID: 'RAID', SAS: 'SAS' };
  function driveKind(drive) {
    const media = drive.media === 'SSD' ? 'SSD' : drive.media === 'HDD' ? 'HD' : '';
    if (drive.bus === 'NVMe') return t('cortex.saude.ssdNvme');
    if (drive.bus === 'SATA') return media ? `${media} SATA` : t('cortex.saude.discoSata');
    return BUS[drive.bus] || (media ? media : t('cortex.saude.unidadeLocal'));
  }
  const norm = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  /** Temperatura do disco físico desta letra, pelo serviço de sensores (só leituras, nunca os limites do fabricante). */
  function driveTemperature(drive) {
    if (!drive.model) return null;
    const device = (Nexo.state.sensors?.devices || []).find((item) => /storage/i.test(String(item.type)) && norm(item.name) && (norm(item.name).includes(norm(drive.model)) || norm(drive.model).includes(norm(item.name))));
    const sensors = (device?.sensors || []).filter((sensor) => sensor.type === 'Temperature' && Number.isFinite(sensor.value) && sensor.value > 0 && sensor.value < 120 && !/warning|critical|limit|threshold|shutdown|t\s*j\s*max/i.test(String(sensor.name)));
    const preferred = sensors.find((sensor) => /composite/i.test(sensor.name)) || sensors[0];
    return preferred ? preferred.value : null;
  }
  const selectedDrive = () => Nexo.state.snapshot?.drives?.find((drive) => drive.driveLetter === select.value) || null;

  /** Preenche o cartão da unidade escolhida (tipo, modelo, temperatura, sistema de arquivos, espaço). */
  function hydrate() {
    const drive = selectedDrive();
    const bar = document.getElementById('drive-capacity-bar');
    if (!drive) {
      setText('drive-type', t('cortex.saude.unidadeLocal')); setText('drive-model', t('cortex.saude.nenhumaUnidadeDisponivel'));
      setText('drive-temp', t('cortex.saude.naoMedida')); setText('drive-format', '--'); setText('drive-state', t('cortex.saude.indisponivel'));
      setText('drive-used-capacity', '--'); setText('drive-total-capacity', '--');
      setText('drive-used-label', t('cortex.saude.usados2', { usedBytes: '--' })); setText('drive-free-label', t('cortex.saude.livres2', { freeBytes: '--' }));
      bar.style.width = '0%'; optimizeButton.disabled = true;
      return;
    }
    setText('drive-type', driveKind(drive)); setText('drive-model', drive.model ? `${drive.name} · ${drive.model}` : drive.name || t('cortex.saude.discoLetra', { letra: drive.driveLetter }));
    const temp = driveTemperature(drive);
    setText('drive-temp', Number.isFinite(temp) ? `${Math.round(temp)} °C` : t('cortex.saude.semSensorDesteDisco')); setText('drive-format', drive.fileSystem || '--');
    setText('drive-state', drive.usedPercent >= 95 ? t('cortex.saude.poucoEspacoLivre') : t('cortex.saude.leituraConcluida'));
    setText('drive-used-capacity', formatBytes(drive.usedBytes)); setText('drive-total-capacity', formatBytes(drive.sizeBytes));
    setText('drive-used-label', t('cortex.saude.usados2', { usedBytes: formatBytes(drive.usedBytes) })); setText('drive-free-label', t('cortex.saude.livres2', { freeBytes: formatBytes(drive.freeBytes) }));
    setText('drive-operation-title', t('cortex.saude.otimizacaoWindows'));
    setText('drive-operation-description', t('cortex.saude.windowsSelecionaOperacaoAdequada'));
    setText('drive-method', t('cortex.saude.automatica'));
    bar.style.width = `${drive.usedPercent}%`;
    optimizeButton.disabled = false;
  }

  function syncOptions() {
    const drives = Nexo.state.snapshot?.drives || [];
    const signature = drives.map((drive) => drive.driveLetter).join(',');
    if (select.dataset.signature !== signature) {
      const previous = select.value || Nexo.state.snapshot?.primaryDrive?.driveLetter;
      const option = (drive) => {
        const label = drive.name || t('cortex.saude.discoLocal', { letra: drive.driveLetter });
        return `<option value="${escapeHtml(drive.driveLetter)}">${escapeHtml(label)}</option>`;
      };
      select.innerHTML = drives.length ? drives.map(option).join('') : '<option value="">' + t('cortex.saude.nenhumaUnidade') + '</option>';
      if (drives.some((drive) => drive.driveLetter === previous)) select.value = previous;
      select.dataset.signature = signature;
    }
    hydrate();
  }

  /**
   * Otimiza a unidade escolhida (TRIM em SSD, desfragmentação em HD) com a ferramenta do sistema e registra no Diário.
   * Com `letter`, essa unidade (o cartão do Cortex); com skipConfirm, o cartão já foi a confirmação.
   */
  async function optimizeDrive(letter = null, { skipConfirm = false } = {}) {
    const drive = (letter && Nexo.state.snapshot?.drives?.find((item) => item.driveLetter === letter)) || (letter ? { driveLetter: letter } : selectedDrive());
    if (!drive || !desktopBridge?.optimizeDrive) return;
    const confirmed = skipConfirm || await Nexo.confirm({
      title: t('cortex.saude.otimizarPergunta', { letra: drive.driveLetter }),
      body: t('cortex.saude.windowsVaiUsarFerramenta'),
      items: [t('cortex.saude.windowsPodePedirPermissao'), t('cortex.saude.vocePodeContinuarUsando')],
      confirmLabel: t('cortex.saude.otimizar')
    });
    if (!confirmed) return;
    setButtonBusy(optimizeButton, true, t('cortex.saude.otimizando'));
    setAppStatus(t('cortex.saude.otimizandoLetra', { letra: drive.driveLetter }));
    try {
      await desktopBridge.optimizeDrive(drive.driveLetter);
      showToast(t('cortex.saude.otimizou', { letra: drive.driveLetter }));
      recordActivity('otimizacao-de-unidade', `${drive.driveLetter}:`);
      Nexo.journal.record({ actionId: 'drive-optimize', title: t('cortex.saude.otimizarUnidade3', { driveLetter: drive.driveLetter }), risk: 'baixo', reversible: false, detail: t('cortex.saude.concluidaPeloWindows') });
      void renderHealth();
      Nexo.emit('journal');
    } catch (error) {
      showToast(error.message || t('cortex.saude.naoFoiPossivelOtimizar'));
    } finally {
      setButtonBusy(optimizeButton, false);
      setAppStatus(t('cortex.saude.monitoramentoAtivo'));
      optimizeButton.disabled = !selectedDrive();
    }
  }

  /** Roda a verificação dos arquivos do sistema (SFC) depois da confirmação (ou do cartão do Cortex) e registra o resultado. */
  async function runRepair({ skipConfirm = false } = {}) {
    if (!desktopBridge?.repairSystemFiles) { showToast(t('cortex.saude.verificacaoSfcDisponivelAplicativo')); return; }
    const confirmed = skipConfirm || await Nexo.confirm({
      title: t('cortex.saude.verificarArquivosWindows'),
      body: t('cortex.saude.windowsExecutaraSfcScannow'),
      items: [t('cortex.saude.podeLevarVariosMinutos'), t('cortex.saude.windowsPodePedirPermissao')],
      confirmLabel: t('cortex.saude.verificar')
    });
    if (!confirmed) return;
    setButtonBusy(repairButton, true, t('cortex.saude.verificando'));
    setText('repair-status', t('cortex.saude.verificacaoAndamento'));
    setAppStatus(t('cortex.saude.verificandoArquivosWindows'));
    try {
      const result = await desktopBridge.repairSystemFiles();
      const clean = !result?.code;
      setText('repair-status', clean ? t('cortex.saude.verificacaoConcluida') : t('cortex.saude.concluidaAvisos'));
      showToast(clean ? t('cortex.saude.windowsConcluiuVerificacaoSfc') : t('cortex.saude.sfcAchou', { arquivo: 'C:\\Windows\\Logs\\CBS\\CBS.log' }));
      recordActivity('verificacao-sfc', clean ? t('cortex.saude.regConcluida') : t('cortex.saude.regAvisos', { codigo: result.code }));
      Nexo.journal.record({ actionId: 'sfc-scan', title: t('cortex.saude.verificarArquivosSistemaSfc'), risk: 'baixo', reversible: false, detail: clean ? t('cortex.saude.concluidaPeloWindows') : t('cortex.saude.regAvisos', { codigo: result.code }) });
      void renderHealth();
      Nexo.emit('journal');
    } catch (error) {
      setText('repair-status', t('cortex.saude.naoConcluida'));
      showToast(error.message || t('cortex.saude.windowsNaoConcluiuVerificacao'));
    } finally {
      setButtonBusy(repairButton, false);
      setAppStatus(t('cortex.saude.monitoramentoAtivo'));
    }
  }

  /* ---------- O que o Cortex cuidou (memória eterna) e quando volta a olhar ---------- */
  const HEALTH_TITLE = { get 'otimizar-unidade'() { return t('cortex.saude.otimizarUnidade'); }, get sfc() { return t('cortex.saude.verificarArquivosSistema'); } };
  const day = (at) => window.NexoI18n.fmtDate(at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const unit = (target) => (target ? ` ${target}${/^[A-Z]$/.test(String(target)) ? ':' : ''}` : '');
  const MODE_NOTE = {
    get observar() { return t('cortex.saude.modoSoObservarCortex'); },
    get pedir() { return t('cortex.saude.modoPedirAntesTestar'); },
    get sozinho() { return t('cortex.saude.modoTestarSozinhoCortex'); }
  };
  async function renderHealth() {
    const host = document.getElementById('cx-health');
    if (!host || !desktopBridge?.cortexHealth) return;
    let view = null;
    try { view = await desktopBridge.cortexHealth(); } catch { view = null; }
    if (!view) { host.hidden = true; return; }
    host.hidden = false;
    const item = (h) => `<li class="cx-health-item" data-ok="${h.ok !== false || h.cortada || h.status === 'cancelamento-pedido' ? 'true' : 'false'}"><small>${escapeHtml(h.origem === 'cortex' ? t('cortex.saude.cortexFez') : t('cortex.saude.voceFez'))} · ${escapeHtml(day(h.at))}</small>
      <strong>${escapeHtml(`${HEALTH_TITLE[h.skill] || t('cortex.saude.manutencao')}${unit(h.target)}`)}</strong><p>${escapeHtml(h.status === 'cancelamento-pedido' ? t('cortex.saude.cortadaPedido') : h.cortada ? t('cortex.saude.cortada') : h.declined ? t('cortex.saude.recusada') : h.ok ? (h.resumo || t('cortex.saude.concluidaP')) : (h.resumo || t('cortex.saude.naoConcluidaP')))}</p></li>`;
    const next = (n) => `<li class="cx-health-item"><small>${escapeHtml(n.due ? t('cortex.saude.hora') : t('cortex.saude.aPartir', { data: day(n.at) }))}</small><strong>${escapeHtml(`${HEALTH_TITLE[n.skill] || t('cortex.saude.manutencao')}${unit(n.target)}`)}</strong><p>${escapeHtml(n.why ? `${n.why.charAt(0).toUpperCase()}${n.why.slice(1)}.` : t('cortex.saude.aindaNaoHora'))}</p></li>`;
    const admin = view.needsAdmin ? t('cortex.saude.comoEstasFerramentasPedem') : '';
    host.innerHTML = `<header class="section-head"><div><h2 id="cx-health-t">${t('cortex.saude.did')}</h2><p>${escapeHtml((MODE_NOTE[view.permission] || '') + admin)}</p></div></header>
      <details class="aj-more"><summary>${t('cortex.saude.when')}</summary><p class="muted">${t('cortex.saude.whenText')}</p></details>
      ${view.items.length ? `<ul class="cx-health-list">${view.items.map(item).join('')}</ul>` : `<p class="cx-empty">${t('cortex.saude.nadaGuardadoAindaCada')}</p>`}
      ${view.next.length ? `<h4 class="cx-health-next">${t('cortex.saude.volta')}</h4><ul class="cx-health-list">${view.next.map(next).join('')}</ul>` : ''}`;
  }

  select.addEventListener('change', hydrate);
  optimizeButton.addEventListener('click', () => optimizeDrive());
  repairButton.addEventListener('click', () => runRepair());
  optimizeButton.disabled = true;
  // O cartão do Cortex (manutenção que pede administrador) roda pelos mesmos caminhos dos botões.
  Nexo.health = { runSfc: (opts) => runRepair(opts), optimizeDrive: (letter, opts) => optimizeDrive(letter, opts) };
  Nexo.on('sala', (part) => { if (part === 'saude') void renderHealth(); });
  Nexo.on('cortex-saude', () => { if (Nexo.inSala?.('saude')) void renderHealth(); });
  Nexo.on('snapshot', syncOptions);
  // A temperatura do disco chega pelos sensores (a cada poucos segundos): atualiza só esse campo.
  Nexo.on?.('sensors', () => { if (Nexo.inSala?.('saude')) hydrate(); });
})();
