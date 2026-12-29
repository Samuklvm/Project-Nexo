/*
 * Leitura do que os scripts devolvem: parte de electron/deep-scan.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
const { PS_HEAD } = require('./scripts-windows.cjs');
const { comSaude } = require('../broker/leituras.cjs');

/*
 * Drivers das peças que importam (vídeo, rede, áudio, chipset, armazenamento, Bluetooth): nome, quem fez o driver,
 * versão, data, assinatura e o par fabricante:dispositivo do hardware (VEN/DEV), sem caminho de arquivo.
 */
const DRIVERS_SCRIPT = PS_HEAD + String.raw`
$cls = @('DISPLAY', 'NET', 'MEDIA', 'SYSTEM', 'HDC', 'SCSIADAPTER', 'BLUETOOTH')
# Da classe SYSTEM só os drivers de fabricante (chipset, ME, PSP); os genéricos da Microsoft são centenas e não mudam nada.
$rows = @(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName -and $cls -contains ([string]$_.DeviceClass).ToUpper() -and (([string]$_.DeviceClass).ToUpper() -ne 'SYSTEM' -or [string]$_.DriverProviderName -notmatch '^Microsoft') } | ForEach-Object {
  $hw = [string](@($_.HardWareID)[0])
  $ids = ''
  if ($hw -match '(VEN|VID)_([0-9A-Fa-f]{4}).*?(DEV|PID)_([0-9A-Fa-f]{4})') { $ids = ($Matches[2] + ':' + $Matches[4]).ToUpper() }
  @{ name = [string]$_.DeviceName; cls = ([string]$_.DeviceClass).ToUpper(); provider = [string]$_.DriverProviderName; maker = [string]$_.Manufacturer; version = [string]$_.DriverVersion; date = (DU $_.DriverDate); ids = $ids; signed = [bool]$_.IsSigned }
} | Select-Object -First 220)
[Console]::Out.Write((ConvertTo-Json -InputObject $rows -Depth 3 -Compress))`;

/* Erros que apareceram DURANTE a verificação (desde NEXO_SINCE, em ms Unix): hardware (WHEA), vídeo e disco. */
const DURING_SCRIPT = PS_HEAD + String.raw`
$ms = [double]$env:NEXO_SINCE
if (-not $ms -or $ms -lt 1e12) { $ms = [DateTimeOffset]::UtcNow.AddMinutes(-15).ToUnixTimeMilliseconds() }
$since = [DateTimeOffset]::FromUnixTimeMilliseconds([int64]$ms).LocalDateTime
function C($providers, $ids) {
  $n = 0
  foreach ($prov in $providers) {
    $f = @{ LogName = 'System'; ProviderName = $prov; StartTime = $since }
    if ($ids) { $f.Id = $ids }
    try { $n += @(Get-WinEvent -FilterHashtable $f -MaxEvents 50 -ErrorAction Stop).Count } catch {}
  }
  return $n
}
$out = @{ whea = (C @('Microsoft-Windows-WHEA-Logger') $null); tdr = (C @('Display') @(4101)); disk = (C @('disk', 'stornvme', 'storahci', 'iaStorAC', 'iaStorA', 'iaStorAVC', 'nvme') @(7, 51, 129, 153)); gpu = (C @('nvlddmkm') @(13, 14, 153)) }
[Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))`;

/* ======================================================================================================
 * Saneamento
 * ==================================================================================================== */
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const text = (value, max = 120) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const asList = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : []);
const num = (value, min, max) => { const n = Number(value); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const isoDate = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value || '')) ? String(value).slice(0, 10) : null);
const isoTime = (value) => { const at = Date.parse(String(value || '')); return Number.isFinite(at) ? new Date(at).toISOString() : null; };

function parseJson(stdout) {
  const raw = String(stdout || '').trim();
  if (!raw) return null;
  try { return JSON.parse(raw.slice(raw.indexOf('{'))); } catch { return null; }
}

