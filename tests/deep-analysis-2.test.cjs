/*
 * Análise profunda: a base de conhecimento das peças (src/hardware-kb.js), as leituras do sistema
 * (electron/deep-scan.cjs), as regras dos achados (src/deep-analysis.js) e a orquestração com o mínimo de 60 s
 * (electron/deep-run.cjs), num relógio virtual.
 */
// Parte 2 de 3 de deep-analysis.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { H, D, Scan, GB, baseInventory } = require('./deep-analysis.comum.cjs');

test('revisão: casos que já enganaram os decodificadores e as regras', () => {
  // "64-Core" de um Threadripper não pode cair na regra da Intel ("Core").
  const tr = H.decodeCpu({ name: 'AMD Ryzen Threadripper 3990X 64-Core Processor', cores: 64, threads: 128 });
  assert.equal(tr.vendor, 'AMD');
  assert.equal(H.decodeCpu({ name: 'AMD Ryzen AI 9 HX 370 w/ Radeon 890M', cores: 12, threads: 24 }).vendor, 'AMD');
  // Nome curto embaixo de cada estrela.
  const names = H.shortNames(H.identify(baseInventory({ network: [{ description: 'Intel Wi-Fi 6 AX201', up: true, kind: 'wifi', wifi: { standard: '802.11ax' } }] })));
  assert.deepEqual([names.cpu, names.board, names.memory, names.gpu, names.disk, names.network, names.windows], ['Ryzen 5 5600G', 'ASUS B550', '2×8 GB DDR4', 'RTX 3060', 'SSD NVMe 1 TB', 'Wi-Fi 6', 'Windows 11 24H2']);
  assert.deepEqual(H.shortNames({}), {});
  // Servidor de nuvem (o runner do GitHub é um EPYC 9V45): nome e geração, nunca só "AMD".
  assert.match(H.cpuLine(H.decodeCpu({ name: 'AMD EPYC 9V45 96-Core Processor', cores: 2, threads: 4 })), /^AMD EPYC 9V45 · Zen 5/);
  assert.match(H.cpuLine(H.decodeCpu({ name: 'AMD Custom APU 0405', cores: 4, threads: 8 })), /^AMD Custom APU 0405/);
  assert.equal(H.decodeCpu({ name: 'Intel(R) Core(TM) 5 120F', cores: 6, threads: 12 }).vendor, 'Intel');
  // DDR5 na Intel: Controller0-ChannelA e Controller1-ChannelA são dois canais (dual channel), não o mesmo.
  const ddr5 = H.decodeMemory({ modules: [{ capacity: 16 * GB, speed: 4800, type: 34, formFactor: 8, locator: 'Controller0-ChannelA-DIMM0', bank: 'BANK 0' }, { capacity: 16 * GB, speed: 4800, type: 34, formFactor: 8, locator: 'Controller1-ChannelA-DIMM0', bank: 'BANK 0' }] });
  assert.equal(ddr5.layout, 'dual');
  const same = H.decodeMemory({ modules: [{ capacity: 8 * GB, speed: 3200, type: 26, formFactor: 8, locator: 'DIMM_A1' }, { capacity: 8 * GB, speed: 3200, type: 26, formFactor: 8, locator: 'DIMM_A2' }] });
  assert.equal(same.layout, 'same-channel');
  // Wallpaper Engine mora na pasta da Steam, mas é um app: nunca vira "o jogo".
  const wallpaper = D.classifyProcess({ name: 'wallpaper32.exe', pid: 50, path: 'D:\\SteamLibrary\\steamapps\\common\\wallpaper_engine\\wallpaper32.exe', window: true }, { match: () => ({ name: 'Wallpaper Engine', kind: 'app' }), classify: () => ({ isGame: true }), gpu3d: 40 });
  assert.notEqual(wallpaper.role, 'game');
  assert.equal(wallpaper.role, 'background');
  // Vídeo de streaming/VM (Parsec, Hyper-V) não é "placa sem driver".
  for (const name of ['Parsec Virtual Display Adapter', 'Microsoft Hyper-V Video']) {
    const gpu = H.decodeGpu({ name });
    assert.equal(gpu.virtual, true, name);
    assert.equal(gpu.basicDriver, false, name);
    assert.equal(gpu.discrete, false, name);
  }
  assert.equal(H.decodeGpu({ name: 'Microsoft Basic Display Adapter', vendorId: '1414' }).basicDriver, true);
  assert.equal(H.decodeGpu({ name: 'AMD Radeon RX Vega 8 Graphics', vendorId: '1002' }).integrated, true);
  // Saída do monitor sem informação é "desconhecida", nunca VGA.
  assert.equal(Scan.outputOf(null).output, null);
  assert.equal(Scan.outputOf(undefined).output, null);
  assert.equal(Scan.outputOf(0).output, 'VGA');
  // WHEA 18 é erro fatal (tela azul); 19/47 são corrigidos.
  const profile = H.identify(baseInventory());
  const fatal = D.buildFindings({ profile, health: { events: {}, wheaIds: [{ id: 18, count: 2 }] } });
  assert.ok(fatal.some((item) => item.id === 'whea-fatal' && item.severity === 'alta'));
  const corrected = D.buildFindings({ profile, health: { events: {}, wheaIds: [{ id: 19, count: 3 }] } });
  assert.ok(!corrected.some((item) => item.id === 'whea-fatal'));
  // Linux: "estável" só quando o diário pôde ser lido e não tem erro.
  const unread = D.buildFindings({ profile, health: { platform: 'linux', events: {}, journalReadable: false } });
  assert.ok(!unread.some((item) => item.id === 'estavel') && unread.some((item) => item.id === 'diario-linux'));
  const clean = D.buildFindings({ profile, health: { platform: 'linux', events: {}, journalReadable: true } });
  assert.ok(clean.some((item) => item.id === 'estavel'));
  const broken = D.buildFindings({ profile, health: { platform: 'linux', events: { diskIo: 3 }, journalReadable: true } });
  assert.ok(!broken.some((item) => item.id === 'estavel') && broken.some((item) => item.id === 'linux-disco'));
  // Placa AMD no Linux: a janela que o processador enxerga diz se o Resizable BAR está ligado; sem a leitura, nada é dito.
  const amd = (janelaBytes, nome = 'AMD Radeon RX 6700 XT') => D.buildFindings({ profile: H.identify(baseInventory({ gpus: [{ name: nome, vendorId: '1002', vramBytes: 12 * GB, janelaBytes }] })) }).filter((item) => item.id.startsWith('gpu-rebar'));
  assert.deepEqual(amd(12 * GB).map((item) => item.id), ['gpu-rebar-ok']);
  assert.deepEqual(amd(256 * 1024 ** 2).map((item) => item.id), ['gpu-rebar']);
  assert.match(JSON.stringify(amd(256 * 1024 ** 2)[0].evidence), /256,0 MB/);
  assert.deepEqual(amd(undefined), []);
  assert.deepEqual(amd(256 * 1024 ** 2, 'AMD Radeon RX 580'), [], 'placa que não tem o recurso');
  // Nenhum conselho manda pausar atualização ou desligar proteção.
  const all = JSON.stringify(D.BACKGROUND);
  assert.doesNotMatch(all, /pause as atualiza|pausar (as )?atualiza|desativ\w* o (antiv|defender)|desligu\w* o (antiv|defender)/i);
});

