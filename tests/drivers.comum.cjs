// O comum de drivers.test.cjs e das partes drivers-N.test.cjs: preparação, dublês e ajudantes.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Main = require('../electron/drivers.cjs');
const D = require('../src/drivers.js');
const V = require('../src/vendors.js');
const Icons = require('../electron/vendor-icons.cjs');

const NOW = Date.parse('2026-11-12T12:00:00Z');
const dev = (name, cls, provider, version, date, ids) => ({ name, cls, provider, maker: provider, version, date, ids: ids || null, signed: true });
const nvInfo = { Success: '1', IDS: [{ downloadInfo: { Version: '621.14', ReleaseDateTime: 'Wed Nov 04, 2026', Name: 'GeForce%20Game%20Ready%20Driver', DetailsURL: 'https://www.nvidia.com/en-us/drivers/details/283968/', DownloadURL: 'https://us.download.nvidia.com/Windows/621.14/x.exe', DownloadURLFileSize: '1.04 GB' } }] };

const dotnetRelease = (url, hash) => ({ releases: [{ 'release-version': '8.0.34', windowsdesktop: { version: '8.0.34', files: [
  { name: 'windowsdesktop-runtime-win-arm64.exe', rid: 'win-arm64', url: 'https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/8.0.34/windowsdesktop-runtime-8.0.34-win-arm64.exe', hash: 'b'.repeat(128) },
  { name: 'windowsdesktop-runtime-win-x64.zip', rid: 'win-x64', url: 'https://builds.dotnet.microsoft.com/x.zip', hash: 'c'.repeat(128) },
  { name: 'windowsdesktop-runtime-win-x64.exe', rid: 'win-x64', url, hash }
] } }] });
const DN_URL = 'https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/8.0.34/windowsdesktop-runtime-8.0.34-win-x64.exe';

