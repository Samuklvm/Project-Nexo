/*
 * Base de conhecimento de peças: o Nexo ENTENDE a peça, não só lê o nome. Em vez de uma lista de modelos (que nunca
 * está completa), decodifica a nomenclatura dos fabricantes: geração e arquitetura do processador, chipset da placa-mãe,
 * velocidade nominal da memória pelo código do pente, família da placa de vídeo. E cruza com o que o próprio sistema
 * informa (canais da memória, link PCIe real, modos do monitor). Peça que não reconheço continua analisada pelo que
 * o sistema mostra dela, com `known: false`.
 * Funções puras: a coleta fica em electron/deep-scan.cjs.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory([require('./hardware-kb/processador.js'), require('./hardware-kb/amd-e-chipset.js'), require('./hardware-kb/memoria.js'), require('./hardware-kb/telas-discos-rede.js')]);
  else root.NexoHardware = factory(['processador', 'amd-e-chipset', 'memoria', 'telas-discos-rede'].map((nome) => root.NexoPartes[`hardware-kb/${nome}`]));
})(typeof self !== 'undefined' ? self : this, function (partes) {
  const { t, tp, fmtNumber, fmtList } = typeof module === 'object' && module.exports ? require('./i18n.js') : self.NexoI18n;
  const ctx = {};
  partes.forEach((instalar) => instalar(ctx)); // processador, amd-e-chipset, memoria, telas-discos-rede
  const {
    CHIPSETS, LAYOUT_TEXT, MEM_TYPES, ageDays, boardLine, channelOf, cleanName, cpuLine, cpuTitle, decodeChipset,
    decodeCpu, decodeDisk, decodeDisplay, decodeGpu, decodeLink, decodeMemory, decodeNetwork, decodeOs,
    decodeSystem, diskLine, displayLine, gbText, gpuLine, identify, maker, memoryLine, ratedFromPart, shortNames, versionLine
  } = ctx;

  /* ======================================================================================================
   * O que cada peça significa (o "entender o setup"): limites, recursos e o caminho de upgrade
   * ==================================================================================================== */
  const UPGRADE = {
    get AM4() { return t('cortex.hw.nota.fimLinhaPlataformaMaisRapido'); },
    get AM5() { return t('cortex.hw.nota.plataformaCaminhoUpgradeRyzen7000'); },
    get LGA1700() { return t('cortex.hw.nota.aceitaAte14GeracaoIntel'); },
    get LGA1200() { return t('cortex.hw.nota.aceitaAte11GeracaoIntel'); },
    get 'LGA1151 v2'() { return t('cortex.hw.nota.aceitaAte9GeracaoIntel'); }, get LGA1151() { return t('cortex.hw.nota.aceitaAte7GeracaoIntel'); }, get LGA1150() { return t('cortex.hw.nota.aceitaAte45Geracao'); },
    get LGA1851() { return t('cortex.hw.nota.coreUltraSerie2Desktop'); }
  };
  const pcieLink = (link) => t('cortex.hw.nota.pcieAceita', { gen: link.gen || '?', width: link.width || '?', maxGen: link.maxGen, maxWidth: link.maxWidth || '?' });
  function traits(profile) {
    const p = profile || {};
    const out = { cpu: [], board: [], memory: [], gpu: [], disk: [], network: [], windows: [] };
    const cpu = p.cpu || {};
    if (cpu.hybrid) out.cpu.push(t('cortex.hw.nota.nucleosPDesempenhoEficienciaAgendador'));
    if (cpu.efficiencyOnly) out.cpu.push(t('cortex.hw.nota.soNucleosEficienciaBomTarefas'));
    if (cpu.x3d && cpu.dualCcdX3d) out.cpu.push(t('cortex.hw.nota.cache3dSoMetadeNucleos'));
    else if (cpu.x3d) out.cpu.push(cpu.zen === 'zen5' ? t('cortex.hw.nota.cache3dGanhaMuitoJogos') : t('cortex.hw.nota.cache3dGanhaMuitoJogos2'));
    if (cpu.unlocked === true && !cpu.x3d) out.cpu.push(t('cortex.hw.nota.multiplicadorDestravadoAceitaOverclockPlaca'));
    if (cpu.igpu === false) out.cpu.push(t('cortex.hw.nota.semVideoIntegradoPcDepende'));
    if (cpu.apuPcie3) out.cpu.push(t('cortex.hw.nota.pcie30SlotPlaca'));
    if (['zen4', 'zen5'].includes(cpu.zen) && cpu.segment === 'desktop') out.cpu.push(t('cortex.hw.nota.sobeAte95CSob'));
    if (cpu.raptorRisk) out.cpu.push(t('cortex.hw.nota.1314GeracaoAltoConsumo'));
    if (cpu.memoryTypes?.length) out.cpu.push(t('cortex.hw.nota.memoriaSuportada', { memoryTypes: fmtList(cpu.memoryTypes, 'disjunction') }));
    const socket = cpu.socket || p.board?.chipset?.socket;
    if (UPGRADE[socket] && p.kind !== 'laptop') out.cpu.push(t('cortex.hw.nota.soquete', { socket, nota: UPGRADE[socket] }));
    const chip = p.board?.chipset;
    if (chip) {
      out.board.push(t('cortex.hw.nota.processadores', { cpus: chip.cpus }));
      out.board.push([chip.ddr, chip.pcie].filter(Boolean).join('; '));
      out.board.push(`${chip.cpuOc ? t('cortex.hw.nota.aceitaOverclockProcessador') : t('cortex.hw.nota.semOverclockProcessador')}; ${chip.memOc === false ? t('cortex.hw.nota.memoriaPresaVelocidadeOficial') : t('cortex.hw.nota.aceitaPerfilMemoriaXmpExpo')}`);
      // A nota da B550 (PCIe 3.0 com Ryzen derivado de APU) só importa quando o processador é um desses.
      if (chip.note && !(chip.id === 'B550' && !cpu.apuPcie3)) out.board.push(chip.note);
    }
    if (p.board?.bios?.date) out.board.push(versionLine('BIOS', p.board.bios.version, p.board.bios.date));
    const memory = p.memory || {};
    for (const module of memory.modules || []) {
      const rated = module.rated && module.configured && module.rated !== module.configured ? t('cortex.hw.nota.vendidoRodando', { rated: module.rated, cl: module.cl ? ' CL' + module.cl : '', configured: module.configured }) : module.configured ? t('cortex.hw.nota.rodandoA', { configured: module.configured }) : null;
      out.memory.push([module.slot, [module.maker, module.part].filter(Boolean).join(' '), gbText(module.capacityBytes), rated].filter(Boolean).join(' · '));
    }
    if (memory.slots) {
      const slots = memory.freeSlots === null ? t('cortex.hw.nota.slots', { slots: memory.slots }) : tp('cortex.da.achado.slotsELivres', memory.freeSlots, { slots: memory.slots });
      out.memory.push(memory.maxBytes ? `${slots}; ${t('cortex.hw.nota.aceitaAte', { max: gbText(memory.maxBytes) })}` : slots);
    }
    for (const gpu of (p.gpus || []).filter((item) => item.discrete)) {
      if (gpu.features?.length) out.gpu.push(`${gpu.name}: ${gpu.features.join(', ')}`);
      if (gpu.rebarCapable) out.gpu.push(t('cortex.hw.nota.aceitaResizableBarPlacaMae'));
      if (gpu.link?.maxWidth) out.gpu.push(t('cortex.hw.nota.placaUsaAtePcie0', { maxGen: gpu.link.maxGen || '?', maxWidth: gpu.link.maxWidth }));
      if (gpu.driver?.date) out.gpu.push(versionLine('driver', gpu.driver.version, gpu.driver.date));
    }
    for (const display of p.displays || []) if (display.output) out.gpu.push((display.onIntegrated ? t('cortex.hw.nota.ligadoVideoIntegrado', { name: display.name || t('cortex.hw.resumo.monitor'), output: display.output }) : t('cortex.hw.nota.ligado', { name: display.name || t('cortex.hw.resumo.monitor'), output: display.output })));
    for (const disk of p.disks || []) {
      const bits = [disk.link?.maxGen ? pcieLink(disk.link) : null, disk.health && !/healthy/i.test(disk.health) ? t('cortex.hw.nota.estado', { health: disk.health }) : null, Number.isFinite(disk.wear) ? t('cortex.hw.nota.desgaste', { wear: disk.wear }) : null, Number.isFinite(disk.powerOnHours) ? t('cortex.hw.nota.diasLigado', { powerOnHours: Math.round(disk.powerOnHours / 24) }) : null].filter(Boolean);
      if (bits.length) out.disk.push(`${disk.model || disk.label}: ${bits.join(' · ')}`);
    }
    for (const controller of p.nvmeControllers || []) if (controller.link?.maxGen) out.disk.push(`${controller.name}: ${pcieLink(controller.link)}`);
    for (const adapter of (p.network || []).filter((item) => item.up && item.wifi)) out.network.push(t('cortex.hw.nota.wifiSinal', { standard: adapter.wifi.standard || '', band: Math.round(adapter.wifi.band * 10) === 24 ? fmtNumber(2.4) : adapter.wifi.band || '?', signal: adapter.wifi.signal ?? '?' }).replace('  ', ' '));
    if (p.battery?.designWh) out.windows.push(t('cortex.hw.nota.bateriaWhDesgaste', { fullWh: Math.round(p.battery.fullWh || 0), designWh: Math.round(p.battery.designWh), wear: p.battery.wear ?? '?' }));
    else if (Number.isFinite(p.battery?.wear)) out.windows.push(t('cortex.hw.nota.bateriaDesgaste', { wear: p.battery.wear }));
    return out;
  }

  /** Frases por nó da constelação: cpu, board, memory, gpu, display, disk, network. */
  function factLines(profile) {
    const p = profile || {};
    const lines = [];
    if (p.cpu) lines.push({ node: 'cpu', text: cpuLine(p.cpu) });
    const board = p.board ? boardLine(p.board) : null;
    if (board) lines.push({ node: 'board', text: board });
    const memory = p.memory ? memoryLine(p.memory) : null;
    if (memory) lines.push({ node: 'memory', text: memory });
    for (const gpu of p.gpus || []) lines.push({ node: 'gpu', text: gpuLine(gpu) });
    for (const display of p.displays || []) { const line = displayLine(display); if (line) lines.push({ node: 'gpu', text: line }); }
    const systemName = p.os?.platform === 'linux' ? t('cortex.hw.nota.sistema') : t('cortex.hw.nota.windows');
    for (const disk of p.disks || []) lines.push({ node: 'disk', text: diskLine(disk, systemName) });
    for (const adapter of (p.network || []).filter((item) => item.up)) {
      const speed = adapter.linkMbps >= 1000 ? `${fmtNumber(adapter.linkMbps / 1000)} Gb/s` : `${adapter.linkMbps} Mb/s`;
      lines.push({ node: 'network', text: [adapter.description || adapter.name, adapter.linkMbps ? speed : null].filter(Boolean).join(' · ') });
    }
    return lines;
  }

  return { decodeCpu, decodeChipset, decodeMemory, decodeGpu, decodeDisplay, decodeDisk, decodeNetwork, decodeSystem, decodeOs, decodeLink, identify, factLines, traits, cpuTitle, UPGRADE, ratedFromPart, channelOf, cleanName, ageDays, maker, CHIPSETS, MEM_TYPES, LAYOUT_TEXT, gbText, cpuLine, memoryLine, boardLine, gpuLine, displayLine, diskLine, shortNames, versionLine };
});
