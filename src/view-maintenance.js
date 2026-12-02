/* Saúde (sala do Cortex, a antiga Manutenção): otimização de unidades e verificação de arquivos do sistema (SFC). */
(function () {
  const select = document.getElementById('drive-select');
  const optimizeButton = document.getElementById('drive-optimize');
  const repairButton = document.getElementById('run-repair');

  const BUS = { NVMe: 'SSD NVMe', SATA: 'SATA', USB: 'Disco USB', RAID: 'RAID', SAS: 'SAS' };
  function driveKind(drive) {
    const media = drive.media === 'SSD' ? 'SSD' : drive.media === 'HDD' ? 'HD' : '';
    if (drive.bus === 'NVMe') return 'SSD NVMe';
    if (drive.bus === 'SATA') return media ? `${media} SATA` : 'Disco SATA';
    return BUS[drive.bus] || (media ? media : 'Unidade local');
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
      setText('drive-type', 'Unidade local'); setText('drive-model', 'Nenhuma unidade disponível');
      setText('drive-temp', 'Não medida'); setText('drive-format', '--'); setText('drive-state', 'Indisponível');
      setText('drive-used-capacity', '--'); setText('drive-total-capacity', '--');
      setText('drive-used-label', '-- usados'); setText('drive-free-label', '-- livres');
      bar.style.width = '0%'; optimizeButton.disabled = true;
      return;
    }
    setText('drive-type', driveKind(drive)); setText('drive-model', drive.model ? `${drive.name} · ${drive.model}` : drive.name || `Disco ${drive.driveLetter}:`);
    const temp = driveTemperature(drive);
    setText('drive-temp', Number.isFinite(temp) ? `${Math.round(temp)} °C` : 'Sem sensor deste disco'); setText('drive-format', drive.fileSystem || '--');
    setText('drive-state', drive.usedPercent >= 95 ? 'Pouco espaço livre' : 'Leitura concluída');
    setText('drive-used-capacity', formatBytes(drive.usedBytes)); setText('drive-total-capacity', formatBytes(drive.sizeBytes));
    setText('drive-used-label', `${formatBytes(drive.usedBytes)} usados`); setText('drive-free-label', `${formatBytes(drive.freeBytes)} livres`);
    setText('drive-operation-title', 'Otimização do Windows');
    setText('drive-operation-description', 'O Windows seleciona a operação adequada para o tipo de unidade.');
    setText('drive-method', 'Automática');
    bar.style.width = `${drive.usedPercent}%`;
    optimizeButton.disabled = false;
  }

  function syncOptions() {
    const drives = Nexo.state.snapshot?.drives || [];
    const signature = drives.map((drive) => drive.driveLetter).join(',');
    if (select.dataset.signature !== signature) {
      const previous = select.value || Nexo.state.snapshot?.primaryDrive?.driveLetter;
      const option = (drive) => {
        const label = drive.name || `${drive.driveLetter}: Disco local`;
        return `<option value="${escapeHtml(drive.driveLetter)}">${escapeHtml(label)}</option>`;
      };
      select.innerHTML = drives.length ? drives.map(option).join('') : '<option value="">Nenhuma unidade</option>';
      if (drives.some((drive) => drive.driveLetter === previous)) select.value = previous;
      select.dataset.signature = signature;
    }
    hydrate();
  }

  /** Otimiza a unidade escolhida (TRIM em SSD, desfragmentação em HD) com a ferramenta do sistema e registra no Diário. */
  async function optimizeDrive() {
    const drive = selectedDrive();
    if (!drive || !desktopBridge?.optimizeDrive) return;
    const confirmed = await Nexo.confirm({
      title: `Otimizar a unidade ${drive.driveLetter}:?`,
      body: 'O Windows vai usar a ferramenta nativa de otimização (TRIM em SSD, desfragmentação em HD).',
      items: ['O Windows pode pedir permissão de administrador.', 'Você pode continuar usando o computador durante o processo.'],
      confirmLabel: 'Otimizar'
    });
    if (!confirmed) return;
    setButtonBusy(optimizeButton, true, 'Otimizando…');
    setAppStatus(`Otimizando ${drive.driveLetter}:`);
    try {
      await desktopBridge.optimizeDrive(drive.driveLetter);
      showToast(`O Windows concluiu a otimização de ${drive.driveLetter}:.`);
      recordActivity('Otimização de unidade', `${drive.driveLetter}:`);
      Nexo.journal.record({ actionId: 'drive-optimize', title: `Otimizar a unidade ${drive.driveLetter}:`, risk: 'baixo', reversible: false, detail: 'concluída pelo Windows' });
      Nexo.emit('journal');
    } catch (error) {
      showToast(error.message || 'Não foi possível otimizar a unidade.');
    } finally {
      setButtonBusy(optimizeButton, false);
      setAppStatus('Monitoramento ativo');
      optimizeButton.disabled = !selectedDrive();
    }
  }

  /** Roda a verificação dos arquivos do sistema (SFC) depois da confirmação e registra o resultado. */
  async function runRepair() {
    if (!desktopBridge?.repairSystemFiles) { showToast('A verificação SFC está disponível no aplicativo desktop.'); return; }
    const confirmed = await Nexo.confirm({
      title: 'Verificar os arquivos do Windows?',
      body: 'O Windows executará sfc /scannow para conferir os arquivos protegidos do sistema.',
      items: ['Pode levar vários minutos.', 'O Windows pode pedir permissão de administrador.'],
      confirmLabel: 'Verificar'
    });
    if (!confirmed) return;
    setButtonBusy(repairButton, true, 'Verificando…');
    setText('repair-status', 'Verificação em andamento');
    setAppStatus('Verificando arquivos do Windows');
    try {
      const result = await desktopBridge.repairSystemFiles();
      const clean = !result?.code;
      setText('repair-status', clean ? 'Verificação concluída' : 'Concluída com avisos');
      showToast(clean ? 'O Windows concluiu a verificação SFC sem problemas.' : 'O Windows terminou a verificação e encontrou algo. O detalhe fica em C:\\Windows\\Logs\\CBS\\CBS.log; rodar de novo depois de reiniciar costuma resolver o que ficou pendente.');
      recordActivity('Verificação SFC', clean ? 'concluída' : `concluída com avisos (código ${result.code})`);
      Nexo.journal.record({ actionId: 'sfc-scan', title: 'Verificar arquivos do sistema (SFC)', risk: 'baixo', reversible: false, detail: clean ? 'concluída pelo Windows' : `concluída pelo Windows com avisos (código ${result.code})` });
      Nexo.emit('journal');
    } catch (error) {
      setText('repair-status', 'Não concluída');
      showToast(error.message || 'O Windows não concluiu a verificação.');
    } finally {
      setButtonBusy(repairButton, false);
      setAppStatus('Monitoramento ativo');
    }
  }

  select.addEventListener('change', hydrate);
  optimizeButton.addEventListener('click', optimizeDrive);
  repairButton.addEventListener('click', runRepair);
  optimizeButton.disabled = true;
  Nexo.on('snapshot', syncOptions);
  // A temperatura do disco chega pelos sensores (a cada poucos segundos): atualiza só esse campo.
  Nexo.on?.('sensors', () => { if (Nexo.inSala?.('saude')) hydrate(); });
})();