test('reconhecimento universal: processadores, placas de vídeo, chipsets e redes reais (varredura de nov/2026)', () => {
  const cpus = [
    ['Intel(R) Core(TM) i7-5820K CPU @ 3.30GHz', /Haswell-E.*LGA2011-3/], ['Intel(R) Core(TM) i9-10980XE CPU @ 3.00GHz', /Cascade Lake-X.*LGA2066/],
    ['Intel(R) Xeon(R) CPU E5-2690 v4 @ 2.60GHz', /Xeon E5-2690 v4 · Broadwell-EP.*LGA2011-3/], ['Intel(R) Xeon(R) W-2245 CPU @ 3.90GHz', /Cascade Lake-W/],
    ['Intel(R) Celeron(R) N4020 CPU @ 1.10GHz', /Celeron N4020 · Gemini Lake/], ['Intel(R) Pentium(R) Gold G6400 CPU @ 4.00GHz', /Pentium Gold G6400 · Comet Lake.*LGA1200/],
    ['Intel(R) Core(TM) m3-7Y30 CPU @ 1.00GHz', /Core m3-7Y30 · Kaby Lake/], ['Intel(R) Atom(TM) x5-Z8350  CPU @ 1.44GHz', /Cherry Trail/],
    ['Intel(R) Core(TM)2 Quad CPU    Q6600  @ 2.40GHz', /Core 2 Quad Q6600/], ['AMD Athlon 3000G with Radeon Vega Graphics', /Athlon 3000G · Zen\+.*AM4/],
    ['AMD A10-7860K Radeon R7, 12 Compute Cores 4C+8G', /A10-7860K · Kaveri.*FM2\+/], ['AMD Phenom(tm) II X4 965 Processor', /Phenom II X4 965 · K10.*AM3/],
    ['AMD Custom APU 0405', /Zen 2, Steam Deck/], ['AMD RYZEN AI MAX+ 395 w/ Radeon 8060S', /Ryzen AI Max\+ 395/], ['Snapdragon(R) X Elite - X1E78100 - Qualcomm(R) Oryon(TM) CPU', /Snapdragon X Elite/]
  ];
  for (const [name, expected] of cpus) assert.match(H.cpuLine(H.decodeCpu({ name, cores: 4, threads: 8 })), expected, name);
  const gpu = (name, vendorId) => H.decodeGpu({ name, vendorId });
  assert.equal(gpu('NVIDIA RTX 4000 Ada Generation', '10DE').workstation, true, 'RTX 4000 Ada não é uma GeForce RTX 40');
  assert.match(gpu('NVIDIA RTX 4000 Ada Generation', '10DE').family, /estação de trabalho/);
  assert.equal(gpu('NVIDIA Quadro P2000', '10DE').architecture, 'Pascal');
  assert.equal(gpu('AMD Radeon 780M Graphics', '1002').architecture, 'RDNA 3');
  assert.equal(gpu('AMD Custom GPU 0405', '1002').integrated, true);
  assert.equal(gpu('Intel(R) Arc(TM) 140V GPU (16GB)', '8086').integrated, true, 'Arc 140V é o vídeo do Lunar Lake');
  assert.equal(gpu('Intel(R) Arc(TM) B580 Graphics', '8086').discrete, true);
  assert.equal(gpu('Qualcomm(R) Adreno(TM) X1-85 GPU', '').integrated, true);
  for (const name of ['OrayIddDriver Device', 'Oculus VirtualMonitor', 'GameViewer Virtual Display Adapter']) assert.equal(gpu(name, '').virtual, true, name);
  assert.equal(gpu('AMD Radeon HD 7700 Series', '1002').legacyDriver, true);
  const chip = (product) => H.decodeChipset(product)?.id || null;
  assert.deepEqual(['P8H61-M LX3 R2.0', 'P8Z77-V LX', 'IPMH310G', 'IH81-MA2-V3', 'AB350 Pro4', 'AB350-Gaming 3', 'GA-78LMT-USB3 6.0', 'M5A78L-M LX3', 'X99-F8', 'X79 Turbo', 'PRO B760M-A WIFI DDR4 (MS-7D99)'].map(chip),
    ['H61', 'Z77', 'H310', 'H81', 'B350', 'B350', '760G', '760G', 'X99', 'X79', 'B760']);
  const giga = (description) => H.decodeNetwork({ description }).gigabitCapable;
  assert.equal(giga('Intel(R) Ethernet Controller I225-V'), true);
  assert.equal(giga('Intel(R) Ethernet Connection I217-V'), true);
  assert.equal(giga('Qualcomm Atheros AR8152/8158 PCI-E Fast Ethernet Controller (NDIS 6.20)'), false);
  assert.equal(giga('Realtek PCIe FE Family Controller'), false);
  // Disco sem tipo informado: o modelo entrega se é SSD ou HD.
  assert.deepEqual(['KINGSTON SA400S37480G', 'CT480BX500SSD1', 'ST1000DM010-2EP102', 'WDC WD10EZEX-08WN4A0', 'Generic Flash Disk'].map((model) => H.decodeDisk({ model }).kind), ['ssd', 'ssd', 'hdd', 'hdd', 'desconhecido']);
  // Plataforma de 4 canais com 2 pentes: avisa que metade fica parada.
  const xeon = H.identify(baseInventory({ cpu: { name: 'Intel(R) Xeon(R) CPU E5-2670 v3 @ 2.30GHz', cores: 12, threads: 24 }, board: { manufacturer: 'HUANANZHI', product: 'X99-F8' } }));
  assert.ok(D.buildFindings({ profile: xeon }).some((item) => item.id === 'mem-quad-incompleto'));
});

