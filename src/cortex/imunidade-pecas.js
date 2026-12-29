/*
 * Imunidade · as peças que gastam ou falham (dividido de imunidade.js na 0.11.21). Puro: sem DOM, sem disco, sem relógio.
 *
 *  1. nvmeLog(bytes) / nvme(log, historico): saúde do SSD lida direto do controlador (registro de saúde NVMe, 512
 *     bytes), pelo UDisks2 no Linux, ou pelo WMI/CIM quando o driver (Intel RST) não deixa; desgaste e meses restantes.
 *     `urgente`: o próprio disco avisou que vai perder dados. É o único aviso que passa pelo "Sem interrupções".
 *  2. bateria(lista): quanto ela guarda hoje do que guardava nova (electron/imunidade/bateria.cjs).
 *  3. memoria(lida): um erro corrigido sozinho x um surto, no Linux (electron/imunidade/erros-de-memoria.cjs).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoImunidadePecas = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const { t, tp, fmtNumber, fmtPercent } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const DIA = 86400000;
  const HORA = 3600000;
  const MES_DIAS = 30.44;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const r1 = (v) => (finite(v) ? Math.round(v * 10) / 10 : null);
  const O = 'imunidade.orgao';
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
    [0x01, 'critico', 'reservaBaixa'],
    [0x02, 'atencao', 'quente'],
    [0x04, 'critico', 'confiabilidade'],
    [0x08, 'critico', 'soLeitura'],
    [0x10, 'critico', 'backupDeEnergia'],
    [0x20, 'atencao', 'areaPersistente']
  ];
  /** Reserva no fim, confiabilidade perdida ou só leitura: o disco pode parar antes da próxima conferência. */
  const PERDE_DADOS = 0x01 | 0x04 | 0x08;
  /** 1 unidade de dados NVMe = 1000 setores de 512 bytes. */
  const tbDe = (unidades) => (finite(unidades) ? (unidades * 512000) / 1e12 : null);
  /**
   * log: o de nvmeLog, ou o do WMI { fonte: 'wmi', used (Wear), tempC, powerOnHours, mediaErrors (ReadErrorsUncorrected) }.
   * Num disco SATA do Linux, só { falhando, tempC, powerOnHours }.
   * historico: [{ at, used, tb }] (o mais antigo primeiro) para prever quando o desgaste chega a 100%.
   */
  function nvme(log, historico = [], agora = Date.now()) {
    if (!log) return null;
    const itens = [];
    const urgente = log.falhando === true || (finite(log.critical) && (log.critical & PERDE_DADOS) !== 0);
    if (log.falhando === true) itens.push({ nivel: 'critico', texto: t(`${O}.ssd.falhando`) });
    else if (log.falhando === false) itens.push({ nivel: 'ok', texto: t(`${O}.ssd.passou`) });
    for (const [bit, nivel, id] of CRIT_BITS) if (finite(log.critical) && log.critical & bit) itens.push({ nivel, texto: t(`${O}.ssd.${id}`) });
    if (urgente) itens.push({ nivel: 'critico', texto: t(`${O}.ssd.copieAgora`) });
    if (finite(log.spare) && finite(log.spareThreshold) && log.spareThreshold > 0 && log.spare <= log.spareThreshold + 10 && !(log.critical & 1)) {
      itens.push({ nivel: 'atencao', texto: t(`${O}.ssd.reservaPerto`, { reserva: log.spare, minimo: log.spareThreshold }) });
    }
    if (finite(log.used)) {
      if (log.used >= 100) itens.push({ nivel: 'critico', texto: t(`${O}.ssd.vidaAcabou`, { usado: log.used }) });
      else if (log.used >= 80) itens.push({ nivel: 'atencao', texto: t(`${O}.ssd.vidaGasta`, { usado: log.used }) });
    }
    if (finite(log.mediaErrors) && log.mediaErrors > 0) itens.push({ nivel: log.mediaErrors >= 10 ? 'critico' : 'atencao', texto: tp(`${O}.ssd.errosDeMidia`, log.mediaErrors) });
    if (finite(log.tempC) && log.tempC >= 70) itens.push({ nivel: 'atencao', texto: t(`${O}.ssd.temperatura`, { temp: log.tempC }) });
    if (finite(log.critTempMin) && log.critTempMin > 0) itens.push({ nivel: 'atencao', texto: tp(`${O}.ssd.minutosCriticos`, log.critTempMin) });
    if (finite(log.unsafeShutdowns) && finite(log.powerCycles) && log.powerCycles >= 20 && log.unsafeShutdowns / log.powerCycles > 0.2) {
      itens.push({ nivel: 'info', texto: tp(`${O}.ssd.desligamentos`, log.unsafeShutdowns, { porcento: Math.round((log.unsafeShutdowns / log.powerCycles) * 100) }) });
    }
    const tb = tbDe(log.unitsWritten);
    const prev = previsaoDesgaste(historico, log.used, agora);
    const gravacao = ritmoDeGravacao(historico, tb, log.used, agora);
    const chegando = prev && prev.dias !== null && prev.dias < 365;
    if (!chegando && gravacao) itens.push(textoDoRitmo(gravacao));
    if (chegando) itens.push({ nivel: prev.dias < 120 ? 'atencao' : 'info', texto: tp(`${O}.ssd.ritmo`, prev.dias, { janela: prev.janelaDias }) });
    return {
      fonte: log.fonte || 'controlador', estado: pior(itens), itens, urgente,
      vida: finite(log.used) ? Math.max(0, 100 - log.used) : null, used: finite(log.used) ? log.used : null,
      tbEscritos: r1(tb), tbLidos: r1(tbDe(log.unitsRead)), tempC: finite(log.tempC) ? log.tempC : null,
      horas: finite(log.powerOnHours) ? log.powerOnHours : null, previsao: prev, gravacao
    };
  }
  /**
   * Quanto falta de gravação garantida, no ritmo deste PC. O limite do fabricante sai do próprio disco: se 20% foram gastos
   * com 100 TB, a garantia é de uns 500 TB. O gasto só vem em número inteiro, então abaixo de 3% a conta não vale.
   */
  function ritmoDeGravacao(historico, tb, used, agora) {
    const antigo = (Array.isArray(historico) ? historico : []).find((h) => h && finite(h.at) && finite(h.tb));
    if (!antigo || !finite(tb) || !finite(used) || used < 3 || used >= 100) return null;
    const dias = (agora - antigo.at) / DIA;
    const porDia = (tb - antigo.tb) / dias;
    if (dias < 7 || !(porDia > 0)) return null;
    const limite = tb / (used / 100);
    return { gbPorDia: r1(porDia * 1000), limiteTb: Math.round(limite), meses: Math.round((limite - tb) / porDia / MES_DIAS) };
  }
  function textoDoRitmo({ gbPorDia, meses }) {
    const gb = fmtNumber(gbPorDia, { maximumFractionDigits: gbPorDia < 10 ? 1 : 0 });
    if (meses >= 120) return { nivel: 'ok', texto: t(`${O}.ssd.folgaLonga`, { gb }) };
    if (meses >= 24) return { nivel: 'ok', texto: tp(`${O}.ssd.folgaAnos`, Math.floor(meses / 12), { gb }) };
    return { nivel: meses < 4 ? 'atencao' : 'info', texto: tp(`${O}.ssd.folgaMeses`, Math.max(1, meses), { gb }) };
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

  /* ---------------- 2. Bateria ---------------- */
  const GASTA = 0.8; // onde os fabricantes costumam dizer que a vida útil acabou
  const FRACA = 0.6;
  const QUENTE_C = 50;
  function umaBateria(b) {
    const itens = [];
    if (b.estado === 'morta') itens.push({ nivel: 'critico', texto: t(`${O}.bateria.morta`) });
    else if (b.estado === 'falha') itens.push({ nivel: 'atencao', texto: t(`${O}.bateria.falha`) });
    if (b.estado === 'quente' || (finite(b.temp) && b.temp >= QUENTE_C)) itens.push({ nivel: 'atencao', texto: t(`${O}.bateria.quente`) });
    if (finite(b.saude)) {
      const [nivel, id] = b.saude < FRACA ? ['atencao', 'fraca'] : b.saude < GASTA ? ['info', 'gasta'] : ['ok', 'boa'];
      itens.push({ nivel, texto: t(`${O}.bateria.${id}`, { saude: fmtPercent(Math.min(1, b.saude)) }) });
    } else if (!itens.length) itens.push({ nivel: 'info', texto: t(`${O}.bateria.semNumeros`) });
    if (finite(b.paraEm)) itens.push({ nivel: 'ok', texto: t(`${O}.bateria.limite`, { limite: fmtPercent(b.paraEm / 100) }) });
    return itens;
  }
  /** lista: [{ saude, ciclos, quimica, temp, paraEm, estado }]. Sem bateria: null (o cartão nem aparece). */
  function bateria(lista) {
    const todas = (Array.isArray(lista) ? lista : []).filter(Boolean);
    if (!todas.length) return null;
    const itens = todas.flatMap(umaBateria);
    return { estado: pior(itens), itens, ciclos: todas.map((b) => b.ciclos).filter(finite) };
  }

  /* ---------------- 3. Erros de memória e de processador (Linux) ---------------- */
  /** Quantos erros corrigidos em uma hora deixam de ser acaso. A PCIe repete pacotes com mais facilidade que a memória erra. */
  const SURTO = { memoria: 10, processador: 10, pcie: 100 };
  function maiorHora(eventos) {
    let maior = 0; let soma = 0; let de = 0;
    for (const e of eventos) {
      soma += e.n;
      while (e.at - eventos[de].at > HORA) { soma -= eventos[de].n; de += 1; }
      maior = Math.max(maior, soma);
    }
    return maior;
  }
  /** lida: electron/imunidade/erros-de-memoria.cjs, com os eventos do mais antigo ao mais novo. */
  function memoria(lida) {
    if (!lida) return null;
    const itens = [];
    const onde = (de) => t(`${O}.memoria.onde.${de}`);
    const eventos = lida.eventos || [];
    for (const de of Object.keys(SURTO)) {
      const daqui = eventos.filter((e) => e.de === de);
      const graves = daqui.filter((e) => e.grave).length;
      if (graves) itens.push({ nivel: 'critico', texto: tp(`${O}.memoria.semConserto`, graves, { onde: onde(de) }) });
      const corrigidos = daqui.filter((e) => !e.grave);
      const surto = maiorHora(corrigidos);
      if (surto >= SURTO[de]) itens.push({ nivel: 'atencao', texto: t(`${O}.memoria.surto`, { onde: onde(de), total: fmtNumber(surto) }) });
      else if (corrigidos.length) itens.push({ nivel: 'info', texto: tp(`${O}.memoria.isolado`, corrigidos.reduce((s, e) => s + e.n, 0), { onde: onde(de) }) });
    }
    // A conta do kernel não tem hora: só fala quando o rasdaemon não contou os mesmos erros.
    if (!eventos.some((e) => e.de === 'memoria')) {
      if (lida.semConserto > 0) itens.push({ nivel: 'critico', texto: tp(`${O}.memoria.semConserto`, lida.semConserto, { onde: onde('memoria') }) });
      if (lida.corrigidos > 0) itens.push({ nivel: lida.corrigidos >= SURTO.memoria ? 'atencao' : 'info', texto: tp(`${O}.memoria.desdeLigar`, lida.corrigidos) });
    }
    if (!itens.length && finite(lida.corrigidos)) itens.push({ nivel: 'ok', texto: t(`${O}.memoria.limpa`) });
    if (lida.anotador === 'fechado') itens.push({ nivel: 'info', texto: t(`${O}.memoria.fechado`) });
    if (lida.anotador && lida.trancado) itens.push({ nivel: 'info', texto: t(`${O}.memoria.trancado`) });
    return itens.length ? { estado: pior(itens), itens } : null;
  }

  return { pior, nvmeLog, nvme, previsaoDesgaste, bateria, memoria };
}));
