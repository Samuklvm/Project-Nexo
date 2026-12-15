/*
 * Etapas e nós da constelação: parte de src/deep-analysis.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/etapas'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const round = (value, digits = 0) => { const f = 10 ** digits; return Math.round(value * f) / f; };
  const comma = (value, digits = 0) => round(value, digits).toFixed(digits).replace('.', ',');
  const avg = (list) => { const values = list.filter(finite); return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null; };
  const max = (list) => { const values = list.filter(finite); return values.length ? Math.max(...values) : null; };
  const min = (list) => { const values = list.filter(finite); return values.length ? Math.min(...values) : null; };
  const MB = 1024 * 1024;
  const DAY = 24 * 3600 * 1000;
  const mbText = (bytes) => (bytes >= 1024 * MB ? `${comma(bytes / (1024 * MB), 1)} GB` : `${Math.round(bytes / MB)} MB`);
  const rateText = (bytes) => `${bytes >= 10 * MB ? Math.round(bytes / MB) : comma(bytes / MB, 1)} MB/s`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /* ======================================================================================================
   * Etapas e nós da constelação
   * ==================================================================================================== */
  const NODES = [
    { id: 'cpu', label: 'Processador' }, { id: 'board', label: 'Placa-mãe' }, { id: 'memory', label: 'Memória' }, { id: 'gpu', label: 'Vídeo' },
    { id: 'disk', label: 'Disco' }, { id: 'network', label: 'Rede' }, { id: 'windows', label: 'Windows' }
  ];
  /*
   * Verificação completa: dez etapas, no mínimo 10 minutos. Cada etapa examina de verdade (não é só espera): a memória
   * passa por um teste de estabilidade, a placa de vídeo e o processador ficam sob carga, o disco grava e mede, a rede
   * é medida por um minuto e, no fim, as pistas de todas as etapas são cruzadas para achar a causa provável.
   */
  const STAGES = [
    { id: 'parts', label: 'Conhecendo as peças', nodes: ['board', 'cpu'], minMs: 15000 },
    { id: 'memory', label: 'Memória', nodes: ['memory'], minMs: 120000 },
    { id: 'video', label: 'Vídeo e tela', nodes: ['gpu'], minMs: 60000 },
    { id: 'disk', label: 'Disco', nodes: ['disk'], minMs: 45000 },
    { id: 'drivers', label: 'Drivers', nodes: ['board'], minMs: 25000 },
    { id: 'windows', label: 'Windows', nodes: ['windows'], minMs: 35000 },
    { id: 'network', label: 'Rede', nodes: ['network'], minMs: 60000 },
    { id: 'behind', label: 'O que roda por trás', nodes: [], minMs: 120000 },
    { id: 'load', label: 'Teste de carga', nodes: ['cpu'], minMs: 105000 },
    { id: 'cross', label: 'Juntando as pistas', nodes: [], minMs: 15000 }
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
  const FRIENDLY = [
    [/^(steam|steamwebhelper|steamservice|steamerrorreporter|gameoverlayui)$/i, 'Steam'], [/^(epicgameslauncher|epicwebhelper|epiconlineservices\w*|eosoverlayrenderer-win\d+-shipping)$/i, 'Epic Games'],
    [/^riotclient\w*$/i, 'Riot Client'], [/^leagueclient\w*$/i, 'Cliente do League of Legends'], [/^(battle\.net|battle\.net helper|blizzard battle\.net|agent)$/i, 'Battle.net'],
    [/^(eadesktop|eabackgroundservice|eaconnect_microsoft|eacefsubprocess|ealocalhostsvc|origin|originwebhelperservice)$/i, 'EA app'], [/^(upc|ubisoftconnect|uplaywebcore|ubisoftgamelauncher|uplayservice)$/i, 'Ubisoft Connect'],
    [/^galaxy\w*/i, 'GOG Galaxy'], [/^(xboxpcapp|xboxpcappft|xboxapp|gamingservices|gamingservicesnet)$/i, 'Xbox'], [/^(rockstarservice|socialclubhelper|launcherpatcher)$/i, 'Rockstar Games Launcher'],
    [/^(easyanticheat\w*)$/i, 'Easy Anti-Cheat'], [/^(beservice\w*|bedaisy)$/i, 'BattlEye'], [/^(vgc|vgtray)$/i, 'Vanguard (anticheat)'], [/^faceit\w*$/i, 'FACEIT'],
    [/^robloxplayerbeta$/i, 'Roblox'], [/^valorant-win64-shipping$/i, 'VALORANT'], [/^fortniteclient-win64-shipping$/i, 'Fortnite'], [/^cs2$/i, 'Counter-Strike 2'], [/^csgo$/i, 'CS:GO'],
    [/^dota2$/i, 'Dota 2'], [/^r5apex(_dx12)?$/i, 'Apex Legends'], [/^league of legends$/i, 'League of Legends'], [/^(gta5|gta5_enhanced|playgtav)$/i, 'GTA V'], [/^rdr2$/i, 'Red Dead Redemption 2'],
    [/^minecraft\.windows$/i, 'Minecraft'], [/^eldenring$/i, 'Elden Ring'], [/^overwatch$/i, 'Overwatch 2'], [/^rocketleague$/i, 'Rocket League'], [/^tslgame$/i, 'PUBG'],
    [/^genshinimpact$/i, 'Genshin Impact'], [/^zenlesszonezero$/i, 'Zenless Zone Zero'], [/^starrail$/i, 'Honkai: Star Rail'], [/^marvel-win64-shipping$/i, 'Marvel Rivals'], [/^rainbowsix(_vulkan)?$/i, 'Rainbow Six Siege'],
    [/^cyberpunk2077$/i, 'Cyberpunk 2077'], [/^palworld-win64-shipping$/i, 'Palworld'], [/^deadbydaylight-win64-shipping$/i, 'Dead by Daylight'], [/^escapefromtarkov$/i, 'Escape from Tarkov'], [/^rustclient$/i, 'Rust'], [/^bg3(_dx11)?$/i, "Baldur's Gate 3"], [/^helldivers2$/i, 'Helldivers 2']
  ];
  const friendly = (name) => (FRIENDLY.find(([pattern]) => pattern.test(name)) || [null, name])[1];
  const SYSTEM = /^(idle|system|registry|memory compression|secure system|smss|csrss|wininit|winlogon|services|lsass|lsaiso|fontdrvhost|sihost|ctfmon|taskhostw|dllhost|conhost|runtimebroker|applicationframehost|textinputhost|startmenuexperiencehost|shellexperiencehost|shellhost|searchhost|searchapp|lockapp|dwm|explorer|audiodg|spoolsv|wudfhost|smartscreen|securityhealthservice|securityhealthsystray|systemsettings|backgroundtaskhost|useroobebroker|wmiprvse|wmiapsrv|unsecapp|dashost|ngciso|wlanext|igfxem|igfxcui|igfxhk|igfxtray|nvdisplay\.container|amdfendrsr|atiesrxx|atieclxx|rtkauduservice64|smss|vmmemcmzygote|aggregatorhost|crossdeviceresume|widgetservice|phoneexperiencehost|gamebarpresencewriter|msedgewebview2_host|mpdefendercoreservice_host)$/i;
  // Do sistema, mas que às vezes é o problema: só entram como culpados acima do próprio limite.
  const SYSTEM_WATCH = { dwm: { cpu: 10, gpu: 20, label: 'Compositor do Windows (dwm)', tip: 'O dwm desenha as janelas. Muito uso costuma vir de monitores com taxas diferentes, papel de parede animado ou efeitos de transparência.' },
    explorer: { cpu: 8, label: 'Explorador de Arquivos', tip: 'O Explorador alto e constante costuma ser extensão de menu de contexto ou pasta de rede travando.' },
    audiodg: { cpu: 3, label: 'Áudio do Windows (audiodg)', tip: 'Efeitos de som (equalizadores, "som espacial", melhorias do fabricante) rodam aqui. Desligar as melhorias do dispositivo de som resolve.' },
    wmiprvse: { cpu: 12, label: 'Serviço WMI (consultas ao sistema)', tip: 'Algum programa está consultando o sistema o tempo todo (muitas vezes RGB ou monitor de hardware). Uma parte pequena disso é a própria medição do Nexo, que consulta o sistema a cada 3 segundos durante a análise.' } };

  const K = (re, kind, label, tip, extra = {}) => ({ re, kind, label, tip, ...extra });
  const BACKGROUND = [
    K(/^(msmpeng|mpdefendercoreservice|nissrv|mssense|mpcmdrun|securityhealthhost)$/i, 'antivirus', 'Microsoft Defender', 'É a proteção do Windows, e o Nexo não mexe nela. Se a verificação coincide com o jogo, deixe o PC ligado e parado um tempo para ela terminar.', { protect: true }),
    K(/^(avp|avpui|avastsvc|avastui|avgsvc|avgui|bdservicehost|bdagent|vsserv|mcshield|mfemms|mfevtps|ekrn|egui|nortonsecurity|ns|nsbu|ccsvchst|sophoshealth|savservice|wrsa|psanhost|sentinelagent|csfalconservice|kavtray|360tray|zhudongfangyu)$/i, 'antivirus', 'Antivírus', 'O antivírus está verificando arquivos. Proteção não se desliga; vale ver se ele tem um "modo jogo" nas configurações.', { protect: true }),
    K(/^(tiworker|trustedinstaller|mousocoreworker|usoclient|wuauclt|musnotification|musnotifyicon|setuphost|windows10upgraderapp|sihclient|wuaucltcore|wusa)$/i, 'atualizacao', 'Windows Update', 'O Windows está baixando ou instalando atualizações. Deixe terminar e reinicie: o peso some depois e as correções de segurança entram.', { settings: 'windowsupdate' }),
    K(/^(searchindexer|searchprotocolhost|searchfilterhost)$/i, 'indexacao', 'Indexação da pesquisa do Windows', 'O Windows está catalogando arquivos para a busca. Costuma acalmar sozinho; num HD (disco mecânico) pesa mais.'),
    K(/^(compattelrunner|devicecensus|dismhost|wsqmcons|disksnapshot|defrag|cleanmgr|tieringengineservice|sdiagnhost|msiexec|wermgr|werfault|taskeng|sppsvc|fontcache)$/i, 'manutencao', 'Manutenção do Windows', 'Tarefa de manutenção ou diagnóstico do Windows. Ela roda quando o PC fica parado; se coincide com o jogo, deixar o PC ligado e parado um pouco resolve.'),
    K(/^(onedrive|onedrive\.sync\.service|dropbox|googledrivefs|icloudservices|iclouddrive|megasync|pcloud|nextcloud|synologydrive\w*|boxsync)$/i, 'nuvem', 'Sincronização na nuvem', 'Enviando ou baixando arquivos. Pausar a sincronização durante o jogo libera o disco e a internet.'),
    K(/^(chrome|msedge|firefox|opera|opera_gx|brave|vivaldi|arc|zen|librewolf|waterfox|yandex|thorium)$/i, 'navegador', 'Navegador', 'Abas abertas (vídeo, transmissão, páginas pesadas) disputam processador e placa de vídeo. Fechar as abas que não usa durante o jogo ajuda.'),
    K(/^msedgewebview2$/i, 'navegador', 'Componente web (WebView2)', 'Usado por Widgets, Teams, Copilot e outros apps. Fechar o app dono dele resolve.'),
    K(/^(discord|discordptb|discordcanary|vesktop)$/i, 'comunicacao', 'Discord', 'O overlay e a aceleração por hardware do Discord usam a placa de vídeo, e transmitir a tela pesa bastante. Dá para desligar a aceleração em Configurações > Avançado, no Discord.'),
    K(/^(teams|ms-teams|zoom|slack|skype|whatsapp|whatsapp\.root|telegram|signal)$/i, 'comunicacao', 'Chat ou chamada', 'Apps de chamada e chat ficam ativos em segundo plano; fechar os que não estiver usando libera memória.'),
    K(/^(nvidia share|nvsphelper64|nvoawrappercache|nvidia overlay|nvidia app|nvidia web helper|nvcontainer)$/i, 'gravacao', 'Overlay e gravação da NVIDIA', 'Com o "Replay instantâneo" ligado, a placa grava os últimos minutos o tempo todo. Se não usa, desligue no overlay da NVIDIA (Alt+Z).'),
    K(/^(radeonsoftware|amdrsserv|amdrssrcext|amdow|cncmd|amddvr)$/i, 'gravacao', 'AMD Software (gravação e overlay)', 'A gravação instantânea grava o tempo todo quando ligada. Confira em AMD Software > Gravação.'),
    K(/^(gamebar|gamebarftserver|broadcastdvr|xboxgamebarwidgets|bcastdvruserservice\w*)$/i, 'gravacao', 'Barra de Jogo do Xbox (capturas)', 'A gravação em segundo plano grava o tempo todo quando ligada. Confira em Configurações > Jogos > Capturas.', { settings: 'captures' }),
    K(/^(obs64|obs32|obs|streamlabs obs|streamlabs|xsplit\.core|xsplit|twitchstudio)$/i, 'gravacao', 'Programa de gravação ou transmissão', 'Gravar ou transmitir usa o codificador da placa ou o processador. Se não está transmitindo agora, feche.'),
    K(/^(overwolf|overwolfbrowser|overwolfhelper|overwolfhelper64|medal|medalencoder|outplayed|blitz|porofessor|mobalytics|insights capture)$/i, 'overlay', 'Overlay de jogos', 'Overlays de terceiros desenham por cima do jogo e alguns gravam lances o tempo todo. Desligar a gravação contínua ajuda.'),
    K(/^(rtss|rtsshooksloader64|msiafterburner|encoderserver)$/i, 'overlay', 'RivaTuner / Afterburner', 'Útil para limitar FPS e ver estatísticas; a gravação do Afterburner pesa. Mantenha só o que usa.'),
    K(/^(icue|corsair\.service|corsairgamingaudiocfgservice64|lightingservice|auraservice|aurawallpaperservice|armourycrate\w*|armourysocketserver|asusoptimization|asuscertservice|rogliveservice|nzxt cam|cam_helper|signalrgb\w*|razer synapse\w*|razercentralservice|rzsdkservice|razerappengine|lghub|lghub_agent|lghub_updater|lghub_system_tray|steelseriesgg|steelseriesengine|msi\.centralserver|msi_center|mysticlight\w*|ledkeeper2|gcc|rgbfusion\w*|openrgb|aac\w*hal\w*|aacambientlighting\w*|hyperxngenuity|ngenuity|wallpaperservice32|fancontrol|thermaltake\w*|tt rgb plus|coolermaster\w*|masterplus\w*)$/i, 'rgb', 'Software de RGB e periféricos', 'Programas de RGB e periféricos consultam a placa-mãe e os controladores o tempo todo; alguns causam engasgos (latência de DPC) em jogo. Salvar o perfil no próprio periférico e fechar o programa costuma resolver.'),
    K(/^(nahimicsvc32|nahimicsvc64|nahimicservice|nhnotifsys|nahimic3|a-volute\w*|wavessvc64|wavessyssvc64|maxxaudio\w*|dtsapo\w*|sonicstudio\w*|sonicradar\w*|dolbydax\w*)$/i, 'audio', 'Software de áudio do fabricante', 'Nahimic, Waves e afins aplicam efeitos de som em tempo real; o Nahimic tem histórico de engasgos em alguns jogos. Se não usa os efeitos, desative-os no app do fabricante.'),
    K(/^(wallpaper32|wallpaper64|webwallpaper32|livelywpf|lively|wallpaperengine|ui32)$/i, 'papel-de-parede', 'Papel de parede animado', 'Papel de parede animado usa a placa de vídeo. No Wallpaper Engine, "pausar quando outro app estiver em tela cheia" resolve.'),
    K(/^(vmmem|vmmemwsl|vmwp|vmcompute|com\.docker\.backend|docker desktop|com\.docker\.service|virtualboxvm|vboxsvc|vmware-vmx|vmware-authd|qemu-system-x86_64|wslservice)$/i, 'virtualizacao', 'Máquina virtual, WSL ou Docker', 'Uma máquina virtual (WSL, Docker ou outra) reserva memória e processador. Feche-a antes de jogar (no WSL: "wsl --shutdown").'),
    K(/^(lenovovantageservice|lenovo\.modern\.imcontroller|supportassist\w*|dellsupportassist\w*|hpsupportassistant|hptouchpointanalyticsclient|hpanalytics\w*|acerquickaccess|dragoncenter|msi_dragon_center|omen\w*|alienware\w*|samsungmagician|myasus|asussystemanalysis|asus_framework|asusswitch|acerservice)$/i, 'fabricante', 'Utilitário do fabricante', 'Utilitários do fabricante procuram atualizações e coletam diagnóstico em segundo plano. Os que só servem para isso dá para tirar da inicialização.', { goto: 'maintenance' }),
    K(/^(killernetworkservice|killeranalyticsservice|killer\w*|rivet\w*|smartbytenetworkservice\w*|smartbyte\w*|cfosspeed\w*|exitlag|noping|wtfast)$/i, 'rede', 'Gerenciador de rede', 'Gerenciadores de rede (Killer, SmartByte, cFosSpeed) priorizam tráfego por conta própria e às vezes atrapalham mais do que ajudam. Se o ping varia, vale testar sem ele.'),
    K(/^(adobearm|adobeupdateservice|adobe desktop service|creative cloud|ccxprocess|cclibrary|coresync|googleupdate|microsoftedgeupdate|officeclicktorun|jusched|jucheck|ccleaner\w*|bravecrashhandler\w*|operaautoupdate|update|updater)$/i, 'atualizador', 'Atualizador de programa', 'Atualizadores automáticos baixam e instalam em segundo plano. Se aparecem sempre, dá para tirar da inicialização.', { goto: 'maintenance' }),
    K(/^(utorrent|bittorrent|qbittorrent|transmission-qt|deluge|tixati|frostwire|vuze|idman|jdownloader\w*|motrix)$/i, 'download', 'Download ou torrent', 'Downloads e torrents ocupam o disco e a internet (e sobem o ping). Pausar durante o jogo resolve.'),
    K(/^(xmrig|nicehash\w*|nbminer|t-rex|lolminer|phoenixminer|gminer|teamredminer|ethminer|minerd|cpuminer\w*)$/i, 'mineracao', 'Mineração de criptomoeda', 'Um programa de mineração está usando o PC. Se você não instalou, passe o antivírus.'),
    K(/^(spotify|itunes|applemusic|deezer|tidal|vlc|mpc-hc64|potplayermini64|mpv)$/i, 'midia', 'Música ou vídeo', 'Tocar música pesa pouco; vídeo em alta resolução usa o decodificador da placa.'),
    K(/^(code|devenv|idea64|pycharm64|webstorm64|rider64|clion64|studio64|node|java|python|pythonw|dotnet|msbuild|cargo|rustc|gradle\w*)$/i, 'desenvolvimento', 'Ferramenta de desenvolvimento', 'Ferramentas de programação e compilação podem continuar trabalhando em segundo plano.')
  ];
  // Serviços dentro de svchost: o nome do serviço diz quem é (o processo sozinho não diz nada).
  const SERVICES = [
    [/^(wuauserv|usosvc|waasmedicsvc|bits|trustedinstaller)$/i, 'atualizacao', 'Windows Update', 'O Windows está baixando ou instalando atualizações. Deixe terminar e reinicie.'],
    [/^dosvc$/i, 'atualizacao', 'Otimização de Entrega', 'A Otimização de Entrega também ENVIA atualizações para outros PCs pela sua internet. Dá para limitar em Configurações > Windows Update > Opções avançadas > Otimização de Entrega.'],
    [/^sysmain$/i, 'manutencao', 'SysMain (pré-carregamento)', 'Pré-carrega programas na memória. Num HD pode ocupar o disco por um tempo depois de ligar o PC; num SSD costuma ser leve.'],
    [/^diagtrack$/i, 'manutencao', 'Telemetria do Windows', 'Coleta de diagnóstico do Windows. Normalmente leve; picos são curtos.'],
    [/^(wsearch)$/i, 'indexacao', 'Indexação da pesquisa do Windows', 'O Windows está catalogando arquivos para a busca.'],
    [/^(xblauthmanager|xboxnetapisvc|xblgamesave|gamingservices)$/i, 'launcher', 'Serviços do Xbox', null]
  ];

  /**
   * Papel de um processo. `info` = { pid, name, path, window }; `ctx` = { selfPids: Set, probePid, services: Map,
   * match(path) → jogo da biblioteca, gpu3d: % de 3D medido, classify(info) → { isGame } (detecção da sessão) }.
   */
  function classifyProcess(info, ctx = {}) {
    const name = base(info?.name);
    const lower = name.toLowerCase();
    const pid = Number(info?.pid) || 0;
    if ((ctx.selfPids && ctx.selfPids.has(pid)) || pid === ctx.probePid || /^nexo(\b|[ .-])/i.test(name) || /^presentmon/i.test(name)) return { role: 'self', label: 'Nexo (esta análise)' };
    if (ANTICHEAT.test(name)) return { role: 'anticheat', label: friendly(name) };
    if (LAUNCHERS.test(name) || (lower === 'agent' && /battle\.net/i.test(String(info?.path || '')))) return { role: 'launcher', label: friendly(name) };
    const libraryGame = info?.path && ctx.match ? ctx.match(info.path) : null;
    if (libraryGame && libraryGame.kind !== 'app') return { role: 'game', label: libraryGame.name || name };
    // Programas conhecidos (inclusive "apps" da Steam, como o Wallpaper Engine) não podem virar "o jogo" só por
    // estarem numa pasta de jogos.
    const knownBackground = BACKGROUND.find((entry) => entry.re.test(name));
    const steamApp = libraryGame?.kind === 'app';
    if (KNOWN_GAMES.test(name) || SHIPPING.test(name)) {
      if (lower === 'javaw' || lower === 'minecraft' || lower === 'discovery') { if ((ctx.gpu3d || 0) >= 10 && info?.window) return { role: 'game', label: lower === 'javaw' ? 'Minecraft (Java) ou outro jogo em Java' : friendly(name) }; }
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
      return { role: 'system', label: names.length ? `Serviço do Windows (${names.slice(0, 3).join(', ')})` : 'Serviço do Windows', services: names.slice(0, 6), svchost: true };
    }
    if (SYSTEM.test(name)) return { role: 'system', label: SYSTEM_WATCH[lower]?.label || name, watch: SYSTEM_WATCH[lower] || null };
    const known = knownBackground;
    if (known) return { role: 'background', kind: known.kind, label: known.label, tip: known.tip, protect: Boolean(known.protect), settings: known.settings || null, goto: known.goto || null, known: true };
    return { role: 'background', kind: 'desconhecido', label: name, tip: null, known: false };
  }
  Object.assign(ctx, {
    BACKGROUND, DAY, MB, MIN_TOTAL_MS, NODES, STAGES, avg, base, classifyProcess, comma, finite, max, mbText, min,
    plural, rateText, round
  });
});