/** Saída do netsh (traduzida no idioma do Windows): só sinal, padrão e faixa; o nome da rede é descartado. */
function parseWlan(output) {
  const value = String(output || '');
  if (!value.trim()) return null;
  const signal = value.match(/:\s*(\d{1,3})\s*%/);
  if (!signal) return null;
  const standard = value.match(/802\.11([a-z]{1,2})\b/i);
  const channel = value.match(/(?:Channel|Canal|Kanal|Canale)\s*:\s*(\d{1,3})/i);
  const band = value.match(/:\s*(2[,.]4|5|6)\s*GHz/i);
  let bandValue = band ? Number(band[1].replace(',', '.')) : null;
  if (bandValue === null && channel) bandValue = Number(channel[1]) >= 32 ? 5 : 2.4;
  return { signal: num(Number(signal[1]), 0, 100), standard: standard ? `802.11${standard[1].toLowerCase()}` : null, band: bandValue, channel: channel ? num(Number(channel[1]), 1, 233) : null };
}

const OUTPUT_TECH = { 0: 'VGA', 4: 'DVI', 5: 'HDMI', 6: 'interno', 10: 'DisplayPort', 11: 'interno', 13: 'interno', 15: 'Miracast', 16: 'USB' };
function outputOf(value) {
  // Sem linha no WmiMonitorConnectionParams o PowerShell manda null: é "desconhecido", não VGA (0).
  if (value === null || value === undefined || value === '') return { output: null, internal: false };
  const n = Number(value);
  if (!Number.isFinite(n)) return { output: null, internal: false };
  if (n === 0x80000000 || n === -0x80000000 || n === 6 || n === 11 || n === 13) return { output: 'interno', internal: true };
  return { output: OUTPUT_TECH[n] || null, internal: false };
}

const link = (value) => (value && typeof value === 'object' ? { curSpeed: num(value.curSpeed, 1, 6), maxSpeed: num(value.maxSpeed, 1, 6), curWidth: num(value.curWidth, 1, 32), maxWidth: num(value.maxWidth, 1, 32) } : null);

