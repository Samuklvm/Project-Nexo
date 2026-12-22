/*
 * Drivers instalados e rede: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/drivers-e-rede'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { DAY, F, Hardware, comma, finite, round } = ctx;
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
      if (item.generic) add(F(`driver-rede-generico-${item.name}`, 'rede', 'baixa', t('cortex.da.driver.driverGenericoWindows', { name: item.name }), t('cortex.da.driver.windowsInstalouDriverBasicoEsta'), { evidence: [t('cortex.da.driver.driverMicrosoft', { version: item.version || '' }).trim()], confidence: 'media', action: { how: t('cortex.da.driver.instaleDriverFabricantePlacaOu') } }));
      else if (finite(item.ageDays) && item.ageDays > 3 * 365) add(F(`driver-rede-antigo-${item.name}`, 'rede', 'baixa', t('cortex.da.driver.driverRede', { item: year(item), name: item.name }), t('cortex.da.driver.driversRedeAntigosEstaoEntre'), { evidence: [Hardware.versionLine(item.provider || t('cortex.da.driver.fabricante'), item.version, item.date)], confidence: 'media', action: { how: t('cortex.da.driver.baixeVersaoNovaSiteFabricante') } }));
    }
    const audio = g.audio.find((item) => /realtek/i.test(item.name) && finite(item.ageDays) && item.ageDays > 5 * 365);
    if (audio) add(F('driver-audio-antigo', 'windows', 'info', t('cortex.da.driver.driverAudio', { audio: year(audio) }), t('cortex.da.driver.funcionaMasDriversAudioAntigos'), { evidence: [`${audio.name} ${audio.version || ''}`.trim()], confidence: 'media' }));
    const chipset = g.chipset.filter((item) => finite(item.ageDays) && item.ageDays > 5 * 365);
    if (chipset.length >= 2 && profile.kind === 'desktop') add(F('driver-chipset-antigo', 'processador', 'info', t('cortex.da.driver.driversChipset', { chipset: year(chipset[0]) }), t('cortex.da.driver.driverChipsetTrazGerenciamentoEnergia'), { evidence: chipset.slice(0, 3).map((item) => `${item.name}: ${item.date}`), confidence: 'media' }));
    if (drivers.unsigned.length) add(F('driver-sem-assinatura', 'windows', 'info', `${tp('cortex.da.driver.driversSemAssinatura', drivers.unsigned.length)}`, t('cortex.da.driver.driversSemAssinaturaDigitalNao'), { evidence: drivers.unsigned.slice(0, 4), confidence: 'media', action: { how: t('cortex.da.driver.configuracoesAplicativosProcureProgramaInstalou') } }));
    const old = [...nets.filter((item) => item.generic || (finite(item.ageDays) && item.ageDays > 3 * 365))];
    if (!old.length && g.gpu.length && !drivers.unsigned.length) add(F('drivers-ok', 'windows', 'ok', t('cortex.da.driver.driversRedeVideoInstaladosPelo'), null));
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
    const localFix = wifi ? t('cortex.da.driver.testePcMaisPertoRoteador') : t('cortex.da.driver.troqueCaboRedeOuPorta');
    const ev = [local ? t('cortex.da.driver.roteadorMs', { ms: comma(local.ms ?? 0, 0), jitter: comma(local.jitter ?? 0, 0), loss: comma(local.loss, 0) }) : null, remote ? t('cortex.da.driver.internetMs95AbaixoMs', { ms: comma(remote.ms ?? 0, 0), p95: comma(remote.p95 ?? 0, 0), loss: comma(remote.loss, 0) }) : null, t('cortex.da.driver.ligado', { via })];
    let problem = false;
    // 1.1.1.1 e 8.8.8.8 bloqueados (rede de empresa, firewall) mas um site de verdade abriu: não é "sem internet".
    const webOk = (net.doctor?.checks || []).some((check) => check.id === 'http' && check.level !== 'problema');
    if (remote && !finite(remote.ms) && webOk) return;
    if (remote && !finite(remote.ms)) {
      add(F('rede-sem-internet', 'rede', 'alta', t('cortex.da.driver.semRespostaInternetDuranteTeste'), local && finite(local.ms) ? t('cortex.da.driver.roteadorRespondeuMasNadaPassou') : t('cortex.da.driver.nemRoteadorRespondeuConfiraCabo'), { evidence: ev, action: { how: local && finite(local.ms) ? t('cortex.da.driver.reinicieModemRoteadorTireTomada') : t('cortex.da.driver.confiraWiFiEstaConectado') } }));
      return;
    }
    if (remote && remote.loss >= 2) {
      problem = true;
      const atHome = local && local.loss >= 1;
      add(F('rede-perda', 'rede', remote.loss >= 5 ? 'alta' : 'media', t('cortex.da.driver.perdendoPacotes', { loss: comma(remote.loss, 0) }), atHome ? t('cortex.da.driver.perdasJaAcontecemEntrePc', { via }) : t('cortex.da.driver.ateRoteadorEstaTudoCerto'), { evidence: ev, action: { how: atHome ? localFix : t('cortex.da.driver.reinicieRoteadorContinuarRegistrePerda') } }));
    }
    const swing = remote && finite(remote.p95) && finite(remote.ms) ? remote.p95 - remote.ms : null;
    if (remote && ((finite(remote.jitter) && remote.jitter >= 15) || (finite(swing) && swing >= 40))) {
      problem = true;
      const atHome = local && ((finite(local.jitter) && local.jitter >= 8) || (finite(local.p95) && local.p95 >= (wifi ? 40 : 10)));
      add(F('rede-oscila', 'rede', (remote.jitter || 0) >= 30 || (swing || 0) >= 80 ? 'media' : 'baixa', t('cortex.da.driver.pingOscilandoMs', { best: comma(remote.best ?? remote.ms, 0), p95: comma(remote.p95, 0) }), atHome ? t('cortex.da.driver.variacaoComecaJaCaminhoAte', { via }) : t('cortex.da.driver.caminhoAteRoteadorEstaEstavel'), { evidence: ev, confidence: 'media', action: { how: atHome ? localFix : t('cortex.da.driver.vejaAlguemEstaBaixandoOu') } }));
    }
    if (local && finite(local.ms) && local.ms >= (wifi ? 25 : 8) && !problem) {
      problem = true;
      add(F('rede-roteador-lento', 'rede', 'baixa', t('cortex.da.driver.roteadorDemoraMsResponder', { ms: comma(local.ms, 0) }), wifi ? t('cortex.da.driver.wiFiNormalAbaixo10') : t('cortex.da.driver.caboRoteadorDeveriaResponder1'), { evidence: ev, confidence: 'media', action: { how: localFix } }));
    }
    for (const check of (net.doctor?.checks || []).filter((item) => item.level === 'problema' || item.level === 'aviso')) {
      problem = true;
      const fix = check.fix ? (net.doctor.fixes || []).find((item) => item.id === check.fix) || { id: check.fix } : null;
      add(F(`rede-${check.id}`, 'rede', check.level === 'problema' ? 'media' : 'baixa', check.title, check.detail, { confidence: 'media', action: fix ? { netFix: { id: fix.id, label: fix.label || null, provider: fix.provider || null, admin: Boolean(fix.admin), lastResort: Boolean(fix.lastResort), restart: Boolean(fix.restart) } } : null }));
    }
    if (!problem && remote && finite(remote.ms)) add(F('rede-ok', 'rede', 'ok', t('cortex.da.driver.redeEstavelMsAteInternet', { ms: comma(remote.ms, 0) }), null));
  }

  /* ---------------- Erros que apareceram DURANTE os testes ---------------- */
  function duringFindings(during, add) {
    if (!during) return;
    if (during.whea > 0) add(F('teste-whea', 'processador', 'alta', t('cortex.da.driver.hardwareRegistrouErroDuranteTestes'), t('cortex.da.driver.enquantoNexoColocavaCargaPc'), { evidence: [t('cortex.da.driver.duranteVerificacao', { whea: tp('cortex.da.driver.errosWhea', during.whea) })], action: { how: t('cortex.da.driver.volteOverclockUndervoltPadraoDesligue') } }));
    if (during.tdr > 0) add(F('teste-tdr', 'video', 'alta', t('cortex.da.driver.driverVideoTravouDuranteTeste'), t('cortex.da.driver.placaVideoParouResponderEnquanto'), { evidence: [t('cortex.da.driver.driverDuranteVerificacao', { tdr: tp('cortex.da.driver.travadas', during.tdr) })] }));
    if (during.disk > 0) add(F('teste-disco', 'disco', 'alta', t('cortex.da.driver.discoDeuErroDuranteTeste'), t('cortex.da.driver.windowsRegistrouFalhaLeituraOu'), { evidence: [t('cortex.da.driver.discoDuranteVerificacao', { disk: tp('cortex.da.driver.erros', during.disk) })] }));
  }

  /* ---------------- Causa provável: cruza todas as pistas ---------------- */
  /*
   * Como um técnico pensaria: primeiro o sintoma (tela azul, desligamento, travada do vídeo, engasgo, lentidão, lag),
   * depois cada suspeito ganha pontos pelas pistas que apontam para ele, e o relatório diz a causa mais provável, por que
   * (as pistas) e o próximo passo. Um suspeito só aparece com pista de verdade; empate vira "também pode ser".
   */
  const SUSPECTS = {
    memoria: { area: 'memoria', get what() { return t('cortex.da.driver.memoriaInstavel'); }, fix: 'bios-memoria' },
    video: { area: 'video', get what() { return t('cortex.da.driver.placaVideoOuDriverDela'); }, fix: 'driver' },
    driver: { area: 'windows', get what() { return t('cortex.da.driver.driverProblema'); }, fix: 'drivers' },
    disco: { area: 'disco', get what() { return t('cortex.da.driver.disco'); }, fix: 'disco' },
    processador: { area: 'processador', get what() { return t('cortex.da.driver.processadorTensaoTemperaturaOuDesgaste'); }, fix: 'bios' },
    fonte: { area: 'energia', get what() { return t('cortex.da.driver.fonteEnergiaOuTomada'); }, fix: 'fonte' },
    calor: { area: 'processador', what: 'superaquecimento', fix: 'limpeza' }
  };
  const CAUSE_HOW = {
    get memoria() { return t('cortex.da.driver.biosDesligueXmpExpoOu'); },
    get memoriaPadrao() { return t('cortex.da.driver.memoriaJaEstaVelocidadePadrao'); },
    get video() { return t('cortex.da.driver.reinstaleDriverVideoSiteFabricante'); },
    get driver() { return t('cortex.da.driver.atualizeDriversPlacaMaeChipset'); },
    get disco() { return t('cortex.da.driver.facaCopiaImportaAgoraDepois'); },
    get processador() { return t('cortex.da.driver.atualizeBiosPlacaMaeTraz'); },
    get fonte() { return t('cortex.da.driver.liguePcDiretoTomadaSem'); },
    get calor() { return t('cortex.da.driver.limpePoeiraVentoinhasDissipadorProcessador'); }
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
    const cpuName = Hardware.cpuTitle(cpu, { vendor: false }) || t('cortex.da.driver.esteProcessador');
    if (!profile.virtual) {
      if (has('mem-xmp')) {
        const kit = memory.rated ? t('cortex.da.driver.pentesSaoDe', { rated: memory.rated }) : t('cortex.da.driver.memoriaMaisRapidaEstaRodando');
        P('bios-xmp', 'bios', (cpu.socket === 'AM5' ? t('cortex.da.driver.ligarPerfilExpoMemoria') : t('cortex.da.driver.ligarPerfilXmpMemoria')), (chip ? t('cortex.da.driver.aceitaChipset', { kit, id: chip.id }) : t('cortex.da.driver.aceita', { kit })));
      }
      const gpu = (profile.gpus || []).find((item) => item.discrete && item.rebarCapable);
      if (gpu && !laptop && (has('gpu-rebar') || has('gpu-rebar-arc') || !has('gpu-rebar-ok'))) P('bios-rebar', 'bios', t('cortex.da.driver.conferirResizableBar'), (cpu.apuPcie3 ? t('cortex.da.driver.aceitaBiosFicamAbove4g', { name: gpu.name }) : t('cortex.da.driver.aceitaPlataformaTambemBiosFicam', { name: gpu.name })), { done: has('gpu-rebar-ok') });
      const biosDate = Date.parse(profile.board?.bios?.date || '');
      if (cpu.raptorRisk) P('bios-microcode', 'bios', t('cortex.da.driver.biosMicrocodigo0x12bOuMais'), t('cortex.da.driver.protegeDesgasteTensao', { cpuName }), { done: Number.isFinite(biosDate) && biosDate >= Date.parse('2024-09-01') });
      if (cpu.socket === 'AM5' && has('am5-bios')) P('bios-am5', 'bios', t('cortex.da.driver.atualizarBiosAm5'), t('cortex.da.driver.primeirasVersoesPermitiamTensaoAlta'));
    }
    if (windows) {
      P('lab-cpu', 'laboratorio', t('cortex.da.driver.politicaEnergiaProcessador'), t('cortex.da.driver.eppTurboPisoRespostaPicos', { cpuName }), { knobs: LAB_KNOBS.cpu });
      if (cpu.hybrid) P('lab-hybrid', 'laboratorio', t('cortex.da.driver.nucleosEficiencia'), t('cortex.da.driver.comoNucleosEntramAcaoMuda'), { knobs: LAB_KNOBS.hybrid });
      if (cpu.dualCcdX3d || (cpu.cores || 0) >= 12) P('lab-parking', 'laboratorio', t('cortex.da.driver.estacionamentoNucleos'), `${cpu.dualCcdX3d ? t('cortex.da.driver.x3dDoisBlocosEstacionamentoDecide') : t('cortex.da.driver.muitosNucleosQuantosFicamAcordados')}`, { knobs: LAB_KNOBS.parking });
      if (laptop) P('lab-cooling', 'laboratorio', t('cortex.da.driver.politicaResfriamento'), t('cortex.da.driver.notebookReduzirClockAntesAcelerar'), { knobs: LAB_KNOBS.cooling });
      if (laptop && cpu.vendor === 'AMD') P('lab-amd', 'laboratorio', t('cortex.da.driver.modoEnergiaAmd'), t('cortex.da.driver.notebooksRyzenTemSeletorEnergia'), { knobs: LAB_KNOBS.amd });
      const disks = profile.disks || [];
      if (disks.some((disk) => disk.kind === 'nvme')) P('lab-nvme', 'laboratorio', t('cortex.da.driver.economiaEnergiaSsdNvme'), t('cortex.da.driver.cochiloSsdEconomizaMasPrimeiro'), { knobs: LAB_KNOBS.nvme });
      if (disks.some((disk) => disk.kind === 'ssd')) P('lab-sata', 'laboratorio', t('cortex.da.driver.economiaEnergiaSsdSata'), t('cortex.da.driver.mesmaIdeiaSataGerenciamentoEnergia'), { knobs: LAB_KNOBS.sata });
      if ((profile.gpus || []).some((gpu) => gpu.discrete) || disks.some((disk) => disk.kind === 'nvme')) P('lab-aspm', 'laboratorio', t('cortex.da.driver.economiaPciExpressAspm'), t('cortex.da.driver.algunsPcsLinkAcordandoCausa'), { knobs: LAB_KNOBS.aspm });
      if ((profile.network || []).some((adapter) => adapter.kind === 'wifi' && adapter.up)) P('lab-wifi', 'laboratorio', t('cortex.da.driver.economiaEnergiaWiFi'), t('cortex.da.driver.cochilosAdaptadorSobemPingVariacao'), { knobs: LAB_KNOBS.wifi });
    }
    P('watch-session', 'acompanhar', t('cortex.da.driver.gravarSessaoJogo'), t('cortex.da.driver.mostraLimitaPcJogoVerdade'), { goto: 'sessions' });
    P('watch-again', 'acompanhar', t('cortex.da.driver.repetirEstaAnaliseDepoisCada'), t('cortex.da.driver.nexoComparaEstaMostraMelhorou'));
    return steps;
  }
  Object.assign(ctx, {
    CAUSE_HOW, LAB_KNOBS, SUSPECTS, driverFindings, duringFindings, networkFindings, plan, summarizeDrivers,
    summarizePings
  });
});
