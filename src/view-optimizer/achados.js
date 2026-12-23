/*
 * Achados e links oficiais: parte de src/view-optimizer.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-optimizer/achados'] = function instalar(ctx) {
  const { bridge, esc, open } = ctx;
  const { t, porIdioma } = window.NexoI18n;
  /* ======================================================================================================
   * "Resolver agora" em cada achado da análise: o próprio app faz a correção (com uma permissão do Windows quando
   * precisa, tudo no Diário). O que não dá para fazer por um app (BIOS, cabo, limpeza física) vira passo a passo
   * guiado, com "Reiniciar direto na BIOS" quando é lá.
   * ==================================================================================================== */
  const DRIVER_PAGES = { NVIDIA: 'https://www.nvidia.com/pt-br/drivers/', AMD: 'https://www.amd.com/pt/support/download/drivers.html', Intel: 'https://www.intel.com/content/www/br/pt/support/detect.html' };
  const BOARD_PAGES = { ASUS: 'https://www.asus.com/br/support/download-center/', MSI: 'https://br.msi.com/support/download', GIGABYTE: 'https://www.gigabyte.com/br/Support', ASRock: 'https://www.asrock.com/support/index.pt.asp' };
  const makerOf = (profile) => { const text = `${profile?.board?.maker || ''} ${profile?.board?.model || ''}`; return /asus|rog|tuf|prime/i.test(text) ? 'ASUS' : /micro-star|msi/i.test(text) ? 'MSI' : /gigabyte|aorus/i.test(text) ? 'GIGABYTE' : /asrock/i.test(text) ? 'ASRock' : null; };
  const gpuMaker = (profile) => { const name = ((profile?.gpus || []).find((gpu) => gpu.discrete) || (profile?.gpus || [])[0])?.name || ''; return /nvidia|geforce|rtx|gtx|quadro/i.test(name) ? 'NVIDIA' : /amd|radeon/i.test(name) ? 'AMD' : /intel|arc|iris|uhd/i.test(name) ? 'Intel' : null; };
  /** Onde fica cada opção na BIOS de cada fabricante (o nome muda de marca para marca). */
  const BIOS_STEPS = porIdioma(() => ({
    xmp: { title: t('cortex.conserto.ligarPerfilMemoriaXmpDocp'), steps: {
      ASUS: [t('cortex.conserto.aperteF7ModoAvancado'), t('cortex.conserto.aiTweakerAiOverclockTuner'), t('cortex.conserto.aperteF10ConfirmeSalvarReiniciar')],
      MSI: [t('cortex.conserto.telaInicialEzModeClique'), t('cortex.conserto.escolhaPerfil1'), t('cortex.conserto.aperteF10Confirme')],
      GIGABYTE: [t('cortex.conserto.telaInicialLigueXmpOu'), t('cortex.conserto.escolhaProfile1'), t('cortex.conserto.aperteF10Confirme')],
      ASRock: ['OC Tweaker → DRAM Configuration → Load XMP Setting.', t('cortex.conserto.escolhaXmpProfile1'), t('cortex.conserto.aperteF10Confirme')],
      outro: [t('cortex.conserto.procureXmpDocpOuExpo'), t('cortex.conserto.escolhaPerfil12'), t('cortex.conserto.salveGeralmenteF10Reinicie')] },
      after: t('cortex.conserto.pcNaoLigarOuTravar') },
    rebar: { title: t('cortex.conserto.ligarResizableBar'), steps: {
      ASUS: [t('cortex.conserto.f7ModoAvancadoAdvancedPci'), 'Above 4G Decoding: Enabled → Re-Size BAR Support: Enabled.', t('cortex.conserto.f10Salvar')],
      MSI: ['Settings → Advanced → PCI Subsystem Settings.', 'Above 4G memory: Enabled → Re-Size BAR Support: Enabled.', t('cortex.conserto.f10Salvar')],
      GIGABYTE: ['Settings → IO Ports.', t('cortex.conserto.above4gDecodingEnabledRe'), t('cortex.conserto.f10Salvar')],
      ASRock: ['Advanced → Chipset Configuration.', 'Above 4G Decoding: Enabled → C.A.M. / Re-Size BAR: Enabled.', t('cortex.conserto.f10Salvar')],
      outro: [t('cortex.conserto.procureAbove4gDecodingLigue'), t('cortex.conserto.depoisLigueReSizeBar'), t('cortex.conserto.salveReinicie')] },
      after: t('cortex.conserto.resizableBarPrecisaWindowsInstalado') },
    xmpoff: { title: t('cortex.conserto.desligarPerfilMemoriaXmpDocp'), steps: {
      ASUS: [t('cortex.conserto.aperteF7ModoAvancado'), 'Ai Tweaker → Ai Overclock Tuner → Auto.', t('cortex.conserto.aperteF10ConfirmeSalvarReiniciar')],
      MSI: [t('cortex.conserto.telaInicialEzModeDesligue'), t('cortex.conserto.aperteF10Confirme')],
      GIGABYTE: ['Tweaker → Extreme Memory Profile (X.M.P.) → Disabled.', t('cortex.conserto.aperteF10Confirme')],
      ASRock: ['OC Tweaker → DRAM Configuration → Load XMP Setting → Auto.', t('cortex.conserto.aperteF10Confirme')],
      outro: [t('cortex.conserto.procureXmpDocpOuExpo2'), t('cortex.conserto.salveGeralmenteF10Reinicie')] },
      after: t('cortex.conserto.depoisRodeVerificacaoCompletaNovo') },
    update: { title: t('cortex.conserto.atualizarBios'), steps: {
      outro: [t('cortex.conserto.baixeBiosMaisNovaPagina'), t('cortex.conserto.copieArquivoPendriveFat32'), t('cortex.conserto.biosUseFerramentaAtualizacaoAsus'), t('cortex.conserto.naoDesliguePcDuranteAtualizacao')] },
      after: t('cortex.conserto.depoisAtualizarBiosVoltaPadrao') }
  }));
  const GUIDES = porIdioma(() => ({
    'wifi-24': [t('cortex.conserto.conecteRede5GhzRoteador'), t('cortex.conserto.soApareceRedeEntreConfiguracoes'), t('cortex.conserto.jogarCaboRedeSempreMelhor')],
    'wifi-sinal': [t('cortex.conserto.aproximePcRoteadorOuTire'), t('cortex.conserto.roteadorTiverAntenasDeixePe'), t('cortex.conserto.repetidoresRedesMeshAjudamCasas')],
    'rede-100': [t('cortex.conserto.troqueCaboRedeCat5e'), t('cortex.conserto.testeOutraPortaRoteador'), t('cortex.conserto.confiraConectorEstaFirmeDois')],
    'tela-placa-mae': [t('cortex.conserto.desliguePc'), t('cortex.conserto.tireCaboMonitorSaidaPlaca'), t('cortex.conserto.ligueSaidaPlacaVideoHorizontal')],
    'mem-canal-unico': [t('cortex.conserto.penteSoMemoriaRodaCanal'), t('cortex.conserto.coloqueSegundoPenteIgualDois')],
    'mem-mesmo-canal': [t('cortex.conserto.desliguePcTireTomada'), t('cortex.conserto.mudePentesSlotsA2B2'), t('cortex.conserto.ligueNovoNexoConfirmaDual')],
    'cpu-quente': [t('cortex.conserto.limpePoeiraCoolerVentoinhasAr'), t('cortex.conserto.confiraTodasVentoinhasGiram'), t('cortex.conserto.pastaTermicaMais3Ou')],
    'cpu-freio-calor': [t('cortex.conserto.limpePoeiraCoolerVentoinhasAr'), t('cortex.conserto.confiraCoolerEstaBemPreso'), t('cortex.conserto.pastaTermicaMais3Ou')],
    'gpu-calor': [t('cortex.conserto.limpePoeiraPlacaVideoGabinete'), t('cortex.conserto.deixeEspacoArEntrarFrente'), t('cortex.conserto.curvaVentoinhaMaisFortePrograma')],
    'disco-hd-sistema': [t('cortex.conserto.windowsNumHdMaisDeixa'), t('cortex.conserto.ssdSataOuNvmeBarato')],
    'na-bateria': [t('cortex.conserto.ligueNotebookTomadaJogarBateria')],
    'win10': [t('cortex.conserto.windows10NaoRecebeMais'), t('cortex.conserto.pcAceitarAtualizeWindows11')]
  }));
  /** O que fazer com a causa provável: cada suspeito tem o seu caminho. */
  const CAUSE_FIX = {
    'bios-memoria': () => (globalThis.NexoDeep?.memoryOverclocked?.(decorated.report?.profile?.memory) ? { kind: 'bios', guide: 'xmpoff', label: t('cortex.conserto.desligarXmpTestar') } : { kind: 'memtest', label: t('cortex.conserto.testarMemoriaWindows') }),
    driver: () => ({ kind: 'drivers', group: 'video', label: t('cortex.conserto.atualizarDriverVideo') }),
    drivers: () => ({ kind: 'drivers', group: null, label: t('cortex.conserto.conferirDrivers') }),
    disco: () => ({ kind: 'repair', label: t('cortex.conserto.repararWindows') }),
    bios: () => ({ kind: 'bios', guide: 'update', label: t('cortex.conserto.atualizarBios'), vendor: true }),
    fonte: () => ({ kind: 'how', label: t('cortex.conserto.comoResolver') }),
    limpeza: () => ({ kind: 'guide', guide: 'cpu-freio-calor', label: t('cortex.conserto.passoPasso') })
  };
  const decorated = { report: null, plan: null, loading: null };
  const ACT = (label, attrs, primary = true) => `<button class="btn sm${primary ? ' primary' : ''} fix-btn" type="button" ${attrs}>${esc(label)}</button>`;
  function fixFor(finding, steps) {
    const id = finding.id;
    const byId = (list) => list.filter((stepId) => steps.some((step) => step.id === stepId));
    const MAP = { 'gravacao-fundo': [['raiox-gamedvr'], t('cortex.conserto.desligarGravacao')], 'modo-jogo': [['raiox-gamemode'], t('cortex.conserto.ligarModoJogo')], 'gpu-hags': [['raiox-hags'], t('cortex.conserto.ligarAgendamentoGpu')],
      'plano-economia': [['energia-plano'], t('cortex.conserto.sairPlanoEconomia')], 'modo-energia': [['energia-modo'], t('cortex.conserto.usarMelhorDesempenho')], 'mem-sem-paginacao': [['sistema-paginacao'], t('cortex.conserto.religarPaginacao')],
      'mem-sysmain-desligado': [['raiox-sysmain'], t('cortex.conserto.religarServico')], 'mem-sem-compressao': [['sistema-compressao'], t('cortex.conserto.religarCompressao')] };
    if (MAP[id]) { const ids = byId(MAP[id][0]); return ids.length ? { kind: 'steps', ids, label: MAP[id][1] } : (decorated.plan ? { kind: 'done' } : null); }
    if (id === 'inicializacao') {
      const ids = steps.filter((step) => step.kind === 'startup' && step.verdict === 'desligar').map((step) => step.id);
      return ids.length ? { kind: 'steps', ids, label: plural('cortex.conserto.tirarQuantosInicio', ids.length) } : null;
    }
    if (id.startsWith('fundo-') && id !== 'fundo-limpo') {
      const name = id.replace(/^fundo-(presenca-)?/, '').toLowerCase().replace(/\.exe$/, '');
      if (/entrega|delivery/i.test(finding.title) || name === 'svchost-do') { const ids = byId(['raiox-deliveryopt']); if (ids.length) return { kind: 'steps', ids, label: t('cortex.conserto.pararEnvioOutrosPcs') }; }
      if (name === 'msedge') { const ids = byId(['raiox-edgebg']); if (ids.length) return { kind: 'steps', ids, label: t('cortex.conserto.naoDeixarRodandoEscondido') }; }
      if (name === 'chrome') { const ids = byId(['raiox-chromebg']); if (ids.length) return { kind: 'steps', ids, label: t('cortex.conserto.fecharVerdadeSair') }; }
      const start = steps.find((step) => step.kind === 'startup' && step.match === name);
      if (start) return { kind: 'steps', ids: [start.id], label: t('cortex.conserto.tirarInicio') };
      // Sem ajuste automático: a configuração do próprio programa, a página certa do Nexo ou o Gerenciador de Tarefas.
      if (finding.action?.settings) return { kind: 'settings', page: finding.action.settings, label: t('cortex.conserto.abrirConfiguracao') };
      if (finding.action?.goto) return { kind: 'goto', view: finding.action.goto, label: t('cortex.conserto.abrir') };
      if (finding.action) return { kind: 'taskmgr', label: t('cortex.conserto.fecharPeloGerenciador') };
      return null;
    }
    if (id.startsWith('causa-') && finding.diagnosis?.fix && CAUSE_FIX[finding.diagnosis.fix]) return CAUSE_FIX[finding.diagnosis.fix]();
    if (id === 'mem-teste-erros') return CAUSE_FIX['bios-memoria']();
    if (id === 'teste-tdr') return { kind: 'drivers', group: 'video', label: t('cortex.conserto.reinstalarDriverVideo') };
    if (id === 'teste-disco') return { kind: 'repair', label: t('cortex.conserto.repararWindows') };
    if (id === 'disco-lento') return { kind: 'goto', view: 'maintenance', label: t('cortex.conserto.liberarEspaco') };
    if (finding.action?.netFix?.id) return { kind: 'net', fix: finding.action.netFix, label: finding.action.netFix.label || t('cortex.conserto.corrigir') };
    // Drivers: a página de Drivers mostra o instalado, o mais recente e o botão para o site oficial certo.
    if (id.startsWith('driver-rede-')) return { kind: 'drivers', group: 'rede', label: t('cortex.conserto.atualizarDriverRede') };
    if (id === 'driver-chipset-antigo') return { kind: 'drivers', group: 'placa', label: t('cortex.conserto.atualizarChipset') };
    if (id === 'driver-audio-antigo') return { kind: 'drivers', group: 'audio', label: t('cortex.conserto.atualizarDriverAudio') };
    if (id === 'driver-sem-assinatura') return { kind: 'drivers', group: null, label: t('cortex.conserto.conferirDrivers') };
    if (id === 'reinicio-pendente' || id === 'tempo-ligado') return { kind: 'restart', label: t('cortex.conserto.reiniciarAgora') };
    if (id === 'update-falhou') return { kind: 'settings', page: 'windowsupdate', label: t('cortex.conserto.abrirWindowsUpdate') };
    if (id === 'x3d-gamebar') return { kind: 'settings', page: 'gamebar', label: t('cortex.conserto.abrirGameBar') };
    if (id === 'mem-xmp') return { kind: 'bios', guide: 'xmp', label: t('cortex.conserto.comoLigarReiniciarBios') };
    if (id === 'gpu-rebar' || id === 'gpu-rebar-arc') return { kind: 'bios', guide: 'rebar', label: t('cortex.conserto.comoLigarReiniciarBios') };
    if (['bios-antiga', 'raptor-bios', 'am5-bios'].includes(id)) return { kind: 'bios', guide: 'update', label: t('cortex.conserto.atualizarBios'), vendor: true };
    if (id === 'disco-cheio') return { kind: 'goto', view: 'maintenance', label: t('cortex.conserto.liberarEspaco') };
    if (['tela-azul', 'whea', 'whea-fatal', 'desligou-sozinho', 'mem-travada'].includes(id)) return { kind: 'memtest', label: t('cortex.conserto.testarMemoria') };
    if (['crashes', 'disco-ntfs', 'disco-erros'].includes(id)) return { kind: 'repair', label: t('cortex.conserto.repararWindows') };
    if (['driver-video-travou', 'crash-driver-video', 'gpu-sem-driver', 'gpu-legado'].includes(id) || /^gpu-driver-/.test(id)) return { kind: 'drivers', group: 'video', label: t('cortex.conserto.atualizarDriverVideo') };
    if (id === 'gpu-hibrida') return { kind: 'optimizer', label: t('cortex.conserto.escolherJogo') };
    if (['pc-ocupado', 'memoria-acabando'].includes(id)) return { kind: 'taskmgr', label: t('cortex.conserto.verEstaPesando') };
    const guide = id === 'gpu-quente' ? 'gpu-calor' : id;
    if (GUIDES[guide]) return { kind: 'guide', guide, label: t('cortex.conserto.passoPasso') };
    // Último recurso: todo achado que tem um "como resolver" ganha o botão com o passo a passo dele.
    if (finding.action?.how) return { kind: 'how', label: t('cortex.conserto.comoResolver') };
    if (finding.action?.goto) return { kind: 'goto', view: finding.action.goto, label: t('cortex.conserto.abrir') };
    if (finding.action?.settings) return { kind: 'settings', page: finding.action.settings, label: t('cortex.conserto.abrirConfiguracao') };
    if (finding.action?.taskManager) return { kind: 'taskmgr', label: t('cortex.conserto.verEstaPesando') };
    return null;
  }
  function paintFixes() {
    const report = decorated.report;
    if (!report) return;
    const steps = decorated.plan?.plan?.steps || [];
    for (const card of document.querySelectorAll('#deep-report .finding[data-finding]')) {
      const finding = (report.findings || []).find((item) => item.id === card.dataset.finding);
      if (!finding || finding.severity === 'ok') continue;
      const box = card.querySelector('.finding-actions');
      if (!box || card.dataset.fixed) continue;
      box.querySelector('.fix-btn, .fix-done')?.remove();
      const fix = fixFor(finding, steps);
      if (!fix) continue;
      if (fix.kind === 'done') { box.insertAdjacentHTML('afterbegin', `<span class="fix-done">${t('cortex.conserto.jaEstaCertoAgora')}</span>`); continue; }
      box.insertAdjacentHTML('afterbegin', ACT(fix.label, `data-fix-finding="${esc(finding.id)}"`, !['guide', 'taskmgr'].includes(fix.kind)));
    }
  }

  /** Botões de cada achado (alguns precisam do plano lido do PC; os outros entram na hora). */
  async function decorateFindings(report) {
    if (Nexo.platform !== 'win32' || !report) return;
    decorated.report = report;
    paintFixes();
    if (!bridge?.planOptimization) return;
    if (!decorated.plan || decorated.plan.reportAt !== report.at) {
      decorated.loading = decorated.loading || bridge.planOptimization({}).then((answer) => { decorated.plan = answer?.supported ? answer : null; return answer; }).catch(() => null).finally(() => { decorated.loading = null; });
      await decorated.loading;
    }
    paintFixes();
  }
  function markFixed(card, result, later) {
    if (!card) return;
    card.dataset.fixed = '1';
    const box = card.querySelector('.finding-actions');
    box.querySelector('.fix-btn')?.remove();
    box.insertAdjacentHTML('afterbegin', `<span class="fix-done ok">${later ? t('cortex.conserto.resolvidoValeDepoisReiniciar') : t('cortex.conserto.resolvidoAgora')}</span><button class="btn sm ghost" type="button" data-fix-undo="${esc(result.id)}">${t('cortex.conserto.desfazer')}</button>`);
  }
  async function biosGuide(fix, report) {
    const guide = BIOS_STEPS[fix.guide];
    const maker = makerOf(report.profile) || 'outro';
    const steps = guide.steps[maker] || guide.steps.outro;
    const intro = fix.guide === 'update' ? t('cortex.conserto.atualizacaoBiosFeitaArquivoSite') : (maker === 'outro' ? t('cortex.conserto.issoFicaBiosNexoPode') : t('cortex.conserto.issoFicaBiosMarca', { maker }));
    if (fix.vendor) {
      const page = BOARD_PAGES[maker];
      const ok = await Nexo.confirm({ title: guide.title, body: `${intro} ${guide.after}`, items: steps, confirmLabel: page ? t('cortex.conserto.abrirSitePlaca') : t('cortex.conserto.entendi') });
      if (ok && page) await bridge.openVendorPage(page);
      return;
    }
    const ok = await Nexo.confirm({ title: guide.title, body: `${intro} ${guide.after}`, items: [...steps, t('cortex.conserto.salvarPcReiniciaWindowsNexo')], confirmLabel: t('cortex.conserto.reiniciarBiosAgora'), cancelLabel: t('cortex.conserto.fazerDepois') });
    if (!ok) return;
    const answer = await Nexo.reiniciarPC({ titulo: guide.title, seguir: (opcoes) => bridge.restartComputer({ ...opcoes, firmware: true }), direto: true });
    if (answer.declined) { showToast(t('cortex.conserto.semPermissaoWindowsNaoReiniciar')); return; }
    if (answer.ok) showToast(t('cortex.reinicio.indoParaBios'));
  }

  async function runFix(findingId, button) {
    const report = decorated.report;
    const finding = (report?.findings || []).find((item) => item.id === findingId);
    if (!finding) return;
    const steps = decorated.plan?.plan?.steps || [];
    const fix = fixFor(finding, steps);
    if (!fix) return;
    const card = button.closest('.finding');
    try {
      if (fix.kind === 'steps') {
        const chosen = steps.filter((step) => fix.ids.includes(step.id));
        const admin = chosen.some((step) => step.admin);
        const items = chosen.map((step) => (step.from && step.to ? `${step.title}: ${step.from} → ${step.to}` : step.title));
        const ok = await Nexo.confirm({ title: fix.label, body: `${chosen.length === 1 ? chosen[0].why : t('cortex.conserto.nexoVaiFazer')} ${admin ? t('cortex.conserto.windowsPedePermissaoVez') : ''} ${t('cortex.conserto.ficaDiarioReverter')}`.trim(), items: chosen.length > 1 ? items : [], confirmLabel: t('cortex.conserto.resolverAgora') });
        if (!ok) return;
        button.disabled = true;
        button.textContent = t('cortex.conserto.resolvendo');
        const result = await bridge.fixFinding({ ids: fix.ids, consent: { acknowledged: true } });
        const done = (result.records || []).length;
        if (!done) { button.disabled = false; button.textContent = fix.label; showToast(result.reason || t('cortex.conserto.naoFoiPossivelResolverAgora')); return; }
        Nexo.journal.record({ actionId: 'opt-run', title: t('cortex.conserto.correcao', { title: finding.title }), risk: 'baixo', reversible: true, authorization: (admin ? t('cortex.conserto.botaoRelatorioAnalisePermissaoAdministrador', { label: fix.label }) : t('cortex.conserto.botaoRelatorioAnalise', { label: fix.label })), before: { runId: result.id }, after: { count: done, titles: result.records.map((record) => record.title) } });
        Nexo.emit('journal');
        markFixed(card, result, chosen.some((step) => step.method === 'reiniciar' || step.reboot !== 'nao'));
        decorated.plan = null;
        showToast(t('cortex.conserto.feito', { label: fix.label }));
        return;
      }
      if (fix.kind === 'restart') {
        await Nexo.reiniciarPC({ titulo: t('cortex.conserto.reiniciarAgora2'), texto: t('cortex.conserto.pcReinicia15SegundosSalve') });
        return;
      }
      if (fix.kind === 'bios') { await biosGuide(fix, report); return; }
      if (fix.kind === 'settings') { await bridge.openWindowsSettings(fix.page); return; }
      if (fix.kind === 'goto') { Nexo.go(fix.view); return; }
      if (fix.kind === 'taskmgr') { await bridge.openTaskManager(); return; }
      if (fix.kind === 'optimizer') { open(); return; }
      if (fix.kind === 'drivers') { if (Nexo.platform === 'win32' && Nexo.openDrivers) { Nexo.openDrivers(fix.group); return; } const maker = gpuMaker(report.profile); if (maker) await bridge.openVendorPage(DRIVER_PAGES[maker]); else showToast(t('cortex.conserto.atualizePeloGerenciadorPacotesSistema')); return; }
      if (fix.kind === 'driver') { const maker = gpuMaker(report.profile); if (maker) await bridge.openVendorPage(DRIVER_PAGES[maker]); else showToast(t('cortex.conserto.naoIdentifiqueiFabricantePlacaVideo')); return; }
      if (fix.kind === 'memtest') {
        const ok = await Nexo.confirm({ title: t('cortex.conserto.testarMemoria'), body: t('cortex.conserto.diagnosticoMemoriaWindowsFerramentaOficial'), confirmLabel: t('cortex.conserto.abrirTeste') });
        if (ok) await bridge.openMemoryTest();
        return;
      }
      if (fix.kind === 'repair') {
        const ok = await Nexo.confirm({ title: t('cortex.conserto.repararArquivosWindows'), body: t('cortex.conserto.verificadorOficialSfcConfereRepara'), confirmLabel: t('cortex.conserto.repararAgora') });
        if (!ok) return;
        button.disabled = true; button.textContent = t('cortex.conserto.reparando');
        await bridge.repairSystemFiles();
        button.textContent = t('cortex.conserto.reparoConcluido');
        return;
      }
      if (fix.kind === 'guide') { await Nexo.confirm({ title: finding.title, body: t('cortex.conserto.passoPasso2'), items: GUIDES[fix.guide || finding.id], confirmLabel: t('cortex.conserto.entendi'), cancelLabel: t('cortex.conserto.fechar') }); return; }
      if (fix.kind === 'how') { await Nexo.confirm({ title: finding.title, body: finding.action?.how || finding.detail || '', items: (finding.evidence || []).slice(0, 4), confirmLabel: t('cortex.conserto.entendi'), cancelLabel: t('cortex.conserto.fechar') }); return; }
      if (fix.kind === 'vendor') { await bridge.openVendorPage(fix.url); return; }
      if (fix.kind === 'vendor-board') { const page = BOARD_PAGES[makerOf(report.profile)]; if (page) await bridge.openVendorPage(page); else showToast(t('cortex.conserto.naoIdentifiqueiFabricantePlacaMae')); return; }
      if (fix.kind === 'net') { if (Nexo.applyNetworkFix) await Nexo.applyNetworkFix(fix.fix, button, { fromReport: true }); return; }
    } catch (error) {
      button.disabled = false;
      button.textContent = fix.label;
      showToast(error.message || t('cortex.conserto.naoDeuCerto'));
    }
  }
  document.getElementById('deep-report')?.addEventListener('click', (event) => {
    const fixButton = event.target.closest('[data-fix-finding]');
    if (fixButton) { void runFix(fixButton.dataset.fixFinding, fixButton); return; }
    const undo = event.target.closest('[data-fix-undo]');
    if (undo) {
      undo.disabled = true;
      bridge.revertOptimization({ runId: undo.dataset.fixUndo }).then((answer) => {
        const entry = Nexo.journal.list(100).find((item) => item.actionId === 'opt-run' && item.before?.runId === undo.dataset.fixUndo && item.status === 'applied');
        if (entry && !answer.remaining) Nexo.journal.markReverted(entry.id, t('cortex.conserto.desfeitoRelatorio'));
        Nexo.emit('journal');
        const card = undo.closest('.finding');
        delete card.dataset.fixed;
        card.querySelector('.fix-done')?.remove();
        undo.remove();
        decorated.plan = null;
        void decorateFindings(decorated.report);
        showToast(answer.remaining ? t('cortex.conserto.parteNaoVoltouVejaDiario') : t('cortex.conserto.desfeitoVoltouEra'));
        return answer;
      }).catch((error) => { undo.disabled = false; showToast(error.message || t('cortex.conserto.naoConseguiDesfazer')); });
    }
  });
  Object.assign(ctx, { decorateFindings });
};
