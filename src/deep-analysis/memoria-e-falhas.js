/*
 * Memória, falhas e erros do sistema: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/memoria-e-falhas'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const {
    DAY, F, GPU_DRIVER_MODULES, Hardware, MB, OVERLAY_EFFICIENCY, POWER_SAVER, TDR_VENDOR, avg, comma, finite,
    linuxFindings, max, mbText, plural, round, shortDate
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

  function windowsFindings(profile, health, facts, startup, now, add) {
    if (!health) return;
    if (health.platform === 'linux') { linuxFindings(health, add); return; }
    const events = health.events || {};
    const os = profile.os || {};
    if (os.windows10) add(F('win10', 'windows', 'media', 'Windows 10 sem atualizações de segurança', 'O suporte do Windows 10 acabou em outubro de 2025 (o ESU para uso doméstico foi até outubro de 2026). Drivers e jogos novos também vão deixando de suportar.', { evidence: [os.name || os.caption], action: { how: profile.cpu?.hybrid ? 'Este processador tem núcleos P e E: o Windows 11 também distribui melhor as tarefas entre eles.' : 'Confira se este PC aceita o Windows 11 em Configurações > Windows Update.', settings: 'windowsupdate' } }));
    if (health.rebootPending?.servicing || health.rebootPending?.update) add(F('reinicio-pendente', 'windows', 'media', 'O Windows está esperando reiniciar', 'Uma atualização já foi baixada e só termina depois de reiniciar; até lá, partes dela ficam rodando em segundo plano.', { evidence: [health.rebootPending.update ? 'Windows Update pediu reinício' : 'componentes do Windows pendentes'], action: { how: 'Reinicie quando puder (Reiniciar, não Desligar).' } }));
    const boot = Date.parse(health.lastBoot || '');
    const uptimeDays = Number.isFinite(boot) ? (now - boot) / DAY : null;
    if (uptimeDays !== null && uptimeDays >= 7) add(F('tempo-ligado', 'windows', 'baixa', `${Math.floor(uptimeDays)} dias sem reiniciar de verdade`, health.fastStartup ? 'Com a "Inicialização rápida" ligada, o Desligar não reinicia o Windows de verdade: ele hiberna o sistema. Memória fragmentada, drivers e vazamentos se acumulam desde o último Reiniciar.' : 'Vazamentos de memória e drivers se acumulam com o PC muito tempo ligado.', { evidence: [`último início completo: ${shortDate(health.lastBoot)}`, health.fastStartup ? 'inicialização rápida ligada' : null], action: { how: 'Use "Reiniciar" (não Desligar) de vez em quando.' } }));
    const codes = (health.bugCodes || []).map((item) => ({ ...bugcheckOf(item.code), count: item.count })).filter((item) => item.hex);
    const bugchecks = Math.max(events.bugcheck?.count || 0, codes.reduce((sum, item) => sum + item.count, 0));
    const loss = health.powerLoss || null;
    // Com o detalhe do evento 41: só conta como "desligou sozinho" o que não foi tela azul nem o botão segurado.
    const unexpected = loss ? loss.silent : Math.max(0, (events.unexpected?.count || 0) - bugchecks);
    const codeText = codes.slice(0, 3).map((item) => `${item.name || item.hex}${item.count > 1 ? ` (${item.count}×)` : ''}`);
    if (bugchecks > 0) add(F('tela-azul', 'windows', 'alta', `${plural(bugchecks, 'tela azul', 'telas azuis')} nos últimos 30 dias`, 'O Windows travou com erro de sistema. As causas mais comuns são driver, memória instável (XMP/overclock), temperatura ou disco; o código de cada uma aponta o grupo, e a causa provável (no topo do relatório) cruza o código com os testes.', { evidence: [events.bugcheck?.last ? `última: ${shortDate(events.bugcheck.last)}` : null, codeText.length ? `código: ${codeText.join(', ')}` : null, (health.wheaIds || []).length ? 'há erros de hardware (WHEA) no mesmo período' : null], action: { how: 'Se ligou XMP/EXPO ou overclock recentemente, teste sem. Atualize o driver de vídeo e o chipset.' } }));
    if (unexpected >= 2) add(F('desligou-sozinho', 'windows', 'media', `Desligou sem aviso ${unexpected} vezes em 30 dias`, loss ? 'O PC apagou de uma vez, sem tela azul e sem ninguém segurar o botão: é falta de energia chegando nele. Queda de luz, tomada ou filtro com mau contato, fonte no limite ou com defeito, ou superaquecimento.' : 'O PC apagou sem desligar direito (sem tela azul). Pode ser queda de energia, fonte no limite, superaquecimento, ou alguém segurando o botão de ligar.', { evidence: [events.unexpected?.last ? `último: ${shortDate(events.unexpected.last)}` : null], confidence: 'media', action: { how: 'Ligue o PC direto na tomada (sem benjamim) e confira os cabos de energia. Se acontece jogando, a fonte é a principal suspeita; se acontece parado, a tomada ou a rede elétrica.' } }));
    if (loss && loss.button >= 2) add(F('travou-botao', 'windows', 'media', `O PC travou e foi desligado no botão ${loss.button} vezes`, 'O Windows registrou que o botão de ligar foi segurado para desligar: a tela congelou e não respondia. Travada total sem tela azul costuma ser memória instável, driver de vídeo ou temperatura.', { evidence: [`${plural(loss.button, 'desligamento', 'desligamentos')} pelo botão em 30 dias`], confidence: 'media', action: { how: 'Se tem XMP/EXPO ou overclock, teste sem. Atualize o driver de vídeo. A verificação completa testa a memória e a placa sob carga.' } }));
    const whea = health.wheaIds || [];
    const corrected = whea.filter((item) => item.id === 19 || item.id === 47).reduce((sum, item) => sum + item.count, 0);
    const fatal = whea.filter((item) => item.id === 18).reduce((sum, item) => sum + item.count, 0);
    if (fatal > 0) add(F('whea-fatal', 'processador', 'alta', `${plural(fatal, 'erro fatal de hardware', 'erros fatais de hardware')} (WHEA)`, 'O processador ou a memória erraram sem conseguir corrigir: é o que causa a tela azul WHEA_UNCORRECTABLE_ERROR. Causas comuns: overclock ou XMP/EXPO instável, undervolt, temperatura, fonte no limite ou peça falhando.', { evidence: [`evento 18: ${fatal}×`], action: { how: profile.cpu?.raptorRisk ? 'Atualize a BIOS (microcódigo 0x12B ou mais novo) e teste sem XMP e sem overclock.' : 'Volte a BIOS ao padrão (sem XMP/EXPO, overclock ou undervolt) e veja se os erros param; se continuarem, teste a memória.' } }));
    const pcie = whea.filter((item) => item.id === 17).reduce((sum, item) => sum + item.count, 0);
    if (corrected > 0) {
      const raptor = profile.cpu?.raptorRisk;
      add(F('whea', 'processador', 'alta', `${plural(corrected, 'erro de hardware corrigido', 'erros de hardware corrigidos')} (WHEA)`, raptor ? 'O processador ou a memória erraram e o hardware corrigiu sozinho. Em Intel de 13ª/14ª geração isso também é sinal de desgaste por tensão alta (o problema que a Intel corrigiu por atualização de BIOS).' : 'O processador ou a memória erraram e o hardware corrigiu sozinho. Não trava na hora, mas é o primeiro sinal de instabilidade: XMP/EXPO ou overclock no limite, tensão baixa (undervolt) ou peça falhando.', { evidence: whea.map((item) => `evento ${item.id}: ${item.count}×`), action: { how: raptor ? 'Atualize a BIOS (versão de setembro de 2024 em diante, microcódigo 0x12B ou mais novo) e teste sem XMP para ver se os erros param.' : 'Se usa XMP/EXPO, overclock ou undervolt, volte ao padrão e veja se os erros param.' } }));
    }
    if (pcie > 0) add(F('whea-pcie', 'video', 'media', `${plural(pcie, 'erro corrigido', 'erros corrigidos')} no barramento PCIe`, 'A comunicação com a placa de vídeo ou um SSD NVMe teve erros (corrigidos). Costuma ser riser, slot com poeira, placa mal encaixada ou economia de energia do PCIe.', { evidence: [`evento 17: ${pcie}×`], confidence: 'media', action: { how: 'Com o PC desligado, tire e encaixe de novo a placa de vídeo (e o SSD M.2), limpe o slot e, se usa cabo extensor (riser), teste sem ele. Atualizar a BIOS também ajuda.' } }));
    if (events.firmwareLimit?.count) add(F('firmware-limite', 'processador', 'media', `O firmware limitou o processador ${plural(events.firmwareLimit.count, 'vez', 'vezes')}`, 'O Windows registrou que a BIOS reduziu a velocidade do processador (por calor ou energia). Em notebook, costuma ser poeira na ventoinha, pasta térmica seca ou carregador fraco.', { evidence: [`evento 37 do processador: ${events.firmwareLimit.count}×`, `último: ${shortDate(events.firmwareLimit.last)}`], action: { how: profile.kind === 'laptop' ? 'Use na tomada com o carregador original, deixe as saídas de ar livres e limpe a poeira das ventoinhas. Pasta térmica com mais de 3 ou 4 anos vale trocar.' : 'Limpe a poeira do cooler e confira se ele está bem preso. Se a BIOS tiver limites de energia mais baixos que o padrão, volte ao padrão (Load Optimized Defaults).' } }));
    if (events.tdr?.count) {
      const drivers = (health.tdrDrivers || []).map((item) => `${TDR_VENDOR[item.driver.toLowerCase().replace(/\.sys$/, '')] || item.driver}: ${item.count}×`);
      add(F('driver-video-travou', 'video', events.tdr.count >= 3 ? 'alta' : 'media', `O driver de vídeo travou e voltou ${plural(events.tdr.count, 'vez', 'vezes')}`, 'A tela piscou ou ficou preta e voltou: o Windows reiniciou o driver de vídeo porque ele parou de responder. Causas: driver com problema, overclock da placa, temperatura ou fonte.', { evidence: [...drivers, `último: ${shortDate(events.tdr.last)}`], action: { how: 'Atualize (ou reinstale limpo) o driver de vídeo. Se a placa tem overclock, teste sem.' } }));
    }
    const gpuCrashes = (health.crashes || []).filter((crash) => crash.modules.some((module) => GPU_DRIVER_MODULES.test(module)));
    if (gpuCrashes.length) add(F('crash-driver-video', 'video', 'media', `${gpuCrashes.map((crash) => crash.app).slice(0, 2).join(' e ')} fechou sozinho no driver de vídeo`, 'O programa caiu dentro do driver de vídeo. Atualizar ou reinstalar o driver costuma resolver.', { evidence: gpuCrashes.map((crash) => `${crash.app}: ${crash.count}× (${crash.modules.join(', ')})`) }));
    const otherCrashes = (health.crashes || []).filter((crash) => !gpuCrashes.includes(crash) && crash.count >= 3);
    if (otherCrashes.length) add(F('crashes', 'windows', 'baixa', `Programas que fecharam sozinhos: ${otherCrashes.slice(0, 3).map((crash) => crash.app).join(', ')}`, 'Fechamentos repetidos do mesmo programa costumam ser do próprio programa (atualizar ou reinstalar resolve).', { evidence: otherCrashes.slice(0, 4).map((crash) => `${crash.app}: ${crash.count}× (${crash.modules.join(', ') || 'módulo desconhecido'})`), confidence: 'media' }));
    for (const device of (health.problemDevices || []).slice(0, 3)) add(F(`dispositivo-${device.name}`, 'windows', device.code === 28 ? 'media' : 'baixa', `${device.name}: ${device.code === 28 ? 'sem driver' : 'com problema'}`, device.code === 28 ? 'O Windows encontrou esta peça mas não tem o driver dela; ela não está funcionando.' : `O Gerenciador de Dispositivos marca esta peça com erro (código ${device.code}).`, { evidence: [`código ${device.code}`], action: { how: 'Instale o driver do fabricante da placa-mãe/notebook (ou pelo Windows Update).', settings: 'windowsupdate' } }));
    if (health.planGuid === POWER_SAVER) add(F('plano-economia', 'energia', 'media', 'Plano de energia em "Economia"', 'O plano de economia limita a velocidade do processador o tempo todo.', { evidence: ['plano ativo: Economia de energia'], action: { how: 'Troque para Equilibrado em Otimização.', goto: 'maintenance' } }));
    if (health.overlayAc === OVERLAY_EFFICIENCY && (profile.kind === 'laptop' || profile.kind === 'handheld')) add(F('modo-energia', 'energia', 'baixa', 'Modo de energia em "Melhor eficiência" na tomada', 'Na tomada, o modo de eficiência segura o processador e a placa de vídeo.', { evidence: ['modo de energia (na tomada): melhor eficiência'], action: { how: 'Configurações > Sistema > Energia: escolha "Equilibrado" ou "Melhor desempenho".', settings: 'power' } }));
    if (Array.isArray(startup) && startup.length >= 15) add(F('inicializacao', 'windows', 'baixa', `${startup.length} programas abrem junto com o Windows`, 'Cada um disputa disco e processador na hora de ligar e muitos ficam rodando depois.', { evidence: startup.slice(0, 6).map((item) => item.name), action: { how: 'Em Otimização, veja a lista e tire os que não precisa.', goto: 'maintenance' } }));
    if ((events.updateFail?.count || 0) >= 3) add(F('update-falhou', 'windows', 'baixa', `Atualizações do Windows falharam ${events.updateFail.count} vezes`, 'Atualização que falha volta a baixar e tentar de novo em segundo plano.', { evidence: [`última falha: ${shortDate(events.updateFail.last)}`], action: { how: 'Configurações > Windows Update; se continuar, o reparo do sistema em Manutenção ajuda.', goto: 'maintenance' } }));
    const cpu = profile.cpu || {};
    if (cpu.dualCcdX3d && !health.vcacheService) add(F('x3d-driver', 'processador', 'media', `${cpu.model}: falta o otimizador do 3D V-Cache`, 'Neste processador só metade dos núcleos tem o cache extra. O driver de chipset da AMD instala o serviço que manda o jogo para os núcleos certos; sem ele, o jogo pode cair nos núcleos sem cache.', { evidence: ['serviço "3D V-Cache Performance Optimizer" não encontrado'], action: { how: 'Instale o "AMD Chipset Software" do site da AMD, mantenha o Modo de Jogo ligado e a Barra de Jogo do Xbox instalada e atualizada.' } }));
    if (cpu.dualCcdX3d && health.gameBar === false) add(F('x3d-gamebar', 'processador', 'baixa', 'Barra de Jogo do Xbox não instalada', `No ${cpu.model}, o Windows usa a Barra de Jogo para saber quando há um jogo aberto e escolher os núcleos com cache.`, { evidence: ['pacote Microsoft.XboxGamingOverlay ausente'], action: { how: 'Instale a "Xbox Game Bar" pela Microsoft Store.' } }));
    if (cpu.vendor === 'AMD' && /^Ryzen/.test(cpu.family || '') && cpu.segment === 'desktop' && Array.isArray(health.software) && !health.software.some((name) => /AMD Chipset Software/i.test(name))) add(F('amd-chipset', 'processador', 'baixa', 'Driver de chipset da AMD não encontrado', 'O driver de chipset traz o gerenciamento de energia afinado para Ryzen (núcleos preferidos, estados de energia). Às vezes o Windows Update instala só uma parte.', { evidence: ['"AMD Chipset Software" não aparece nos programas instalados'], confidence: 'baixa', action: { how: 'Baixe o "AMD Chipset Software" no site da AMD (ou da fabricante da placa-mãe).' } }));
    const bios = profile.board?.bios || {};
    const biosDate = Date.parse(bios.date || '');
    if (cpu.raptorRisk && Number.isFinite(biosDate) && biosDate < Date.parse('2024-09-01')) add(F('raptor-bios', 'processador', 'alta', 'BIOS antiga para este Intel de 13ª/14ª geração', `A Intel corrigiu, por atualização de BIOS, a tensão alta que desgasta o ${Hardware.cpuTitle(cpu, { vendor: false })} com o tempo (causa de travamentos e erros que só aumentam). A sua BIOS é de ${shortDate(bios.date)}/${String(bios.date).slice(0, 4)}.`, { evidence: [`BIOS ${bios.version || ''} de ${bios.date}`.trim(), Hardware.cpuLine(cpu)], action: { how: 'Atualize a BIOS pelo site da fabricante da placa-mãe para uma versão de setembro de 2024 em diante (microcódigo 0x12B ou mais novo).' } }));
    else if (cpu.socket === 'AM5' && Number.isFinite(biosDate) && biosDate < Date.parse('2023-05-01')) add(F('am5-bios', 'processador', 'media', 'BIOS AM5 anterior à correção de tensão', `As primeiras BIOS da plataforma AM5 permitiam tensão alta demais no SoC (o caso dos Ryzen 7000X3D danificados). A sua é de ${bios.date}.`, { evidence: [`BIOS ${bios.version || ''} de ${bios.date}`.trim()], action: { how: 'Atualize a BIOS pelo site da fabricante da placa-mãe.' } }));
    else if (Number.isFinite(biosDate) && now - biosDate > 4 * 365 * DAY && profile.kind === 'desktop') add(F('bios-antiga', 'processador', 'info', `BIOS de ${String(bios.date).slice(0, 4)}`, 'Atualizações de BIOS trazem correções de estabilidade, compatibilidade de memória e de processadores novos. Atualize só se tiver um motivo (instabilidade ou peça nova): o processo exige cuidado.', { evidence: [`BIOS ${bios.version || ''} de ${bios.date}`.trim()], confidence: 'media' }));
    for (const adapter of profile.network || []) {
      if (adapter.kind === 'ethernet' && adapter.up && adapter.linkMbps && adapter.linkMbps <= 100 && adapter.gigabitCapable) add(F('rede-100', 'rede', 'media', `Cabo de rede a ${adapter.linkMbps} Mb/s (a placa aceita 1 Gb/s ou mais)`, 'O link caiu para 100 Mb/s: quase sempre é cabo danificado, cabo antigo de 4 fios ou porta do roteador. Internet acima de 100 Mb/s fica limitada.', { evidence: [`${adapter.description}: ${adapter.linkMbps} Mb/s`], action: { how: 'Troque o cabo (Cat5e ou melhor) ou teste outra porta do roteador.' } }));
      if (adapter.kind === 'wifi' && adapter.up && adapter.wifi) {
        if (finite(adapter.wifi.signal) && adapter.wifi.signal < 50) add(F('wifi-sinal', 'rede', 'baixa', `Sinal do Wi-Fi fraco (${adapter.wifi.signal}%)`, 'Sinal fraco aumenta o ping e as perdas de pacote, que no jogo viram "lag".', { evidence: [`${adapter.description}: ${adapter.wifi.signal}%`, adapter.wifi.band ? `${comma(adapter.wifi.band, Math.round(adapter.wifi.band * 10) === 24 ? 1 : 0)} GHz` : null], action: { how: 'Aproxime o PC do roteador ou use cabo; um repetidor mesh também ajuda.' } }));
        if (Math.round(adapter.wifi.band * 10) === 24 && /ac|ax|be/.test(adapter.wifi.standard || '')) add(F('wifi-24', 'rede', 'baixa', 'Wi-Fi na faixa de 2,4 GHz', 'Sua placa aceita 5 GHz, que tem menos interferência e mais velocidade a curta distância. Em 2,4 GHz o ping varia mais.', { evidence: [`${adapter.description}: ${adapter.wifi.standard}, 2,4 GHz`], confidence: 'media', action: { how: 'Se o roteador tem uma rede de 5 GHz (às vezes com "5G" no nome), conecte nela.' } }));
      }
    }
    if (profile.battery?.wear !== null && profile.battery?.wear >= 30) add(F('bateria', 'energia', 'info', `Bateria com ${profile.battery.wear}% de desgaste`, 'A bateria segura menos carga que quando era nova. Não afeta o desempenho na tomada.', { evidence: [`capacidade atual: ${comma(profile.battery.fullWh, 0)} de ${comma(profile.battery.designWh, 0)} Wh`] }));
    if ((events.lowMemory?.count || 0) > 0) add(F('memoria-esgotou', 'memoria', 'media', `O Windows avisou memória esgotada ${plural(events.lowMemory.count, 'vez', 'vezes')}`, 'A memória (RAM mais paginação) chegou ao limite e o Windows avisou que ia fechar programas. Jogo fechando sozinho e travadas longas costumam vir daí.', { evidence: [`último aviso: ${shortDate(events.lowMemory.last)}`], action: { how: 'Feche o que não usa durante o jogo e deixe o arquivo de paginação no automático. Se acontece sempre, mais memória resolve.' } }));
    if (!bugchecks && !unexpected && !(loss?.button >= 2) && !corrected && !events.tdr?.count && !((events.disk?.count || 0) + (events.storReset?.count || 0))) add(F('estavel', 'windows', 'ok', 'Nenhuma tela azul, travamento de driver ou erro de disco em 30 dias', null));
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
      add(F('mem-teste-erros', 'memoria', 'alta', `A memória errou no teste: ${plural(memtest.errors, 'erro', 'erros')}`, `Gravei padrões em ${tested} da memória e conferi palavra por palavra: algumas voltaram diferentes. Memória que erra causa tela azul, jogo fechando sozinho e arquivo corrompido. ${over ? 'A memória está acima da velocidade padrão (XMP/EXPO): quase sempre é o perfil no limite do que o pente ou o processador aguentam.' : 'Sem perfil de memória ligado, o mais provável é um pente com defeito ou mal encaixado.'}`, {
        evidence: [`${tested} testados em ${plural(memtest.passes || 0, 'passada', 'passadas')}`, single ? 'um bit trocado por vez (típico de instabilidade)' : bits.length ? 'vários bits trocados (típico de pente com defeito ou endereço errado)' : null, over ? `memória a ${memory.configured} MT/s` : null],
        action: { how: over ? 'Na BIOS, desligue o XMP/EXPO (ou baixe um degrau a velocidade) e rode a verificação de novo. Se os erros sumirem, era o perfil.' : 'Desligue o PC, tire e encaixe de novo os pentes; se continuar, teste um pente por vez para achar o defeituoso.' }
      }));
    } else if ((memtest.passes || 0) >= 2) {
      add(F('mem-teste-ok', 'memoria', 'ok', `Memória sem erros no teste (${tested}, ${plural(memtest.passes, 'passada', 'passadas')})`, null));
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
    const evidence = [`${stress.tempPeak} °C depois de ${stress.seconds || 45} s de carga`, finite(stress.clockStart) && finite(stress.clockEnd) ? `clock: ${stress.clockStart} → ${stress.clockEnd} MHz` : null, finite(stress.powerPeak) ? `energia: ${stress.powerPeak}${finite(stress.powerLimit) ? ` de ${stress.powerLimit}` : ''} W` : null, finite(stress.hotspot) ? `ponto mais quente: ${stress.hotspot} °C` : null];
    const how = laptop ? 'Use o notebook numa superfície dura e com as saídas de ar livres; se as ventoinhas estiverem com poeira, uma limpeza resolve. Um suporte com ventilação ajuda.' : 'Limpe a poeira das ventoinhas da placa e do gabinete e confira se o gabinete puxa ar frio (ventoinha na frente) e solta o quente (atrás/em cima).';
    if (stress.thermalHits >= 2 && finite(stress.dropPct) && stress.dropPct >= 6) add(F('gpu-calor', 'video', 'alta', `Placa de vídeo freando por calor (${stress.tempPeak} °C)`, `Em ${stress.seconds || 45} segundos de carga, o driver reduziu o clock por temperatura e a placa perdeu ${comma(stress.dropPct, 0)}% de velocidade. Em jogo isso vira FPS caindo depois de alguns minutos.`, { evidence, action: { how } }));
    else if (stress.tempPeak >= limit) add(F('gpu-quente', 'video', 'media', `Placa de vídeo chega a ${stress.tempPeak} °C em menos de um minuto`, 'Está perto do ponto em que ela começa a frear para se proteger. Em sessões longas de jogo, a temperatura sobe mais.', { evidence, action: { how } }));
    else if (stress.tempPeak <= limit - 10) add(F('gpu-temp-ok', 'video', 'ok', `Placa de vídeo sob carga: ${stress.tempPeak} °C`, null));
  }

  /* ---------------- Disco: gravação de verdade (worker disktest) ---------------- */
  const DISK_FLOOR = { nvme: 400, ssd: 150, hdd: 40, usb: 15 };
  function diskTestFindings(test, profile, add) {
    if (!test || !finite(test.seqWriteMBs)) return;
    const disk = (profile.disks || []).find((item) => item.system) || (profile.disks || [])[0] || {};
    const kind = disk.kind || 'ssd';
    const floor = DISK_FLOOR[kind] ?? 100;
    const name = disk.model || 'O disco do sistema';
    const lat = test.latency || {};
    const evidence = [`gravação contínua: ${Math.round(test.seqWriteMBs)} MB/s (${test.sizeMB} MB)`, finite(lat.p50Ms) ? `gravação pequena confirmada: ${comma(lat.p50Ms, 1)} ms (pior: ${comma(lat.maxMs ?? lat.p99Ms, 0)} ms)` : null];
    if (test.seqWriteMBs < floor && !profile.virtual) {
      add(F('disco-lento', 'disco', kind === 'hdd' ? 'media' : 'alta', `${name} gravando a só ${Math.round(test.seqWriteMBs)} MB/s`, `Para ${{ nvme: 'um SSD NVMe', ssd: 'um SSD SATA', hdd: 'um HD', usb: 'um disco USB' }[kind] || 'este tipo de disco'}, o esperado é bem mais (acima de ${floor} MB/s mesmo nos mais simples). Causas comuns: disco quase cheio, SSD esquentando ou no fim da vida útil, link PCIe reduzido ou algo gravando ao mesmo tempo.`, { evidence, confidence: 'media', action: { how: 'Libere espaço (Manutenção > Limpeza), feche o que estiver baixando e rode a verificação de novo. Se continuar lento, o SSD pode estar falhando: faça cópia do que importa.', goto: 'maintenance' } }));
    } else if (kind !== 'hdd' && finite(lat.maxMs) && lat.maxMs >= 400) {
      add(F('disco-engasgos', 'disco', 'baixa', `O disco parou por até ${Math.round(lat.maxMs)} ms em gravações pequenas`, 'Um SSD saudável confirma uma gravação pequena em poucos milissegundos. Pausas longas aparecem como travadinhas ao abrir e salvar coisas (e no carregamento de jogos).', { evidence, confidence: 'media', action: { how: 'Deixe pelo menos 15% do disco livre e atualize o firmware do SSD pelo programa do fabricante (Samsung Magician, WD Dashboard, Crucial Storage Executive…). Se continuar, o SSD pode estar no fim da vida: faça cópia do que importa.' } }));
    } else {
      add(F('disco-velocidade-ok', 'disco', 'ok', `Disco do sistema gravando a ${Math.round(test.seqWriteMBs)} MB/s`, null));
    }
  }
  Object.assign(ctx, {
    BUGCHECKS, bugcheckOf, diskTestFindings, gpuStressFindings, memoryOverclocked, memtestFindings,
    summarizeGpuStress, windowsFindings
  });
});
