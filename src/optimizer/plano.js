/*
 * Plano: parte de src/optimizer.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['optimizer/plano'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, porIdioma, fmtList, fmtNumber, lowerFirst } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const round1 = (value) => Math.round(value * 10) / 10;
  const median = (list) => {
    const values = list.filter(finite).sort((a, b) => a - b);
    if (!values.length) return null;
    const mid = Math.floor(values.length / 2);
    return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
  };
  const RISK_RANK = { baixo: 1, moderado: 2, alto: 3 };
  const CONSENT_PHRASE = 'ENTENDO O RISCO';

  /** Seções do plano, na ordem em que aparecem (e a estrela da constelação que cada uma acende). */
  const CATEGORIES = [
    { id: 'jogo', get label() { return t('cortex.plano.seuJogo'); }, node: 'gpu', icon: 'i-game' },
    { id: 'rede', get label() { return t('cortex.plano.pingRede'); }, node: 'network', icon: 'i-net' },
    { id: 'energia', get label() { return t('cortex.plano.energiaProcessador'); }, node: 'cpu', icon: 'i-bolt' },
    { id: 'inicio', get label() { return t('cortex.plano.inicioWindows'); }, node: 'windows', icon: 'i-play' },
    { id: 'windows', get label() { return t('cortex.plano.windowsMaisLeve'); }, node: 'windows', icon: 'i-win' },
    { id: 'sistema', get label() { return t('cortex.plano.discoMemoria'); }, node: 'disk', icon: 'i-disk' },
    { id: 'reinicio', get label() { return t('cortex.plano.medirReinicio'); }, node: 'board', icon: 'i-refresh' },
    { id: 'manual', get label() { return t('cortex.plano.soVocePodeFazer'); }, node: 'board', icon: 'i-wrench' }
  ];
  const CATEGORY = new Map(CATEGORIES.map((item) => [item.id, item]));
  const METHOD_LABEL = { get aplicar() { return t('cortex.plano.aplicaAgora'); }, get medir() { return t('cortex.plano.medeAntesManter'); }, get reiniciar() { return t('cortex.plano.valeDepoisReiniciar'); }, get testar() { return t('cortex.plano.testeReinicio'); }, get manual() { return t('cortex.plano.voceFaz'); } };
  const EVIDENCE_LABEL = { get medido() { return t('cortex.plano.efeitoMedido'); }, get varia() { return t('cortex.plano.dependePc'); }, controverso: 'controverso', get mito() { return t('cortex.plano.quaseMito'); } };

  /* ======================================================================================================
   * Início com o Windows: o que pode sair, o que é opcional e o que nunca sai
   * ==================================================================================================== */
  const S = (pattern, verdict, kind, label, why) => ({ pattern, verdict, kind, label, why });
  /* A ordem importa: o primeiro que bater decide. "manter" vem antes para um atualizador de antivírus nunca sair. */
  const STARTUP_KB = porIdioma(() => [
    S(/\bnexo[ -]?device[ -]?care\b/i, 'manter', 'nexo', t('cortex.plano.proprioNexo'), t('cortex.plano.proprioNexoSaiPelosAjustes')),
    S(/securityhealth|windows defender|windows security|msmpeng|\bavast|\bavg\b|avgui|kaspersky|\bavp(ui)?\b|norton|mcafee|\beset\b|egui|bitdefender|bdagent|malwarebytes|mbam|sophos|trend ?micro|webroot|f-secure|comodo|zonealarm|panda (dome|security)|360 ?total|quick ?heal|g ?data|avira/i, 'manter', 'seguranca', t('cortex.plano.seguranca'), t('cortex.plano.protecaoPcNexoNuncaTira')),
    S(/vpn|wireguard|openvpn|tailscale|zerotier|warp\b|cloudflare ?warp|forticlient|globalprotect|anyconnect/i, 'manter', 'vpn', 'VPN', t('cortex.plano.conexaoProtegidaSemElaInicio')),
    S(/1password|bitwarden|keepass|lastpass|dashlane|nordpass|proton ?pass|enpass/i, 'manter', 'senhas', t('cortex.plano.gerenciadorSenhas'), t('cortex.plano.mantemCofreSenhasMao')),
    S(/realtek|rtkaud|ravcpl|rtkngui|rthdvcpl|waves|maxxaudio|nahimic|dolby|\bdts\b|sonic ?studio|conexant|smartaudio|audio ?(manager|console|control)|sound ?blaster|creative|voicemeeter|equalizer ?apo|sonic ?radar|b&o|bang ?& ?olufsen|harman/i, 'manter', 'audio', t('cortex.plano.audio'), t('cortex.plano.semEleSomPodeSair')),
    S(/synaptics|syntp|\belan\b|etdctrl|etdmcu|touchpad|touch ?pad|precision ?touch|wacom|pen ?tablet|hotkey|hot ?key|\batk\b|fn ?key|quickset|keyboard ?(service|manager)|ime\b|ctfmon|lenovo ?(vantage|hotkeys)|myasus|hp ?(hotkey|quick)|dell ?(optimizer|quickset)|acer ?(quick|care)|msi ?(center|dragon)|armoury ?crate/i, 'manter', 'entrada', t('cortex.plano.tecladoTouchpadTeclasNotebook'), t('cortex.plano.teclasFuncaoTouchpadCanetaDependem')),
    S(/bluetooth|bttray|btserver|intel.*(wireless|connectivity)|killer ?(control|network|intelligence)/i, 'manter', 'conexao', t('cortex.plano.bluetoothRede'), t('cortex.plano.fonesControlesPropriaRedeDependem')),
    S(/narrator|magnif|\bnvda\b|jaws|\bosk\b|zoomtext|dragon ?naturally/i, 'manter', 'acessibilidade', t('cortex.plano.acessibilidade'), t('cortex.plano.recursoAcessibilidadeFica')),

    /* Opcionais antes dos "desligar": o Discord, o Teams e o Slack abrem por um Update.exe e não são atualizadores. */
    S(/discord|vesktop|whatsapp|telegram|\bteams\b|msteams|skype|\bzoom\b|slack|signal|messenger|guilded|teamspeak|mumble/i, 'opcional', 'comunicacao', t('cortex.plano.chatChamadas'), t('cortex.plano.semEleInicioVoceSo')),
    S(/onedrive|google ?drive|googledrivefs|dropbox|icloud|mega ?sync|megasync|pcloud|box ?drive|sync ?client/i, 'opcional', 'nuvem', t('cortex.plano.nuvemBackup'), t('cortex.plano.sincronizarAteVoceAbrirNexo')),
    S(/g ?hub|lghub|logi(tech)?|razer|synapse|icue|corsair|steelseries|aura|mystic ?light|nzxt|\bcam\.exe|signalrgb|openrgb|hyperx|wooting|glorious|roccat|cooler ?master|fan ?control|argus ?monitor/i, 'opcional', 'perifericos', t('cortex.plano.perifericosLuzes'), t('cortex.plano.semEleAbertoPerfisMouse')),
    S(/geforce ?experience|nvidia ?(app|share|overlay|broadcast)|radeon ?software|amd ?software|adrenalin|amdrsserv|intel.*(graphics ?command|arc ?control)|igcc/i, 'opcional', 'video', t('cortex.plano.programaPlacaVideo'), t('cortex.plano.driverFuncionaSemElePerde')),
    S(/overwolf|medal|outplayed|\bobs\b|streamlabs|rtss|rivatuner|afterburner|blitz|porofessor|mobalytics|wallpaper ?engine|lively ?wallpaper|rainmeter/i, 'opcional', 'overlay', t('cortex.plano.overlayGravacaoOuPapelParede'), t('cortex.plano.desenhaCimaJogosOuGrava')),
    S(/docker|vmware|virtualbox|\bwsl\b|postman|jetbrains|toolbox|github ?desktop|ollama|lm ?studio/i, 'opcional', 'ferramentas', t('cortex.plano.ferramentaTrabalho'), t('cortex.plano.ferramentaDesenvolvimentoAbraQuandoFor')),

    S(/steam(?!vr)|epic ?games|epicgameslauncher|eadesktop|\bea ?app\b|\borigin\b|ubisoft|\bupc\b|uplay|battle\.net|blizzard|riot ?client|riotclient|gog ?galaxy|galaxyclient|rockstar|amazon ?games|xbox ?app|xboxpcapp|playnite|heroic|hoyoplay|minecraft ?launcher|garena|wegame|itch(\.io)?/i, 'desligar', 'launcher', t('cortex.plano.launcherJogos'), t('cortex.plano.abreSozinhoQuandoVoceAbre')),
    S(/updat(e|er)|\bupd\b|jusched|adobearm|adobe ?gc|adobegcinvoker|acrotray|googleupdate|softwareupdate|apple ?software|ituneshelper|\bagent ?updater|crashpad ?handler/i, 'desligar', 'atualizador', t('cortex.plano.atualizador'), t('cortex.plano.procuraAtualizacoesContaPropriaPrograma')),
    S(/msedge.*(no-startup-window|autolaunch)|microsoftedgeautolaunch|edge ?(auto ?launch|startup ?boost)|chrome.*no-startup-window|brave.*no-startup-window|opera.*(assistant|autoupdate|launcher)|browser ?assistant|operagx ?assistant/i, 'desligar', 'navegador', t('cortex.plano.navegadorAbrindoEscondido'), t('cortex.plano.deixaNavegadorPreCarregadoMemoria')),
    S(/spotify|itunes|deezer|tidal|amazon ?music|youtube ?music/i, 'desligar', 'musica', t('cortex.plano.musica'), t('cortex.plano.abreSegundosQuandoVoceQuiser')),
    S(/cortana|copilot|ccleaner|wise ?care|iobit|advanced ?systemcare|driver ?booster|avast ?cleanup|razer ?cortex|game ?booster|smart ?game ?booster/i, 'desligar', 'utilitario', t('cortex.plano.utilitarioFundo'), t('cortex.plano.ficaRodandoTrasSemSer'))
  ], []);
  /** Os opcionais que saem sozinhos quando pesaram de verdade durante a análise. */
  const AUTO_WHEN_HEAVY = new Set(['comunicacao', 'overlay', 'video', 'ferramentas']);

  const baseName = (value) => String(value || '').split(/[\\/]/).pop().replace(/\.(exe|lnk)$/i, '').toLowerCase();
  function classifyStartup(item) {
    const haystack = [item.name, item.exe, item.description, item.company].filter(Boolean).join(' ');
    for (const rule of STARTUP_KB) if (rule.pattern.test(haystack)) return { verdict: rule.verdict, kind: rule.kind, label: rule.label, why: rule.why };
    if (/microsoft/i.test(item.company || '') && /windows/i.test(item.description || '')) return { verdict: 'manter', kind: 'windows', label: t('cortex.plano.parteWindows'), why: t('cortex.plano.componenteProprioWindows') };
    return { verdict: 'opcional', kind: 'desconhecido', label: t('cortex.plano.outroPrograma'), why: t('cortex.plano.nexoNaoConheceEstePrograma') };
  }

  /** O que esse programa usou durante a observação da análise (para dizer "pesou X%"). */
  function costOf(item, observation) {
    const list = [...(observation?.background || []), ...(observation?.launchers || [])];
    const key = baseName(item.exe || item.name);
    if (!key) return null;
    const found = list.find((program) => baseName(program.name) === key || baseName(program.process) === key);
    if (!found) return null;
    return { cpu: finite(found.cpuAvg) ? found.cpuAvg : null, memMB: finite(found.memBytes) ? Math.round(found.memBytes / 1048576) : null, impact: found.impact || null };
  }
  const heavy = (cost) => Boolean(cost && (cost.impact === 'alto' || cost.impact === 'medio' || (finite(cost.cpu) && cost.cpu >= 2) || (finite(cost.memMB) && cost.memMB >= 500)));
  const costText = (cost) => {
    if (!cost) return '';
    const parts = [finite(cost.cpu) && cost.cpu >= 0.2 ? t('cortex.plano.processador', { value: fmtNumber(round1(cost.cpu)) }) : null, finite(cost.memMB) && cost.memMB >= 50 ? t('cortex.plano.memoria', { value: cost.memMB >= 1024 ? `${fmtNumber(round1(cost.memMB / 1024))} GB` : `${cost.memMB} MB` }) : null].filter(Boolean);
    return parts.length ? t('cortex.plano.duranteAnaliseUsou', { parts: fmtList(parts) }) : '';
  };

  /* ======================================================================================================
   * Plano
   * ==================================================================================================== */
  const sameValues = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** A opção pelo VALOR que ela grava no Windows; o nome dela muda com o idioma. */
  const option = (item, ...values) => item.options.find((entry) => sameValues(entry.values, values)) || null;
  const DIRECTX = { vrr: 'SwapEffectUpgradeEnable=1;VRROptimizeEnable=1;', semVrr: 'SwapEffectUpgradeEnable=1;VRROptimizeEnable=0;', desligadas: 'SwapEffectUpgradeEnable=0;VRROptimizeEnable=0;' };
  const recommended = (item) => item.options.find((entry) => entry.kind === 'recomendado') || null;

  /**
   * Regras do Raio-X que valem para o otimizador: qual opção, quando, em que seção e por quê (citando o PC).
   * `pick(item, ctx)` devolve a opção ou null. Itens "mito" nunca entram; controversos com reinício vão para o teste.
   */
  const SCAN_RULES = [
    { id: 'gamedvr', category: 'windows', pick: recommended, why: (ctx) => (ctx.has('gravacao-fundo') ? t('cortex.plano.analiseViuGravacaoSegundoPlano') : t('cortex.plano.windowsGravaUltimosMinutosJogo')) },
    { id: 'gamemode', category: 'jogo', pick: (item) => (item.currentKind === 'alternativa' ? recommended(item) : null), why: () => t('cortex.plano.modoJogoSeguraAtualizacoesTarefas') },
    { id: 'hags', category: 'jogo', pick: (item, ctx) => (ctx.has('gpu-hags') ? option(item, 2) : null), why: (ctx) => (ctx.gpuName ? t('cortex.plano.aceitaGeracaoQuadrosSoAparece', { gpuName: ctx.gpuName }) : t('cortex.plano.placaVideoAceitaGeracaoQuadros')) },
    { id: 'stickykeys', category: 'jogo', pick: recommended, why: () => t('cortex.plano.apertarShiftCincoVezesMeio') },
    { id: 'directx', category: 'jogo', pick: (item, ctx) => (ctx.win11 && (item.currentKind === 'padrao' || sameValues(item.values, [DIRECTX.desligadas])) ? option(item, ctx.vrr ? DIRECTX.vrr : DIRECTX.semVrr) : null), why: (ctx) => (ctx.vrr ? t('cortex.plano.jogosJanelaTelaCheiaSem') : t('cortex.plano.jogosJanelaTelaCheiaSem2')) },
    { id: 'powerthrottling', category: 'energia', pick: (item, ctx) => (ctx.desktop ? option(item, 1) : null), why: () => t('cortex.plano.numDesktopSegurarProgramasSegundo') },
    { id: 'deliveryopt', category: 'rede', pick: recommended, why: () => t('cortex.plano.semIssoWindowsUsaSua') },
    { id: 'edgebg', category: 'windows', pick: recommended, why: () => t('cortex.plano.edgeContinuaRodandoEscondidoDepois') },
    { id: 'chromebg', category: 'windows', pick: (item) => option(item, 0), why: () => t('cortex.plano.fecharChromePassaFecharVerdade') },
    { id: 'suggestions', category: 'windows', pick: recommended, why: () => t('cortex.plano.dicasSugestoesAppsWindowsInstala') },
    { id: 'consumerfeatures', category: 'windows', pick: recommended, why: () => t('cortex.plano.impedeWindowsInstalarJogosApps') },
    { id: 'feedback', category: 'windows', pick: recommended, why: () => t('cortex.plano.windowsAbrirPedidosAvaliacao') },
    { id: 'websearch', category: 'windows', pick: recommended, why: () => t('cortex.plano.buscaIniciarDeixaConsultarInternet') },
    { id: 'transparency', category: 'windows', pick: (item, ctx) => (ctx.igpuOnly ? option(item, 0) : null), why: (ctx) => (ctx.gpuName ? t('cortex.plano.efeitoVidroPesaVideoIntegrado', { gpuName: ctx.gpuName }) : t('cortex.plano.efeitoVidroPesaNoSeu')) },
    { id: 'visualfx', category: 'windows', pick: (item, ctx) => (ctx.weak ? option(item, 2) : null), why: () => t('cortex.plano.nestePcMaisModestoAnimacoes') },
    { id: 'lastaccess', category: 'sistema', pick: recommended, why: () => t('cortex.plano.cadaArquivoLidoDeixaGerar') },
    // Nunca o contrário: no Windows 11 a compressão de memória roda dentro do SysMain.
    { id: 'sysmain', category: 'sistema', pick: (item, ctx) => (ctx.has('mem-sysmain-desligado') ? option(item, 2) : null), evidence: 'medido', why: () => t('cortex.plano.sysmainComprimeMemoria') },
    { id: 'hibernate', category: 'sistema', pick: (item, ctx) => (ctx.desktop && ctx.has('disco-cheio') ? option(item, 0) : null), why: (ctx) => (ctx.ramText ? t('cortex.plano.discoSistemaEstaQuaseCheio', { ramText: ctx.ramText }) : t('cortex.plano.discoSistemaQuaseCheioSemTamanho')) }
  ];
  /** Controversos que só valem depois de reiniciar: medir com o teste com reinício (ABBA), nunca aplicar no escuro. */
  const REBOOT_RULES = [
    { id: 'sysresp', value: 10 },
    { id: 'netthrottle', value: 0xFFFFFFFF },
    { id: 'timerglobal', value: 1, when: (ctx) => ctx.desktop }, // na bateria, o relógio preciso para todos gasta mais
    { id: 'tcpwait', value: 30 },
    { id: 'svchostsplit', value: 16777216, when: (ctx) => ctx.ramGB >= 16 }
  ];

  function contextOf({ report, scan, game }) {
    const profile = report?.profile || {};
    const findings = report?.findings || [];
    const gpus = profile.gpus || [];
    const discrete = gpus.filter((gpu) => gpu.discrete);
    const laptop = profile.kind === 'laptop' || profile.kind === 'handheld';
    const ramGB = finite(profile.memory?.totalBytes) ? profile.memory.totalBytes / 1073741824 : null;
    const build = Number(profile.os?.build);
    const systemDisk = (profile.disks || []).find((disk) => disk.system) || null;
    return {
      profile, findings, laptop, desktop: !laptop && !profile.virtual, ramGB,
      ramText: ramGB === null ? null : `${Math.round(ramGB)} GB`, // ramGB já é um número de verdade ou nulo
      igpuOnly: !discrete.length && gpus.some((gpu) => gpu.integrated),
      hybridGpu: laptop && discrete.length > 0 && gpus.some((gpu) => gpu.integrated),
      gpuName: (discrete[0] || gpus[0])?.name || null,
      weak: (finite(profile.cpu?.cores) && profile.cpu.cores <= 4) || (finite(ramGB) && ramGB <= 8),
      win11: Number.isFinite(build) ? build >= 22000 : /11/.test(String(profile.os?.name || '')),
      vrr: (profile.displays || []).some((display) => display.vrr === true),
      systemSsd: systemDisk ? ['ssd', 'nvme'].includes(systemDisk.kind) : false,
      has: (id) => findings.some((item) => item.id === id),
      finding: (id) => findings.find((item) => item.id === id) || null,
      scanItems: new Map((scan?.items || []).filter((item) => item.available).map((item) => [item.id, item])),
      game
    };
  }
  const slug = (text) => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'item';
  const POWER_SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';
  const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e';
  const EFFICIENCY_MODE = '961cc777-2547-4f9d-8174-7d86181b8a7a';
  const BEST_PERFORMANCE = 'ded574b5-45a0-4f42-8737-46345c09c238';

  function countsOf(steps) {
    const selected = steps.filter((step) => step.selected);
    return { total: steps.length, selected: selected.length, admin: selected.filter((step) => step.admin).length, reboot: selected.filter((step) => step.method === 'reiniciar').length, manual: steps.filter((step) => step.method === 'manual').length,
      risky: selected.some((step) => (RISK_RANK[step.risk] || 1) >= 2) };
  }

  /**
   * Monta o plano. Entradas (todas opcionais; o que faltar só deixa o plano menor):
   *  report    — relatório da análise profunda (perfil, achados, observação, plano do laboratório);
   *  scan      — leitura do Raio-X (interpret());
   *  startup   — itens do início: { source, name, exe, description, company, enabled, parado (dias sem uso, quando passou dos 14) };
   *  nics      — placas em uso: { guid, name, media: 'ethernet'|'wifi', props: [{ keyword, value, valid: [...] }] };
   *  game      — jogo escolhido: { name, exe (caminho), exeName };
   *  power     — { active: guid, overlayAc: guid };
   *  interrupcoes — [{ device, what: 'msi' | 'nucleos', nome, tipo }], de electron/windows/irq-msix.cjs;
   *  nicTweaks — catálogo da placa de rede (vem do processo principal);
   *  redeSegurou — { vezes, quem } quando um driver de rede segurou o processador em travadas (electron/windows/rede-dpc.cjs);
   *  allowRisk — até onde o modo autônomo vai sozinho ('baixo' | 'moderado' | 'alto').
   */
  function buildPlan({ report = null, scan = null, startup = [], nics = [], game = null, power = null, interrupcoes = [], nicTweaks = [], redeSegurou = null, allowRisk = 'moderado', sensors = true } = {}) {
    const ctx = contextOf({ report, scan, game });
    const steps = [];
    const allowed = (risk) => (RISK_RANK[risk] || 3) <= (RISK_RANK[allowRisk] || 2);
    const add = (step) => {
      const selected = step.selected !== undefined ? step.selected : ['aplicar', 'reiniciar', 'medir'].includes(step.method) && allowed(step.risk || 'baixo') && step.evidence !== 'mito';
      steps.push({ admin: false, reboot: 'nao', evidence: 'varia', risk: 'baixo', ...step, selected: Boolean(selected) && step.method !== 'manual' });
    };

    /* ---------- O jogo ---------- */
    if (game?.exeName) {
      if (ctx.hybridGpu && game.exe) add({ id: 'jogo-gpu', category: 'jogo', kind: 'gpu-pref', method: 'aplicar', title: t('cortex.plano.semprePlacaVideoDedicada', { name: game.name }), why: (ctx.gpuName ? t('cortex.plano.notebookDuasPlacasWindowsVezes', { gpuName: ctx.gpuName, exeName: game.exeName }) : t('cortex.plano.notebookDuasPlacasDedicada', { exeName: game.exeName })), evidence: 'medido', change: { kind: 'gpu-pref', exe: game.exe } });
      add({ id: 'jogo-prioridade', category: 'jogo', kind: 'priority', method: 'aplicar', admin: true, risk: 'moderado', evidence: 'varia', title: t('cortex.plano.prioridadeAltaProcessador', { name: game.name }), why: t('cortex.plano.passaAbrirPrioridadeAltaFrente', { exeName: game.exeName }), change: { kind: 'priority', exe: game.exeName } });
      add({ id: 'jogo-qos', category: 'rede', kind: 'qos', method: 'aplicar', admin: true, evidence: 'varia', title: t('cortex.plano.pacotesJogoPrioridade', { name: game.name }), why: t('cortex.plano.marcaTrafegoComoTempoReal', { exeName: game.exeName }), change: { kind: 'qos', exe: game.exeName } });
    }

    /* ---------- Rede ---------- */
    for (const nic of nics) {
      for (const tweak of nicTweaks) {
        if (tweak.media !== nic.media || (tweak.medida === 'oferece' && !redeSegurou)) continue;
        const prop = (nic.props || []).find((item) => item.keyword === tweak.keyword);
        if (!prop || prop.value === null || prop.value === undefined) continue;
        const current = String(prop.value);
        if (current === tweak.target) continue;
        if (tweak.from && !tweak.from.includes(current)) continue;
        if (Array.isArray(prop.valid) && prop.valid.length && !prop.valid.map(String).includes(tweak.target)) continue;
        add({ id: `rede-${nic.guid.slice(1, 9)}-${tweak.keyword.replace(/\W/g, '').toLowerCase()}`, category: 'rede', kind: 'nic', placa: nic.name, method: 'aplicar', admin: true, risk: tweak.risk, evidence: tweak.evidence, ...(tweak.medida ? { selected: Boolean(redeSegurou) } : {}),
          title: `${nic.media === 'wifi' ? 'Wi-Fi' : t('cortex.plano.redeCabeada')}: ${tweak.label}`, why: [tweak.why, tweak.medida && redeSegurou && t('cortex.plano.redeSegurou', redeSegurou), t('cortex.plano.placa', { name: nic.name })].filter(Boolean).join(' '), from: prop.display || current, to: tweak.target === '0' ? t('cortex.plano.desligado') : t('cortex.plano.ligado'),
          change: { kind: 'nic', guid: nic.guid, keyword: tweak.keyword } });
      }
    }
    const lan = ctx.finding('rede-100');
    if (lan) add({ id: 'manual-cabo', category: 'manual', kind: 'manual', method: 'manual', title: lan.title, why: t('cortex.plano.troqueCaboCat5eOu') });
    if (ctx.has('wifi-24')) add({ id: 'manual-5ghz', category: 'manual', kind: 'manual', method: 'manual', title: t('cortex.plano.conectarWiFi5Ghz'), why: t('cortex.plano.suaPlacaAceita5Ghz') });

    /* ---------- Energia ---------- */
    if (power?.active === POWER_SAVER) add({ id: 'energia-plano', category: 'energia', kind: 'power-plan', method: 'aplicar', title: t('cortex.plano.sairPlanoEconomiaEnergia'), why: t('cortex.plano.planoEconomiaLimitaVelocidadeProcessador'), evidence: 'medido', change: { kind: 'power-plan', guid: BALANCED } });
    if (ctx.laptop && power?.overlayAc === EFFICIENCY_MODE) add({ id: 'energia-modo', category: 'energia', kind: 'power-mode', method: 'aplicar', title: t('cortex.plano.modoEnergiaMelhorDesempenhoTomada'), why: t('cortex.plano.tomadaModoEficienciaSeguraProcessador'), evidence: 'medido', change: { kind: 'power-mode', guid: BEST_PERFORMANCE } });
    const labSteps = (report?.plan || []).filter((step) => step.kind === 'laboratorio' && Array.isArray(step.knobs));
    const knobs = [...new Set(labSteps.flatMap((step) => step.knobs))];
    if (knobs.length) {
      add({ id: 'energia-laboratorio', category: 'energia', kind: 'lab', method: 'medir', risk: 'moderado', evidence: 'medido', selected: sensors && allowed('moderado'),
        title: tp('cortex.plano.laboratorioAjustesEnergia', knobs.length), why: [t('cortex.plano.cadaAjusteLigadoDesligadoPares', { labSteps: labSteps.map((step) => step.title).slice(0, 4).join(', ') }), sensors ? '' : t('cortex.plano.precisaLeituraTemperaturaProcessadorHardware')].filter(Boolean).join(' '),
        blocked: sensors ? null : 'sem-temperatura', change: { kind: 'lab', knobs } });
    }

    /* ---------- Início com o Windows ---------- */
    for (const item of startup) {
      if (!item.enabled) continue;
      const info = classifyStartup(item);
      if (info.verdict === 'manter') continue;
      const cost = costOf(item, report?.observation);
      const select = info.verdict === 'desligar' || finite(item.parado) || (AUTO_WHEN_HEAVY.has(info.kind) && heavy(cost));
      const name = item.description && item.description.length <= 60 ? item.description : item.name;
      add({ id: `inicio-${slug(item.source + '-' + item.name)}`, category: 'inicio', kind: 'startup', method: 'aplicar', admin: Boolean(item.elevated), evidence: info.verdict === 'desligar' ? 'medido' : 'varia', group: info.kind,
        title: t('cortex.plano.tirarInicio', { name }), why: [info.why, finite(item.parado) ? t('cortex.plano.paradoHaDias', { dias: item.parado }) : '', costText(cost)].filter(Boolean).join(' '), tag: info.label, cost, selected: select, match: baseName(item.exe || item.name), verdict: info.verdict,
        change: { kind: 'startup', source: item.source, name: item.name } });
    }
    const behind = (report?.observation?.background || []).filter((program) => (program.impact === 'alto' || program.impact === 'medio') && program.tip);
    for (const program of behind.slice(0, 4)) {
      add({ id: `manual-fundo-${slug(program.name)}`, category: 'manual', kind: 'manual', method: 'manual', title: t('cortex.plano.ajusteDentroPrograma', { label: program.label || program.name }), why: program.tip, goto: program.settings || null });
    }

    /* ---------- Raio-X ---------- */
    for (const rule of SCAN_RULES) {
      const item = ctx.scanItems.get(rule.id);
      if (!item) continue;
      const target = rule.pick(item, ctx);
      if (!target || sameValues(target.values, item.values) || item.evidence === 'mito') continue;
      add({ id: `raiox-${rule.id}`, category: rule.category, kind: 'scan', method: item.reboot === 'reiniciar' ? 'reiniciar' : 'aplicar', admin: item.admin, risk: item.risk, evidence: rule.evidence || item.evidence, reboot: item.reboot,
        title: item.label, why: rule.why(ctx), from: item.current, to: target.label, change: { kind: 'scan', id: item.id, values: target.values } });
    }
    const rebootChanges = [];
    for (const rule of REBOOT_RULES) {
      const item = ctx.scanItems.get(rule.id);
      if (!item || (rule.when && !rule.when(ctx))) continue;
      const target = option(item, rule.value);
      if (!target || sameValues(target.values, item.values)) continue;
      rebootChanges.push({ id: item.id, label: item.label, beforeLabel: item.current, afterLabel: target.label, before: item.values, after: target.values, reboot: item.reboot, admin: item.admin });
    }
    if (rebootChanges.length) add({ id: 'reinicio-teste', category: 'reinicio', kind: 'reboot-test', method: 'testar', risk: 'moderado', evidence: 'controverso', selected: false,
      title: tp('cortex.plano.ajustesControversos', rebootChanges.length), why: t('cortex.plano.cadaSoValeDepoisReiniciar', { rebootChanges: rebootChanges.map((change) => change.label).join('; ') }),
      change: { kind: 'reboot-test', changes: rebootChanges } });

    /* ---------- Como a placa chama o processador: nunca vem marcado, e a medição de depois do reinício decide ---------- */
    for (const { device, what, nome, tipo } of interrupcoes) {
      if (what === 'nucleos' && !ctx.desktop) continue;
      add({ id: `irq-${what}-${slug(device.slice(device.lastIndexOf('\\') + 1))}`, category: tipo === 'rede' ? 'rede' : 'jogo', kind: 'irq', method: 'reiniciar', admin: true, reboot: 'reiniciar', risk: 'moderado', evidence: 'varia', selected: false,
        title: t(what === 'msi' ? 'cortex.plano.placaPorMensagem' : 'cortex.plano.placaForaDoPrimeiroNucleo', { nome }), why: `${t(what === 'msi' ? 'cortex.plano.placaPorMensagemPorque' : 'cortex.plano.placaNucleosPorque')} ${t('cortex.plano.placaVoltaSozinha')}`,
        change: { kind: 'irq', device, what } });
    }

    /* ---------- Disco e memória ---------- */
    if (ctx.has('mem-sem-paginacao')) add({ id: 'sistema-paginacao', category: 'sistema', kind: 'pagefile', method: 'reiniciar', admin: true, reboot: 'reiniciar', evidence: 'medido', title: t('cortex.plano.religarArquivoPaginacaoTamanhoAutomatico'), why: t('cortex.plano.semEleQuandoMemoriaEnche'), change: { kind: 'pagefile', auto: true } });
    if (ctx.has('mem-sem-compressao')) add({ id: 'sistema-compressao', category: 'sistema', kind: 'compressao', method: 'aplicar', admin: true, evidence: 'medido', title: t('cortex.plano.religarCompressao'), why: t('cortex.plano.semCompressaoUsaDisco'), change: { kind: 'compressao', ligada: true } });
    const full = ctx.finding('disco-cheio');
    if (full) add({ id: 'manual-disco', category: 'manual', kind: 'manual', method: 'manual', title: full.title, why: t('cortex.plano.manutencaoLimpezaSeguraLiberarTemporarios'), goto: 'maintenance' });

    /* ---------- O que só a pessoa faz ---------- */
    for (const step of (report?.plan || []).filter((item) => item.kind === 'bios' && !item.done)) add({ id: `manual-${step.id}`, category: 'manual', kind: 'manual', method: 'manual', title: t('cortex.plano.bios', { title: lowerFirst(step.title) }), why: step.why });
    if (ctx.has('tela-placa-mae')) add({ id: 'manual-monitor', category: 'manual', kind: 'manual', method: 'manual', title: t('cortex.plano.ligarMonitorPlacaVideo'), why: ctx.finding('tela-placa-mae').detail || t('cortex.plano.caboMonitorEstaSaidaPlaca') });
    if (ctx.has('reinicio-pendente')) add({ id: 'manual-reiniciar', category: 'manual', kind: 'manual', method: 'manual', title: t('cortex.plano.reiniciarPc'), why: t('cortex.plano.atualizacaoEstaEsperandoReinicioTerminar') });

    const order = new Map(CATEGORIES.map((item, index) => [item.id, index]));
    steps.sort((a, b) => order.get(a.category) - order.get(b.category));
    return { steps, categories: CATEGORIES.filter((item) => steps.some((step) => step.category === item.id)), counts: countsOf(steps), game: game ? { name: game.name, exeName: game.exeName } : null };
  }
  Object.assign(ctx, {
    BALANCED, BEST_PERFORMANCE, CATEGORIES, CATEGORY, CONSENT_PHRASE, EFFICIENCY_MODE, EVIDENCE_LABEL,
    METHOD_LABEL, POWER_SAVER, RISK_RANK, STARTUP_KB, buildPlan, classifyStartup, costOf, countsOf, finite, median,
    round1
  });
});