function sample() {
  return {
    at: NOW,
    devices: [
      dev('NVIDIA GeForce RTX 4070 SUPER', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30', '10DE:2783'),
      dev('Intel(R) UHD Graphics 770', 'DISPLAY', 'Intel Corporation', '31.0.101.4502', '2023-06-10'),
      dev('Microsoft Basic Display Adapter', 'DISPLAY', 'Microsoft', '10.0', '2006-06-21'),
      dev('Realtek Gaming 2.5GbE Family Controller', 'NET', 'Realtek', '10.50.511.2021', '2021-05-11', '10EC:8125'),
      dev('Intel(R) Wi-Fi 6E AX211 160MHz', 'NET', 'Microsoft', '22.0.0.1001', '2022-01-01', '8086:51F1'),
      dev('WAN Miniport (IP)', 'NET', 'Microsoft', '10.0', '2006-06-21'),
      dev('Realtek(R) Audio', 'MEDIA', 'Realtek Semiconductor Corp.', '6.0.9235.1', '2021-09-01'),
      dev('NVIDIA High Definition Audio', 'MEDIA', 'NVIDIA', '1.4', '2024-01-01'),
      dev('Intel(R) Management Engine Interface #1', 'SYSTEM', 'Intel', '2229.1.4.0', '2022-07-18'),
      dev('Standard NVM Express Controller', 'SCSIADAPTER', 'Microsoft', '10.0', '2006-06-21'),
      dev('Intel(R) Wireless Bluetooth(R)', 'BLUETOOTH', 'Intel Corporation', '23.60.0.1001', '2026-06-20')
    ],
    others: [dev('Logitech G502 HERO', 'MOUSE', 'Logitech', '1.0', '2023-01-01', '046D:C08B'), dev('Logitech G502 HERO', 'MOUSE', 'Logitech', '1.0', '2023-01-01'), dev('Coisa Estranha', 'USB', 'Foo Corp', '1', '2024-01-01')],
    generic: 87,
    runtimes: {
      os: { build: 22631 }, board: { maker: 'ASUSTeK COMPUTER INC.', product: 'TUF GAMING B760M-PLUS WIFI', systemMaker: 'System manufacturer', model: 'System Product Name', mobile: false },
      vc: { x64: '14.44.35211.00', x86: null }, uninstall: [{ name: 'Microsoft Visual C++ 2010  x64 Redistributable', version: '10.0.40219' }, { name: 'NVIDIA PhysX System Software', version: '9.23.1019' }],
      dx: { d3dx9: false, xinput13: true }, netfx: 533320, desktop: ['8.0.11', '8.0.30'], vulkan: '1.4.303.0', amd: null, missing: [{ name: 'Dispositivo PCI', code: 28, ids: '8086:7AE8' }, { name: 'Desligado', code: 22 }]
    },
    latest: { nvidia: { modern: Main.parseNvidia(nvInfo) }, dotnet: { '8.0': { latest: '8.0.34', phase: 'eol', eol: '2026-11-10' } } }
  };
}

/* ---------------- Projeto 2: catálogos do fabricante do PC (latest.oem) ---------------- */
const fixtureOem = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'oem', name));
const AUDIO_ID = 'HDAUDIO\\FUNC_01&VEN_10EC&DEV_0295&SUBSYS_10280BEB';
const DELL_BOARD = { maker: 'Dell Inc.', product: '0XYZ', systemMaker: 'Dell Inc.', model: 'XPS 15 9530', mobile: true, sku: '0BEB', version: '', bios: '1.10.0' };
/** Leitura + espera a busca do fabricante (que roda em segundo plano) + leitura de novo. */
const full = async (svc, opts) => { await svc.scan(opts); await svc.oemSettled(); return svc.scan(opts); };
function oemSvc({ board = DELL_BOARD, fetchBytes, org = 'Dell Inc.', clock, devices, oemLimitMs } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cat-'));
  const calls = { net: [], ps: [] };
  let t = NOW;
  const svc = Main.createDrivers({
    platform: 'win32', now: clock || (() => t), catalogDir: dir, fs: require('node:fs/promises'), ...(oemLimitMs ? { oemLimitMs } : {}),
    fetchJson: async () => { throw new Error('offline'); },
    fetchBytes: async (url, opts) => { calls.net.push(url); return fetchBytes(url, opts); },
    runPowerShellCode: async (script) => {
      calls.ps.push(script);
      if (script.includes('expand.exe')) {
        // Imita a tarefa: assinatura conferida e, se for de quem deve, o .cab "expandido" (aqui o .cab já é o XML).
        const m = /expand\.exe -F:\* '([^']+)' '([^']+)'/.exec(script);
        const ok = script.includes(`'${org}'`);
        if (ok) { fs.mkdirSync(m[2], { recursive: true }); fs.copyFileSync(m[1], path.join(m[2], 'Catalog.xml')); }
        return { stdout: JSON.stringify({ status: 'Valid', org, code: ok ? 0 : -1 }) };
      }
      if (script.includes('Win32_PnPSignedDriver | Where-Object')) return { stdout: JSON.stringify({ devices: devices || [{ ...dev('Realtek Audio', 'MEDIA', 'Realtek', '6.0.9500.1', '2025-01-10'), hwids: [AUDIO_ID] }], others: [], generic: 0, genericDevices: [] }) };
      return { stdout: JSON.stringify({ os: { build: 22631 }, board }) };
    }
  });
  return { svc, calls, dir, tick: (ms) => { t += ms; } };
}
const dellNet = (overrides = {}) => async (url) => {
  if (overrides[url]) return overrides[url]();
  if (url.endsWith('fontes.json')) return Buffer.from(fs.readFileSync(path.join(__dirname, '..', 'docs', 'drivers', 'fontes.json')));
  if (url.endsWith('CatalogIndexPC.cab')) return fixtureOem('dell-index.xml');
  if (url.endsWith('0BEB_Catalog.cab')) return fixtureOem('dell-catalog.xml');
  throw new Error(`inesperado: ${url}`);
};

