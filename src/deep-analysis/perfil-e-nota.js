/*
 * Perfil guardado e nota geral: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/perfil-e-nota'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const {
    CAUSE_HOW, F, Hardware, SEVERITY_ORDER, SUSPECTS, backgroundFindings, bugcheckOf, comparisonFindings,
    diskFindings, diskTestFindings, driverFindings, duringFindings, finite, gpuStressFindings, loadFindings,
    memoryFindings, memoryOverclocked, memtestFindings, networkFindings, plural, videoFindings, virtualFindings,
    windowsFindings
  } = ctx;
  /* ======================================================================================================
   * Retrato em palavras: quem é este PC, o que mais segura ele hoje e o que já está certo
   * ==================================================================================================== */
  const lowerFirst = (value) => (value ? value.charAt(0).toLowerCase() + value.slice(1) : value);
  const joinPt = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`);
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
    if (bugchecks) symptoms.push(plural(bugchecks, 'tela azul', 'telas azuis'));
    if (silent) symptoms.push(`${plural(silent, 'desligamento', 'desligamentos')} sem aviso`);
    if (freezes) symptoms.push(`${plural(freezes, 'travada total', 'travadas totais')} (desligado no botão)`);
    if (tdr) symptoms.push(`${plural(tdr, 'travada', 'travadas')} do driver de vídeo`);
    if (memtest?.errors) symptoms.push('erros no teste de memória');
    if (during?.whea) symptoms.push('erro de hardware sob carga');
    const out = [];
    if (symptoms.length) {
      const score = Object.fromEntries(Object.keys(SUSPECTS).map((key) => [key, 0]));
      const why = Object.fromEntries(Object.keys(SUSPECTS).map((key) => [key, []]));
      const hint = (key, points, reason) => { if (points > 0 && reason) { score[key] += points; why[key].push(reason); } };
      for (const code of codes) {
        const target = code.cls === 'hardware' ? 'processador' : code.cls === 'sistema' ? 'disco' : code.cls;
        if (score[target] !== undefined) hint(target, Math.min(6, 3 * code.count), `tela azul ${code.name || code.hex}${code.count > 1 ? ` (${code.count}×)` : ''}`);
      }
      const memory = profile.memory || {};
      const over = memoryOverclocked(memory);
      // Telas azuis "de driver" também aparecem quando a memória erra (o driver só tropeça no dado corrompido).
      if (over && codes.some((code) => code.cls === 'driver')) hint('memoria', 1, 'esse tipo de tela azul também aparece com memória instável');
      if (memtest?.errors) hint('memoria', 8, `o teste de memória achou ${plural(memtest.errors, 'erro', 'erros')}`);
      if (over && (bugchecks || freezes || memtest?.errors)) hint('memoria', 2, `memória acima do padrão (${memory.configured} MT/s com XMP/EXPO)`);
      if (memory.mixed && (bugchecks || freezes)) hint('memoria', 1, 'pentes diferentes misturados');
      const wheaMem = (health?.wheaIds || []).filter((item) => item.id === 47).reduce((sum, item) => sum + item.count, 0);
      if (wheaMem) hint('memoria', 3, `${plural(wheaMem, 'erro corrigido', 'erros corrigidos')} de memória (WHEA 47)`);
      if (tdr) hint('video', Math.min(6, 2 * tdr), `${plural(tdr, 'travada', 'travadas')} do driver de vídeo`);
      if (has('crash-driver-video')) hint('video', 2, 'programas fechando dentro do driver de vídeo');
      if ((events.gpuErrors?.count || 0) > 0) hint('video', 2, `${plural(events.gpuErrors.count, 'erro', 'erros')} do driver NVIDIA no registro`);
      if (stress?.thermalHits >= 2 || has('gpu-quente')) hint('video', 1, 'placa de vídeo esquentando sob carga');
      if (during?.tdr) hint('video', 4, 'o driver travou durante o teste da placa');
      const diskErrors = (events.disk?.count || 0) + (events.storReset?.count || 0);
      if (diskErrors) hint('disco', Math.min(6, 2 * diskErrors), `${plural(diskErrors, 'erro', 'erros')} de disco nos eventos`);
      if (events.ntfs?.count) hint('disco', 2, 'sistema de arquivos com erros (NTFS)');
      if (has('disco-saude') || has('disco-desgaste')) hint('disco', 4, 'o próprio disco avisa problema de saúde ou desgaste');
      if (during?.disk) hint('disco', 4, 'erro de disco durante o teste');
      const wheaCpu = (health?.wheaIds || []).filter((item) => [1, 18, 19].includes(item.id)).reduce((sum, item) => sum + item.count, 0);
      if (wheaCpu) hint('processador', Math.min(6, 2 + wheaCpu), `${plural(wheaCpu, 'erro', 'erros')} de hardware do processador (WHEA)`);
      if (during?.whea) hint('processador', 3, 'erro de hardware sob carga');
      if (profile.cpu?.raptorRisk && (bugchecks || whea || freezes)) hint('processador', 3, `${profile.cpu.model || 'Intel de 13ª/14ª geração'}: geração com o problema de tensão que a Intel corrigiu por BIOS`);
      if (has('raptor-bios')) hint('processador', 2, 'BIOS anterior à correção da Intel');
      if (has('cpu-freio-calor') || has('cpu-quente') || has('gpu-calor') || has('firmware-limite')) hint('calor', silent ? 4 : 1, 'temperatura alta medida no teste de carga');
      if (silent) {
        const hot = has('cpu-freio-calor') || has('gpu-calor') || has('gpu-quente') || has('cpu-quente');
        // Um desligamento só pode ser uma queda de luz: a fonte só vira suspeita quando se repete.
        if (!hot) hint('fonte', silent >= 2 ? Math.min(8, 3 * silent) : 1, `${plural(silent, 'desligamento', 'desligamentos')} sem tela azul, com temperatura normal no teste`);
        const dedicated = (profile.gpus || []).some((item) => item.discrete);
        if (dedicated && finite(stress?.powerPeak) && stress.powerPeak >= 200) hint('fonte', 1, `placa de vídeo puxando ${stress.powerPeak} W`);
      }
      const oldNet = drivers?.groups?.net?.some((item) => item.generic || (finite(item.ageDays) && item.ageDays > 3 * 365));
      if (codes.some((code) => code.cls === 'driver')) {
        if (oldNet) hint('driver', 2, 'driver de rede antigo ou genérico');
        if ((health?.problemDevices || []).length) hint('driver', 1, 'dispositivo com erro no Gerenciador de Dispositivos');
        if (finite(observation?.system?.dpcAvg) && observation.system.dpcAvg >= 2.5) hint('driver', 1, 'drivers segurando o processador (DPC alto)');
      }
      if (freezes && !bugchecks) { hint('memoria', over ? 2 : 0, over ? 'travadas totais sem tela azul combinam com memória instável' : null); hint('video', tdr ? 1 : 0, 'travou com a tela congelada'); }
      const ranked = Object.entries(score).filter(([, value]) => value >= 3).sort((a, b) => b[1] - a[1]);
      if (ranked.length) {
        const [top, points] = ranked[0];
        const also = ranked.slice(1).filter(([, value]) => value >= Math.max(3, points * 0.6)).map(([key]) => SUSPECTS[key].what);
        const suspect = SUSPECTS[top];
        const how = top === 'memoria' && !over ? CAUSE_HOW.memoriaPadrao : CAUSE_HOW[top];
        const finding = F(`causa-${top}`, suspect.area, 'alta', `Causa provável: ${suspect.what}`, `Sintoma: ${joinPt(symptoms)}. Juntando as pistas de todas as etapas, o que mais aponta para a causa é ${suspect.what}.${also.length ? ` Também pode ser ${joinPt(also)}.` : ''}`, { evidence: why[top].slice(0, 5), confidence: points >= 8 ? 'alta' : points >= 5 ? 'media' : 'baixa', action: { how } });
        finding.diagnosis = { suspect: top, points, symptoms, also: ranked.slice(1, 3).map(([key, value]) => ({ suspect: key, points: value })), fix: suspect.fix };
        out.push(finding);
      }
    }
    // Engasgos e lentidão: não é defeito, é o que mais pesa (por ordem de impacto).
    const stutter = [];
    if (finite(observation?.system?.dpcAvg) && observation.system.dpcAvg >= 2.5) stutter.push('drivers interrompendo o processador (DPC)');
    if (has('memoria-acabando')) stutter.push('memória acabando');
    if (has('disco-ocupado')) stutter.push('disco ocupado');
    if ((observation?.background || []).some((item) => item.impact === 'alto')) stutter.push('programa pesando por trás');
    if (has('cpu-freio-calor') || has('gpu-calor')) stutter.push('freio por calor');
    if (has('mem-canal-unico') || has('mem-mesmo-canal')) stutter.push('memória em um canal só');
    if (stutter.length >= 2) out.push(F('causa-engasgos', 'fundo', 'media', 'O que causa os engasgos neste PC', `Mais de uma coisa disputa o PC ao mesmo tempo: ${joinPt(stutter)}. Resolva na ordem da lista (a primeira pesa mais).`, { evidence: stutter, confidence: 'media' }));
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
    if (!profile.virtual) videoFindings(profile, facts, load, add);
    diskTestFindings(diskTest, profile, add);
    diskFindings(profile, health, drives, add);
    driverFindings(drivers, profile, add);
    windowsFindings(profile, health, facts, startup, now, add);
    networkFindings(network, profile, add);
    backgroundFindings(observation, profile, add);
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
    const cpuName = Hardware.cpuTitle(cpu) || 'um processador';
    const arch = [cpu.architecture, cpu.x3d ? 'com 3D V-Cache' : null, cpu.hybrid ? 'com núcleos P e E' : null].filter(Boolean).join(' ');
    const boardName = board.chipset ? `numa placa ${board.chipset.id}${board.maker ? ' da ' + board.maker : ''}` : null;
    const layout = { single: 'em canal único', dual: 'em dual channel', quad: 'em quatro canais', 'same-channel': 'com os pentes no mesmo canal' }[memory.layout] || '';
    const mem = memory.totalBytes ? [Hardware.gbText(memory.totalBytes), 'de memória', memory.type, layout].filter(Boolean).join(' ') : null;
    const gpu = (profile.gpus || []).find((item) => item.discrete) || (profile.gpus || []).find((item) => item.integrated);
    const gpuName = gpu ? (gpu.integrated ? `o vídeo integrado (${gpu.name})` : `uma ${gpu.name}`) : null;
    const kind = profile.kindLabel ? profile.kindLabel.charAt(0).toUpperCase() + profile.kindLabel.slice(1) : 'Um PC';
    const parts = [mem, gpuName].filter(Boolean);
    const identity = `${kind} com ${cpuName}${arch ? ' (' + arch + ')' : ''}${boardName ? ' ' + boardName : ''}${parts.length ? ', ' + joinPt(parts) : ''}.`;
    const cause = findings.find((item) => item.id.startsWith('causa-') && item.id !== 'causa-engasgos');
    // Com a causa provável na frente, os sintomas dela (telas azuis, travadas, o teste que errou) não se repetem no resumo.
    const SYMPTOMS = new Set(['tela-azul', 'desligou-sozinho', 'travou-botao', 'mem-teste-erros', 'teste-whea', 'teste-tdr', 'teste-disco', 'driver-video-travou', 'whea', 'whea-fatal', 'disco-erros']);
    const serious = findings.filter((item) => (item.severity === 'alta' || item.severity === 'media') && item !== cause && !item.id.startsWith('causa-') && !(cause && SYMPTOMS.has(item.id)));
    const more = serious.length > 2 ? ' (e mais ' + (serious.length - 2) + ')' : '';
    const confidenceText = { alta: 'pistas fortes', media: 'pistas razoáveis', baixa: 'poucas pistas' }[cause?.confidence] || '';
    let verdict = serious.length ? `O que mais segura ele hoje: ${joinPt(serious.slice(0, 2).map((item) => lowerFirst(item.title)))}${more}.` : 'Nada importante segurando ele agora.';
    if (cause) verdict = `Causa mais provável dos problemas: ${cause.title.replace(/^Causa provável: /, '')}${confidenceText ? ` (${confidenceText})` : ''}. ${serious.length ? `Além disso: ${joinPt(serious.slice(0, 2).map((item) => lowerFirst(item.title)))}${more}.` : ''}`.trim();
    const ok = findings.filter((item) => item.severity === 'ok').slice(0, 3).map((item) => lowerFirst(item.title));
    return { identity, verdict, good: ok.length ? `Já está certo: ${joinPt(ok)}.` : null };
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