test('revisão de 11/11 (2ª rodada): identificações erradas e avisos de memória', () => {
  const line = (name, cores = 4, threads = 8) => H.cpuLine(H.decodeCpu({ name, cores, threads }));
  const cpu = (name) => H.decodeCpu({ name, cores: 4, threads: 8 });
  // "12-core" não faz um Snapdragon virar Intel; o modelo diz se é X Elite ou X Plus.
  assert.match(line('Snapdragon(R) X 12-core X1E80100 @ 3.40 GHz'), /^Qualcomm Snapdragon X Elite X1E80100 · Oryon/);
  assert.match(line('Snapdragon(R) X 10-core X1P64100 @ 3.40 GHz'), /^Qualcomm Snapdragon X Plus/);
  // Canais de memória de verdade: Kaby Lake-X é dual; Xeon E5-24xx/14xx (LGA1356) tem 3.
  assert.equal(cpu('Intel(R) Core(TM) i7-7740X CPU @ 4.30GHz').memoryChannels, 2);
  assert.deepEqual([cpu('Intel(R) Xeon(R) CPU E5-2450 v2 @ 2.50GHz').socket, cpu('Intel(R) Xeon(R) CPU E5-2450 v2 @ 2.50GHz').memoryChannels], ['LGA1356', 3]);
  assert.equal(cpu('Intel(R) Xeon(R) CPU E5-1650 v2 @ 3.50GHz').memoryChannels, 4);
  // Pentium e Celeron numeram diferente.
  assert.match(line('Intel(R) Celeron(R) CPU G3900 @ 2.80GHz'), /Skylake \/ Kaby Lake.*LGA1151/);
  assert.match(line('Intel(R) Celeron(R) CPU G1840 @ 2.80GHz'), /Haswell.*LGA1150/);
  assert.match(line('Intel(R) Pentium(R) CPU G6950 @ 2.80GHz'), /Clarkdale.*LGA1156/);
  assert.match(line('Intel(R) Celeron(R) G6900 CPU @ 3.40GHz'), /Alder Lake.*LGA1700/);
  assert.match(line('Intel(R) Celeron(R) CPU G530 @ 2.40GHz'), /LGA1155/);
  // Atom de netbook não é Alder Lake-N.
  assert.match(line('Intel(R) Atom(TM) CPU N270 @ 1.60GHz'), /Atom N270 · Diamondville/);
  assert.match(line('Intel(R) Atom(TM) CPU N450 @ 1.66GHz'), /Pineview/);
  assert.equal(cpu('Intel(R) Atom(TM) CPU N450 @ 1.66GHz').efficiencyOnly, undefined);
  assert.match(line('Intel(R) Atom(TM) CPU Z3735F @ 1.33GHz'), /Bay Trail/);
  // Athlon antigo não é Zen de notebook; série A com P é notebook.
  assert.match(line('AMD Athlon(tm) 5350 APU with Radeon(tm) R3'), /Kabini.*AM1/);
  assert.equal(cpu('AMD Athlon(tm) 7750 Dual-Core Processor').segment, 'entrada');
  assert.equal(cpu('AMD Athlon(tm) 7750 Dual-Core Processor').zen, undefined);
  assert.equal(cpu('AMD A12-9720P RADEON R7, 12 COMPUTE CORES 4C+8G').segment, 'laptop');
  assert.equal(cpu('AMD A12-9720P RADEON R7, 12 COMPUTE CORES 4C+8G').socket, null);
  // Xeon E-2xxxG tem vídeo integrado.
  assert.equal(cpu('Intel(R) Xeon(R) E-2286G CPU @ 4.00GHz').igpu, true);
  assert.equal(cpu('Intel(R) Xeon(R) E-2236 CPU @ 3.40GHz').igpu, false);
  // Geração dos de baixo consumo.
  assert.match(line('Intel(R) Celeron(R) N5095 @ 2.00GHz'), /Jasper Lake/);
  assert.match(line('Intel(R) Celeron(R) 7305'), /Alder Lake/);
  assert.match(line('Intel(R) Core(TM) M-5Y10c CPU @ 0.80GHz'), /Core M-5Y10 · Broadwell/);
  // Placas de vídeo e chipsets.
  assert.equal(H.decodeGpu({ name: 'NVIDIA GeForce GTX TITAN X', vendorId: '10DE' }).architecture, 'Kepler / Maxwell');
  assert.equal(H.decodeGpu({ name: 'NVIDIA TITAN Xp', vendorId: '10DE' }).architecture, 'Pascal');
  assert.equal(H.shortNames({ gpus: [H.decodeGpu({ name: 'NVIDIA RTX 2000 Ada Generation Laptop GPU', vendorId: '10DE' })] }).gpu, 'RTX 2000 Ada');
  assert.equal(H.decodeGpu({ name: 'Intel(R) Arc(TM) Pro A40 Graphics', vendorId: '8086' }).discrete, true);
  assert.equal(H.decodeGpu({ name: 'Intel(R) UHD Graphics', vendorId: '8086' }).architecture, null, 'UHD sem número: não dá para afirmar a geração');
  assert.deepEqual(['AB350M-Gaming 3', 'AB350N-Gaming WIFI', 'P8P67 PRO', 'P8H67-M'].map((product) => H.decodeChipset(product)?.id), ['B350', 'B350', 'P67', 'H67']);
  // Limite de temperatura dos AMD antes do Ryzen.
  assert.equal(D.tjMaxOf(cpu('AMD FX(tm)-8350 Eight-Core Processor')), 70);
  assert.equal(D.tjMaxOf(cpu('AMD Ryzen 7 5800X3D 8-Core Processor')), 95);
  // Memória: avisos de canais sem contradição.
  const GB = 1024 ** 3;
  const mem = (n, slots) => ({ modules: Array.from({ length: n }, (_, i) => ({ capacity: 8 * GB, speed: 2133, configured: 2133, type: 26, formFactor: 8, locator: ['DIMM_A1', 'DIMM_B1', 'DIMM_C1', 'DIMM_D1'][i] })), slots });
  const ids = (cpuName, n, slots) => D.buildFindings({ profile: H.identify(baseInventory({ cpu: { name: cpuName, cores: 4, threads: 8 }, board: { manufacturer: 'HUANANZHI', product: 'X99-F8' }, memory: mem(n, slots) })) }).map((item) => item.id);
  const xeon = 'Intel(R) Xeon(R) CPU E5-2670 v3 @ 2.30GHz';
  assert.ok(ids(xeon, 2, 8).includes('mem-quad-incompleto'));
  assert.ok(!ids(xeon, 2, 8).includes('mem-canais-ok'), '"dual channel ok" contradiz o aviso de 4 canais');
  assert.ok(!ids(xeon, 2, 2).includes('mem-quad-incompleto'), 'placa de 2 slots não tem como completar');
  assert.ok(!ids(xeon, 1, 8).includes('mem-quad-incompleto'), 'com 1 pente o aviso é o do canal único');
  assert.ok(!ids('Intel(R) Core(TM) i7-7740X CPU @ 4.30GHz', 2, 4).includes('mem-quad-incompleto'), 'Kaby Lake-X é dual');
  // Pentes de tamanhos diferentes aparecem um a um.
  assert.equal(H.memoryLine(H.decodeMemory({ modules: [{ capacity: 8 * GB, type: 26, locator: 'DIMM_A1' }, { capacity: 4 * GB, type: 26, locator: 'DIMM_B1' }] })).split(',')[0], '2 pentes (8 GB + 4 GB)');
});