/** Inventário bruto (Windows) → o formato que NexoHardware.identify entende. Tudo conferido e cortado. */
function parseInventory(stdout, saude = null) {
  const raw = parseJson(stdout);
  if (!raw || typeof raw !== 'object') return null;
  // Sem administrador o Windows esconde os contadores de cada disco: o que faltar vem do serviço de ajustes.
  const discos = comSaude(raw.disks, saude, ({ contadores: c }, disco) => (c ? { wear: disco.wear ?? c.wear, tempC: disco.tempC ?? c.temp, powerOnHours: disco.powerOnHours ?? c.poh, readErrors: disco.readErrors ?? c.readErr } : {}));
  const cpu = raw.cpu || {};
  const wlan = parseWlan(raw.wlan);
  return {
    platform: 'win32',
    cpu: { name: text(cpu.name, 120), manufacturer: text(cpu.manufacturer, 40), cores: num(cpu.cores, 1, 512), threads: num(cpu.threads, 1, 1024), baseMHz: num(cpu.baseMHz, 100, 10000), l3KB: num(cpu.l3KB, 1, 1e6), socket: text(cpu.socket, 30) },
    board: { manufacturer: text(raw.board?.manufacturer, 50), product: text(raw.board?.product, 60), version: text(raw.board?.version, 30) },
    bios: { vendor: text(raw.bios?.vendor, 40), version: text(raw.bios?.version, 40), date: isoDate(raw.bios?.date) },
    system: { manufacturer: text(raw.system?.manufacturer, 50), model: text(raw.system?.model, 60), family: text(raw.system?.family, 60), mobile: raw.system?.mobile === true, chassis: asList(raw.system?.chassis).map(Number).filter(Number.isInteger).slice(0, 4) },
    memory: {
      modules: asList(raw.memory?.modules).slice(0, 16).map((module) => ({
        capacity: num(module.capacity, 1, 2 ** 42), speed: num(module.speed, 0, 20000), configured: num(module.configured, 0, 20000), manufacturer: text(module.manufacturer, 40),
        part: text(module.part, 40), type: num(module.type, 0, 255), formFactor: num(module.formFactor, 0, 64), locator: text(module.locator, 40), bank: text(module.bank, 40)
      })).filter((module) => module.capacity),
      slots: num(raw.memory?.slots, 1, 64), maxBytes: num(raw.memory?.maxBytes, 1, 2 ** 50)
    },
    gpus: asList(raw.gpus).slice(0, 6).map((gpu) => ({ name: text(gpu.name, 80), vendorId: /^[0-9A-F]{4}$/i.test(String(gpu.vendorId || '')) ? String(gpu.vendorId).toUpperCase() : null, deviceId: /^[0-9A-F]{4}$/i.test(String(gpu.deviceId || '')) ? String(gpu.deviceId).toUpperCase() : null, driverVersion: text(gpu.driverVersion, 40), driverDate: isoDate(gpu.driverDate), vramBytes: num(gpu.vramBytes, 1, 2 ** 40), janelaBytes: num(gpu.janelaBytes, 1, 2 ** 40), link: link(gpu.link), problem: num(gpu.problem, 0, 64) })).filter((gpu) => gpu.name),
    nvme: asList(raw.nvme).slice(0, 6).map((item) => ({ name: text(item.name, 60), link: link(item.link) })),
    displays: asList(raw.displays).slice(0, 8).map((display) => ({ adapter: text(display.adapter, 80), name: text(display.name, 60), ...outputOf(display.output), width: num(display.width, 1, 16000), height: num(display.height, 1, 16000), hz: num(display.hz, 1, 1000), maxHz: num(display.maxHz, 1, 1000), maxWidth: num(display.maxWidth, 1, 16000), maxHeight: num(display.maxHeight, 1, 16000), primary: display.primary === true })),
    disks: discos.slice(0, 12).map((disk) => ({ model: text(disk.model, 80), media: text(disk.media, 20), bus: text(disk.bus, 20), size: num(disk.size, 1, 1e15), health: text(disk.health, 20), rpm: num(disk.rpm, 1, 20000), system: disk.system === true, wear: num(disk.wear, 0, 100), tempC: num(disk.tempC, 1, 120), powerOnHours: num(disk.powerOnHours, 0, 1e6), readErrors: num(disk.readErrors, 0, 1e9) })),
    network: asList(raw.network).slice(0, 8).map((adapter) => {
      const wifi = Number(adapter.ndis) === 9 || /Wi-?Fi|Wireless|802\.11|WLAN/i.test(String(adapter.description || ''));
      return { name: text(adapter.name, 40), description: text(adapter.description, 90), up: adapter.up === true, linkMbps: num(adapter.linkMbps, 1, 400000), kind: wifi ? 'wifi' : 'ethernet', wifi: wifi && adapter.up === true ? wlan : null };
    }),
    battery: raw.battery && typeof raw.battery === 'object' ? (num(raw.battery.designWh, 1, 500) ? { designWh: num(raw.battery.designWh, 1, 500), fullWh: num(raw.battery.fullWh, 1, 500) } : raw.battery.present === true ? { present: true } : null) : null,
    os: { platform: 'win32', caption: text(raw.os?.caption, 60), build: num(raw.os?.build, 1, 99999), lastBoot: isoDate(raw.os?.lastBoot), installDate: isoDate(raw.os?.installDate) }
  };
}

const eventSum = (value) => ({ count: num(value?.count, 0, 100000) || 0, last: isoTime(value?.last), first: isoTime(value?.first) });

