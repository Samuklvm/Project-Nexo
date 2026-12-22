/*
 * Achados das peças e do sistema: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/achados'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { Hardware, MB, comma, finite, mbText, plural, rateText, round } = ctx;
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
    if (profile.virtual) add(F('maquina-virtual', 'processador', 'info', 'Rodando numa máquina virtual', 'As peças que o sistema mostra são virtuais (disco, vídeo e rede da máquina virtual). Conselhos sobre peças ficam de fora; o que roda por trás e o teste de carga continuam valendo.', { evidence: [[profile.system?.maker, profile.system?.model].filter(Boolean).join(' ') || 'hipervisor detectado'] }));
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
    if (gb !== null && gb < 7.5) add(F('mem-pouca', 'memoria', 'alta', `Pouca memória: ${Hardware.gbText(total)}`, 'Com menos de 8 GB, o Windows e um navegador já ocupam quase tudo; o jogo passa a disputar memória e o PC usa o disco como memória (bem mais lento).', { evidence: [`${Hardware.gbText(total)} no total`], action: { how: memory.freeSlots ? `Há ${plural(memory.freeSlots, 'slot livre', 'slots livres')}: um pente do mesmo tipo (${memory.type || 'DDR'}) resolve.` : 'Aumentar a memória é a melhoria de maior efeito aqui.' } }));
    else if (gb !== null && gb < 15) add(F('mem-8gb', 'memoria', 'media', `${Hardware.gbText(total)} de memória: o mínimo para jogos atuais`, 'Jogos lançados de 2023 para cá costumam pedir 16 GB. Com 8 GB, fechar o navegador e apps de chat antes de jogar faz diferença.', { evidence: [`${Hardware.gbText(total)} no total`], confidence: 'media', action: { how: memory.freeSlots ? `Há ${plural(memory.freeSlots, 'slot livre', 'slots livres')} para mais um pente.` : 'Ao trocar, prefira 2 pentes iguais (dual channel).' } }));
    if (memory.layout === 'single') {
      add(F('mem-canal-unico', 'memoria', 'media', 'Memória em canal único', `Com ${memory.modules.length === 1 ? 'um pente só' : 'esta configuração'}, a memória trabalha com metade da largura. Em jogos que dependem do processador a perda costuma ficar entre 10% e 20%; com vídeo integrado pode passar de 30%.`, {
        evidence: [Hardware.memoryLine(memory), memory.slots ? `${memory.slots} slots, ${plural(memory.freeSlots ?? 0, 'livre', 'livres')}` : null], gain: 'estimativa, varia por jogo',
        action: { how: memory.freeSlots ? 'Coloque um segundo pente IGUAL (mesmo modelo e capacidade). Em placas com 4 slots, o manual indica a dupla certa, quase sempre A2 e B2.' : laptop ? 'Neste notebook não há slot livre informado; se a memória for soldada, não dá para mudar.' : 'Troque por 2 pentes iguais com a mesma capacidade total.' }
      }));
    } else if (memory.layout === 'same-channel') {
      add(F('mem-mesmo-canal', 'memoria', 'alta', 'Os pentes parecem estar no mesmo canal', `Os slots informados (${memory.modules.map((module) => module.slot).filter(Boolean).join(', ')}) pertencem ao mesmo canal, então a memória pode estar rodando como canal único mesmo com ${memory.modules.length} pentes.`, {
        evidence: memory.modules.map((module) => `${module.slot || '?'}${module.bank ? ' (' + module.bank + ')' : ''}: ${Hardware.gbText(module.capacityBytes)}`), confidence: 'media',
        action: { how: 'Com o PC desligado e fora da tomada, mova um dos pentes para o outro canal. O manual da placa indica os slots certos para dois pentes (quase sempre A2 e B2).' }
      }));
    } else if ((memory.layout === 'dual' || memory.layout === 'quad') && !wideIncomplete) add(F('mem-canais-ok', 'memoria', 'ok', { 3: 'Memória em três canais', 4: 'Memória em quatro canais' }[memory.channels] || (memory.layout === 'quad' ? 'Memória em quatro canais' : 'Memória em dual channel'), null));
    if (wideIncomplete) add(F('mem-quad-incompleto', 'memoria', 'baixa', `Plataforma de ${channels} canais usando só ${sticks}`, `Este processador (${Hardware.cpuTitle(cpu)}) tem ${channels} canais de memória. Com ${sticks} pentes, só ${sticks} canais trabalham; em jogos que dependem do processador, completar os ${channels} canais ajuda.`, {
      evidence: [Hardware.memoryLine(memory), memory.slots ? `${memory.slots} slots, ${plural(memory.freeSlots ?? 0, 'livre', 'livres')}` : null], confidence: 'media',
      action: { how: 'Complete com pentes iguais (mesmo modelo e capacidade), um em cada canal: o manual da placa indica os slots certos.' }
    }));
    if (memory.layout === 'single-by-design') add(F('mem-canal-projeto', 'memoria', 'info', 'Memória em canal único por projeto', 'Este processador tem só um canal de memória; não é defeito nem configuração.', { evidence: [Hardware.cpuLine(cpu)] }));

    if (memory.configured && memory.rated && memory.belowRated) {
      const kit = memory.modules.find((module) => module.ratedSource === 'código do pente' && module.jedec === false);
      const locked = chipset && chipset.memOc === false;
      const profileName = cpu.vendor === 'AMD' ? (cpu.socket === 'AM5' ? 'EXPO (ou XMP)' : 'XMP (DOCP/A-XMP na BIOS de algumas placas)') : 'XMP';
      if (kit && !locked && !laptop) {
        add(F('mem-xmp', 'memoria', 'media', `Memória abaixo da velocidade da caixa: ${memory.configured} em vez de ${memory.rated}`, `${memory.modules.length > 1 ? 'Os pentes são vendidos' : 'O pente é vendido'} para ${memory.rated}${memory.cl ? ' CL' + memory.cl : ''}, mas está rodando no padrão de fábrica (${memory.configured}). Isso acontece quando o perfil ${profileName} não está ligado na BIOS.`, {
          evidence: [`${kit.part} → ${kit.rated} pelo código do pente`, `rodando a ${memory.configured}`, chipset ? `chipset ${chipset.id}: aceita perfil de memória` : null],
          gain: cpu.vendor === 'AMD' ? 'processadores Ryzen ganham mais que a média com memória mais rápida' : 'ganho típico de alguns % a mais de 10% em jogos que dependem do processador',
          action: { how: `Na BIOS, ligue o perfil ${profileName} e salve. Se o PC não ligar ou travar depois, volte a BIOS ao padrão (o perfil fica desligado de novo).${cpu.vendor === 'AMD' && cpu.socket === 'AM4' && memory.rated > 3600 ? ' Em Ryzen AM4, até 3600 com FCLK 1800 costuma ser o ponto ideal.' : ''}${cpu.socket === 'AM5' && memory.rated > 6400 ? ' Em AM5, 6000 a 6400 costuma ser o ponto ideal.' : ''}` }
        }));
      } else if (kit && locked) {
        add(F('mem-travada', 'memoria', 'info', `A placa trava a memória em ${memory.configured}`, `O pente aceita ${memory.rated}, mas o chipset ${chipset.id} não libera velocidade de memória acima da oficial do processador. Não é defeito: ligar XMP não muda nada aqui.`, { evidence: [`chipset ${chipset.vendor} ${chipset.id}`, chipset.note] }));
      } else if (!kit && memory.modules.some((module) => module.spd && module.configured && module.configured < module.spd - 50)) {
        add(F('mem-abaixo-padrao', 'memoria', 'baixa', `Memória abaixo até do padrão: ${memory.configured} de ${memory.rated}`, 'A memória roda abaixo da velocidade padrão dela. Costuma ser limite do processador ou da placa (comum em Intel até a 10ª geração com chipset H/B), mistura de pentes diferentes ou 4 pentes DDR5.', { evidence: [Hardware.memoryLine(memory), chipset?.note], confidence: 'media', action: { how: 'Na BIOS, confira a velocidade da memória (DRAM Frequency) e deixe em Auto. Com 4 pentes DDR5 ou pentes diferentes, a placa baixa a velocidade de propósito: 2 pentes iguais rendem mais.' } }));
      }
    } else if (memory.configured && memory.rated && memory.xmpKnown && !memory.belowRated) add(F('mem-velocidade-ok', 'memoria', 'ok', `Memória na velocidade da caixa (${memory.configured})`, null));
    if (memory.mixed && memory.modules.length >= 2) add(F('mem-misturada', 'memoria', 'baixa', 'Pentes de memória diferentes', 'Com pentes diferentes, a placa usa a velocidade e as latências do mais lento, e o perfil XMP/EXPO às vezes não fica estável.', { evidence: memory.modules.map((module) => `${module.slot || '?'}: ${Hardware.gbText(module.capacityBytes)} ${module.part || ''}`.trim()), confidence: 'media', action: { how: 'Se o PC está estável, pode deixar. Se travar com o XMP/EXPO ligado, baixe um degrau a velocidade; na próxima compra, use um kit (pentes iguais vendidos juntos).' } }));
    const pagefile = health?.pagefile;
    if (pagefile && !pagefile.automatic && !(pagefile.files || []).length && gb !== null && gb <= 32) add(F('mem-sem-paginacao', 'memoria', 'media', 'Arquivo de paginação desligado', 'Sem arquivo de paginação, quando a memória enche o jogo ou o Windows fecham programas de repente (ou dão erro de "memória insuficiente"), mesmo com memória sobrando para outras coisas.', { evidence: [`${Hardware.gbText(total)} de memória, sem paginação`], action: { how: 'Painel de Controle > Sistema > Configurações avançadas > Desempenho > Avançado > Memória virtual: marque "Gerenciar automaticamente".' } }));
  }
  const pcieOfChipset = (chipset) => { const m = String(chipset?.pcie || '').match(/PCIe\s+(\d)\.0/); return m ? Number(m[1]) : null; };
  const rebarPlatform = (cpu) => (cpu?.vendor === 'Intel' && (cpu.generation >= 10 || /Ultra/.test(cpu.family || ''))) || (cpu?.vendor === 'AMD' && ['zen2', 'zen3', 'zen3+', 'zen4', 'zen5'].includes(cpu.zen));

  function videoFindings(profile, facts, load, add) {
    const gpus = profile.gpus || [];
    const discrete = gpus.filter((gpu) => gpu.discrete);
    const desktop = profile.kind === 'desktop' || profile.kind === 'aio' || profile.kind === 'minipc' || profile.kind === null;
    for (const gpu of gpus.filter((item) => item.basicDriver)) add(F('gpu-sem-driver', 'video', 'alta', 'Placa de vídeo sem driver', 'O Windows está usando o "Adaptador de Vídeo Básico": sem aceleração de verdade, jogos rodam muito mal ou nem abrem.', { evidence: [gpu.name], action: { how: 'Instale o driver do site do fabricante da placa (NVIDIA, AMD ou Intel) ou pelo Windows Update.', settings: 'windowsupdate' } }));
    for (const display of profile.displays || []) {
      if (profile.os?.platform !== 'linux' && display.hz && display.maxHz && display.maxHz - display.hz >= 10) {
        add(F(`tela-hz-${display.name || display.adapter || 'monitor'}`, 'video', 'alta', `Monitor a ${display.hz} Hz, mas ele aceita ${display.maxHz} Hz`, `${display.name || 'O monitor'} está configurado abaixo da taxa máxima dele${display.width ? ' em ' + display.width + '×' + display.height : ''}. Você vê no máximo ${display.hz} quadros por segundo, por mais FPS que o jogo faça.`, {
          evidence: [Hardware.displayLine(display), display.output ? `ligado por ${display.output}` : null],
          action: { how: `Configurações > Sistema > Tela > Tela avançada > "Escolher uma taxa de atualização" e escolha ${display.maxHz} Hz.${display.output === 'HDMI' ? ' Se a opção não aparecer, o cabo HDMI pode ser antigo; DisplayPort costuma liberar a taxa máxima.' : ''}`, settings: 'display' }
        }));
      } else if (display.hz && display.maxHz && display.hz >= display.maxHz - 2 && display.hz >= 100) add(F(`tela-hz-ok-${display.name || 'monitor'}`, 'video', 'ok', `Monitor na taxa máxima (${display.hz} Hz)`, null));
      if (desktop && discrete.length && display.onIntegrated && !display.internal) {
        add(F('tela-placa-mae', 'video', 'alta', 'O monitor está ligado na placa-mãe', `${display.name || 'O monitor'} está na saída do vídeo integrado (${display.adapter}), não na ${discrete[0].name}. O jogo pode até usar a placa dedicada, mas cada quadro faz uma volta a mais e perde desempenho (ou roda todo no vídeo integrado).`, {
          evidence: [`monitor ligado em: ${display.adapter}`, `placa dedicada: ${discrete[0].name}`], action: { how: 'Passe o cabo do monitor para uma saída da placa de vídeo (as que ficam mais embaixo, na horizontal, atrás do gabinete).' }
        }));
      }
    }
    if ((profile.kind === 'laptop' || profile.kind === 'handheld') && discrete.length && gpus.some((gpu) => gpu.integrated)) add(F('gpu-hibrida', 'video', 'info', 'Notebook com duas placas de vídeo', `O Windows escolhe a placa por programa. Confira se os jogos usam a ${discrete[0].name}, e não o vídeo integrado.`, { evidence: gpus.map((gpu) => gpu.name), action: { how: 'Configurações > Sistema > Tela > Elementos gráficos: escolha o jogo e marque "Alto desempenho". Ligado na tomada, a placa dedicada rende bem mais.', settings: 'graphics' } }));
    for (const gpu of discrete) {
      const linkInfo = (load?.links || []).find((item) => item.name === gpu.name)?.link || gpu.link;
      const nv = gpu.vendor === 'NVIDIA' ? load?.gpu : null;
      // "Máximo" é o da PRÓPRIA placa (capacidade do dispositivo); o "max" do nvidia-smi já vem limitado pelo slot.
      const width = nv?.pcieWidth ?? linkInfo?.width ?? null;
      const maxWidth = linkInfo?.maxWidth ?? null;
      if (desktop && width && maxWidth && width < maxWidth) {
        add(F('gpu-linhas', 'video', 'alta', `Placa de vídeo usando x${width} de x${maxWidth}`, `A ${gpu.name} está com menos linhas PCIe do que suporta. Causas comuns: placa no segundo slot, cabo extensor (riser), placa mal encaixada ou linhas divididas com um SSD M.2 (algumas placas-mãe fazem isso).`, {
          evidence: [`link atual: x${width}`, `a placa suporta x${maxWidth}`], confidence: 'media', gain: maxWidth >= 16 && width >= 8 ? 'perda pequena em x8; maior em x4 ou menos' : null,
          action: { how: 'Com o PC desligado, confira se a placa está no primeiro slot longo (o mais perto do processador) e bem encaixada. Se usa riser, teste sem ele.' }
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
          const whyPlatform = profile.cpu?.apuPcie3 ? `O ${Hardware.cpuTitle(profile.cpu, { vendor: false })} só tem PCIe 3.0, mesmo numa placa-mãe mais nova.` : 'É o máximo deste processador/placa-mãe.';
          const widthNote = maxWidth && maxWidth <= 8 ? `Como a placa usa só x${maxWidth}, a perda é maior que o normal (até uns 10% em alguns jogos).` : 'Para placas x16 a perda costuma ser pequena.';
          add(F('gpu-pcie-plataforma', 'video', maxWidth && maxWidth <= 8 ? 'media' : 'info', `Placa de vídeo em PCIe ${gen}.0 (ela aceita ${maxGen}.0)`, `${whyPlatform} ${widthNote}`, { evidence: [`link com a placa acordada: PCIe ${gen}.0`, `a placa aceita ${maxGen}.0`], confidence: 'alta', action: { how: 'É limite da plataforma (processador ou placa-mãe), não defeito: não há ajuste que mude. Em placas de vídeo com x8 ou menos linhas, trocar para uma plataforma com PCIe mais novo é o que ajuda.' } }));
        } else {
          add(F('gpu-pcie-baixo', 'video', 'media', `Placa de vídeo em PCIe ${gen}.0 com a placa acordada (ela aceita ${maxGen}.0)`, 'Com a placa trabalhando, o link deveria subir ao máximo que a placa-mãe aceita. Pode ser opção da BIOS (velocidade do slot fixada), riser antigo ou o slot errado.', { evidence: [`medido durante o teste de vídeo: PCIe ${gen}.0`], confidence: 'media', action: { how: 'Na BIOS, procure a velocidade do slot PCIe (PCIe Speed / PEG) e deixe em "Auto". Se usa riser, teste sem ele.' } }));
        }
      }
      if (gpu.driver?.ageDays !== null && gpu.driver?.ageDays > 270 && (gpu.vendor === 'NVIDIA' || gpu.vendor === 'AMD' || gpu.family?.startsWith('Arc'))) add(F(`gpu-driver-${gpu.vendor}`, 'video', 'baixa', `Driver de vídeo de ${Math.round(gpu.driver.ageDays / 30)} meses atrás`, 'Drivers novos trazem correções e ganhos para jogos recentes. Para jogos lançados depois do seu driver, a diferença pode ser grande.', { evidence: [`${gpu.name}: driver ${gpu.driver.version ? gpu.driver.version + ' ' : ''}de ${gpu.driver.date}`], action: { how: `Atualize pelo app do fabricante (${gpu.vendor === 'NVIDIA' ? 'NVIDIA App' : gpu.vendor === 'AMD' ? 'AMD Software' : 'Intel Graphics Software'}) ou pelo site dele.` } }));
      if (gpu.legacyDriver && gpu.vendor === 'NVIDIA') add(F('gpu-legado', 'video', 'info', `${gpu.family}: fim das atualizações de driver`, 'A NVIDIA anunciou que a série 580 de drivers é a última com suporte às placas GTX 900 e GTX 10 (Maxwell e Pascal). Jogos novos podem não receber otimizações para ela.', { evidence: [gpu.name], confidence: 'media' }));
      if (gpu.needsRebar) {
        const bar = nv?.bar1MB ?? null;
        add(F('gpu-rebar-arc', 'video', 'media', 'Placa Intel Arc: confirme o Resizable BAR', 'As placas Arc dependem do Resizable BAR; sem ele, perdem bastante desempenho (a própria Intel o exige).', { evidence: [gpu.name, bar ? `BAR: ${bar} MB` : null], confidence: 'media', action: { how: 'Na BIOS: ligue "Above 4G Decoding" e "Re-Size BAR Support" (e desligue o CSM, se estiver ligado).' } }));
      } else if (gpu.vendor === 'NVIDIA' && gpu.rebarCapable && nv?.bar1MB && nv.bar1MB <= 256 && gpu.vramBytes && gpu.vramBytes > 4 * 1024 ** 3 && rebarPlatform(profile.cpu)) {
        add(F('gpu-rebar', 'video', 'baixa', 'Resizable BAR desligado', 'Com o Resizable BAR, o processador enxerga a memória de vídeo inteira de uma vez. A NVIDIA só usa em jogos que ela liberou, onde o ganho fica entre 0% e 10%.', { evidence: [`janela de memória (BAR1): ${nv.bar1MB} MB`, `memória da placa: ${Hardware.gbText(gpu.vramBytes)}`], confidence: 'alta', action: { how: 'Na BIOS: ligue "Above 4G Decoding" e "Re-Size BAR Support" (o CSM precisa estar desligado e o Windows instalado em modo UEFI).' } }));
      } else if (gpu.vendor === 'NVIDIA' && nv?.bar1MB && gpu.vramBytes && nv.bar1MB * 1024 * 1024 >= gpu.vramBytes * 0.9) add(F('gpu-rebar-ok', 'video', 'ok', 'Resizable BAR ligado', null));
      if ((gpu.family === 'GeForce RTX 40' || gpu.family === 'GeForce RTX 50') && facts && facts.hags === 1) {
        add(F('gpu-hags', 'video', 'baixa', 'Agendamento de GPU acelerado por hardware desligado', `A geração de quadros do DLSS (RTX 40 e 50) só aparece nos jogos com esta opção ligada.`, { evidence: [gpu.name, 'opção desligada no Windows'], action: { how: 'Configurações > Sistema > Tela > Elementos gráficos > Alterar configurações padrão: ligue "Agendamento de GPU acelerado por hardware" e reinicie.', settings: 'graphics' } }));
      }
    }
    if (facts && facts.historical === 1) add(F('gravacao-fundo', 'video', 'baixa', 'Gravação em segundo plano ligada', 'A Barra de Jogo grava os últimos minutos de jogo o tempo todo, usando o codificador da placa e o disco.', { evidence: ['"Gravar o que aconteceu" ligado'], action: { how: 'Configurações > Jogos > Capturas: desligue "Gravar o que aconteceu" se não usa.', settings: 'captures' } }));
    if (facts && facts.gameMode === 0) add(F('modo-jogo', 'video', 'baixa', 'Modo de Jogo do Windows desligado', 'O Modo de Jogo segura atualizações e tarefas de fundo enquanto um jogo roda.', { evidence: ['Modo de Jogo desligado'], action: { how: 'Configurações > Jogos > Modo de Jogo: ligue.', settings: 'gamemode' } }));
  }
  const shortDate = (iso) => { const at = Date.parse(String(iso || '')); return Number.isFinite(at) ? new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : null; };

  function diskFindings(profile, health, drives, add) {
    const linux = profile.os?.platform === 'linux';
    const systemName = linux ? 'o sistema' : 'o Windows';
    for (const disk of profile.disks || []) {
      if (disk.system && disk.kind === 'hdd' && !profile.virtual) add(F('disco-hd-sistema', 'disco', 'alta', `${linux ? 'O sistema' : 'O Windows'} está num HD (disco mecânico)`, 'Um HD é dezenas de vezes mais lento que um SSD para abrir programas e carregar jogos; o PC parece travado ao ligar, ao atualizar e quando o antivírus verifica. É a troca de maior efeito num PC assim.', { evidence: [Hardware.diskLine(disk, systemName)], action: { how: `Um SSD (mesmo SATA) com ${systemName} instalado nele muda o PC inteiro. O HD pode continuar como disco de arquivos.` } }));
      if (disk.health && !/healthy|saud/i.test(disk.health) && disk.kind !== 'usb') add(F(`disco-saude-${disk.model}`, 'disco', 'alta', `${disk.model || 'Um disco'} com aviso de saúde`, 'O próprio disco está avisando que pode falhar. Faça cópia do que importa agora.', { evidence: [`estado informado: ${disk.health}`], action: { how: 'Copie agora os seus arquivos para outro disco ou para a nuvem. Depois, troque o disco; o Windows pode ser clonado para o novo sem reinstalar.' } }));
      if (finite(disk.wear) && disk.wear >= 50) add(F(`disco-desgaste-${disk.model}`, 'disco', disk.wear >= 80 ? 'alta' : 'baixa', `${disk.model || 'SSD'} com ${disk.wear}% de desgaste`, 'SSDs têm um limite de gravação. Perto do fim, ficam lentos ou param; antes disso, dá tempo de trocar com calma.', { evidence: [`desgaste informado pelo SSD: ${disk.wear}%`], action: { how: 'Faça cópia do que importa e planeje a troca. Para durar mais: deixe pelo menos 15% livre e evite usar este SSD para downloads constantes.' } }));
    }
    const nvmeDisks = (profile.disks || []).filter((disk) => disk.kind === 'nvme');
    for (const controller of profile.nvmeControllers || []) {
      const l = controller.link;
      if (!l) continue;
      if (l.width && l.maxWidth && l.width < l.maxWidth) add(F('nvme-linhas', 'disco', 'media', `SSD NVMe usando x${l.width} de x${l.maxWidth}`, 'O SSD está num slot com menos linhas do que ele usa; a velocidade máxima cai pela metade ou mais. Em algumas placas-mãe, os slots M.2 de baixo e os do chipset são mais lentos.', { evidence: [controller.name, nvmeDisks.length === 1 ? nvmeDisks[0].model : null], confidence: 'media', action: { how: 'O manual da placa diz qual slot M.2 é o mais rápido (normalmente o de cima, ligado ao processador).' } }));
      else if (l.gen && l.maxGen && l.gen < l.maxGen) add(F('nvme-pcie', 'disco', 'info', `SSD NVMe em PCIe ${l.gen}.0 (ele aceita ${l.maxGen}.0)`, `${profile.board?.chipset?.id === 'B550' ? 'Na B550, só o primeiro slot M.2 é PCIe 4.0; os outros são 3.0.' : 'O slot ou a placa-mãe é de uma geração anterior.'} Para jogos a diferença é pequena (carregamentos um pouco mais longos); cópias grandes sentem mais.`, { evidence: [controller.name, nvmeDisks.length === 1 ? nvmeDisks[0].model : null] }));
    }
    const events = health?.events || {};
    const diskErrors = (events.disk?.count || 0) + (events.storReset?.count || 0);
    if (diskErrors > 0) add(F('disco-erros', 'disco', diskErrors >= 3 ? 'alta' : 'media', `${plural(diskErrors, 'erro de disco', 'erros de disco')} nos últimos 30 dias`, 'O Windows registrou falhas de leitura/gravação ou o controlador do disco precisou ser reiniciado. Causas: cabo SATA solto, disco falhando, energia instável ou driver.', { evidence: [events.disk?.count ? `${events.disk.count} do disco (setor ruim, erro de página ou repetição)` : null, events.storReset?.count ? `${events.storReset.count} reinícios do controlador` : null, events.disk?.last || events.storReset?.last ? `último: ${shortDate(events.disk?.last || events.storReset?.last)}` : null], action: { how: 'Faça cópia do que importa. Em SSD/HD SATA, troque o cabo de dados; depois, veja a saúde do disco em Manutenção.', goto: 'maintenance' } }));
    if (events.ntfs?.count) add(F('disco-ntfs', 'disco', 'media', 'O sistema de arquivos tem erros', 'O Windows encontrou estrutura corrompida no disco. Pode sumir arquivo ou travar programa.', { evidence: [`${events.ntfs.count} aviso(s) do NTFS`], action: { how: 'Rode a verificação de disco (chkdsk) — a Manutenção do Nexo tem o reparo do sistema.', goto: 'maintenance' } }));
    const system = (drives || []).find((drive) => drive.system) || (drives || [])[0];
    if (system && finite(system.sizeBytes) && finite(system.freeBytes) && system.sizeBytes > 0) {
      const freePct = (system.freeBytes / system.sizeBytes) * 100;
      if (freePct < 10 || system.freeBytes < 15 * 1024 ** 3) add(F('disco-cheio', 'disco', freePct < 5 ? 'alta' : 'media', `Disco do sistema quase cheio: ${mbText(system.freeBytes)} livres`, 'Com pouco espaço, atualizações falham, o arquivo de paginação não cresce e SSDs ficam mais lentos para gravar.', { evidence: [`${comma(freePct, 0)}% livre em ${system.driveLetter ? system.driveLetter + ':' : 'disco do sistema'}`], action: { how: 'A Limpeza segura do Nexo libera temporários; jogos grandes podem ir para outro disco.', goto: 'maintenance' } }));
    }
  }

  /** Saúde no Linux: erros do kernel (quando o diário é legível), unidades com falha e reinício pendente. */
  function linuxFindings(health, add) {
    const events = health.events || {};
    if (health.rebootPending?.update) add(F('reinicio-pendente', 'windows', 'media', 'O sistema está esperando reiniciar', 'Uma atualização (do kernel ou de bibliotecas) só entra em uso depois de reiniciar.', { evidence: ['/var/run/reboot-required'], action: { how: 'Reinicie quando puder.' } }));
    if (!health.journalReadable) { add(F('diario-linux', 'windows', 'info', 'O diário do kernel não pôde ser lido', 'Sem ele, erros de hardware e de disco não aparecem aqui. Em muitas distribuições, entrar no grupo "systemd-journal" (ou "adm") libera a leitura.', {})); return; }
    if (events.mce) add(F('linux-mce', 'processador', 'alta', `${plural(events.mce, 'erro de hardware', 'erros de hardware')} do processador ou da memória (MCE)`, 'O kernel registrou erros de máquina: sinal de memória/processador instáveis (overclock, XMP, undervolt) ou peça falhando.', { evidence: [`${events.mce} linha(s) no diário de 30 dias`] }));
    if (events.pcieAer) add(F('linux-aer', 'video', 'media', `${plural(events.pcieAer, 'erro', 'erros')} no barramento PCIe (AER)`, 'A comunicação com a placa de vídeo ou um SSD NVMe teve erros. Costuma ser riser, slot com poeira ou economia de energia do PCIe.', { evidence: [`${events.pcieAer} linha(s) no diário`], confidence: 'media' }));
    if (events.gpuHang) add(F('linux-gpu', 'video', 'media', `O driver de vídeo travou ${plural(events.gpuHang, 'vez', 'vezes')}`, 'O kernel registrou travamento ou tempo esgotado no driver de vídeo. Atualizar o kernel/driver (Mesa ou NVIDIA) costuma resolver.', { evidence: [`${events.gpuHang} linha(s) no diário`] }));
    if (events.diskIo) add(F('linux-disco', 'disco', 'alta', `${plural(events.diskIo, 'erro de disco', 'erros de disco')} nos últimos 30 dias`, 'Falhas de leitura/gravação ou erros do sistema de arquivos. Faça cópia do que importa e confira a saúde do disco.', { evidence: [`${events.diskIo} linha(s) no diário`] }));
    if ((health.failedUnits || []).length) add(F('linux-unidades', 'windows', 'baixa', `${plural(health.failedUnits.length, 'serviço com falha', 'serviços com falha')}`, 'Serviços do sistema que não conseguiram iniciar.', { evidence: health.failedUnits.slice(0, 5) }));
    if (!events.mce && !events.pcieAer && !events.gpuHang && !events.diskIo) add(F('estavel', 'windows', 'ok', 'Nenhum erro de hardware, de disco ou travamento do driver de vídeo em 30 dias', null));
  }

  function backgroundFindings(observation, profile, add) {
    if (!observation) return;
    const system = observation.system || {};
    const totalBytes = profile.memory?.totalBytes || null;
    for (const program of (observation.background || []).filter((item) => item.impact === 'alto' || item.impact === 'medio').slice(0, 6)) {
      const peak = program.cpuPeak >= program.cpuAvg * 2 && program.cpuPeak >= 10 ? ` (picos de ${Math.round(program.cpuPeak)}%)` : '';
      const engine = program.engine ? ` (${program.engine})` : '';
      const parts = [program.cpuAvg >= 1 ? `processador ${comma(program.cpuAvg, 1)}% em média${peak}` : null, program.ioAvg >= MB ? `disco ${rateText(program.ioAvg)}` : null, program.gpuAvg >= 2 ? `placa de vídeo ${comma(program.gpuAvg, 1)}%${engine}` : null].filter(Boolean);
      const suffix = program.label.toLowerCase() === program.name.toLowerCase() ? '' : ` (${program.name})`;
      const label = program.kind === 'desconhecido' ? program.name : program.label + suffix;
      add(F(`fundo-${program.name}`, 'fundo', program.impact === 'alto' ? 'alta' : 'media', `${label} pesando por trás`, program.tip || (program.kind === 'desconhecido' ? `Um programa que eu não reconheço (${program.name}) ficou usando o PC durante a observação. Se você não sabe o que é, vale olhar no Gerenciador de Tarefas.` : null), {
        evidence: [parts.join(' · '), program.count > 1 ? `${program.count} processos` : null, program.services ? `serviços: ${program.services.join(', ')}` : null],
        confidence: program.spiky ? 'media' : 'alta', action: program.protect ? null : { how: program.kind === 'desconhecido' ? 'Abra o Gerenciador de Tarefas para ver o que é.' : null, settings: program.settings || null, goto: program.goto || null, taskManager: !program.settings && !program.goto }
      }));
    }
    for (const program of (observation.background || []).filter((item) => item.impact === 'presenca' || item.impact === 'memoria').slice(0, 4)) {
      const share = totalBytes ? ` (${Math.round((program.memBytes / totalBytes) * 100)}% da memória)` : '';
      add(F(`fundo-presenca-${program.name}`, 'fundo', 'baixa', program.impact === 'memoria' ? `${program.label} ocupando ${mbText(program.memBytes)} de memória` : `${program.label} aberto em segundo plano`, program.tip, { evidence: [program.impact === 'memoria' ? mbText(program.memBytes) + share : 'pouco uso agora, mas é o tipo de programa que pesa durante o jogo'], confidence: 'media', action: program.protect ? null : { settings: program.settings || null, goto: program.goto || null } }));
    }
    if (finite(system.dpcAvg) && (system.dpcAvg >= 2.5 || (system.dpcPeak || 0) >= 8)) add(F('dpc', 'fundo', system.dpcAvg >= 5 ? 'alta' : 'media', 'Drivers interrompendo o processador (latência de DPC)', 'Uma parte do tempo do processador vai para chamadas adiadas de drivers (DPC). Em excesso, causa engasgos, estalos no áudio e travadinhas mesmo com FPS alto. Os culpados mais comuns: rede/Wi-Fi, som, USB e software de RGB.', { evidence: [`DPC: ${comma(system.dpcAvg, 1)}% em média, picos de ${comma(system.dpcPeak || 0, 1)}%`, finite(system.irqAvg) ? `interrupções: ${comma(system.irqAvg, 1)}%` : null], confidence: 'media', action: { how: 'Atualize os drivers de rede, som e chipset. Para achar o driver exato, o LatencyMon (gratuito) mostra qual demora mais.' } }));
    const total = totalBytes ? totalBytes / MB : null;
    if (finite(system.hardFaultsAvg) && system.hardFaultsAvg >= 300 && finite(system.availMBMin) && (system.availMBMin < 1024 || (total && system.availMBMin < total * 0.1))) add(F('memoria-acabando', 'memoria', 'alta', 'A memória está acabando agora', 'O Windows está lendo do disco o que deveria estar na memória (falhas de página). Isso causa travadas de meio segundo ou mais.', { evidence: [`${Math.round(system.hardFaultsAvg)} leituras do disco por segundo para a memória`, `menor memória livre: ${Math.round(system.availMBMin)} MB`] }));
    if (finite(system.commitPct) && system.commitPct >= 90) add(F('memoria-virtual', 'memoria', 'media', `Memória virtual em ${Math.round(system.commitPct)}%`, 'Quase todo o espaço de memória (RAM + paginação) está reservado; o próximo programa grande pode falhar ao abrir.', { evidence: [`${Math.round(system.commitPct)}% do limite`], action: { how: 'Feche os programas que não está usando e deixe o arquivo de paginação no automático (o Windows aumenta quando precisa).', taskManager: true } }));
    if (finite(system.diskBusyAvg) && system.diskBusyAvg >= 70) {
      const top = (observation.background || []).slice().sort((a, b) => b.ioAvg - a.ioAvg)[0];
      add(F('disco-ocupado', 'disco', 'media', `Disco ocupado ${Math.round(system.diskBusyAvg)}% do tempo`, 'Com o disco sempre ocupado, abrir qualquer coisa e carregar o jogo fica lento.', { evidence: [top && top.ioAvg >= MB ? `mais quem usa: ${top.label} (${rateText(top.ioAvg)})` : null, finite(system.diskQueueAvg) ? `fila média: ${comma(system.diskQueueAvg, 1)}` : null], action: { how: 'Veja no Gerenciador de Tarefas (aba Processos, coluna Disco) quem está usando e pause downloads, sincronizações e antivírus fazendo verificação completa.', taskManager: true } }));
    }
    const others = finite(system.cpuOthersAvg) ? system.cpuOthersAvg : system.cpuAvg;
    if (finite(others) && others >= 25 && !(observation.games || []).length) add(F('pc-ocupado', 'fundo', 'media', `Processador em ${Math.round(others)}% sem nenhum jogo aberto`, 'Parado, um PC saudável fica abaixo de 10%. O que está pesando aparece na lista "por trás".', { evidence: [`média de ${Math.round(others)}% durante ${observation.seconds} s, sem contar a medição do Nexo`] }));
    if (!(observation.background || []).some((item) => item.impact === 'alto' || item.impact === 'medio') && !(finite(system.dpcAvg) && system.dpcAvg >= 2.5)) add(F('fundo-limpo', 'fundo', 'ok', 'Nada pesando por trás', null));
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
    const profileLaptopHow = profile.kind === 'laptop' || profile.kind === 'handheld' ? 'Use na tomada, com o modo de energia em "Melhor desempenho" e as saídas de ar livres.' : 'Confira o plano de energia (Equilibrado ou Alto desempenho) e a temperatura; na BIOS, limites de energia abaixo do padrão também seguram o processador.';
    const cpu = profile.cpu || {};
    const laptop = profile.kind === 'laptop' || profile.kind === 'handheld';
    const tj = tjMaxOf(cpu);
    const peak = load.temps?.cpuPeak;
    const drop = load.clock?.dropPct;
    if (finite(peak)) {
      if (peak >= tj - 3 && finite(drop) && drop >= 8) add(F('cpu-freio-calor', 'processador', 'alta', `Processador freando por calor (${Math.round(peak)} °C)`, `Em ${load.multiSeconds || 12} segundos de carga, o processador chegou perto do limite (${tj} °C) e o clock caiu ${comma(drop, 0)}%. Em jogo, isso vira FPS caindo depois de alguns minutos.`, { evidence: [`${Math.round(peak)} °C no pico`, `clock: ${load.clock.startMHz} → ${load.clock.endMHz} MHz`], action: { how: laptop ? 'Limpe as saídas de ar e use o notebook numa superfície dura; se ele já tem alguns anos, trocar a pasta térmica resolve muito.' : 'Confira se o cooler está bem preso e girando, a pasta térmica e o fluxo de ar do gabinete.' } }));
      else if (peak >= tj - 3 && !(['zen4', 'zen5'].includes(cpu.zen) && cpu.segment === 'desktop')) add(F('cpu-quente', 'processador', 'media', `Processador chega a ${Math.round(peak)} °C em carga`, `Está perto do limite dele (${tj} °C). Por enquanto o clock segurou, mas em sessões longas pode frear.`, { evidence: [`${Math.round(peak)} °C no pico`, finite(load.temps.cpuIdle) ? `${Math.round(load.temps.cpuIdle)} °C parado` : null], confidence: 'media' }));
      else if (['zen4', 'zen5'].includes(cpu.zen) && cpu.segment === 'desktop' && peak >= 85) add(F('cpu-zen4-95', 'processador', 'info', `${Math.round(peak)} °C em carga: normal neste Ryzen`, `Os Ryzen 7000 e 9000 de desktop sobem até 95 °C de propósito para acelerar mais; isso não é defeito.`, { evidence: [`${Math.round(peak)} °C no pico`] }));
      else if (peak < tj - 15) add(F('cpu-temp-ok', 'processador', 'ok', `Temperatura do processador sob carga: ${Math.round(peak)} °C`, null));
    }
    const limits = load.limits || {};
    if (finite(limits.maxFreqAvg) && limits.maxFreqAvg < 97) add(F('cpu-limitado', 'processador', 'media', `Processador limitado a ${Math.round(limits.maxFreqAvg)}% da frequência máxima`, onBattery ? 'Na bateria, o Windows e o notebook seguram o processador para economizar. Para jogar, use na tomada.' : 'Durante o teste, o Windows ou a BIOS seguraram a velocidade máxima do processador (plano de energia com "estado máximo" abaixo de 100%, limite de energia ou calor).', { evidence: [`frequência máxima permitida: ${Math.round(limits.maxFreqAvg)}% em média`, finite(limits.perfLimitPeak) && limits.perfLimitPeak > 0 ? `limite de desempenho de até ${Math.round(limits.perfLimitPeak)}%` : null, onBattery ? 'na bateria durante a análise' : null], confidence: 'media', action: onBattery ? null : { how: 'Em Otimização, confira o plano de energia; o laboratório mede as opções escondidas dele.', goto: 'maintenance' } }));
    else if (finite(limits.perfLimitPeak) && limits.perfLimitPeak >= 10) add(F('cpu-limite-desempenho', 'processador', 'baixa', `Limite de desempenho de até ${Math.round(limits.perfLimitPeak)}% durante a carga`, 'O processador avisou que estava sendo segurado por energia, calor ou firmware em parte do teste.', { evidence: [`limite de desempenho: até ${Math.round(limits.perfLimitPeak)}%`], confidence: 'media', action: { how: profileLaptopHow } }));
    const gpu = load.gpu;
    if (gpu?.limits?.thermal) add(F('gpu-calor', 'video', 'media', 'Placa de vídeo freando por calor', 'O driver informou que reduziu o clock da placa por temperatura.', { evidence: [finite(gpu.clockMHz) ? `clock: ${gpu.clockMHz} de ${gpu.clockMaxMHz} MHz` : null, finite(load.temps?.gpuPeak) ? `${Math.round(load.temps.gpuPeak)} °C` : null], action: { how: 'Limpe as ventoinhas da placa e melhore o fluxo de ar do gabinete.' } }));
    if (onBattery) add(F('na-bateria', 'energia', 'info', 'Análise feita na bateria', 'Os números de carga e clock ficam menores na bateria. Para comparar com as próximas análises, rode na tomada.', {}));
  }

  /** Compara com a análise anterior do mesmo PC: pontuação, temperatura, achados que sumiram e peças trocadas. */
  function compareRuns(current, previous) {
    if (!previous || !current) return null;
    const out = { at: previous.at, changes: [], resolved: [], appeared: [] };
    if (previous.fingerprint && current.fingerprint && previous.fingerprint !== current.fingerprint) {
      const diff = [];
      for (const key of ['cpu', 'board', 'memory', 'gpu', 'disk']) if ((previous.parts?.[key] || '') !== (current.parts?.[key] || '')) diff.push({ key, before: previous.parts?.[key] || null, after: current.parts?.[key] || null });
      out.hardware = diff;
    }
    // Na bateria um notebook rende menos de propósito: comparar desempenho só entre análises nas mesmas condições.
    const comparable = Boolean(current.onBattery) === Boolean(previous.onBattery);
    const pct = (a, b) => (comparable && finite(a) && finite(b) && b > 0 ? round(((a - b) / b) * 100, 1) : null);
    const multi = pct(current.scores?.multi, previous.scores?.multi);
    const single = pct(current.scores?.single, previous.scores?.single);
    if (multi !== null) out.changes.push({ key: 'multi', label: 'Processador (todos os núcleos)', pct: multi });
    if (single !== null) out.changes.push({ key: 'single', label: 'Processador (um núcleo)', pct: single });
    if (comparable && finite(current.temps?.cpuPeak) && finite(previous.temps?.cpuPeak)) out.changes.push({ key: 'temp', label: 'Temperatura do processador em carga', delta: Math.round(current.temps.cpuPeak - previous.temps.cpuPeak) });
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
    if (!comparison.hardware?.length && multi && multi.pct <= -10) add(F('desempenho-caiu', 'processador', 'media', `Processador ${comma(-multi.pct, 0)}% mais lento que na análise de ${shortDate(comparison.at)}`, temp && temp.delta >= 5 ? `E ${temp.delta} °C mais quente: poeira no cooler ou pasta térmica envelhecendo são o mais comum.` : 'Pode ser algo novo rodando por trás, plano de energia diferente ou o PC esquentando mais.', { evidence: [`todos os núcleos: ${comma(multi.pct, 1)}%`, temp ? `temperatura em carga: ${temp.delta >= 0 ? '+' : ''}${temp.delta} °C` : null], confidence: 'media', action: { how: temp && temp.delta >= 5 ? 'Limpe a poeira do cooler e das ventoinhas; se a pasta térmica tiver mais de 3 ou 4 anos, troque. Depois rode a verificação de novo para comparar.' : 'Veja o que mudou desde a última análise: programas novos rodando por trás (lista "por trás" deste relatório), plano de energia e atualizações recentes.' } }));
    if (comparison.hardware?.length) add(F('peca-nova', 'processador', 'info', 'Peça trocada desde a última análise', 'O Nexo atualizou o perfil deste PC.', { evidence: comparison.hardware.map((item) => `${item.before || '—'} → ${item.after || '—'}`) }));
  }
  Object.assign(ctx, {
    F, GPU_DRIVER_MODULES, OVERLAY_EFFICIENCY, POWER_SAVER, SEVERITY_ORDER, TDR_VENDOR, backgroundFindings,
    compareRuns, comparisonFindings, diskFindings, linuxFindings, loadFindings, memoryFindings, shortDate, tjMaxOf,
    videoFindings, virtualFindings
  });
});
