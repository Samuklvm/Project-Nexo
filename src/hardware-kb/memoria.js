/*
 * Memória: parte de src/hardware-kb.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['hardware-kb/memoria'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, porIdioma } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { ageDays, cleanName, finite, str } = ctx;
  /* ======================================================================================================
   * Memória
   * ==================================================================================================== */
  const MEM_TYPES = { 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 27: 'LPDDR', 28: 'LPDDR2', 29: 'LPDDR3', 30: 'LPDDR4', 34: 'DDR5', 35: 'LPDDR5' };
  const STANDARD_SPEEDS = [1333, 1600, 1866, 2133, 2400, 2666, 2933, 3000, 3200, 3333, 3466, 3600, 3733, 3866, 4000, 4133, 4266, 4400, 4600, 4800, 5200, 5600, 6000, 6200, 6400, 6600, 6800, 7000, 7200, 7600, 8000, 8200, 8400];
  const SPEED_FROM_TWO = { 16: 1600, 18: 1866, 21: 2133, 24: 2400, 26: 2666, 29: 2933, 30: 3000, 32: 3200, 33: 3333, 34: 3466, 36: 3600, 37: 3733, 38: 3866, 40: 4000, 42: 4266, 44: 4400, 46: 4600, 48: 4800, 52: 5200, 55: 5600, 56: 5600, 60: 6000, 62: 6200, 64: 6400, 66: 6600, 68: 6800, 72: 7200, 76: 7600, 80: 8000 };
  const SAMSUNG_CODES = { CPB: 2133, CRC: 2400, CTD: 2666, CVF: 2933, CWE: 3200 };
  const HYNIX_CODES = { TF: 2133, UH: 2400, VK: 2666, WM: 2933, XN: 3200 };

  /**
   * Velocidade nominal (a da caixa, com XMP/EXPO) pelo código do pente. `jedec: true` = pente sem perfil XMP/EXPO
   * (Samsung, SK Hynix, Micron de fábrica, Kingston ValueRAM, Crucial CT): o nominal é o que ele roda sem ajuste.
   */
  function ratedFromPart(partRaw) {
    const part = str(partRaw, 40).toUpperCase().replace(/\s+/g, '');
    if (!part || /^(0+|UNDEFINED|NOTAVAILABLE|PARTNUM\d*|MODULEPARTNUMBER\d*)$/.test(part)) return null;
    let m = part.match(/^F[345]-(\d{4})([CJU])(\d{2}|\d(?=\D))/); // G.Skill: F4-3200C16, F5-6000J3038 (CL30), F3-1600C9D (CL9)
    if (m) return { speed: Number(m[1]), cl: Number(m[3]), brand: 'G.Skill', jedec: false };
    m = part.match(/^CM[A-Z]{1,5}\d+GX[345]M\d[A-Z](\d{4})C(\d{2})/); // Corsair
    if (m) return { speed: Number(m[1]), cl: Number(m[2]), brand: 'Corsair', jedec: false };
    m = part.match(/^KF([345])(\d{2})C(\d{2})/); // Kingston Fury
    if (m && SPEED_FROM_TWO[m[2]]) return { speed: m[1] === '5' && m[2] === '56' ? 5600 : SPEED_FROM_TWO[m[2]], cl: Number(m[3]), brand: 'Kingston Fury', jedec: false };
    m = part.match(/^KHX(\d{4})C(\d{1,2})(?!\d)/); // HyperX antigo: KHX2666C16, KHX1600C10D3
    if (m) return { speed: Number(m[1]), cl: Number(m[2]), brand: 'Kingston HyperX', jedec: false };
    m = part.match(/^HX[34](\d{2})C(\d{2})/); // HyperX
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: Number(m[2]), brand: 'HyperX', jedec: false };
    m = part.match(/^KVR(\d{2})[A-Z](\d{2})/); // Kingston ValueRAM (sem XMP)
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: Number(m[2]), brand: 'Kingston', jedec: true };
    m = part.match(/^BL(?:\d)?K?\d+G(\d{2})C(\d{2})/); // Crucial Ballistix
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: Number(m[2]), brand: 'Crucial Ballistix', jedec: false };
    m = part.match(/^BLS?(?:\d?K)?\d+G4D(\d{2,3})/); // Ballistix Sport: BLS8G4D30AESBK = 3000, BLS8G4D240FSB = 2400
    if (m) { const speed = m[1].length === 3 ? { 213: 2133, 240: 2400, 266: 2666, 300: 3000, 320: 3200 }[m[1]] : SPEED_FROM_TWO[m[1]]; if (speed) return { speed, cl: null, brand: 'Crucial Ballistix', jedec: false }; }
    m = part.match(/^CP(?:\d?K)?\d+G(?:5)?(\d{2})C(\d{2})/); // Crucial Pro DDR5 (com XMP/EXPO)
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: Number(m[2]), brand: 'Crucial Pro', jedec: false };
    m = part.match(/^C[TP](?:\dK)?\d+G4[A-Z]{2,5}(\d{3})/); // Crucial DDR4 de fábrica: 266 = 2666, 320 = 3200
    if (m) { const speed = { 213: 2133, 240: 2400, 266: 2666, 293: 2933, 320: 3200 }[m[1]]; if (speed) return { speed, cl: null, brand: 'Crucial', jedec: true }; }
    m = part.match(/^C[TP](?:\dK)?\d+G4[A-Z]{2,5}(\d{2})/);
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: null, brand: 'Crucial', jedec: true };
    m = part.match(/^CT(?:\dK)?\d+G(\d{2})C(\d{2})/); // Crucial DDR5 de fábrica: CT16G48C40U5 = 4800 CL40
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: Number(m[2]), brand: 'Crucial', jedec: true };
    m = part.match(/^A([XD])([45])[US](\d{4})(?:C(\d{2})|\d{1,2}G(\d{2}))?/); // ADATA/XPG: AX4U32008G16A = 3200 CL16; AD4U32008G22 = 3200 CL22 (sem XMP)
    if (m && STANDARD_SPEEDS.includes(Number(m[3]))) return { speed: Number(m[3]), cl: Number(m[4] || m[5]) || null, brand: m[1] === 'X' ? 'ADATA XPG' : 'ADATA', jedec: m[1] === 'D' };
    m = part.match(/^GR(\d{4})D[345]\d{2}L(\d{2})/) || part.match(/^IR-?X?(\d{4})D[345]\d{2}L(\d{2})/); // Goodram e IRDM: GR3200D464L22S = 3200 CL22
    if (m && STANDARD_SPEEDS.includes(Number(m[1]))) return { speed: Number(m[1]), cl: Number(m[2]), brand: /^GR/.test(part) ? 'Goodram' : 'Goodram IRDM', jedec: /^GR/.test(part) };
    m = part.match(/^PSD[345]\d{1,2}G(\d{4})/); // Patriot Signature (sem XMP): PSD48G266681 = 2666
    if (m && STANDARD_SPEEDS.includes(Number(m[1]))) return { speed: Number(m[1]), cl: null, brand: 'Patriot', jedec: true };
    m = part.match(/^ACR(\d{2})D[345]/); // Apacer: ACR26D4S9S8ME = 2666
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: null, brand: 'Apacer', jedec: true };
    m = part.match(/^NT[A-Z]*D[345]P(\d{2})/); // Netac: NTBSD4P32SP = 3200
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: null, brand: 'Netac', jedec: true };
    m = part.match(/^MTC[A-Z0-9]{4,14}?S1[A-Z]{2}(\d{2})/); // Micron DDR5: MTC8C1084S1SC48BA1 = 4800
    if (m && SPEED_FROM_TWO[m[1]]) return { speed: SPEED_FROM_TWO[m[1]], cl: null, brand: 'Micron', jedec: true };
    m = part.match(/^M[34]\d{2}R[A-Z0-9]{5,9}-C(QK|WM|SB)/); // Samsung DDR5: -CQK = 4800, -CWM = 5600
    if (m) return { speed: { QK: 4800, WM: 5600, SB: 6400 }[m[1]], cl: null, brand: 'Samsung', jedec: true };
    m = part.match(/^M[34]\d{2}[A-Z0-9]{6,9}-(C[A-Z]{2})/); // Samsung
    if (m && SAMSUNG_CODES[m[1]]) return { speed: SAMSUNG_CODES[m[1]], cl: null, brand: 'Samsung', jedec: true };
    m = part.match(/^HMA[A-Z0-9]{6,12}-([A-Z]{2})/); // SK Hynix DDR4
    if (m && HYNIX_CODES[m[1]]) return { speed: HYNIX_CODES[m[1]], cl: null, brand: 'SK Hynix', jedec: true };
    m = part.match(/^(?:MTA)?\d?ATF[A-Z0-9]{4,12}-(\d)G(\d)/) || part.match(/^MTA[A-Z0-9]{6,14}-(\d)G(\d)/); // Micron (com ou sem o prefixo MTA)
    if (m) { const speed = { '21': 2133, '24': 2400, '26': 2666, '29': 2933, '32': 3200 }[`${m[1]}${m[2]}`]; if (speed) return { speed, cl: null, brand: 'Micron', jedec: true }; }
    m = part.match(/^PV[A-Z]?[45]\d{2}G(\d{3})C(\d)/); // Patriot: PVS416G320C6K = 3200 CL16
    if (m) { const speed = { 266: 2666, 300: 3000, 320: 3200, 360: 3600, 400: 4000, 560: 5600, 600: 6000, 640: 6400 }[m[1]]; if (speed) return { speed, cl: Number(`1${m[2]}`), brand: 'Patriot', jedec: false }; }
    // Genérico: TeamGroup, Lexar, Ramaxel, Rise e outros põem a velocidade inteira no código. A latência só conta com a
    // letra na frente (3200HC16, 3200C22, 3200CL16): "3200D464" não é CL46.
    const brand = [[/^(TLZ|TF\d|FF\d|TED|TDP|TTZ|TCD|CTCED|FLB|FLR|TPD|TLRD|TXBD)/, 'TeamGroup'], [/^LD[345]/, 'Lexar'], [/^RM[SA]/, 'Ramaxel'], [/^(99U5|9905|9965)/, 'Kingston']].find(([pattern]) => pattern.test(part))?.[1] || null;
    for (const speed of [...STANDARD_SPEEDS].reverse()) {
      if (new RegExp(`(?<!\\d)${speed}(?!\\d)`).test(part)) { const cl = part.match(new RegExp(`${speed}(?:HC|CL|C)(\\d{2})`)); return { speed, cl: cl ? Number(cl[1]) : null, brand, jedec: cl ? false : null, generic: true }; }
    }
    return null;
  }

  /** Canal do pente pelo nome do slot ("DIMM_A2", "ChannelB-DIMM0", "P0 CHANNEL A", "DDR4_B1"). */
  function channelOf(locator, bank) {
    const text = `${str(locator, 60)} ${str(bank, 60)}`.toUpperCase();
    // DDR5 na Intel 12ª+: "Controller0-ChannelA" e "Controller1-ChannelA" são canais diferentes.
    const controller = text.match(/CONTROLLER\s*(\d)/);
    const prefix = controller ? `C${controller[1]}` : '';
    let m = text.match(/CHANNEL\s*[-_]?\s*([A-H])\b/);
    if (m) return prefix + m[1];
    m = text.match(/CHANNEL\s*(\d)/);
    if (m) return String.fromCharCode(65 + Number(m[1]));
    m = text.match(/(?:DIMM|DDR\d)[\s_-]*([A-H])\s*[-_]?\d/);
    if (m) return m[1];
    m = text.match(/(?:^|\s)([A-H])\d(?:\s|$|_)/);
    if (m) return m[1];
    return null;
  }

  function decodeMemory(memory, cpu) {
    const raw = memory && typeof memory === 'object' ? memory : {};
    const modules = (Array.isArray(raw.modules) ? raw.modules : []).filter((module) => module && finite(module.capacity) && module.capacity > 0).slice(0, 16).map((module) => {
      const rated = ratedFromPart(module.part);
      const spd = finite(module.speed) && module.speed > 200 ? module.speed : null;
      const configured = finite(module.configured) && module.configured > 200 ? module.configured : null;
      return {
        slot: str(module.locator, 40) || null, bank: str(module.bank, 40) || null, channel: channelOf(module.locator, module.bank),
        capacityBytes: module.capacity, maker: str(module.manufacturer, 40) || rated?.brand || null, part: str(module.part, 40) || null,
        type: MEM_TYPES[module.type] || null, spd, configured, rated: rated?.speed || spd, ratedSource: rated?.speed ? 'codigo' : spd ? 'pente' : null,
        cl: rated?.cl || null, jedec: rated ? rated.jedec : null, formFactor: module.formFactor === 12 ? 'SODIMM' : module.formFactor === 8 ? 'DIMM' : null
      };
    });
    const totalBytes = modules.reduce((sum, module) => sum + module.capacityBytes, 0) || (finite(raw.totalBytes) ? raw.totalBytes : null);
    const type = modules.find((module) => module.type)?.type || null;
    const soldered = modules.length > 0 && modules.every((module) => !module.formFactor) && /^LP/.test(type || '');
    const channels = modules.length && modules.every((module) => module.channel) ? new Set(modules.map((module) => module.channel)).size : null;
    let layout = 'desconhecido';
    if (modules.length === 1 && !soldered) layout = 'single';
    else if (channels === 1 && modules.length >= 2) layout = 'same-channel';
    else if (channels !== null && channels >= 4) layout = 'quad';
    else if (channels === 2 || channels === 3) layout = 'dual';
    else if (soldered && modules.length >= 2) layout = 'dual';
    if (cpu?.efficiencyOnly && layout !== 'single') layout = 'single-by-design';
    const configured = Math.min(...modules.map((module) => module.configured).filter(finite)) || null;
    const rated = Math.min(...modules.map((module) => module.rated).filter(finite)) || null;
    const xmpKnown = modules.some((module) => module.jedec === false && module.ratedSource === 'codigo');
    const mixed = new Set(modules.map((module) => `${module.part}|${module.capacityBytes}`)).size > 1;
    const slots = finite(raw.slots) && raw.slots > 0 && raw.slots <= 16 ? raw.slots : null;
    return {
      totalBytes, type, modules, soldered, layout, channels, slots, freeSlots: slots !== null ? Math.max(0, slots - modules.length) : null,
      configured: finite(configured) ? configured : null, rated: finite(rated) ? rated : null, cl: modules.find((module) => module.cl)?.cl || null,
      belowRated: finite(configured) && finite(rated) && configured < rated - 50, xmpKnown, mixed,
      maxBytes: finite(raw.maxBytes) && raw.maxBytes > 0 ? raw.maxBytes : null
    };
  }

  /* ======================================================================================================
   * Placa de vídeo
   * ==================================================================================================== */
  const NV_FAMILIES = porIdioma(() => [
    [/RTX\s*50\d{2}/i, { family: 'GeForce RTX 50', architecture: 'Blackwell', year: 2025, rebar: true, features: [t('cortex.hw.mem.dlss4GeracaoVariosQuadros'), 'Reflex', 'AV1'] }],
    [/RTX\s*40\d{2}/i, { family: 'GeForce RTX 40', architecture: 'Ada Lovelace', year: 2022, rebar: true, features: [t('cortex.hw.mem.dlss3GeracaoQuadros'), 'Reflex', 'AV1'] }],
    [/RTX\s*30\d{2}/i, { family: 'GeForce RTX 30', architecture: 'Ampere', year: 2020, rebar: true, features: ['DLSS 2', 'Reflex'] }],
    [/RTX\s*20\d{2}/i, { family: 'GeForce RTX 20', architecture: 'Turing', year: 2018, rebar: false, features: ['DLSS 2', 'Reflex'] }],
    [/GTX\s*16\d{2}/i, { family: 'GeForce GTX 16', architecture: t('cortex.hw.mem.turingSemRtx'), year: 2019, rebar: false, features: ['Reflex'] }],
    [/GTX\s*10\d{2}|GT\s*10\d{2}/i, { family: 'GeForce GTX 10', architecture: 'Pascal', year: 2016, rebar: false, features: [], legacyDriver: true }],
    [/GTX\s*9\d{2}|GTX\s*750/i, { family: 'GeForce GTX 900', architecture: 'Maxwell', year: 2014, rebar: false, features: [], legacyDriver: true }],
    [/GTX\s*[67]\d{2}|GT\s*[67]\d{2}/i, { family: 'GeForce 600/700', architecture: 'Kepler', year: 2012, rebar: false, features: [], legacyDriver: true }],
    [/\bMX\s*\d{3}/i, { family: 'GeForce MX', architecture: null, year: 2018, rebar: false, features: [], entry: true }]
  ], []);
  const AMD_FAMILIES = porIdioma(() => [
    [/RX\s*9\d{3}/i, { family: 'Radeon RX 9000', architecture: 'RDNA 4', year: 2025, rebar: true, features: ['FSR 4', 'Anti-Lag 2', 'AV1'] }],
    [/RX\s*7\d{3}/i, { family: 'Radeon RX 7000', architecture: 'RDNA 3', year: 2022, rebar: true, features: [t('cortex.hw.mem.fsr3GeracaoQuadros'), 'Anti-Lag 2', 'AV1'] }],
    [/RX\s*6\d{3}/i, { family: 'Radeon RX 6000', architecture: 'RDNA 2', year: 2020, rebar: true, features: ['FSR 3', 'Smart Access Memory'] }],
    [/RX\s*5\d{3}/i, { family: 'Radeon RX 5000', architecture: 'RDNA', year: 2019, rebar: false, features: ['FSR'] }],
    [/Vega\s*(?:56|64)|Radeon\s+VII/i, { family: 'Radeon Vega', architecture: 'GCN 5', year: 2017, rebar: false, features: ['FSR'] }],
    [/RX\s*[45]\d{2}\b/i, { family: 'Radeon RX 400/500', architecture: 'Polaris', year: 2016, rebar: false, features: ['FSR'] }],
    [/R[579]\s*\d{3}/i, { family: 'Radeon R5/R7/R9', architecture: 'GCN', year: 2013, rebar: false, features: [], legacyDriver: true }],
    [/HD\s*[78]\d{3}/i, { family: 'Radeon HD 7000/8000', architecture: 'GCN 1', year: 2012, rebar: false, features: [], legacyDriver: true }],
    [/HD\s*[56]\d{3}/i, { family: 'Radeon HD 5000/6000', architecture: 'TeraScale', year: 2010, rebar: false, features: [], legacyDriver: true }],
    [/Pro\s+W7\d{3}/i, { family: t('cortex.hw.mem.radeonProW7000EstacaoTrabalho'), architecture: 'RDNA 3', year: 2023, rebar: true, features: ['AV1'], workstation: true }],
    [/Pro\s+W6\d{3}/i, { family: t('cortex.hw.mem.radeonProW6000EstacaoTrabalho'), architecture: 'RDNA 2', year: 2021, rebar: true, features: [], workstation: true }],
    [/Pro\s+W5\d{3}/i, { family: t('cortex.hw.mem.radeonProW5000EstacaoTrabalho'), architecture: 'RDNA', year: 2019, rebar: false, features: [], workstation: true }],
    [/Pro\s+WX\s*\d{4}/i, { family: t('cortex.hw.mem.radeonProWxEstacaoTrabalho'), architecture: 'Polaris', year: 2016, rebar: false, features: [], workstation: true }]
  ], []);
  // Placas de estação de trabalho da NVIDIA (vêm antes das GeForce: "RTX 4000 Ada" não é uma RTX 40 de jogo).
  const NV_PRO = [
    [/RTX\s+\d{4}\s+Ada/i, { get family() { return t('cortex.hw.mem.nvidiaRtxAdaEstacaoTrabalho'); }, architecture: 'Ada Lovelace', year: 2023, rebar: true, features: ['DLSS 3', 'AV1'], workstation: true }],
    [/RTX\s+A\d{3,4}/i, { get family() { return t('cortex.hw.mem.nvidiaRtxSerieEstacaoTrabalho'); }, architecture: 'Ampere', year: 2021, rebar: null, features: ['DLSS 2'], workstation: true }],
    [/Quadro\s+RTX|Quadro\s+T\d|\bT(400|600|1000|1200|2000)\b|TITAN\s+RTX/i, { family: 'Quadro / NVIDIA T (Turing)', architecture: 'Turing', year: 2018, rebar: false, features: [], workstation: true }],
    [/GTX\s+TITAN/i, { family: 'GeForce GTX TITAN (Kepler/Maxwell)', architecture: 'Kepler / Maxwell', year: 2013, rebar: false, features: [], legacyDriver: true }],
    [/Quadro\s+P\d|TITAN\s+Xp\b|NVIDIA\s+TITAN\s+X\b/i, { family: 'Quadro / TITAN (Pascal)', architecture: 'Pascal', year: 2016, rebar: false, features: [], workstation: true, legacyDriver: true }],
    [/Quadro\s+(K|M)\d/i, { family: 'Quadro (Kepler/Maxwell)', architecture: 'Kepler / Maxwell', year: 2013, rebar: false, features: [], workstation: true, legacyDriver: true }],
    [/TITAN\s+V\b/i, { family: 'TITAN V', architecture: 'Volta', year: 2017, rebar: false, features: [], workstation: true }]
  ];
  // Vídeo integrado da AMD pela família (o nome diz a geração).
  const AMD_IGPU = [
    [/Radeon\s+(8060S|8050S|8040S|890M|880M|860M|840M|820M)/i, { get family() { return t('cortex.hw.mem.radeonIntegradaRdna35'); }, architecture: 'RDNA 3.5', year: 2024, features: ['FSR 3', 'AV1'] }],
    [/Radeon\s+(780M|760M|740M)/i, { get family() { return t('cortex.hw.mem.radeonIntegradaRdna3'); }, architecture: 'RDNA 3', year: 2023, features: ['FSR 3', 'AV1'] }],
    [/Radeon\s+(680M|660M|610M)|Custom GPU 0(405|932)/i, { get family() { return t('cortex.hw.mem.radeonIntegradaRdna2'); }, architecture: 'RDNA 2', year: 2022, features: ['FSR'] }],
    [/Vega\s*\d+/i, { get family() { return t('cortex.hw.mem.radeonVegaIntegrada'); }, architecture: 'GCN 5 (Vega)', year: 2018, features: ['FSR'] }]
  ];
  const INTEGRATED = /Custom GPU 0(405|932)|Adreno|UHD Graphics|HD Graphics|Iris|Intel\(?R?\)?\s*Graphics|Radeon(?:\(TM\))?\s+RX\s+Vega\s+\d+\s+Graphics|Radeon(?:\(TM\))?\s+R[2-7]\s+Graphics|Arc(?:\(TM\))?\s+(?:\d{3}V\s+)?(?:GPU|Graphics)$|Radeon(?:\(TM\))?\s+Graphics|Radeon\s+Vega\s+\d+\s+Graphics|Radeon(?:\(TM\))?\s+\d{3}M|Radeon\s+\d{4}S|Vega\s+\d\b/i;

  /** Link PCIe: geração atual/máxima (1 = 2,5 GT/s … 5 = 32 GT/s) e linhas atuais/máximas. */
  function decodeLink(link) {
    if (!link || typeof link !== 'object') return null;
    const n = (value, max) => (finite(value) && value >= 1 && value <= max ? value : null);
    const out = { gen: n(link.curSpeed, 6), maxGen: n(link.maxSpeed, 6), width: n(link.curWidth, 32), maxWidth: n(link.maxWidth, 32) };
    return Object.values(out).some((value) => value !== null) ? out : null;
  }

  function decodeGpu(gpu, now = Date.now()) {
    const raw = gpu && typeof gpu === 'object' ? gpu : {};
    const name = cleanName(raw.name);
    const vendorId = str(raw.vendorId, 4).toUpperCase();
    const vendor = vendorId === '10DE' || /NVIDIA|GeForce|Quadro/i.test(name) ? 'NVIDIA' : vendorId === '1002' || /AMD|Radeon/i.test(name) ? 'AMD' : vendorId === '8086' || /Intel/i.test(name) ? 'Intel' : vendorId === '1414' || /Basic Display|Microsoft/i.test(name) ? 'Microsoft' : vendorId === '5143' || vendorId === 'QCOM' || /Qualcomm|Adreno/i.test(name) ? 'Qualcomm' : null;
    let info = null;
    if (vendor === 'NVIDIA') info = (NV_PRO.find(([pattern]) => pattern.test(name)) || NV_FAMILIES.find(([pattern]) => pattern.test(name)))?.[1] || null;
    if (vendor === 'AMD' && !INTEGRATED.test(name)) info = AMD_FAMILIES.find(([pattern]) => pattern.test(name))?.[1] || null;
    if (vendor === 'AMD' && INTEGRATED.test(name)) info = AMD_IGPU.find(([pattern]) => pattern.test(name))?.[1] || null;
    if (vendor === 'Intel' && /Arc(\(TM\))?\s*Pro\s+A\d{2}\b/i.test(name)) info = { family: t('cortex.hw.mem.arcProEstacaoTrabalho'), architecture: 'Alchemist', year: 2022, rebar: true, features: ['XeSS', 'AV1'], workstation: true };
    else if (vendor === 'Intel' && !/Arc.*\b[AB]\d{3}/i.test(name)) {
      if (/\b1[234]0V\b/i.test(name)) info = { family: t('cortex.hw.mem.arcIntegradaXe2'), architecture: 'Xe2', year: 2024, features: ['XeSS', 'AV1'], onChip: true };
      else if (/Arc/i.test(name) || /^Intel(\(R\))?\s*Graphics$/i.test(name)) info = { family: t('cortex.hw.mem.arcIntegrada'), architecture: 'Xe-LPG', year: 2023, features: ['XeSS', 'AV1'], onChip: true };
      else if (/Iris.*Xe|UHD Graphics\s*7\d{2}/i.test(name)) info = { family: /Iris/i.test(name) ? 'Iris Xe' : 'UHD (Xe)', architecture: 'Xe-LP', year: 2020, features: [t('cortex.hw.mem.av1SoReproducao')], onChip: true };
    }
    if (vendor === 'Intel' && /Arc.*\bB\d{3}/i.test(name)) info = { family: t('cortex.hw.mem.arcSerieB'), architecture: 'Battlemage', year: 2024, rebar: true, needsRebar: true, features: ['XeSS', 'AV1'] };
    else if (vendor === 'Intel' && /Arc.*\bA\d{3}/i.test(name)) info = { family: t('cortex.hw.mem.arcSerie'), architecture: 'Alchemist', year: 2022, rebar: true, needsRebar: true, features: ['XeSS', 'AV1'] };
    // Adaptador de máquina virtual (Hyper-V, VMware, VirtualBox…) não é "sem driver": é o vídeo da VM.
    const virtual = /Hyper-V|VMware|VirtualBox|QXL|Virtio|Parallels|Red Hat|Citrix|Remote Display|Indirect Display|Virtual ?Display|Virtual ?Monitor|Virtual Adapter|Parsec|spacedesk|Mirage|Sunshine|Idd(Sample|Driver)|Oray|ToDesk|AnyDesk|TeamViewer|RustDesk|NoMachine|Duet Display|Splashtop|DisplayLink|usbmmidd|Amyuni|Mirror Driver/i.test(name);
    const basicDriver = !virtual && (/Basic Display|Básico|Basic Render/i.test(name) || (vendor === 'Microsoft' && !/Remote|Indirect/i.test(name)));
    const integrated = !basicDriver && !virtual && vendor !== 'NVIDIA' && (INTEGRATED.test(name) || (vendor === 'Intel' && (!info || info.onChip)));
    const tier = name.match(/(?:RTX|GTX|RX)\s*\d{3,4}\s*(Ti\s*SUPER|Ti|SUPER|XTX|XT|GRE)?/i);
    const driverAge = ageDays(raw.driverDate, now);
    return {
      name, vendor, vendorId: vendorId || null, deviceId: str(raw.deviceId, 4).toUpperCase() || null, integrated, virtual, discrete: !integrated && !basicDriver && !virtual,
      mobile: /Laptop|Mobile|Max-Q|\bMX\s*\d/i.test(name) || /\d{3,4}M\b/.test(name) && !integrated, basicDriver,
      family: info?.family || null, architecture: info?.architecture || null, year: info?.year || null, features: info?.features || [], workstation: Boolean(info?.workstation),
      rebarCapable: info && !integrated ? info.rebar ?? null : null, needsRebar: Boolean(info?.needsRebar), legacyDriver: Boolean(info?.legacyDriver), entry: Boolean(info?.entry),
      variant: tier?.[1] ? tier[1].replace(/\s+/g, ' ') : null,
      vramBytes: finite(raw.vramBytes) && raw.vramBytes > 64 * 1024 ** 2 ? raw.vramBytes : null,
      janelaBytes: finite(raw.janelaBytes) ? raw.janelaBytes : null, // quanto dela o processador enxerga (só o Linux com AMD conta)
      driver: { version: str(raw.driverVersion, 40) || null, date: str(raw.driverDate, 10) || null, ageDays: driverAge },
      link: decodeLink(raw.link), known: Boolean(info) || integrated
    };
  }
  Object.assign(ctx, { INTEGRATED, MEM_TYPES, channelOf, decodeGpu, decodeLink, decodeMemory, ratedFromPart });
});
