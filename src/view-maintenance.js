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

  /**
   * Otimiza a unidade escolhida (TRIM em SSD, desfragmentação em HD) com a ferramenta do sistema e registra no Diário.
   * Com `letter`, essa unidade (o cartão do Cortex); com skipConfirm, o cartão já foi a confirmação.
   */
  async function optimizeDrive(letter = null, { skipConfirm = false } = {}) {
    const drive = (letter && Nexo.state.snapshot?.drives?.find((item) => item.driveLetter === letter)) || (letter ? { driveLetter: letter } : selectedDrive());
    if (!drive || !desktopBridge?.optimizeDrive) return;
    const confirmed = skipConfirm || await Nexo.confirm({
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
      renderHealth();
      Nexo.emit('journal');
    } catch (error) {
      showToast(error.message || 'Não foi possível otimizar a unidade.');
    } finally {
      setButtonBusy(optimizeButton, false);
      setAppStatus('Monitoramento ativo');
      optimizeButton.disabled = !selectedDrive();
    }
  }

  /** Roda a verificação dos arquivos do sistema (SFC) depois da confirmação (ou do cartão do Cortex) e registra o resultado. */
  async function runRepair({ skipConfirm = false } = {}) {
    if (!desktopBridge?.repairSystemFiles) { showToast('A verificação SFC está disponível no aplicativo desktop.'); return; }
    const confirmed = skipConfirm || await Nexo.confirm({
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
      renderHealth();
      Nexo.emit('journal');
    } catch (error) {
      setText('repair-status', 'Não concluída');
      showToast(error.message || 'O Windows não concluiu a verificação.');
    } finally {
      setButtonBusy(repairButton, false);
      setAppStatus('Monitoramento ativo');
    }
  }

  /* ---------- O que o Cortex cuidou (memória eterna) e quando volta a olhar ---------- */
  const HEALTH_TITLE = { 'otimizar-unidade': 'Otimizar a unidade', sfc: 'Verificar os arquivos do sistema' };
  const day = (at) => new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const unit = (target) => (target ? ` ${target}${/^[A-Z]$/.test(String(target)) ? ':' : ''}` : '');
  const MODE_NOTE = {
    observar: 'No modo "Só observar", o Cortex não roda nem pede manutenção: só guarda o que você faz aqui.',
    pedir: 'No modo "Pedir antes de testar", o Cortex pede num cartão antes de cada manutenção.',
    sozinho: 'No modo "Testar sozinho", o Cortex faz com o PC parado, sem jogo, na tomada e sem calor, e para na hora se você voltar.'
  };
  async function renderHealth() {
    const host = document.getElementById('cx-health');
    if (!host || !desktopBridge?.cortexHealth) return;
    let view = null;
    try { view = await desktopBridge.cortexHealth(); } catch { view = null; }
    if (!view) { host.hidden = true; return; }
    host.hidden = false;
    const item = (h) => `<li class="cx-health-item" data-ok="${h.ok !== false || h.cortada || h.status === 'cancelamento-pedido' ? 'true' : 'false'}"><small>${escapeHtml(h.origem === 'cortex' ? 'O Cortex fez' : 'Você fez')} · ${escapeHtml(day(h.at))}</small>
      <strong>${escapeHtml(`${HEALTH_TITLE[h.skill] || 'Manutenção'}${unit(h.target)}`)}</strong><p>${escapeHtml(h.status === 'cancelamento-pedido' ? 'Cortada no meio: o Nexo pediu para o Windows parar, e ele pode ter levado alguns minutos para encerrar.' : h.cortada ? 'Cortada no meio: fica para outro dia.' : h.declined ? 'A permissão do Windows foi recusada; nada mudou.' : h.ok ? (h.resumo || 'Concluída.') : (h.resumo || 'Não concluída.'))}</p></li>`;
    const next = (n) => `<li class="cx-health-item"><small>${escapeHtml(n.due ? 'Na hora' : `A partir de ${day(n.at)}`)}</small><strong>${escapeHtml(`${HEALTH_TITLE[n.skill] || 'Manutenção'}${unit(n.target)}`)}</strong><p>${escapeHtml(n.why ? `${n.why.charAt(0).toUpperCase()}${n.why.slice(1)}.` : 'Ainda não está na hora.')}</p></li>`;
    const admin = view.needsAdmin ? ' Como estas ferramentas pedem permissão de administrador, o Cortex nunca as roda sozinho: ele pede num cartão, e você faz com um clique (o Windows pergunta).' : '';
    host.innerHTML = `<header class="cx-head"><h3 id="cx-health-t">O que o Cortex cuidou</h3></header>
      <p class="cx-flavor">${escapeHtml((MODE_NOTE[view.permission] || '') + admin)} Otimizar uma unidade, no máximo uma vez por semana e só se o Windows não fez; conferir os arquivos do sistema, no máximo uma vez por mês, ou uma vez por semana se a verificação completa vir sinal. Se a permissão do Windows for recusada, ele espera 7 dias na unidade e 30 dias no SFC; se a tarefa for cortada no meio, espera 3 dias. Ele só começa sozinho com o PC parado há pelo menos 20 minutos.</p>
      ${view.items.length ? `<ul class="cx-health-list">${view.items.map(item).join('')}</ul>` : '<p class="cx-empty">Nada guardado ainda: cada manutenção (sua ou do Cortex) fica aqui e na memória dele para sempre.</p>'}
      ${view.next.length ? `<h4 class="cx-health-next">Quando o Cortex volta a olhar</h4><ul class="cx-health-list">${view.next.map(next).join('')}</ul>` : ''}`;
  }

  select.addEventListener('change', hydrate);
  optimizeButton.addEventListener('click', () => optimizeDrive());
  repairButton.addEventListener('click', () => runRepair());
  optimizeButton.disabled = true;
  // O cartão do Cortex (manutenção que pede administrador) roda pelos mesmos caminhos dos botões.
  Nexo.health = { runSfc: (opts) => runRepair(opts), optimizeDrive: (letter, opts) => optimizeDrive(letter, opts) };
  Nexo.on('sala', (part) => { if (part === 'saude') renderHealth(); });
  Nexo.on('cortex-saude', () => { if (Nexo.inSala?.('saude')) renderHealth(); });
  Nexo.on('snapshot', syncOptions);
  // A temperatura do disco chega pelos sensores (a cada poucos segundos): atualiza só esse campo.
  Nexo.on?.('sensors', () => { if (Nexo.inSala?.('saude')) hydrate(); });
})();
