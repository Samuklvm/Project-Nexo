/*
 * Memória, falhas e erros do sistema: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/memoria-e-falhas'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtList } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const {
    DAY, F, GPU_DRIVER_MODULES, Hardware, MB, OVERLAY_EFFICIENCY, POWER_SAVER, TDR_VENDOR, avg, comma, finite,
    linuxFindings, max, mbText, round, shortDate, fullDate
  } = ctx;
  /* ======================================================================================================
   * Verificação completa: testes de verdade (memória, placa de vídeo, disco, rede), drivers e as pistas cruzadas
   * ==================================================================================================== */
  /*
   * Códigos de tela azul (bugcheck) mais comuns e o que costumam indicar. Classe = onde procurar primeiro; o código
   * sozinho nunca decide: a causa provável junta código, eventos, testes e o setup.
   */
  const BUGCHECKS = {
    0x0a: ['IRQL_NOT_LESS_OR_EQUAL', 'driver'], 0x19: ['BAD_POOL_HEADER', 'memoria'], 0x1a: ['MEMORY_MANAGEMENT', 'memoria'],
    0x1e: ['KMODE_EXCEPTION_NOT_HANDLED', 'driver'], 0x24: ['NTFS_FILE_SYSTEM', 'disco'], 0x3b: ['SYSTEM_SERVICE_EXCEPTION', 'driver'],
    0x4e: ['PFN_LIST_CORRUPT', 'memoria'], 0x50: ['PAGE_FAULT_IN_NONPAGED_AREA', 'memoria'], 0x7a: ['KERNEL_DATA_INPAGE_ERROR', 'disco'],
    0x7e: ['SYSTEM_THREAD_EXCEPTION_NOT_HANDLED', 'driver'], 0x7f: ['UNEXPECTED_KERNEL_MODE_TRAP', 'hardware'], 0x80: ['NMI_HARDWARE_FAILURE', 'hardware'],
    0x8e: ['KERNEL_MODE_EXCEPTION_NOT_HANDLED', 'driver'], 0x9c: ['MACHINE_CHECK_EXCEPTION', 'hardware'], 0x9f: ['DRIVER_POWER_STATE_FAILURE', 'driver'],
    0xc2: ['BAD_POOL_CALLER', 'driver'], 0xc5: ['DRIVER_CORRUPTED_EXPOOL', 'driver'], 0xd1: ['DRIVER_IRQL_NOT_LESS_OR_EQUAL', 'driver'],
    0xef: ['CRITICAL_PROCESS_DIED', 'sistema'], 0xf4: ['CRITICAL_OBJECT_TERMINATION', 'disco'], 0xfc: ['ATTEMPTED_EXECUTE_OF_NOEXECUTE_MEMORY', 'memoria'],
    0x101: ['CLOCK_WATCHDOG_TIMEOUT', 'hardware'], 0x109: ['CRITICAL_STRUCTURE_CORRUPTION', 'memoria'], 0x10e: ['VIDEO_MEMORY_MANAGEMENT_INTERNAL', 'video'],
    0x116: ['VIDEO_TDR_FAILURE', 'video'], 0x117: ['VIDEO_TDR_TIMEOUT_DETECTED', 'video'], 0x119: ['VIDEO_SCHEDULER_INTERNAL_ERROR', 'video'],
    0x124: ['WHEA_UNCORRECTABLE_ERROR', 'hardware'], 0x12b: ['FAULTY_HARDWARE_CORRUPTED_PAGE', 'memoria'], 0x133: ['DPC_WATCHDOG_VIOLATION', 'driver'],
    0x139: ['KERNEL_SECURITY_CHECK_FAILURE', 'driver'], 0x13a: ['KERNEL_MODE_HEAP_CORRUPTION', 'driver'], 0x154: ['UNEXPECTED_STORE_EXCEPTION', 'disco']
  };
  /** "0x1000007e" e "0x0000007E" viram o mesmo código; devolve { hex, name, cls } ou null. */
  function bugcheckOf(code) {
    const value = typeof code === 'number' ? code : Number.parseInt(String(code || '').replace(/^0x/i, ''), 16);
    if (!Number.isFinite(value) || value <= 0) return null;
    const base = value >= 0x10000000 && value < 0x20000000 ? value - 0x10000000 : value;
    const known = BUGCHECKS[base];
    return { hex: `0x${base.toString(16).toUpperCase().padStart(8, '0')}`, name: known ? known[0] : null, cls: known ? known[1] : null };
  }

  /** O que o PC espera de um reinício: os cinco marcadores (electron/system/pending-reboot.cjs), ou só os dois da leitura antiga. */
  const MOTIVO_DO_REINICIO = {
    atualizacao: () => t('cortex.da.falha.windowsUpdatePediuReinicio'), componentes: () => t('cortex.da.falha.componentesWindowsPendentes'),
    nome: () => t('cortex.reinicio.motivo.nome'), instalador: () => t('cortex.reinicio.motivo.instalador'), arquivos: () => t('cortex.reinicio.motivo.arquivos')
  };
  function motivosDoReinicio(espera) {
    const ids = new Set(espera?.motivos || []);
    if (espera?.update) ids.add('atualizacao');
    if (espera?.servicing) ids.add('componentes');
    return Object.keys(MOTIVO_DO_REINICIO).filter((id) => ids.has(id));
  }

  function windowsFindings(profile, health, facts, startup, now, add) {
    if (!health) return;
    if (health.platform === 'linux') { linuxFindings(health, add); return; }
    const events = health.events || {};
    const os = profile.os || {};
    if (os.windows10) add(F('win10', 'windows', 'media', t('cortex.da.falha.windows10SemAtualizacoesSeguranca'), t('cortex.da.falha.suporteWindows10AcabouOutubro'), { evidence: [os.name || os.caption], action: { how: profile.cpu?.hybrid ? t('cortex.da.falha.esteProcessadorTemNucleosP') : t('cortex.da.falha.confiraEstePcAceitaWindows'), settings: 'windowsupdate' } }));
    const esperando = motivosDoReinicio(health.rebootPending);
    if (esperando.length) add(F('reinicio-pendente', 'windows', 'media', t('cortex.da.falha.windowsEstaEsperandoReiniciar'), esperando.includes('atualizacao') || esperando.includes('componentes') ? t('cortex.da.falha.atualizacaoJaFoiBaixadaSo') : t('cortex.da.falha.mudancaSoValeDepois'), { evidence: esperando.map((id) => MOTIVO_DO_REINICIO[id]()), action: { how: t('cortex.da.falha.reinicieQuandoPuderReiniciarNao') } }));
    const boot = Date.parse(health.lastBoot || '');
    const uptimeDays = Number.isFinite(boot) ? (now - boot) / DAY : null;
    if (uptimeDays !== null && uptimeDays >= 7) add(F('tempo-ligado', 'windows', 'baixa', t('cortex.da.falha.diasSemReiniciarVerdade', { uptimeDays: Math.floor(uptimeDays) }), health.fastStartup ? t('cortex.da.falha.inicializacaoRapidaLigadaDesligarNao') : t('cortex.da.falha.vazamentosMemoriaDriversAcumulamPc'), { evidence: [t('cortex.da.falha.ultimoInicioCompleto', { lastBoot: shortDate(health.lastBoot) }), health.fastStartup ? t('cortex.da.falha.inicializacaoRapidaLigada') : null], action: { how: t('cortex.da.falha.useReiniciarNaoDesligarVez') } }));
    const codes = (health.bugCodes || []).map((item) => ({ ...bugcheckOf(item.code), count: item.count })).filter((item) => item.hex);
    const bugchecks = Math.max(events.bugcheck?.count || 0, codes.reduce((sum, item) => sum + item.count, 0));
    const loss = health.powerLoss || null;
    // Com o detalhe do evento 41: só conta como "desligou sozinho" o que não foi tela azul nem o botão segurado.
    const unexpected = loss ? loss.silent : Math.max(0, (events.unexpected?.count || 0) - bugchecks);
    const codeText = codes.slice(0, 3).map((item) => `${item.name || item.hex}${item.count > 1 ? ` (${item.count}×)` : ''}`);
    if (bugchecks > 0) add(F('tela-azul', 'windows', 'alta', t('cortex.da.falha.ultimos30Dias', { bugchecks: tp('cortex.da.falha.telasAzuis', bugchecks) }), t('cortex.da.falha.windowsTravouErroSistemaCausas'), { evidence: [events.bugcheck?.last ? t('cortex.da.falha.ultima', { last: shortDate(events.bugcheck.last) }) : null, codeText.length ? t('cortex.da.falha.codigo', { codeText: codeText.join(', ') }) : null, (health.wheaIds || []).length ? t('cortex.da.falha.haErrosHardwareWheaMesmo') : null], action: { how: t('cortex.da.falha.ligouXmpExpoOuOverclock') } }));
    if (unexpected >= 2) add(F('desligou-sozinho', 'windows', 'media', t('cortex.da.falha.desligouSemAvisoVezes30', { unexpected }), loss ? t('cortex.da.falha.pcApagouVezSemTela') : t('cortex.da.falha.pcApagouSemDesligarDireito'), { evidence: [events.unexpected?.last ? t('cortex.da.falha.ultimo', { last: shortDate(events.unexpected.last) }) : null], confidence: 'media', action: { how: t('cortex.da.falha.liguePcDiretoTomadaSem') } }));
    if (loss && loss.button >= 2) add(F('travou-botao', 'windows', 'media', t('cortex.da.falha.pcTravouFoiDesligadoBotao', { button: loss.button }), t('cortex.da.falha.windowsRegistrouBotaoLigarFoi'), { evidence: [t('cortex.da.falha.peloBotao30Dias', { button: tp('cortex.da.falha.desligamentos', loss.button) })], confidence: 'media', action: { how: t('cortex.da.falha.temXmpExpoOuOverclock') } }));
    const whea = health.wheaIds || [];
    const corrected = whea.filter((item) => item.id === 19 || item.id === 47).reduce((sum, item) => sum + item.count, 0);
    const fatal = whea.filter((item) => item.id === 18).reduce((sum, item) => sum + item.count, 0);
    if (fatal > 0) add(F('whea-fatal', 'processador', 'alta', `${tp('cortex.da.falha.errosFataisHardware', fatal)} (WHEA)`, t('cortex.da.falha.processadorOuMemoriaErraramSem'), { evidence: [t('cortex.da.falha.evento18', { fatal })], action: { how: profile.cpu?.raptorRisk ? t('cortex.da.falha.atualizeBiosMicrocodigo0x12bOu') : t('cortex.da.falha.volteBiosPadraoSemXmp') } }));
    const pcie = whea.filter((item) => item.id === 17).reduce((sum, item) => sum + item.count, 0);
    if (corrected > 0) {
      const raptor = profile.cpu?.raptorRisk;
      add(F('whea', 'processador', 'alta', tp('cortex.da.falha.errosHardwareCorrigidos', corrected), raptor ? t('cortex.da.falha.processadorOuMemoriaErraramHardware') : t('cortex.da.falha.processadorOuMemoriaErraramHardware2'), { evidence: whea.map((item) => t('cortex.da.falha.evento', { id: item.id, total: item.count })), action: { how: raptor ? t('cortex.da.falha.atualizeBiosVersaoSetembro2024') : t('cortex.da.falha.usaXmpExpoOverclockOu') } }));
    }
    if (pcie > 0) add(F('whea-pcie', 'video', 'media', t('cortex.da.falha.barramentoPcie', { pcie: tp('cortex.da.falha.errosCorrigidos', pcie) }), t('cortex.da.falha.comunicacaoPlacaVideoOuSsd'), { evidence: [t('cortex.da.falha.evento17', { pcie })], confidence: 'media', action: { how: t('cortex.da.falha.pcDesligadoTireEncaixeNovo') } }));
    if (events.firmwareLimit?.count) add(F('firmware-limite', 'processador', 'media', t('cortex.da.falha.firmwareLimitouProcessador', { total: tp('cortex.da.falha.vezes', events.firmwareLimit.count) }), t('cortex.da.falha.windowsRegistrouBiosReduziuVelocidade'), { evidence: [t('cortex.da.falha.evento37Processador', { total: events.firmwareLimit.count }), t('cortex.da.falha.ultimo', { last: shortDate(events.firmwareLimit.last) })], action: { how: profile.kind === 'laptop' ? t('cortex.da.falha.useTomadaCarregadorOriginalDeixe') : t('cortex.da.falha.limpePoeiraCoolerConfiraEle') } }));
    if (events.tdr?.count) {
      const drivers = (health.tdrDrivers || []).map((item) => `${TDR_VENDOR[item.driver.toLowerCase().replace(/\.sys$/, '')] || item.driver}: ${item.count}×`);
      add(F('driver-video-travou', 'video', events.tdr.count >= 3 ? 'alta' : 'media', t('cortex.da.falha.driverVideoTravouVoltou', { total: tp('cortex.da.falha.vezes', events.tdr.count) }), t('cortex.da.falha.telaPiscouOuFicouPreta'), { evidence: [...drivers, t('cortex.da.falha.ultimo', { last: shortDate(events.tdr.last) })], action: { how: t('cortex.da.falha.atualizeOuReinstaleLimpoDriver') } }));
    }
    const gpuCrashes = (health.crashes || []).filter((crash) => crash.modules.some((module) => GPU_DRIVER_MODULES.test(module)));
    if (gpuCrashes.length) add(F('crash-driver-video', 'video', 'media', t('cortex.da.falha.fechouSozinhoDriverVideo', { gpuCrashes: fmtList(gpuCrashes.map((crash) => crash.app).slice(0, 2)) }), t('cortex.da.falha.programaCaiuDentroDriverVideo'), { evidence: gpuCrashes.map((crash) => `${crash.app}: ${crash.count}× (${crash.modules.join(', ')})`) }));
    const otherCrashes = (health.crashes || []).filter((crash) => !gpuCrashes.includes(crash) && crash.count >= 3);
    if (otherCrashes.length) add(F('crashes', 'windows', 'baixa', t('cortex.da.falha.programasFecharamSozinhos', { otherCrashes: otherCrashes.slice(0, 3).map((crash) => crash.app).join(', ') }), t('cortex.da.falha.fechamentosRepetidosMesmoProgramaCostumam'), { evidence: otherCrashes.slice(0, 4).map((crash) => `${crash.app}: ${crash.count}× (${crash.modules.join(', ') || t('cortex.da.falha.moduloDesconhecido')})`), confidence: 'media' }));
    for (const device of (health.problemDevices || []).slice(0, 3)) add(F(`dispositivo-${device.name}`, 'windows', device.code === 28 ? 'media' : 'baixa', `${device.name}: ${device.code === 28 ? t('cortex.da.falha.semDriver') : t('cortex.da.falha.problema')}`, device.code === 28 ? t('cortex.da.falha.windowsEncontrouEstaPecaMas') : t('cortex.da.falha.gerenciadorDispositivosMarcaEstaPeca', { code: device.code }), { evidence: [t('cortex.da.falha.codigo2', { code: device.code })], action: { how: t('cortex.da.falha.instaleDriverFabricantePlacaMae'), settings: 'windowsupdate' } }));
    if (health.planGuid === POWER_SAVER) add(F('plano-economia', 'energia', 'media', t('cortex.da.falha.planoEnergiaEconomia'), t('cortex.da.falha.planoEconomiaLimitaVelocidadeProcessador'), { evidence: [t('cortex.da.falha.planoAtivoEconomiaEnergia')], action: { how: t('cortex.da.falha.troqueEquilibradoOtimizacao'), goto: 'maintenance' } }));
    if (health.overlayAc === OVERLAY_EFFICIENCY && (profile.kind === 'laptop' || profile.kind === 'handheld')) add(F('modo-energia', 'energia', 'baixa', t('cortex.da.falha.modoEnergiaMelhorEficienciaTomada'), t('cortex.da.falha.tomadaModoEficienciaSeguraProcessador'), { evidence: [t('cortex.da.falha.modoEnergiaTomadaMelhorEficiencia')], action: { how: t('cortex.da.falha.configuracoesSistemaEnergiaEscolhaEquilibrado'), settings: 'power' } }));
    if (Array.isArray(startup) && startup.length >= 15) add(F('inicializacao', 'windows', 'baixa', t('cortex.da.falha.programasAbremJuntoWindows', { startup: startup.length }), t('cortex.da.falha.cadaDisputaDiscoProcessadorHora'), { evidence: startup.slice(0, 6).map((item) => item.name), action: { how: t('cortex.da.falha.otimizacaoVejaListaTireNao'), goto: 'maintenance' } }));
    if ((events.updateFail?.count || 0) >= 3) add(F('update-falhou', 'windows', 'baixa', t('cortex.da.falha.atualizacoesWindowsFalharamVezes', { total: events.updateFail.count }), t('cortex.da.falha.atualizacaoFalhaVoltaBaixarTentar'), { evidence: [t('cortex.da.falha.ultimaFalha', { last: shortDate(events.updateFail.last) })], action: { how: t('cortex.da.falha.configuracoesWindowsUpdateContinuarReparo'), goto: 'maintenance' } }));
    const cpu = profile.cpu || {};
    if (cpu.dualCcdX3d && !health.vcacheService) add(F('x3d-driver', 'processador', 'media', t('cortex.da.falha.faltaOtimizador3dVCache', { model: cpu.model }), t('cortex.da.falha.nesteProcessadorSoMetadeNucleos'), { evidence: [t('cortex.da.falha.servico3dVCachePerformance')], action: { how: t('cortex.da.falha.instaleAmdChipsetSoftwareSite') } }));
    if (cpu.dualCcdX3d && health.gameBar === false) add(F('x3d-gamebar', 'processador', 'baixa', t('cortex.da.falha.barraJogoXboxNaoInstalada'), t('cortex.da.falha.windowsUsaBarraJogoSaber', { model: cpu.model }), { evidence: [t('cortex.da.falha.pacoteMicrosoftXboxgamingoverlayAusente')], action: { how: t('cortex.da.falha.instaleXboxGameBarPela') } }));
    if (cpu.vendor === 'AMD' && /^Ryzen/.test(cpu.family || '') && cpu.segment === 'desktop' && Array.isArray(health.software) && !health.software.some((name) => /AMD Chipset Software/i.test(name))) add(F('amd-chipset', 'processador', 'baixa', t('cortex.da.falha.driverChipsetAmdNaoEncontrado'), t('cortex.da.falha.driverChipsetTrazGerenciamentoEnergia'), { evidence: [t('cortex.da.falha.amdChipsetSoftwareNaoAparece')], confidence: 'baixa', action: { how: t('cortex.da.falha.baixeAmdChipsetSoftwareSite') } }));
    const bios = profile.board?.bios || {};
    const biosDate = Date.parse(bios.date || '');
    if (cpu.raptorRisk && Number.isFinite(biosDate) && biosDate < Date.parse('2024-09-01')) add(F('raptor-bios', 'processador', 'alta', t('cortex.da.falha.biosAntigaEsteIntel13'), t('cortex.da.falha.intelCorrigiuAtualizacaoBiosTensao', { cpu: Hardware.cpuTitle(cpu, { vendor: false }), date: fullDate(bios.date) }), { evidence: [Hardware.versionLine('BIOS', bios.version, bios.date), Hardware.cpuLine(cpu)], action: { how: t('cortex.da.falha.atualizeBiosPeloSiteFabricante') } }));
    if (health.ftpm?.suspeito === true) add(F('ftpm-engasgo', 'processador', 'media', t('cortex.da.falha.ftpmEngasgo'), t('cortex.da.falha.ftpmEngasgoDetalhe', { date: fullDate(health.ftpm.bios) }), { evidence: [Hardware.cpuLine(cpu), Hardware.versionLine('BIOS', bios.version, health.ftpm.bios), t('cortex.da.falha.ftpmTpmNoProcessador')], confidence: 'media', action: { how: t('cortex.da.falha.ftpmComo') } }));
    else if (cpu.socket === 'AM5' && Number.isFinite(biosDate) && biosDate < Date.parse('2023-05-01')) add(F('am5-bios', 'processador', 'media', t('cortex.da.falha.biosAm5AnteriorCorrecaoTensao'), t('cortex.da.falha.primeirasBiosPlataformaAm5Permitiam', { date: fullDate(bios.date) }), { evidence: [Hardware.versionLine('BIOS', bios.version, bios.date)], action: { how: t('cortex.da.falha.atualizeBiosPeloSiteFabricante2') } }));
    else if (Number.isFinite(biosDate) && now - biosDate > 4 * 365 * DAY && profile.kind === 'desktop') add(F('bios-antiga', 'processador', 'info', t('cortex.da.falha.bios', { date: String(bios.date).slice(0, 4) }), t('cortex.da.falha.atualizacoesBiosTrazemCorrecoesEstabilidade'), { evidence: [Hardware.versionLine('BIOS', bios.version, bios.date)], confidence: 'media' }));
    for (const adapter of profile.network || []) {
      if (adapter.kind === 'ethernet' && adapter.up && adapter.linkMbps && adapter.linkMbps <= 100 && adapter.gigabitCapable) add(F('rede-100', 'rede', 'media', t('cortex.da.falha.caboRedeMbSPlaca', { linkMbps: adapter.linkMbps }), t('cortex.da.falha.linkCaiu100MbS'), { evidence: [`${adapter.description}: ${adapter.linkMbps} Mb/s`], action: { how: t('cortex.da.falha.troqueCaboCat5eOuMelhor') } }));
      if (adapter.kind === 'wifi' && adapter.up && adapter.wifi) {
        if (finite(adapter.wifi.signal) && adapter.wifi.signal < 50) add(F('wifi-sinal', 'rede', 'baixa', t('cortex.da.falha.sinalWiFiFraco', { signal: adapter.wifi.signal }), t('cortex.da.falha.sinalFracoAumentaPingPerdas'), { evidence: [`${adapter.description}: ${adapter.wifi.signal}%`, adapter.wifi.band ? `${comma(adapter.wifi.band, Math.round(adapter.wifi.band * 10) === 24 ? 1 : 0)} GHz` : null], action: { how: t('cortex.da.falha.aproximePcRoteadorOuUse') } }));
        if (Math.round(adapter.wifi.band * 10) === 24 && /ac|ax|be/.test(adapter.wifi.standard || '')) add(F('wifi-24', 'rede', 'baixa', t('cortex.da.falha.wiFiFaixa24'), t('cortex.da.falha.suaPlacaAceita5Ghz'), { evidence: [`${adapter.description}: ${adapter.wifi.standard}, 2,4 GHz`], confidence: 'media', action: { how: t('cortex.da.falha.roteadorTemRede5Ghz') } }));
      }
    }
    if (profile.battery?.wear !== null && profile.battery?.wear >= 30) add(F('bateria', 'energia', 'info', t('cortex.da.falha.bateriaDesgaste', { wear: profile.battery.wear }), t('cortex.da.falha.bateriaSeguraMenosCargaQuando'), { evidence: [t('cortex.da.falha.capacidadeAtualWh', { fullWh: comma(profile.battery.fullWh, 0), designWh: comma(profile.battery.designWh, 0) })] }));
    if ((events.lowMemory?.count || 0) > 0) add(F('memoria-esgotou', 'memoria', 'media', t('cortex.da.falha.windowsAvisouMemoriaEsgotada', { total: tp('cortex.da.falha.vezes', events.lowMemory.count) }), t('cortex.da.falha.memoriaRamMaisPaginacaoChegou'), { evidence: [t('cortex.da.falha.ultimoAviso', { last: shortDate(events.lowMemory.last) })], action: { how: t('cortex.da.falha.fecheNaoUsaDuranteJogo') } }));
    if (!bugchecks && !unexpected && !(loss?.button >= 2) && !corrected && !events.tdr?.count && !((events.disk?.count || 0) + (events.storReset?.count || 0))) add(F('estavel', 'windows', 'ok', t('cortex.da.falha.nenhumaTelaAzulTravamentoDriver'), null));
  }
  const JEDEC_MAX = { DDR3: 1600, DDR4: 3200, DDR5: 5600 };
  /** Memória acima do padrão (perfil XMP/EXPO ou ajuste manual): é o primeiro suspeito em instabilidade. */
  function memoryOverclocked(memory = {}) {
    const top = JEDEC_MAX[memory.type];
    if (!finite(memory.configured) || !top) return false;
    if (memory.configured > top + 50) return true; // acima de qualquer padrão: perfil XMP/EXPO ou ajuste manual
    // Kit vendido com perfil, rodando na velocidade da caixa: o perfil está ligado.
    return Boolean(memory.xmpKnown && finite(memory.rated) && memory.configured >= memory.rated - 50 && memory.configured > { DDR3: 1333, DDR4: 2400, DDR5: 4800 }[memory.type]);
  }

  /* ---------------- Memória: o teste de estabilidade (worker memtest) ---------------- */
  function memtestFindings(memtest, profile, add) {
    if (!memtest || !finite(memtest.testedMB) || memtest.testedMB <= 0) return;
    const tested = mbText(memtest.testedMB * MB);
    const memory = profile.memory || {};
    const over = memoryOverclocked(memory);
    if (memtest.errors > 0) {
      const bits = (memtest.samples || []).map((sample) => sample.bits).filter(finite);
      const single = bits.length && bits.every((value) => value === 1);
      add(F('mem-teste-erros', 'memoria', 'alta', t('cortex.da.falha.memoriaErrouTeste', { errors: tp('cortex.da.falha.erros', memtest.errors) }), t('cortex.da.falha.graveiPadroesMemoriaConferiPalavra', { tested, over: over ? t('cortex.da.falha.memoriaEstaAcimaVelocidadePadrao') : t('cortex.da.falha.semPerfilMemoriaLigadoMais') }), {
        evidence: [t('cortex.da.falha.testados', { tested, passes: tp('cortex.da.falha.passadas', memtest.passes || 0) }), single ? t('cortex.da.falha.bitTrocadoVezTipicoInstabilidade') : bits.length ? t('cortex.da.falha.variosBitsTrocadosTipicoPente') : null, over ? t('cortex.da.falha.memoriaMtS', { configured: memory.configured }) : null],
        action: { how: over ? t('cortex.da.falha.biosDesligueXmpExpoOu') : t('cortex.da.falha.desliguePcTireEncaixeNovo') }
      }));
    } else if ((memtest.passes || 0) >= 2) {
      add(F('mem-teste-ok', 'memoria', 'ok', t('cortex.da.falha.memoriaSemErrosTeste', { tested, passes: tp('cortex.da.falha.passadas', memtest.passes) }), null));
    }
  }

  /* ---------------- Placa de vídeo sob carga (45 s) ---------------- */
  /**
   * Leituras a cada ~3 s com a placa trabalhando: nvidia-smi (temperatura, clock, energia, motivo do clock baixo) e,
   * nas outras marcas, o sensor do LibreHardwareMonitor. Devolve o pico, a queda de clock do começo para o fim e
   * quantas leituras o driver apontou freio por calor ou por energia.
   */
  function summarizeGpuStress({ samples = [], seconds = null, vendor = null } = {}) {
    const rows = samples.filter(Boolean);
    if (!rows.length) return null;
    const temps = rows.map((row) => row.temp);
    const clocks = rows.map((row) => row.clock).filter((value) => finite(value) && value > 0);
    const third = Math.max(1, Math.floor(clocks.length / 3));
    const start = avg(clocks.slice(0, third));
    const end = avg(clocks.slice(-third));
    return {
      seconds, vendor, samples: rows.length,
      tempStart: finite(temps[0]) ? Math.round(temps[0]) : null, tempPeak: finite(max(temps)) ? Math.round(max(temps)) : null,
      clockStart: finite(start) ? Math.round(start) : null, clockEnd: finite(end) ? Math.round(end) : null, clockMax: finite(max(clocks)) ? Math.round(max(clocks)) : null,
      dropPct: finite(start) && finite(end) && start > 0 && clocks.length >= 4 ? round(Math.max(0, (1 - end / start) * 100), 1) : null,
      powerPeak: finite(max(rows.map((row) => row.power))) ? Math.round(max(rows.map((row) => row.power))) : null,
      powerLimit: finite(max(rows.map((row) => row.powerLimit))) ? Math.round(max(rows.map((row) => row.powerLimit))) : null,
      thermalHits: rows.filter((row) => row.limits?.thermal).length, powerHits: rows.filter((row) => row.limits?.power).length,
      hotspot: finite(max(rows.map((row) => row.hotspot))) ? Math.round(max(rows.map((row) => row.hotspot))) : null
    };
  }
  function gpuStressFindings(stress, profile, add) {
    if (!stress || !finite(stress.tempPeak)) return;
    const gpu = (profile.gpus || []).find((item) => item.discrete) || (profile.gpus || [])[0] || {};
    const laptop = profile.kind === 'laptop' || profile.kind === 'handheld';
    const limit = gpu.vendor === 'AMD' ? 90 : laptop ? 87 : 84;
    const evidence = [t('cortex.da.falha.cDepoisSCarga', { tempPeak: stress.tempPeak, seconds: stress.seconds || 45 }), finite(stress.clockStart) && finite(stress.clockEnd) ? `clock: ${stress.clockStart} → ${stress.clockEnd} MHz` : null, finite(stress.powerPeak) ? (finite(stress.powerLimit) ? t('cortex.da.falha.energiaDeLimite', { pico: stress.powerPeak, limite: stress.powerLimit }) : t('cortex.da.falha.energia', { pico: stress.powerPeak })) : null, finite(stress.hotspot) ? t('cortex.da.falha.pontoMaisQuenteC', { hotspot: stress.hotspot }) : null];
    const how = laptop ? t('cortex.da.falha.useNotebookNumaSuperficieDura') : t('cortex.da.falha.limpePoeiraVentoinhasPlacaGabinete');
    if (stress.thermalHits >= 2 && finite(stress.dropPct) && stress.dropPct >= 6) add(F('gpu-calor', 'video', 'alta', t('cortex.da.falha.placaVideoFreandoCalorC', { tempPeak: stress.tempPeak }), t('cortex.da.falha.segundosCargaDriverReduziuClock', { seconds: stress.seconds || 45, dropPct: comma(stress.dropPct, 0) }), { evidence, action: { how } }));
    else if (stress.tempPeak >= limit) add(F('gpu-quente', 'video', 'media', t('cortex.da.falha.placaVideoChegaCMenos', { tempPeak: stress.tempPeak }), t('cortex.da.falha.estaPertoPontoElaComeca'), { evidence, action: { how } }));
    else if (stress.tempPeak <= limit - 10) add(F('gpu-temp-ok', 'video', 'ok', t('cortex.da.falha.placaVideoSobCargaC', { tempPeak: stress.tempPeak }), null));
  }

  /* ---------------- Disco: gravação de verdade (worker disktest) ---------------- */
  const DISK_FLOOR = { nvme: 400, ssd: 150, hdd: 40, usb: 15 };
  function diskTestFindings(test, profile, add) {
    if (!test || !finite(test.seqWriteMBs)) return;
    const disk = (profile.disks || []).find((item) => item.system) || (profile.disks || [])[0] || {};
    const kind = disk.kind || 'ssd';
    const floor = DISK_FLOOR[kind] ?? 100;
    const name = disk.model || t('cortex.da.falha.discoSistema');
    const lat = test.latency || {};
    const evidence = [t('cortex.da.falha.gravacaoContinuaMbSMb', { seqWriteMBs: Math.round(test.seqWriteMBs), sizeMB: test.sizeMB }), finite(lat.p50Ms) ? t('cortex.da.falha.gravacaoPequenaConfirmadaMsPior', { p50Ms: comma(lat.p50Ms, 1), maxMs: comma(lat.maxMs ?? lat.p99Ms, 0) }) : null];
    if (test.seqWriteMBs < floor && !profile.virtual) {
      add(F('disco-lento', 'disco', kind === 'hdd' ? 'media' : 'alta', t('cortex.da.falha.gravandoSoMbS', { name, seqWriteMBs: Math.round(test.seqWriteMBs) }), t('cortex.da.falha.esperadoBemMaisAcimaMb', { valor: { nvme: t('cortex.da.falha.ssdNvme'), ssd: t('cortex.da.falha.ssdSata'), hdd: t('cortex.da.falha.hd'), usb: t('cortex.da.falha.discoUsb') }[kind] || t('cortex.da.falha.esteTipoDisco'), floor }), { evidence, confidence: 'media', action: { how: t('cortex.da.falha.libereEspacoManutencaoLimpezaFeche'), goto: 'maintenance' } }));
    } else if (kind !== 'hdd' && finite(lat.maxMs) && lat.maxMs >= 400) {
      add(F('disco-engasgos', 'disco', 'baixa', t('cortex.da.falha.discoParouAteMsGravacoes', { maxMs: Math.round(lat.maxMs) }), t('cortex.da.falha.ssdSaudavelConfirmaGravacaoPequena'), { evidence, confidence: 'media', action: { how: t('cortex.da.falha.deixePeloMenos15Disco') } }));
    } else {
      add(F('disco-velocidade-ok', 'disco', 'ok', t('cortex.da.falha.discoSistemaGravandoMbS', { seqWriteMBs: Math.round(test.seqWriteMBs) }), null));
    }
  }
  Object.assign(ctx, {
    BUGCHECKS, bugcheckOf, diskTestFindings, gpuStressFindings, memoryOverclocked, memtestFindings,
    summarizeGpuStress, windowsFindings
  });
});