test('entender o setup: o que cada peça significa e o plano para este PC', () => {
  const profile = H.identify(baseInventory({ cpu: { name: 'AMD Ryzen 7 5700X3D 8-Core Processor', cores: 8, threads: 16 }, memory: { modules: baseInventory().memory.modules, slots: 4, maxBytes: 128 * GB }, nvme: [{ name: 'NVMe', link: { curSpeed: 3, maxSpeed: 4, curWidth: 4, maxWidth: 4 } }], network: [{ description: 'Intel Wi-Fi 6 AX201', up: true, kind: 'wifi', wifi: { signal: 70, standard: '802.11ax', band: 5 } }] }));
  const traits = H.traits(profile);
  assert.ok(traits.cpu.some((line) => /cache 3D/.test(line)) && traits.cpu.some((line) => /soquete AM4: fim de linha/.test(line)));
  assert.ok(!traits.board.some((line) => /cai para PCIe 3.0/.test(line)), 'nota da B550 só aparece com Ryzen derivado de APU');
  assert.ok(traits.memory.some((line) => /DIMM_A2 · .*vendido para 3200 CL16, rodando a 2133/.test(line)), 'cada pente com slot, código e velocidades');
  assert.ok(traits.memory.some((line) => /4 slots, 2 livres; aceita até 128 GB/.test(line)));
  assert.ok(traits.disk.some((line) => /PCIe 3.0 x4 \(aceita 4.0 x4\)/.test(line)));
  const findings = D.buildFindings({ profile });
  const steps = D.plan(profile, findings);
  const ids = steps.map((step) => step.id);
  assert.ok(ids.includes('bios-xmp') && ids.includes('lab-cpu') && ids.includes('lab-nvme') && ids.includes('lab-wifi') && ids.includes('watch-session'));
  assert.ok(!ids.includes('lab-hybrid') && !ids.includes('lab-cooling'), 'nada de núcleos E nem resfriamento de notebook num Ryzen de desktop');
  const laptop = D.plan(H.identify(baseInventory({ cpu: { name: '12th Gen Intel(R) Core(TM) i7-12700H', cores: 14, threads: 20 }, system: { chassis: [10] } })), []).map((step) => step.id);
  assert.ok(laptop.includes('lab-hybrid') && laptop.includes('lab-cooling') && laptop.includes('lab-parking'));
  const linux = D.plan(H.identify({ ...baseInventory(), os: { platform: 'linux', name: 'Ubuntu' } }), []).map((step) => step.id);
  assert.ok(!linux.some((id) => id.startsWith('lab-')), 'o laboratório de energia é do Windows');
  for (const step of steps.filter((item) => item.kind === 'laboratorio')) for (const knob of step.knobs) assert.ok(require('../src/lab-space.js').SPACE.some((entry) => entry.id === knob), `ajuste do laboratório existe: ${knob}`);
});