/** Saúde (Windows): contagens de eventos, nomes de programa/driver (sem caminho), reinício pendente, paginação… */
function parseHealth(stdout) {
  const raw = parseJson(stdout);
  if (!raw || typeof raw !== 'object') return null;
  const events = {};
  for (const key of ['bugcheck', 'unexpected', 'whea', 'tdr', 'disk', 'storReset', 'ntfs', 'firmwareLimit', 'appCrash', 'appHang', 'updateFail', 'lowMemory', 'gpuErrors']) events[key] = eventSum(raw.events?.[key]);
  // A mesma tela azul aparece no 1001 e no 41: por código, vale a maior das duas contagens (nunca a soma).
  const codes = new Map();
  for (const list of [raw.bugCodes, raw.kpCodes]) {
    const local = new Map();
    for (const item of asList(list)) {
      const code = /^0x[0-9a-f]{8}$/i.test(String(item?.code || '')) ? String(item.code).toLowerCase() : null;
      const count = num(item?.count, 0, 100000) || 0;
      if (code && count) local.set(code, (local.get(code) || 0) + count);
    }
    for (const [code, count] of local) codes.set(code, Math.max(codes.get(code) || 0, count));
  }
  const loss = raw.powerLoss && typeof raw.powerLoss === 'object' ? raw.powerLoss : null;
  const exe = (value) => text(String(value || '').split(/[\\/]/).pop(), 60);
  const guid = (value) => (/^[0-9a-f-]{36}$/i.test(String(value || '').trim()) ? String(value).trim().toLowerCase() : null);
  const plan = String(raw.plan || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return {
    platform: 'win32', events,
    bugCodes: [...codes].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([code, count]) => ({ code, count })),
    powerLoss: loss ? { bugcheck: num(loss.bugcheck, 0, 100000) || 0, button: num(loss.button, 0, 100000) || 0, sleep: num(loss.sleep, 0, 100000) || 0, silent: num(loss.silent, 0, 100000) || 0 } : null,
    wheaIds: asList(raw.events?.wheaIds).slice(0, 12).map((item) => ({ id: num(item.id, 0, 100000), count: num(item.count, 0, 100000) || 0 })).filter((item) => item.id !== null),
    tdrDrivers: asList(raw.events?.tdrDrivers).slice(0, 4).map((item) => ({ driver: exe(item.driver), count: num(item.count, 0, 100000) || 0 })),
    crashes: asList(raw.crashes).slice(0, 8).map((item) => ({ app: exe(item.app), count: num(item.count, 0, 100000) || 0, modules: asList(item.modules).slice(0, 2).map(exe).filter(Boolean) })).filter((item) => item.app),
    hangs: asList(raw.hangs).slice(0, 6).map((item) => ({ app: exe(item.app), count: num(item.count, 0, 100000) || 0 })).filter((item) => item.app),
    rebootPending: { servicing: raw.rebootPending?.servicing === true, update: raw.rebootPending?.update === true },
    fastStartup: raw.fastStartup === 1 ? true : raw.fastStartup === 0 ? false : null,
    hibernate: raw.hibernate === 1 ? true : raw.hibernate === 0 ? false : null,
    lastBoot: isoTime(raw.lastBoot),
    memory: { totalKB: num(raw.memory?.totalKB, 1, 2 ** 40), freeKB: num(raw.memory?.freeKB, 0, 2 ** 40), virtualKB: num(raw.memory?.virtualKB, 1, 2 ** 42), freeVirtualKB: num(raw.memory?.freeVirtualKB, 0, 2 ** 42) },
    pagefile: { automatic: raw.pagefile?.automatic === true, files: asList(raw.pagefile?.files).slice(0, 8).map((item) => ({ drive: /^[A-Za-z]$/.test(String(item.drive || '')) ? String(item.drive).toUpperCase() : null, allocMB: num(item.allocMB, 0, 1e7), usedMB: num(item.usedMB, 0, 1e7), peakMB: num(item.peakMB, 0, 1e7) })) },
    compression: typeof raw.compression === 'boolean' ? raw.compression : null, sysmain: num(raw.sysmain, 0, 4),
    planGuid: plan ? plan[0].toLowerCase() : null, overlayAc: guid(raw.overlayAc), overlayDc: guid(raw.overlayDc),
    problemDevices: asList(raw.problemDevices).slice(0, 12).map((item) => ({ name: text(item.name, 80), code: num(item.code, 1, 64) })).filter((item) => item.name && item.code),
    vcacheService: raw.vcacheService === true, gameBar: raw.gameBar === true,
    software: asList(raw.software).slice(0, 20).map((item) => text(item, 60)).filter(Boolean)
  };
}

