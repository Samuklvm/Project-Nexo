/*
 * Linux: parte de electron/deep-scan.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
const { spawn } = require('child_process');
const readline = require('readline');
const { systemTool } = require('../system-path.cjs');
const { num } = require('./leitura.cjs');

/* ======================================================================================================
 * Linux: tudo por /sys e /proc, sem root
 * ==================================================================================================== */
/** Nome do monitor (descritor 0xFC) e a taxa máxima (faixa 0xFD) a partir do EDID binário. */
function parseEdid(buffer) {
  if (!buffer || buffer.length < 128) return null;
  const header = [0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00];
  if (!header.every((byte, index) => buffer[index] === byte)) return null;
  let name = null;
  let maxHz = null;
  for (let offset = 54; offset <= 108; offset += 18) {
    if (buffer[offset] !== 0 || buffer[offset + 1] !== 0) continue;
    const tag = buffer[offset + 3];
    if (tag === 0xfc) name = Buffer.from(buffer.subarray(offset + 5, offset + 18)).toString('latin1').split(/[\n\r]/)[0].trim().slice(0, 40) || null;
    if (tag === 0xfd) maxHz = buffer[offset + 6] + ((buffer[offset + 4] & 0x02) ? 255 : 0);
  }
  const code = String.fromCharCode(((buffer[8] >> 2) & 0x1f) + 64, (((buffer[8] & 0x03) << 3) | (buffer[9] >> 5)) + 64, (buffer[9] & 0x1f) + 64);
  return { name, maxHz: maxHz && maxHz > 20 && maxHz <= 1000 ? maxHz : null, maker: /^[A-Z]{3}$/.test(code) ? code : null };
}

const LINK_GT = { '2.5': 1, '5.0': 2, '5': 2, '8.0': 3, '8': 3, '16.0': 4, '16': 4, '32.0': 5, '32': 5, '64.0': 6, '64': 6 };
const linuxGen = (value) => { const m = String(value || '').match(/(\d{1,3}(?:\.\d{1,2})?) ?GT\/s/); return m ? LINK_GT[m[1]] || null : null; };