test('notebook gamer de verdade (simulado): da saída do PowerShell ao relatório, sem quebrar em nenhuma etapa', () => {
  const inventory = Scan.parseInventory(JSON.stringify({
    cpu: { name: '13th Gen Intel(R) Core(TM) i7-13650HX', manufacturer: 'GenuineIntel', cores: 14, threads: 20, baseMHz: 2600, socket: 'U3E1' },
    board: { manufacturer: 'LENOVO', product: 'LNVNB161216' }, bios: { vendor: 'LENOVO', version: 'LPCN49WW', date: '2024-05-10' },
    system: { manufacturer: 'LENOVO', model: '82XV', family: 'Legion 5 15IRX9', mobile: true, chassis: 10 },
    memory: { modules: [{ capacity: 8 * GB, speed: 4800, configured: 4800, manufacturer: 'Samsung', part: 'M425R1GB4BB0-CQKOL', type: 34, formFactor: 12, locator: 'DIMM 0', bank: 'P0 CHANNEL A' }, { capacity: 8 * GB, speed: 4800, configured: 4800, manufacturer: 'Samsung', part: 'M425R1GB4BB0-CQKOL', type: 34, formFactor: 12, locator: 'DIMM 0', bank: 'P0 CHANNEL B' }], slots: 2 },
    gpus: [{ name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vendorId: '10DE', deviceId: '28A0', driverVersion: '32.0.15.6094', driverDate: '2024-08-14', vramBytes: 8 * GB, link: { curSpeed: 1, maxSpeed: 4, curWidth: 8, maxWidth: 8 } }, { name: 'Intel(R) UHD Graphics', vendorId: '8086', driverDate: '2024-03-01' }],
    nvme: { name: 'Controlador NVM Express padrão', link: { curSpeed: 4, maxSpeed: 4, curWidth: 4, maxWidth: 4 } },
    displays: [{ adapter: 'Intel(R) UHD Graphics', name: '', output: 2147483648, width: 2560, height: 1440, hz: 60, maxHz: 165, primary: true }, { adapter: 'NVIDIA GeForce RTX 4060 Laptop GPU', name: 'VG249Q1A', output: 5, width: 1920, height: 1080, hz: 60, maxHz: 165 }],
    disks: { model: 'WD PC SN740 SDDPNQD-1T00-1014', media: 'SSD', bus: 'NVMe', size: 1024209543168, health: 'Healthy', rpm: 0, system: true },
    network: [{ name: 'Wi-Fi', description: 'Intel(R) Wi-Fi 6E AX211 160MHz', up: true, linkMbps: 1201, ndis: 9 }, { name: 'Ethernet', description: 'Realtek Gaming 2.5GbE Family Controller', up: false, linkMbps: 0, ndis: 14 }],
    wlan: 'There is 1 interface on the system:\n    Name                   : Wi-Fi\n    State                  : connected\n    Radio type             : 802.11ax\n    Band                   : 2.4 GHz\n    Channel                : 6\n    Signal                 : 38%\n',
    battery: { designWh: 80, fullWh: 54.4 }, os: { caption: 'Microsoft Windows 11 Home', build: 22631 }
  }));
  const profile = H.identify(inventory, { now: Date.parse('2026-11-11T12:00:00Z') });
  assert.equal(profile.kind, 'laptop');
  assert.equal(profile.cpu.raptorRisk, undefined, 'HX de notebook não entra no aviso de desktop');
  assert.equal(profile.cpu.socket, null, 'soquete "U3E1" não é soquete');
  assert.equal(profile.memory.layout, 'dual', 'canal pelo BankLabel (P0 CHANNEL A/B)');
  assert.equal(profile.memory.type, 'DDR5');
  assert.equal(profile.displays[0].internal, true);
  assert.equal(profile.network[0].wifi.band, 2.4);
  assert.equal(profile.battery.wear, 32);
  const health = Scan.parseHealth(JSON.stringify({ events: { whea: { count: 3 }, wheaIds: { id: 17, count: 3 }, firmwareLimit: { count: 5, last: '2026-11-09T22:00:00Z' } }, fastStartup: 1, lastBoot: '2026-10-30T08:00:00Z', overlayAc: '961cc777-2547-4f9d-8174-7d86181b8a7a', planGuid: null }));
  assert.equal(health.wheaIds.length, 1, 'um item só do PowerShell vira lista');
  const findings = D.buildFindings({ profile, health, facts: { hags: 1, gameMode: 1, historical: 1 }, now: Date.parse('2026-11-11T12:00:00Z') });
  const ids = findings.map((item) => item.id);
  for (const expected of ['gpu-hibrida', 'whea-pcie', 'firmware-limite', 'modo-energia', 'tempo-ligado', 'wifi-sinal', 'wifi-24', 'bateria', 'gpu-hags', 'gravacao-fundo']) assert.ok(ids.includes(expected), `achado esperado: ${expected}`);
  assert.ok(ids.filter((id) => id.startsWith('tela-hz-')).length === 2, 'as duas telas a 60 Hz de 165 Hz');
  assert.ok(!ids.includes('tela-placa-mae'), 'tela interna do notebook no vídeo integrado é normal');
  assert.ok(!ids.includes('gpu-linhas'), 'placa x8 nativa em x8 não é problema');
  const story = D.narrative(profile, findings);
  assert.match(story.identity, /^Notebook com Intel Core i7-13650HX \(Raptor Lake com núcleos P e E\)/);
  const traits = H.traits(profile);
  assert.ok(!traits.cpu.some((line) => /soquete/.test(line)), 'notebook não recebe caminho de upgrade de soquete');
  assert.ok(D.plan(profile, findings).some((step) => step.id === 'lab-cooling'));
  assert.ok(D.healthScore(findings) < 100);
});