/** Drivers: só texto curto e campos conhecidos; data no formato AAAA-MM-DD. */
function parseDrivers(stdout) {
  const body = String(stdout || '').trim();
  const start = body.search(/[[{]/);
  let raw = null;
  try { raw = start >= 0 ? JSON.parse(body.slice(start)) : null; } catch { raw = null; }
  return asList(raw).slice(0, 220).map((item) => ({
    name: text(item?.name, 90), cls: text(item?.cls, 16).toUpperCase(), provider: text(item?.provider, 60), maker: text(item?.maker, 60),
    version: text(item?.version, 40), date: isoDate(item?.date), ids: /^[0-9A-F]{4}:[0-9A-F]{4}$/.test(String(item?.ids || '')) ? item.ids : null, signed: item?.signed === false ? false : item?.signed === true ? true : null
  })).filter((item) => item.name && item.cls);
}
function parseDuring(stdout) {
  const raw = parseJson(stdout);
  if (!raw || typeof raw !== 'object') return null;
  return { whea: num(raw.whea, 0, 1000) || 0, tdr: num(raw.tdr, 0, 1000) || 0, disk: num(raw.disk, 0, 1000) || 0, gpu: num(raw.gpu, 0, 1000) || 0 };
}

/** Uma linha da observação (meta, leitura ou fim). Caminhos ficam, porque quem lê é o processo principal. */
function parseObserveLine(line) {
  let raw;
  try { raw = JSON.parse(String(line || '')); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const procInfo = (map) => {
    const out = new Map();
    for (const [pid, info] of Object.entries(map && typeof map === 'object' ? map : {})) {
      const id = Number(pid);
      if (!Number.isInteger(id) || id <= 0 || !info) continue;
      out.set(id, { name: text(info.name, 60), path: typeof info.path === 'string' && info.path.length < 400 ? info.path : null, window: info.window === true });
      if (out.size >= 1500) break;
    }
    return out;
  };
  if (raw.kind === 'meta') {
    const services = new Map();
    for (const [pid, names] of Object.entries(raw.services && typeof raw.services === 'object' ? raw.services : {})) {
      const id = Number(pid);
      if (Number.isInteger(id) && id > 0) services.set(id, asList(names).slice(0, 40).map((name) => text(name, 60)).filter((name) => /^[\w.$ -]+$/.test(name)));
    }
    return { kind: 'meta', self: num(raw.self, 1, 2 ** 31), cores: num(raw.cores, 1, 1024), services, procs: procInfo(raw.procs) };
  }
  if (raw.kind === 'tick') {
    const seen = new Set();
    const procs = [];
    for (const row of asList(raw.procs)) {
      const pid = num(row?.pid, 1, 2 ** 31);
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      procs.push({ pid, cpu: num(row.cpu, 0, 100) || 0, io: num(row.io, 0, 1e12) || 0, mem: num(row.mem, 0, 2 ** 42) || 0 });
    }
    const gpu = asList(raw.gpu).slice(0, 40).map((row) => ({ pid: num(row?.pid, 1, 2 ** 31), util: num(row?.util, 0, 100) || 0, engine: /^[\w ]{1,20}$/.test(String(row?.engine || '')) ? String(row.engine) : null, d3: num(row?.d3, 0, 100) })).filter((row) => row.pid);
    const motores = asList(raw.motores).slice(0, 24).map((m) => ({
      id: text(m?.id, 80), tipo: text(m?.tipo, 20), uso: num(m?.uso, 0, 1000) || 0,
      donos: asList(m?.donos).slice(0, 8).map((d) => ({ pid: num(d?.pid, 1, 2 ** 31), uso: num(d?.uso, 0, 100) || 0 })).filter((d) => d.pid)
    })).filter((m) => m.id && m.tipo);
    const c = raw.cpu || {};
    return {
      kind: 'tick', i: num(raw.i, 0, 1000), t: num(raw.t, 0, 1e14) || Date.now(), procs, gpu, motores, fresh: procInfo(raw.fresh),
      cpu: { total: num(c.total, 0, 100), dpc: num(c.dpc, 0, 100), irq: num(c.irq, 0, 100), maxFreq: num(c.maxFreq, 0, 200), perf: num(c.perf, 0, 400), limit: num(c.limit, 0, 100), mhz: num(c.mhz, 0, 20000) },
      mem: { availMB: num(raw.mem?.availMB, 0, 1e8), hardFaults: num(raw.mem?.hardFaults, 0, 1e9), commit: num(raw.mem?.commit, 0, 2 ** 50), limit: num(raw.mem?.limit, 0, 2 ** 50) },
      disk: { busy: num(raw.disk?.busy, 0, 100), queue: num(raw.disk?.queue, 0, 1e5), bytes: num(raw.disk?.bytes, 0, 1e12) },
      sys: { queue: num(raw.sys?.queue, 0, 1e5), switches: num(raw.sys?.switches, 0, 1e9) }
    };
  }
  if (raw.kind === 'end' || raw.kind === 'error') return { kind: raw.kind };
  return null;
}

function parseLoadLine(line) {
  let raw;
  try { raw = JSON.parse(String(line || '')); } catch { return null; }
  if (!raw || raw.kind !== 'tick') return raw && (raw.kind === 'end' || raw.kind === 'error') ? { kind: raw.kind } : null;
  return {
    kind: 'tick', t: num(raw.t, 0, 1e14) || Date.now(), mhz: num(raw.mhz, 0, 20000), perf: num(raw.perf, 0, 400), maxFreq: num(raw.maxFreq, 0, 200), limit: num(raw.limit, 0, 100), flags: num(raw.flags, 0, 2 ** 32), busy: num(raw.busy, 0, 100),
    cores: asList(raw.cores).slice(0, 512).map((core) => ({ perf: num(core?.perf, 0, 400), busy: num(core?.busy, 0, 100) }))
  };
}

function parseLinks(stdout) {
  let raw;
  try { raw = JSON.parse(String(stdout || '').trim() || '[]'); } catch { return []; }
  return asList(raw).slice(0, 6).map((item) => ({ name: text(item?.name, 80), link: link(item?.link) })).filter((item) => item.name);
}

/** BAR1 do nvidia-smi -q -d MEMORY: com Resizable BAR ligado, o total acompanha a memória da placa (senão, 256 MiB). */
function parseBar1(output) {
  const value = String(output || '');
  const section = value.split(/BAR1 Memory Usage/i)[1];
  if (!section) return null;
  const total = section.match(/Total\s*:\s*(\d+)\s*MiB/i);
  return total ? num(Number(total[1]), 1, 1e7) : null;
}

/** power.limit, power.default_limit, power.max_limit (W) e fan.speed (%) da primeira placa que responde; "[N/A]" vira null. */
function lerLimites(texto) {
  const linhas = String(texto || '').trim().split(/\r?\n/).map((linha) => linha.split(',').map((celula) => num(celula.trim() || Number.NaN, 0, 2000)));
  const lida = linhas.find((celulas) => celulas.some((n) => n !== null));
  if (!lida) return null;
  const [limite = null, padrao = null, maximo = null, ventoinha = null] = lida;
  return { limite, padrao, maximo, ventoinha, fixa: null }; // o nvidia-smi não diz se o giro está travado
}

module.exports = {
  DRIVERS_SCRIPT, DURING_SCRIPT, lerLimites, num, outputOf, parseBar1, parseDrivers, parseDuring, parseHealth, parseInventory,
  parseLinks, parseLoadLine, parseObserveLine, parseWlan
};
