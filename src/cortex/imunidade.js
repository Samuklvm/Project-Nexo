/*
 * Imunidade (fase 3 do plano-mestre): o órgão que cuida do que costuma quebrar sem avisar. Puro: sem DOM, sem disco,
 * sem relógio (quem chama passa `agora`). Tudo aqui só LÊ e explica; nada desliga VBS, HVCI, Secure Boot ou o
 * Windows Update, e nada apaga cache de shader sozinho.
 *
 *  1. nvmeLog, nvme, bateria e memoria: as peças que gastam, em imunidade-pecas.js (dividido na 0.11.21).
 *  2. autopsia(dumps, eventos): tela azul sem WinDbg, em imunidade-parada.js.
 *  3. drivers(auditoria): assinatura Authenticode, HVCI rodando de verdade, lista de bloqueio de drivers vulneráveis,
 *     drivers vulneráveis conhecidos (WinRing0 e cia.). No Linux, as letras do kernel "tainted".
 *  4. shader(caches, ctx): o oráculo do cache de shader. Nunca apagar cache saudável; depois de driver novo, esperar 5
 *     aberturas de jogo; mesmo depois, só os arquivos de dentro (nunca a pasta), só a pedido. No Linux, também os
 *     caches que a Steam e o driver NVIDIA deixam passar do tamanho (0.11.20).
 *  5. freio(amostras, eventos): o desembaralhador de throttling. Calor no silício x fome de energia (VRM/PPT/TDC/EDC,
 *     limite de energia da placa) x rédea do firmware (Kernel-Processor-Power 37, PROCHOT).
 *  6. calorDia(linhas) / deriva(dias): o quanto o PC esquenta para a mesma carga ao longo dos meses, em imunidade-calor.js.
 *  7. conexao(placas): a placa de vídeo que passou a falar com a placa-mãe mais devagar do que já falou (0.11.20).
 *  8. emboscadas, horasDoWindows e emCirculo: o Windows Update, em imunidade-windows.js.
 *  9. som: o som e o microfone, em imunidade-som.js; tela: o monitor preso em 60 Hz, em imunidade-tela.js;
 *     usb: o aparelho que o Windows parou, em imunidade-usb.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./imunidade-pecas.js'), require('./imunidade-parada.js'), require('./imunidade-calor.js'), require('./imunidade-windows.js'), require('./imunidade-som.js'), require('./imunidade-tela.js'), require('./imunidade-usb.js'));
  else root.NexoImunidade = factory(root.NexoImunidadePecas, root.NexoImunidadeParada, root.NexoImunidadeCalor, root.NexoImunidadeWindows, root.NexoImunidadeSom, root.NexoImunidadeTela, root.NexoImunidadeUsb);
}(typeof self !== 'undefined' ? self : this, (Pecas, Parada, Calor, Windows, Som, Tela, Usb) => {
  const { t, tp, fmtNumber, fmtList } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const O = 'imunidade.orgao';
  const decimal = (v) => (finite(v) ? fmtNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '--');
  const { pior } = Pecas;

  /* ---------------- 3. Auditoria de drivers ---------------- */
  /**
   * Quem decide é a impressão digital, na lista pública (electron/drivers/perigosos.cjs): `perigo` em cada driver. Estes nomes só valem
   * sem a lista (PC sem internet), e aí viram um "talvez": a versão corrigida costuma ter o mesmo nome da que tem a falha.
   */
  const VULNERAVEIS = [
    [/^winring0(x64)?\.sys$/i, 'winring0'], [/^rtcore(32|64)\.sys$/i, 'rtcore'],
    [/^gdrv\.sys$/i, 'gdrv'], [/^dbutil_2_3\.sys$/i, 'dbutil'], [/^asrdrv10[0-9]?\.sys$/i, 'asrdrv'],
    [/^atillk64\.sys$/i, 'atillk'], [/^cpuz1[0-3][0-9]_x64\.sys$/i, 'cpuz'], [/^speedfan\.sys$/i, 'speedfan']
  ];
  const TAINT = [
    ['P', 'info'], ['F', 'atencao'], ['S', 'atencao'], ['R', 'atencao'], ['M', 'critico'], ['B', 'critico'], ['U', 'info'], ['D', 'atencao'], ['A', 'info'], ['W', 'info'],
    ['C', 'info'], ['I', 'info'], ['O', 'info'], ['E', 'atencao'], ['L', 'atencao'], ['K', 'info'], ['X', 'info'], ['T', 'info'], ['N', 'info'], ['J', 'info'], ['Z', 'info']
  ];
  function taintLetras(valor) {
    const v = Number(valor);
    if (!Number.isInteger(v) || v < 0) return [];
    return TAINT.filter((_, bit) => v & (2 ** bit)).map(([letra, nivel]) => ({ letra, texto: t(`${O}.kernel.${letra}`), nivel }));
  }
  /**
   * a: { platform, hvci: { running, configured, emulado? }, blocklist: true|false|null, certPadding: true|false|null,
   *      drivers: [{ nome, caminho, status, assinante, perigo?: { driver, malicioso } }], comLista: bool, pawnio: { presente, assinado, trocado } | null,
   *      tainted: { valor, modulos: [{ nome, letras }] } }
   */
  function drivers(a = {}) {
    const itens = [];
    if (a.platform === 'linux') {
      const letras = taintLetras(a.tainted && a.tainted.valor);
      for (const l of letras) {
        const quem = (a.tainted.modulos || []).filter((m) => String(m.letras || '').includes(l.letra)).map((m) => m.nome).slice(0, 4);
        itens.push({ nivel: l.nivel, texto: quem.length ? t(`${O}.kernel.marcaComModulos`, { letra: l.letra, texto: l.texto, modulos: fmtList(quem) }) : t(`${O}.kernel.marca`, { letra: l.letra, texto: l.texto }) });
      }
      if (!letras.length && a.tainted && a.tainted.valor === 0) itens.push({ nivel: 'ok', texto: t(`${O}.kernel.limpo`) });
      return { estado: pior(itens), itens, vulneraveis: [], semAssinatura: [] };
    }
    const lista = Array.isArray(a.drivers) ? a.drivers : [];
    const vulneraveis = lista.filter((d) => d.perigo);
    for (const v of vulneraveis) itens.push({ nivel: 'critico', texto: t(v.perigo.malicioso ? `${O}.driver.maliciosoNaLista` : `${O}.driver.naLista`, { arquivo: v.nome }) });
    const talvez = a.comLista === true ? [] : lista.flatMap((d) => { const hit = VULNERAVEIS.find(([re]) => re.test(d.nome)); return hit ? [{ arquivo: d.nome, oque: t(`${O}.vulneravel.${hit[1]}`) }] : []; });
    for (const v of talvez) itens.push({ nivel: 'atencao', texto: t(`${O}.driver.talvezVulneravel`, v) });
    const semAssinatura = lista.filter((d) => d.status && !/^valid$/i.test(d.status) && !/notfound/i.test(d.status));
    for (const d of semAssinatura.slice(0, 6)) itens.push({ nivel: /hashmismatch|nottrusted/i.test(d.status) ? 'critico' : 'atencao', texto: d.status === 'NotSigned' ? t(`${O}.driver.semAssinatura`, { arquivo: d.nome }) : t(`${O}.driver.assinaturaInvalida`, { arquivo: d.nome, status: d.status }) });
    if (a.hvci) {
      if (a.hvci.configured && !a.hvci.running) itens.push({ nivel: 'atencao', texto: t(`${O}.driver.hvciParado`) });
      else if (a.hvci.running) itens.push({ nivel: 'ok', texto: t(a.hvci.emulado ? `${O}.driver.hvciEmulado` : `${O}.driver.hvciRodando`) });
    }
    if (a.blocklist === false) itens.push({ nivel: 'atencao', texto: t(`${O}.driver.bloqueioDesligado`) });
    else if (a.blocklist === true) itens.push({ nivel: 'ok', texto: t(`${O}.driver.bloqueioLigado`) });
    if (a.certPadding === true) itens.push({ nivel: 'ok', texto: t(`${O}.driver.conferenciaEstrita`) });
    if (a.pawnio?.trocado) itens.push({ nivel: 'critico', texto: t(`${O}.driver.pawnioTrocado`) });
    else if (a.pawnio && a.pawnio.presente) itens.push({ nivel: a.pawnio.assinado === false ? 'critico' : 'ok', texto: t(a.pawnio.assinado === false ? `${O}.driver.pawnioSemAssinatura` : `${O}.driver.pawnioAssinado`) });
    if (lista.length && !vulneraveis.length && !talvez.length && !semAssinatura.length) itens.push({ nivel: 'ok', texto: tp(a.comLista === true ? `${O}.driver.todosAssinados` : `${O}.driver.soAssinados`, lista.length) });
    return { estado: pior(itens), itens, vulneraveis: vulneraveis.map((v) => v.nome), semAssinatura: semAssinatura.map((d) => d.nome), conferidos: lista.length };
  }

  /* ---------------- 4. Oráculo do cache de shader ---------------- */
  const GIB = 1024 ** 3;
  /** Onde o índice de 32 bits do cache que a Steam junta por jogo dá a volta; e quando já vale avisar. */
  const JUNTO_MAX = 4 * GIB;
  const JUNTO_PERTO = 3.5 * GIB;
  const NVIDIA_CHEIO = 0.9;
  function estouros(steam) {
    if (!steam) return [];
    const itens = [];
    for (const { nome, bytes } of steam.juntos.filter((j) => j.bytes >= JUNTO_PERTO).slice(0, 3)) {
      const vars = { jogo: nome, gb: decimal(bytes / GIB) };
      itens.push(bytes >= JUNTO_MAX ? { nivel: 'atencao', texto: t(`${O}.shader.juntoPassou`, vars) } : { nivel: 'info', texto: t(`${O}.shader.juntoPerto`, vars) });
    }
    if (steam.trocas > 0 && !itens.some((i) => i.nivel === 'atencao')) itens.push({ nivel: 'atencao', texto: tp(`${O}.shader.chaveTrocada`, steam.trocas) });
    const nv = steam.nvidia;
    if (nv && !nv.semLimpeza && nv.bytes >= nv.limite * NVIDIA_CHEIO) itens.push({ nivel: 'info', texto: t(`${O}.shader.nvidiaCheio`, { gb: decimal(nv.bytes / GIB), limite: decimal(nv.limite / GIB) }) });
    return itens;
  }
  const CARENCIA = 5; // aberturas de jogo depois de driver novo (o guia fala de 3 a 5; o Nexo fica com o lado seguro)
  /**
   * caches: [{ id, nome, bytes, arquivos }]. ctx: { driverMudouEm, aberturasDesde, discoLivreGB, jogoAberto, steam }.
   * steam (só Linux, electron/imunidade/cache-linux.cjs): { juntos: [{ nome, bytes }], trocas, nvidia: { bytes, limite, semLimpeza } }.
   * Nada aqui apaga: devolve o estado de cada um e se o botão "limpar os arquivos de dentro" pode aparecer.
   */
  function shader(caches, ctx = {}) {
    const lista = (Array.isArray(caches) ? caches : []).filter((c) => c && c.id);
    const aberturas = finite(ctx.aberturasDesde) ? ctx.aberturasDesde : null;
    const carencia = finite(ctx.driverMudouEm) && (aberturas === null || aberturas < CARENCIA);
    const podeLimpar = !carencia && !ctx.jogoAberto && aberturas !== null;
    const itens = estouros(ctx.steam);
    const estourou = itens.some((i) => i.nivel === 'atencao');
    if (carencia) itens.push({ nivel: 'info', texto: t(`${O}.shader.carencia`, { total: CARENCIA, feitas: aberturas ?? 0 }) });
    else itens.push({ nivel: 'ok', texto: t(`${O}.shader.protegidos`) });
    if (finite(ctx.discoLivreGB) && ctx.discoLivreGB < 10) itens.push({ nivel: 'atencao', texto: t(`${O}.shader.poucoEspaco`, { gb: decimal(ctx.discoLivreGB) }) });
    // A placa que para de responder depois de um driver novo: shader velho é uma das causas, e a única que se resolve aqui.
    const travou = (ctx.tdr || []).filter((e) => finite(ctx.driverMudouEm) && e.at > ctx.driverMudouEm).length;
    if (travou && podeLimpar && lista.length) itens.push({ nivel: 'info', texto: tp(`${O}.shader.travou`, travou) });
    const total = lista.reduce((s, c) => s + (finite(c.bytes) ? c.bytes : 0), 0);
    return {
      estado: pior(itens), itens, estourou, carencia, aberturas, faltam: carencia ? Math.max(0, CARENCIA - (aberturas || 0)) : 0, podeLimpar, totalBytes: total,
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
        out.itens.push({ nivel: causa === 'hardware' ? 'atencao' : 'info', peca: 'gpu', texto: t(`${O}.freio.gpu.${causa}`) });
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
        const temp = mediana === null ? null : Math.round(mediana);
        const texto = causa !== 'firmware' ? t(`${O}.freio.cpu.${causa}`, { temp })
          : temp === null ? tp(`${O}.freio.cpu.firmwareSemTemp`, fw) : tp(`${O}.freio.cpu.firmware`, fw, { temp });
        out.itens.push({ nivel: 'info', peca: 'cpu', texto });
      }
    }
    out.estado = out.itens.length ? 'info' : 'ok';
    return out;
  }

  /* ---------------- 7. A conexão da placa de vídeo com a placa-mãe ---------------- */
  /** placas: electron/conexao-placa.cjs → [{ modelo, melhor: { gen, largura }, agora }]; agora = pior que a melhor, confirmado. */
  function conexao(placas) {
    const itens = (Array.isArray(placas) ? placas : []).map(({ modelo, melhor, agora }) => {
      const link = (l) => `PCIe ${l.gen}.0 x${l.largura}`;
      if (!agora) return { nivel: 'ok', texto: t(`${O}.conexao.ok`, { placa: modelo, agora: link(melhor) }) };
      return { nivel: 'atencao', texto: t(`${O}.conexao.${agora.largura < melhor.largura ? 'linhas' : 'geracao'}`, { placa: modelo, antes: link(melhor), agora: link(agora) }) };
    });
    return { estado: pior(itens), itens };
  }

  /* ---------------- tudo junto ---------------- */
  const AREAS = new Set(['nvme', 'memoria', 'bateria', 'autopsia', 'drivers', 'deriva', 'conexao', 'windows-update', 'shader', 'emboscada', 'som', 'usb']);
  /** Os avisos que vale levar ao portão do Cortex (com a surpresa em bits quando o chamador a calcula). */
  function avisos(r = {}) {
    const out = [];
    const add = (id, sec, tipo) => { if (sec && (sec.estado === 'critico' || sec.estado === 'atencao')) out.push({ id: `imunidade:${id}`, tipo: sec.estado === 'critico' ? 'critico' : tipo, ...(sec.urgente ? { urgente: true } : {}), texto: (sec.itens.find((i) => i.nivel === sec.estado) || sec.itens[0]).texto }); };
    for (const d of r.nvme || []) add(`nvme:${d.id || d.nome || '?'}`, d, 'manutencao');
    add('memoria', r.memoria, 'verificacao');
    add('bateria', r.bateria, 'manutencao');
    add('autopsia', r.autopsia, 'verificacao');
    add('drivers', r.drivers, 'verificacao');
    add('deriva', r.deriva, 'manutencao');
    add('conexao', r.conexao, 'verificacao');
    add('windows-update', r.circulo, 'manutencao');
    add('som', r.som, 'verificacao');
    add('usb', r.usb, 'verificacao');
    if (r.shader?.estourou) add('shader', r.shader, 'manutencao');
    if (r.emboscadas && r.emboscadas.aviso) out.push({ id: 'imunidade:emboscada', tipo: 'manutencao', texto: r.emboscadas.aviso.texto });
    return out;
  }
  /**
   * Os avisos sem nada que diga de quem são: a área (nome fixo) e a gravidade (1 atenção, 2 urgente, 3 não pode esperar).
   * É o que vai na telemetria, para quem a ligou: nunca o modelo da peça, o número de série, o nome do driver ou a frase.
   */
  function niveis(lista) {
    const out = {};
    for (const a of Array.isArray(lista) ? lista : []) {
      const area = String(a?.id || '').split(':')[1];
      if (!AREAS.has(area)) continue;
      const nivel = a.urgente ? 3 : a.tipo === 'critico' ? 2 : 1;
      out[area] = Math.max(out[area] || 0, nivel);
    }
    return out;
  }

  return { niveis, CARENCIA, VULNERAVEIS, ...Pecas, ...Parada, ...Calor, ...Windows, ...Som, ...Tela, ...Usb, drivers, taintLetras, shader, freio, conexao, avisos };
}));