/* ---------------- Verificação completa: testes de verdade e a causa provável ---------------- */
test('verificação completa: código da tela azul, desligamentos classificados e o que veio durante os testes', () => {
  assert.deepEqual(D.bugcheckOf('0x1000007e'), { hex: '0x0000007E', name: 'SYSTEM_THREAD_EXCEPTION_NOT_HANDLED', cls: 'driver' }, 'variante 0x1000xxxx vira o código base');
  assert.equal(D.bugcheckOf('0x00000124').cls, 'hardware');
  assert.equal(D.bugcheckOf('0xdeadbeef').name, null, 'código desconhecido fica só com o número');
  assert.equal(D.bugcheckOf(''), null);
  const health = Scan.parseHealth(JSON.stringify({ events: { bugcheck: { count: 2, last: '2026-11-10T20:00:00Z' }, unexpected: { count: 6 } }, bugCodes: [{ code: '0x0000001a', count: 2 }], kpCodes: [{ code: '0x0000001a', count: 2 }], powerLoss: { bugcheck: 2, button: 3, silent: 1 } }));
  assert.deepEqual(health.bugCodes, [{ code: '0x0000001a', count: 2 }], 'a mesma tela azul no 1001 e no 41 conta uma vez');
  const profile = H.identify(baseInventory(), { now: Date.parse('2026-11-11T12:00:00Z') });
  const ids = D.buildFindings({ profile, health, now: Date.parse('2026-11-11T12:00:00Z') }).map((item) => item.id);
  assert.ok(ids.includes('tela-azul') && ids.includes('travou-botao'), 'tela azul e travada pelo botão');
  assert.ok(!ids.includes('desligou-sozinho'), 'um desligamento silencioso só não vira achado (o resto foi tela azul ou botão)');
  const during = D.buildFindings({ profile, during: { whea: 2, tdr: 1, disk: 0 } }).map((item) => item.id);
  assert.ok(during.includes('teste-whea') && during.includes('teste-tdr') && !during.includes('teste-disco'));
});

test('verificação completa: memória, placa de vídeo, disco e rede medidos viram achados certos', () => {
  const profile = H.identify(baseInventory(), { now: Date.parse('2026-11-11T12:00:00Z') });
  const ids = (extra) => D.buildFindings({ profile, ...extra }).map((item) => item.id);
  assert.ok(ids({ memtest: { testedMB: 2048, passes: 9, errors: 3, samples: [{ bits: 1 }] } }).includes('mem-teste-erros'));
  assert.ok(ids({ memtest: { testedMB: 2048, passes: 9, errors: 0 } }).includes('mem-teste-ok'));
  assert.ok(!ids({ memtest: { testedMB: 2048, passes: 1, errors: 0 } }).includes('mem-teste-ok'), 'uma passada só não prova nada');
  const hot = D.summarizeGpuStress({ samples: [70, 78, 83, 86, 87, 87].map((temp, i) => ({ temp, clock: 1900 - i * 40, limits: { thermal: i >= 3 } })), seconds: 45 });
  assert.equal(hot.tempPeak, 87);
  assert.ok(hot.dropPct > 6);
  assert.ok(ids({ gpuStress: hot }).includes('gpu-calor'));
  assert.ok(ids({ gpuStress: D.summarizeGpuStress({ samples: [{ temp: 61, clock: 1800 }, { temp: 66, clock: 1800 }] }) }).includes('gpu-temp-ok'));
  assert.ok(ids({ diskTest: { seqWriteMBs: 90, sizeMB: 256, latency: { p50Ms: 2, maxMs: 40 } } }).includes('disco-lento'), 'NVMe gravando a 90 MB/s');
  assert.ok(ids({ diskTest: { seqWriteMBs: 1800, sizeMB: 256, latency: { p50Ms: 0.4, maxMs: 900 } } }).includes('disco-engasgos'));
  const stable = { gateway: D.summarizePings([1, 1.1, 1, 0.9], 0), internet: D.summarizePings([15, 16, 15, 14, 15], 0) };
  assert.ok(ids({ network: stable }).includes('rede-ok'));
  const lossy = { gateway: D.summarizePings([1, 1.1, 1, 0.9], 0), internet: D.summarizePings(Array(90).fill(20), 10) };
  const lossyFinding = D.buildFindings({ profile, network: lossy }).find((item) => item.id === 'rede-perda');
  assert.match(lossyFinding.detail, /depois dele/, 'roteador limpo: a perda é da operadora');
  assert.ok(ids({ network: { gateway: D.summarizePings([2, 2], 0), internet: D.summarizePings([], 30) } }).includes('rede-sem-internet'));
  const doctor = { checks: [{ id: 'dns', level: 'problema', title: 'O DNS da sua rede está lento', detail: 'x', fix: 'dns-publico' }], fixes: [{ id: 'dns-publico', provider: 'cloudflare', label: 'Usar o DNS da Cloudflare', admin: true }] };
  const dns = D.buildFindings({ profile, network: { ...stable, doctor } }).find((item) => item.id === 'rede-dns');
  assert.deepEqual([dns.action.netFix.id, dns.action.netFix.provider], ['dns-publico', 'cloudflare'], 'a correção da rede vai junto, pronta para o botão');
});

