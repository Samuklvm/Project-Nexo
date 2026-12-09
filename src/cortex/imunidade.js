/*
 * Imunidade (fase 3 do plano-mestre): o órgão que cuida do que costuma quebrar sem avisar. Puro: sem DOM, sem disco,
 * sem relógio (quem chama passa `agora`). Tudo aqui só LÊ e explica; nada desliga VBS, HVCI, Secure Boot ou o
 * Windows Update, e nada apaga cache de shader sozinho.
 *
 *  1. nvmeLog(bytes) / nvme(log, historico): saúde do SSD lida direto do controlador (registro de saúde NVMe, 512
 *     bytes) ou pelo WMI/CIM quando o driver (Intel RST) não deixa; previsão de desgaste pela tendência.
 *  2. autopsia(dumps, eventos): tela azul sem WinDbg. O código de parada vem do cabeçalho do arquivo de despejo, o
 *     suspeito vem dos endereços da pilha que caem dentro de um driver; erro WHEA minutos antes aponta hardware.
 *  3. drivers(auditoria): assinatura Authenticode, HVCI rodando de verdade, lista de bloqueio de drivers vulneráveis,
 *     drivers vulneráveis conhecidos (WinRing0 e cia.). No Linux, as letras do kernel "tainted".
 *  4. shader(caches, ctx): o oráculo do cache de shader. Nunca apagar cache saudável; depois de driver novo, esperar 5
 *     aberturas de jogo; mesmo depois, só os arquivos de dentro (nunca a pasta), só a pedido.
 *  5. freio(amostras, eventos): o desembaralhador de throttling. Calor no silício x fome de energia (VRM/PPT/TDC/EDC,
 *     limite de energia da placa) x rédea do firmware (Kernel-Processor-Power 37, PROCHOT).
 *  6. calorDia(linhas) / deriva(dias): o quanto o PC esquenta para a mesma carga, dia a dia, e a tendência (pasta
 *     térmica secando, poeira, ventoinha).
 *  7. emboscadas(info, habito, agora): o escudo contra a manutenção do Windows que acorda no meio da partida.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoImunidade = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const DIA = 86400000;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const r1 = (v) => (finite(v) ? Math.round(v * 10) / 10 : null);
  const pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const virgula = (v, d = 1) => (finite(v) ? v.toFixed(d).replace('.', ',') : '--');
  const NIVEL = { ok: 0, info: 1, atencao: 2, critico: 3 };
  const pior = (itens) => itens.reduce((a, i) => (NIVEL[i.nivel] > NIVEL[a] ? i.nivel : a), 'ok');

  /* ---------------- 1. NVMe ---------------- */
  /** Lê o registro de saúde NVMe (Get Log Page 02h, 512 bytes, little-endian). bytes: Uint8Array/Buffer/array. */
  function nvmeLog(bytes) {
    const b = bytes && bytes.length >= 512 ? bytes : null;
    if (!b) return null;
    const u16 = (o) => b[o] | (b[o + 1] << 8);
    // Os campos de 128 bits: os 53 bits baixos bastam (um SSD não escreve 4 zetabytes).
    const u128 = (o) => { let v = 0; for (let i = 6; i >= 0; i--) v = v * 256 + b[o + i]; return v; };
    const kelvin = (k) => (k > 0 && k < 500 ? k - 273 : null);
    const sensores = [];
    for (let i = 0; i < 8; i++) { const c = kelvin(u16(200 + i * 2)); if (c !== null) sensores.push(c); }
    return {
      fonte: 'controlador',
      critical: b[0],
      tempC: kelvin(u16(1)),
      spare: b[3], spareThreshold: b[4], used: b[5],
      unitsRead: u128(32), unitsWritten: u128(48),
      busyMin: u128(96), powerCycles: u128(112), powerOnHours: u128(128), unsafeShutdowns: u128(144), mediaErrors: u128(160),
      errorLogEntries: u128(176), warnTempMin: (b[192] | (b[193] << 8) | (b[194] << 16) | (b[195] << 24)) >>> 0, critTempMin: (b[196] | (b[197] << 8) | (b[198] << 16) | (b[199] << 24)) >>> 0,
      sensores
    };
  }
  const CRIT_BITS = [
    [0x01, 'critico', 'A reserva de blocos do SSD caiu abaixo do mínimo do fabricante.'],
    [0x02, 'atencao', 'O SSD passou do limite de temperatura.'],
    [0x04, 'critico', 'O próprio SSD diz que a confiabilidade caiu (erros internos de mídia).'],
    [0x08, 'critico', 'O SSD entrou em modo só de leitura para proteger os dados.'],
    [0x10, 'critico', 'A memória de reserva contra queda de energia do SSD falhou.'],
    [0x20, 'atencao', 'A área persistente do SSD ficou só de leitura.']
  ];
  /** 1 unidade de dados NVMe = 1000 setores de 512 bytes. */
  const tbDe = (unidades) => (finite(unidades) ? (unidades * 512000) / 1e12 : null);
  /**
   * log: o de nvmeLog, ou o do WMI { fonte: 'wmi', used (Wear), tempC, powerOnHours, mediaErrors (ReadErrorsUncorrected) }.
   * historico: [{ at, used, tb }] (o mais antigo primeiro) para prever quando o desgaste chega a 100%.
   */
  function nvme(log, historico = [], agora = Date.now()) {
    if (!log) return null;
    const itens = [];
    for (const [bit, nivel, texto] of CRIT_BITS) if (finite(log.critical) && log.critical & bit) itens.push({ nivel, texto });
    if (finite(log.spare) && finite(log.spareThreshold) && log.spareThreshold > 0 && log.spare <= log.spareThreshold + 10 && !(log.critical & 1)) {
      itens.push({ nivel: 'atencao', texto: `A reserva de blocos está em ${log.spare}%, perto do mínimo de ${log.spareThreshold}%.` });
    }
    if (finite(log.used)) {
      if (log.used >= 100) itens.push({ nivel: 'critico', texto: `O SSD já passou da vida útil que o fabricante garante (${log.used}% usado). Faça cópia do que importa.` });
      else if (log.used >= 80) itens.push({ nivel: 'atencao', texto: `O SSD gastou ${log.used}% da vida útil garantida.` });
    }
    if (finite(log.mediaErrors) && log.mediaErrors > 0) itens.push({ nivel: log.mediaErrors >= 10 ? 'critico' : 'atencao', texto: `${pl(log.mediaErrors, 'erro de mídia', 'erros de mídia')} sem correção registrados pelo SSD.` });
    if (finite(log.tempC) && log.tempC >= 70) itens.push({ nivel: 'atencao', texto: `O SSD está a ${log.tempC} °C: acima de ~70 °C ele reduz a velocidade para se proteger.` });
    if (finite(log.critTempMin) && log.critTempMin > 0) itens.push({ nivel: 'atencao', texto: `Ficou ${pl(log.critTempMin, 'minuto', 'minutos')} acima da temperatura crítica ao longo da vida.` });
    if (finite(log.unsafeShutdowns) && finite(log.powerCycles) && log.powerCycles >= 20 && log.unsafeShutdowns / log.powerCycles > 0.2) {
      itens.push({ nivel: 'info', texto: `${pl(log.unsafeShutdowns, 'desligamento', 'desligamentos')} sem aviso (${Math.round((log.unsafeShutdowns / log.powerCycles) * 100)}% das vezes): falta de energia ou travamento forçam o SSD a se recuperar.` });
    }
    const tb = tbDe(log.unitsWritten);
    const prev = previsaoDesgaste(historico, log.used, agora);
    if (prev && prev.dias !== null && prev.dias < 365) itens.push({ nivel: prev.dias < 120 ? 'atencao' : 'info', texto: `No ritmo dos últimos ${prev.janelaDias} dias, o desgaste chega a 100% em ~${prev.dias} dias.` });
    return {
      fonte: log.fonte || 'controlador', estado: pior(itens), itens,
      vida: finite(log.used) ? Math.max(0, 100 - log.used) : null, used: finite(log.used) ? log.used : null,
      tbEscritos: r1(tb), tbLidos: r1(tbDe(log.unitsRead)), tempC: finite(log.tempC) ? log.tempC : null,
      horas: finite(log.powerOnHours) ? log.powerOnHours : null, previsao: prev
    };
  }
  /** Mínimos quadrados de used% por dia; null sem 14 dias de história ou sem subida. */
  function previsaoDesgaste(historico, usedAgora, agora = Date.now()) {
    const pts = (Array.isArray(historico) ? historico : []).filter((h) => h && finite(h.at) && finite(h.used)).map((h) => [h.at / DIA, h.used]);
    if (finite(usedAgora)) pts.push([agora / DIA, usedAgora]);
    if (pts.length < 3) return null;
    const span = pts[pts.length - 1][0] - pts[0][0];
    if (span < 14) return null;
    const n = pts.length;
    const mx = pts.reduce((s, p) => s + p[0], 0) / n; const my = pts.reduce((s, p) => s + p[1], 0) / n;
    let sxy = 0; let sxx = 0;
    for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
    const porDia = sxx > 0 ? sxy / sxx : 0;
    const atual = finite(usedAgora) ? usedAgora : pts[n - 1][1];
    return { porDia, janelaDias: Math.round(span), dias: porDia > 0 && atual < 100 ? Math.round((100 - atual) / porDia) : null };
  }

  /* ---------------- 2. Autópsia de tela azul ---------------- */
  const PARADAS = {
    0x0a: ['IRQL_NOT_LESS_OR_EQUAL', 'driver'], 0x1a: ['MEMORY_MANAGEMENT', 'memoria'], 0x1e: ['KMODE_EXCEPTION_NOT_HANDLED', 'driver'],
    0x3b: ['SYSTEM_SERVICE_EXCEPTION', 'driver'], 0x50: ['PAGE_FAULT_IN_NONPAGED_AREA', 'memoria'], 0x7e: ['SYSTEM_THREAD_EXCEPTION_NOT_HANDLED', 'driver'],
    0x7f: ['UNEXPECTED_KERNEL_MODE_TRAP', 'hardware'], 0x9f: ['DRIVER_POWER_STATE_FAILURE', 'driver'], 0xa: ['IRQL_NOT_LESS_OR_EQUAL', 'driver'],
    0xc2: ['BAD_POOL_CALLER', 'driver'], 0xd1: ['DRIVER_IRQL_NOT_LESS_OR_EQUAL', 'driver'], 0xef: ['CRITICAL_PROCESS_DIED', 'sistema'],
    0xf4: ['CRITICAL_OBJECT_TERMINATION', 'disco'], 0x7a: ['KERNEL_DATA_INPAGE_ERROR', 'disco'], 0x77: ['KERNEL_STACK_INPAGE_ERROR', 'disco'],
    0x101: ['CLOCK_WATCHDOG_TIMEOUT', 'processador'], 0x109: ['CRITICAL_STRUCTURE_CORRUPTION', 'memoria'], 0x116: ['VIDEO_TDR_FAILURE', 'video'],
    0x117: ['VIDEO_TDR_TIMEOUT_DETECTED', 'video'], 0x119: ['VIDEO_SCHEDULER_INTERNAL_ERROR', 'video'], 0x124: ['WHEA_UNCORRECTABLE_ERROR', 'hardware'],
    0x12b: ['FAULTY_HARDWARE_CORRUPTED_PAGE', 'memoria'], 0x133: ['DPC_WATCHDOG_VIOLATION', 'driver'], 0x139: ['KERNEL_SECURITY_CHECK_FAILURE', 'driver'],
    0x13a: ['KERNEL_MODE_HEAP_CORRUPTION', 'driver'], 0x154: ['UNEXPECTED_STORE_EXCEPTION', 'disco'], 0x1d8: ['ATTEMPTED_SWITCH_FROM_DPC', 'driver'],
    0x9c: ['MACHINE_CHECK_EXCEPTION', 'hardware'], 0x19: ['BAD_POOL_HEADER', 'driver'], 0x18b: ['SECURE_KERNEL_ERROR', 'sistema']
  };
  /** O driver em palavras de gente (o nome do arquivo continua aparecendo). */
  const DONOS = [
    [/^nvlddmkm|^nvhda/i, 'driver de vídeo da NVIDIA', 'video'], [/^amdkmdag|^atikmdag|^atikmpag|^amdkmpfd/i, 'driver de vídeo da AMD', 'video'],
    [/^igdkmd|^igfx/i, 'driver de vídeo da Intel', 'video'], [/^dxgkrnl|^dxgmms/i, 'núcleo gráfico do Windows (DirectX)', 'video'],
    [/^usbxhci|^usbhub|^ucx01000|^usbport/i, 'controlador USB', 'usb'], [/^stornvme|^storport|^iastor|^storahci|^disk\.sys|^classpnp/i, 'controlador de disco', 'disco'],
    [/^ntfs|^fltmgr|^wof/i, 'sistema de arquivos', 'disco'], [/^rt[0-9a-z]*\.sys|^e1[dr]|^netwtw|^netwbw|^athw|^rtwlan|^ndis|^tcpip|^netio/i, 'rede (cabo ou Wi-Fi)', 'rede'],
    [/^hal\.dll/i, 'camada de hardware do Windows', 'hardware'], [/^wdf01000|^wdfilter|^mpfilter/i, 'framework de drivers / antivírus do Windows', 'driver'],
    [/^winring0|^rtcore64|^gdrv|^asrdrv|^asio|^dbutil/i, 'driver de acesso direto ao hardware (ferramenta de monitoramento/overclock)', 'driver'],
    [/^ks\.sys|^portcls|^hdaudbus|^rtkvhd|^nvvad|^nahimic/i, 'áudio', 'audio']
  ];
  function donoDe(nome) {
    const n = String(nome || '').toLowerCase();
    const hit = DONOS.find(([re]) => re.test(n));
    return hit ? { texto: hit[1], area: hit[2] } : null;
  }
  const IGNORAR_PILHA = /^(ntoskrnl\.exe|ntkrnlmp\.exe|ntkrnlpa\.exe|ntkrpamp\.exe|hal\.dll|ci\.dll|clipsp\.sys|pshed\.dll|kdcom\.dll|cng\.sys|ksecdd\.sys|werkernel\.sys)$/i;
  /**
   * dumps: [{ arquivo, at, bugcheck, params, modulos? [{ nome, hits }] }] (de electron/imunidade.cjs, o leitor de
   * despejo). eventos: { whea: [{ at, id }], tdr: [{ at, driver }] }. Devolve os casos (mais novo primeiro) e o padrão.
   */
  function autopsia(dumps, eventos = {}) {
    const whea = (eventos.whea || []).filter((e) => e && finite(e.at));
    const tdr = (eventos.tdr || []).filter((e) => e && finite(e.at));
    const casos = (Array.isArray(dumps) ? dumps : []).filter((d) => d && finite(d.at)).sort((a, b) => b.at - a.at).slice(0, 20).map((d) => {
      const code = finite(d.bugcheck) ? d.bugcheck : null;
      const [nome, area] = code !== null && PARADAS[code] ? PARADAS[code] : [code !== null ? `0x${code.toString(16).toUpperCase()}` : 'desconhecido', 'desconhecido'];
      const perto = (lista, antes, depois) => lista.filter((e) => e.at >= d.at - antes && e.at <= d.at + depois);
      const wheaPerto = perto(whea, 10 * 60000, 60000);
      const tdrPerto = perto(tdr, 10 * 60000, 60000);
      const suspeitos = (d.modulos || []).filter((m) => m && m.nome && !IGNORAR_PILHA.test(m.nome)).sort((a, b) => (b.hits || 0) - (a.hits || 0)).slice(0, 3);
      let suspeito = suspeitos[0] ? suspeitos[0].nome : null;
      if (!suspeito && tdrPerto.length) suspeito = tdrPerto[0].driver || null;
      const dono = suspeito ? donoDe(suspeito) : null;
      const hardware = wheaPerto.length > 0 || area === 'hardware';
      let leitura;
      if (hardware) leitura = `Erro de hardware (WHEA) registrado ${wheaPerto.length ? 'minutos antes' : 'pela própria parada'}: o problema tende a ser peça (processador, memória, placa-mãe ou fonte), não driver.`;
      else if (dono) leitura = `A pilha da parada passa por ${suspeito} (${dono.texto}).`;
      else if (suspeito) leitura = `A pilha da parada passa por ${suspeito}.`;
      else leitura = area === 'memoria' ? 'Parada típica de memória: vale testar a RAM (e o XMP/EXPO, se ligado).' : area === 'video' ? 'A placa de vídeo parou de responder e o Windows não conseguiu recuperar.' : 'O arquivo não aponta um driver com segurança.';
      return { arquivo: d.arquivo || null, at: d.at, codigo: code, nome, area: hardware ? 'hardware' : dono ? dono.area : area, suspeito, dono: dono ? dono.texto : null, outros: suspeitos.slice(1).map((m) => m.nome), whea: wheaPerto.length, tdr: tdrPerto.length, leitura };
    });
    const contagem = {};
    for (const c of casos) { const k = c.suspeito || c.nome; contagem[k] = (contagem[k] || 0) + 1; }
    const [padrao, vezes] = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0] || [null, 0];
    const itens = [];
    if (vezes >= 2) itens.push({ nivel: 'atencao', texto: `${vezes} das ${casos.length} telas azuis apontam o mesmo lugar: ${padrao}${donoDe(padrao) ? ` (${donoDe(padrao).texto})` : ''}.` });
    if (casos.some((c) => c.area === 'hardware')) itens.push({ nivel: 'critico', texto: 'Há tela azul com erro de hardware junto: antes de trocar driver, confira temperatura, XMP/EXPO e undervolt/overclock.' });
    const wheaSoltos = whea.length;
    if (wheaSoltos >= 3 && !casos.length) itens.push({ nivel: 'atencao', texto: `${wheaSoltos} erros de hardware (WHEA) nos últimos 30 dias, sem tela azul ainda.` });
    return { casos, padrao: vezes >= 2 ? padrao : null, estado: casos.length ? (pior(itens) === 'ok' ? 'atencao' : pior(itens)) : pior(itens), itens };
  }

  /* ---------------- 3. Auditoria de drivers ---------------- */
  /** Drivers com falha pública de acesso direto ao Ring 0 (bloqueados pela lista da Microsoft em versões vulneráveis). */
  const VULNERAVEIS = [
    [/^winring0(x64)?\.sys$/i, 'WinRing0 (usado por ferramentas antigas de sensores e ventoinhas)'], [/^rtcore(32|64)\.sys$/i, 'RTCore64 (MSI Afterburner antigo)'],
    [/^gdrv\.sys$/i, 'GDRV (ferramentas antigas da Gigabyte)'], [/^dbutil_2_3\.sys$/i, 'DBUtil 2.3 (Dell)'], [/^asrdrv10[0-9]?\.sys$/i, 'AsrDrv (ASRock)'],
    [/^atillk64\.sys$/i, 'ATILLK64 (ferramentas antigas da AMD/ATI)'], [/^cpuz1[0-3][0-9]_x64\.sys$/i, 'CPU-Z antigo'], [/^speedfan\.sys$/i, 'SpeedFan']
  ];
  const TAINT = [
    ['P', 'módulo proprietário (driver fechado, ex.: NVIDIA)', 'info'], ['F', 'módulo carregado à força', 'atencao'], ['S', 'kernel fora da especificação do processador', 'atencao'],
    ['R', 'módulo removido à força', 'atencao'], ['M', 'o processador relatou erro de máquina (MCE)', 'critico'], ['B', 'página de memória ruim', 'critico'],
    ['U', 'marcado pelo usuário', 'info'], ['D', 'o kernel já deu "oops" (erro grave) nesta sessão', 'atencao'], ['A', 'tabela ACPI trocada', 'info'],
    ['W', 'o kernel registrou aviso', 'info'], ['C', 'driver de teste (staging)', 'info'], ['I', 'contorno de bug do firmware', 'info'],
    ['O', 'módulo de fora da árvore do kernel', 'info'], ['E', 'módulo sem assinatura', 'atencao'], ['L', 'travada curta de processador (soft lockup)', 'atencao'],
    ['K', 'kernel com patch ao vivo', 'info'], ['X', 'marca auxiliar da distribuição', 'info'], ['T', 'compilado com estrutura aleatória', 'info'], ['N', 'teste interno do kernel', 'info']
  ];
  function taintLetras(valor) {
    const v = Number(valor);
    if (!Number.isInteger(v) || v < 0) return [];
    return TAINT.filter((_, bit) => v & (2 ** bit)).map(([letra, texto, nivel]) => ({ letra, texto, nivel }));
  }
  /**
   * a: { platform, hvci: { running, configured, emulado? }, blocklist: true|false|null, certPadding: true|false|null,
   *      drivers: [{ nome, caminho, status, assinante }], pawnio: { presente, assinado } | null,
   *      tainted: { valor, modulos: [{ nome, letras }] } }
   */
  function drivers(a = {}) {
    const itens = [];
    if (a.platform === 'linux') {
      const letras = taintLetras(a.tainted && a.tainted.valor);
      for (const l of letras) {
        const quem = (a.tainted.modulos || []).filter((m) => String(m.letras || '').includes(l.letra)).map((m) => m.nome).slice(0, 4);
        itens.push({ nivel: l.nivel, texto: `Kernel marcado "${l.letra}": ${l.texto}${quem.length ? ` (${quem.join(', ')})` : ''}.` });
      }
      if (!letras.length && a.tainted && a.tainted.valor === 0) itens.push({ nivel: 'ok', texto: 'O kernel está limpo (nenhuma marca "tainted").' });
      return { estado: pior(itens), itens, vulneraveis: [], semAssinatura: [] };
    }
    const lista = Array.isArray(a.drivers) ? a.drivers : [];
    const vulneraveis = lista.map((d) => { const hit = VULNERAVEIS.find(([re]) => re.test(String(d.nome || '').split(/[\\/]/).pop())); return hit ? { ...d, oque: hit[1] } : null; }).filter(Boolean);
    for (const v of vulneraveis) itens.push({ nivel: 'critico', texto: `${v.nome} está carregado: ${v.oque}. Ele dá acesso direto à memória do sistema e já foi usado para ataques. Atualize ou desinstale o programa que o instalou (o Nexo usa o PawnIO assinado no lugar).` });
    const semAssinatura = lista.filter((d) => d.status && !/^valid$/i.test(d.status) && !/notfound/i.test(d.status));
    for (const d of semAssinatura.slice(0, 6)) itens.push({ nivel: /hashmismatch|nottrusted/i.test(d.status) ? 'critico' : 'atencao', texto: `${d.nome}: assinatura ${d.status === 'NotSigned' ? 'ausente' : `inválida (${d.status})`}.` });
    if (a.hvci) {
      if (a.hvci.configured && !a.hvci.running) itens.push({ nivel: 'atencao', texto: 'A Integridade de Memória (HVCI) está ligada na política, mas não está rodando: algum driver incompatível impediu.' });
      else if (a.hvci.running) itens.push({ nivel: 'ok', texto: `A Integridade de Memória (HVCI) está rodando de verdade${a.hvci.emulado ? ' (neste processador ela é emulada e custa um pouco de desempenho; o Nexo não mexe nisso)' : ''}.` });
    }
    if (a.blocklist === false) itens.push({ nivel: 'atencao', texto: 'A lista de bloqueio de drivers vulneráveis da Microsoft está desligada.' });
    else if (a.blocklist === true) itens.push({ nivel: 'ok', texto: 'A lista de bloqueio de drivers vulneráveis da Microsoft está ligada.' });
    if (a.certPadding === true) itens.push({ nivel: 'ok', texto: 'A conferência estrita de assinatura (EnableCertPaddingCheck) está ligada.' });
    if (a.pawnio && a.pawnio.presente) itens.push({ nivel: a.pawnio.assinado === false ? 'critico' : 'ok', texto: a.pawnio.assinado === false ? 'O driver PawnIO não tem a assinatura esperada.' : 'O PawnIO (o driver que o Nexo usa para sensores) está assinado.' });
    if (lista.length && !vulneraveis.length && !semAssinatura.length) itens.push({ nivel: 'ok', texto: `${pl(lista.length, 'driver carregado conferido', 'drivers carregados conferidos')}: todos assinados, nenhum da lista de vulneráveis.` });
    return { estado: pior(itens), itens, vulneraveis: vulneraveis.map((v) => v.nome), semAssinatura: semAssinatura.map((d) => d.nome), conferidos: lista.length };
  }

  /* ---------------- 4. Oráculo do cache de shader ---------------- */
  const CARENCIA = 5; // aberturas de jogo depois de driver novo (o guia fala de 3 a 5; o Nexo fica com o lado seguro)
  /**
   * caches: [{ id, nome, bytes, arquivos }]. ctx: { driverMudouEm, aberturasDesde, discoLivreGB, jogoAberto }.
   * Nada aqui apaga: devolve o estado de cada um e se o botão "limpar os arquivos de dentro" pode aparecer.
   */
  function shader(caches, ctx = {}) {
    const lista = (Array.isArray(caches) ? caches : []).filter((c) => c && c.id);
    const aberturas = finite(ctx.aberturasDesde) ? ctx.aberturasDesde : null;
    const carencia = finite(ctx.driverMudouEm) && (aberturas === null || aberturas < CARENCIA);
    const podeLimpar = !carencia && !ctx.jogoAberto && aberturas !== null;
    const itens = [];
    if (carencia) itens.push({ nivel: 'info', texto: `Driver de vídeo novo: os caches ficam protegidos até ${pl(CARENCIA, 'abertura', 'aberturas')} de jogo (${aberturas ?? 0} até agora). Apagar agora faria os jogos recompilarem tudo e travarem mais.` });
    else itens.push({ nivel: 'ok', texto: 'Caches de shader protegidos: o Nexo nunca os inclui na limpeza. Cache saudável deixa o jogo mais liso.' });
    if (finite(ctx.discoLivreGB) && ctx.discoLivreGB < 10) itens.push({ nivel: 'atencao', texto: `Só ${virgula(ctx.discoLivreGB)} GB livres no disco do sistema: o cache de shader pode não ter espaço para crescer.` });
    const total = lista.reduce((s, c) => s + (finite(c.bytes) ? c.bytes : 0), 0);
    return {
      estado: pior(itens), itens, carencia, aberturas, faltam: carencia ? Math.max(0, CARENCIA - (aberturas || 0)) : 0, podeLimpar, totalBytes: total,
      caches: lista.map((c) => ({ id: c.id, nome: c.nome || c.id, bytes: finite(c.bytes) ? c.bytes : null, arquivos: finite(c.arquivos) ? c.arquivos : null, estado: carencia ? 'carencia' : 'protegido' }))
    };
  }

  /* ---------------- 5. Desembaralhador de throttling ---------------- */
  /**
   * amostras: minutos { cpu, gpu, cpuTemp, gpuTemp, cpuClockRatio, gpuClockRatio, gpuLimits: { thermal, power, hardware } }.
   * eventos: { firmware37 (Kernel-Processor-Power 37, 7 dias) }. Devolve a causa por peça: 'calor' | 'energia' |
   * 'firmware' | 'hardware' | null (sem freio) e a frase.
   */
  function freio(amostras, eventos = {}) {
    const xs = (Array.isArray(amostras) ? amostras : []).filter(Boolean);
    const out = { cpu: null, gpu: null, itens: [] };
    // Placa de vídeo: o próprio driver diz o motivo (bits do nvidia-smi).
    const gpuFreada = xs.filter((s) => finite(s.gpu) && s.gpu >= 60 && finite(s.gpuClockRatio) && s.gpuClockRatio < 0.85 && s.gpuLimits);
    if (gpuFreada.length >= 3) {
      const c = { calor: 0, energia: 0, hardware: 0 };
      for (const s of gpuFreada) { if (s.gpuLimits.thermal) c.calor += 1; if (s.gpuLimits.power) c.energia += 1; if (s.gpuLimits.hardware) c.hardware += 1; }
      const [causa, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
      if (n >= 2) {
        out.gpu = { causa, minutos: gpuFreada.length };
        const texto = {
          calor: 'A placa de vídeo reduziu o clock por CALOR (o próprio driver diz): limpeza, fluxo de ar ou curva da ventoinha resolvem; pasta térmica só se nada disso der.',
          energia: 'A placa de vídeo reduziu o clock por LIMITE DE ENERGIA, não por calor: é o teto de potência da placa (ou o cabo/fonte). Trocar pasta térmica não muda isso.',
          hardware: 'A placa de vídeo recebeu um FREIO DE HARDWARE (sinal externo: fonte, cabo de energia ou proteção da placa). Vale conferir os cabos PCIe e a fonte.'
        }[causa];
        out.itens.push({ nivel: causa === 'hardware' ? 'atencao' : 'info', peca: 'gpu', texto });
      }
    }
    // Processador: clock caiu com carga; a temperatura separa calor de energia/firmware.
    const cpuFreada = xs.filter((s) => finite(s.cpu) && s.cpu >= 70 && finite(s.cpuClockRatio) && s.cpuClockRatio <= 0.8);
    if (cpuFreada.length >= 3) {
      const temps = cpuFreada.map((s) => s.cpuTemp).filter(finite).sort((a, b) => a - b);
      const mediana = temps.length ? temps[Math.floor(temps.length / 2)] : null;
      const fw = finite(eventos.firmware37) ? eventos.firmware37 : 0;
      let causa;
      if (mediana !== null && mediana >= 88) causa = 'calor';
      else if (fw > 0) causa = 'firmware';
      else if (mediana !== null && mediana < 80) causa = 'energia';
      else causa = null;
      if (causa) {
        out.cpu = { causa, minutos: cpuFreada.length, tempMediana: mediana, firmware37: fw };
        const texto = {
          calor: `O processador reduziu o clock por CALOR (${Math.round(mediana)} °C na mediana dos minutos freados): febre no silício. Poeira, cooler, pasta térmica nessa ordem.`,
          firmware: `O processador reduziu o clock a ${Math.round(mediana ?? 0)} °C, sem calor: o firmware avisou limite (${pl(fw, 'evento', 'eventos')} 37 do Kernel-Processor-Power). É a rédea do firmware/BIOS (limites de potência ou PROCHOT), não a pasta térmica.`,
          energia: `O processador reduziu o clock a só ${Math.round(mediana)} °C: não é calor. Fome de energia: limite de potência (PPT/PL1), de corrente (TDC/EDC) ou VRM da placa-mãe esquentando. Trocar pasta térmica não resolve.`
        }[causa];
        out.itens.push({ nivel: 'info', peca: 'cpu', texto });
      }
    }
    out.estado = out.itens.length ? 'info' : 'ok';
    return out;
  }

  /* ---------------- 6. Deriva térmica (dT por carga, ao longo de semanas) ---------------- */
  /** Inclinação (°C por ponto de carga/energia) e intercepto de um dia, por mínimos quadrados; null com poucos pontos. */
  function inclinacao(pts) {
    const xs = pts.filter((p) => finite(p[0]) && finite(p[1]));
    if (xs.length < 20) return null;
    const n = xs.length;
    const mx = xs.reduce((s, p) => s + p[0], 0) / n; const my = xs.reduce((s, p) => s + p[1], 0) / n;
    let sxy = 0; let sxx = 0;
    for (const [x, y] of xs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
    if (sxx < 1e-6 * n) return null;
    const b = sxy / sxx;
    return { b, a: my - b * mx, n, x: mx, y: my };
  }
  /**
   * linhas: os minutos com carga de um dia (formato do "o que limitou" em src/store.js: { cpu, cpuTemp, gpuPowerPct,
   * gpuTemp }). Devolve a temperatura prevista numa carga de referência (cpu 80%, gpu 80% da energia): comparar dias
   * pelo MESMO ponto de carga é o que normaliza a deriva por potência.
   */
  function calorDia(linhas) {
    const xs = Array.isArray(linhas) ? linhas.filter(Boolean) : [];
    const cpu = inclinacao(xs.filter((l) => finite(l.cpu) && l.cpu >= 30).map((l) => [l.cpu, l.cpuTemp]));
    const gpu = inclinacao(xs.filter((l) => finite(l.gpuPowerPct) && l.gpuPowerPct >= 30).map((l) => [l.gpuPowerPct, l.gpuTemp]));
    const em = (f, x) => (f && f.b > 0 ? r1(f.a + f.b * x) : null);
    return { cpu80: em(cpu, 80), gpu80: em(gpu, 80), n: xs.length };
  }
  /** Theil–Sen (mediana das inclinações): robusto a um dia estranho. dias: [{ dia: 'AAAA-MM-DD', cpu80, gpu80 }]. */
  function deriva(dias) {
    const lista = (Array.isArray(dias) ? dias : []).filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.dia)).sort((a, b) => a.dia.localeCompare(b.dia));
    const tendencia = (key) => {
      const pts = lista.filter((d) => finite(d[key])).map((d) => [Date.parse(`${d.dia}T12:00:00Z`) / DIA, d[key]]);
      if (pts.length < 10 || pts[pts.length - 1][0] - pts[0][0] < 21) return null;
      const s = [];
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (pts[j][0] > pts[i][0]) s.push((pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]));
      s.sort((a, b) => a - b);
      const porDia = s[Math.floor(s.length / 2)];
      const span = pts[pts.length - 1][0] - pts[0][0];
      return { porSemana: r1(porDia * 7), total: r1(porDia * span), dias: Math.round(span) };
    };
    const cpu = tendencia('cpu80'); const gpu = tendencia('gpu80');
    const itens = [];
    if (cpu && cpu.total >= 4) itens.push({ nivel: 'atencao', peca: 'cpu', texto: `Para a mesma carga, o processador está ${virgula(cpu.total)} °C mais quente do que ${cpu.dias} dias atrás (~${virgula(cpu.porSemana)} °C por semana). Pasta térmica secando ou poeira acumulando costumam fazer isso.` });
    if (gpu && gpu.total >= 4) itens.push({ nivel: 'atencao', peca: 'gpu', texto: `Para a mesma energia, a placa de vídeo está ${virgula(gpu.total)} °C mais quente do que ${gpu.dias} dias atrás. Poeira no dissipador ou ventoinha cansada são os suspeitos de sempre.` });
    return { cpu, gpu, itens, estado: pior(itens), dias: lista.length };
  }

  /* ---------------- 7. Escudo contra emboscadas do Windows ---------------- */
  /**
   * info: { tarefas: [{ nome, proxima }] (UpdateOrchestrator, manutenção), servicing: { reinicioPendente, trabalhando,
   *         instalando }, waketimers: n, pausadoAte }.
   * habito: 168 faixas (domingo 0h = 0) com a média de uso da placa de vídeo, ou null. Devolve o aviso para agora, se
   * houver: uma tarefa que acorda nas próximas 2 h numa hora em que você costuma jogar, ou serviço do Windows
   * trabalhando agora.
   */
  function emboscadas(info = {}, habito = null, agora = Date.now(), { jogoAberto = false } = {}) {
    const itens = [];
    const pausado = finite(info.pausadoAte) && info.pausadoAte > agora;
    const costumaJogar = (t) => {
      if (!Array.isArray(habito) || habito.length !== 168) return null;
      const d = new Date(t);
      const v = habito[d.getDay() * 24 + d.getHours()];
      return finite(v) ? v >= 40 : null;
    };
    const proximas = (info.tarefas || []).filter((t) => t && finite(t.proxima) && t.proxima > agora && t.proxima - agora <= 2 * 3600000).sort((a, b) => a.proxima - b.proxima);
    let aviso = null;
    const sv = info.servicing || {};
    if (sv.trabalhando || sv.instalando) {
      aviso = { tipo: 'agora', texto: 'O Windows está instalando atualizações agora (o "Windows Modules Installer" trabalhando): pode pesar no disco e no processador se você abrir um jogo.' };
    } else if (proximas.length && !pausado) {
      const t = proximas[0];
      const min = Math.max(1, Math.round((t.proxima - agora) / 60000));
      const joga = costumaJogar(t.proxima);
      if (joga !== false) aviso = { tipo: 'em-breve', minutos: min, tarefa: t.nome, texto: `Há uma tarefa de atualização do Windows marcada para daqui a ${pl(min, 'minuto', 'minutos')}${joga ? ', num horário em que você costuma jogar' : ''}. Quer concluir antes de jogar ou adiar por 2 horas?` };
    }
    if (sv.reinicioPendente) itens.push({ nivel: 'info', texto: 'O Windows espera um reinício para terminar uma atualização: reiniciar antes de jogar evita que ele trabalhe no meio da partida.' });
    if (finite(info.waketimers) && info.waketimers > 0) itens.push({ nivel: 'info', texto: `${pl(info.waketimers, 'despertador', 'despertadores')} do Windows pode${info.waketimers === 1 ? '' : 'm'} ligar ou acordar o PC sozinho.` });
    if (pausado) itens.push({ nivel: 'ok', texto: `Atualizações adiadas pelo Nexo até ${new Date(info.pausadoAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Elas voltam sozinhas.` });
    if (aviso) itens.unshift({ nivel: jogoAberto ? 'atencao' : 'info', texto: aviso.texto });
    return { estado: pior(itens), itens, aviso, pausado, proximas: proximas.map((t) => ({ nome: t.nome, proxima: t.proxima })) };
  }

  /* ---------------- tudo junto ---------------- */
  /** Os avisos que vale levar ao portão do Cortex (com a surpresa em bits quando o chamador a calcula). */
  function avisos(r = {}) {
    const out = [];
    const add = (id, sec, tipo) => { if (sec && (sec.estado === 'critico' || sec.estado === 'atencao')) out.push({ id: `imunidade:${id}`, tipo: sec.estado === 'critico' ? 'critico' : tipo, texto: (sec.itens.find((i) => i.nivel === sec.estado) || sec.itens[0]).texto }); };
    for (const d of r.nvme || []) add(`nvme:${d.id || d.nome || '?'}`, d, 'manutencao');
    add('autopsia', r.autopsia, 'verificacao');
    add('drivers', r.drivers, 'verificacao');
    add('deriva', r.deriva, 'manutencao');
    if (r.emboscadas && r.emboscadas.aviso) out.push({ id: 'imunidade:emboscada', tipo: 'manutencao', texto: r.emboscadas.aviso.texto });
    return out;
  }

  return { CARENCIA, PARADAS, VULNERAVEIS, nvmeLog, nvme, previsaoDesgaste, autopsia, donoDe, drivers, taintLetras, shader, freio, inclinacao, calorDia, deriva, emboscadas, avisos };
}));
