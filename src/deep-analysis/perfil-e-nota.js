/*
 * Perfil guardado e nota geral: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/perfil-e-nota'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtList, lowerFirst } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const {
    CAUSE_HOW, F, Hardware, SEVERITY_ORDER, SUSPECTS, backgroundFindings, bugcheckOf, comparisonFindings,
    diskFindings, diskTestFindings, driverFindings, duringFindings, finite, gpuStressFindings, loadFindings,
    memoryFindings, memoryOverclocked, memtestFindings, networkFindings, inchandoFindings, disputaFindings, limitesFindings, ssdFindings, usbFindings, videoFindings, virtualFindings,
    windowsFindings
  } = ctx;
  /* ======================================================================================================
   * Retrato em palavras: quem é este PC, o que mais segura ele hoje e o que já está certo
   * ==================================================================================================== */
  function diagnose({ profile = {}, health = null, findings = [], memtest = null, stress = null, load = null, during = null, drivers = null, observation = null } = {}) {
    const has = (id) => findings.some((item) => item.id === id || item.id.startsWith(`${id}-`));
    const events = health?.events || {};
    const codes = (health?.bugCodes || []).map((item) => ({ ...bugcheckOf(item.code), count: item.count })).filter((item) => item.hex);
    const power = health?.powerLoss || {};
    const bugchecks = Math.max(events.bugcheck?.count || 0, codes.reduce((sum, item) => sum + item.count, 0));
    const silent = power.silent ?? Math.max(0, (events.unexpected?.count || 0) - bugchecks);
    const freezes = power.button || 0;
    const tdr = (events.tdr?.count || 0) + (during?.tdr || 0);
    const whea = (health?.wheaIds || []).reduce((sum, item) => sum + item.count, 0) + (during?.whea || 0);
    const symptoms = [];
    if (bugchecks) symptoms.push(tp('cortex.da.nota.telasAzuis', bugchecks));
    if (silent) symptoms.push(t('cortex.da.nota.semAviso', { silent: tp('cortex.da.nota.desligamentos', silent) }));
    if (freezes) symptoms.push(t('cortex.da.nota.desligadoBotao', { freezes: tp('cortex.da.nota.travadasTotais', freezes) }));
    if (tdr) symptoms.push(t('cortex.da.nota.driverVideo', { tdr: tp('cortex.da.nota.travadas', tdr) }));
    if (memtest?.errors) symptoms.push(t('cortex.da.nota.errosTesteMemoria'));
    if (during?.whea) symptoms.push(t('cortex.da.nota.erroHardwareSobCarga'));
    const out = [];
    if (symptoms.length) {
      const score = Object.fromEntries(Object.keys(SUSPECTS).map((key) => [key, 0]));
      const why = Object.fromEntries(Object.keys(SUSPECTS).map((key) => [key, []]));
      const hint = (key, points, reason) => { if (points > 0 && reason) { score[key] += points; why[key].push(reason); } };
      for (const code of codes) {
        const target = code.cls === 'hardware' ? 'processador' : code.cls === 'sistema' ? 'disco' : code.cls;
        if (score[target] !== undefined) hint(target, Math.min(6, 3 * code.count), t('cortex.da.nota.telaAzul', { name: code.name || code.hex, total: code.count > 1 ? ` (${code.count}×)` : '' }));
      }
      const memory = profile.memory || {};
      const over = memoryOverclocked(memory);
      // Telas azuis "de driver" também aparecem quando a memória erra (o driver só tropeça no dado corrompido).
      if (over && codes.some((code) => code.cls === 'driver')) hint('memoria', 1, t('cortex.da.nota.esseTipoTelaAzulTambem'));
      if (memtest?.errors) hint('memoria', 8, t('cortex.da.nota.testeMemoriaAchou', { errors: tp('cortex.da.nota.erros', memtest.errors) }));
      if (over && (bugchecks || freezes || memtest?.errors)) hint('memoria', 2, t('cortex.da.nota.memoriaAcimaPadraoMtS', { configured: memory.configured }));
      if (memory.mixed && (bugchecks || freezes)) hint('memoria', 1, t('cortex.da.nota.pentesDiferentesMisturados'));
      const wheaMem = (health?.wheaIds || []).filter((item) => item.id === 47).reduce((sum, item) => sum + item.count, 0);
      if (wheaMem) hint('memoria', 3, t('cortex.da.nota.memoriaWhea47', { wheaMem: tp('cortex.da.nota.errosCorrigidos', wheaMem) }));
      if (tdr) hint('video', Math.min(6, 2 * tdr), t('cortex.da.nota.driverVideo', { tdr: tp('cortex.da.nota.travadas', tdr) }));
      if (has('crash-driver-video')) hint('video', 2, t('cortex.da.nota.programasFechandoDentroDriverVideo'));
      if ((events.gpuErrors?.count || 0) > 0) hint('video', 2, t('cortex.da.nota.driverNvidiaRegistro', { total: tp('cortex.da.nota.erros', events.gpuErrors.count) }));
      if (stress?.thermalHits >= 2 || has('gpu-quente')) hint('video', 1, t('cortex.da.nota.placaVideoEsquentandoSobCarga'));
      if (during?.tdr) hint('video', 4, t('cortex.da.nota.driverTravouDuranteTestePlaca'));
      const diskErrors = (events.disk?.count || 0) + (events.storReset?.count || 0);
      if (diskErrors) hint('disco', Math.min(6, 2 * diskErrors), t('cortex.da.nota.discoEventos', { diskErrors: tp('cortex.da.nota.erros', diskErrors) }));
      if (events.ntfs?.count) hint('disco', 2, t('cortex.da.nota.sistemaArquivosErrosNtfs'));
      if (has('disco-saude') || has('disco-desgaste')) hint('disco', 4, t('cortex.da.nota.proprioDiscoAvisaProblemaSaude'));
      if (during?.disk) hint('disco', 4, t('cortex.da.nota.erroDiscoDuranteTeste'));
      const wheaCpu = (health?.wheaIds || []).filter((item) => [1, 18, 19].includes(item.id)).reduce((sum, item) => sum + item.count, 0);
      if (wheaCpu) hint('processador', Math.min(6, 2 + wheaCpu), t('cortex.da.nota.hardwareProcessadorWhea', { wheaCpu: tp('cortex.da.nota.erros', wheaCpu) }));
      if (during?.whea) hint('processador', 3, t('cortex.da.nota.erroHardwareSobCarga'));
      if (profile.cpu?.raptorRisk && (bugchecks || whea || freezes)) hint('processador', 3, t('cortex.da.nota.geracaoProblemaTensaoIntelCorrigiu', { model: profile.cpu.model || t('cortex.da.nota.intel1314Geracao') }));
      if (has('raptor-bios')) hint('processador', 2, t('cortex.da.nota.biosAnteriorCorrecaoIntel'));
      if (has('cpu-freio-calor') || has('cpu-quente') || has('gpu-calor') || has('firmware-limite')) hint('calor', silent ? 4 : 1, t('cortex.da.nota.temperaturaAltaMedidaTesteCarga'));
      if (silent) {
        const hot = has('cpu-freio-calor') || has('gpu-calor') || has('gpu-quente') || has('cpu-quente');
        // Um desligamento só pode ser uma queda de luz: a fonte só vira suspeita quando se repete.
        if (!hot) hint('fonte', silent >= 2 ? Math.min(8, 3 * silent) : 1, t('cortex.da.nota.semTelaAzulTemperaturaNormal', { silent: tp('cortex.da.nota.desligamentos', silent) }));
        const dedicated = (profile.gpus || []).some((item) => item.discrete);
        if (dedicated && finite(stress?.powerPeak) && stress.powerPeak >= 200) hint('fonte', 1, t('cortex.da.nota.placaVideoPuxandoW', { powerPeak: stress.powerPeak }));
      }
      const oldNet = drivers?.groups?.net?.some((item) => item.generic || (finite(item.ageDays) && item.ageDays > 3 * 365));
      if (codes.some((code) => code.cls === 'driver')) {
        if (oldNet) hint('driver', 2, t('cortex.da.nota.driverRedeAntigoOuGenerico'));
        if ((health?.problemDevices || []).length) hint('driver', 1, t('cortex.da.nota.dispositivoErroGerenciadorDispositivos'));
        if (finite(observation?.system?.dpcAvg) && observation.system.dpcAvg >= 2.5) hint('driver', 1, t('cortex.da.nota.driversSegurandoProcessadorDpcAlto'));
      }
      if (freezes && !bugchecks) { hint('memoria', over ? 2 : 0, over ? t('cortex.da.nota.travadasTotaisSemTelaAzul') : null); hint('video', tdr ? 1 : 0, t('cortex.da.nota.travouTelaCongelada')); }
      const ranked = Object.entries(score).filter(([, value]) => value >= 3).sort((a, b) => b[1] - a[1]);
      if (ranked.length) {
        const [top, points] = ranked[0];
        const also = ranked.slice(1).filter(([, value]) => value >= Math.max(3, points * 0.6)).map(([key]) => SUSPECTS[key].what);
        const suspect = SUSPECTS[top];
        const how = top === 'memoria' && !over ? CAUSE_HOW.memoriaPadrao : CAUSE_HOW[top];
        const finding = F(`causa-${top}`, suspect.area, 'alta', t('cortex.da.nota.causaProvavel', { what: suspect.what }), t('cortex.da.nota.sintomaJuntandoPistasTodasEtapas', { symptoms: fmtList(symptoms), what: suspect.what, also: also.length ? ` ${t('cortex.da.nota.tambemPodeSer', { also: fmtList(also) })}` : '' }), { evidence: why[top].slice(0, 5), confidence: points >= 8 ? 'alta' : points >= 5 ? 'media' : 'baixa', action: { how } });
        finding.diagnosis = { suspect: top, points, symptoms, also: ranked.slice(1, 3).map(([key, value]) => ({ suspect: key, points: value })), fix: suspect.fix };
        out.push(finding);
      }
    }
    // Engasgos e lentidão: não é defeito, é o que mais pesa (por ordem de impacto).
    const stutter = [];
    if (finite(observation?.system?.dpcAvg) && observation.system.dpcAvg >= 2.5) stutter.push(t('cortex.da.nota.driversInterrompendoProcessadorDpc'));
    if (has('memoria-acabando')) stutter.push(t('cortex.da.nota.memoriaAcabando'));
    if (has('disco-ocupado')) stutter.push(t('cortex.da.nota.discoOcupado'));
    if ((observation?.background || []).some((item) => item.impact === 'alto')) stutter.push(t('cortex.da.nota.programaPesandoTras'));
    if (has('cpu-freio-calor') || has('gpu-calor')) stutter.push(t('cortex.da.nota.freioCalor'));
    if (has('mem-canal-unico') || has('mem-mesmo-canal')) stutter.push(t('cortex.da.nota.memoriaCanalSo'));
    if (stutter.length >= 2) out.push(F('causa-engasgos', 'fundo', 'media', t('cortex.da.nota.causaEngasgosNestePc'), t('cortex.da.nota.maisCoisaDisputaPcMesmo', { stutter: fmtList(stutter) }), { evidence: stutter, confidence: 'media' }));
    return out;
  }

  /** Todos os achados, do mais grave para o mais leve; "ok" ficam no fim (são o que já está certo). */
  function buildFindings({ profile = {}, health = null, facts = null, observation = null, load = null, drives = [], startup = null, comparison = null, onBattery = false, now = Date.now(), memtest = null, gpuStress = null, diskTest = null, drivers = null, network = null, during = null } = {}) {
    const list = [];
    const seen = new Set();
    const add = (finding) => {
      if (!finding || seen.has(finding.id)) { return; }
      seen.add(finding.id);
      list.push(finding);
    };
    virtualFindings(profile, add);
    duringFindings(during, add);
    memtestFindings(memtest, profile, add);
    memoryFindings(profile, health, add);
    if (!profile.virtual) gpuStressFindings(gpuStress, profile, add);
    if (!profile.virtual) limitesFindings(gpuStress, profile, add);
    if (!profile.virtual) videoFindings(profile, facts, load, add);
    diskTestFindings(diskTest, profile, add);
    ssdFindings(diskTest?.caminho, profile, add);
    diskFindings(profile, health, drives, add);
    driverFindings(drivers, profile, add);
    windowsFindings(profile, health, facts, startup, now, add);
    networkFindings(network, profile, add);
    if (!profile.virtual) usbFindings(profile.usb, add);
    inchandoFindings(health?.inchando, add);
    backgroundFindings(observation, profile, add);
    if (!profile.virtual) disputaFindings(observation, add);
    loadFindings(load, profile, facts, onBattery, add);
    comparisonFindings(comparison, add);
    // A causa provável vem por último porque lê todos os outros achados (e entra no topo do relatório).
    for (const cause of diagnose({ profile, health, findings: list, memtest, stress: gpuStress, load, during, drivers, observation })) add(cause);
    // Memória errando: "ligue o XMP" seria o conselho errado agora (primeiro a memória precisa ficar estável).
    if (list.some((item) => item.id === 'mem-teste-erros' || item.id === 'causa-memoria')) {
      const xmp = list.findIndex((item) => item.id === 'mem-xmp');
      if (xmp >= 0) list.splice(xmp, 1);
    }
    const rank = (item) => (item.id.startsWith('causa-') ? -1 : SEVERITY_ORDER[item.severity]);
    return list.sort((a, b) => rank(a) - rank(b));
  }
  function narrative(profile = {}, findings = []) {
    const cpu = profile.cpu || {};
    const memory = profile.memory || {};
    const board = profile.board || {};
    const cpuName = Hardware.cpuTitle(cpu) || t('cortex.da.nota.processador');
    const arch = [cpu.architecture, cpu.x3d ? t('cortex.da.nota.3dVCache') : null, cpu.hybrid ? t('cortex.da.nota.nucleosP') : null].filter(Boolean).join(' ');
    const boardName = board.chipset ? (board.maker ? t('cortex.da.nota.numaPlacaMarca', { id: board.chipset.id, maker: board.maker }) : t('cortex.da.nota.numaPlaca', { id: board.chipset.id })) : null;
    const layout = { single: t('cortex.da.nota.canalUnico'), dual: t('cortex.da.nota.dualChannel'), quad: t('cortex.da.nota.quatroCanais'), 'same-channel': t('cortex.da.nota.pentesMesmoCanal') }[memory.layout] || '';
    const mem = memory.totalBytes ? [Hardware.gbText(memory.totalBytes), t('cortex.da.nota.memoria'), memory.type, layout].filter(Boolean).join(' ') : null;
    const gpu = (profile.gpus || []).find((item) => item.discrete) || (profile.gpus || []).find((item) => item.integrated);
    const gpuName = gpu ? (gpu.integrated ? t('cortex.da.nota.videoIntegrado', { name: gpu.name }) : t('cortex.da.nota.uma', { name: gpu.name })) : null;
    const kind = profile.kindLabel ? profile.kindLabel.charAt(0).toUpperCase() + profile.kindLabel.slice(1) : t('cortex.da.nota.umPc');
    const parts = [mem, gpuName].filter(Boolean);
    const identity = t('cortex.da.nota.com', { kind, cpuName, arch: arch ? ' (' + arch + ')' : '', boardName: boardName ? ' ' + boardName : '', parts: parts.length ? ', ' + fmtList(parts) : '' });
    const cause = findings.find((item) => item.id.startsWith('causa-') && item.id !== 'causa-engasgos');
    // Com a causa provável na frente, os sintomas dela (telas azuis, travadas, o teste que errou) não se repetem no resumo.
    const SYMPTOMS = new Set(['tela-azul', 'desligou-sozinho', 'travou-botao', 'mem-teste-erros', 'teste-whea', 'teste-tdr', 'teste-disco', 'driver-video-travou', 'whea', 'whea-fatal', 'disco-erros']);
    const serious = findings.filter((item) => (item.severity === 'alta' || item.severity === 'media') && item !== cause && !item.id.startsWith('causa-') && !(cause && SYMPTOMS.has(item.id)));
    const more = serious.length > 2 ? ` ${t('cortex.da.nota.eMais', { total: serious.length - 2 })}` : '';
    const confidenceText = { alta: t('cortex.da.nota.pistasFortes'), media: t('cortex.da.nota.pistasRazoaveis'), baixa: t('cortex.da.nota.poucasPistas') }[cause?.confidence] || '';
    let verdict = serious.length ? t('cortex.da.nota.maisSeguraEleHoje', { serious: fmtList(serious.slice(0, 2).map((item) => lowerFirst(item.title))), more }) : t('cortex.da.nota.nadaImportanteSegurandoEleAgora');
    if (cause) verdict = `${t('cortex.da.nota.causaMaisProvavel', { what: SUSPECTS[cause.diagnosis?.suspect]?.what || cause.title, confidence: confidenceText ? ` (${confidenceText})` : '' })} ${serious.length ? t('cortex.da.nota.alemDisso', { serious: fmtList(serious.slice(0, 2).map((item) => lowerFirst(item.title))), more }) : ''}`.trim();
    const ok = findings.filter((item) => item.severity === 'ok').slice(0, 3).map((item) => lowerFirst(item.title));
    return { identity, verdict, good: ok.length ? t('cortex.da.nota.jaEstaCerto', { ok: fmtList(ok) }) : null };
  }

  /* ======================================================================================================
   * Perfil guardado (o que o Nexo aprendeu deste PC) e nota geral
   * ==================================================================================================== */
  function fingerprintOf(profile) {
    const parts = {
      cpu: profile.cpu ? [profile.cpu.vendor, profile.cpu.family, profile.cpu.model].filter(Boolean).join(' ') || profile.cpu.name || null : null,
      board: [profile.board?.maker, profile.board?.product].filter(Boolean).join(' ') || null,
      memory: profile.memory?.totalBytes ? Hardware.gbText(profile.memory.totalBytes) + (profile.memory.type ? ' ' + profile.memory.type : '') : null,
      gpu: (profile.gpus || []).filter((gpu) => gpu.discrete || gpu.integrated).map((gpu) => gpu.name).join(' + ') || null,
      disk: (profile.disks || []).filter((disk) => disk.system).map((disk) => disk.model).join(' + ') || null
    };
    return { parts, fingerprint: [parts.cpu, parts.board, parts.gpu].join('|').toLowerCase() };
  }

  /** Resumo compacto de uma análise para o histórico (sem caminhos, sem nomes de usuário). */
  function runRecord({ at, durationMs, profile, load, findings, observation, onBattery = false }) {
    const { parts, fingerprint } = fingerprintOf(profile || {});
    return {
      at, durationMs, fingerprint, parts, onBattery: Boolean(onBattery),
      scores: { single: load?.bench?.single ?? null, multi: load?.bench?.multi ?? null },
      temps: { cpuPeak: load?.temps?.cpuPeak ?? null, gpuPeak: load?.temps?.gpuPeak ?? null },
      clock: { allCore: load?.clock?.allCoreMHz ?? null, single: load?.clock?.singleMHz ?? null },
      background: (observation?.background || []).filter((item) => item.impact === 'alto' || item.impact === 'medio').slice(0, 5).map((item) => item.label),
      findings: (findings || []).map((item) => ({ id: item.id, severity: item.severity, title: item.title }))
    };
  }

  /** Nota de 0 a 100 só para orientar: cada problema tira pontos conforme a gravidade e a confiança. */
  function healthScore(findings) {
    const weight = { alta: 14, media: 7, baixa: 3, info: 0, ok: 0 };
    const trust = { alta: 1, media: 0.75, baixa: 0.5 };
    const lost = (findings || []).reduce((sum, item) => sum + (weight[item.severity] || 0) * (trust[item.confidence] || 1), 0);
    return Math.max(5, Math.min(100, Math.round(100 - lost)));
  }
  Object.assign(ctx, { buildFindings, diagnose, fingerprintOf, healthScore, narrative, runRecord });
});