test('verificação completa: drivers por função (sem placas virtuais) e driver genérico ou antigo', () => {
  const now = Date.parse('2026-11-11T12:00:00Z');
  const list = Scan.parseDrivers(JSON.stringify([
    { name: 'Realtek PCIe GbE Family Controller', cls: 'NET', provider: 'Microsoft', maker: 'Realtek', version: '10.1', date: '2023-01-01', signed: true },
    { name: 'Intel(R) Wi-Fi 6 AX201 160MHz', cls: 'NET', provider: 'Intel', maker: 'Intel Corporation', version: '22.1', date: '2020-02-01', signed: true },
    { name: 'WAN Miniport (IP)', cls: 'NET', provider: 'Microsoft', maker: 'Microsoft', version: '10.0', date: '2006-06-21', signed: true },
    { name: 'Hyper-V Virtual Ethernet Adapter', cls: 'NET', provider: 'Microsoft', version: '10.0', date: '2006-06-21', signed: true },
    { name: 'NVIDIA GeForce RTX 3060', cls: 'DISPLAY', provider: 'NVIDIA', version: '32.0', date: '2026-09-01', signed: true },
    { name: 'Realtek High Definition Audio', cls: 'MEDIA', provider: 'Realtek', version: '6.0', date: '2018-01-01', signed: true },
    { name: 'NVIDIA High Definition Audio', cls: 'MEDIA', provider: 'NVIDIA', version: '1.4', date: '2026-01-01', signed: true },
    { name: 'Velho RGB Controller', cls: 'SYSTEM', provider: 'Desconhecido', version: '1.0', date: '2015-01-01', signed: false }
  ]));
  const drivers = D.summarizeDrivers(list, now);
  assert.deepEqual(drivers.groups.net.map((item) => item.name), ['Realtek PCIe GbE Family Controller', 'Intel(R) Wi-Fi 6 AX201 160MHz'], 'WAN Miniport e Hyper-V ficam de fora');
  assert.deepEqual(drivers.groups.audio.map((item) => item.name), ['Realtek High Definition Audio'], 'áudio do HDMI da placa de vídeo não é o áudio do PC');
  const ids = D.buildFindings({ profile: H.identify(baseInventory(), { now }), drivers }).map((item) => item.id);
  assert.ok(ids.includes('driver-rede-generico-Realtek PCIe GbE Family Controller'));
  assert.ok(ids.includes('driver-rede-antigo-Intel(R) Wi-Fi 6 AX201 160MHz'));
  assert.ok(ids.includes('driver-audio-antigo') && ids.includes('driver-sem-assinatura'));
});

