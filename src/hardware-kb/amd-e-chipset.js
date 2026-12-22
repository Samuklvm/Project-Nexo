/*
 * Processador AMD e chipset da placa-mãe: parte de src/hardware-kb.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['hardware-kb/amd-e-chipset'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, porIdioma } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { AMD_MOBILE, AMD_YEAR, AMD_ZEN, CEZANNE_PLAIN, DUAL_CCD_X3D, cleanName, decodeIntel, finite, str } = ctx;
  /** Ryzen de desktop são destravados; os X3D até o Zen 4 não (os 9000X3D sim); de notebook, só os HX. */
  function unlockedOf(mobile, x3d, zen, suffix) {
    if (mobile) return suffix === 'HX';
    return !x3d || zen === 'zen5';
  }

  function decodeRyzen(tier, number, suffixRaw) {
    const suffix = String(suffixRaw || '').toUpperCase();
    const series = Number(number[0]);
    const mobile = AMD_MOBILE.test(suffix);
    const apu = /G/.test(suffix);
    // 5500/5700 sem sufixo são Cezanne (derivados de APU); 5500X3D/5700X3D/5700X são Vermeer.
    const cezannePlain = !suffix && CEZANNE_PLAIN.has(number);
    let zen = null;
    let codename = null;
    if (mobile) {
      if (series >= 7) {
        const code = Number(number[2]);
        zen = { 1: 'zen+', 2: 'zen2', 3: number[3] === '5' ? 'zen3+' : 'zen3', 4: 'zen4', 5: 'zen5' }[code] || null;
      } else zen = { 2: 'zen', 3: 'zen+', 4: 'zen2', 5: Number(number[1]) % 2 === 1 ? 'zen2' : 'zen3', 6: 'zen3+' }[series] || null;
    } else if (apu || cezannePlain) {
      zen = { 2: 'zen', 3: 'zen+', 4: 'zen2', 5: 'zen3', 8: 'zen4' }[series] || null;
      codename = { 2: 'Raven Ridge', 3: 'Picasso', 4: 'Renoir', 5: 'Cezanne', 8: 'Phoenix' }[series] || null;
    } else {
      zen = { 1: 'zen', 2: 'zen+', 3: 'zen2', 5: 'zen3', 7: 'zen4', 8: 'zen4', 9: 'zen5' }[series] || null;
      codename = { 1: 'Summit Ridge', 2: 'Pinnacle Ridge', 3: 'Matisse', 5: 'Vermeer', 7: 'Raphael', 8: 'Phoenix', 9: 'Granite Ridge' }[series] || null;
    }
    const am5 = !mobile && series >= 7;
    const model = `${number}${suffix}`;
    const x3d = /X3D/.test(suffix);
    const desktopApuPcie3 = !mobile && (series === 4 || (series === 5 && (apu || cezannePlain)) || (series === 3 && apu) || (series === 2 && apu));
    let pcie = null;
    if (!mobile) pcie = am5 ? (series === 8 ? 4 : 5) : desktopApuPcie3 || series <= 2 ? 3 : 4;
    let igpu = mobile || apu;
    if (!mobile && am5) igpu = !suffix.includes('F');
    return {
      vendor: 'AMD', family: `Ryzen ${tier}`, model, generation: series, generationLabel: `Ryzen ${series}000`,
      architecture: zen ? AMD_ZEN[zen] : null, codename, zen, segment: mobile ? 'laptop' : 'desktop',
      socket: mobile ? null : am5 ? 'AM5' : 'AM4', memoryTypes: mobile ? null : am5 ? ['DDR5'] : ['DDR4'], pcie,
      unlocked: unlockedOf(mobile, x3d, zen, suffix), igpu, x3d, dualCcdX3d: DUAL_CCD_X3D.has(model),
      apuPcie3: desktopApuPcie3, year: zen ? AMD_YEAR[zen] : null, hybrid: false, known: Boolean(zen)
    };
  }

  function decodeAmd(name) {
    let m = name.match(/Ryzen\s+AI\s+(?:(Max\+?)\s+(?:PRO\s+)?|([579])\s+(?:PRO\s+)?(HX\s+)?)(\d{3})/i);
    if (m) return { vendor: 'AMD', family: m[1] ? `Ryzen AI ${m[1].replace(/max/i, 'Max')}` : `Ryzen AI ${m[2]}`, model: `${m[3] ? 'HX ' : ''}${m[4]}`, generationLabel: 'Ryzen AI 300', architecture: 'Zen 5', zen: 'zen5', segment: 'laptop', igpu: true, hybrid: false, year: 2024, known: true, memoryTypes: ['DDR5', 'LPDDR5X'], pcie: 4 };
    m = name.match(/Ryzen\s+Z(\d)\s*(Extreme|Go)?/i);
    if (m) return { vendor: 'AMD', family: `Ryzen Z${m[1]}`, model: m[2] || null, generationLabel: t('cortex.hw.placa.portatilJogos'), architecture: m[1] === '1' ? 'Zen 4' : null, segment: 'handheld', igpu: true, hybrid: false, known: m[1] === '1', year: m[1] === '1' ? 2023 : 2025 };
    m = name.match(/Threadripper\s+(?:PRO\s+)?(\d{4})(WX|X)?/i);
    if (m) {
      const zen = { 1: 'zen', 2: 'zen+', 3: 'zen2', 5: 'zen3', 7: 'zen4', 9: 'zen5' }[m[1][0]] || null;
      return { vendor: 'AMD', family: 'Threadripper', model: `${m[1]}${(m[2] || '').toUpperCase()}`, generationLabel: `Threadripper ${m[1][0]}000`, architecture: zen ? AMD_ZEN[zen] : null, zen, segment: 'workstation', igpu: false, hybrid: false, unlocked: true, known: Boolean(zen), year: zen ? AMD_YEAR[zen] : null };
    }
    m = name.match(/Ryzen\s+([3579])\s+(?:PRO\s+)?(\d{4})([A-Z0-9]{0,4})\b/i);
    if (m) return decodeRyzen(m[1], m[2], m[3]);
    if (/\bFX\b|FX-\d{4}/i.test(name)) return { vendor: 'AMD', family: 'FX', model: (name.match(/FX-?(\d{4})/i) || [])[1] || null, architecture: 'Bulldozer / Piledriver', socket: 'AM3+', memoryTypes: ['DDR3'], pcie: 2, segment: 'desktop', igpu: false, year: 2012, known: true };
    m = name.match(/Custom APU\s+(0405|0932)/i);
    if (m) return { vendor: 'AMD', family: 'Custom APU', model: m[1], generationLabel: m[1] === '0932' ? 'Steam Deck OLED' : 'Steam Deck', architecture: 'Zen 2', zen: 'zen2', segment: 'handheld', igpu: true, hybrid: false, memoryTypes: ['LPDDR5'], year: m[1] === '0932' ? 2023 : 2022, known: true, notes: [t('cortex.hw.placa.memoriaSoldadaPlaca')] };
    m = name.match(/Athlon\s+(?:(Silver|Gold|PRO)\s+)?(\d{3,4})(GE|G|U|C|E)?\b/i);
    if (m) {
      const n = Number(m[2]);
      const suffix = (m[3] || '').toUpperCase();
      const model = `${m[1] ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' ' : ''}${m[2]}${suffix}`;
      if (/^G/.test(suffix)) return { vendor: 'AMD', family: 'Athlon', model, generationLabel: t('cortex.hw.placa.athlonVideoVega'), architecture: n >= 3000 ? 'Zen+' : 'Zen', zen: n >= 3000 ? 'zen+' : 'zen', segment: 'desktop', socket: 'AM4', memoryTypes: ['DDR4'], pcie: 3, igpu: true, hybrid: false, year: n >= 3000 ? 2019 : 2018, known: true };
      // Sem sufixo e sem linha (Silver/Gold) são os antigos: 5150/5350 (AM1, 2014), 7750/7850 (K10, AM2+).
      const modern = /^[UC]/.test(suffix) || /silver|gold/i.test(m[1] || '');
      if (!modern && n >= 5000 && n < 5400) return { vendor: 'AMD', family: 'Athlon', model, architecture: 'Jaguar (Kabini)', segment: 'desktop', socket: 'AM1', memoryTypes: ['DDR3'], igpu: true, hybrid: false, year: 2014, known: true };
      if (!modern) return { vendor: 'AMD', family: 'Athlon', model, segment: 'entrada', known: false };
      if (n >= 7000) return { vendor: 'AMD', family: 'Athlon', model, architecture: 'Zen 2', zen: 'zen2', segment: 'laptop', igpu: true, hybrid: false, memoryTypes: ['LPDDR5'], year: 2022, known: true };
      if (n >= 3000) return { vendor: 'AMD', family: 'Athlon', model, architecture: 'Zen', zen: 'zen', segment: 'laptop', igpu: true, hybrid: false, memoryTypes: ['DDR4'], year: 2020, known: true };
      return { vendor: 'AMD', family: 'Athlon', model, segment: 'entrada', known: false };
    }
    m = name.match(/\bA(4|6|8|9|10|12)-(\d)(\d{3})([A-Z]?)/i);
    if (m) {
      const series = Number(m[2]);
      const suffix = m[4].toUpperCase();
      const number = Number(`${m[2]}${m[3]}`);
      const gen = { 3: ['Llano', 'FM1', ['DDR3'], 2011], 5: ['Trinity', 'FM2', ['DDR3'], 2012], 6: ['Richland', 'FM2', ['DDR3'], 2013], 7: ['Kaveri / Godavari', 'FM2+', ['DDR3'], 2014], 9: ['Bristol Ridge', 'AM4', ['DDR4'], 2016] }[series];
      const mobileSuffix = /^[PM]$/.test(suffix);
      const desktop = !mobileSuffix && (suffix === 'K' || (series === 9 && number >= 9500 && number < 9900) || (series === 7 && [7600, 7650, 7670, 7700, 7800, 7850, 7860, 7870, 7890].includes(number)));
      let segment = 'entrada';
      if (desktop) segment = 'desktop';
      else if (mobileSuffix) segment = 'laptop';
      return { vendor: 'AMD', family: `A${m[1]}`, model: `${m[2]}${m[3]}${suffix}`, generationLabel: t('cortex.hw.placa.apuSerie'), architecture: gen ? gen[0] : null, segment, socket: desktop && gen ? gen[1] : null, memoryTypes: gen ? gen[2] : null, igpu: true, hybrid: false, year: gen ? gen[3] : null, known: Boolean(gen) };
    }
    m = name.match(/(Phenom|Athlon)\(?(?:tm)?\)?\s+II\s+(X\d\s+\d{3,4}T?)/i);
    if (m) return { vendor: 'AMD', family: `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} II`, model: m[2], architecture: 'K10', segment: 'desktop', socket: 'AM3', memoryTypes: ['DDR2', 'DDR3'], igpu: false, year: 2009, known: true };
    if (/Athlon|Sempron|Phenom/i.test(name)) return { vendor: 'AMD', family: (name.match(/Athlon|Sempron|Phenom/i) || [''])[0], model: null, segment: 'entrada', known: false, igpu: /with Radeon|Vega/i.test(name) || null };
    m = name.match(/EPYC\s+(?:Embedded\s+)?([0-9A-Z]{4,5}[A-Z]?)/i);
    if (m) {
      // O último dígito do número diz a geração (7xx1 Naples … 9xx5 Turin); vale também para os modelos de nuvem (9V45).
      const zen = { 1: 'zen', 2: 'zen2', 3: 'zen3', 4: 'zen4', 5: 'zen5' }[(m[1].match(/(\d)[A-Z]?$/) || [])[1]] || null;
      return { vendor: 'AMD', family: 'EPYC', model: m[1].toUpperCase(), generationLabel: 'servidor', architecture: zen ? AMD_ZEN[zen] : null, zen, segment: 'servidor', igpu: false, hybrid: false, known: Boolean(zen), year: zen ? AMD_YEAR[zen] : null };
    }
    // Desconhecido: guarda o nome limpo ("AMD Foo 123") para não mostrar só "AMD".
    const rest = name.replace(/\bAMD\b|\bProcessor\b|\b\d+-Core\b|with Radeon.*$|w\/ Radeon.*$|\(tm\)|\(r\)/gi, ' ').replace(/\s+/g, ' ').trim();
    return { vendor: 'AMD', family: rest || null, known: false };
  }

  /**
   * Decodifica o processador a partir do nome que o sistema informa ("12th Gen Intel(R) Core(TM) i5-12400F",
   * "AMD Ryzen 7 5800X3D 8-Core Processor"…). Núcleos e threads reais completam o que o nome não diz.
   */
  function decodeCpu(cpu) {
    const raw = cpu && typeof cpu === 'object' ? cpu : {};
    const name = cleanName(raw.name);
    const cores = finite(raw.cores) && raw.cores > 0 ? raw.cores : null;
    const threads = finite(raw.threads) && raw.threads > 0 ? raw.threads : null;
    let decoded;
    // AMD primeiro: "64-Cores" e "Compute Cores" no nome de um AMD não podem cair na regra da Intel.
    // ARM antes da Intel: "Snapdragon(R) X 12-core X1E80100" tem "core" no nome.
    const arm = /Apple|Snapdragon|Qualcomm|\bARM\b|Cortex|Oryon/i.test(name) && !/Intel|AMD/i.test(name);
    if (!arm && (/AMD|Ryzen|Athlon|Threadripper|EPYC|Radeon/i.test(name) || /amd/i.test(raw.manufacturer || ''))) decoded = decodeAmd(name);
    else if (!arm && (/Intel|(?<!-)\bCore\b(?!s)|Xeon|Pentium|Celeron|Atom/i.test(name) || /intel/i.test(raw.manufacturer || ''))) decoded = decodeIntel(name, cores, threads);
    else if (arm) {
      const snap = name.replace(/\((R|TM)\)/gi, '').match(/Snapdragon\s*(X\d?\s+(?:Elite|Plus)|X(?=\s|$)|8cx\s+Gen\s*\d|7c\+?\s+Gen\s*\d|8c|7c)/i);
      const model = (name.match(/\b(X\d[EP]\d{2}\d*)\b/) || [])[1] || null;
      // "Snapdragon X 12-core X1E80100": o modelo diz a linha (X1E = X Elite, X1P = X Plus).
      let line = snap ? snap[1].replace(/\s+/g, ' ') : null;
      if (line === 'X' && model) line = /^X\dE/i.test(model) ? 'X Elite' : 'X Plus';
      decoded = { vendor: /Apple/i.test(name) ? 'Apple' : 'Qualcomm', family: line ? `Snapdragon ${line}` : null, model, architecture: /Oryon/i.test(name) || /^X (Elite|Plus)$/.test(line || '') ? 'Oryon' : null, segment: 'laptop', known: Boolean(snap), arm: true, igpu: true };
    }
    else decoded = { vendor: str(raw.manufacturer, 40) || null, known: false };
    // Soquete informado pelo sistema só vale se parecer soquete ("None", "CPU 1", "U3E1" ficam de fora).
    const reported = /^(FC)?LGA\s?\d{3,4}|^AM[2-5]\+?$|^sTRX?\d|^sWRX\d|^TR4$|^SP[3-6]$|^FM[12]\+?$/i.test(str(raw.socket, 30)) ? str(raw.socket, 30) : null;
    return {
      name, cores, threads, baseMHz: finite(raw.baseMHz) && raw.baseMHz > 100 ? raw.baseMHz : null, l3KB: finite(raw.l3KB) && raw.l3KB > 0 ? raw.l3KB : null,
      family: null, model: null, generation: null, generationLabel: null, architecture: null, segment: null,
      memoryTypes: null, pcie: null, unlocked: null, igpu: null, hybrid: null, x3d: false, dualCcdX3d: false, apuPcie3: false, year: null, notes: [],
      ...decoded, socket: decoded.socket || reported, socketReported: str(raw.socket, 30) || null
    };
  }

  /* ======================================================================================================
   * Placa-mãe (chipset)
   * ==================================================================================================== */
  const C = (id, vendor, socket, ddr, pcie, cpuOc, memOc, cpus, note = null) => ({ id, vendor, socket, ddr, pcie, cpuOc, memOc, cpus, note });
  const canais = (ddr, total) => t('cortex.hw.placa.ddrCanais', { ddr, total });
  const CHIPSETS = porIdioma(() => [
    // AMD AM4
    C('A320', 'AMD', 'AM4', 'DDR4', 'PCIe 3.0', false, 'limitado', t('cortex.hw.placa.ryzen10003000Alguns5000'), t('cortex.hw.placa.placaEntradaProcessadores8Nucleos')),
    C('B350', 'AMD', 'AM4', 'DDR4', 'PCIe 3.0', true, true, t('cortex.hw.placa.ryzen100050005000Bios')),
    C('X370', 'AMD', 'AM4', 'DDR4', 'PCIe 3.0', true, true, t('cortex.hw.placa.ryzen100050005000Bios')),
    C('B450', 'AMD', 'AM4', 'DDR4', 'PCIe 3.0', true, true, t('cortex.hw.placa.ryzen100050005000Bios')),
    C('X470', 'AMD', 'AM4', 'DDR4', 'PCIe 3.0', true, true, t('cortex.hw.placa.ryzen100050005000Bios')),
    C('A520', 'AMD', 'AM4', 'DDR4', 'PCIe 3.0', false, true, t('cortex.hw.placa.ryzen30005000'), t('cortex.hw.placa.semOverclockProcessadorMemoriaAceita')),
    C('B550', 'AMD', 'AM4', 'DDR4', t('cortex.hw.placa.pcie40SlotPlaca'), true, true, t('cortex.hw.placa.ryzen3000SemG4000g'), t('cortex.hw.placa.ryzen5000g55005700Ou')),
    C('X570', 'AMD', 'AM4', 'DDR4', t('cortex.hw.placa.pcie40Tudo'), true, true, t('cortex.hw.placa.ryzen20005000')),
    // AMD AM5
    C('A620', 'AMD', 'AM5', 'DDR5', 'PCIe 4.0', false, true, t('cortex.hw.placa.ryzen70008000g9000'), t('cortex.hw.placa.semOverclockProcessadorProcessadores105')),
    C('B650', 'AMD', 'AM5', 'DDR5', t('cortex.hw.placa.pcie40PlacaVideo'), true, true, t('cortex.hw.placa.ryzen70008000g9000')),
    C('B650E', 'AMD', 'AM5', 'DDR5', t('cortex.hw.placa.pcie50PlacaVideo'), true, true, t('cortex.hw.placa.ryzen70008000g9000')),
    C('X670', 'AMD', 'AM5', 'DDR5', t('cortex.hw.placa.pcie50M2'), true, true, t('cortex.hw.placa.ryzen70008000g9000')),
    C('X670E', 'AMD', 'AM5', 'DDR5', t('cortex.hw.placa.pcie50PlacaVideo'), true, true, t('cortex.hw.placa.ryzen70008000g9000')),
    C('B840', 'AMD', 'AM5', 'DDR5', null, false, true, t('cortex.hw.placa.ryzen70008000g9000'), t('cortex.hw.placa.chipsetEntradaSerie800')),
    C('B850', 'AMD', 'AM5', 'DDR5', t('cortex.hw.placa.pcie50M2'), true, true, t('cortex.hw.placa.ryzen70008000g9000')),
    C('X870', 'AMD', 'AM5', 'DDR5', t('cortex.hw.placa.pcie50PlacaVideo'), true, true, t('cortex.hw.placa.ryzen70008000g9000')),
    C('X870E', 'AMD', 'AM5', 'DDR5', t('cortex.hw.placa.pcie50PlacaVideo'), true, true, t('cortex.hw.placa.ryzen70008000g9000')),
    // AMD HEDT e antigos
    C('X399', 'AMD', 'TR4', canais('DDR4', 4), 'PCIe 3.0', true, true, t('cortex.hw.placa.threadripper10002000')),
    C('TRX40', 'AMD', 'sTRX4', canais('DDR4', 4), 'PCIe 4.0', true, true, 'Threadripper 3000'),
    C('TRX50', 'AMD', 'sTR5', canais('DDR5', 4), 'PCIe 5.0', true, true, t('cortex.hw.placa.threadripper70009000')),
    C('WRX80', 'AMD', 'sWRX8', canais('DDR4', 8), 'PCIe 4.0', true, true, t('cortex.hw.placa.threadripperPro3000wx5000wx')),
    C('WRX90', 'AMD', 'sTR5', canais('DDR5', 8), 'PCIe 5.0', true, true, t('cortex.hw.placa.threadripperPro7000wx9000wx')),
    C('990FX', 'AMD', 'AM3+', 'DDR3', 'PCIe 2.0', true, true, t('cortex.hw.placa.fxPhenomIi')),
    C('970', 'AMD', 'AM3+', 'DDR3', 'PCIe 2.0', true, true, t('cortex.hw.placa.fxPhenomIi')),
    C('990X', 'AMD', 'AM3+', 'DDR3', 'PCIe 2.0', true, true, t('cortex.hw.placa.fxPhenomIi')),
    C('760G', 'AMD', 'AM3+', 'DDR3', 'PCIe 2.0', false, true, t('cortex.hw.placa.fxPhenomIiAthlonIi'), t('cortex.hw.placa.placaEntradaFx8Nucleos')),
    C('880G', 'AMD', 'AM3+', 'DDR3', 'PCIe 2.0', true, true, t('cortex.hw.placa.fxPhenomIiAthlonIi')),
    // Intel
    ...['H61', 'B65', 'H67', 'P67', 'Z68', 'Q67'].map((id) => C(id, 'Intel', 'LGA1155', 'DDR3', 'PCIe 2.0', id === 'P67' || id === 'Z68', id === 'P67' || id === 'Z68', t('cortex.hw.placa.23Geracao'))),
    ...['B75', 'H77', 'Z75', 'Z77', 'Q77'].map((id) => C(id, 'Intel', 'LGA1155', 'DDR3', t('cortex.hw.placa.pcie303Geracao'), id.startsWith('Z'), id.startsWith('Z'), t('cortex.hw.placa.23Geracao'))),
    ...['H81', 'B85', 'H87', 'Z87', 'Q87'].map((id) => C(id, 'Intel', 'LGA1150', 'DDR3', 'PCIe 3.0', id === 'Z87', id === 'Z87', t('cortex.hw.placa.4Geracao'))),
    ...['H97', 'Z97'].map((id) => C(id, 'Intel', 'LGA1150', 'DDR3', 'PCIe 3.0', id === 'Z97', id === 'Z97', t('cortex.hw.placa.45Geracao'))),
    C('X79', 'Intel', 'LGA2011', canais('DDR3', 4), 'PCIe 3.0', true, true, t('cortex.hw.placa.coreI7SerieSandyIvy')),
    C('X99', 'Intel', 'LGA2011-3', canais('DDR4', 4), 'PCIe 3.0', true, true, t('cortex.hw.placa.coreI7SerieHaswellBroadwell')),
    C('X299', 'Intel', 'LGA2066', canais('DDR4', 4), 'PCIe 3.0', true, true, t('cortex.hw.placa.coreSerieSkylakeDiante')),
    ...['H110', 'B150', 'H170', 'Z170', 'Q170', 'B250', 'H270', 'Z270', 'Q270'].map((id) => C(id, 'Intel', 'LGA1151', 'DDR4', 'PCIe 3.0', id.startsWith('Z'), id.startsWith('Z'), t('cortex.hw.placa.67Geracao'),
      id.startsWith('Z') ? null : t('cortex.hw.placa.memoriaFicaPresaVelocidadeOficial'))),
    ...['H310', 'B360', 'B365', 'H370', 'Q370', 'Z370', 'Z390'].map((id) => C(id, 'Intel', 'LGA1151 v2', 'DDR4', 'PCIe 3.0', id.startsWith('Z'), id.startsWith('Z'), t('cortex.hw.placa.89Geracao'),
      id.startsWith('Z') ? (id === 'Z370' ? t('cortex.hw.placa.9GeracaoSoBiosNova') : null) : t('cortex.hw.placa.memoriaFicaPresaVelocidadeOficial2'))),
    ...['H410', 'B460', 'H470', 'Q470', 'Z490'].map((id) => C(id, 'Intel', 'LGA1200', 'DDR4', id === 'Z490' ? t('cortex.hw.placa.pcie3040') : 'PCIe 3.0', id === 'Z490', id === 'Z490', id === 'Z490' || id === 'H470' ? t('cortex.hw.placa.1011Geracao') : t('cortex.hw.placa.10Geracao'),
      id === 'Z490' ? null : t('cortex.hw.placa.memoriaFicaPresaVelocidadeOficial3'))),
    ...['H510', 'B560', 'H570', 'Q570', 'Z590'].map((id) => C(id, 'Intel', 'LGA1200', 'DDR4', id === 'H510' ? 'PCIe 3.0' : t('cortex.hw.placa.pcie40SlotPlaca2'), id === 'Z590', id !== 'H510', t('cortex.hw.placa.1011Geracao'),
      id === 'H510' ? t('cortex.hw.placa.memoriaFicaPresaVelocidadeOficial4') : null)),
    ...['H610', 'B660', 'H670', 'Q670', 'Z690'].map((id) => C(id, 'Intel', 'LGA1700', t('cortex.hw.placa.ddr4OuDdr5DependePlaca'), t('cortex.hw.placa.pcie4050'), id === 'Z690', id !== 'H610' && id !== 'Q670', t('cortex.hw.placa.1214Geracao1314'),
      id === 'H610' ? t('cortex.hw.placa.memoriaFicaPresaVelocidadeOficial4') : null)),
    ...['B760', 'H770', 'Z790'].map((id) => C(id, 'Intel', 'LGA1700', t('cortex.hw.placa.ddr4OuDdr5DependePlaca'), t('cortex.hw.placa.pcie4050'), id === 'Z790', true, t('cortex.hw.placa.1214Geracao'))),
    ...['H810', 'B860', 'Z890'].map((id) => C(id, 'Intel', 'LGA1851', 'DDR5', 'PCIe 5.0', id === 'Z890', id !== 'H810', t('cortex.hw.placa.coreUltraSerie2Desktop')))
  ], []);
  const chipsetById = (id) => CHIPSETS.find((chipset) => chipset.id === id);
  // Ordem: o mais específico primeiro (X670E antes de X670, B650E antes de B650).
  const CHIPSET_TOKEN = /(?:^|[^A-Z0-9])(TRX40|TRX50|WRX80|WRX90|X399|990FX|[ABHQXZ]\d{3}E?|[HBZQPX]\d{2})(?=[^0-9]|$)/gi;

  /** Acha o chipset no nome da placa ("ROG STRIX B550-F GAMING", "B550M AORUS ELITE", "PRIME Z790-P WIFI"). */
  // Nomes em que o chipset vem colado a um prefixo do fabricante: ASUS P8H61/P8Z77/P9X79, Pcware IPMH310G,
  // Afox IH81, ASRock/Gigabyte AB350/AX370 e as AM3+ M5A97/M5A78L/78LMT.
  const CHIPSET_ALIASES = [[/(?:^M5A97)|(?:^GA-970)|(?:\b970A?-)/, '970'], [/(?:^M5A78L)|78LMT|(?:^GA-78L)/, '760G'], [/^(?:M5A88|GA-880G)/, '880G'], [/(?:^M5A99X)|(?:990X[AT]?-)/, '990X']];
  function decodeChipset(product, cpu = null) {
    const raw = str(product, 80).toUpperCase();
    if (!raw) return null;
    const alias = CHIPSET_ALIASES.find(([pattern]) => pattern.test(raw));
    if (alias && (!cpu?.vendor || cpu.vendor === 'AMD')) return { ...chipsetById(alias[1]), matched: alias[1] };
    const text = raw.replace(/^(?:P\d{1,2}|IPM|IPX|IP|I)(?=[HBZQXP]\d{2})/, '').replace(/(^|[^A-Z0-9])A(?=(B350|X370|B450|X470)(?!\d))/, '$1');
    for (const match of text.matchAll(CHIPSET_TOKEN)) {
      const id = match[1];
      const chipset = chipsetById(id) || chipsetById(id.replace(/E$/, ''));
      if (!chipset) continue;
      // Proteção: um "B460" com processador AMD não é chipset (nome de produto coincidente).
      if (cpu?.vendor && chipset.vendor !== cpu.vendor) continue;
      return { ...chipset, matched: id };
    }
    return null;
  }
  Object.assign(ctx, { CHIPSETS, decodeChipset, decodeCpu });
});
