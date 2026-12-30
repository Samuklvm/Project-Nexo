/* Parte da ponte simulada (dev/mock-bridge.js), carregada logo depois dela pela dev/preview.html. Não entra no instalador. */
// ---- Análise profunda (simulada com os módulos de verdade: NexoHardware + NexoDeep) ----
// Prévia acelerada (~16 s); dev/preview.html?deep=real roda no tempo real (60 s ou mais).
(function () {
  const speed = /[?&]deep=real/.test(location.search) ? 1 : 0.22;
  const progressListeners = new Set();
  const wakeListeners = new Set();
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms * speed); });
  let state = null;
  let saved = null;
  const doInicio = (nome, tipo, dias = null, atrasoMs = null) => ({ id: `run:${nome}`, nome, tipo, dias, atrasoMs, admin: false });
  const inicioDaPrevia = {
    suportado: true, conta: true, dias: 14, diasPrecisa: 14, ultimoMs: 38400, costumeMs: 31200, outros: [{ tipo: 'servico', nome: 'Serviço de atualização', ms: 3100 }],
    valeu: { id: 'ini-previa', at: Date.now() - 12 * 86400000, nomes: ['Spotify'], antes: 41300, depois: 31200, ajudou: true },
    itens: [doInicio('Epic Games Launcher', 'Launcher de jogos', 23, 4200), doInicio('Spotify', 'Música', 17, 1300), doInicio('Discord', 'Comunicação', null, 2600), doInicio('Steam', 'Launcher de jogos', null, 1900), doInicio('OneDrive', 'Nuvem'), doInicio('Segurança do Windows', 'Segurança')],
    teste: { ajuste: 'startupidle', ligado: false, naoCabe: null }
  };
  const GB = 1024 ** 3;
  const inventory = {
    platform: 'win32',
    cpu: { name: 'AMD Ryzen 7 5700X3D 8-Core Processor', manufacturer: 'AuthenticAMD', cores: 8, threads: 16, baseMHz: 3000 },
    board: { manufacturer: 'ASUSTeK COMPUTER INC.', product: 'TUF GAMING B550M-PLUS (WI-FI)' }, bios: { vendor: 'American Megatrends Inc.', version: '3404', date: '2024-02-21' },
    system: { manufacturer: 'System manufacturer', model: 'System Product Name', chassis: [3] },
    memory: { modules: [{ capacity: 8 * GB, speed: 2133, configured: 2133, manufacturer: 'G Skill Intl', part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_A2', bank: 'BANK 1' }, { capacity: 8 * GB, speed: 2133, configured: 2133, manufacturer: 'G Skill Intl', part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_B2', bank: 'BANK 3' }], slots: 4 },
    gpus: [{ name: 'NVIDIA GeForce RTX 4060 Ti', vendorId: '10DE', deviceId: '2803', driverVersion: '32.0.15.8180', driverDate: '2026-09-18', vramBytes: 8 * GB, link: { curSpeed: 1, maxSpeed: 4, curWidth: 8, maxWidth: 8 } }],
    nvme: [{ name: 'Controlador NVM Express padrão', link: { curSpeed: 3, maxSpeed: 4, curWidth: 4, maxWidth: 4 } }],
    displays: [{ adapter: 'NVIDIA GeForce RTX 4060 Ti', name: 'LG ULTRAGEAR', output: 'DisplayPort', width: 2560, height: 1440, hz: 165, maxHz: 165, primary: true }],
    disks: [{ model: 'KINGSTON SNV2S1000G', media: 'SSD', bus: 'NVMe', size: 1e12, health: 'Healthy', system: true }, { model: 'ST2000DM008-2FR102', media: 'HDD', bus: 'SATA', size: 2e12, health: 'Healthy', rpm: 7200 }],
    network: [{ name: 'Wi-Fi', description: 'Realtek RTL8852BE WiFi 6 802.11ax PCIe Adapter', up: true, linkMbps: 960, kind: 'wifi', wifi: { signal: 82, standard: '802.11ax', band: 5 } }],
    os: { platform: 'win32', caption: 'Microsoft Windows 11 Pro', build: 26100 },
    usb: { controladores: 3, aparelhos: [
      { id: 1, pai: null, controlador: 0, porta: 2, nome: 'Receptor do mouse 8K', hub: false, tipos: ['mouse'], hz: 8000 }, { id: 2, pai: null, controlador: 0, porta: 5, nome: 'Webcam Full HD', hub: false, tipos: ['camera', 'audio'], hz: null },
      { id: 3, pai: null, controlador: 0, porta: 7, nome: 'Hub USB 3.0', hub: true, tipos: [], hz: null }, { id: 4, pai: 3, controlador: 0, porta: 1, nome: 'SSD externo', hub: false, tipos: ['disco'], hz: null }, { id: 5, pai: 3, controlador: 0, porta: 3, nome: 'Headset', hub: false, tipos: ['audio'], hz: null },
      { id: 6, pai: null, controlador: 1, porta: 1, nome: 'Teclado mecânico', hub: false, tipos: ['teclado'], hz: 1000 }
    ] }
  };
  const procs = new Map([[4100, { name: 'RobloxPlayerBeta', path: 'C:\\Users\\voce\\AppData\\Local\\Roblox\\Versions\\v\\RobloxPlayerBeta.exe', window: true }], [4200, { name: 'steamwebhelper' }], [4300, { name: 'chrome' }], [4301, { name: 'chrome' }], [4400, { name: 'Discord' }], [4500, { name: 'wallpaper64' }], [4600, { name: 'MsMpEng' }], [4700, { name: 'Nexo Device Care' }], [4800, { name: 'svchost' }]]);
  const services = new Map([[4800, ['DoSvc']]]);
  const ticks = Array.from({ length: 11 }, (_, i) => ({ kind: 'tick', i, t: Date.now() + i * 3000,
    procs: [{ pid: 4100, cpu: 24, io: 2e5, mem: 1.9e9 }, { pid: 4200, cpu: 1.2, io: 0, mem: 4e8 }, { pid: 4300, cpu: i % 3 ? 3.2 : 11, io: 1e5, mem: 1.4e9 }, { pid: 4301, cpu: 1.1, io: 0, mem: 6e8 }, { pid: 4400, cpu: 2.6, io: 0, mem: 5e8 }, { pid: 4500, cpu: 0.8, io: 0, mem: 2e8 }, { pid: 4600, cpu: 0.4, io: 0, mem: 2e8 }, { pid: 4700, cpu: 1.4, io: 0, mem: 3e8 }, { pid: 4800, cpu: 1.6, io: 6e6, mem: 6e7 }],
    gpu: [{ pid: 4100, util: 78, engine: '3D', d3: 78 }, { pid: 4400, util: 4, engine: '3D', d3: 4 }, { pid: 4500, util: 6, engine: '3D', d3: 6 }],
    cpu: { total: 36, dpc: 0.6, irq: 0.2, maxFreq: 100, limit: 0 }, mem: { availMB: 6100, hardFaults: 12, commit: 14e9, limit: 26e9 }, disk: { busy: 14, queue: 0.1 }, sys: { queue: 0.4 } }));
  const push = () => { const copy = JSON.parse(JSON.stringify(state)); progressListeners.forEach((cb) => cb(copy)); };
  const facts = (node, text, level = 'info') => { state.facts.push({ node, text, level }); state.facts = state.facts.slice(-5); push(); };
  const go = (index, action) => { state.stageIndex = index; state.action = action; push(); };
  const nodes = (map) => { Object.assign(state.nodes, map); push(); };
  Object.assign(window.nexoDesktop, {
    onAnalysisProgress: (cb) => { progressListeners.add(cb); return () => progressListeners.delete(cb); },
    onGpuWake: (cb) => { wakeListeners.add(cb); return () => wakeListeners.delete(cb); },
    getDeepAnalysisStatus: async () => (state && state.status === 'running' ? JSON.parse(JSON.stringify(state)) : null),
    getLastDeepAnalysis: async () => saved,
    readUsbPorts: async () => inventory.usb,
    cancelDeepAnalysis: async () => { if (state) state.cancel = true; return { ok: true }; },
    runDeepAnalysis: async () => {
      const startedAt = Date.now();
      state = { status: 'running', stageIndex: 0, total: NexoDeep.STAGES.length, nodes: Object.fromEntries(NexoDeep.NODES.map((n) => [n.id, 'pending'])), facts: [], action: 'começando…', elapsedMs: 0, minMs: NexoDeep.MIN_TOTAL_MS };
      const tick = setInterval(() => { state.elapsedMs = (Date.now() - startedAt) / speed; }, 250);
      const stop = () => { clearInterval(tick); state.status = 'cancelled'; push(); return { cancelled: true }; };
      const profile = NexoHardware.identify(inventory);
      const lines = NexoHardware.factLines(profile);
      state.names = NexoHardware.shortNames(profile);
      const pick = (node) => lines.filter((line) => line.node === node);
      nodes({ cpu: 'active', board: 'active' }); go(0, 'lendo processador, placa-mãe, memória, vídeo, discos e rede…');
      await wait(2500); facts('cpu', pick('cpu')[0].text); nodes({ cpu: 'done' });
      await wait(1800); go(0, 'decodificando o chipset da placa-mãe…'); facts('board', pick('board')[0].text);
      await wait(1500); facts('board', 'B550: PCIe 4.0 no slot da placa de vídeo e no primeiro M.2; 3.0 nos demais'); nodes({ board: 'done', memory: 'seen', gpu: 'seen', disk: 'seen', network: 'seen', windows: 'seen' });
      if (state.cancel) return stop();
      // Memória: o teste de estabilidade.
      nodes({ memory: 'active' }); go(1, 'conferindo pentes, canais e a velocidade nominal…');
      await wait(1500); facts('memory', pick('memory')[0].text);
      await wait(1500); facts('memory', 'F4-3600C16-8GVKC: vendido para 3600 CL16');
      const patterns = ['endereço', 'xadrez', 'xadrez inverso', 'aleatório', 'bits andando'];
      for (let pass = 1; pass <= 10; pass += 1) { if (state.cancel) return stop(); go(1, `teste de estabilidade da memória: passada ${pass} (${patterns[(pass - 1) % 5]}) em 2 GB · nenhum erro`); await wait(1000); }
      facts('memory', '2 GB testados em 10 passadas: nenhum erro', 'ok');
      await wait(1200); facts('memory', 'Memória abaixo da velocidade da caixa: 2133 em vez de 3600', 'warn'); nodes({ memory: 'warn' });
      if (state.cancel) return stop();
      // Vídeo: a placa sob carga.
      nodes({ gpu: 'active' }); go(2, 'lendo placas de vídeo, drivers e monitores…');
      await wait(1600); facts('gpu', pick('gpu')[0].text);
      wakeListeners.forEach((cb) => cb({ ms: 8000 }));
      for (let i = 0; i < 6; i += 1) { if (state.cancel) return stop(); go(2, `placa de vídeo trabalhando · ${58 + i * 3} °C · ${1815 + i * 6} MHz · ${150 + i * 4} W · faltam ${45 - i * 7} s`); await wait(1300); }
      facts('gpu', 'sob carga: 73 °C, 1.845 MHz');
      await wait(1200); go(2, 'comparando a taxa do monitor com o máximo que ele aceita…'); facts('gpu', 'Monitor na taxa máxima (165 Hz)', 'ok'); nodes({ gpu: 'done' });
      // Disco: gravação de verdade.
      nodes({ disk: 'active' }); go(3, 'conferindo tipo, saúde e link dos discos…');
      await wait(1400); facts('disk', pick('disk')[0].text);
      for (let mb = 32; mb <= 256; mb += 64) { go(3, `gravando no disco: ${mb} MB…`); await wait(700); }
      go(3, 'gravações pequenas confirmadas: 150…'); await wait(1200);
      facts('disk', 'gravação: 2.140 MB/s · resposta 0,4 ms', 'ok'); nodes({ disk: 'done' });
      if (state.cancel) return stop();
      // Drivers.
      nodes({ board: 'active' }); go(4, 'lendo os drivers instalados de cada peça…');
      await wait(1500); facts('board', 'vídeo: NVIDIA GeForce RTX 3060 32.0.15.6094 (ago de 2026)');
      await wait(1300); facts('board', 'rede: Realtek RTL8852BE WiFi 6 6001.15.152.100 (fev de 2022)');
      await wait(1300); facts('board', '118 drivers conferidos'); nodes({ board: 'done' });
      // Windows: eventos.
      nodes({ windows: 'active' }); go(5, 'lendo 30 dias de eventos do sistema…');
      await wait(1700); facts('windows', 'Windows 11 24H2');
      await wait(1600); facts('windows', '30 dias: nenhuma tela azul', 'ok');
      await wait(1400); go(5, 'conferindo reinício pendente, inicialização e plano de energia…'); facts('windows', 'O Windows está esperando reiniciar', 'warn'); nodes({ windows: 'warn' });
      if (state.cancel) return stop();
      // Rede: um minuto medindo.
      nodes({ network: 'active' }); go(6, 'medindo a rede: roteador, internet e DNS…');
      await wait(1200); facts('network', pick('network')[0].text);
      for (let i = 0; i <= 90; i += 15) { go(6, `medindo a rede: ${i} de 90 pacotes até a internet…`); await wait(700); }
      go(6, 'conferindo DNS, proxy e a abertura de um site…'); await wait(1400);
      facts('network', 'internet: 14 ms · oscila 2,1 ms · perdeu 0%', 'ok'); nodes({ network: 'done' });
      // O que roda por trás.
      go(7, 'observando o que roda por trás (o próprio Nexo, jogos e launchers ficam de fora)…');
      for (let i = 1; i <= 10; i += 1) {
        if (state.cancel) return stop();
        await wait(1500);
        state.observed = { done: i * 3, of: 30, seconds: i * 9 };
        if (i === 1) facts(null, 'Roblox aberto: é o jogo, fica fora da lista de culpados');
        if (i === 3) facts(null, 'Navegador (chrome): 5,6% do processador', 'warn');
        go(7, `observando o que roda por trás: leitura ${i * 3} de 30`);
      }
      // Teste de carga.
      nodes({ cpu: 'active' });
      for (let left = 75; left > 0; left -= 15) { if (state.cancel) return stop(); go(8, `todos os núcleos no máximo · ${62 + (75 - left) / 5} °C · faltam ${left} s`); await wait(1500); }
      go(8, 'um núcleo só, para ver o turbo…'); await wait(2500); nodes({ cpu: 'done' });
      facts('cpu', 'sob carga: 71 °C, 4.080 MHz em todos os núcleos');
      // Juntando as pistas.
      go(9, 'conferindo se algo errou durante os testes…'); await wait(1500);
      go(9, 'relacionando 31 pistas de todas as etapas…'); facts(null, 'nenhum erro de hardware durante os testes', 'ok');
      await wait(1800); facts(null, '3 ponto(s) para ajustar, sem sinal de defeito', 'info');
      await wait(1200);
      clearInterval(tick);
      const observation = NexoDeep.summarizeObservation({ ticks, procs, services, selfPids: new Set([4700]), classify: NexoSession.classifyForeground, memoryTotalBytes: 16 * GB });
      const load = { multiSeconds: 10, bench: { multi: 4120, single: 612, threads: 15 }, clock: { allCoreMHz: 4080, singleMHz: 4110, startMHz: 4090, endMHz: 4070, dropPct: 0.5 }, limits: { maxFreqAvg: 100, perfLimitPeak: 0 }, temps: { cpuIdle: 42, cpuPeak: 71, gpuPeak: 58 }, gpu: { pcieGen: 4, pcieGenMax: 4, pcieGenHostMax: 4, pcieWidth: 8, pcieWidthMax: 8, clockMHz: 2655, clockMaxMHz: 2655, bar1MB: 8192, vramMB: 8188 }, links: [] };
      const health = { platform: 'win32', events: { bugcheck: { count: 0 }, unexpected: { count: 0 }, tdr: { count: 0 }, disk: { count: 0 }, storReset: { count: 0 }, ntfs: { count: 0 }, firmwareLimit: { count: 0 }, appCrash: { count: 2 }, updateFail: { count: 0 } }, wheaIds: [], crashes: [], rebootPending: { update: true }, fastStartup: true, lastBoot: new Date(Date.now() - 3 * 86400e3).toISOString(), pagefile: { automatic: true, files: [] }, software: ['AMD Chipset Software'], vcacheService: false, gameBar: true };
      // ?crash na prévia: um PC com telas azuis, para ver a causa provável (memória errando no teste).
      const crashy = /[?&]crash/.test(location.search);
      if (crashy) Object.assign(health, { events: { ...health.events, bugcheck: { count: 3, last: new Date(Date.now() - 2 * 86400e3).toISOString() } }, bugCodes: [{ code: '0x0000001a', count: 2 }, { code: '0x0000003b', count: 1 }], powerLoss: { bugcheck: 3, button: 2, silent: 0, sleep: 0 } });
      const tests = {
        memtest: { testedMB: 2048, passes: 10, errors: crashy ? 6 : 0, samples: crashy ? [{ bits: 1 }] : [], bandwidthMBs: 8800 },
        gpuStress: NexoDeep.summarizeGpuStress({ samples: [58, 61, 64, 67, 70, 73].map((temp, i) => ({ temp, clock: 1815 + i * 6, power: 150 + i * 4, powerLimit: 170, limits: { power: i > 3, thermal: false } })), seconds: 45 }),
        diskTest: { ok: true, sizeMB: 256, seqWriteMBs: 2140, latency: { p50Ms: 0.4, p99Ms: 1.9, maxMs: 7.2 } },
        drivers: NexoDeep.summarizeDrivers([{ name: 'NVIDIA GeForce RTX 3060', cls: 'DISPLAY', provider: 'NVIDIA', version: '32.0.15.6094', date: '2026-08-12', signed: true }, { name: 'Realtek RTL8852BE WiFi 6 802.11ax PCIe Adapter', cls: 'NET', provider: 'Realtek Semiconductor Corp.', maker: 'Realtek', version: '6001.15.152.100', date: '2022-02-10', signed: true }, { name: 'Realtek High Definition Audio', cls: 'MEDIA', provider: 'Realtek', version: '6.0.9235.1', date: '2021-09-01', signed: true }], Date.now()),
        network: { gateway: NexoDeep.summarizePings([3.1, 2.9, 3.4, 3.0, 6.2, 3.1], 0), internet: NexoDeep.summarizePings([14, 15, 13.8, 14.6, 21, 14.2], 0), doctor: null },
        during: { whea: 0, tdr: 0, disk: 0, gpu: 0 }
      };
      const findings = NexoDeep.buildFindings({ profile, health, facts: { hags: 2, historical: 0, gameMode: 1 }, observation, load, drives: [{ driveLetter: 'C', system: true, sizeBytes: 1e12, freeBytes: 3.1e11 }], startup: Array.from({ length: 9 }, (_, i) => ({ name: `App ${i}` })), ...tests });
      const report = { id: 'mock', at: Date.now(), durationMs: Math.max(NexoDeep.MIN_TOTAL_MS, (Date.now() - startedAt) / speed), platform: 'win32', onBattery: false, profile, lines, health, observation, load, findings, tests: { ...tests, drivers: tests.drivers.groups }, score: NexoDeep.healthScore(findings), history: [{ at: Date.now() - 20 * 86400e3, score: 52 }, { at: Date.now() - 9 * 86400e3, score: 58 }, { at: Date.now(), score: NexoDeep.healthScore(findings) }], comparison: saved ? NexoDeep.compareRuns(NexoDeep.runRecord({ at: Date.now(), profile, load, findings, observation }), NexoDeep.runRecord({ at: saved.at, profile, load: { ...load, bench: { multi: 4300, single: 620 } }, findings: saved.findings, observation })) : null };
      state.status = 'done'; state.stageIndex = NexoDeep.STAGES.length; push();
      saved = report;
      return report;
    }
  });

  /* Otimizar este PC (prévia): o plano e a execução usam o motor de verdade (src/optimizer.js) com um PC simulado. */
  const optListeners = new Set();
  const optEmit = (event) => optListeners.forEach((cb) => cb(event));
  const opt = (id, label, current, currentKind, options, extra = {}) => ({ id, label, available: true, values: options.find((o) => o.label === current)?.values || [null], current, currentKind, options, evidence: 'medido', risk: 'baixo', reboot: 'nao', admin: false, ...extra });
  const O = (label, values, kind = 'alternativa') => ({ label, values, kind });
  /*
   * O PC da prévia: a placa ASUS de sempre (pacotes pela consulta da ASUS). Com ?pc=dell vira um Dell XPS 15 (catálogo da
   * Dell e aviso de BIOS) e com ?pc=dell-off a fonte da Dell fora do ar.
   */
  function mockPc() {
    const which = new URLSearchParams(location.search).get('pc') || '';
    const dell = which.startsWith('dell');
    const pkg = (id, title, category, version, driverVersion, date, url, kind, size, hw) => ({ id: `${dell ? 'dell' : 'asus'}-${id}`, source: dell ? 'dell' : 'asus', title, category, version, driverVersion, date, url, fileName: url.split('/').pop(), kind, size, hardwareIds: hw, signers: [] });
    const packages = dell ? [
      pkg('R1VKP', 'Realtek High Definition Audio Driver', 'Audio', '6.0.9700.1, A05', '6.0.9700.1', '2026-10-02', 'https://dl.dell.com/FOLDER11223344M/1/Realtek-High-Definition-Audio-Driver_R1VKP_WIN64_6.0.9700.1_A05.exe', 'exe', 352718840, ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_10280BEB']),
      pkg('7CHKN', 'Intel Serial IO Driver', 'Chipset', '30.100.2405.44, A02', null, '2026-08-21', 'https://dl.dell.com/FOLDER11223355M/1/Intel-Serial-IO-Driver_7CHKN_WIN64_30.100.2405.44_A02.exe', 'exe', 5242880, ['PCI\\VEN_8086&DEV_7AF8']),
      pkg('W1FI6', 'Intel AX211 Wi-Fi Driver', 'Network', '23.80.0.400, A08', '23.80.0.400', '2026-09-30', 'https://dl.dell.com/FOLDER11223399M/1/Intel-AX211-WiFi-Driver_W1FI6_WIN64_23.80.0.400_A08.exe', 'exe', 41943040, ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086'])
    ] : [
      pkg('a1', 'Realtek Audio Driver', 'Audio', 'V6.0.9700.1', '6.0.9700.1', '2026-10-02', 'https://dlcdnets.asus.com/pub/ASUS/mb/03CHIPSET/Realtek_Audio_6.0.9700.1.zip', 'zip', 440401920, ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_10438882']),
      pkg('c1', 'Intel Serial IO Driver', 'Chipset', 'V30.100.2405.44 (WHQL)', null, '2026-08-21', 'https://dlcdnets.asus.com/pub/ASUS/mb/03CHIPSET/Intel_SerialIO_30.100.2405.44.zip', 'zip', 5242880, ['PCI\\VEN_8086&DEV_7AF8']),
      pkg('w1', 'Intel Wi-Fi Driver', 'WIRELESS', 'V23.80.0.400', '23.80.0.400', '2026-09-30', 'https://dlcdnets.asus.com/pub/ASUS/mb/08WIRELESS/Intel_WiFi_23.80.0.400.zip', 'zip', 41943040, ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086'])
    ];
    const oem = dell
      ? { oem: 'dell', label: 'Dell XPS 15 9530', key: '0BEB', at: Date.now() - 4 * 60 * 1000, packages: which === 'dell-off' ? [] : packages, bios: { version: '1.14.0', date: '2026-09-15' }, ...(which === 'dell-off' ? { error: { source: 'dell', stage: 'index', code: 'network' } } : {}) }
      : { oem: 'asus', label: 'ASUS TUF GAMING B760M-PLUS WIFI', key: 'TUF GAMING B760M-PLUS WIFI', at: Date.now() - 4 * 60 * 1000, packages };
    const board = dell
      ? { maker: 'Dell Inc.', product: '0XYZ', systemMaker: 'Dell Inc.', model: 'XPS 15 9530', mobile: true, sku: '0BEB', version: '', bios: '1.10.0' }
      : { maker: 'ASUSTeK COMPUTER INC.', product: 'TUF GAMING B760M-PLUS WIFI', systemMaker: 'System manufacturer', model: 'System Product Name', mobile: false };
    return { oem, board, sub: dell ? '10280BEB' : '10438882' };
  }
  function mockDrivers() {
    const pc = mockPc();
    const d = (name, cls, provider, version, date, ids) => ({ name, cls, provider, maker: provider, version, date, ids: ids || null, signed: true, inf: `oem${10 + name.length}.inf`, nota: provider === 'Microsoft' ? '0x00FF2001' : '0x00FF0000', compat: [], partes: cls === 'MEDIA' ? ['SWC\\VEN_10EC&AID_0001', 'SWC\\VEN_10EC&HID_0001'] : [] });
    // ?gpu=amd: placa de vídeo AMD (o botão abre a página da AMD escondida e instala sozinho).
    const amdGpu = new URLSearchParams(location.search).get('gpu') === 'amd';
    return {
      platform: 'win32', at: Date.now(),
      anteriores: [{ name: '2026-12-02 21h14', at: Date.now() - 27 * 864e5, cartao: 'audio-Realtek(R) Audio', nova: '6.0.9235.1', versoes: { 'Realtek(R) Audio': '6.0.9088.1' }, bytes: 341e6 },
        { name: '2026-11-08 19h40', at: Date.now() - 51 * 864e5, cartao: 'video-NVIDIA GeForce RTX 4070 SUPER', nova: '566.14', versoes: { 'NVIDIA GeForce RTX 4070 SUPER': '32.0.15.6109' }, bytes: 1.32e9 }],
      segurados: {},
      problemas: { 'Intel(R) Wi-Fi 6E AX211 160MHz': [{ versao: '23.80.0.400', pcs: 12, ruins: 4 }] },
      devices: [
        amdGpu ? d('AMD Radeon RX 7800 XT', 'DISPLAY', 'Advanced Micro Devices, Inc.', '32.0.21025.1024', '2025-09-01', '1002:747E') : d('NVIDIA GeForce RTX 4070 SUPER', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30', '10DE:2783'),
        { ...d('Intel(R) UHD Graphics 770', 'DISPLAY', 'Intel Corporation', '31.0.101.4502', '2023-06-10', '8086:4680'), hwids: ['PCI\\VEN_8086&DEV_4680&SUBSYS_88821043&REV_0C'] },
        { ...d('Realtek Gaming 2.5GbE Family Controller', 'NET', 'Realtek', '10.50.511.2021', '2021-05-11', '10EC:8125'), hwids: ['PCI\\VEN_10EC&DEV_8125&REV_05'] },
        { ...d('Intel(R) Wi-Fi 6E AX211 160MHz', 'NET', 'Microsoft', '22.0.0.1001', '2022-01-01', '8086:51F1'), hwids: ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086&REV_01'] },
        d('WAN Miniport (IP)', 'NET', 'Microsoft', '10.0.22621.1', '2006-06-21'),
        { ...d('Realtek(R) Audio', 'MEDIA', 'Realtek Semiconductor Corp.', '6.0.9235.1', '2021-09-01'), hwids: [`HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_${pc.sub}`] },
        d('NVIDIA High Definition Audio', 'MEDIA', 'NVIDIA', '1.4.0.1001', '2024-01-01'),
        d('Intel(R) Management Engine Interface #1', 'SYSTEM', 'Intel', '2229.1.4.0', '2022-07-18'),
        d('Intel(R) SMBus - 7AA3', 'SYSTEM', 'INTEL', '10.1.18793.8276', '2018-03-15'),
        { ...d('Intel(R) Serial IO I2C Host Controller - 7AF8', 'SYSTEM', 'Intel Corporation', '30.100.2221.20', '2022-05-30'), hwids: ['PCI\\VEN_8086&DEV_7AF8&REV_11'] },
        d('Standard NVM Express Controller', 'SCSIADAPTER', 'Microsoft', '10.0.22621.3672', '2006-06-21'),
        { ...d('Intel(R) Wireless Bluetooth(R)', 'BLUETOOTH', 'Intel Corporation', '24.90.0.1003', '2026-11-20'), hwids: ['USB\\VID_8087&PID_0033&REV_0000'] },
        d('Elgato HD60 X', 'MEDIA', 'Elgato', '1.4.0.1000', '2023-11-02', '0FD9:0082'),
        d('Parsec Virtual Display Adapter', 'DISPLAY', 'Parsec Cloud, Inc.', '0.45.0.0', '2023-02-10')
      ],
      others: [
        d('Logitech G502 HERO Gaming Mouse', 'MOUSE', 'Logitech', '1.1.4800.0', '2024-03-12', '046D:C08B'),
        d('Razer Huntsman Mini', 'KEYBOARD', 'Razer Inc', '3.5.1000.0', '2019-08-20', '1532:0257'),
        d('8BitDo Ultimate Controller', 'HIDCLASS', '8BitDo', '1.0.2000.0', '2023-11-02', '2DC8:3106'),
        d('EPSON L3250 Series', 'PRINTER', 'EPSON', '3.1.0.1000', '2022-02-15', '04B8:1188'),
        d('Wacom Tablet', 'HIDCLASS', 'Wacom Technology', '6.4.5.4000', '2024-09-01', '056A:0374')
      ],
      generic: 94,
      runtimes: {
        os: { build: 22631, name: 'Windows 11 Pro', display: '23H2' },
        board: pc.board,
        vc: { x64: '14.44.35211.00', x86: null, arm64: null },
        uninstall: [{ name: 'Microsoft Visual C++ 2010  x64 Redistributable - 10.0.40219', version: '10.0.40219' }, { name: 'Microsoft Visual C++ 2013 Redistributable (x64) - 12.0.40664', version: '12.0.40664' }, { name: 'NVIDIA PhysX System Software 9.23.1019', version: '9.23.1019' }],
        dx: { d3dx9: false, xinput13: true, x3daudio: true }, netfx: 533320, desktop: ['8.0.11', '9.0.6'], vulkan: '1.4.303.0', amd: amdGpu ? '26.10.1' : null,
        missing: [{ name: 'Dispositivo PCI', code: 28, cls: '', ids: '8086:7AE8' }]
      },
      latest: {
        nvidia: { modern: { version: '621.14', date: '2026-11-04', name: 'GeForce Game Ready Driver', details: 'https://www.nvidia.com/en-us/drivers/details/283968/', download: 'https://us.download.nvidia.com/Windows/621.14/621.14-desktop-win10-win11-64bit-international-dch-whql.exe', size: '1.04 GB', gameReady: ['Neon Tide', 'Warhammer 40,000: Dawn of War IV', 'Aurora Drift'] } },
        dotnetFiles: { '9.0': { version: '9.0.23', url: 'https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/9.0.23/windowsdesktop-runtime-9.0.23-win-x64.exe', sha512: 'a'.repeat(128) } },
        dotnet: { '9.0': { latest: '9.0.23', phase: 'eol', eol: '2026-11-10' }, '8.0': { latest: '8.0.34', phase: 'eol', eol: '2026-11-10' } },
        oem: pc.oem,
        fabricantes: { pending: false,
          intel: { pending: false, at: Date.now() - 120000, erro: false, drivers: [
            { id: '934571', hwid: 'PCI\\VEN_8086&DEV_4680&SUBSYS_88821043&REV_0C', title: 'Intel® 11th – 14th Gen Processor Graphics - Windows*', version: '32.0.101.7095', date: '2026-12-04', url: 'https://downloadmirror.intel.com/934571/gfx_win_101.7095.exe', fileName: 'intel-gfx_win_101.7095.exe', kind: 'exe', bytes: 1181116006, sha1: 'a'.repeat(40) },
            { id: '932829', hwid: 'USB\\VID_8087&PID_0033&REV_0000', title: 'Intel® Wireless Bluetooth® Drivers', version: '24.90.0.1003', date: '2026-12-08', url: 'https://downloadmirror.intel.com/932829/BT-24.90.0-64UWD-Win10-Win11.exe', fileName: 'intel-BT-24.90.0-64UWD-Win10-Win11.exe', kind: 'exe', bytes: 52428800, sha1: 'b'.repeat(40) }
          ] },
          amd: { rdna: { pending: false, at: Date.now() - 120000, erro: false, version: '26.12.1', date: '2026-12-16', size: '983 MB' } } },
        windowsUpdate: { pending: false, at: Date.now() - 120000, erro: null, drivers: [
          { id: '6c1f2a30-0000-4000-8000-000000000001', hwid: 'PCI\\VEN_10EC&DEV_8125&REV_05', title: 'Realtek - Net - 1125.21.903.2024', model: 'Realtek Gaming 2.5GbE Family Controller', version: '1125.21.903.2024', date: '2026-09-03', provider: 'Realtek', cls: 'NET', bytes: 1258291, falhas: ['CVE-2026-20417'], url: 'https://catalog.s.download.windowsupdate.com/d/msdownload/update/driver/drvs/2026/09/exemplo.cab' }
        ] }
      }
    };
  }
  const mockScan = { items: [
    opt('gamedvr', 'Gravação em segundo plano', 'Ligada', 'padrao', [O('Ligada', [1, 1], 'padrao'), O('Desligada', [0, 0], 'recomendado')], { reboot: 'sessao' }),
    opt('gamemode', 'Modo de Jogo', 'Desligado', 'alternativa', [O('Ligado', [1], 'recomendado'), O('Desligado', [0])]),
    opt('deliveryopt', 'Otimização de Entrega', 'Também de outros PCs', 'padrao', [O('Também de outros PCs', [null], 'padrao'), O('Só da Microsoft', [0], 'recomendado')], { admin: true }),
    opt('powerthrottling', 'Limitação de energia em segundo plano', 'Padrão do Windows', 'padrao', [O('Padrão do Windows', [null], 'padrao'), O('Desligada', [1])], { admin: true, reboot: 'reiniciar' }),
    opt('lastaccess', 'Data de último acesso (NTFS)', 'Ligada', 'padrao', [O('Ligada', [2147483650], 'padrao'), O('Desligada', [2147483649], 'recomendado')], { admin: true, reboot: 'reiniciar' }),
    opt('edgebg', 'Edge rodando escondido', 'Roda escondido', 'padrao', [O('Roda escondido', [null], 'padrao'), O('Não roda escondido', [0, 0], 'recomendado')], { admin: true }),
    opt('suggestions', 'Sugestões e dicas do Windows', 'Ligadas', 'padrao', [O('Ligadas', [1, 1], 'padrao'), O('Desligadas', [0, 0], 'recomendado')], { reboot: 'sessao' }),
    opt('sysresp', 'Reserva para tarefas de fundo', '20%', 'padrao', [O('20%', [20], 'padrao'), O('Mínima (10%)', [10])], { evidence: 'controverso', admin: true, reboot: 'reiniciar' }),
    opt('netthrottle', 'Limite de rede para multimídia', '10 pacotes/ms', 'padrao', [O('10 pacotes/ms', [10], 'padrao'), O('Sem limite', [4294967295])], { evidence: 'controverso', admin: true, reboot: 'reiniciar' })
  ] };
  const mockStartup = [
    { source: 'user-run', name: 'Steam', exe: 'steam.exe', description: 'Steam', enabled: true },
    { source: 'user-run', name: 'EpicGamesLauncher', exe: 'EpicGamesLauncher.exe', description: 'Epic Games Launcher', enabled: true },
    { source: 'user-run', name: 'Discord', exe: 'Update.exe', description: 'Discord', enabled: true },
    { source: 'machine-run', name: 'SecurityHealth', exe: 'SecurityHealthSystray.exe', enabled: true, elevated: true },
    { source: 'user-run', name: 'Spotify', exe: 'Spotify.exe', description: 'Spotify', enabled: true },
    { source: 'machine-run', name: 'RtkAudUService', exe: 'RtkAudUService64.exe', description: 'Realtek HD Audio Universal Service', enabled: true, elevated: true },
    { source: 'user-run', name: 'com.squirrel.Teams.Teams', exe: 'Update.exe', description: 'Microsoft Teams', enabled: true },
    { source: 'user-folder', name: 'iCUE.lnk', exe: 'iCUE.exe', description: 'iCUE', company: 'Corsair', enabled: true }
  ];
  const mockNics = [{ guid: '{11111111-2222-3333-4444-555555555555}', name: 'Realtek RTL8852BE WiFi 6 802.11ax PCIe Adapter', media: 'wifi', props: [{ keyword: 'RoamAggressiveness', value: '2', display: 'Médio', valid: ['0', '1', '2', '3', '4'] }, { keyword: 'RoamingPreferredBandType', value: '0', display: 'Sem preferência', valid: ['0', '1', '2'] }] }];
  const mockNicTweaks = [
    { keyword: 'RoamAggressiveness', media: 'wifi', target: '0', from: ['2', '3', '4'], risk: 'moderado', evidence: 'varia', label: 'Busca por outro roteador (roaming)', why: 'Com o roaming alto, o Wi-Fi para de tempos em tempos para procurar outro ponto de acesso, e o ping dá picos.' },
    { keyword: 'RoamingPreferredBandType', media: 'wifi', target: '2', from: ['0', '1'], risk: 'baixo', evidence: 'varia', label: 'Preferir 5 GHz', why: 'Em 5 GHz há menos interferência de vizinhos e de aparelhos da casa.' }
  ];
  let optPlan = null;
  const publicPlan = (plan) => ({ ...plan, steps: plan.steps.map(({ change, ...step }) => ({ ...step, changes: change?.kind === 'reboot-test' ? change.changes : undefined })) });
  const buildMockPlan = (options = {}) => {
    const game = options.game === 'roblox' ? { name: 'Roblox', exe: 'C:\\Users\\voce\\AppData\\Local\\Roblox\\Versions\\v\\RobloxPlayerBeta.exe', exeName: 'RobloxPlayerBeta.exe' } : null;
    optPlan = NexoOptimizer.buildPlan({ report: { ...saved, plan: NexoDeep.plan(saved.profile, saved.findings) }, scan: mockScan, startup: mockStartup, nics: mockNics, game, power: { active: '381b4222-f694-41f0-9685-ff5bb260df2e' }, nicTweaks: mockNicTweaks, allowRisk: options.allowRisk || 'moderado', sensors: true });
    return optPlan;
  };
  Object.assign(window.nexoDesktop, {
    optimizerGames: async () => [{ key: 'roblox', name: 'Roblox', exeName: 'RobloxPlayerBeta.exe', source: 'roblox' }, { key: 'lib:cs2', name: 'Counter-Strike 2', exeName: 'cs2.exe', source: 'steam' }, { key: 'lib:val', name: 'VALORANT', exeName: 'VALORANT.exe', source: 'riot' }],
    planOptimization: async (options) => { if (!saved) throw new Error('Faça a análise profunda primeiro: o plano sai dela.'); await wait(900); const plan = buildMockPlan(options); return { supported: true, plan: publicPlan(plan), sensors: true, onBattery: false, reportAt: saved.at, startupCount: 8 }; },
    onOptimizerEvent: (cb) => { optListeners.add(cb); return () => optListeners.delete(cb); },
    getOptimizationStatus: async () => ({ running: false }),
    cancelOptimization: async () => { if (window.__optSignal) window.__optSignal.cancelled = true; return { ok: true }; },
    runOptimization: async (options) => {
      const picked = new Set(options.selected || []);
      const plan = { ...optPlan, steps: optPlan.steps.map((step) => ({ ...step, selected: picked.has(step.id) })) };
      const signal = { cancelled: false }; window.__optSignal = signal;
      let phase = 0;
      const system = {
        now: () => Date.now(), preflight: async () => ({ platform: 'win32', onBattery: false, cpuLoad: 8, tempC: 46 }),
        bench: async (name) => { await wait(140); const base = { single: 612, multi: 4120, burst: 900, frames: 1500, latency: 800 }[name] || 1000; return base * (phase ? 1.045 : 1) * (1 + Math.random() * 0.01); },
        ping: async () => { await wait(300); return { gatewayMs: phase ? 2.1 : 3.4 + Math.random() * 0.1, gatewayJitter: phase ? 0.5 : 1.6, internetMs: 18 + Math.random() * 0.3, internetJitter: 1.1 }; },
        apply: async (changes) => { await wait(1500); phase = 1; return { records: changes.map((change, i) => ({ id: 'c' + (i + 1), stepId: change.stepId, ok: true })), restore: { ok: true, created: true, note: '' } }; },
        revert: async (records) => ({ records: records.map((record) => ({ id: record.id, ok: true })) }),
        lab: async () => { for (let i = 1; i <= 6; i += 1) { await wait(700); optEmit({ type: 'lab', event: { type: 'trial', pair: i, pairs: 6 } }); } return { status: 'completed', adopted: { name: 'Nexo — Ajustado', guid: 'x', before: {} }, combination: { compositeDelta: 4.2 }, evidence: {}, tabu: [] }; },
        waitNetwork: async () => { await wait(800); return true; }
      };
      const result = await NexoOptimizer.run(system, plan, { consent: options.consent, allowRisk: options.allowRisk, signal, rounds: 2, emit: optEmit });
      return { ...result, id: 'opt-mock', summary: NexoOptimizer.summarize(result, plan) };
    },
    fixFinding: async ({ ids }) => { await wait(900); const steps = (optPlan || buildMockPlan()).steps.filter((step) => ids.includes(step.id)); return { id: 'fix-mock', status: 'completed', steps: Object.fromEntries(steps.map((step) => [step.id, { status: 'feito', note: '' }])), records: steps.map((step, i) => ({ id: 'c' + i, stepId: step.id, kind: step.kind, title: step.title, risk: step.risk, reboot: step.reboot || 'nao' })) }; },
    revertOptimization: async () => ({ reverted: 1, failed: 0, declined: false, remaining: 0 }),
    // Com ?chamada na prévia, o microfone aparece em uso e há um arquivo sem salvar.
    rebootInfo: async () => {
      await wait(700);
      const chamada = new URLSearchParams(location.search).has('chamada');
      const portoes = [{ id: 'energia', estado: 'aviso', nomes: ['Steam'] }, { id: 'audio', estado: chamada ? 'bloqueado' : 'livre', nomes: chamada ? ['Discord'] : [], detalhe: 'microfone' }, { id: 'arquivos', estado: chamada ? 'bloqueado' : 'livre', nomes: chamada ? ['Bloco de notas'] : [], detalhe: 'marca' }, { id: 'testes', estado: 'livre', nomes: [] }];
      return { lido: true, pendente: true, motivos: ['atualizacao', 'arquivos'], pacotes: [], livre: !chamada, portoes, voltam: ['Edge'], at: null };
    },
    restartComputer: async () => ({ ok: true, at: Date.now() + 15000 }), abortRestart: async () => ({ ok: true }),
    openVendorPage: async () => ({ ok: true }), openMemoryTest: async () => ({ ok: true }),
    // Página de Drivers: um desktop com NVIDIA + vídeo Intel, rede Realtek, Wi-Fi Intel genérico e componentes de jogo.
    // Com ?reiniciar na prévia, o driver de vídeo já foi trocado e espera o reinício.
    scanDrivers: async () => { await wait(1200); return { ...mockDrivers(), esperando: /[?&]reiniciar\b/.test(location.search) ? ['video-NVIDIA GeForce RTX 4070 SUPER'] : [] }; },
    driverSeals: async () => (new URLSearchParams(location.search).has('linux') ? {} : { hvci: true, bitlocker: new URLSearchParams(location.search).has('bitlocker'), malha: true }),
    // Na prévia não há internet: os ícones oficiais (que o app busca no site de cada fabricante) não aparecem.
    vendorIcons: async () => ({}),
    // Drivers com um clique: download simulado (6 s, no máximo 4 juntos), conferência e instalação.
    ...(() => {
      const listeners = new Set();
      const autoListeners = new Set();
      const items = new Map();
      const queue = [];
      let active = 0;
      const send = (item) => { const out = { ...item }; if (item.phase === 'queued') out.position = queue.indexOf(item.id) + 1; listeners.forEach((cb) => cb(out)); };
      const SIZES = { 'video-': 1.04e9, 'vc-': 25e6, directx9: 3e5, 'dotnet-': 58e6 };
      const sizeOf = (id) => Object.entries(SIZES).find(([k]) => id.startsWith(k))?.[1] || 5e7;
      const cabe = () => active < 4 && queue.length > 0;
      const pump = () => { while (cabe()) { const item = items.get(queue.shift()); run(item); } queue.forEach((id) => send(items.get(id))); };
      const run = (item) => {
        active += 1;
        const started = Date.now();
        const duration = 6000;
        Object.assign(item, { phase: 'downloading', total: sizeOf(item.id), received: 0 });
        item.timer = setInterval(() => {
          const p = Math.min(1, (Date.now() - started) / duration);
          Object.assign(item, { received: Math.round(item.total * p), speed: Math.round(item.total / (duration / 1000)), eta: Math.ceil((1 - p) * duration / 1000) });
          send(item);
          if (p >= 1) {
            clearInterval(item.timer);
            Object.assign(item, { phase: 'verifying', speed: null, eta: null });
            send(item);
            setTimeout(() => {
              Object.assign(item, { phase: 'ready', signer: /amd/.test(item.id) ? 'Advanced Micro Devices, Inc.' : item.id.startsWith('video-') ? 'NVIDIA Corporation' : 'Microsoft Corporation' });
              send(item); active -= 1; pump();
              if (item.auto) { const opts = item.auto; item.auto = null; void api.installDriver(item.id, opts).then((result) => autoListeners.forEach((cb) => cb({ id: item.id, result }))); }
            }, 1200);
          }
        }, 100);
      };
      let chain = Promise.resolve();
      const mockBackups = [{ name: '2026-11-02 21h40', at: Date.now() - 16 * 86400000, count: 298 }];
      const api = {
        onDriverAutoInstalled: (cb) => { autoListeners.add(cb); return () => autoListeners.delete(cb); },
        onDriverDownload: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
        driverBackups: async () => mockBackups.slice(),
        backupDrivers: async () => { await new Promise((r) => setTimeout(r, 1200)); const d = new Date(); const name = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`; mockBackups.unshift({ name, at: Date.now(), count: 312 }); return { ok: true, name, count: 312, note: '' }; },
        openDriverBackup: async () => ({ ok: true }),
        driversNeedKey: async (ids) => (new URLSearchParams(location.search).has('bitlocker') ? ids : []),
        goBackDriver: async () => { await new Promise((r) => setTimeout(r, 1800)); return { ok: true, restart: false, note: '' }; },
        forgetPreviousDrivers: async () => ({ ok: true, bytes: 1.66e9 }),
        restoreDriverBackup: async () => { await new Promise((r) => setTimeout(r, 1500)); return { ok: true, restart: true, note: '' }; },
        driverDownloads: async () => [...items.values()].map((item) => ({ ...item, timer: undefined })),
        downloadDriver: async (id, options = {}) => {
          const item = { id, phase: 'queued', received: 0, total: null, speed: null, eta: null, auto: options.install ? { restorePoint: options.restorePoint, window: options.window } : null };
          items.set(id, item);
          // AMD: primeiro a página da AMD (escondida) acha o botão oficial; depois o download de verdade.
          if (/amd/.test(id)) { item.phase = 'site'; send(item); setTimeout(() => { if (item.phase !== 'site') return; item.phase = 'queued'; queue.push(id); pump(); }, 2500); return { ...item }; }
          if (/[?&]medida\b/.test(location.search)) { Object.assign(item, { phase: 'waiting', espera: items.size % 2 ? 'medida' : 'jogo' }); send(item); return { ...item }; }
          queue.push(id); send(item); pump(); return { ...item };
        },
        continueDriverDownload: async (id) => { const item = items.get(id); if (item?.phase === 'waiting') { queue.push(id); item.phase = 'queued'; send(item); pump(); } return { ok: true }; },
        cancelDriverDownload: async (id) => { const item = items.get(id); if (!item) return null; clearInterval(item.timer); if (item.phase === 'install-queued') { item.phase = 'ready'; send(item); return item; } if (item.phase === 'site') { item.phase = 'canceled'; send(item); return item; } const at = queue.indexOf(id); if (at >= 0) queue.splice(at, 1); else if (item.phase === 'downloading') { active -= 1; pump(); } item.phase = 'canceled'; send(item); return item; },
        installDriver: async (id, { restorePoint, window } = {}) => {
          const item = items.get(id);
          item.phase = 'install-queued'; send(item);
          const job = chain.then(async () => { if (/[?&]jogo\b/.test(location.search)) { item.espera = 'jogo'; send(item); for (let i = 0; i < 120 && item.phase === 'install-queued'; i += 1) await wait(500); if (item.phase !== 'install-queued') return { ok: false, canceled: true }; } item.phase = 'installing'; item.quiet = !window; send(item); await wait(2500); item.phase = 'installed'; send(item); return { ok: true, restart: id.startsWith('video-'), declined: false, restore: restorePoint ? { ok: true, created: true, at: new Date().toISOString() } : null, note: '' }; });
          chain = job.catch(() => {});
          return job;
        },
        showDriverFile: async () => ({ ok: true })
      };
      return api;
    })(),
    // Com ?queda na prévia, o PC caiu com dois ajustes valendo (?queda=voltou: o serviço já devolveu).
    crashedTweaks: async () => {
      const queda = new URLSearchParams(location.search).get('queda');
      if (queda === null) return { aviso: null };
      const voltou = queda === 'voltou';
      return { aviso: { id: 'previa', at: Date.now() - 5400000, como: voltou ? 'tela-azul' : 'sem-aviso', estado: voltou ? 'devolvido' : 'pedir', itens: [{ nome: 'Agendamento de GPU por hardware (HAGS)', voltou, scan: 'hags', run: null }, { nome: 'Compressão de memória', voltou, scan: null, run: 'opt-previa' }] } };
    },
    resolveCrashedTweaks: async () => ({ aviso: null }),
    // Com ?guardiao na prévia, uma atualização do Windows desfez dois ajustes.
    guardedTweaks: async () => ({ anotar: [], aviso: new URLSearchParams(location.search).has('guardiao') ? { id: 'previa', at: Date.now() - 1800000, kbs: ['KB5072033'], itens: [{ id: 'hags', nome: 'Agendamento de GPU por hardware (HAGS)' }, { id: 'gamedvr', nome: 'Gravação de jogos em segundo plano (Game DVR)' }] } : null }),
    syncGuardedTweaks: async () => ({ ok: true }),
    resolveGuardedTweaks: async () => ({ aviso: null }),
    startupInsight: async () => (window.__nexoPlatform === 'linux'
      ? { suportado: false, linux: { totalMs: 24300, partes: [{ id: 'firmware', ms: 9100 }, { id: 'loader', ms: 2100 }, { id: 'kernel', ms: 1800 }, { id: 'userspace', ms: 11300 }], seguraram: [{ nome: 'Network Manager Wait Online', ms: 6200 }] } }
      : inicioDaPrevia),
    removeStartupItems: async ({ ids }) => {
      const saiu = inicioDaPrevia.itens.filter((item) => ids.includes(item.id));
      inicioDaPrevia.itens = inicioDaPrevia.itens.filter((item) => !ids.includes(item.id));
      return { id: 'ini-previa', titulos: saiu.map((item) => `Tirar do início: ${item.nome}`), falhou: 0, recusou: false };
    },
    startupTest: async ({ acao }) => {
      Object.assign(inicioDaPrevia.teste, acao === 'comecar' ? { fase: 'testando', logins: 0, maxPares: 15 } : { fase: 'fim', veredito: 'parado', ganhoMs: null });
      return { teste: inicioDaPrevia.teste };
    },
    afterBootStatus: async () => null,
    runAfterBoot: async () => ({ status: 'completed', comparison: {}, undone: [], rebootAgain: false, log: [] })
  });
})();