function createLinuxCollector({ fs, path, os, run = async () => ({ code: 1, stdout: '' }) }) {
  const read = (file) => fs.readFile(file, 'utf8').then((value) => value.trim()).catch(() => null);
  const list = (dir) => fs.readdir(dir).catch(() => []);
  async function pciLink(dir) {
    const [cur, max, cw, mw] = await Promise.all(['current_link_speed', 'max_link_speed', 'current_link_width', 'max_link_width'].map((name) => read(path.join(dir, name))));
    const out = { curSpeed: linuxGen(cur), maxSpeed: linuxGen(max), curWidth: num(Number(cw), 1, 32), maxWidth: num(Number(mw), 1, 32) };
    return Object.values(out).some((value) => value !== null) ? out : null;
  }
  async function inventory() {
    const dmi = async (name) => read(`/sys/class/dmi/id/${name}`);
    const cpuinfo = (await read('/proc/cpuinfo')) || '';
    const cpus = os.cpus();
    const physical = new Set(cpuinfo.split(/\n\n/).map((block) => `${(block.match(/physical id\s*:\s*(\d+)/) || [])[1]}-${(block.match(/core id\s*:\s*(\d+)/) || [])[1]}`).filter((key) => !key.includes('undefined')));
    const biosDate = await dmi('bios_date');
    const dateMatch = String(biosDate || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const gpus = [];
    const displays = [];
    for (const entry of await list('/sys/class/drm')) {
      if (/^card\d+$/.test(entry)) {
        const dir = path.join('/sys/class/drm', entry, 'device');
        const vendor = String((await read(path.join(dir, 'vendor'))) || '').replace(/^0x/, '').toUpperCase();
        const device = String((await read(path.join(dir, 'device'))) || '').replace(/^0x/, '').toUpperCase();
        if (!vendor) continue;
        let name = null;
        const slot = String((await fs.realpath(dir).catch(() => '')) || '').split('/').pop();
        if (/^[\da-f:.]+$/i.test(slot)) { const out = await run('lspci', ['-mm', '-s', slot]); const parts = String(out.stdout || '').match(/"([^"]*)"/g); if (parts && parts.length >= 3) { name = `${parts[1].replace(/"/g, '')} ${parts[2].replace(/"/g, '')}`.replace(/\s+/g, ' ').slice(0, 80); } }
        const [vram, janela] = (await Promise.all(['mem_info_vram_total', 'mem_info_vis_vram_total'].map((nome) => read(path.join(dir, nome))))).map(Number);
        gpus.push({ name: name || `GPU ${vendor}:${device}`, vendorId: /^[0-9A-F]{4}$/.test(vendor) ? vendor : null, deviceId: /^[0-9A-F]{4}$/.test(device) ? device : null, vramBytes: Number.isFinite(vram) && vram > 0 ? vram : null, janelaBytes: Number.isFinite(janela) && janela > 0 ? janela : null, link: await pciLink(dir) });
      } else if (/^card\d+-/.test(entry)) {
        const dir = path.join('/sys/class/drm', entry);
        if ((await read(path.join(dir, 'status'))) !== 'connected') continue;
        const edid = parseEdid(await fs.readFile(path.join(dir, 'edid')).catch(() => null));
        const modes = String((await read(path.join(dir, 'modes'))) || '').split('\n').filter(Boolean);
        const [w, h] = (modes[0] || '').split('x').map((value) => Number.parseInt(value, 10));
        const internal = /eDP|LVDS|DSI/i.test(entry);
        // A faixa do EDID (0xFD) vale para qualquer resolução: não é a taxa máxima na resolução nativa, por isso não vira maxHz.
        displays.push({ name: edid?.name || null, output: internal ? 'interno' : (entry.match(/-(HDMI|DP|DVI|VGA)/i) || [])[1] || null, internal, maxWidth: num(w, 1, 16000), maxHeight: num(h, 1, 16000), rangeHz: edid?.maxHz || null });
      }
    }
    const mounts = String((await read('/proc/mounts')) || '').split('\n').map((line) => line.split(' '));
    const rootDevice = (mounts.find((parts) => parts[1] === '/') || [])[0] || '';
    const disks = [];
    for (const name of await list('/sys/block')) {
      if (!/^(sd[a-z]+|nvme\d+n\d+|mmcblk\d+|vd[a-z]+)$/.test(name)) continue;
      const dir = path.join('/sys/block', name);
      const size = Number(await read(path.join(dir, 'size'))) * 512;
      const rotational = (await read(path.join(dir, 'queue', 'rotational'))) === '1';
      const removable = (await read(path.join(dir, 'removable'))) === '1';
      const model = (await read(path.join(dir, 'device', 'model'))) || null;
      const nvme = name.startsWith('nvme');
      disks.push({ model, media: rotational ? 'HDD' : 'SSD', bus: nvme ? 'NVMe' : removable ? 'USB' : name.startsWith('mmc') ? 'MMC' : 'SATA', size: Number.isFinite(size) && size > 0 ? size : null, system: rootDevice.includes(name), link: nvme ? await pciLink(path.join('/sys/class/nvme', name.replace(/n\d+$/, ''), 'device')) : null });
    }
    const network = [];
    for (const name of await list('/sys/class/net')) {
      if (name === 'lo') continue;
      const dir = path.join('/sys/class/net', name);
      if (!(await fs.stat(path.join(dir, 'device')).then(() => true).catch(() => false))) continue;
      const wifi = await fs.stat(path.join(dir, 'wireless')).then(() => true).catch(() => false);
      const speed = Number(await read(path.join(dir, 'speed')));
      network.push({ name, description: name, up: (await read(path.join(dir, 'operstate'))) === 'up', linkMbps: Number.isFinite(speed) && speed > 0 ? speed : null, kind: wifi ? 'wifi' : 'ethernet' });
    }
    let battery = null;
    for (const name of await list('/sys/class/power_supply')) {
      if (!/^BAT/i.test(name)) continue;
      const dir = path.join('/sys/class/power_supply', name);
      // energy_* vem em µWh; charge_* em µAh (vira Wh com a tensão de projeto, em µV; sem ela, só a proporção).
      const energyFull = Number(await read(path.join(dir, 'energy_full')));
      const energyDesign = Number(await read(path.join(dir, 'energy_full_design')));
      const chargeFull = Number(await read(path.join(dir, 'charge_full')));
      const chargeDesign = Number(await read(path.join(dir, 'charge_full_design')));
      const volts = Number(await read(path.join(dir, 'voltage_min_design'))) / 1e6;
      if (Number.isFinite(energyFull) && Number.isFinite(energyDesign) && energyDesign > 0) battery = { designWh: energyDesign / 1e6, fullWh: energyFull / 1e6 };
      else if (Number.isFinite(chargeFull) && Number.isFinite(chargeDesign) && chargeDesign > 0 && volts > 0) battery = { designWh: (chargeDesign / 1e6) * volts, fullWh: (chargeFull / 1e6) * volts };
      else if (Number.isFinite(chargeFull) && Number.isFinite(chargeDesign) && chargeDesign > 0) battery = { wear: (1 - chargeFull / chargeDesign) * 100 };
      else battery = { present: true };
      break;
    }
    const release = String((await read('/etc/os-release')) || '');
    const pretty = (release.match(/^PRETTY_NAME="?([^"\n]+)"?/m) || [])[1] || 'Linux';
    const meminfo = String((await read('/proc/meminfo')) || '');
    const memKB = Number((meminfo.match(/MemTotal:\s*(\d+)/) || [])[1]);
    return {
      platform: 'linux',
      cpu: { name: (cpuinfo.match(/model name\s*:\s*(.+)/) || [])[1] || cpus[0]?.model || '', manufacturer: (cpuinfo.match(/vendor_id\s*:\s*(.+)/) || [])[1] || '', cores: physical.size || null, threads: cpus.length, baseMHz: num(Number(await read('/sys/devices/system/cpu/cpu0/cpufreq/base_frequency')) / 1000, 100, 10000) },
      board: { manufacturer: (await dmi('board_vendor')) || '', product: (await dmi('board_name')) || '', version: (await dmi('board_version')) || '' },
      bios: { vendor: (await dmi('bios_vendor')) || '', version: (await dmi('bios_version')) || '', date: dateMatch ? `${dateMatch[3]}-${dateMatch[1]}-${dateMatch[2]}` : null },
      system: { manufacturer: (await dmi('sys_vendor')) || '', model: (await dmi('product_name')) || '', family: (await dmi('product_family')) || '', chassis: [Number(await dmi('chassis_type'))].filter(Number.isInteger), hypervisor: /^flags\s*:.*\bhypervisor\b/m.test(cpuinfo) },
      memory: { modules: [], totalBytes: Number.isFinite(memKB) ? memKB * 1024 : null },
      gpus, displays, disks, network, battery, nvme: [],
      os: { platform: 'linux', name: pretty.slice(0, 60), kernel: os.release() }
    };
  }
  /** Saúde no Linux: erros do kernel nos últimos 30 dias (quando o diário é legível), unidades com falha, reinício pendente. */
  async function health() {
    const journal = await run('journalctl', ['-k', '--since=-30d', '-p', '3', '-o', 'cat', '--no-pager', '-q']);
    const lines = journal.code === 0 ? String(journal.stdout || '').split('\n') : null;
    const count = (pattern) => (lines ? lines.filter((line) => pattern.test(line)).length : null);
    const failed = await run('systemctl', ['--failed', '--no-legend', '--plain']);
    const swaps = String((await read('/proc/swaps')) || '').split('\n').slice(1).filter(Boolean);
    return {
      platform: 'linux', journalReadable: Boolean(lines),
      events: { mce: count(/mce:|Machine Check/i), pcieAer: count(/AER:/), gpuHang: count(/amdgpu.*(timeout|hang)|NVRM: Xid|i915.*GPU HANG/i), diskIo: count(/I\/O error|blk_update_request|EXT4-fs error|BTRFS error|XFS.*error/i) },
      failedUnits: failed.code === 0 ? String(failed.stdout || '').split('\n').map((line) => line.trim().split(/\s+/)[0]).filter((name) => /^[\w@.-]+\.(service|mount|socket|timer)$/.test(name)).slice(0, 10) : [],
      rebootPending: { update: await fs.stat('/var/run/reboot-required').then(() => true).catch(() => false) },
      swap: swaps.map((line) => line.split(/\s+/)).map((parts) => ({ kind: /zram/.test(parts[0]) ? 'zram' : parts[1] || null, sizeKB: num(Number(parts[2]), 0, 2 ** 40) })).slice(0, 6)
    };
  }
  /** Uma leitura de pressão (PSI): quanto tempo tarefas esperaram por CPU, memória e disco nos últimos 10 s. */
  async function pressure() {
    const out = {};
    for (const kind of ['cpu', 'memory', 'io']) {
      const value = await read(`/proc/pressure/${kind}`);
      const some = String(value || '').match(/some avg10=([\d.]+)/);
      out[kind] = some ? num(Number(some[1]), 0, 100) : null;
    }
    return out;
  }
  async function frequencies() {
    const values = [];
    for (const name of await list('/sys/devices/system/cpu')) {
      if (!/^cpu\d+$/.test(name)) continue;
      const cur = Number(await read(`/sys/devices/system/cpu/${name}/cpufreq/scaling_cur_freq`));
      const max = Number(await read(`/sys/devices/system/cpu/${name}/cpufreq/cpuinfo_max_freq`));
      if (Number.isFinite(cur) && cur > 0) values.push({ mhz: cur / 1000, maxMhz: Number.isFinite(max) && max > 0 ? max / 1000 : null });
    }
    return values;
  }
  return { inventory, health, pressure, frequencies, pciLink };
}

/* ======================================================================================================
 * Execução no Windows
 * ==================================================================================================== */
/** PowerShell residente que emite JSON por linha; `env` só leva números (o script confere de novo). */
function streamScript({ spawnFn = spawn, script, env = {}, onLine, timeoutMs = 180000 }) {
  let child;
  try {
    child = spawnFn(systemTool('powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ...env } });
  } catch (error) { return { done: Promise.resolve({ ok: false, error }), stop: () => {} }; }
  const reader = readline.createInterface({ input: child.stdout });
  reader.on('line', (line) => { try { onLine(line); } catch { /* linha ruim não derruba a coleta */ } });
  let timer = null;
  const done = new Promise((resolve) => {
    const finish = (ok) => { clearTimeout(timer); reader.close(); resolve({ ok }); };
    child.on('exit', (code) => finish(code === 0));
    child.on('error', () => finish(false));
    timer = setTimeout(() => { try { child.kill(); } catch { /* já saiu */ } }, timeoutMs);
  });
  return { done, stop: () => { try { child.kill(); } catch { /* já saiu */ } }, pid: child.pid };
}

module.exports = { createLinuxCollector, linuxGen, parseEdid, streamScript };
