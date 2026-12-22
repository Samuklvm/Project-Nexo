/* Hardware: explorador de sensores (somente leitura, dados locais). */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const sensorRefreshButton = document.getElementById('sensor-refresh');
  const sensorExportButton = document.getElementById('sensor-export');
  const sensorDeviceList = document.getElementById('sensor-device-list');
  const sensorCategoryFilters = document.getElementById('sensor-category-filters');
  const sensorSearchInput = document.getElementById('sensor-search');
  const sensorAdvancedToggle = document.getElementById('sensor-advanced');
  let selectedSensorCategory = 'all';
  let sensorRefreshInProgress = false;

  const sensorTypeLabels = porIdioma(() => ({
    Motherboard: t('hardware.placaMae'), SuperIO: t('hardware.controladorPlacaMae'), Cpu: t('hardware.tipo.processador'), Memory: t('hardware.memoria'),
    GpuNvidia: t('hardware.gpuNvidia'), GpuAmd: t('hardware.gpuAmd'), GpuIntel: t('hardware.gpuIntel'), Storage: t('hardware.tipo.armazenamento'),
    Network: t('hardware.tipo.rede'), Cooler: t('hardware.refrigeracao'), EmbeddedController: t('hardware.controladorEmbarcado'), Psu: t('hardware.tipo.fonte'),
    Battery: t('hardware.tipo.bateria'), PowerMonitor: t('hardware.medidorEnergia')
  }));
  /** Sensor que é um limite configurado (aviso/crítico), não uma leitura: nunca entra em "maior temperatura". */
  const isLimit = (sensor) => sensor.type === 'Temperature' && /warning|critical|limit|threshold|shutdown|t\s*j\s*max/i.test(String(sensor.name || ''));
  const sensorMetricLabels = porIdioma(() => ({
    Voltage: t('hardware.tensao'), Current: t('hardware.tipo.corrente'), Power: t('hardware.potencia'), Clock: t('hardware.tipo.clock'), Temperature: t('hardware.tipo.temperatura'),
    Load: t('hardware.tipo.uso'), Frequency: t('hardware.frequencia'), Fan: t('hardware.tipo.ventoinha'), Flow: t('hardware.tipo.fluxo'), Control: t('hardware.tipo.controle'), Level: t('hardware.nivel'),
    Factor: t('hardware.tipo.fator'), Data: t('hardware.tipo.dados'), SmallData: t('hardware.tipo.dados'), Throughput: t('hardware.transferencia'), TimeSpan: t('hardware.tipo.tempo'), Timing: t('hardware.latencia'),
    Energy: t('hardware.tipo.energia'), Noise: t('hardware.ruido'), Conductivity: t('hardware.tipo.condutividade'), Humidity: t('hardware.tipo.umidade')
  }));

  /*
   * Unidade pelo tipo do sensor: no LibreHardwareMonitor "Data" vem em GB e "SmallData" em MB. O serviço antigo
   * mandava "B" para Data e nada para SmallData, e a memória aparecia como "12 B" em vez de 12 GB.
   */
  const unitOf = (sensor) => (sensor.type === 'Data' ? 'GB' : sensor.type === 'SmallData' ? 'MB' : sensor.unit || '');
  Nexo.sensorUnit = unitOf;

  /** Formata a leitura de um sensor com a unidade e as casas certas ("8,3 %", "1,215 V", "4,2 GB/s"). */
  function formatSensorValue(value, unit = '') {
    if (!Number.isFinite(value)) return '—';
    if (unit === 'GB') return formatBytes(value * 1024 ** 3);
    if (unit === 'MB') return formatBytes(value * 1024 ** 2);
    // Porcentagem e temperatura com uma casa no máximo ("8,3 %", não "8,28 %"); tensões e afins precisam de mais.
    const coarse = unit === '%' || unit === '°C';
    const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 || coarse ? 1 : 2;
    const formatted = window.NexoI18n.fmtNumber(value, { maximumFractionDigits: digits });
    if (unit === 'B') return formatBytes(value);
    if (unit === 'B/s') return `${formatBytes(value)}/s`;
    return unit ? `${formatted} ${unit}` : formatted;
  }

  /** Monta a lista de componentes e sensores (com busca e "avançados"); se a estrutura não mudou, só troca os números. */
  function renderSensorExplorer() {
    if (!Nexo.state.sensors || !sensorDeviceList) return;
    const snapshot = Nexo.state.sensors;
    // Filtros virtuais de rede (WFP, QoS, LightWeight Filter…) repetem o mesmo adaptador várias vezes: ficam de fora.
    const VIRTUAL_NET = /-WFP |-WFP$|LightWeight Filter|QoS Packet Scheduler|WiFi Filter Driver|Native MAC Layer|WAN Miniport|Kernel Debug|Virtual WiFi Filter/i;
    const devices = (Array.isArray(snapshot.devices) ? snapshot.devices : []).filter((device) => !(device.type === 'Network' && VIRTUAL_NET.test(String(device.name))));
    const query = (sensorSearchInput?.value || '').trim().toLocaleLowerCase();
    const includeAdvanced = Boolean(sensorAdvancedToggle?.checked);
    const total = devices.reduce((sum, device) => sum + (device.sensors?.length || 0), 0);
    // Sem nenhuma leitura, busca, filtros e "Exportar" só ocupariam espaço.
    const tools = document.getElementById('sensor-tools');
    if (tools) tools.hidden = !total;
    if (sensorExportButton) sensorExportButton.disabled = !total;
    const categories = [...new Set(devices.map((device) => device.type))];
    const filterLabels = ['all', ...categories];
    const filterKey = `${filterLabels.join('|')}#${selectedSensorCategory}`;
    if (sensorCategoryFilters && sensorCategoryFilters.dataset.key !== filterKey) {
      sensorCategoryFilters.dataset.key = filterKey;
      sensorCategoryFilters.innerHTML = filterLabels.map((category) => {
        const label = category === 'all' ? t('hardware.filtroTudo') : (sensorTypeLabels[category] || category);
        const active = selectedSensorCategory === category;
        return `<button type="button" data-sensor-category="${escapeHtml(category)}" aria-pressed="${active}">${escapeHtml(label)}</button>`;
      }).join('');
    }

    const visibleDevices = devices.map((device) => ({
      ...device,
      visibleSensors: (Array.isArray(device.sensors) ? device.sensors : []).filter((sensor) => {
        if (!includeAdvanced && sensor.advanced) return false;
        if (selectedSensorCategory !== 'all' && device.type !== selectedSensorCategory) return false;
        const terms = `${device.name} ${device.path} ${sensor.name} ${sensor.type} ${sensorMetricLabels[sensor.type] || ''}`.toLocaleLowerCase();
        return !query || terms.includes(query);
      })
    })).filter((device) => {
      if (selectedSensorCategory !== 'all' && device.type !== selectedSensorCategory) return false;
      if (query && !device.visibleSensors.length && !`${device.name} ${device.path}`.toLocaleLowerCase().includes(query)) return false;
      return device.visibleSensors.length > 0 || (!query && (device.sensors || []).length === 0);
    });

    if (snapshot.status !== 'ready') {
      const message = snapshot.issues?.[0]?.message || t('hardware.coletorDetalhadoAindaNao');
      sensorDeviceList.dataset.structure = "";
      sensorDeviceList.innerHTML = `<article class="sheet sensor-empty"><strong>${t('hardware.naoFoiPossivelLer')}</strong><span>${escapeHtml(message)}</span><small>${t('hardware.leiturasBasicasPainelContinuam')}</small></article>`;
      return;
    }
    if (!visibleDevices.length) {
      sensorDeviceList.dataset.structure = "";
      sensorDeviceList.innerHTML = `<article class="sheet sensor-empty"><strong>${devices.length ? t('hardware.nenhumSensorCorrespondeFiltro') : t('hardware.nenhumSensorFoiExposto')}</strong><span>${devices.length ? t('hardware.tenteOutraBusca') : t('hardware.semLeituras')}</span></article>`;
      return;
    }

    const cells = (sensor) => {
      const temp = sensor.type === 'Temperature';
      const noAccess = temp && sensor.value !== null && sensor.value <= 0;
      // 0 °C de mínimo/máximo é "ainda sem leitura" (o coletor começa em zero), não uma temperatura de verdade.
      const extreme = (value) => (value === null || value === undefined || (temp && value <= 0) ? '—' : formatSensorValue(value, unitOf(sensor)));
      // Limites do fabricante (NVMe "Warning/Critical Temperature") são fixos: sem mínimo e máximo.
      if (isLimit(sensor)) return [formatSensorValue(sensor.value, unitOf(sensor)), '—', '—'];
      return [sensor.value === null ? t('hardware.indisponivel') : noAccess ? t('hardware.semAcessoSensor') : formatSensorValue(sensor.value, unitOf(sensor)), extreme(sensor.min), extreme(sensor.max)];
    };
    // Com leituras a cada 2 s, reconstruir centenas de linhas travaria a rolagem: se a estrutura é a mesma,
    // só os números mudam (o resto da tabela, a rolagem e a seleção ficam intactos).
    const sensorKey = (sensor) => `${sensor.name}/${sensor.type}`;
    const deviceKey = (device) => `${device.path}|${device.name}:${device.visibleSensors.map(sensorKey).join(',')}`;
    const structure = visibleDevices.map(deviceKey).join(';');
    if (sensorDeviceList.dataset.structure === structure) {
      const valueCells = sensorDeviceList.querySelectorAll('tr[data-sensor-row]');
      const flat = visibleDevices.flatMap((device) => device.visibleSensors);
      if (valueCells.length === flat.length) {
        flat.forEach((sensor, index) => {
          const [now, min, max] = cells(sensor);
          const row = valueCells[index].children;
          if (row[2].textContent !== now) row[2].textContent = now;
          if (row[3].textContent !== min) row[3].textContent = min;
          if (row[4].textContent !== max) row[4].textContent = max;
        });
        return;
      }
    }
    sensorDeviceList.dataset.structure = structure;
    sensorDeviceList.innerHTML = visibleDevices.map((device) => {
      const sensorRows = device.visibleSensors.map((sensor) => {
        const [state, minimum, maximum] = cells(sensor);
        return `<tr data-sensor-row class="${sensor.advanced ? 'is-advanced' : ''}"><td><span>${escapeHtml(sensor.name)}</span>${sensor.advanced ? `<small>${t('hardware.avancado')}</small>` : ''}</td><td>${escapeHtml(isLimit(sensor) ? t('hardware.limiteFixo') : sensorMetricLabels[sensor.type] || sensor.type)}</td><td class="sensor-current-value${isLimit(sensor) ? ' is-limit' : ''}">${escapeHtml(state)}</td><td>${escapeHtml(minimum)}</td><td>${escapeHtml(maximum)}</td></tr>`;
      }).join('');
      const deviceCategory = sensorTypeLabels[device.type] || device.type;
      const noSensor = !device.visibleSensors.length;
      const table = noSensor ? '<p class="sensor-no-readings">' + t('hardware.hardwareIdentificadoNenhumValor') + '</p>' : `<div class="sensor-table-wrap"><table class="sensor-table"><thead><tr><th>${t('hardware.csvSensor')}</th><th>${t('hardware.metrica')}</th><th>${t('hardware.agora')}</th><th>${t('hardware.min')}</th><th>${t('hardware.max')}</th></tr></thead><tbody>${sensorRows}</tbody></table></div>`;
      return `<article class="sheet sensor-device-card"><header class="sensor-device-heading"><div><h3>${escapeHtml(device.name)}</h3><small>${escapeHtml(deviceCategory)}</small></div><span class="sensor-device-total">${escapeHtml(plural('hardware.leituras', device.visibleSensors.length))}</span></header>${table}</article>`;
    }).join('');
  }

  /** Busca uma leitura nova dos sensores e redesenha a tela de Hardware. */
  async function refreshHardwareSensors({ silent = false } = {}) {
    if (sensorRefreshInProgress) return Nexo.state.sensors;
    // Atualização automática (a cada 2 s): sem piscar o título nem desabilitar o botão; só os números mudam.
    const quiet = silent && Nexo.state.sensors?.status === 'ready';
    if (!desktopBridge?.getHardwareSensors) {
      Nexo.state.sensors = { status: 'unavailable', devices: [], sensorCount: 0, issues: [{ message: t('hardware.abraNexoComputadorAcessar') }] };
      renderSensorExplorer();
      return Nexo.state.sensors;
    }
    sensorRefreshInProgress = true;
    if (!quiet) {
      if (sensorRefreshButton) sensorRefreshButton.disabled = true;
      setText('sensor-status-title', t('hardware.lendoHardwareLocalmente'));
      setText('sensor-status-detail', t('hardware.atualizandoSensoresDisponiveisEssa'));
    }
    try {
      Nexo.state.sensors = await desktopBridge.getHardwareSensors();
      Nexo.state.sensorsAt = Date.now(); // quando chegou: leitura velha não vale como "agora" (store.js)
      const snapshot = Nexo.state.sensors;
      const time = snapshot.collectedAt ? new Date(snapshot.collectedAt) : new Date();
      setText('sensor-updated-at', t('hardware.atualizadoAs', { time: window.NexoI18n.fmtDate(time, { timeStyle: 'medium' }) }));
      if (snapshot.status === 'ready') {
        setText('sensor-status-title', plural('hardware.leiturasDisponiveis', snapshot.sensorCount || 0));
        const deviceCount = (snapshot.devices || []).length;
        const issueCount = (snapshot.issues || []).length;
        const issues = issueCount ? ` · ${plural('hardware.semResposta', issueCount)}` : '';
        setText('sensor-status-detail', `${plural('hardware.componentes', deviceCount)}${issues}.`);
      } else {
        setText('sensor-status-title', t('hardware.leituraDetalhadaIndisponivel'));
        setText('sensor-status-detail', snapshot.issues?.[0]?.message || t('hardware.sistemaNaoDisponibilizouColetor'));
      }
      if (!quiet || Nexo.state.view === 'hardware') renderSensorExplorer();
      Nexo.emit('sensors', snapshot);
      return snapshot;
    } finally {
      sensorRefreshInProgress = false;
      if (sensorRefreshButton && !quiet) sensorRefreshButton.disabled = false;
    }
  }

  /* ---------- Serviço de sensores (Windows): temperatura do processador ---------- */
  const serviceBox = document.getElementById('sensor-service');
  const serviceButton = document.getElementById('sensor-service-install');
  async function renderSensorService() {
    if (!serviceBox || !desktopBridge?.getSensorService) return;
    const state = await desktopBridge.getSensorService().catch(() => null);
    if (!state?.supported) { serviceBox.hidden = true; return; }
    serviceBox.hidden = false;
    const ok = state.running && !state.needsInstall;
    serviceBox.dataset.state = ok ? 'ok' : state.setupRunning ? 'busy' : 'off';
    setText('sensor-service-title', ok ? t('hardware.leituraCompletaAtiva') : state.setupRunning ? t('hardware.ativandoLeituraCompleta') : state.installed ? t('hardware.servicoSensoresPrecisaSer') : t('hardware.leituraCompletaDesligada'));
    setText('sensor-service-detail', ok ? t('hardware.temperaturaProcessadorPlacaMae') : state.setupRunning ? t('hardware.windowsVaiPedirPermissao') : t('hardware.semServicoWindowsNao'));
    serviceButton.hidden = ok || state.setupRunning;
  }
  serviceButton?.addEventListener('click', async () => {
    setButtonBusy(serviceButton, true, t('hardware.aguardandoWindows'));
    try { await desktopBridge.installSensorService(); } catch (error) { showToast(error.message || t('hardware.naoFoiPossivelAtivar')); }
    finally { setButtonBusy(serviceButton, false); void renderSensorService(); void refreshHardwareSensors?.(); }
  });
  desktopBridge?.onSensorSetup?.((event) => {
    if (event.phase === 'start') showToast(t('hardware.ativandoLeituraTemperaturaWindows'));
    else if (event.ok) {
      showToast(t('hardware.leituraCompletaAtivaTemperatura'));
      // Instalar driver e serviço é uma mudança no sistema: fica no Diário, como tudo o que o Nexo altera.
      Nexo.journal.record({ actionId: 'sensor-service', title: t('hardware.ativarLeituraCompletaSensores'), risk: 'baixo', reversible: false,
        authorization: t('hardware.permissaoAdministradorUacWindows'), detail: t(event.pawnio === 'instalado' ? 'hardware.servicoEPawnio' : event.pawnio === 'já instalado' ? 'hardware.servicoPawnioJaEstava' : 'hardware.servicoInstalado') });
      Nexo.emit('journal');
      recordActivity('leitura-completa-de-sensores', t('hardware.servicoAtivo'));
    }
    else if (event.declined) showToast(t('hardware.tudoBemLeituraCompleta'));
    else showToast(event.note ? t('hardware.naoAtivouMotivo', { motivo: event.note }) : t('hardware.naoFoiPossivelAtivar2'));
    void renderSensorService();
  });
  /* ---------- Linux: o que a página Drivers mostraria (kernel, sessão gráfica, energia) ---------- */
  async function renderFacts() {
    const box = document.getElementById('hw-facts');
    if (!box || Nexo.platform !== 'linux' || !desktopBridge?.getSystemFacts) return;
    const facts = await desktopBridge.getSystemFacts().catch(() => null);
    const rows = [[t('hardware.kernel'), facts?.kernel], [t('hardware.sessaoGrafica'), facts?.session], [t('hardware.driverVideo'), facts?.gpuDriver], [t('hardware.perfilEnergia'), facts?.powerProfile]].filter(([, value]) => value);
    box.hidden = !rows.length;
    box.innerHTML = rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
  }
  Nexo.on?.('view', (view) => { if (view === 'hardware') { void renderSensorService(); void renderFacts(); } });

  sensorCategoryFilters?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-sensor-category]');
    if (!button) return;
    selectedSensorCategory = button.dataset.sensorCategory;
    renderSensorExplorer();
  });
  sensorSearchInput?.addEventListener('input', renderSensorExplorer);
  sensorAdvancedToggle?.addEventListener('change', renderSensorExplorer);
  sensorRefreshButton?.addEventListener('click', () => refreshHardwareSensors().catch(() => {}));
  // Excel em português usa vírgula decimal (e o arquivo usa ";" como separador): "45.5" viraria texto ou data.
  const csvNumber = (value) => (Number.isFinite(value) ? String(Math.round(value * 1000) / 1000).replace('.', ',') : '');
  // Nomes que começam com = + - @ seriam lidos como fórmula pela planilha.
  const csvCell = (cell) => {
    const text = String(cell);
    const safe = /^[=+\-@]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  sensorExportButton?.addEventListener('click', () => {
    const rows = [[t('hardware.csvComponente'), t('hardware.csvCategoria'), t('hardware.csvSensor'), t('hardware.metrica'), t('hardware.csvValor'), t('hardware.csvUnidade'), t('hardware.minimo'), t('hardware.maximo'), t('hardware.avancado')]];
    for (const device of Nexo.state.sensors?.devices || []) {
      for (const sensor of device.sensors || []) {
        rows.push([device.path || device.name, sensorTypeLabels[device.type] || device.type, sensor.name,
          sensorMetricLabels[sensor.type] || sensor.type, csvNumber(sensor.value), unitOf(sensor), csvNumber(sensor.min), csvNumber(sensor.max), sensor.advanced ? t('home.yes') : t('home.no')]);
      }
    }
    if (rows.length === 1) {
      showToast(t('hardware.aindaNaoHaSensores'));
      return;
    }
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexo-sensores-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(t('hardware.arquivoCsvSalvoLocalmente'));
  });


  Nexo.refreshSensors = () => refreshHardwareSensors({ silent: true }).catch(() => {});
  Nexo.on('view', (view) => { if (view === 'hardware') refreshHardwareSensors().catch(() => {}); });
  Nexo.commands.push({ get label() { return t('hardware.exportarSensoresCsv'); }, get hint() { return t('nav.hardware'); }, run: () => { Nexo.go('hardware'); sensorExportButton.click(); } });
})();
