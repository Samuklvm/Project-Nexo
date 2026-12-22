/* Nexo Device Care — inicialização: laços de leitura, comandos e primeira renderização. */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  /* Ritmo das leituras (Ajustes → Velocidade das leituras). Tempo real = painel a cada 1 s e sensores a cada 2 s.
     Nada disso trava: CPU e memória vêm direto do sistema (sem PowerShell), os sensores vêm do serviço por um pipe
     local, e cada leitura só começa quando a anterior terminou. Sem foco, tudo espaça para 30 s. */
  const RATES = { realtime: { snapshot: 1000, sensors: 2000, slowSensors: 4000 }, balanced: { snapshot: 2000, sensors: 5000, slowSensors: 8000 }, eco: { snapshot: 5000, sensors: 15000, slowSensors: 15000 } };
  const IDLE_SNAPSHOT_MS = 30000;
  const rate = () => RATES[Nexo.liveRate] || RATES.realtime;
  let snapshotBusy = false;
  let lastSnapshotAt = 0;
  let lastSamplesAt = 0;

  /** Lê o estado do PC (CPU, memória, discos) e atualiza o painel; mais espaçado com a janela escondida e pausado durante as medições. */
  async function refreshSnapshot() {
    if (!desktopBridge?.getSystemSnapshot) { setAppStatus(t('app.status.desktop')); return; }
    if (snapshotBusy || Nexo.state.labRunning || Nexo.state.rebootMeasuring) return; // durante as medições, nada de carga extra atrapalhando
    // Janela escondida ou sem foco: uma leitura a cada 30 s (o aprendizado continua, o custo quase some).
    if (Nexo.isIdle?.() && !Nexo.sessions?.isRecording?.() && Date.now() - lastSnapshotAt < IDLE_SNAPSHOT_MS) return;
    lastSnapshotAt = Date.now();
    snapshotBusy = true;
    try {
      const snapshot = await desktopBridge.getSystemSnapshot();
      Nexo.state.snapshot = snapshot;
      Nexo.emit('snapshot', snapshot);
      // Índice e sugestões dependem de médias de minutos: recalcular a cada 5 s basta (os números ao vivo seguem a 1 s).
      if (Date.now() - lastSamplesAt >= 4500) { lastSamplesAt = Date.now(); Nexo.emit('samples'); }
      setAppStatus(t('app.status.on'));
    } catch (error) {
      setAppStatus(t('app.status.fail'));
      console.error(error);
    } finally { snapshotBusy = false; }
  }

  // Sessões, laboratório e manutenção são salas do Cortex: a busca acha pelos nomes novos e pelos antigos.
  const PAGE = (key) => () => t(key);
  const pages = [
    ['home', PAGE('page.home')], ['cortex', PAGE('page.cortex')], ['analysis', () => t('page.analysis')], ['sessions', () => t('page.sessions')],
    ['library', PAGE('page.library')], ['lab', () => t('page.lab')], ['atlas', PAGE('page.atlas')], ['hardware', PAGE('page.hardware')],
    ['maintenance', () => t('page.maintenance')], ['activity', PAGE('page.activity')], ['settings', PAGE('page.settings')]
  ];
  if (Nexo.platform !== 'linux') pages.splice(6, 0, ['drivers', PAGE('page.drivers')]);
  const command = (label, hint, run) => ({ get label() { return label(); }, get hint() { return hint(); }, run });
  const lab = { page: () => t('app.hint.page'), cortex: PAGE('page.cortex'), settings: PAGE('page.settings'), system: () => t('app.hint.system') };
  Nexo.commands.unshift(
    ...pages.map(([view, name]) => command(() => t('app.goTo', { page: name() }), lab.page, () => Nexo.go(view))),
    command(PAGE('home.analyze'), lab.cortex, () => { Nexo.go('analysis'); Nexo.runAnalysis(); }),
    command(() => t('app.cmd.cleanup'), lab.cortex, () => { Nexo.go('optimize'); Nexo.scanCleanup(); }),
    command(() => t('app.cmd.taskManager'), lab.system, () => desktopBridge?.openTaskManager?.()?.catch((error) => showToast(error.message))),
    command(() => t('app.cmd.effects'), lab.settings, () => Nexo.setEffects(Nexo.effectsLite ? 'full' : 'lite'))
  );

  renderActivity();
  Nexo.initSettings();
  Nexo.autoEffects?.();
  Nexo.go('home');
  Nexo.checkForUpdates();
  Nexo.loadPower();
  refreshSnapshot().then(() => Nexo.refreshHome()).catch((error) => console.error('[início] primeira leitura falhou', error));
  Nexo.refreshSensors?.();
  // Laços com setTimeout encadeado: o próximo só é marcado quando o anterior acabou (nunca empilham).
  const loop = (fn, delay) => { const tick = async () => { try { await fn(); } catch { /* segue */ } setTimeout(tick, delay()); }; setTimeout(tick, delay()); };
  loop(refreshSnapshot, () => (Nexo.isIdle?.() && !Nexo.sessions?.isRecording?.() ? 5000 : rate().snapshot));
  // Sensores: sem foco também atualizam (a cada 30 s, como o resto) — antes paravam e a GPU, o clock e a temperatura
  // ficavam congelados no último valor e entravam no histórico como se fossem do minuto atual.
  let lastSensorsAt = 0;
  loop(async () => {
    if (Nexo.state.labRunning || Nexo.state.rebootMeasuring) return;
    if (Nexo.isIdle?.() && !Nexo.sessions?.isRecording?.() && Date.now() - lastSensorsAt < IDLE_SNAPSHOT_MS) return;
    lastSensorsAt = Date.now();
    await Nexo.refreshSensors?.();
  }, () => {
    if (Nexo.isIdle?.() && !Nexo.sessions?.isRecording?.()) return 5000;
    return Nexo.state.sensors?.source === 'service' ? rate().sensors : rate().slowSensors;
  });
  Nexo.on('learned', () => Nexo.refreshHome());
})();