test('verificação completa: a causa provável junta as pistas (e não inventa sem sintoma)', () => {
  const now = Date.parse('2026-11-11T12:00:00Z');
  const xmp = H.identify(baseInventory({ memory: { modules: [
    { capacity: 8 * GB, speed: 3600, configured: 3600, part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_A2' },
    { capacity: 8 * GB, speed: 3600, configured: 3600, part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_B2' }], slots: 4 } }), { now });
  assert.equal(D.memoryOverclocked(xmp.memory), true, '3600 MT/s em DDR4 é acima do padrão');
  const crash = (extra = {}) => Scan.parseHealth(JSON.stringify({ events: { bugcheck: { count: 3 } }, bugCodes: [{ code: '0x0000001a', count: 2 }, { code: '0x00000050', count: 1 }], ...extra }));
  const memory = D.buildFindings({ profile: xmp, health: crash(), memtest: { testedMB: 2048, passes: 8, errors: 4 }, now });
  assert.equal(memory[0].id, 'causa-memoria', 'a causa provável vem no topo');
  assert.equal(memory[0].confidence, 'alta');
  assert.equal(memory[0].diagnosis.fix, 'bios-memoria');
  assert.ok(memory[0].evidence.some((line) => /MEMORY_MANAGEMENT/.test(line)) && memory[0].evidence.some((line) => /teste de memória/.test(line)));
  const plain = H.identify(baseInventory(), { now });
  const video = D.buildFindings({ profile: plain, health: Scan.parseHealth(JSON.stringify({ events: { tdr: { count: 4 } }, bugCodes: [{ code: '0x00000116', count: 1 }] })), now });
  assert.equal(video[0].id, 'causa-video');
  const power = D.buildFindings({ profile: plain, health: Scan.parseHealth(JSON.stringify({ events: { unexpected: { count: 3 } }, powerLoss: { silent: 3, button: 0, bugcheck: 0 } })), gpuStress: D.summarizeGpuStress({ samples: [{ temp: 64, clock: 1800, power: 230 }] }), now });
  assert.equal(power[0].id, 'causa-fonte', 'desligou sem tela azul e sem calor: fonte ou tomada');
  const hot = D.buildFindings({ profile: plain, health: Scan.parseHealth(JSON.stringify({ events: { unexpected: { count: 3 } }, powerLoss: { silent: 3 } })), load: { multiSeconds: 75, clock: { dropPct: 14 }, temps: { cpuPeak: 99 }, limits: {} }, now });
  assert.equal(hot[0].id, 'causa-calor', 'desligou sozinho com o processador freando por calor');
  const disk = D.buildFindings({ profile: plain, health: Scan.parseHealth(JSON.stringify({ events: { bugcheck: { count: 1 }, disk: { count: 3 }, storReset: { count: 2 } }, bugCodes: [{ code: '0x0000007a', count: 1 }] })), now });
  assert.equal(disk[0].id, 'causa-disco');
  const healthy = D.buildFindings({ profile: xmp, health: Scan.parseHealth(JSON.stringify({ events: {} })), memtest: { testedMB: 2048, passes: 8, errors: 0 }, now });
  assert.ok(!healthy.some((item) => item.id.startsWith('causa-') && item.id !== 'causa-engasgos'), 'sem sintoma, sem causa (XMP ligado e estável não é problema)');
});

test('correção: todo achado que pede ação tem um caminho para o botão do app', () => {
  // Um PC com tudo de errado ao mesmo tempo: cada achado que não é "ok"/"info" precisa de algo que o botão faça.
  const now = Date.parse('2026-11-11T12:00:00Z');
  const profile = H.identify(baseInventory({ displays: [{ adapter: 'NVIDIA GeForce RTX 3060', name: 'VG27AQ', width: 2560, height: 1440, hz: 60, maxHz: 165 }] }), { now });
  const health = Scan.parseHealth(JSON.stringify({ events: { bugcheck: { count: 2 }, unexpected: { count: 5 }, tdr: { count: 3 }, disk: { count: 2 }, ntfs: { count: 1 }, firmwareLimit: { count: 2 }, updateFail: { count: 4 }, lowMemory: { count: 2 }, wheaIds: [{ id: 19, count: 2 }, { id: 17, count: 1 }] }, bugCodes: [{ code: '0x00000124', count: 2 }], powerLoss: { silent: 3, button: 2 }, rebootPending: { update: true }, lastBoot: '2026-10-01T00:00:00Z', plan: 'a1841308-3541-4fab-bc81-f71556f20b4a', problemDevices: [{ name: 'Dispositivo PCI', code: 28 }] }));
  const findings = D.buildFindings({ profile, health, facts: { hags: 1, gameMode: 0, historical: 1 }, now,
    memtest: { testedMB: 1024, passes: 5, errors: 2 }, gpuStress: D.summarizeGpuStress({ samples: [80, 84, 86, 88].map((temp, i) => ({ temp, clock: 1900 - i * 80, limits: { thermal: i > 0 } })) }),
    diskTest: { seqWriteMBs: 60, sizeMB: 256, latency: { p50Ms: 5, maxMs: 2000 } }, network: { gateway: D.summarizePings([30, 60, 90, 20], 1), internet: D.summarizePings([40, 120, 45, 200, 42], 1) },
    during: { whea: 1, tdr: 1, disk: 1 }, drives: [{ driveLetter: 'C', system: true, sizeBytes: 5e11, freeBytes: 1e10 }], startup: Array.from({ length: 20 }, (_, i) => ({ name: `App ${i}` })) });
  const routed = new Set(['reinicio-pendente', 'tempo-ligado', 'update-falhou', 'x3d-gamebar', 'mem-xmp', 'gpu-rebar', 'gpu-rebar-arc', 'bios-antiga', 'raptor-bios', 'am5-bios', 'disco-cheio', 'tela-azul', 'whea', 'whea-fatal', 'desligou-sozinho', 'mem-travada', 'crashes', 'disco-ntfs', 'disco-erros', 'driver-video-travou', 'crash-driver-video', 'gpu-sem-driver', 'gpu-legado', 'gpu-hibrida', 'pc-ocupado', 'memoria-acabando', 'mem-teste-erros', 'teste-tdr', 'teste-disco', 'disco-lento', 'gravacao-fundo', 'modo-jogo', 'gpu-hags', 'plano-economia', 'modo-energia', 'mem-sem-paginacao', 'inicializacao']);
  const missing = findings.filter((item) => !['ok', 'info'].includes(item.severity) && !item.id.startsWith('causa-') && !routed.has(item.id) && !item.action?.how && !item.action?.goto && !item.action?.settings && !item.action?.netFix && !item.action?.taskManager);
  assert.deepEqual(missing.map((item) => item.id), [], 'achados sem nenhum botão possível');
  assert.ok(findings.filter((item) => item.id.startsWith('causa-')).every((item) => item.diagnosis?.fix), 'toda causa provável diz qual correção usar');
});
