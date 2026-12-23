/*
 * Placa de vídeo, telas, discos e rede: parte de src/hardware-kb.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['hardware-kb/telas-discos-rede'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const {
    GB, INTEGRATED, ageDays, cleanName, decodeChipset, decodeCpu, decodeGpu, decodeLink, decodeMemory, finite,
    maker, product, str
  } = ctx;
  /* ======================================================================================================
   * Telas, discos, rede, sistema
   * ==================================================================================================== */
  function decodeDisplay(display, gpus) {
    const raw = display && typeof display === 'object' ? display : {};
    const adapter = cleanName(raw.adapter);
    const gpu = gpus.find((item) => item.name && adapter && item.name.toLowerCase() === adapter.toLowerCase()) || null;
    const n = (value, max) => (finite(value) && value > 0 && value <= max ? value : null);
    return {
      name: str(raw.name, 60) || null, adapter: adapter || null, onIntegrated: gpu ? gpu.integrated : INTEGRATED.test(adapter), internal: raw.internal === true,
      width: n(raw.width, 16000), height: n(raw.height, 16000), hz: n(raw.hz, 1000), maxHz: n(raw.maxHz, 1000), maxWidth: n(raw.maxWidth, 16000), maxHeight: n(raw.maxHeight, 16000),
      output: str(raw.output, 20) || null, primary: raw.primary === true
    };
  }

  const SSD_MODEL = /\b(SA400|A400|SUV500|KC600|SKC\d|SHFS|SV300|SEDC|MZ-?[0-9A-Z]{4}|MX500|BX500|CT\d+(MX|BX)\d|WDS\d|SDSSD|SU\d{3}|SX\d{3,4}|PNY CS\d|CS900|CS1311|TS\d+G(SSD|MTS)|GOODRAM|IRDM|WD (Green|Blue) SA|Crucial_CT|Patriot (Burst|P2\d0)|KINGSTON SV|Netac|Rise Mode|Lexar NS\d|HIKVISION|XrayDisk|Colorful SL)/i;
  const HDD_MODEL = /^(ST\d{3,5}(DM|LM|VX|NM|NE|AS|LX|DX)|WDC WD\d|WD\d{2,}[A-Z]{2}|TOSHIBA (DT|MQ|HDW|MG|MD)|HGST|Hitachi H|SAMSUNG (HD|HM|SP)\d|ST\d{3,4}[A-Z]{2}\d)/i;
  function decodeDisk(disk) {
    const raw = disk && typeof disk === 'object' ? disk : {};
    const bus = str(raw.bus, 20).toUpperCase();
    const media = str(raw.media, 20).toUpperCase();
    const model = cleanName(raw.model);
    let kind = 'desconhecido';
    if (bus === 'USB') kind = 'usb';
    else if (bus === 'NVME' || /NVME/i.test(model)) kind = 'nvme';
    else if (media === 'SSD' || /\bSSD\b/i.test(model)) kind = 'ssd';
    else if (media === 'HDD' || (finite(raw.rpm) && raw.rpm > 0)) kind = 'hdd';
    // Sem tipo informado (MediaType "Unspecified", comum em controladoras RAID/AHCI antigas): o modelo entrega.
    else if (SSD_MODEL.test(model)) kind = 'ssd';
    else if (HDD_MODEL.test(model)) kind = 'hdd';
    const label = { nvme: 'SSD NVMe', ssd: 'SSD SATA', hdd: t('cortex.hw.resumo.hdDiscoMecanico'), usb: t('cortex.hw.resumo.unidadeUsb'), desconhecido: t('cortex.hw.resumo.unidade') }[kind];
    const n = (value, max) => (finite(value) && value >= 0 && value <= max ? value : null);
    return {
      model: model || null, kind, label, bus: bus || null, sizeBytes: n(raw.size, 1e15), system: raw.system === true, health: str(raw.health, 20) || null,
      wear: n(raw.wear, 100), tempC: n(raw.tempC, 120), powerOnHours: n(raw.powerOnHours, 1e6), readErrors: n(raw.readErrors, 1e9), link: decodeLink(raw.link)
    };
  }

  function decodeNetwork(adapter) {
    const raw = adapter && typeof adapter === 'object' ? adapter : {};
    const description = str(raw.description, 90);
    const wifi = raw.kind === 'wifi' || /Wi-?Fi|Wireless|802\.11|WLAN/i.test(`${description} ${raw.media || ''}`);
    const linkMbps = finite(raw.linkMbps) && raw.linkMbps > 0 && raw.linkMbps <= 400000 ? raw.linkMbps : null;
    return {
      name: str(raw.name, 40) || null, description: description || null, kind: wifi ? 'wifi' : 'ethernet', up: raw.up !== false, linkMbps,
      gigabitCapable: !wifi && !/Fast Ethernet|\bFE\b/i.test(description) && /gigabit|\bGbE\b|2\.5G|2500|5G\b|10G|1000|Ethernet Controller \(3\)|\bI2[0-9]{2}-?(V|LM|AT|IT)\b|E3100|AQC|AQtion|Killer|NetXtreme|AR81[3-7]1\b|AX88179/i.test(description),
      wifi: wifi && raw.wifi && typeof raw.wifi === 'object' ? {
        signal: finite(raw.wifi.signal) && raw.wifi.signal >= 0 && raw.wifi.signal <= 100 ? raw.wifi.signal : null,
        band: Math.round(raw.wifi.band * 10) === 24 || raw.wifi.band === 5 || raw.wifi.band === 6 ? raw.wifi.band : null,
        standard: /^802\.11[a-z]{1,2}$/i.test(String(raw.wifi.standard || '')) ? String(raw.wifi.standard).toLowerCase() : null
      } : null
    };
  }

  const CHASSIS = { 3: 'desktop', 4: 'desktop', 5: 'desktop', 6: 'desktop', 7: 'desktop', 15: 'desktop', 16: 'desktop', 8: 'laptop', 9: 'laptop', 10: 'laptop', 14: 'laptop', 31: 'laptop', 32: 'laptop', 30: 'laptop', 11: 'handheld', 13: 'aio', 35: 'minipc', 36: 'minipc' };
  const KIND_LABEL = { get desktop() { return t('cortex.hw.resumo.pcMesa'); }, get laptop() { return t('cortex.hw.resumo.notebook'); }, get handheld() { return t('cortex.hw.resumo.portatilJogos'); }, get aio() { return t('cortex.hw.resumo.tudoEmUm'); }, minipc: 'mini PC', get virtual() { return t('cortex.hw.resumo.maquinaVirtual'); } };
  // Máquina virtual: as "peças" são virtuais (disco que parece mecânico, vídeo da VM); vários conselhos não valem.
  const VIRTUAL_SYSTEM = /Virtual Machine|VMware|VirtualBox|QEMU|KVM|Bochs|Parallels|Xen|HVM domU|Standard PC \(|Google Compute|Amazon EC2|BHYVE|Cloud Hypervisor|Firecracker/i;
  const HANDHELDS = /Steam Deck|Jupiter|Galileo|ROG Ally|RC71L|RC72LA|Legion Go|83E1|Claw|MSI Claw|ONEXPLAYER|AYANEO|GPD Win/i;

  function decodeSystem(system, cpu, battery) {
    const raw = system && typeof system === 'object' ? system : {};
    const types = (Array.isArray(raw.chassis) ? raw.chassis : []).filter((value) => Number.isInteger(value));
    let kind = types.map((type) => CHASSIS[type]).find(Boolean) || null;
    if (HANDHELDS.test(`${raw.model || ''} ${raw.family || ''}`) || cpu?.segment === 'handheld') kind = 'handheld';
    if (!kind && raw.mobile === true) kind = 'laptop';
    if (!kind && cpu?.segment === 'laptop') kind = 'laptop';
    if (!kind && battery) kind = 'laptop';
    if (!kind && cpu?.segment === 'desktop') kind = 'desktop';
    const virtual = raw.hypervisor === true || VIRTUAL_SYSTEM.test(`${raw.manufacturer || ''} ${raw.model || ''} ${raw.family || ''}`);
    if (virtual) kind = 'virtual';
    return { kind, kindLabel: kind ? KIND_LABEL[kind] : null, maker: maker(raw.manufacturer), model: product(raw.model), virtual };
  }

  const WINDOWS_BUILDS = [[26200, 'Windows 11 25H2'], [26100, 'Windows 11 24H2'], [22631, 'Windows 11 23H2'], [22621, 'Windows 11 22H2'], [22000, 'Windows 11 21H2'], [19045, 'Windows 10 22H2'], [19044, 'Windows 10 21H2'], [19041, 'Windows 10 2004'], [10240, 'Windows 10']];
  function decodeOs(os) {
    const raw = os && typeof os === 'object' ? os : {};
    const build = Number.isInteger(raw.build) ? raw.build : null;
    if (raw.platform === 'linux') return { name: str(raw.name, 60) || t('cortex.hw.resumo.linux'), kernel: str(raw.kernel, 40) || null, build: null, windows10: false, platform: 'linux' };
    const label = build ? (WINDOWS_BUILDS.find(([min]) => build >= min) || [null, null])[1] : null;
    return { name: label || str(raw.caption, 60) || null, caption: str(raw.caption, 60) || null, build, windows10: Boolean(build && build < 22000), platform: 'win32' };
  }

  /* ======================================================================================================
   * Perfil completo
   * ==================================================================================================== */
  function identify(inventory, { now = Date.now() } = {}) {
    const inv = inventory && typeof inventory === 'object' ? inventory : {};
    const cpu = decodeCpu(inv.cpu);
    let battery = inv.battery && finite(inv.battery.designWh) && inv.battery.designWh > 0 ? {
      designWh: inv.battery.designWh, fullWh: finite(inv.battery.fullWh) ? inv.battery.fullWh : null,
      wear: finite(inv.battery.fullWh) && inv.battery.fullWh > 0 ? Math.max(0, Math.min(100, Math.round((1 - inv.battery.fullWh / inv.battery.designWh) * 100))) : null
    } : null;
    if (!battery && inv.battery && finite(inv.battery.wear)) battery = { designWh: null, fullWh: null, wear: Math.max(0, Math.min(100, Math.round(inv.battery.wear))) };
    const system = decodeSystem(inv.system, cpu, battery);
    const boardRaw = inv.board && typeof inv.board === 'object' ? inv.board : {};
    const biosRaw = inv.bios && typeof inv.bios === 'object' ? inv.bios : {};
    const board = {
      maker: maker(boardRaw.manufacturer), product: product(boardRaw.product),
      chipset: decodeChipset(product(boardRaw.product), cpu) || decodeChipset(product(inv.system?.model), cpu),
      bios: { vendor: str(biosRaw.vendor, 40) || null, version: str(biosRaw.version, 40) || null, date: /^\d{4}-\d{2}-\d{2}$/.test(String(biosRaw.date || '')) ? biosRaw.date : null, ageDays: ageDays(biosRaw.date, now) }
    };
    const gpus = (Array.isArray(inv.gpus) ? inv.gpus : []).slice(0, 6).map((gpu) => decodeGpu(gpu, now)).filter((gpu) => gpu.name);
    const displays = (Array.isArray(inv.displays) ? inv.displays : []).slice(0, 8).map((display) => decodeDisplay(display, gpus));
    const disks = (Array.isArray(inv.disks) ? inv.disks : []).slice(0, 12).map(decodeDisk).filter((disk) => !disk.sizeBytes || disk.sizeBytes >= 1e9)
      .map((disk) => (system.virtual && !disk.model ? { ...disk, kind: 'virtual', label: t('cortex.hw.resumo.discoVirtual') } : disk));
    const network = (Array.isArray(inv.network) ? inv.network : []).slice(0, 8).map(decodeNetwork);
    return {
      kind: system.kind, kindLabel: system.kindLabel, virtual: system.virtual, system: { maker: system.maker, model: system.model }, cpu, board,
      memory: decodeMemory(inv.memory, cpu), gpus, displays, disks, network, battery, usb: inv.usb || null, os: decodeOs(inv.os),
      nvmeControllers: (Array.isArray(inv.nvme) ? inv.nvme : []).slice(0, 6).map((item) => ({ name: str(item?.name, 60) || null, link: decodeLink(item?.link) })).filter((item) => item.link)
    };
  }

  /* ======================================================================================================
   * Frases curtas para a constelação e para o cartão "Seu PC"
   * ==================================================================================================== */
  const decimal = (value) => fmtNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  /** "BIOS F20 de 2024-08-01": nome, versão (quando há) e data, na ordem de cada idioma. */
  const versionLine = (name, version, date) => (version ? t('cortex.hw.resumo.versaoEData', { name, version, date }) : t('cortex.hw.resumo.nomeEData', { name, date }));
  const gbText = (bytes) => {
    const value = bytes / GB;
    return `${value >= 10 || Number.isInteger(value) ? Math.round(value) : decimal(value)} GB`;
  };
  const LAYOUT_TEXT = { get single() { return t('cortex.hw.resumo.canalUnico'); }, get 'single-by-design'() { return t('cortex.hw.resumo.canalUnicoProjetoProcessador'); }, get dual() { return t('cortex.hw.resumo.dualChannel'); }, get quad() { return t('cortex.hw.resumo.quatroCanais'); }, get 'same-channel'() { return t('cortex.hw.resumo.pentesMesmoCanal'); }, desconhecido: null };

  /** Nome como vem na caixa: "Intel Core i7-13650HX", "AMD Ryzen 7 5800X3D". */
  function cpuTitle(cpu, { vendor = true } = {}) {
    if (!cpu) return null;
    const model = /^(Core [im]\d|Core M|A\d{1,2})$/.test(cpu.family || '') && cpu.model ? `${cpu.family}-${cpu.model}` : [cpu.family, cpu.model].filter(Boolean).join(' ');
    return [vendor ? cpu.vendor : null, model].filter(Boolean).join(' ') || cpu.name || null;
  }

  function cpuLine(cpu) {
    const head = cpuTitle(cpu) || t('cortex.hw.resumo.processador');
    const bits = [cpu.architecture, cpu.generationLabel && !String(cpu.architecture || '').includes(cpu.generationLabel) ? cpu.generationLabel : null].filter(Boolean);
    const threads = cpu.threads && cpu.threads !== cpu.cores ? ` / ${cpu.threads} threads` : '';
    const cores = cpu.cores ? t('cortex.hw.resumo.nucleos', { cores: cpu.cores, threads }) : null;
    const extra = [cores, cpu.hybrid ? t('cortex.hw.resumo.nucleosP') : null, cpu.x3d ? '3D V-Cache' : null, cpu.socket].filter(Boolean);
    return [head, bits.join(', '), extra.join(', ')].filter(Boolean).join(' · ');
  }

  function memoryLine(memory) {
    if (!memory.totalBytes) return null;
    const count = memory.modules.length;
    const sizes = count ? [...new Set(memory.modules.map((module) => gbText(module.capacityBytes)))] : [];
    // Pentes iguais: "2 pentes de 8 GB"; diferentes: "3 pentes (8 GB + 8 GB + 4 GB)".
    let head = gbText(memory.totalBytes);
    if (memory.soldered) head = t('cortex.hw.resumo.soldadosPlaca', { totalBytes: gbText(memory.totalBytes) });
    else if (count === 1) head = t('cortex.hw.resumo.1Pente', { sizes: sizes[0] });
    else if (count && sizes.length === 1) head = t('cortex.hw.resumo.pentes', { total: count, sizes: sizes[0] });
    else if (count) head = t('cortex.hw.resumo.pentesDiferentes', { total: count, sizes: memory.modules.map((module) => gbText(module.capacityBytes)).join(' + ') });
    const speed = memory.configured ? (memory.type ? memory.type + '-' : '') + memory.configured : memory.type;
    const layoutText = memory.layout === 'dual' && memory.channels === 3 ? t('cortex.hw.resumo.tresCanais') : LAYOUT_TEXT[memory.layout];
    return [head, layoutText, speed].filter(Boolean).join(', ');
  }

  function boardLine(board) {
    const name = [board.maker, board.product].filter(Boolean).join(' ');
    if (!name) return null;
    const chipset = board.chipset ? `chipset ${board.chipset.vendor} ${board.chipset.id} (${board.chipset.socket}, ${board.chipset.ddr})` : null;
    return chipset ? `${name} → ${chipset}` : name;
  }

  function gpuLine(gpu) {
    let kind = t('cortex.hw.resumo.placaVideo');
    if (gpu.basicDriver) kind = t('cortex.hw.resumo.semDriverVideo');
    else if (gpu.virtual) kind = t('cortex.hw.resumo.videoMaquinaVirtual');
    else if (gpu.integrated) kind = t('cortex.hw.resumo.videoIntegrado');
    else if (gpu.family) kind = `${gpu.family}, ${gpu.architecture}`;
    const vram = gpu.vramBytes && !gpu.integrated ? gbText(gpu.vramBytes) : null;
    return `${gpu.name} · ${[kind, vram].filter(Boolean).join(', ')}`;
  }

  function displayLine(display) {
    if (!display.width || !display.hz) return null;
    const max = display.maxHz && display.maxHz > display.hz ? ` ${t('cortex.hw.resumo.aceitaAteHz', { maxHz: display.maxHz })}` : '';
    return t('cortex.hw.resumo.telaHz', { name: display.name || t('cortex.hw.resumo.monitor'), size: `${display.width}×${display.height}`, hz: display.hz, max });
  }

  function diskLine(disk, system = t('cortex.hw.resumo.windows')) {
    let size = null;
    if (disk.sizeBytes >= 1e12) size = `${fmtNumber(disk.sizeBytes / 1e12, { maximumFractionDigits: 1 })} TB`;
    else if (disk.sizeBytes) size = `${Math.round(disk.sizeBytes / 1e9)} GB`;
    const details = [disk.label, size, disk.system ? t('cortex.hw.resumo.com', { system }) : null];
    return disk.model ? `${disk.model}: ${details.filter(Boolean).join(', ')}` : details.filter(Boolean).join(', ');
  }

  /**
   * Nome curtinho de cada peça, escrito embaixo da estrela na constelação: "Ryzen 7 5700X3D", "ASUS B550",
   * "2×8 GB DDR4", "RTX 4060 Ti", "SSD NVMe 1 TB", "Wi-Fi 6", "Windows 11 24H2". Peça desconhecida fica sem nome.
   */
  function shortNames(profile) {
    const p = profile && typeof profile === 'object' ? profile : {};
    const cut = (text, max = 24) => {
      const clean = String(text || '').replace(/\s+/g, ' ').trim();
      return clean.length > max ? `${clean.slice(0, max - 1).trim()}…` : clean;
    };
    const names = {};
    const cpu = p.cpu || {};
    let cpuName = cpu.family ? cpuTitle(cpu, { vendor: false }) : cleanName(cpu.name).replace(/\b(Processor|CPU)\b.*$/i, '').replace(/@.*$/, '');
    if (/^Steam Deck/.test(cpu.generationLabel || '')) cpuName = t('cortex.hw.resumo.apuSteamDeck');
    else if (cpu.arm && cpu.family) cpuName = cpu.family;
    if (cpuName) names.cpu = cut(cpuName.replace(/\bCPU\s+/i, ''));
    const board = p.board || {};
    if (/valve/i.test(`${board.maker || ''} ${p.system?.maker || ''}`)) names.board = 'Steam Deck';
    else if (board.chipset?.id) names.board = cut([board.maker, board.chipset.id].filter(Boolean).join(' '));
    else if (p.kind === 'laptop' && p.system?.model) names.board = cut(p.system.model);
    else if (board.product) names.board = cut([board.maker, board.product].filter(Boolean).join(' '));
    else if (p.virtual) names.board = t('cortex.hw.resumo.maquinaVirtual');
    const memory = p.memory || {};
    if (memory.totalBytes) {
      const sizes = [...new Set((memory.modules || []).map((module) => module.capacityBytes))];
      const count = (memory.modules || []).length;
      const head = count > 1 && sizes.length === 1 && !memory.soldered ? `${count}×${gbText(sizes[0])}` : gbText(memory.totalBytes);
      names.memory = cut([head, memory.type].filter(Boolean).join(' '));
    }
    const gpus = p.gpus || [];
    const gpu = gpus.find((item) => item.discrete) || gpus.find((item) => item.integrated) || gpus[0];
    if (gpu?.name) {
      let name = gpu.name.replace(/\((R|TM)\)/gi, '').replace(/\s*\(\d+\s*GB\)/i, '').replace(/^NVIDIA\s+/i, '').replace(/^GeForce\s+(?=RTX|GTX|GT|MX)/i, '')
        .replace(/^(AMD\s+)?Radeon\s+(?=RX|Pro|R\d|Vega|HD)/i, '').replace(/^AMD\s+(?=Radeon\s+VII)/i, '').replace(/^AMD\s+(?=Radeon\s+\d)/i, '').replace(/^(Intel|Qualcomm)\s+/i, '')
        .replace(/(?:\s+(?:Laptop GPU|Ada Generation|GPU|Graphics|Series|Laptop(?! GPU)))+$/i, '').replace(/\s+Graphics\b/i, '').replace(/\s+/g, ' ').trim();
      if (gpu.integrated && /^(AMD\s+)?Radeon$/i.test(name)) name = t('cortex.hw.resumo.radeonIntegrada');
      else if (gpu.integrated && /^(Arc|Graphics|)$/i.test(name)) name = gpu.vendor === 'Intel' ? t('cortex.hw.resumo.videoIntelIntegrado') : t('cortex.hw.resumo.videoIntegrado');
      if (/Custom GPU 0(405|932)/i.test(gpu.name)) name = t('cortex.hw.resumo.videoSteamDeck');
      if (/RTX\s+\d{4}\s+Ada/i.test(gpu.name)) name = `${name} Ada`;
      if (gpu.virtual) name = /Hyper-V/i.test(gpu.name) ? t('cortex.hw.resumo.videoHyperV') : t('cortex.hw.resumo.videoVirtual');
      if (gpu.basicDriver) name = t('cortex.hw.resumo.semDriver');
      names.gpu = cut(name);
    }
    const disks = p.disks || [];
    const disk = disks.find((item) => item.system) || disks[0];
    if (disk) {
      let size = '';
      if (disk.sizeBytes >= 1e12) size = `${fmtNumber(disk.sizeBytes / 1e12, { maximumFractionDigits: 1 })} TB`;
      else if (disk.sizeBytes) size = `${Math.round(disk.sizeBytes / 1e9)} GB`;
      const label = { nvme: 'SSD NVMe', ssd: 'SSD', hdd: 'HD', usb: 'USB', virtual: t('cortex.hw.resumo.discoVirtual') }[disk.kind] || t('cortex.hw.resumo.disco');
      const more = disks.length > 1 ? ` +${disks.length - 1}` : '';
      names.disk = cut(`${label} ${size}`.trim() + more);
    }
    const adapters = (p.network || []).filter((item) => item.up);
    const net = adapters.find((item) => item.kind === 'ethernet' && item.linkMbps) || adapters.find((item) => item.kind === 'wifi') || adapters[0];
    if (net) {
      const WIFI = { be: 'Wi-Fi 7', ax: 'Wi-Fi 6', ac: 'Wi-Fi 5', n: 'Wi-Fi 4' };
      const speed = (mbps) => (mbps >= 1000 ? `${fmtNumber(mbps / 1000, { maximumFractionDigits: 1 })} Gb/s` : `${mbps} Mb/s`);
      if (net.kind === 'wifi') names.network = WIFI[(net.wifi?.standard || '').replace('802.11', '')] || 'Wi-Fi';
      else names.network = net.linkMbps ? t('cortex.hw.resumo.caboVelocidade', { speed: speed(net.linkMbps) }) : t('cortex.hw.resumo.cabo');
    }
    if (p.os?.name) names.windows = cut(p.os.name.replace(/^Microsoft\s+/i, ''));
    return names;
  }
  Object.assign(ctx, {
    LAYOUT_TEXT, boardLine, cpuLine, cpuTitle, decodeDisk, decodeDisplay, decodeNetwork, decodeOs, decodeSystem,
    diskLine, displayLine, gbText, gpuLine, identify, memoryLine, shortNames, versionLine
  });
});
