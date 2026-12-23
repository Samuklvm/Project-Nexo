/*
 * Achados das peças e do sistema: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/achados'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtBytes, fmtDate } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { Hardware, MB, comma, finite, mbText, rateText, round } = ctx;
  /* ======================================================================================================
   * Achados
   * ==================================================================================================== */
  const SEVERITY_ORDER = { alta: 0, media: 1, baixa: 2, info: 3, ok: 4 };
  const F = (id, area, severity, title, detail, { evidence = [], confidence = 'alta', action = null, gain = null } = {}) => ({ id, area, severity, title, detail, evidence: evidence.filter(Boolean), confidence, action, gain });
  const POWER_SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';
  const OVERLAY_EFFICIENCY = '961cc777-2547-4f9d-8174-7d86181b8a7a';
  const GPU_DRIVER_MODULES = /^(nvwgf2umx|nvwgf2um|nvoglv64|nvd3dumx|nvlddmkm|atiumd64|atidxx64|amdxx64|amdvlk64|atig6pxx|igd10iumd64|igd12umd64|igxelpicd64|igc64)\.dll$/i;
  const TDR_VENDOR = { nvlddmkm: 'NVIDIA', amdkmdag: 'AMD', atikmdag: 'AMD', atikmpag: 'AMD', igdkmd64: 'Intel', igdkmdn64: 'Intel', igdkmdnd64: 'Intel' };

  function virtualFindings(profile, add) {
    if (profile.virtual) add(F('maquina-virtual', 'processador', 'info', t('cortex.da.achado.rodandoNumaMaquinaVirtual'), t('cortex.da.achado.pecasSistemaMostraSaoVirtuais'), { evidence: [[profile.system?.maker, profile.system?.model].filter(Boolean).join(' ') || t('cortex.da.achado.hipervisorDetectado')] }));
  }

  function memoryFindings(profile, health, add) {
    const memory = profile.memory || {};
    const chipset = profile.board?.chipset || null;
    const cpu = profile.cpu || {};
    const total = memory.totalBytes || health?.memory?.totalKB * 1024 || null;
    const gb = total ? total / 1024 ** 3 : null;
    const laptop = profile.kind === 'laptop' || profile.kind === 'handheld';
    // Plataforma de 3 ou 4 canais (X79/X99/X299, Xeon E5, LGA1356) com menos pentes que canais: parte da largura fica
    // parada. Só quando a placa tem slots para isso e não é o caso do canal único (que já tem o próprio aviso).
    const channels = cpu.memoryChannels || 2;
    const sticks = memory.modules?.length || 0;
    const roomForMore = memory.slots === null || memory.slots === undefined || memory.slots >= channels;
    const wideIncomplete = channels > 2 && sticks >= 2 && sticks < channels && roomForMore && memory.layout !== 'single';
    if (gb !== null && gb < 7.5) add(F('mem-pouca', 'memoria', 'alta', t('cortex.da.achado.poucaMemoria', { total: Hardware.gbText(total) }), t('cortex.da.achado.menos8GbWindowsNavegador'), { evidence: [t('cortex.da.achado.total', { total: Hardware.gbText(total) })], action: { how: memory.freeSlots ? t('cortex.da.achado.haPenteMesmoTipoResolve', { freeSlots: tp('cortex.da.achado.slotsLivres', memory.freeSlots), type: memory.type || 'DDR' }) : t('cortex.da.achado.aumentarMemoriaMelhoriaMaiorEfeito') } }));
    else if (gb !== null && gb < 15) add(F('mem-8gb', 'memoria', 'media', t('cortex.da.achado.memoriaMinimoJogosAtuais', { total: Hardware.gbText(total) }), t('cortex.da.achado.jogosLancados2023CaCostumam'), { evidence: [t('cortex.da.achado.total', { total: Hardware.gbText(total) })], confidence: 'media', action: { how: memory.freeSlots ? t('cortex.da.achado.haMaisPente', { freeSlots: tp('cortex.da.achado.slotsLivres', memory.freeSlots) }) : t('cortex.da.achado.trocarPrefira2PentesIguais') } }));
    if (memory.layout === 'single') {
      add(F('mem-canal-unico', 'memoria', 'media', t('cortex.da.achado.memoriaCanalUnico'), tp('cortex.da.achado.estaConfiguracaoMemoriaTrabalhaMetade', memory.modules.length), {
        evidence: [Hardware.memoryLine(memory), memory.slots ? tp('cortex.da.achado.slotsELivres', memory.freeSlots ?? 0, { slots: memory.slots }) : null], gain: t('cortex.da.achado.estimativaVariaJogo'),
        action: { how: memory.freeSlots ? t('cortex.da.achado.coloqueSegundoPenteIgualMesmo') : laptop ? t('cortex.da.achado.nesteNotebookNaoHaSlot') : t('cortex.da.achado.troque2PentesIguaisMesma') }
      }));
    } else if (memory.layout === 'same-channel') {
      add(F('mem-mesmo-canal', 'memoria', 'alta', t('cortex.da.achado.pentesParecemEstarMesmoCanal'), t('cortex.da.achado.slotsInformadosPertencemMesmoCanal', { modules: memory.modules.map((module) => module.slot).filter(Boolean).join(', '), modules2: memory.modules.length }), {
        evidence: memory.modules.map((module) => `${module.slot || '?'}${module.bank ? ' (' + module.bank + ')' : ''}: ${Hardware.gbText(module.capacityBytes)}`), confidence: 'media',
        action: { how: t('cortex.da.achado.pcDesligadoForaTomadaMova') }
      }));
    } else if ((memory.layout === 'dual' || memory.layout === 'quad') && !wideIncomplete) add(F('mem-canais-ok', 'memoria', 'ok', { 3: t('cortex.da.achado.memoriaTresCanais'), 4: t('cortex.da.achado.memoriaQuatroCanais') }[memory.channels] || (memory.layout === 'quad' ? t('cortex.da.achado.memoriaQuatroCanais') : t('cortex.da.achado.memoriaDualChannel')), null));
    if (wideIncomplete) add(F('mem-quad-incompleto', 'memoria', 'baixa', t('cortex.da.achado.plataformaCanaisUsandoSo', { channels, sticks }), t('cortex.da.achado.esteProcessadorTemCanaisMemoria', { cpu: Hardware.cpuTitle(cpu), channels, sticks }), {
      evidence: [Hardware.memoryLine(memory), memory.slots ? tp('cortex.da.achado.slotsELivres', memory.freeSlots ?? 0, { slots: memory.slots }) : null], confidence: 'media',
      action: { how: t('cortex.da.achado.completePentesIguaisMesmoModelo') }
    }));
    if (memory.layout === 'single-by-design') add(F('mem-canal-projeto', 'memoria', 'info', t('cortex.da.achado.memoriaCanalUnicoProjeto'), t('cortex.da.achado.esteProcessadorTemSoCanal'), { evidence: [Hardware.cpuLine(cpu)] }));

    if (memory.configured && memory.rated && memory.belowRated) {
      const kit = memory.modules.find((module) => module.ratedSource === 'codigo' && module.jedec === false);
      const locked = chipset && chipset.memOc === false;
      const profileName = cpu.vendor === 'AMD' ? (cpu.socket === 'AM5' ? t('cortex.da.achado.expoOuXmp') : t('cortex.da.achado.xmpDocpXmpBiosAlgumas')) : 'XMP';
      if (kit && !locked && !laptop) {
        add(F('mem-xmp', 'memoria', 'media', t('cortex.da.achado.memoriaAbaixoVelocidadeCaixaVez', { configured: memory.configured, rated: memory.rated }), tp('cortex.da.achado.pentesSaoVendidosMasEsta', memory.modules.length, { rated: memory.rated, cl: memory.cl ? ' CL' + memory.cl : '', configured: memory.configured, profileName }), {
          evidence: [t('cortex.da.achado.peloCodigoPente', { part: kit.part, rated: kit.rated }), t('cortex.da.achado.rodando', { configured: memory.configured }), chipset ? t('cortex.da.achado.chipsetAceitaPerfilMemoria', { id: chipset.id }) : null],
          gain: cpu.vendor === 'AMD' ? t('cortex.da.achado.processadoresRyzenGanhamMaisMedia') : t('cortex.da.achado.ganhoTipicoAlgunsMais10'),
          action: { how: t('cortex.da.achado.biosLiguePerfilSalvePc', { profileName, vendor: cpu.vendor === 'AMD' && cpu.socket === 'AM4' && memory.rated > 3600 ? ` ${t('cortex.da.achado.ryzenAm4Ate3600Fclk')}` : '', socket: cpu.socket === 'AM5' && memory.rated > 6400 ? ` ${t('cortex.da.achado.am560006400CostumaSer')}` : '' }) }
        }));
      } else if (kit && locked) {
        add(F('mem-travada', 'memoria', 'info', t('cortex.da.achado.placaTravaMemoria', { configured: memory.configured }), t('cortex.da.achado.penteAceitaMasChipsetNao', { rated: memory.rated, id: chipset.id }), { evidence: [t('cortex.da.achado.chipset', { vendor: chipset.vendor, id: chipset.id }), chipset.note] }));
      } else if (!kit && memory.modules.some((module) => module.spd && module.configured && module.configured < module.spd - 50)) {
        add(F('mem-abaixo-padrao', 'memoria', 'baixa', t('cortex.da.achado.memoriaAbaixoAtePadrao', { configured: memory.configured, rated: memory.rated }), t('cortex.da.achado.memoriaRodaAbaixoVelocidadePadrao'), { evidence: [Hardware.memoryLine(memory), chipset?.note], confidence: 'media', action: { how: t('cortex.da.achado.biosConfiraVelocidadeMemoriaDram') } }));
      }
    } else if (memory.configured && memory.rated && memory.xmpKnown && !memory.belowRated) add(F('mem-velocidade-ok', 'memoria', 'ok', t('cortex.da.achado.memoriaVelocidadeCaixa', { configured: memory.configured }), null));
    if (memory.mixed && memory.modules.length >= 2) add(F('mem-misturada', 'memoria', 'baixa', t('cortex.da.achado.pentesMemoriaDiferentes'), t('cortex.da.achado.pentesDiferentesPlacaUsaVelocidade'), { evidence: memory.modules.map((module) => `${module.slot || '?'}: ${Hardware.gbText(module.capacityBytes)} ${module.part || ''}`.trim()), confidence: 'media', action: { how: t('cortex.da.achado.pcEstaEstavelPodeDeixar') } }));
    const pagefile = health?.pagefile;
    if (pagefile && !pagefile.automatic && !(pagefile.files || []).length && gb !== null && gb <= 32) add(F('mem-sem-paginacao', 'memoria', 'media', t('cortex.da.achado.arquivoPaginacaoDesligado'), t('cortex.da.achado.semArquivoPaginacaoQuandoMemoria'), { evidence: [t('cortex.da.achado.memoriaSemPaginacao', { total: Hardware.gbText(total) })], action: { how: t('cortex.da.achado.painelControleSistemaConfiguracoesAvancadas') } }));
    // Com o SysMain desligado, a compressão nem pode ser ligada: um achado só, o que resolve os dois. No manual ele também não começa sozinho.
    const win11 = profile.os?.platform !== 'linux' && Number(profile.os?.build) >= 22000;
    if (win11 && [3, 4].includes(health?.sysmain)) add(F('mem-sysmain-desligado', 'memoria', 'baixa', t('cortex.da.achado.sysmainDesligado'), t('cortex.da.achado.sysmainDesligadoPorque'), { evidence: [t('cortex.da.achado.servicoDesativado')], action: { how: t('cortex.da.achado.sysmainComoLigar') } }));
    else if (health?.compression === false) add(F('mem-sem-compressao', 'memoria', 'baixa', t('cortex.da.achado.compressaoDesligada'), t('cortex.da.achado.compressaoDesligadaPorque'), { action: { how: t('cortex.da.achado.compressaoComoLigar') } }));
  }
  const pcieOfChipset = (chipset) => { const m = String(chipset?.pcie || '').match(/PCIe\s+(\d)\.0/); return m ? Number(m[1]) : null; };
  const rebarPlatform = (cpu) => (cpu?.vendor === 'Intel' && (cpu.generation >= 10 || /Ultra/.test(cpu.family || ''))) || (cpu?.vendor === 'AMD' && ['zen2', 'zen3', 'zen3+', 'zen4', 'zen5'].includes(cpu.zen));

  function videoFindings(profile, facts, load, add) {
    const gpus = profile.gpus || [];
    const discrete = gpus.filter((gpu) => gpu.discrete);
    const desktop = profile.kind === 'desktop' || profile.kind === 'aio' || profile.kind === 'minipc' || profile.kind === null;
    for (const gpu of gpus.filter((item) => item.basicDriver)) add(F('gpu-sem-driver', 'video', 'alta', t('cortex.da.achado.placaVideoSemDriver'), t('cortex.da.achado.windowsEstaUsandoAdaptadorVideo'), { evidence: [gpu.name], action: { how: t('cortex.da.achado.instaleDriverSiteFabricantePlaca'), settings: 'windowsupdate' } }));
    for (const display of profile.displays || []) {
      if (profile.os?.platform !== 'linux' && display.hz && display.maxHz && display.maxHz - display.hz >= 10) {
        add(F(`tela-hz-${display.name || display.adapter || 'monitor'}`, 'video', 'alta', t('cortex.da.achado.monitorHzMasEleAceita', { hz: display.hz, maxHz: display.maxHz }), t('cortex.da.achado.estaConfiguradoAbaixoTaxaMaxima', { name: display.name || t('cortex.da.achado.monitor'), width: display.width ? ` (${display.width}×${display.height})` : '', hz: display.hz }), {
          evidence: [Hardware.displayLine(display), display.output ? t('cortex.da.achado.ligado', { output: display.output }) : null],
          action: { how: t('cortex.da.achado.configuracoesSistemaTelaTelaAvancada', { maxHz: display.maxHz, output: display.output === 'HDMI' ? ` ${t('cortex.da.achado.opcaoNaoAparecerCaboHdmi')}` : '' }), settings: 'display' }
        }));
      } else if (display.hz && display.maxHz && display.hz >= display.maxHz - 2 && display.hz >= 100) add(F(`tela-hz-ok-${display.name || 'monitor'}`, 'video', 'ok', t('cortex.da.achado.monitorTaxaMaximaHz', { hz: display.hz }), null));
      if (desktop && discrete.length && display.onIntegrated && !display.internal) {
        add(F('tela-placa-mae', 'video', 'alta', t('cortex.da.achado.monitorEstaLigadoPlacaMae'), t('cortex.da.achado.estaSaidaVideoIntegradoNao', { name: display.name || t('cortex.da.achado.monitor'), adapter: display.adapter, name2: discrete[0].name }), {
          evidence: [t('cortex.da.achado.monitorLigado', { adapter: display.adapter }), t('cortex.da.achado.placaDedicada', { name: discrete[0].name })], action: { how: t('cortex.da.achado.passeCaboMonitorSaidaPlaca') }
        }));
      }
    }
    if ((profile.kind === 'laptop' || profile.kind === 'handheld') && discrete.length && gpus.some((gpu) => gpu.integrated)) add(F('gpu-hibrida', 'video', 'info', t('cortex.da.achado.notebookDuasPlacasVideo'), t('cortex.da.achado.windowsEscolhePlacaProgramaConfira', { name: discrete[0].name }), { evidence: gpus.map((gpu) => gpu.name), action: { how: t('cortex.da.achado.configuracoesSistemaTelaElementosGraficos'), settings: 'graphics' } }));
    for (const gpu of discrete) {
      const linkInfo = (load?.links || []).find((item) => item.name === gpu.name)?.link || gpu.link;
      const nv = gpu.vendor === 'NVIDIA' ? load?.gpu : null;
      // "Máximo" é o da PRÓPRIA placa (capacidade do dispositivo); o "max" do nvidia-smi já vem limitado pelo slot.
      const width = nv?.pcieWidth ?? linkInfo?.width ?? null;
      const maxWidth = linkInfo?.maxWidth ?? null;
      if (desktop && width && maxWidth && width < maxWidth) {
        add(F('gpu-linhas', 'video', 'alta', t('cortex.da.achado.placaVideoUsando', { width, maxWidth }), t('cortex.da.achado.estaMenosLinhasPcieSuporta', { name: gpu.name }), {
          evidence: [t('cortex.da.achado.linkAtual', { width }), t('cortex.da.achado.placaSuporta', { maxWidth })], confidence: 'media', gain: maxWidth >= 16 && width >= 8 ? t('cortex.da.achado.perdaPequenaX8MaiorX4') : null,
          action: { how: t('cortex.da.achado.pcDesligadoConfiraPlacaEsta') }
        }));
      }
      // O link PCIe só é julgado com a placa acordada (clock alto no nvidia-smi) e em PC de mesa: em notebook com duas
      // placas, o despertar por WebGL roda no vídeo integrado e a dedicada continua em repouso (PCIe 1.0).
      const awake = nv ? Number.isFinite(nv.clockMHz) && Number.isFinite(nv.clockMaxMHz) && nv.clockMHz >= nv.clockMaxMHz * 0.5 : false;
      const gen = desktop && awake ? nv.pcieGen ?? null : null;
      const maxGen = nv?.pcieGenMax ?? linkInfo?.maxGen ?? null;
      const platformGen = Math.min(...[profile.cpu?.pcie, pcieOfChipset(profile.board?.chipset), nv?.pcieGenHostMax].filter(finite));
      if (gen && maxGen && gen < maxGen) {
        if (finite(platformGen) && gen >= platformGen) {
          const whyPlatform = profile.cpu?.apuPcie3 ? t('cortex.da.achado.soTemPcie30', { cpu: Hardware.cpuTitle(profile.cpu, { vendor: false }) }) : t('cortex.da.achado.maximoDesteProcessadorPlacaMae');
          const widthNote = maxWidth && maxWidth <= 8 ? t('cortex.da.achado.comoPlacaUsaSoPerda', { maxWidth }) : t('cortex.da.achado.placasX16PerdaCostumaSer');
          add(F('gpu-pcie-plataforma', 'video', maxWidth && maxWidth <= 8 ? 'media' : 'info', t('cortex.da.achado.placaVideoPcie0Ela', { gen, maxGen }), `${whyPlatform} ${widthNote}`, { evidence: [t('cortex.da.achado.linkPlacaAcordadaPcie0', { gen }), t('cortex.da.achado.placaAceita0', { maxGen })], confidence: 'alta', action: { how: t('cortex.da.achado.limitePlataformaProcessadorOuPlaca') } }));
        } else {
          add(F('gpu-pcie-baixo', 'video', 'media', t('cortex.da.achado.placaVideoPcie0Placa', { gen, maxGen }), t('cortex.da.achado.placaTrabalhandoLinkDeveriaSubir'), { evidence: [t('cortex.da.achado.medidoDuranteTesteVideoPcie', { gen })], confidence: 'media', action: { how: t('cortex.da.achado.biosProcureVelocidadeSlotPcie') } }));
        }
      }
      if (gpu.driver?.ageDays !== null && gpu.driver?.ageDays > 270 && (gpu.vendor === 'NVIDIA' || gpu.vendor === 'AMD' || /\bArc\b/.test(gpu.family || ''))) add(F(`gpu-driver-${gpu.vendor}`, 'video', 'baixa', t('cortex.da.achado.driverVideoMesesAtras', { ageDays: Math.round(gpu.driver.ageDays / 30) }), t('cortex.da.achado.driversNovosTrazemCorrecoesGanhos'), { evidence: [t('cortex.da.achado.driver', { name: gpu.name, version: gpu.driver.version ? gpu.driver.version + ' ' : '', date: gpu.driver.date })], action: { how: t('cortex.da.achado.atualizePeloAppFabricanteOu', { vendor: gpu.vendor === 'NVIDIA' ? 'NVIDIA App' : gpu.vendor === 'AMD' ? 'AMD Software' : 'Intel Graphics Software' }) } }));
      if (gpu.legacyDriver && gpu.vendor === 'NVIDIA') add(F('gpu-legado', 'video', 'info', t('cortex.da.achado.fimAtualizacoesDriver', { family: gpu.family }), t('cortex.da.achado.nvidiaAnunciouSerie580Drivers'), { evidence: [gpu.name], confidence: 'media' }));
      if (gpu.needsRebar) {
        const bar = nv?.bar1MB ?? null;
        add(F('gpu-rebar-arc', 'video', 'media', t('cortex.da.achado.placaIntelArcConfirmeResizable'), t('cortex.da.achado.placasArcDependemResizableBar'), { evidence: [gpu.name, bar ? `BAR: ${bar} MB` : null], confidence: 'media', action: { how: t('cortex.da.achado.biosLigueAbove4gDecoding') } }));
      } else if (gpu.vendor === 'NVIDIA' && gpu.rebarCapable && nv?.bar1MB && nv.bar1MB <= 256 && gpu.vramBytes && gpu.vramBytes > 4 * 1024 ** 3 && rebarPlatform(profile.cpu)) {
        add(F('gpu-rebar', 'video', 'baixa', t('cortex.da.achado.resizableBarDesligado'), t('cortex.da.achado.resizableBarProcessadorEnxergaMemoria'), { evidence: [t('cortex.da.achado.janelaMemoriaBar1Mb', { bar1MB: nv.bar1MB }), t('cortex.da.achado.memoriaPlaca', { vramBytes: Hardware.gbText(gpu.vramBytes) })], confidence: 'alta', action: { how: t('cortex.da.achado.biosLigueAbove4gDecoding2') } }));
      } else if (gpu.vendor === 'NVIDIA' && nv?.bar1MB && gpu.vramBytes && nv.bar1MB * 1024 * 1024 >= gpu.vramBytes * 0.9) add(F('gpu-rebar-ok', 'video', 'ok', t('cortex.da.achado.resizableBarLigado'), null));
      if (gpu.vendor === 'AMD' && gpu.janelaBytes && gpu.vramBytes) {
        if (gpu.janelaBytes >= gpu.vramBytes * 0.9) add(F('gpu-rebar-ok', 'video', 'ok', t('cortex.da.achado.resizableBarLigado'), null));
        else if (gpu.rebarCapable && rebarPlatform(profile.cpu)) {
          add(F('gpu-rebar', 'video', 'baixa', t('cortex.da.achado.resizableBarDesligado'), t('cortex.da.achado.rebarAmd'), { evidence: [t('cortex.da.achado.rebarJanela', { janela: fmtBytes(gpu.janelaBytes) }), t('cortex.da.achado.memoriaPlaca', { vramBytes: Hardware.gbText(gpu.vramBytes) })], confidence: 'alta', action: { how: t('cortex.da.achado.biosLigueAbove4gDecoding2') } }));
        }
      }
      if ((gpu.family === 'GeForce RTX 40' || gpu.family === 'GeForce RTX 50') && facts && facts.hags === 1) {
        add(F('gpu-hags', 'video', 'baixa', t('cortex.da.achado.agendamentoGpuAceleradoHardwareDesligado'), t('cortex.da.achado.geracaoQuadrosDlssRtx40'), { evidence: [gpu.name, t('cortex.da.achado.opcaoDesligadaWindows')], action: { how: t('cortex.da.achado.configuracoesSistemaTelaElementosGraficos2'), settings: 'graphics' } }));
      }
    }
    if (facts && facts.historical === 1) add(F('gravacao-fundo', 'video', 'baixa', t('cortex.da.achado.gravacaoSegundoPlanoLigada'), t('cortex.da.achado.barraJogoGravaUltimosMinutos'), { evidence: [t('cortex.da.achado.gravarAconteceuLigado')], action: { how: t('cortex.da.achado.configuracoesJogosCapturasDesligueGravar'), settings: 'captures' } }));
    if (facts && facts.gameMode === 0) add(F('modo-jogo', 'video', 'baixa', t('cortex.da.achado.modoJogoWindowsDesligado'), t('cortex.da.achado.modoJogoSeguraAtualizacoesTarefas'), { evidence: [t('cortex.da.achado.modoJogoDesligado')], action: { how: t('cortex.da.achado.configuracoesJogosModoJogoLigue'), settings: 'gamemode' } }));
  }
  const shortDate = (iso) => { const at = Date.parse(String(iso || '')); return Number.isFinite(at) ? fmtDate(at, { day: '2-digit', month: '2-digit', ...semFuso(iso) }) : null; };
  // "2024-08-01" é um dia, não um instante: lido no fuso do Brasil, viraria 31/07.
  const semFuso = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? { timeZone: 'UTC' } : {});
  const fullDate = (iso) => { const at = Date.parse(String(iso || '')); return Number.isFinite(at) ? fmtDate(at, { day: '2-digit', month: '2-digit', year: 'numeric', ...semFuso(iso) }) : String(iso || ''); };

  function diskFindings(profile, health, drives, add) {
    const linux = profile.os?.platform === 'linux';
    const systemName = linux ? t('cortex.da.achado.sistema') : t('cortex.da.achado.windows');
    for (const disk of profile.disks || []) {
      if (disk.system && disk.kind === 'hdd' && !profile.virtual) add(F('disco-hd-sistema', 'disco', 'alta', (linux ? t('cortex.da.achado.sistemaEstaNumHdDisco') : t('cortex.da.achado.windowsEstaNumHdDisco')), t('cortex.da.achado.hdDezenasVezesMaisLento'), { evidence: [Hardware.diskLine(disk, systemName)], action: { how: t('cortex.da.achado.ssdMesmoSataInstaladoNele', { systemName }) } }));
      if (disk.health && !/healthy|saud/i.test(disk.health) && disk.kind !== 'usb') add(F(`disco-saude-${disk.model}`, 'disco', 'alta', t('cortex.da.achado.avisoSaude', { model: disk.model || t('cortex.da.achado.disco') }), t('cortex.da.achado.proprioDiscoEstaAvisandoPode'), { evidence: [t('cortex.da.achado.estadoInformado', { health: disk.health })], action: { how: t('cortex.da.achado.copieAgoraSeusArquivosOutro') } }));
      if (finite(disk.wear) && disk.wear >= 50) add(F(`disco-desgaste-${disk.model}`, 'disco', disk.wear >= 80 ? 'alta' : 'baixa', t('cortex.da.achado.desgaste', { model: disk.model || 'SSD', wear: disk.wear }), t('cortex.da.achado.ssdsTemLimiteGravacaoPerto'), { evidence: [t('cortex.da.achado.desgasteInformadoPeloSsd', { wear: disk.wear })], action: { how: t('cortex.da.achado.facaCopiaImportaPlanejeTroca') } }));
    }
    const nvmeDisks = (profile.disks || []).filter((disk) => disk.kind === 'nvme');
    for (const controller of profile.nvmeControllers || []) {
      const l = controller.link;
      if (!l) continue;
      if (l.width && l.maxWidth && l.width < l.maxWidth) add(F('nvme-linhas', 'disco', 'media', t('cortex.da.achado.ssdNvmeUsando', { width: l.width, maxWidth: l.maxWidth }), t('cortex.da.achado.ssdEstaNumSlotMenos'), { evidence: [controller.name, nvmeDisks.length === 1 ? nvmeDisks[0].model : null], confidence: 'media', action: { how: t('cortex.da.achado.manualPlacaDizQualSlot') } }));
      else if (l.gen && l.maxGen && l.gen < l.maxGen) add(F('nvme-pcie', 'disco', 'info', t('cortex.da.achado.ssdNvmePcie0Ele', { gen: l.gen, maxGen: l.maxGen }), t('cortex.da.achado.jogosDiferencaPequenaCarregamentosPouco', { id: profile.board?.chipset?.id === 'B550' ? t('cortex.da.achado.b550SoPrimeiroSlotM') : t('cortex.da.achado.slotOuPlacaMaeGeracao') }), { evidence: [controller.name, nvmeDisks.length === 1 ? nvmeDisks[0].model : null] }));
    }
    const events = health?.events || {};
    const diskErrors = (events.disk?.count || 0) + (events.storReset?.count || 0);
    if (diskErrors > 0) add(F('disco-erros', 'disco', diskErrors >= 3 ? 'alta' : 'media', t('cortex.da.achado.ultimos30Dias', { diskErrors: tp('cortex.da.achado.errosDisco', diskErrors) }), t('cortex.da.achado.windowsRegistrouFalhasLeituraGravacao'), { evidence: [events.disk?.count ? t('cortex.da.achado.discoSetorRuimErroPagina', { total: events.disk.count }) : null, events.storReset?.count ? t('cortex.da.achado.reiniciosControlador', { total: events.storReset.count }) : null, events.disk?.last || events.storReset?.last ? t('cortex.da.achado.ultimo', { last: shortDate(events.disk?.last || events.storReset?.last) }) : null], action: { how: t('cortex.da.achado.facaCopiaImportaSsdHd'), goto: 'maintenance' } }));
    if (events.ntfs?.count) add(F('disco-ntfs', 'disco', 'media', t('cortex.da.achado.sistemaArquivosTemErros'), t('cortex.da.achado.windowsEncontrouEstruturaCorrompidaDisco'), { evidence: [t('cortex.da.achado.avisoSNtfs', { total: events.ntfs.count })], action: { how: t('cortex.da.achado.rodeVerificacaoDiscoChkdskManutencao'), goto: 'maintenance' } }));
    const system = (drives || []).find((drive) => drive.system) || (drives || [])[0];
    if (system && finite(system.sizeBytes) && finite(system.freeBytes) && system.sizeBytes > 0) {
      const freePct = (system.freeBytes / system.sizeBytes) * 100;
      if (freePct < 10 || system.freeBytes < 15 * 1024 ** 3) add(F('disco-cheio', 'disco', freePct < 5 ? 'alta' : 'media', t('cortex.da.achado.discoSistemaQuaseCheioLivres', { freeBytes: mbText(system.freeBytes) }), t('cortex.da.achado.poucoEspacoAtualizacoesFalhamArquivo'), { evidence: [t('cortex.da.achado.livre', { freePct: comma(freePct, 0), driveLetter: system.driveLetter ? system.driveLetter + ':' : t('cortex.da.achado.discoSistema') })], action: { how: t('cortex.da.achado.limpezaSeguraNexoLiberaTemporarios'), goto: 'maintenance' } }));
    }
  }

  /** Saúde no Linux: erros do kernel (quando o diário é legível), unidades com falha e reinício pendente. */
  function linuxFindings(health, add) {
    const events = health.events || {};
    const nucleo = Boolean(health.rebootPending?.motivos?.includes('nucleo'));
    if (health.rebootPending?.update || nucleo) add(F('reinicio-pendente', 'windows', 'media', t('cortex.da.achado.sistemaEstaEsperandoReiniciar'), t('cortex.da.achado.atualizacaoKernelOuBibliotecasSo'), { evidence: [health.rebootPending.update ? '/var/run/reboot-required' : t('cortex.reinicio.motivo.nucleo')], action: { how: t('cortex.da.achado.reinicieQuandoPuder') } }));
    if (!health.journalReadable) { add(F('diario-linux', 'windows', 'info', t('cortex.da.achado.diarioKernelNaoPodeSer'), t('cortex.da.achado.semEleErrosHardwareDisco'), {})); return; }
    if (events.mce) add(F('linux-mce', 'processador', 'alta', t('cortex.da.achado.processadorOuMemoriaMce', { mce: tp('cortex.da.achado.errosHardware', events.mce) }), t('cortex.da.achado.kernelRegistrouErrosMaquinaSinal'), { evidence: [t('cortex.da.achado.linhaSDiario30Dias', { mce: events.mce })] }));
    if (events.pcieAer) add(F('linux-aer', 'video', 'media', t('cortex.da.achado.barramentoPcieAer', { pcieAer: tp('cortex.da.achado.erros', events.pcieAer) }), t('cortex.da.achado.comunicacaoPlacaVideoOuSsd'), { evidence: [t('cortex.da.achado.linhaSDiario', { pcieAer: events.pcieAer })], confidence: 'media' }));
    if (events.gpuHang) add(F('linux-gpu', 'video', 'media', t('cortex.da.achado.driverVideoTravou', { gpuHang: tp('cortex.da.achado.vezes', events.gpuHang) }), t('cortex.da.achado.kernelRegistrouTravamentoOuTempo'), { evidence: [t('cortex.da.achado.linhaSDiario2', { gpuHang: events.gpuHang })] }));
    if (events.diskIo) add(F('linux-disco', 'disco', 'alta', t('cortex.da.achado.ultimos30Dias2', { diskIo: tp('cortex.da.achado.errosDisco', events.diskIo) }), t('cortex.da.achado.falhasLeituraGravacaoOuErros'), { evidence: [t('cortex.da.achado.linhaSDiario3', { diskIo: events.diskIo })] }));
    if ((health.failedUnits || []).length) add(F('linux-unidades', 'windows', 'baixa', `${tp('cortex.da.achado.servicosFalha', health.failedUnits.length)}`, t('cortex.da.achado.servicosSistemaNaoConseguiramIniciar'), { evidence: health.failedUnits.slice(0, 5) }));
    if (!events.mce && !events.pcieAer && !events.gpuHang && !events.diskIo) add(F('estavel', 'windows', 'ok', t('cortex.da.achado.nenhumErroHardwareDiscoOu'), null));
  }

  function backgroundFindings(observation, profile, add) {
    if (!observation) return;
    const system = observation.system || {};
    const totalBytes = profile.memory?.totalBytes || null;
    for (const program of (observation.background || []).filter((item) => item.impact === 'alto' || item.impact === 'medio').slice(0, 6)) {
      const peak = program.cpuPeak >= program.cpuAvg * 2 && program.cpuPeak >= 10 ? ` ${t('cortex.da.achado.picos', { cpuPeak: Math.round(program.cpuPeak) })}` : '';
      const engine = program.engine ? ` (${program.engine})` : '';
      const parts = [program.cpuAvg >= 1 ? t('cortex.da.achado.processadorMedia', { cpuAvg: comma(program.cpuAvg, 1), peak }) : null, program.ioAvg >= MB ? t('cortex.da.achado.discoTaxa', { taxa: rateText(program.ioAvg) }) : null, program.gpuAvg >= 2 ? t('cortex.da.achado.placaVideo', { gpuAvg: comma(program.gpuAvg, 1), engine }) : null].filter(Boolean);
      const suffix = program.label.toLowerCase() === program.name.toLowerCase() ? '' : ` (${program.name})`;
      const label = program.kind === 'desconhecido' ? program.name : program.label + suffix;
      add(F(`fundo-${program.name}`, 'fundo', program.impact === 'alto' ? 'alta' : 'media', t('cortex.da.achado.pesandoTras', { label }), program.tip || (program.kind === 'desconhecido' ? t('cortex.da.achado.programaEuNaoReconhecoFicou', { name: program.name }) : null), {
        evidence: [parts.join(' · '), program.count > 1 ? t('cortex.da.achado.processos', { total: program.count }) : null, program.services ? t('cortex.da.achado.servicos', { services: program.services.join(', ') }) : null],
        confidence: program.spiky ? 'media' : 'alta', action: program.protect ? null : { how: program.kind === 'desconhecido' ? t('cortex.da.achado.abraGerenciadorTarefasVer') : null, settings: program.settings || null, goto: program.goto || null, taskManager: !program.settings && !program.goto }
      }));
    }
    for (const program of (observation.background || []).filter((item) => item.impact === 'presenca' || item.impact === 'memoria').slice(0, 4)) {
      const share = totalBytes ? ` ${t('cortex.da.achado.memoria', { memBytes: Math.round((program.memBytes / totalBytes) * 100) })}` : '';
      add(F(`fundo-presenca-${program.name}`, 'fundo', 'baixa', program.impact === 'memoria' ? t('cortex.da.achado.ocupandoMemoria', { label: program.label, memBytes: mbText(program.memBytes) }) : t('cortex.da.achado.abertoSegundoPlano', { label: program.label }), program.tip, { evidence: [program.impact === 'memoria' ? mbText(program.memBytes) + share : t('cortex.da.achado.poucoUsoAgoraMasTipo')], confidence: 'media', action: program.protect ? null : { settings: program.settings || null, goto: program.goto || null } }));
    }
    if (finite(system.dpcAvg) && (system.dpcAvg >= 2.5 || (system.dpcPeak || 0) >= 8)) add(F('dpc', 'fundo', system.dpcAvg >= 5 ? 'alta' : 'media', t('cortex.da.achado.driversInterrompendoProcessadorLatenciaDpc'), t('cortex.da.achado.parteTempoProcessadorVaiChamadas'), { evidence: [t('cortex.da.achado.dpcMediaPicos', { dpcAvg: comma(system.dpcAvg, 1), dpcPeak: comma(system.dpcPeak || 0, 1) }), finite(system.irqAvg) ? t('cortex.da.achado.interrupcoes', { irqAvg: comma(system.irqAvg, 1) }) : null], confidence: 'media', action: { how: t('cortex.da.achado.atualizeDriversRedeSomChipset') } }));
    const total = totalBytes ? totalBytes / MB : null;
    if (finite(system.hardFaultsAvg) && system.hardFaultsAvg >= 300 && finite(system.availMBMin) && (system.availMBMin < 1024 || (total && system.availMBMin < total * 0.1))) add(F('memoria-acabando', 'memoria', 'alta', t('cortex.da.achado.memoriaEstaAcabandoAgora'), t('cortex.da.achado.windowsEstaLendoDiscoDeveria'), { evidence: [t('cortex.da.achado.leiturasDiscoSegundoMemoria', { hardFaultsAvg: Math.round(system.hardFaultsAvg) }), t('cortex.da.achado.menorMemoriaLivreMb', { availMBMin: Math.round(system.availMBMin) })] }));
    if (finite(system.commitPct) && system.commitPct >= 90) add(F('memoria-virtual', 'memoria', 'media', t('cortex.da.achado.memoriaVirtual', { commitPct: Math.round(system.commitPct) }), t('cortex.da.achado.quaseTodoEspacoMemoriaRam'), { evidence: [t('cortex.da.achado.limite', { commitPct: Math.round(system.commitPct) })], action: { how: t('cortex.da.achado.fecheProgramasNaoEstaUsando'), taskManager: true } }));
    if (finite(system.diskBusyAvg) && system.diskBusyAvg >= 70) {
      const top = (observation.background || []).slice().sort((a, b) => b.ioAvg - a.ioAvg)[0];
      add(F('disco-ocupado', 'disco', 'media', t('cortex.da.achado.discoOcupadoTempo', { diskBusyAvg: Math.round(system.diskBusyAvg) }), t('cortex.da.achado.discoSempreOcupadoAbrirQualquer'), { evidence: [top && top.ioAvg >= MB ? t('cortex.da.achado.maisQuemUsa', { label: top.label, ioAvg: rateText(top.ioAvg) }) : null, finite(system.diskQueueAvg) ? t('cortex.da.achado.filaMedia', { diskQueueAvg: comma(system.diskQueueAvg, 1) }) : null], action: { how: t('cortex.da.achado.vejaGerenciadorTarefasAbaProcessos'), taskManager: true } }));
    }
    const others = finite(system.cpuOthersAvg) ? system.cpuOthersAvg : system.cpuAvg;
    if (finite(others) && others >= 25 && !(observation.games || []).length) add(F('pc-ocupado', 'fundo', 'media', t('cortex.da.achado.processadorSemNenhumJogoAberto', { others: Math.round(others) }), t('cortex.da.achado.paradoPcSaudavelFicaAbaixo'), { evidence: [t('cortex.da.achado.mediaDuranteSSemContar', { others: Math.round(others), seconds: observation.seconds })] }));
    if (!(observation.background || []).some((item) => item.impact === 'alto' || item.impact === 'medio') && !(finite(system.dpcAvg) && system.dpcAvg >= 2.5)) add(F('fundo-limpo', 'fundo', 'ok', t('cortex.da.achado.nadaPesandoTras'), null));
  }

  /** Limite de temperatura (TjMax): Intel 100 °C; Ryzen 95 °C, menos os de desktop Zen 2/3 com 8 núcleos ou mais (90 °C). */
  function tjMaxOf(cpu) {
    const c = cpu || {};
    if (c.vendor !== 'AMD') return 100;
    // FX, Phenom II, Athlon antigos e APU série A medem bem mais baixo (limite de ~61–74 °C na especificação).
    if (!c.zen && /(?:^(FX|Phenom|Athlon II|A\d{1,2}$))|Kabini|K10|Kaveri|Bristol|Trinity|Richland|Llano/i.test(`${c.family || ''} ${c.architecture || ''}`)) return 70;
    return c.segment === 'desktop' && ['zen2', 'zen3'].includes(c.zen) && !c.apuPcie3 && (c.cores || 0) >= 8 ? 90 : 95;
  }

  function loadFindings(load, profile, facts, onBattery, add) {
    if (!load) return;
    const profileLaptopHow = profile.kind === 'laptop' || profile.kind === 'handheld' ? t('cortex.da.achado.useTomadaModoEnergiaMelhor') : t('cortex.da.achado.confiraPlanoEnergiaEquilibradoOu');
    const cpu = profile.cpu || {};
    const laptop = profile.kind === 'laptop' || profile.kind === 'handheld';
    const tj = tjMaxOf(cpu);
    const peak = load.temps?.cpuPeak;
    const drop = load.clock?.dropPct;
    if (finite(peak)) {
      if (peak >= tj - 3 && finite(drop) && drop >= 8) add(F('cpu-freio-calor', 'processador', 'alta', t('cortex.da.achado.processadorFreandoCalorC', { peak: Math.round(peak) }), t('cortex.da.achado.segundosCargaProcessadorChegouPerto', { multiSeconds: load.multiSeconds || 12, tj, drop: comma(drop, 0) }), { evidence: [t('cortex.da.achado.cPico', { peak: Math.round(peak) }), t('cortex.da.achado.clockMhz', { startMHz: load.clock.startMHz, endMHz: load.clock.endMHz })], action: { how: laptop ? t('cortex.da.achado.limpeSaidasArUseNotebook') : t('cortex.da.achado.confiraCoolerEstaBemPreso') } }));
      else if (peak >= tj - 3 && !(['zen4', 'zen5'].includes(cpu.zen) && cpu.segment === 'desktop')) add(F('cpu-quente', 'processador', 'media', t('cortex.da.achado.processadorChegaCCarga', { peak: Math.round(peak) }), t('cortex.da.achado.estaPertoLimiteDeleC', { tj }), { evidence: [t('cortex.da.achado.cPico', { peak: Math.round(peak) }), finite(load.temps.cpuIdle) ? t('cortex.da.achado.grausParado', { temp: Math.round(load.temps.cpuIdle) }) : null], confidence: 'media' }));
      else if (['zen4', 'zen5'].includes(cpu.zen) && cpu.segment === 'desktop' && peak >= 85) add(F('cpu-zen4-95', 'processador', 'info', t('cortex.da.achado.cCargaNormalNesteRyzen', { peak: Math.round(peak) }), t('cortex.da.achado.ryzen70009000DesktopSobem'), { evidence: [t('cortex.da.achado.cPico', { peak: Math.round(peak) })] }));
      else if (peak < tj - 15) add(F('cpu-temp-ok', 'processador', 'ok', t('cortex.da.achado.temperaturaProcessadorSobCargaC', { peak: Math.round(peak) }), null));
    }
    const limits = load.limits || {};
    if (finite(limits.maxFreqAvg) && limits.maxFreqAvg < 97) add(F('cpu-limitado', 'processador', 'media', t('cortex.da.achado.processadorLimitadoFrequenciaMaxima', { maxFreqAvg: Math.round(limits.maxFreqAvg) }), onBattery ? t('cortex.da.achado.bateriaWindowsNotebookSeguramProcessador') : t('cortex.da.achado.duranteTesteWindowsOuBios'), { evidence: [t('cortex.da.achado.frequenciaMaximaPermitidaMedia', { maxFreqAvg: Math.round(limits.maxFreqAvg) }), finite(limits.perfLimitPeak) && limits.perfLimitPeak > 0 ? t('cortex.da.achado.limiteDesempenhoAte', { perfLimitPeak: Math.round(limits.perfLimitPeak) }) : null, onBattery ? t('cortex.da.achado.bateriaDuranteAnalise') : null], confidence: 'media', action: onBattery ? null : { how: t('cortex.da.achado.otimizacaoConfiraPlanoEnergiaLaboratorio'), goto: 'maintenance' } }));
    else if (finite(limits.perfLimitPeak) && limits.perfLimitPeak >= 10) add(F('cpu-limite-desempenho', 'processador', 'baixa', t('cortex.da.achado.limiteDesempenhoAteDuranteCarga', { perfLimitPeak: Math.round(limits.perfLimitPeak) }), t('cortex.da.achado.processadorAvisouEstavaSendoSegurado'), { evidence: [t('cortex.da.achado.limiteDesempenhoAte2', { perfLimitPeak: Math.round(limits.perfLimitPeak) })], confidence: 'media', action: { how: profileLaptopHow } }));
    const gpu = load.gpu;
    if (gpu?.limits?.thermal) add(F('gpu-calor', 'video', 'media', t('cortex.da.achado.placaVideoFreandoCalor'), t('cortex.da.achado.driverInformouReduziuClockPlaca'), { evidence: [finite(gpu.clockMHz) ? t('cortex.da.achado.clockMhz2', { clockMHz: gpu.clockMHz, clockMaxMHz: gpu.clockMaxMHz }) : null, finite(load.temps?.gpuPeak) ? `${Math.round(load.temps.gpuPeak)} °C` : null], action: { how: t('cortex.da.achado.limpeVentoinhasPlacaMelhoreFluxo') } }));
    if (onBattery) add(F('na-bateria', 'energia', 'info', t('cortex.da.achado.analiseFeitaBateria'), t('cortex.da.achado.numerosCargaClockFicamMenores'), {}));
  }

  /** Compara com a análise anterior do mesmo PC: pontuação, temperatura, achados que sumiram e peças trocadas. */
  function compareRuns(current, previous) {
    if (!previous || !current) return null;
    const out = { at: previous.at, changes: [], resolved: [], appeared: [] };
    if (previous.fingerprint && current.fingerprint && previous.fingerprint !== current.fingerprint) {
      const diff = [];
      const igual = (part) => String(part || '').replace(',', '.'); // "15,9 GB" e "15.9 GB" são a mesma peça em idiomas diferentes
      for (const key of ['cpu', 'board', 'memory', 'gpu', 'disk']) if (igual(previous.parts?.[key]) !== igual(current.parts?.[key])) diff.push({ key, before: previous.parts?.[key] || null, after: current.parts?.[key] || null });
      out.hardware = diff;
    }
    // Na bateria um notebook rende menos de propósito: comparar desempenho só entre análises nas mesmas condições.
    const comparable = Boolean(current.onBattery) === Boolean(previous.onBattery);
    const pct = (a, b) => (comparable && finite(a) && finite(b) && b > 0 ? round(((a - b) / b) * 100, 1) : null);
    const multi = pct(current.scores?.multi, previous.scores?.multi);
    const single = pct(current.scores?.single, previous.scores?.single);
    if (multi !== null) out.changes.push({ key: 'multi', label: t('cortex.da.achado.processadorTodosNucleos'), pct: multi });
    if (single !== null) out.changes.push({ key: 'single', label: t('cortex.da.achado.processadorNucleo'), pct: single });
    if (comparable && finite(current.temps?.cpuPeak) && finite(previous.temps?.cpuPeak)) out.changes.push({ key: 'temp', label: t('cortex.da.achado.temperaturaProcessadorCarga'), delta: Math.round(current.temps.cpuPeak - previous.temps.cpuPeak) });
    const before = new Set((previous.findings || []).filter((item) => item.severity !== 'ok' && item.severity !== 'info').map((item) => item.id));
    const now = new Set((current.findings || []).filter((item) => item.severity !== 'ok' && item.severity !== 'info').map((item) => item.id));
    out.resolved = (previous.findings || []).filter((item) => before.has(item.id) && !now.has(item.id)).map((item) => item.title).slice(0, 6);
    out.appeared = (current.findings || []).filter((item) => now.has(item.id) && !before.has(item.id)).map((item) => item.title).slice(0, 6);
    return out;
  }

  function comparisonFindings(comparison, add) {
    if (!comparison) return;
    const multi = comparison.changes.find((item) => item.key === 'multi');
    const temp = comparison.changes.find((item) => item.key === 'temp');
    if (!comparison.hardware?.length && multi && multi.pct <= -10) add(F('desempenho-caiu', 'processador', 'media', t('cortex.da.achado.processadorMaisLentoAnalise', { pct: comma(-multi.pct, 0), at: shortDate(comparison.at) }), temp && temp.delta >= 5 ? t('cortex.da.achado.cMaisQuentePoeiraCooler', { delta: temp.delta }) : t('cortex.da.achado.podeSerAlgoNovoRodando'), { evidence: [t('cortex.da.achado.todosNucleos', { pct: comma(multi.pct, 1) }), temp ? t('cortex.da.achado.temperaturaCargaC', { delta: temp.delta >= 0 ? '+' : '', delta2: temp.delta }) : null], confidence: 'media', action: { how: temp && temp.delta >= 5 ? t('cortex.da.achado.limpePoeiraCoolerVentoinhasPasta') : t('cortex.da.achado.vejaMudouDesdeUltimaAnalise') } }));
    if (comparison.hardware?.length) add(F('peca-nova', 'processador', 'info', t('cortex.da.achado.pecaTrocadaDesdeUltimaAnalise'), t('cortex.da.achado.nexoAtualizouPerfilDestePc'), { evidence: comparison.hardware.map((item) => `${item.before || '—'} → ${item.after || '—'}`) }));
  }
  Object.assign(ctx, {
    F, GPU_DRIVER_MODULES, OVERLAY_EFFICIENCY, POWER_SAVER, SEVERITY_ORDER, TDR_VENDOR, backgroundFindings,
    compareRuns, comparisonFindings, diskFindings, fullDate, linuxFindings, loadFindings, memoryFindings, shortDate, tjMaxOf,
    videoFindings, virtualFindings
  });
});
