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
  const ctx = {};
  partes.forEach((instalar) => instalar(ctx)); // processador, amd-e-chipset, memoria, telas-discos-rede
  const {
    CHIPSETS, LAYOUT_TEXT, MEM_TYPES, ageDays, boardLine, channelOf, cleanName, cpuLine, cpuTitle, decodeChipset,
    decodeCpu, decodeDisk, decodeDisplay, decodeGpu, decodeLink, decodeMemory, decodeNetwork, decodeOs,
    decodeSystem, diskLine, displayLine, gbText, gpuLine, identify, maker, memoryLine, ratedFromPart, shortNames
  } = ctx;

  /* ======================================================================================================
   * O que cada peça significa (o "entender o setup"): limites, recursos e o caminho de upgrade
   * ==================================================================================================== */
  const UPGRADE = {
    AM4: 'fim de linha da plataforma: o mais rápido para jogos nela é o Ryzen 7 5800X3D/5700X3D (com BIOS atual)',
    AM5: 'plataforma com caminho de upgrade (Ryzen 7000, 8000G e 9000, e a AMD prometeu suporte por mais gerações)',
    LGA1700: 'aceita até a 14ª geração da Intel (Core i9-14900K); a geração seguinte usa outro soquete',
    LGA1200: 'aceita até a 11ª geração da Intel; trocar o processador além disso exige placa-mãe nova',
    'LGA1151 v2': 'aceita até a 9ª geração da Intel', LGA1151: 'aceita até a 7ª geração da Intel', LGA1150: 'aceita até a 4ª/5ª geração da Intel',
    LGA1851: 'Core Ultra série 2 (desktop)'
  };
  function traits(profile) {
    const p = profile || {};
    const out = { cpu: [], board: [], memory: [], gpu: [], disk: [], network: [], windows: [] };
    const cpu = p.cpu || {};
    if (cpu.hybrid) out.cpu.push('núcleos P (desempenho) e E (eficiência): o agendador do Windows 11 decide em qual núcleo cada tarefa roda');
    if (cpu.efficiencyOnly) out.cpu.push('só núcleos de eficiência: bom para tarefas leves, limitado em jogos pesados');
    if (cpu.x3d && cpu.dualCcdX3d) out.cpu.push('cache 3D em só metade dos núcleos: o jogo precisa ir para os núcleos com cache (driver de chipset + Barra de Jogo)');
    else if (cpu.x3d) out.cpu.push(cpu.zen === 'zen5' ? 'cache 3D: ganha muito em jogos que dependem do processador (nesta geração o overclock é liberado)' : 'cache 3D: ganha muito em jogos que dependem do processador; o overclock de multiplicador é travado');
    if (cpu.unlocked === true && !cpu.x3d) out.cpu.push('multiplicador destravado (aceita overclock com a placa-mãe certa)');
    if (cpu.igpu === false) out.cpu.push('sem vídeo integrado: o PC depende da placa de vídeo para ter imagem');
    if (cpu.apuPcie3) out.cpu.push('PCIe 3.0 no slot da placa de vídeo (limite deste processador, mesmo em placa-mãe mais nova)');
    if (['zen4', 'zen5'].includes(cpu.zen) && cpu.segment === 'desktop') out.cpu.push('sobe até 95 °C sob carga por projeto (isso é normal neste Ryzen)');
    if (cpu.raptorRisk) out.cpu.push('13ª/14ª geração de alto consumo: BIOS com microcódigo 0x12B ou mais novo protege contra o desgaste de tensão');
    if (cpu.memoryTypes?.length) out.cpu.push(`memória suportada: ${cpu.memoryTypes.join(' ou ')}`);
    const socket = cpu.socket || p.board?.chipset?.socket;
    if (UPGRADE[socket] && p.kind !== 'laptop') out.cpu.push(`soquete ${socket}: ${UPGRADE[socket]}`);
    const chip = p.board?.chipset;
    if (chip) {
      out.board.push(`processadores: ${chip.cpus}`);
      out.board.push([chip.ddr, chip.pcie].filter(Boolean).join('; '));
      out.board.push(`${chip.cpuOc ? 'aceita overclock do processador' : 'sem overclock do processador'}; ${chip.memOc === false ? 'memória presa na velocidade oficial' : 'aceita perfil de memória (XMP/EXPO)'}`);
      // A nota da B550 (PCIe 3.0 com Ryzen derivado de APU) só importa quando o processador é um desses.
      if (chip.note && !(chip.id === 'B550' && !cpu.apuPcie3)) out.board.push(chip.note);
    }
    if (p.board?.bios?.date) out.board.push(`BIOS ${p.board.bios.version || ''} de ${p.board.bios.date}`.replace('  ', ' '));
    const memory = p.memory || {};
    for (const module of memory.modules || []) {
      const rated = module.rated && module.configured && module.rated !== module.configured ? `vendido para ${module.rated}${module.cl ? ' CL' + module.cl : ''}, rodando a ${module.configured}` : module.configured ? `rodando a ${module.configured}` : null;
      out.memory.push([module.slot, [module.maker, module.part].filter(Boolean).join(' '), gbText(module.capacityBytes), rated].filter(Boolean).join(' · '));
    }
    if (memory.slots) {
      const free = memory.freeSlots === null ? '' : `, ${memory.freeSlots} ${memory.freeSlots === 1 ? 'livre' : 'livres'}`;
      const most = memory.maxBytes ? '; aceita até ' + gbText(memory.maxBytes) : '';
      out.memory.push(`${memory.slots} slots${free}${most}`);
    }
    for (const gpu of (p.gpus || []).filter((item) => item.discrete)) {
      if (gpu.features?.length) out.gpu.push(`${gpu.name}: ${gpu.features.join(', ')}`);
      if (gpu.rebarCapable) out.gpu.push('aceita Resizable BAR (a placa-mãe precisa estar com ele ligado na BIOS)');
      if (gpu.link?.maxWidth) out.gpu.push(`a placa usa até PCIe ${gpu.link.maxGen || '?'}.0 x${gpu.link.maxWidth}`);
      if (gpu.driver?.date) out.gpu.push(`driver ${gpu.driver.version || ''} de ${gpu.driver.date}`.replace('  ', ' '));
    }
    for (const display of p.displays || []) if (display.output) out.gpu.push(`${display.name || 'monitor'}: ligado por ${display.output}${display.onIntegrated ? ' no vídeo integrado' : ''}`);
    for (const disk of p.disks || []) {
      const bits = [disk.link?.maxGen ? `PCIe ${disk.link.gen || '?'}.0 x${disk.link.width || '?'} (aceita ${disk.link.maxGen}.0 x${disk.link.maxWidth || '?'})` : null, disk.health && !/healthy/i.test(disk.health) ? `estado: ${disk.health}` : null, Number.isFinite(disk.wear) ? `desgaste ${disk.wear}%` : null, Number.isFinite(disk.powerOnHours) ? `${Math.round(disk.powerOnHours / 24)} dias ligado` : null].filter(Boolean);
      if (bits.length) out.disk.push(`${disk.model || disk.label}: ${bits.join(' · ')}`);
    }
    for (const controller of p.nvmeControllers || []) if (controller.link?.maxGen) out.disk.push(`${controller.name}: PCIe ${controller.link.gen || '?'}.0 x${controller.link.width || '?'} (aceita ${controller.link.maxGen}.0 x${controller.link.maxWidth || '?'})`);
    for (const adapter of (p.network || []).filter((item) => item.up && item.wifi)) out.network.push(`Wi-Fi ${adapter.wifi.standard || ''} em ${Math.round(adapter.wifi.band * 10) === 24 ? '2,4' : adapter.wifi.band || '?'} GHz, sinal ${adapter.wifi.signal ?? '?'}%`.replace('  ', ' '));
    if (p.battery?.designWh) out.windows.push(`bateria: ${Math.round(p.battery.fullWh || 0)} de ${Math.round(p.battery.designWh)} Wh (${p.battery.wear ?? '?'}% de desgaste)`);
    else if (Number.isFinite(p.battery?.wear)) out.windows.push(`bateria com ${p.battery.wear}% de desgaste`);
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
    const systemName = p.os?.platform === 'linux' ? 'o sistema' : 'o Windows';
    for (const disk of p.disks || []) lines.push({ node: 'disk', text: diskLine(disk, systemName) });
    for (const adapter of (p.network || []).filter((item) => item.up)) {
      const speed = adapter.linkMbps >= 1000 ? `${(adapter.linkMbps / 1000).toLocaleString('pt-BR')} Gb/s` : `${adapter.linkMbps} Mb/s`;
      lines.push({ node: 'network', text: [adapter.description || adapter.name, adapter.linkMbps ? speed : null].filter(Boolean).join(' · ') });
    }
    return lines;
  }

  return { decodeCpu, decodeChipset, decodeMemory, decodeGpu, decodeDisplay, decodeDisk, decodeNetwork, decodeSystem, decodeOs, decodeLink, identify, factLines, traits, cpuTitle, UPGRADE, ratedFromPart, channelOf, cleanName, ageDays, maker, CHIPSETS, MEM_TYPES, LAYOUT_TEXT, gbText, cpuLine, memoryLine, boardLine, gpuLine, displayLine, diskLine, shortNames };
});
