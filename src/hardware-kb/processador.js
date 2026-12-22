/*
 * Processador (Intel e a base da leitura): parte de src/hardware-kb.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['hardware-kb/processador'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const DAY = 24 * 3600 * 1000;
  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const str = (value, max = 120) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const GB = 1024 ** 3;

  /** Tira as marcas registradas e o "CPU @ 3.60GHz" do nome, que só atrapalham a leitura. */
  function cleanName(value) {
    return str(value, 160).replace(/\((?:R|TM|tm|r)\)|®|™/g, '').replace(/\s+CPU\s+@.*$/i, '').replace(/\s+@\s*[\d.]+\s*GHz.*$/i, '')
      .replace(/\s+\d{1,2}-Core Processor$/i, '').replace(/\s+(?:Six|Eight|Quad|Twelve|Sixteen)-Core Processor$/i, '').replace(/\s+Processor$/i, '').replace(/\s{2,}/g, ' ').trim();
  }

  // Textos de preenchimento que fabricantes deixam no lugar do nome (não são nome de nada).
  const PLACEHOLDER = /^(to be filled by o\.?e\.?m\.?|default string|system manufacturer|system product name|system version|base board manufacturer|base board product name|not applicable|n\/a|none|o\.?e\.?m\.?|0+|x+|123456789|type1productconfigid|invalid)$/i;
  const MAKERS = [[/^asustek|^asus\b/i, 'ASUS'], [/^micro-star|^msi\b/i, 'MSI'], [/^gigabyte/i, 'Gigabyte'], [/^asrock/i, 'ASRock'], [/^biostar/i, 'Biostar'], [/^dell/i, 'Dell'], [/^hewlett|^hp\b|^hpe?\b/i, 'HP'], [/^lenovo/i, 'Lenovo'], [/^acer/i, 'Acer'], [/^samsung/i, 'Samsung'], [/^apple/i, 'Apple'], [/^microsoft/i, 'Microsoft'], [/^intel/i, 'Intel'], [/^positivo/i, 'Positivo'], [/^colorful/i, 'Colorful'], [/^evga/i, 'EVGA'], [/^nzxt/i, 'NZXT'], [/^razer/i, 'Razer'], [/^valve/i, 'Valve'], [/^huawei/i, 'Huawei'], [/^xiaomi|^timi/i, 'Xiaomi'], [/^lg electronics/i, 'LG'], [/^toshiba|^dynabook/i, 'Dynabook'], [/^machenike/i, 'Machenike'], [/^avell/i, 'Avell'], [/^vaio/i, 'VAIO']];
  /** Nome do fabricante legível ("ASUSTeK COMPUTER INC." → ASUS); texto de preenchimento vira null. */
  function maker(value) {
    const name = str(value, 60);
    if (!name || PLACEHOLDER.test(name)) return null;
    const known = MAKERS.find(([pattern]) => pattern.test(name));
    return known ? known[1] : name.replace(/\s+(Inc\.?|Co\.?,?\s*Ltd\.?|Corporation|Corp\.?|Technology|Ltd\.?|International|Co\.)$/i, '').trim();
  }
  const product = (value, max = 60) => { const name = str(value, max); return name && !PLACEHOLDER.test(name) ? name : null; };

  /** Idade em dias a partir de uma data ISO (AAAA-MM-DD); null se a data for inválida ou do futuro. */
  function ageDays(iso, now = Date.now()) {
    const at = Date.parse(String(iso || ''));
    if (!Number.isFinite(at) || at > now + DAY) return null;
    return Math.max(0, Math.floor((now - at) / DAY));
  }

  /* ======================================================================================================
   * Processador
   * ==================================================================================================== */
  const INTEL_GENS = {
    1: { arch: 'Nehalem / Westmere', year: 2008, socket: 'LGA1156', ddr: ['DDR3'], pcie: 2 },
    2: { arch: 'Sandy Bridge', year: 2011, socket: 'LGA1155', ddr: ['DDR3'], pcie: 2 },
    3: { arch: 'Ivy Bridge', year: 2012, socket: 'LGA1155', ddr: ['DDR3'], pcie: 3 },
    4: { arch: 'Haswell', year: 2013, socket: 'LGA1150', ddr: ['DDR3'], pcie: 3 },
    5: { arch: 'Broadwell', year: 2015, socket: 'LGA1150', ddr: ['DDR3'], pcie: 3 },
    6: { arch: 'Skylake', year: 2015, socket: 'LGA1151', ddr: ['DDR4', 'DDR3L'], pcie: 3 },
    7: { arch: 'Kaby Lake', year: 2017, socket: 'LGA1151', ddr: ['DDR4'], pcie: 3 },
    8: { arch: 'Coffee Lake', mobileArch: 'Kaby Lake R / Whiskey Lake', mobileHArch: 'Coffee Lake-H', year: 2017, socket: 'LGA1151 v2', ddr: ['DDR4'], pcie: 3 },
    9: { arch: 'Coffee Lake Refresh', year: 2018, socket: 'LGA1151 v2', ddr: ['DDR4'], pcie: 3 },
    10: { arch: 'Comet Lake', mobileArch: 'Comet Lake', mobileGArch: 'Ice Lake', year: 2020, socket: 'LGA1200', ddr: ['DDR4'], pcie: 3 },
    11: { arch: 'Rocket Lake', mobileArch: 'Tiger Lake', year: 2021, socket: 'LGA1200', ddr: ['DDR4'], pcie: 4 },
    12: { arch: 'Alder Lake', year: 2021, socket: 'LGA1700', ddr: ['DDR4', 'DDR5'], pcie: 5, mobilePcie: 4, hybrid: true },
    13: { arch: 'Raptor Lake', year: 2022, socket: 'LGA1700', ddr: ['DDR4', 'DDR5'], pcie: 5, mobilePcie: 4, hybrid: true },
    14: { arch: 'Raptor Lake Refresh', year: 2023, socket: 'LGA1700', ddr: ['DDR4', 'DDR5'], pcie: 5, mobilePcie: 4, hybrid: true }
  };
  const INTEL_MOBILE = /^(?:H|HK|HX|HQ|HS|U|Y|P|G\d|V|M|MQ|MX)$/;

  /** Sufixos da Intel → o que significam (K destravado, F sem vídeo integrado, H notebook potente…). */
  function intelSuffix(suffix) {
    const s = String(suffix || '').toUpperCase();
    return {
      unlocked: /^(K|KF|KS|X|XE|HK|HX)$/.test(s),
      igpu: s.includes('F') ? false : true,
      mobile: INTEL_MOBILE.test(s),
      lowPower: /^(T|U|Y|G\d|V)$/.test(s)
    };
  }

  /** Core i7/i9 da plataforma entusiasta (X79, X99, X299): soquete grande e memória em 4 canais. */
  function intelHedt(model) {
    const list = [
      [/^(3820|3930K|3960X|3970X)$/, t('cortex.hw.cpu.sandyBridge'), 'LGA2011', ['DDR3'], 2011],
      [/^(4820K|4930K|4960X)$/, t('cortex.hw.cpu.ivyBridge'), 'LGA2011', ['DDR3'], 2013],
      [/^(5820K|5930K|5960X)$/, 'Haswell-E', 'LGA2011-3', ['DDR4'], 2014],
      [/^(6800K|6850K|6900K|6950X)$/, 'Broadwell-E', 'LGA2011-3', ['DDR4'], 2016],
      [/^(7640X|7740X)$/, 'Kaby Lake-X', 'LGA2066', ['DDR4'], 2017, 2],
      [/^7\d{3}XE?$/, 'Skylake-X', 'LGA2066', ['DDR4'], 2017],
      [/^9\d{3}XE?$/, 'Skylake-X', 'LGA2066', ['DDR4'], 2018],
      [/^10\d{3}XE?$/, 'Cascade Lake-X', 'LGA2066', ['DDR4'], 2019]
    ];
    const hit = list.find(([pattern]) => pattern.test(model));
    return hit ? { arch: hit[1], socket: hit[2], ddr: hit[3], year: hit[4], channels: hit[5] || 4 } : null;
  }

  /** Xeon: os de estação de trabalho e os E5 v1–v4 das placas X79/X99 (muito comuns montados com placa chinesa). */
  function decodeXeon(name) {
    const base = { family: 'Xeon', segment: 'workstation', igpu: false };
    let m = name.match(/\bE5-(\d{4})[A-Z]?(?:\s*(?:L|W))?\s*(?:v(\d))?/i);
    if (m) {
      const v = Number(m[2] || 1);
      const gen = { 1: ['Sandy Bridge-EP', 'LGA2011', ['DDR3'], 2012], 2: ['Ivy Bridge-EP', 'LGA2011', ['DDR3'], 2013], 3: ['Haswell-EP', 'LGA2011-3', ['DDR4'], 2014], 4: ['Broadwell-EP', 'LGA2011-3', ['DDR4'], 2016] }[v];
      // E5-14xx e E5-24xx (v1/v2) são da plataforma LGA1356, de 3 canais (as placas chinesas "X79 1356").
      const lga1356 = /^[24]4/.test(m[1]) && v <= 2;
      const socket = lga1356 ? 'LGA1356' : gen?.[1];
      const channels = lga1356 ? 3 : 4;
      if (gen) return { ...base, model: `E5-${m[1]}${m[2] ? ' v' + m[2] : ''}`, generationLabel: `E5 v${v}`, architecture: gen[0], socket, memoryTypes: gen[2], memoryChannels: channels, pcie: 3, year: gen[3], known: true, xeonE5: true, notes: [t('cortex.hw.cpu.memoriaCanaisUsePenteCada', { channels })] };
    }
    m = name.match(/\bE3-(\d{4})[A-Z]?\s*(?:v(\d))?/i);
    if (m) {
      const v = Number(m[2] || 1);
      const gen = { 1: ['Sandy Bridge', 'LGA1155', ['DDR3'], 2011], 2: ['Ivy Bridge', 'LGA1155', ['DDR3'], 2012], 3: ['Haswell', 'LGA1150', ['DDR3'], 2013], 4: ['Broadwell', 'LGA1150', ['DDR3'], 2015], 5: ['Skylake', 'LGA1151', ['DDR4'], 2015], 6: ['Kaby Lake', 'LGA1151', ['DDR4'], 2017] }[v];
      if (gen) return { ...base, model: `E3-${m[1]}${m[2] ? ' v' + m[2] : ''}`, generationLabel: `E3 v${v}`, architecture: gen[0], socket: gen[1], memoryTypes: gen[2], year: gen[3], known: true, igpu: /5$/.test(m[1]) ? true : null };
    }
    m = name.match(/\b(E|W)-(\d)(\d)(\d{2})([A-Z]{0,2})\b/i);
    if (m) {
      const line = `${m[1].toUpperCase()}-${m[2]}${m[3]}`;
      const table = {
        'E-21': ['Coffee Lake', 'LGA1151 v2', 2018], 'E-22': ['Coffee Lake', 'LGA1151 v2', 2019], 'E-23': ['Rocket Lake', 'LGA1200', 2021], 'E-24': ['Raptor Lake', 'LGA1700', 2023],
        'W-12': ['Comet Lake', 'LGA1200', 2020], 'W-13': ['Rocket Lake', 'LGA1200', 2021], 'W-21': ['Skylake-W', 'LGA2066', 2017], 'W-22': ['Cascade Lake-W', 'LGA2066', 2019],
        'W-24': ['Sapphire Rapids', 'LGA4677', 2023], 'W-25': ['Sapphire Rapids', 'LGA4677', 2024], 'W-32': ['Cascade Lake-W', 'LGA3647', 2019], 'W-34': ['Sapphire Rapids', 'LGA4677', 2023], 'W-35': ['Sapphire Rapids', 'LGA4677', 2024]
      };
      const gen = table[line];
      let igpu = false;
      if (line.startsWith('E-2')) igpu = /G/i.test(m[5]);
      else if (line.startsWith('W-1')) igpu = null; // a maior parte da W-1200/1300 tem vídeo, mas nem toda
      if (gen) return { ...base, model: `${m[1].toUpperCase()}-${m[2]}${m[3]}${m[4]}${m[5].toUpperCase()}`, generationLabel: line.startsWith('E') ? t('cortex.hw.cpu.xeon') : 'Xeon W', architecture: gen[0], socket: gen[1], memoryTypes: ['DDR4'], year: gen[2], known: true, igpu };
    }
    m = name.match(/\b(Platinum|Gold|Silver|Bronze)\s+(\d)(\d)(\d{2})([A-Z]{0,2})\b/i);
    if (m) {
      const gen = { 1: ['Skylake-SP', 2017], 2: ['Cascade Lake-SP', 2019], 3: ['Ice Lake-SP', 2021], 4: ['Sapphire Rapids', 2023], 5: ['Emerald Rapids', 2023] }[m[3]];
      return { ...base, segment: 'servidor', model: `${m[1]} ${m[2]}${m[3]}${m[4]}${m[5].toUpperCase()}`, generationLabel: 'Xeon Scalable', architecture: gen ? gen[0] : null, year: gen ? gen[1] : null, known: Boolean(gen) };
    }
    return { ...base, model: (name.match(/Xeon(?:\(R\))?\s+(?:CPU\s+)?(.+?)(?:\s+(?:CPU|@).*)?$/i) || [])[1] || null, known: false };
  }

  /**
   * Pentium e Celeron: os de desktop (série G) pela numeração de cada linha (Pentium e Celeron numeram diferente:
   * Pentium G6950 é de 2010, Celeron G6900 é de 2022) e os de baixo consumo (J, N) pela família.
   */
  function decodeIntelEntry(name) {
    const line = /Celeron/i.test(name) ? 'Celeron' : 'Pentium';
    const tier = (name.match(/(?:Pentium|Celeron)(?:\(R\))?\s+(Gold|Silver)/i) || [])[1] || '';
    const family = [line, tier].filter(Boolean).join(' ');
    const comLetra = name.match(/\b([GJN])\s?(\d{3,4})([A-Z]{0,2})\b/i);
    const soNumero = comLetra ? null : name.match(/\b(\d{4})([UYE])\b/i) || name.match(/(?:Pentium|Celeron|Gold|Silver)(?:\(R\))?\s+(\d{4})\b/i);
    const m = comLetra || (soNumero && [soNumero[0], '', soNumero[1], soNumero[2]]); // [tudo, letra, número, sufixo]
    const base = { family, model: null, segment: 'entrada', igpu: true, known: false };
    if (!m) return base;
    const letter = m[1].toUpperCase();
    const n = Number(m[2]);
    const model = `${letter}${m[2]}${(m[3] || '').toUpperCase()}`;
    const make = (architecture, extra) => ({ ...base, model, architecture, known: true, ...extra });
    const desk = (architecture, socket, memoryTypes, year) => make(architecture, { segment: 'desktop', socket, memoryTypes, year });
    if (letter === 'G') {
      const celeron = line === 'Celeron';
      if (m[2].length === 3) return desk(n >= 600 || celeron ? 'Sandy / Ivy Bridge' : 'Sandy Bridge', 'LGA1155', ['DDR3'], 2011); // G530, G620, G840…
      if (!celeron && n >= 7400) return desk('Alder Lake', 'LGA1700', ['DDR4', 'DDR5'], 2022);
      if (!celeron && n >= 6950) return desk('Clarkdale', 'LGA1156', ['DDR3'], 2010);
      if (celeron && n >= 6900) return desk('Alder Lake', 'LGA1700', ['DDR4', 'DDR5'], 2022);
      if ((!celeron && n >= 6400) || (celeron && n >= 5900)) return desk('Comet Lake', 'LGA1200', ['DDR4'], 2020);
      if ((!celeron && n >= 5400) || (celeron && n >= 4900)) return desk('Coffee Lake', 'LGA1151 v2', ['DDR4'], 2018);
      if ((!celeron && n >= 4400) || (celeron && n >= 3900)) return desk('Skylake / Kaby Lake', 'LGA1151', ['DDR4', 'DDR3L'], 2016);
      if ((!celeron && n >= 3200) || (celeron && n >= 1800)) return desk('Haswell', 'LGA1150', ['DDR3'], 2014);
      if ((!celeron && n >= 2000) || (celeron && n >= 1600)) return desk('Ivy Bridge', 'LGA1155', ['DDR3'], 2013);
      if (celeron && n >= 1100) return desk('Clarkdale', 'LGA1156', ['DDR3'], 2010);
      return { ...base, model };
    }
    const lowPower = (architecture, year, memoryTypes) => make(architecture, { segment: letter === 'J' ? 'minipc' : 'laptop', year, memoryTypes, notes: [t('cortex.hw.cpu.processadorBaixoConsumoSoldadoPlaca')] });
    if (letter === 'J' || letter === 'N') {
      const JASPER = [4500, 4505, 5095, 5100, 5105, 6000, 6005];
      const GEMINI = [4000, 4005, 4020, 4025, 4100, 4105, 4120, 4125, 5000, 5005, 5030, 5040];
      if (letter === 'J' && n >= 6000) return lowPower('Elkhart Lake', 2021, ['DDR4']);
      if (JASPER.includes(n)) return lowPower('Jasper Lake', 2021, ['DDR4', 'LPDDR4X']);
      if (GEMINI.includes(n)) return lowPower('Gemini Lake', 2017, ['DDR4', 'LPDDR4']);
      if (n >= 3300 && n < 3500) return lowPower('Apollo Lake', 2016, ['DDR3L', 'LPDDR4']);
      if (n >= 3000 && n < 3300) return lowPower('Braswell', 2015, ['DDR3L']);
      if (n >= 1800 && n < 3000) return lowPower('Bay Trail', 2013, ['DDR3L']);
      return { ...base, model };
    }
    // Notebook pela numeração: Pentium 4415U (Kaby Lake), 5405U (Whiskey Lake), 6405U (Comet Lake), Gold 7505 (Tiger Lake),
    // 8505 (Alder Lake); Celeron 5205U (Comet Lake), 6305 (Tiger Lake), 7305 (Alder Lake).
    const laptop = (architecture, year) => make(architecture, { segment: 'laptop', year });
    if (line === 'Celeron') {
      if (n >= 7300 && n < 7400) return laptop('Alder Lake', 2022);
      if (n >= 6300 && n < 6400) return laptop('Tiger Lake', 2020);
      if (n >= 5200 && n < 5300) return laptop('Comet Lake', 2019);
      if (n >= 4200 && n < 4300) return laptop('Whiskey Lake', 2019);
      if (n >= 3800 && n < 3900) return laptop('Kaby Lake', 2017);
      return { ...base, model };
    }
    if (n >= 8500 && n < 8600) return laptop('Alder Lake', 2022);
    if (n >= 7500 && n < 7600) return laptop('Tiger Lake', 2020);
    if (n >= 6400 && n < 6500) return laptop('Comet Lake', 2019);
    if (n >= 5400 && n < 5500) return laptop('Whiskey Lake', 2019);
    if (n >= 4400 && n < 4500) return laptop('Kaby Lake', 2017);
    return { ...base, model };
  }

  function decodeIntel(name, cores, threads) {
    const out = { vendor: 'Intel' };
    let m = name.match(/Core\s+Ultra\s+X?([3579])\s+(\d)(\d{2})([A-Z]{0,2})\b/i);
    if (m) {
      const series = Number(m[2]);
      const suffix = m[4].toUpperCase();
      // Série 3 (Panther Lake) é de notebook; desktop só na série 2 (Arrow Lake-S, LGA1851).
      const desktop = /^(K|KF|F|T|)$/.test(suffix) && series === 2;
      const lunar = suffix === 'V';
      Object.assign(out, {
        family: `Core Ultra ${m[1]}`, model: `${m[2]}${m[3]}${suffix}`, generation: null, generationLabel: t('cortex.hw.cpu.coreUltraSerie', { series }),
        architecture: ({ 1: 'Meteor Lake', 2: lunar ? 'Lunar Lake' : 'Arrow Lake', 3: 'Panther Lake' })[series] || null, segment: desktop ? 'desktop' : 'laptop',
        socket: desktop ? 'LGA1851' : null, memoryTypes: ['DDR5'], pcie: desktop ? 5 : 4, hybrid: true, unlocked: /K/.test(suffix) || suffix === 'HX',
        igpu: !suffix.includes('F'), year: ({ 1: 2023, 2: 2024, 3: 2026 })[series] || null, known: series <= 3
      });
      if (lunar) out.notes = [t('cortex.hw.cpu.memoriaDentroProprioProcessadorNao')];
      return out;
    }
    m = name.match(/\bCore\s+([357])\s+(\d)(\d{2})([A-Z]{0,2})\b/i);
    if (m) {
      const suffix = m[4].toUpperCase();
      // Sem sufixo ou com F (Core 5 120F): desktop LGA1700 só com núcleos P; U/H: notebook híbrido.
      const desktop = suffix === '' || suffix === 'F';
      const hybrid = finite(cores) && finite(threads) ? threads !== cores * 2 : !desktop;
      Object.assign(out, { family: `Core ${m[1]}`, model: `${m[2]}${m[3]}${suffix}`, generationLabel: t('cortex.hw.cpu.coreSerie', { valorM: m[2] }), architecture: 'Raptor Lake', segment: desktop ? 'desktop' : 'laptop', socket: desktop ? 'LGA1700' : null, memoryTypes: ['DDR4', 'DDR5'], pcie: desktop ? 5 : 4, hybrid, igpu: suffix !== 'F', year: m[2] === '1' ? 2024 : 2025, known: true });
      return out;
    }
    m = name.match(/\b(?:Core\s+i3-)?N(\d{2,3})\b/);
    if (m && /\bN\d{2,3}\b/.test(name) && !/Celeron\s+N\d{4}|Pentium.*N\d{4}|Atom/i.test(name)) {
      Object.assign(out, { family: /i3/i.test(name) ? 'Core i3' : null, model: `N${m[1]}`, generationLabel: t('cortex.hw.cpu.serie'), architecture: 'Alder Lake-N', segment: 'laptop', memoryTypes: ['DDR4', 'DDR5', 'LPDDR5'], pcie: 3, hybrid: false, efficiencyOnly: true, igpu: true, year: 2023, known: true,
        notes: [t('cortex.hw.cpu.soNucleosEficiencia'), t('cortex.hw.cpu.memoriaCanalUnicoProjetoProcessador')] });
      return out;
    }
    m = name.match(/\bi([3579])-(\d{3,5})([A-Z]{0,2}\d?)\b/i);
    const hedt = m ? intelHedt(`${m[2]}${m[3].toUpperCase()}`) : null;
    if (m && hedt) {
      Object.assign(out, { family: `Core i${m[1]}`, model: `${m[2]}${m[3].toUpperCase()}`, generationLabel: t('cortex.hw.cpu.seriePlataformaEntusiasta'), architecture: hedt.arch, segment: 'desktop', hedt: true, socket: hedt.socket,
        memoryTypes: hedt.ddr, memoryChannels: hedt.channels, pcie: 3, hybrid: false, unlocked: true, igpu: false, year: hedt.year, known: true, notes: hedt.channels === 4 ? [t('cortex.hw.cpu.memoria4CanaisUsePente')] : [] });
      return out;
    }
    if (m) {
      const digits = m[2];
      const generation = digits.length === 3 ? 1 : digits.startsWith('1') && /^1[0-4]/.test(digits) ? Number(digits.slice(0, 2)) : Number(digits[0]);
      const info = INTEL_GENS[generation];
      const suffix = m[3].toUpperCase();
      const flags = intelSuffix(suffix);
      const mobile = flags.mobile;
      let architecture = info ? info.arch : null;
      if (info && mobile) architecture = (/^G\d$/.test(suffix) && info.mobileGArch) || (/^H/.test(suffix) && info.mobileHArch) || info.mobileArch || info.arch;
      const desktopI5NonK12 = generation === 12 && m[1] === '5' && !mobile && !/K/.test(suffix);
      let hybrid = info?.hybrid ? !(m[1] === '3' && !mobile) && !desktopI5NonK12 : false;
      // Topologia real vence a regra do nome: P com HT + E sem HT dá threads ≠ 2 × núcleos.
      if (info?.hybrid && finite(cores) && finite(threads) && cores > 0) hybrid = threads !== cores * 2 && threads > cores ? true : threads === cores * 2 ? false : hybrid;
      Object.assign(out, {
        family: `Core i${m[1]}`, model: `${digits}${suffix}`, generation, generationLabel: t('cortex.hw.cpu.geracao', { generation }), architecture,
        segment: mobile ? 'laptop' : 'desktop', socket: mobile ? null : info?.socket || null, memoryTypes: info?.ddr || null,
        pcie: info ? (mobile && info.mobilePcie ? info.mobilePcie : info.pcie) : null, hybrid, unlocked: flags.unlocked,
        igpu: flags.igpu, year: info?.year || null, known: Boolean(info)
      });
      // 13ª/14ª geração de desktop com 65 W ou mais: instabilidade por desgaste de tensão (Vmin shift).
      if ((generation === 13 || generation === 14) && !mobile && suffix !== 'T' && (m[1] === '7' || m[1] === '9' || /K/.test(suffix))) out.raptorRisk = true;
      return out;
    }
    if (/Xeon/i.test(name)) return Object.assign(out, decodeXeon(name));
    if (/Pentium|Celeron/i.test(name)) return Object.assign(out, decodeIntelEntry(name));
    m = name.match(/\bCore\s*(?:\(TM\))?\s*m([357])?-?\s*(\d)(Y\d{2}|\d{3}Y)[a-z]?\b/i);
    if (m) {
      const generation = Number(m[2]);
      const info = INTEL_GENS[generation];
      return Object.assign(out, { family: m[1] ? `Core m${m[1]}` : 'Core M', model: `${m[2]}${m[3].toUpperCase()}`, generation, generationLabel: t('cortex.hw.cpu.geracao', { generation }), architecture: info ? info.mobileArch || info.arch : null, segment: 'laptop', igpu: true, year: info?.year || null, known: Boolean(info), notes: [t('cortex.hw.cpu.processadorBaixissimoConsumoSemVentoinha')] });
    }
    m = name.match(/Atom.*?\b(x[357]-)?([CZEND]\d{3,4})[A-Z]?\b/i);
    if (/Atom/i.test(name)) {
      const model = m ? `${m[1] || ''}${m[2]}`.toUpperCase().replace(/^X/, 'x') : null;
      let architecture = null;
      let year = null;
      if (m && /^Z8/i.test(m[2])) { architecture = 'Cherry Trail'; year = 2015; }
      else if (m && /^Z3/i.test(m[2])) { architecture = 'Bay Trail'; year = 2013; }
      else if (m && /^[ND]2[6-8]\d{2}$/i.test(m[2])) { architecture = 'Cedarview'; year = 2011; }
      else if (m && /^[ND][45]\d{2}$/i.test(m[2])) { architecture = 'Pineview'; year = 2010; }
      else if (m && /^N2\d{2}$/i.test(m[2])) { architecture = 'Diamondville'; year = 2008; }
      return Object.assign(out, { family: 'Atom', model, architecture, segment: 'entrada', igpu: true, memoryTypes: year && year <= 2011 ? ['DDR2', 'DDR3'] : null, year, known: Boolean(architecture), notes: year && year <= 2011 ? [t('cortex.hw.cpu.processadorNetbookMuitoLimitadoProgramas')] : [] });
    }
    if (/Core.?2/i.test(name)) {
      const kind = (name.match(/Core.?2\s*(Quad|Duo|Extreme|Solo)/i) || [])[1];
      Object.assign(out, { family: kind ? `Core 2 ${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()}` : 'Core 2', model: (name.match(/\b([QEXTPLSU]X?\d{4})\b/) || [])[1] || null, generationLabel: t('cortex.hw.cpu.anterior1Geracao'), year: 2006, memoryTypes: ['DDR2', 'DDR3'], known: true });
    }
    return out;
  }

  const AMD_ZEN = { zen: 'Zen', 'zen+': 'Zen+', zen2: 'Zen 2', zen3: 'Zen 3', 'zen3+': 'Zen 3+', zen4: 'Zen 4', zen5: 'Zen 5' };
  const AMD_YEAR = { zen: 2017, 'zen+': 2018, zen2: 2019, zen3: 2020, 'zen3+': 2022, zen4: 2022, zen5: 2024 };
  const DUAL_CCD_X3D = new Set(['7900X3D', '7950X3D', '9900X3D', '9950X3D']);
  // Ryzen de desktop derivados de APU (Renoir/Cezanne): mesmo numa B550, o slot da placa de vídeo roda em PCIe 3.0.
  const CEZANNE_PLAIN = new Set(['5500', '5700', '5100', '4500', '4100']);
  const AMD_MOBILE = /^(U|H|HS|HX|HX3D|H3D|HZ|E)$/;
  Object.assign(ctx, {
    AMD_MOBILE, AMD_YEAR, AMD_ZEN, CEZANNE_PLAIN, DUAL_CCD_X3D, GB, ageDays, cleanName, decodeIntel, finite, maker,
    product, str
  });
});
