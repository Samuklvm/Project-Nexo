/*
 * Etapas e nós da constelação: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/etapas'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, porIdioma, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const round = (value, digits = 0) => { const f = 10 ** digits; return Math.round(value * f) / f; };
  const comma = (value, digits = 0) => fmtNumber(round(value, digits), { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
  const avg = (list) => { const values = list.filter(finite); return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null; };
  const max = (list) => { const values = list.filter(finite); return values.length ? Math.max(...values) : null; };
  const min = (list) => { const values = list.filter(finite); return values.length ? Math.min(...values) : null; };
  const MB = 1024 * 1024;
  const DAY = 24 * 3600 * 1000;
  const mbText = (bytes) => (bytes >= 1024 * MB ? `${comma(bytes / (1024 * MB), 1)} GB` : `${Math.round(bytes / MB)} MB`);
  const rateText = (bytes) => `${bytes >= 10 * MB ? Math.round(bytes / MB) : comma(bytes / MB, 1)} MB/s`;

  /* ======================================================================================================
   * Etapas e nós da constelação
   * ==================================================================================================== */
  const NODES = [
    { id: 'cpu', get label() { return t('cortex.da.etapas.processador'); } }, { id: 'board', get label() { return t('cortex.da.etapas.placaMae'); } }, { id: 'memory', get label() { return t('cortex.da.etapas.memoria'); } }, { id: 'gpu', get label() { return t('cortex.da.etapas.video'); } },
    { id: 'disk', get label() { return t('cortex.da.etapas.disco'); } }, { id: 'network', get label() { return t('cortex.da.etapas.rede'); } }, { id: 'windows', get label() { return t('cortex.da.etapas.windows'); } }
  ];
  /*
   * Verificação completa: dez etapas, no mínimo 10 minutos. Cada etapa examina de verdade (não é só espera): a memória
   * passa por um teste de estabilidade, a placa de vídeo e o processador ficam sob carga, o disco grava e mede, a rede
   * é medida por um minuto e, no fim, as pistas de todas as etapas são cruzadas para achar a causa provável.
   */
  const STAGES = [
    { id: 'parts', get label() { return t('cortex.da.etapas.conhecendoPecas'); }, nodes: ['board', 'cpu'], minMs: 15000 },
    { id: 'memory', get label() { return t('cortex.da.etapas.memoria'); }, nodes: ['memory'], minMs: 120000 },
    { id: 'video', get label() { return t('cortex.da.etapas.videoTela'); }, nodes: ['gpu'], minMs: 60000 },
    { id: 'disk', get label() { return t('cortex.da.etapas.disco'); }, nodes: ['disk'], minMs: 45000 },
    { id: 'drivers', get label() { return t('cortex.da.etapas.drivers'); }, nodes: ['board'], minMs: 25000 },
    { id: 'windows', get label() { return t('cortex.da.etapas.windows'); }, nodes: ['windows'], minMs: 35000 },
    { id: 'network', get label() { return t('cortex.da.etapas.rede'); }, nodes: ['network'], minMs: 60000 },
    { id: 'behind', get label() { return t('cortex.da.etapas.rodaTras'); }, nodes: [], minMs: 120000 },
    { id: 'load', get label() { return t('cortex.da.etapas.testeCarga'); }, nodes: ['cpu'], minMs: 105000 },
    { id: 'cross', get label() { return t('cortex.da.etapas.juntandoPistas'); }, nodes: [], minMs: 15000 }
  ];
  const MIN_TOTAL_MS = 600000;

  /* ======================================================================================================
   * Quem é quem: próprio Nexo, jogo, launcher, anticheat, sistema ou programa de fundo
   * ==================================================================================================== */
  const base = (name) => String(name || '').replace(/\.exe$/i, '').trim();
  const LAUNCHERS = /^(steam|steamwebhelper|steamservice|steamerrorreporter|gameoverlayui|epicgameslauncher|epicwebhelper|epiconlineservices\w*|eosoverlayrenderer-win\d+-shipping|riotclientservices|riotclientux|riotclientuxrender|riotclientcrashhandler|leagueclient|leagueclientux|leagueclientuxrender|battle\.net|battle\.net helper|blizzard battle\.net|eadesktop|eabackgroundservice|eaconnect_microsoft|eacefsubprocess|ealocalhostsvc|origin|originwebhelperservice|upc|ubisoftconnect|uplaywebcore|ubisoftgamelauncher|uplayservice|galaxyclient|galaxyclient helper|galaxycommunication|xboxpcapp|xboxpcappft|xboxapp|gamingservices|gamingservicesnet|robloxplayerlauncher|minecraftlauncher|rockstarservice|socialclubhelper|launcherpatcher|amazongamesui|amazon games ui|itch|heroic|lutris|playnite\.desktopapp|playnite\.fullscreenapp|hoyoplay|hyp|wegame|garena|crossfire|ggpo)$/i;
  const ANTICHEAT = /^(easyanticheat|easyanticheat_eos|easyanticheat_launcher|beservice|beservice_x64|bedaisy|vgc|vgtray|faceit|faceitclient|faceitservice|esportal|gameguard|gamemon|gamemon64|xigncode|xxd-0\.xem|ace-tray|sguard64|sguardsvc64|nprotect|ricochet\w*|atvi-randgrid_sr)$/i;
  const KNOWN_GAMES = /^(robloxplayerbeta|minecraft\.windows|valorant-win64-shipping|fortniteclient-win64-shipping|cs2|csgo|dota2|r5apex|r5apex_dx12|league of legends|gta5|gta5_enhanced|playgtav|rdr2|eldenring|overwatch|destiny2|cod|blackops6|blackopscoldwar|modernwarfare|bf2042|bf6|battlefield6|rocketleague|tslgame|deadbydaylight-win64-shipping|genshinimpact|zenlesszonezero|starrail|client-win64-shipping|marvel-win64-shipping|rainbowsix|rainbowsix_vulkan|fc2[4-9]|witcher3|cyberpunk2077|hogwartslegacy|palworld-win64-shipping|terraria|stardew valley|among us|brawlhalla|warframe\.x64|pathofexile\w*|escapefromtarkov|rustclient|arma3_x64|dayz_x64|discovery|helldivers2|bg3|bg3_dx11|osu!|deltaforce\w*|naraka\w*|thefinals|wow|wowclassic|diablo iv|hearthstone|sc2_x64|minecraft|javaw|ryujinx|rpcs3|pcsx2\w*|dolphin|cemu|retroarch|xenia\w*|ppssppwindows64|duckstation\w*|eden|citron|vita3k|shadps4)$/i;
  const SHIPPING = /-win(64|32)-shipping$/i;
  // Nome de gente para launchers e jogos conhecidos (processos do mesmo launcher viram um só: "Steam").
  const FRIENDLY = porIdioma(() => [
    [/^(steam|steamwebhelper|steamservice|steamerrorreporter|gameoverlayui)$/i, 'Steam'], [/^(epicgameslauncher|epicwebhelper|epiconlineservices\w*|eosoverlayrenderer-win\d+-shipping)$/i, 'Epic Games'],
    [/^riotclient\w*$/i, 'Riot Client'], [/^leagueclient\w*$/i, t('cortex.da.etapas.clienteLeagueOfLegends')], [/^(battle\.net|battle\.net helper|blizzard battle\.net|agent)$/i, 'Battle.net'],
    [/^(eadesktop|eabackgroundservice|eaconnect_microsoft|eacefsubprocess|ealocalhostsvc|origin|originwebhelperservice)$/i, 'EA app'], [/^(upc|ubisoftconnect|uplaywebcore|ubisoftgamelauncher|uplayservice)$/i, 'Ubisoft Connect'],
    [/^galaxy\w*/i, 'GOG Galaxy'], [/^(xboxpcapp|xboxpcappft|xboxapp|gamingservices|gamingservicesnet)$/i, 'Xbox'], [/^(rockstarservice|socialclubhelper|launcherpatcher)$/i, 'Rockstar Games Launcher'],
    [/^(easyanticheat\w*)$/i, 'Easy Anti-Cheat'], [/^(beservice\w*|bedaisy)$/i, 'BattlEye'], [/^(vgc|vgtray)$/i, 'Vanguard (anticheat)'], [/^faceit\w*$/i, 'FACEIT'],
    [/^robloxplayerbeta$/i, 'Roblox'], [/^valorant-win64-shipping$/i, 'VALORANT'], [/^fortniteclient-win64-shipping$/i, 'Fortnite'], [/^cs2$/i, 'Counter-Strike 2'], [/^csgo$/i, 'CS:GO'],
    [/^dota2$/i, 'Dota 2'], [/^r5apex(_dx12)?$/i, 'Apex Legends'], [/^league of legends$/i, 'League of Legends'], [/^(gta5|gta5_enhanced|playgtav)$/i, 'GTA V'], [/^rdr2$/i, 'Red Dead Redemption 2'],
    [/^minecraft\.windows$/i, 'Minecraft'], [/^eldenring$/i, 'Elden Ring'], [/^overwatch$/i, 'Overwatch 2'], [/^rocketleague$/i, 'Rocket League'], [/^tslgame$/i, 'PUBG'],
    [/^genshinimpact$/i, 'Genshin Impact'], [/^zenlesszonezero$/i, 'Zenless Zone Zero'], [/^starrail$/i, 'Honkai: Star Rail'], [/^marvel-win64-shipping$/i, 'Marvel Rivals'], [/^rainbowsix(_vulkan)?$/i, 'Rainbow Six Siege'],
    [/^cyberpunk2077$/i, 'Cyberpunk 2077'], [/^palworld-win64-shipping$/i, 'Palworld'], [/^deadbydaylight-win64-shipping$/i, 'Dead by Daylight'], [/^escapefromtarkov$/i, 'Escape from Tarkov'], [/^rustclient$/i, 'Rust'], [/^bg3(_dx11)?$/i, "Baldur's Gate 3"], [/^helldivers2$/i, 'Helldivers 2']
  ], []);
  const friendly = (name) => (FRIENDLY.find(([pattern]) => pattern.test(name)) || [null, name])[1];
  const SYSTEM = /^(idle|system|registry|memory compression|secure system|smss|csrss|wininit|winlogon|services|lsass|lsaiso|fontdrvhost|sihost|ctfmon|taskhostw|dllhost|conhost|runtimebroker|applicationframehost|textinputhost|startmenuexperiencehost|shellexperiencehost|shellhost|searchhost|searchapp|lockapp|dwm|explorer|audiodg|spoolsv|wudfhost|smartscreen|securityhealthservice|securityhealthsystray|systemsettings|backgroundtaskhost|useroobebroker|wmiprvse|wmiapsrv|unsecapp|dashost|ngciso|wlanext|igfxem|igfxcui|igfxhk|igfxtray|nvdisplay\.container|amdfendrsr|atiesrxx|atieclxx|rtkauduservice64|smss|vmmemcmzygote|aggregatorhost|crossdeviceresume|widgetservice|phoneexperiencehost|gamebarpresencewriter|msedgewebview2_host|mpdefendercoreservice_host)$/i;
  // Do sistema, mas que às vezes é o problema: só entram como culpados acima do próprio limite.
  const SYSTEM_WATCH = { dwm: { cpu: 10, gpu: 20, get label() { return t('cortex.da.etapas.compositorWindowsDwm'); }, get tip() { return t('cortex.da.etapas.dwmDesenhaJanelasMuitoUso'); } },
    explorer: { cpu: 8, get label() { return t('cortex.da.etapas.exploradorArquivos'); }, get tip() { return t('cortex.da.etapas.exploradorAltoConstanteCostumaSer'); } },
    audiodg: { cpu: 3, get label() { return t('cortex.da.etapas.audioWindowsAudiodg'); }, get tip() { return t('cortex.da.etapas.efeitosSomEqualizadoresSomEspacial'); } },
    wmiprvse: { cpu: 12, get label() { return t('cortex.da.etapas.servicoWmiConsultasSistema'); }, get tip() { return t('cortex.da.etapas.algumProgramaEstaConsultandoSistema'); } } };

  const K = (re, kind, label, tip, extra = {}) => ({ re, kind, label, tip, ...extra });
  const BACKGROUND = porIdioma(() => [
    K(/^(msmpeng|mpdefendercoreservice|nissrv|mssense|mpcmdrun|securityhealthhost)$/i, 'antivirus', 'Microsoft Defender', t('cortex.da.etapas.protecaoWindowsNexoNaoMexe'), { protect: true }),
    K(/^(avp|avpui|avastsvc|avastui|avgsvc|avgui|bdservicehost|bdagent|vsserv|mcshield|mfemms|mfevtps|ekrn|egui|nortonsecurity|ns|nsbu|ccsvchst|sophoshealth|savservice|wrsa|psanhost|sentinelagent|csfalconservice|kavtray|360tray|zhudongfangyu)$/i, 'antivirus', t('cortex.da.etapas.antivirus'), t('cortex.da.etapas.antivirusEstaVerificandoArquivosProtecao'), { protect: true }),
    K(/^(tiworker|trustedinstaller|mousocoreworker|usoclient|wuauclt|musnotification|musnotifyicon|setuphost|windows10upgraderapp|sihclient|wuaucltcore|wusa)$/i, 'atualizacao', 'Windows Update', t('cortex.da.etapas.windowsEstaBaixandoOuInstalando'), { settings: 'windowsupdate' }),
    K(/^(searchindexer|searchprotocolhost|searchfilterhost)$/i, 'indexacao', t('cortex.da.etapas.indexacaoPesquisaWindows'), t('cortex.da.etapas.windowsEstaCatalogandoArquivosBusca')),
    K(/^(compattelrunner|devicecensus|dismhost|wsqmcons|disksnapshot|defrag|cleanmgr|tieringengineservice|sdiagnhost|msiexec|wermgr|werfault|taskeng|sppsvc|fontcache)$/i, 'manutencao', t('cortex.da.etapas.manutencaoWindows'), t('cortex.da.etapas.tarefaManutencaoOuDiagnosticoWindows')),
    K(/^(onedrive|onedrive\.sync\.service|dropbox|googledrivefs|icloudservices|iclouddrive|megasync|pcloud|nextcloud|synologydrive\w*|boxsync)$/i, 'nuvem', t('cortex.da.etapas.sincronizacaoNuvem'), t('cortex.da.etapas.enviandoOuBaixandoArquivosPausar')),
    K(/^(chrome|msedge|firefox|opera|opera_gx|brave|vivaldi|arc|zen|librewolf|waterfox|yandex|thorium)$/i, 'navegador', t('cortex.da.etapas.navegador'), t('cortex.da.etapas.abasAbertasVideoTransmissaoPaginas')),
    K(/^msedgewebview2$/i, 'navegador', t('cortex.da.etapas.componenteWebWebview2'), t('cortex.da.etapas.usadoWidgetsTeamsCopilotOutros')),
    K(/^(discord|discordptb|discordcanary|vesktop)$/i, 'comunicacao', 'Discord', t('cortex.da.etapas.overlayAceleracaoHardwareDiscordUsam')),
    K(/^(teams|ms-teams|zoom|slack|skype|whatsapp|whatsapp\.root|telegram|signal)$/i, 'comunicacao', t('cortex.da.etapas.chatOuChamada'), t('cortex.da.etapas.appsChamadaChatFicamAtivos')),
    K(/^(nvidia share|nvsphelper64|nvoawrappercache|nvidia overlay|nvidia app|nvidia web helper|nvcontainer)$/i, 'gravacao', t('cortex.da.etapas.overlayGravacaoNvidia'), t('cortex.da.etapas.replayInstantaneoLigadoPlacaGrava')),
    K(/^(radeonsoftware|amdrsserv|amdrssrcext|amdow|cncmd|amddvr)$/i, 'gravacao', t('cortex.da.etapas.amdSoftwareGravacaoOverlay'), t('cortex.da.etapas.gravacaoInstantaneaGravaTempoTodo')),
    K(/^(gamebar|gamebarftserver|broadcastdvr|xboxgamebarwidgets|bcastdvruserservice\w*)$/i, 'gravacao', t('cortex.da.etapas.barraJogoXboxCapturas'), t('cortex.da.etapas.gravacaoSegundoPlanoGravaTempo'), { settings: 'captures' }),
    K(/^(obs64|obs32|obs|streamlabs obs|streamlabs|xsplit\.core|xsplit|twitchstudio)$/i, 'gravacao', t('cortex.da.etapas.programaGravacaoOuTransmissao'), t('cortex.da.etapas.gravarOuTransmitirUsaCodificador')),
    K(/^(overwolf|overwolfbrowser|overwolfhelper|overwolfhelper64|medal|medalencoder|outplayed|blitz|porofessor|mobalytics|insights capture)$/i, 'overlay', t('cortex.da.etapas.overlayJogos'), t('cortex.da.etapas.overlaysTerceirosDesenhamCimaJogo')),
    K(/^(rtss|rtsshooksloader64|msiafterburner|encoderserver)$/i, 'overlay', 'RivaTuner / Afterburner', t('cortex.da.etapas.utilLimitarFpsVerEstatisticas')),
    K(/^(icue|corsair\.service|corsairgamingaudiocfgservice64|lightingservice|auraservice|aurawallpaperservice|armourycrate\w*|armourysocketserver|asusoptimization|asuscertservice|rogliveservice|nzxt cam|cam_helper|signalrgb\w*|razer synapse\w*|razercentralservice|rzsdkservice|razerappengine|lghub|lghub_agent|lghub_updater|lghub_system_tray|steelseriesgg|steelseriesengine|msi\.centralserver|msi_center|mysticlight\w*|ledkeeper2|gcc|rgbfusion\w*|openrgb|aac\w*hal\w*|aacambientlighting\w*|hyperxngenuity|ngenuity|wallpaperservice32|fancontrol|thermaltake\w*|tt rgb plus|coolermaster\w*|masterplus\w*)$/i, 'rgb', t('cortex.da.etapas.softwareRgbPerifericos'), t('cortex.da.etapas.programasRgbPerifericosConsultamPlaca')),
    K(/^(nahimicsvc32|nahimicsvc64|nahimicservice|nhnotifsys|nahimic3|a-volute\w*|wavessvc64|wavessyssvc64|maxxaudio\w*|dtsapo\w*|sonicstudio\w*|sonicradar\w*|dolbydax\w*)$/i, 'audio', t('cortex.da.etapas.softwareAudioFabricante'), t('cortex.da.etapas.nahimicWavesAfinsAplicamEfeitos')),
    K(/^(wallpaper32|wallpaper64|webwallpaper32|livelywpf|lively|wallpaperengine|ui32)$/i, 'papel-de-parede', t('cortex.da.etapas.papelParedeAnimado'), t('cortex.da.etapas.papelParedeAnimadoUsaPlaca')),
    K(/^(vmmem|vmmemwsl|vmwp|vmcompute|com\.docker\.backend|docker desktop|com\.docker\.service|virtualboxvm|vboxsvc|vmware-vmx|vmware-authd|qemu-system-x86_64|wslservice)$/i, 'virtualizacao', t('cortex.da.etapas.maquinaVirtualWslOuDocker'), t('cortex.da.etapas.maquinaVirtualWslDockerOu')),
    K(/^(lenovovantageservice|lenovo\.modern\.imcontroller|supportassist\w*|dellsupportassist\w*|hpsupportassistant|hptouchpointanalyticsclient|hpanalytics\w*|acerquickaccess|dragoncenter|msi_dragon_center|omen\w*|alienware\w*|samsungmagician|myasus|asussystemanalysis|asus_framework|asusswitch|acerservice)$/i, 'fabricante', t('cortex.da.etapas.utilitarioFabricante'), t('cortex.da.etapas.utilitariosFabricanteProcuramAtualizacoesColetam'), { goto: 'maintenance' }),
    K(/^(killernetworkservice|killeranalyticsservice|killer\w*|rivet\w*|smartbytenetworkservice\w*|smartbyte\w*|cfosspeed\w*|exitlag|noping|wtfast)$/i, 'rede', t('cortex.da.etapas.gerenciadorRede'), t('cortex.da.etapas.gerenciadoresRedeKillerSmartbyteCfosspeed')),
    K(/^(adobearm|adobeupdateservice|adobe desktop service|creative cloud|ccxprocess|cclibrary|coresync|googleupdate|microsoftedgeupdate|officeclicktorun|jusched|jucheck|ccleaner\w*|bravecrashhandler\w*|operaautoupdate|update|updater)$/i, 'atualizador', t('cortex.da.etapas.atualizadorPrograma'), t('cortex.da.etapas.atualizadoresAutomaticosBaixamInstalamSegundo'), { goto: 'maintenance' }),
    K(/^(utorrent|bittorrent|qbittorrent|transmission-qt|deluge|tixati|frostwire|vuze|idman|jdownloader\w*|motrix)$/i, 'download', t('cortex.da.etapas.downloadOuTorrent'), t('cortex.da.etapas.downloadsTorrentsOcupamDiscoInternet')),
    K(/^(xmrig|nicehash\w*|nbminer|t-rex|lolminer|phoenixminer|gminer|teamredminer|ethminer|minerd|cpuminer\w*)$/i, 'mineracao', t('cortex.da.etapas.mineracaoCriptomoeda'), t('cortex.da.etapas.programaMineracaoEstaUsandoPc')),
    K(/^(spotify|itunes|applemusic|deezer|tidal|vlc|mpc-hc64|potplayermini64|mpv)$/i, 'midia', t('cortex.da.etapas.musicaOuVideo'), t('cortex.da.etapas.tocarMusicaPesaPoucoVideo')),
    K(/^(code|devenv|idea64|pycharm64|webstorm64|rider64|clion64|studio64|node|java|python|pythonw|dotnet|msbuild|cargo|rustc|gradle\w*)$/i, 'desenvolvimento', t('cortex.da.etapas.ferramentaDesenvolvimento'), t('cortex.da.etapas.ferramentasProgramacaoCompilacaoPodemContinuar'))
  ], []);
  // Serviços dentro de svchost: o nome do serviço diz quem é (o processo sozinho não diz nada).
  const SERVICES = porIdioma(() => [
    [/^(wuauserv|usosvc|waasmedicsvc|bits|trustedinstaller)$/i, 'atualizacao', 'Windows Update', t('cortex.da.etapas.windowsEstaBaixandoOuInstalando2')],
    [/^dosvc$/i, 'atualizacao', t('cortex.da.etapas.otimizacaoEntrega'), t('cortex.da.etapas.otimizacaoEntregaTambemEnviaAtualizacoes')],
    [/^sysmain$/i, 'manutencao', t('cortex.da.etapas.sysmainPreCarregamento'), t('cortex.da.etapas.preCarregaProgramasMemoriaNum')],
    [/^diagtrack$/i, 'manutencao', t('cortex.da.etapas.telemetriaWindows'), t('cortex.da.etapas.coletaDiagnosticoWindowsNormalmenteLeve')],
    [/^(wsearch)$/i, 'indexacao', t('cortex.da.etapas.indexacaoPesquisaWindows'), t('cortex.da.etapas.windowsEstaCatalogandoArquivosBusca2')],
    [/^(xblauthmanager|xboxnetapisvc|xblgamesave|gamingservices)$/i, 'launcher', t('cortex.da.etapas.servicosXbox'), null]
  ], []);

  /**
   * Papel de um processo. `info` = { pid, name, path, window }; `ctx` = { selfPids: Set, probePid, services: Map,
   * match(path) → jogo da biblioteca, gpu3d: % de 3D medido, classify(info) → { isGame } (detecção da sessão) }.
   */
  function classifyProcess(info, ctx = {}) {
    const name = base(info?.name);
    const lower = name.toLowerCase();
    const pid = Number(info?.pid) || 0;
    if ((ctx.selfPids && ctx.selfPids.has(pid)) || pid === ctx.probePid || /^nexo(\b|[ .-])/i.test(name) || /^presentmon/i.test(name)) return { role: 'self', label: t('cortex.da.etapas.nexoEstaAnalise') };
    if (ANTICHEAT.test(name)) return { role: 'anticheat', label: friendly(name) };
    if (LAUNCHERS.test(name) || (lower === 'agent' && /battle\.net/i.test(String(info?.path || '')))) return { role: 'launcher', label: friendly(name) };
    const libraryGame = info?.path && ctx.match ? ctx.match(info.path) : null;
    if (libraryGame && libraryGame.kind !== 'app') return { role: 'game', label: libraryGame.name || name };
    // Programas conhecidos (inclusive "apps" da Steam, como o Wallpaper Engine) não podem virar "o jogo" só por
    // estarem numa pasta de jogos.
    const knownBackground = BACKGROUND.find((entry) => entry.re.test(name));
    const steamApp = libraryGame?.kind === 'app';
    if (KNOWN_GAMES.test(name) || SHIPPING.test(name)) {
      if (lower === 'javaw' || lower === 'minecraft' || lower === 'discovery') { if ((ctx.gpu3d || 0) >= 10 && info?.window) return { role: 'game', label: lower === 'javaw' ? t('cortex.da.etapas.minecraftJavaOuOutroJogo') : friendly(name) }; }
      else return { role: 'game', label: friendly(name) };
    }
    if (ctx.classify && !knownBackground && !steamApp) {
      const verdict = ctx.classify({ name, path: info?.path || null, fullscreen: false });
      if (verdict?.isGame) return { role: 'game', label: name };
    }
    // Sem caminho (anticheat protege) mas com janela e usando a placa em 3D: é o jogo.
    if (!info?.path && info?.window && (ctx.gpu3d || 0) >= 25 && !SYSTEM.test(name) && !knownBackground) return { role: 'game', label: name, guessed: true };
    if (lower === 'svchost') {
      const names = (ctx.services && ctx.services.get(pid)) || [];
      for (const [re, kind, label, tip] of SERVICES) {
        if (names.some((service) => re.test(service))) return kind === 'launcher' ? { role: 'launcher', label } : { role: 'background', kind, label, tip, services: names.slice(0, 6) };
      }
      return { role: 'system', label: names.length ? t('cortex.da.etapas.servicoWindows', { names: names.slice(0, 3).join(', ') }) : t('cortex.da.etapas.servicoWindows2'), services: names.slice(0, 6), svchost: true };
    }
    if (SYSTEM.test(name)) return { role: 'system', label: SYSTEM_WATCH[lower]?.label || name, watch: SYSTEM_WATCH[lower] || null };
    const known = knownBackground;
    if (known) return { role: 'background', kind: known.kind, label: known.label, tip: known.tip, protect: Boolean(known.protect), settings: known.settings || null, goto: known.goto || null, known: true };
    return { role: 'background', kind: 'desconhecido', label: name, tip: null, known: false };
  }
  Object.assign(ctx, {
    BACKGROUND, DAY, MB, MIN_TOTAL_MS, NODES, STAGES, avg, base, classifyProcess, comma, finite, max, mbText, min,
    rateText, round
  });
});
