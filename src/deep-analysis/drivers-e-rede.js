/*
 * Drivers instalados e rede: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/drivers-e-rede'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { DAY, F, Hardware, comma, finite, plural, round } = ctx;
  /* ---------------- Drivers instalados ---------------- */
  const VIRTUAL_NET = /wan miniport|microsoft|hyper-v|virtual|vpn|tap-|tap |wintun|wireguard|bluetooth device|loopback|kernel debug|teredo|isatap|6to4|npcap|virtualbox|vmware|zerotier|tailscale|hamachi|radmin|openvpn|fortinet|cisco anyconnect|wi-fi direct/i;
  const PHYSICAL_NET_MAKER = /realtek|intel|killer|rivet|mediatek|qualcomm|atheros|broadcom|marvell|aquantia|ralink|tp-link|asus|d-link|netgear/i;
  const VIRTUAL_AUDIO = /virtual|nvidia high definition|nvidia virtual|amd high definition|intel.*display audio|steam streaming|voicemeeter|vb-audio|nahimic mirroring|sonic studio virtual|oculus|discord/i;
  /** Agrupa os drivers por função e marca idade e driver genérico. Nada de caminho; só nome, fabricante, versão e data. */
  function summarizeDrivers(list = [], now = Date.now()) {
    const rows = (list || []).filter((item) => item && item.name);
    const age = (date) => { const at = Date.parse(date || ''); return Number.isFinite(at) ? Math.max(0, Math.round((now - at) / DAY)) : null; };
    const pick = (cls, test) => rows.filter((item) => item.cls === cls && test(item)).map((item) => ({ ...item, ageDays: age(item.date), generic: /^microsoft/i.test(item.provider || '') && PHYSICAL_NET_MAKER.test(`${item.name} ${item.maker || ''}`) }));
    const groups = {
      gpu: pick('DISPLAY', (item) => !/basic display|remote|virtual|parsec|idd|meta|spacedesk/i.test(item.name)),
      net: pick('NET', (item) => !VIRTUAL_NET.test(item.name) || PHYSICAL_NET_MAKER.test(item.name)),
      audio: pick('MEDIA', (item) => !VIRTUAL_AUDIO.test(item.name) && /realtek|conexant|cirrus|idt|via|creative|sound blaster|audio|áudio/i.test(item.name)),
      chipset: pick('SYSTEM', (item) => /intel|amd|advanced micro/i.test(item.provider || '') && /management engine|serial io|smbus|gpio|psp|chipset|pci express root|i2c|dynamic tuning|gna|platform/i.test(item.name)),
      storage: pick('SCSIADAPTER', () => true).concat(pick('HDC', () => true)),
      bluetooth: pick('BLUETOOTH', (item) => !/enumerator|le generic|rfcomm|device \(|microsoft/i.test(item.name))
    };
    return { groups, unsigned: rows.filter((item) => item.signed === false).map((item) => item.name).slice(0, 6), total: rows.length };
  }
  function driverFindings(drivers, profile, add) {
    if (!drivers?.groups) return;
    const g = drivers.groups;
    const year = (item) => String(item.date || '').slice(0, 4);
    const nets = g.net.filter((item) => PHYSICAL_NET_MAKER.test(`${item.name} ${item.maker || ''}`) && !/microsoft/i.test(item.maker || ''));
    for (const item of nets) {
      if (item.generic) add(F(`driver-rede-generico-${item.name}`, 'rede', 'baixa', `${item.name}: driver genérico do Windows`, 'O Windows instalou um driver básico para esta placa de rede. Ele funciona, mas costuma não ter as correções de economia de energia e de latência do driver do fabricante (Wi-Fi caindo e ping oscilando são os sintomas típicos).', { evidence: [`driver da Microsoft ${item.version || ''}`.trim()], confidence: 'media', action: { how: 'Instale o driver do fabricante da placa (ou do notebook/placa-mãe).' } }));
      else if (finite(item.ageDays) && item.ageDays > 3 * 365) add(F(`driver-rede-antigo-${item.name}`, 'rede', 'baixa', `Driver de rede de ${year(item)} (${item.name})`, 'Drivers de rede antigos estão entre as causas mais comuns de latência de DPC (engasgos), Wi-Fi caindo e ping instável. O fabricante costuma ter versões bem mais novas.', { evidence: [`${item.provider || 'fabricante'} ${item.version || ''} de ${item.date}`.trim()], confidence: 'media', action: { how: 'Baixe a versão nova no site do fabricante da placa de rede ou do notebook/placa-mãe.' } }));
    }
    const audio = g.audio.find((item) => /realtek/i.test(item.name) && finite(item.ageDays) && item.ageDays > 5 * 365);
    if (audio) add(F('driver-audio-antigo', 'windows', 'info', `Driver de áudio de ${year(audio)}`, 'Funciona, mas drivers de áudio antigos às vezes causam estalos e latência de DPC. Atualize só se tiver esses sintomas: pegue a versão do site da placa-mãe ou do notebook.', { evidence: [`${audio.name} ${audio.version || ''}`.trim()], confidence: 'media' }));
    const chipset = g.chipset.filter((item) => finite(item.ageDays) && item.ageDays > 5 * 365);
    if (chipset.length >= 2 && profile.kind === 'desktop') add(F('driver-chipset-antigo', 'processador', 'info', `Drivers do chipset de ${year(chipset[0])}`, 'O driver de chipset traz o gerenciamento de energia e as correções da plataforma. Atualizar é seguro e rápido pelo site da Intel/AMD ou da placa-mãe.', { evidence: chipset.slice(0, 3).map((item) => `${item.name}: ${item.date}`), confidence: 'media' }));
    if (drivers.unsigned.length) add(F('driver-sem-assinatura', 'windows', 'info', `${plural(drivers.unsigned.length, 'driver sem assinatura', 'drivers sem assinatura')}`, 'Drivers sem assinatura digital não passaram pela verificação da Microsoft. Às vezes são de ferramentas de overclock ou RGB antigas; se você não reconhece, vale desinstalar o programa que trouxe.', { evidence: drivers.unsigned.slice(0, 4), confidence: 'media', action: { how: 'Em Configurações > Aplicativos, procure o programa que instalou esse driver (ferramenta de RGB, overclock ou controle antigo). Se não usa mais, desinstale.' } }));
    const old = [...nets.filter((item) => item.generic || (finite(item.ageDays) && item.ageDays > 3 * 365))];
    if (!old.length && g.gpu.length && !drivers.unsigned.length) add(F('drivers-ok', 'windows', 'ok', 'Drivers de rede e vídeo instalados pelo fabricante', null));
  }

  /* ---------------- Rede: um minuto medindo ---------------- */
  /** Série de "pings" (tempo para abrir conexão): mediana, p95, oscilação média, perdas e picos. */
  function summarizePings(values = [], lost = 0) {
    const list = values.filter(finite);
    const total = list.length + lost;
    if (!total) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const at = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))] : null);
    let jitter = 0;
    for (let i = 1; i < list.length; i += 1) jitter += Math.abs(list[i] - list[i - 1]);
    const median = at(0.5);
    return {
      count: total, ms: finite(median) ? round(median, 1) : null, p95: finite(at(0.95)) ? round(at(0.95), 1) : null, best: finite(sorted[0]) ? round(sorted[0], 1) : null,
      jitter: list.length > 1 ? round(jitter / (list.length - 1), 1) : null, loss: round((lost / total) * 100, 1),
      spikes: finite(median) ? list.filter((value) => value > median + Math.max(40, median)).length : 0
    };
  }
  function networkFindings(net, profile, add) {
    if (!net) return;
    const wifi = (profile.network || []).some((adapter) => adapter.kind === 'wifi' && adapter.up) && !(profile.network || []).some((adapter) => adapter.kind === 'ethernet' && adapter.up);
    const local = net.gateway;
    const remote = net.internet;
    const via = wifi ? 'Wi-Fi' : 'cabo';
    const localFix = wifi ? 'Teste com o PC mais perto do roteador ou ligado por cabo; em Wi-Fi, prefira a rede de 5 GHz.' : 'Troque o cabo de rede ou a porta do roteador e reinicie o roteador.';
    const ev = [local ? `roteador: ${comma(local.ms ?? 0, 0)} ms (oscila ${comma(local.jitter ?? 0, 0)} ms, perdeu ${comma(local.loss, 0)}%)` : null, remote ? `internet: ${comma(remote.ms ?? 0, 0)} ms (95% abaixo de ${comma(remote.p95 ?? 0, 0)} ms, perdeu ${comma(remote.loss, 0)}%)` : null, `ligado por ${via}`];
    let problem = false;
    // 1.1.1.1 e 8.8.8.8 bloqueados (rede de empresa, firewall) mas um site de verdade abriu: não é "sem internet".
    const webOk = (net.doctor?.checks || []).some((check) => check.id === 'http' && check.level !== 'problema');
    if (remote && !finite(remote.ms) && webOk) return;
    if (remote && !finite(remote.ms)) {
      add(F('rede-sem-internet', 'rede', 'alta', 'Sem resposta da internet durante o teste', local && finite(local.ms) ? 'O roteador respondeu, mas nada passou dele para a internet: o problema está no roteador, no modem ou na operadora.' : 'Nem o roteador respondeu: confira o cabo ou o Wi-Fi deste PC.', { evidence: ev, action: { how: local && finite(local.ms) ? 'Reinicie o modem e o roteador (tire da tomada por 30 segundos). Se continuar, ligue para a operadora.' : 'Confira se o Wi-Fi está conectado ou se o cabo está firme nas duas pontas.' } }));
      return;
    }
    if (remote && remote.loss >= 2) {
      problem = true;
      const atHome = local && local.loss >= 1;
      add(F('rede-perda', 'rede', remote.loss >= 5 ? 'alta' : 'media', `Perdendo ${comma(remote.loss, 0)}% dos pacotes`, atHome ? `As perdas já acontecem entre o PC e o roteador: o problema é dentro de casa (${via}), não a operadora.` : 'Até o roteador está tudo certo; as perdas acontecem depois dele (roteador sobrecarregado ou a operadora). No jogo, isso vira teletransporte e "lag".', { evidence: ev, action: { how: atHome ? localFix : 'Reinicie o roteador. Se continuar, registre a perda com a operadora (o Nexo mostra os números).' } }));
    }
    const swing = remote && finite(remote.p95) && finite(remote.ms) ? remote.p95 - remote.ms : null;
    if (remote && ((finite(remote.jitter) && remote.jitter >= 15) || (finite(swing) && swing >= 40))) {
      problem = true;
      const atHome = local && ((finite(local.jitter) && local.jitter >= 8) || (finite(local.p95) && local.p95 >= (wifi ? 40 : 10)));
      add(F('rede-oscila', 'rede', (remote.jitter || 0) >= 30 || (swing || 0) >= 80 ? 'media' : 'baixa', `Ping oscilando: de ${comma(remote.best ?? remote.ms, 0)} a ${comma(remote.p95, 0)} ms`, atHome ? `A variação começa já no caminho até o roteador (${via}). Oscilação é o que o jogo sente como travadinhas de rede, mesmo com ping médio bom.` : 'O caminho até o roteador está estável; a variação vem da internet (alguém baixando ou assistindo em casa, ou a operadora).', { evidence: ev, confidence: 'media', action: { how: atHome ? localFix : 'Veja se alguém está baixando ou transmitindo na mesma rede; roteadores com "QoS" ou "SQM" seguram isso.' } }));
    }
    if (local && finite(local.ms) && local.ms >= (wifi ? 25 : 8) && !problem) {
      problem = true;
      add(F('rede-roteador-lento', 'rede', 'baixa', `O roteador demora ${comma(local.ms, 0)} ms para responder`, wifi ? 'No Wi-Fi o normal é abaixo de 10 ms. Sinal fraco, interferência ou muitos aparelhos na mesma rede deixam tudo mais lento.' : 'Por cabo, o roteador deveria responder em 1 a 2 ms.', { evidence: ev, confidence: 'media', action: { how: localFix } }));
    }
    for (const check of (net.doctor?.checks || []).filter((item) => item.level === 'problema' || item.level === 'aviso')) {
      problem = true;
      const fix = check.fix ? (net.doctor.fixes || []).find((item) => item.id === check.fix) || { id: check.fix } : null;
      add(F(`rede-${check.id}`, 'rede', check.level === 'problema' ? 'media' : 'baixa', check.title, check.detail, { confidence: 'media', action: fix ? { netFix: { id: fix.id, label: fix.label || null, provider: fix.provider || null, admin: Boolean(fix.admin), lastResort: Boolean(fix.lastResort), restart: Boolean(fix.restart) } } : null }));
    }
    if (!problem && remote && finite(remote.ms)) add(F('rede-ok', 'rede', 'ok', `Rede estável: ${comma(remote.ms, 0)} ms até a internet, sem perdas`, null));
  }

  /* ---------------- Erros que apareceram DURANTE os testes ---------------- */
  function duringFindings(during, add) {
    if (!during) return;
    if (during.whea > 0) add(F('teste-whea', 'processador', 'alta', 'O hardware registrou erro durante os testes', 'Enquanto o Nexo colocava carga no PC, o processador ou a memória erraram (evento WHEA). Isso mostra instabilidade sob carga: overclock, undervolt, perfil XMP/EXPO no limite, temperatura ou fonte.', { evidence: [`${plural(during.whea, 'erro WHEA', 'erros WHEA')} durante a verificação`], action: { how: 'Volte overclock e undervolt ao padrão, desligue o XMP/EXPO para testar e confira a temperatura. Se o erro continuar, atualize a BIOS da placa-mãe.' } }));
    if (during.tdr > 0) add(F('teste-tdr', 'video', 'alta', 'O driver de vídeo travou durante o teste', 'A placa de vídeo parou de responder enquanto trabalhava e o Windows reiniciou o driver. Sob carga isso aponta para overclock da placa, temperatura, fonte ou driver com problema.', { evidence: [`${plural(during.tdr, 'travada', 'travadas')} do driver durante a verificação`] }));
    if (during.disk > 0) add(F('teste-disco', 'disco', 'alta', 'O disco deu erro durante o teste', 'O Windows registrou falha de leitura ou gravação enquanto o Nexo media o disco. Faça cópia do que importa.', { evidence: [`${plural(during.disk, 'erro', 'erros')} de disco durante a verificação`] }));
  }

  /* ---------------- Causa provável: cruza todas as pistas ---------------- */
  /*
   * Como um técnico pensaria: primeiro o sintoma (tela azul, desligamento, travada do vídeo, engasgo, lentidão, lag),
   * depois cada suspeito ganha pontos pelas pistas que apontam para ele, e o relatório diz a causa mais provável, por que
   * (as pistas) e o próximo passo. Um suspeito só aparece com pista de verdade; empate vira "também pode ser".
   */
  const SUSPECTS = {
    memoria: { area: 'memoria', what: 'memória instável', fix: 'bios-memoria' },
    video: { area: 'video', what: 'placa de vídeo ou o driver dela', fix: 'driver' },
    driver: { area: 'windows', what: 'um driver com problema', fix: 'drivers' },
    disco: { area: 'disco', what: 'o disco', fix: 'disco' },
    processador: { area: 'processador', what: 'o processador (tensão, temperatura ou desgaste)', fix: 'bios' },
    fonte: { area: 'energia', what: 'a fonte de energia ou a tomada', fix: 'fonte' },
    calor: { area: 'processador', what: 'superaquecimento', fix: 'limpeza' }
  };
  const CAUSE_HOW = {
    memoria: 'Na BIOS, desligue o XMP/EXPO (ou baixe a velocidade um degrau) e rode a verificação de novo. Se os erros sumirem, era o perfil de memória.',
    memoriaPadrao: 'A memória já está na velocidade padrão, então o suspeito é um pente: desligue o PC, tire e encaixe de novo os pentes e rode o Diagnóstico de Memória do Windows. Se continuar, teste um pente por vez para achar o defeituoso.',
    video: 'Reinstale o driver de vídeo do site do fabricante (opção de instalação limpa). Se tiver overclock na placa, volte ao padrão; limpe as ventoinhas.',
    driver: 'Atualize os drivers da placa-mãe (chipset), da rede e do vídeo pelo site do fabricante. O código da tela azul costuma apontar o grupo.',
    disco: 'Faça cópia do que importa agora. Depois, em Manutenção, rode o reparo do sistema; se os erros continuarem, troque o cabo SATA ou o disco.',
    processador: 'Atualize a BIOS da placa-mãe (traz as correções de tensão e microcódigo) e volte overclock/undervolt ao padrão.',
    fonte: 'Ligue o PC direto na tomada (sem benjamim ou filtro velho) e confira os cabos de energia da placa de vídeo. Desligar sozinho sem tela azul e sem calor costuma ser fonte no limite ou com defeito.',
    calor: 'Limpe a poeira das ventoinhas e do dissipador; se o processador ou a placa tiverem mais de 3 ou 4 anos, a pasta térmica pode estar seca.'
  };

  /* ======================================================================================================
   * Plano para este PC: o que fazer na BIOS, o que o laboratório testa NESTE setup e o que acompanhar
   * ==================================================================================================== */
  const LAB_KNOBS = {
    cpu: ['perfepp', 'boostmode', 'minstate', 'incpol', 'boostpol'], hybrid: ['perfepp1', 'minstate1', 'maxstate1', 'incpol1', 'decpol1', 'heteropolicy', 'schedpolicy', 'shortschedpolicy'], parking: ['mincores'],
    cooling: ['cooling'], amd: ['amdslider'], nvme: ['nvmeidle', 'nvmeidle2', 'nvmetol', 'nvmetol2', 'nvmenoppme'], sata: ['ahcilpm', 'ahciadaptive'], aspm: ['aspm'], wifi: ['wifipower']
  };
  function plan(profile, findings = []) {
    const steps = [];
    const P = (id, kind, title, why, extra = {}) => steps.push({ id, kind, title, why, ...extra });
    const cpu = profile.cpu || {};
    const memory = profile.memory || {};
    const chip = profile.board?.chipset || null;
    const laptop = profile.kind === 'laptop' || profile.kind === 'handheld';
    const windows = profile.os?.platform !== 'linux';
    const has = (id) => findings.some((item) => item.id === id);
    const cpuName = Hardware.cpuTitle(cpu, { vendor: false }) || 'este processador';
    if (!profile.virtual) {
      if (has('mem-xmp')) {
        const kit = memory.rated ? 'Os pentes são de ' + memory.rated : 'A memória é mais rápida do que está rodando';
        P('bios-xmp', 'bios', `Ligar o perfil ${cpu.socket === 'AM5' ? 'EXPO' : 'XMP'} da memória`, `${kit} e ${chip ? 'a ' + chip.id : 'a placa'} aceita.`);
      }
      const gpu = (profile.gpus || []).find((item) => item.discrete && item.rebarCapable);
      if (gpu && !laptop && (has('gpu-rebar') || has('gpu-rebar-arc') || !has('gpu-rebar-ok'))) P('bios-rebar', 'bios', 'Conferir o Resizable BAR', `A ${gpu.name} aceita${cpu.apuPcie3 ? '' : ' e a plataforma também'}; na BIOS ficam "Above 4G Decoding" e "Re-Size BAR".`, { done: has('gpu-rebar-ok') });
      const biosDate = Date.parse(profile.board?.bios?.date || '');
      if (cpu.raptorRisk) P('bios-microcode', 'bios', 'BIOS com microcódigo 0x12B ou mais novo', `Protege o ${cpuName} do desgaste de tensão.`, { done: Number.isFinite(biosDate) && biosDate >= Date.parse('2024-09-01') });
      if (cpu.socket === 'AM5' && has('am5-bios')) P('bios-am5', 'bios', 'Atualizar a BIOS AM5', 'As primeiras versões permitiam tensão alta demais no SoC.');
    }
    if (windows) {
      P('lab-cpu', 'laboratorio', 'Política de energia do processador', `EPP, turbo, piso e resposta a picos: o ponto ideal muda de processador para processador. O laboratório mede no ${cpuName}.`, { knobs: LAB_KNOBS.cpu });
      if (cpu.hybrid) P('lab-hybrid', 'laboratorio', 'Núcleos de eficiência', 'Como os núcleos E entram em ação muda engasgos em jogo; o laboratório testa a política deles separada.', { knobs: LAB_KNOBS.hybrid });
      if (cpu.dualCcdX3d || (cpu.cores || 0) >= 12) P('lab-parking', 'laboratorio', 'Estacionamento de núcleos', `${cpu.dualCcdX3d ? 'No X3D de dois blocos, o estacionamento decide onde o jogo roda.' : 'Com muitos núcleos, quantos ficam acordados muda a resposta.'}`, { knobs: LAB_KNOBS.parking });
      if (laptop) P('lab-cooling', 'laboratorio', 'Política de resfriamento', 'Em notebook, reduzir o clock antes de acelerar a ventoinha pode cortar desempenho cedo.', { knobs: LAB_KNOBS.cooling });
      if (laptop && cpu.vendor === 'AMD') P('lab-amd', 'laboratorio', 'Modo de energia da AMD', 'Notebooks Ryzen têm um seletor de energia próprio além do do Windows.', { knobs: LAB_KNOBS.amd });
      const disks = profile.disks || [];
      if (disks.some((disk) => disk.kind === 'nvme')) P('lab-nvme', 'laboratorio', 'Economia de energia do SSD NVMe', 'O cochilo do SSD economiza, mas o primeiro acesso depois dele demora; o laboratório mede esse atraso.', { knobs: LAB_KNOBS.nvme });
      if (disks.some((disk) => disk.kind === 'ssd')) P('lab-sata', 'laboratorio', 'Economia de energia do SSD SATA', 'Mesma ideia no SATA (gerenciamento de energia do link).', { knobs: LAB_KNOBS.sata });
      if ((profile.gpus || []).some((gpu) => gpu.discrete) || disks.some((disk) => disk.kind === 'nvme')) P('lab-aspm', 'laboratorio', 'Economia do PCI Express (ASPM)', 'Em alguns PCs o link acordando causa engasgos; em outros não muda nada. Só medindo.', { knobs: LAB_KNOBS.aspm });
      if ((profile.network || []).some((adapter) => adapter.kind === 'wifi' && adapter.up)) P('lab-wifi', 'laboratorio', 'Economia de energia do Wi-Fi', 'Cochilos do adaptador sobem o ping e a variação dele.', { knobs: LAB_KNOBS.wifi });
    }
    P('watch-session', 'acompanhar', 'Gravar uma sessão de jogo', 'Mostra o que limita o PC no jogo de verdade (processador, um núcleo, placa de vídeo, memória) e confirma se os ajustes renderam.', { goto: 'sessions' });
    P('watch-again', 'acompanhar', 'Repetir esta análise depois de cada mudança', 'O Nexo compara com esta e mostra o que melhorou, o que piorou e se o desempenho caiu com o tempo.');
    return steps;
  }
  Object.assign(ctx, {
    CAUSE_HOW, LAB_KNOBS, SUSPECTS, driverFindings, duringFindings, networkFindings, plan, summarizeDrivers,
    summarizePings
  });
});