/* ---------------- Projeto 2: cartões dos pacotes do fabricante do PC ---------------- */
const S = require('../electron/oem-sources.cjs');
const DELL_PKGS = S.parseDellCatalog(fixtureOem('dell-catalog.xml').toString('utf8'));
function oemData({ installed = '6.0.9500.1', packages = DELL_PKGS, missing = [], extra = [] } = {}) {
  return {
    platform: 'win32', at: NOW,
    devices: [
      { ...dev('Realtek Audio', 'MEDIA', 'Realtek', installed, '2025-01-10'), hwids: [AUDIO_ID] },
      { ...dev('NVIDIA GeForce RTX 4060 Laptop GPU', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30'), hwids: ['PCI\\VEN_10DE&DEV_28E0&SUBSYS_0BEB1028'] },
      ...extra
    ],
    others: [], genericDevices: [], generic: 0,
    runtimes: { os: { build: 22631 }, board: DELL_BOARD, missing },
    latest: { oem: { oem: 'dell', label: 'Dell XPS 15 9530', key: '0BEB', at: NOW, packages: [...packages, { id: 'dell-VID', source: 'dell', title: 'NVIDIA Graphics Driver', category: 'Video', version: 'A01', driverVersion: '32.0.15.9999', date: '2026-10-01', url: 'https://downloads.dell.com/F/1/nv.exe', fileName: 'nv.exe', kind: 'exe', hardwareIds: ['PCI\\VEN_10DE&DEV_28E0&SUBSYS_0BEB1028'], signers: ['Dell Inc.'] }], bios: { version: '1.14.0', date: '2026-09-15' } } }
  };
}
const cardsOf = (model) => model.groups.flatMap((g) => g.items.map((item) => ({ ...item, group: g.id })));

/* ---- Correções da revisão final ---- */
const HP_BOARD = { maker: 'HP', product: '8A4F', systemMaker: 'HP', model: 'OMEN 16', mobile: true, sku: '', version: '', bios: 'F.12' };
const http = (status) => () => { const e = new Error(`HTTP ${status}`); e.status = status; throw e; };
const hpNet = (routes) => async (url) => {
  if (url.endsWith('fontes.json')) return Buffer.from(fs.readFileSync(path.join(__dirname, '..', 'docs', 'drivers', 'fontes.json')));
  if (routes[url]) return routes[url]();
  return http(404)();
};
const REF = (rel) => `https://hpia.hpcloud.hp.com/ref/8A4F/8A4F_64_11.0.${rel}.cab`;

/* ---------------- Correções da revisão final (drivers-tudo) ---------------- */
function bulkFake({ phases, results = {}, ready = [] } = {}) {
  const phase = { ...phases };
  const log = [];
  return {
    log, phase,
    deps: {
      phaseOf: (id) => phase[id],
      start: async (id) => { log.push(['start', id]); phase[id] = ready.includes(id) ? 'ready' : 'downloading'; },
      cancel: async (id) => { log.push(['cancel', id]); phase[id] = 'canceled'; },
      install: async (id, opts) => { log.push(['install', id, opts.restorePoint]); const r = results[id] || { ok: true, restore: opts.restorePoint ? { ok: true, created: true } : null }; return typeof r === 'function' ? r(opts) : r; },
      // Um download termina por volta (o resto continua baixando).
      sleep: async () => { const id = Object.keys(phase).find((k) => phase[k] === 'downloading'); if (id) phase[id] = 'ready'; }
    }
  };
}

/* ---------------- Instalação sem janela: cada plano com o seu perfil ---------------- */
const planOf = (model, id) => model.groups.flatMap((g) => g.items).find((i) => i.id === id)?.download;

/* ---------------- Correções da revisão (instalação silenciosa) ---------------- */
const amdData = () => {
  const data = sample();
  data.devices = data.devices.filter((d) => !/NVIDIA|Intel\(R\) Management/.test(d.name));
  data.devices.push(dev('AMD Radeon RX 7800 XT', 'DISPLAY', 'Advanced Micro Devices, Inc.', '32.0.21025.1024', '2025-09-01', '1002:747E'));
  data.devices.push(dev('AMD GPIO Controller', 'SYSTEM', 'Advanced Micro Devices, Inc', '2.2.0.1300', '2023-01-01'));
  return data;
};

module.exports = { fs, os, path, Main, D, V, Icons, NOW, dev, nvInfo, dotnetRelease, DN_URL, sample, fixtureOem, AUDIO_ID, DELL_BOARD, full, oemSvc, dellNet, DELL_PKGS, oemData, cardsOf, HP_BOARD, http, hpNet, REF, bulkFake, planOf, amdData };
