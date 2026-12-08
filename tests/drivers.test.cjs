/*
 * Página de Drivers: leitura (scripts e parsers), fontes oficiais (NVIDIA, .NET), regras dos cartões, fabricantes e
 * ícones oficiais (só do domínio do fabricante, só imagem de verdade, com cache).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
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

test('drivers: versão NVIDIA, comparação e linha de cada placa', () => {
  assert.equal(D.nvidiaVersion('32.0.15.6614'), '566.14');
  assert.equal(D.nvidiaVersion('31.0.15.5222'), '552.22');
  assert.equal(D.nvidiaVersion('lixo'), null);
  assert.equal(D.compare('621.14', '566.14'), 1);
  assert.equal(D.compare('14.44.35211.00', '14.40'), 1);
  assert.equal(D.compare('8.0.11', '8.0.34'), -1);
  assert.equal(D.compare('1.0', '1.0.0'), 0);
  const line = Main.nvidiaLine;
  assert.equal(line('NVIDIA GeForce RTX 4060 Laptop GPU'), 'modern');
  assert.equal(line('NVIDIA GeForce GTX 1650'), 'modern');
  assert.equal(line('NVIDIA GeForce GTX 1060 6GB'), 'legacy');
  assert.equal(line('NVIDIA GeForce GTX 750 Ti'), 'legacy');
  assert.equal(line('NVIDIA GeForce GTX 770'), 'ended');
  assert.equal(line('NVIDIA Quadro P2000'), 'pro');
  assert.equal(line('AMD Radeon RX 6600'), null);
  for (const name of ['NVIDIA GeForce RTX 4060 Laptop GPU', 'NVIDIA GeForce GTX 1060 6GB', 'NVIDIA GeForce GTX 770', 'NVIDIA Quadro P2000']) assert.equal(D.nvidiaLine(name), line(name), name);
});

test('drivers: só confia no que a NVIDIA e a Microsoft mandam no formato certo', () => {
  assert.deepEqual(Main.parseNvidia(nvInfo), { version: '621.14', date: '2026-11-04', name: 'GeForce Game Ready Driver', details: 'https://www.nvidia.com/en-us/drivers/details/283968/', download: 'https://us.download.nvidia.com/Windows/621.14/x.exe', size: '1.04 GB', gameReady: [] });
  const evil = JSON.parse(JSON.stringify(nvInfo));
  evil.IDS[0].downloadInfo.DetailsURL = 'https://nvidia.com.evil.example/x';
  evil.IDS[0].downloadInfo.DownloadURL = 'http://us.download.nvidia.com/x.exe';
  assert.equal(Main.parseNvidia(evil).details, null);
  assert.equal(Main.parseNvidia(evil).download, null);
  assert.equal(Main.parseNvidia({ Success: '1', IDS: [{ downloadInfo: { Version: '<script>' } }] }), null);
  assert.equal(Main.parseNvidia({ Success: '0' }), null);
  assert.match(Main.nvidiaUrl('legacy', { win11: false }), /^https:\/\/gfwsl\.geforce\.com\/.*psid=98&pfid=778&osID=57/);
  const net = Main.parseDotnet({ 'releases-index': [{ 'channel-version': '8.0', 'latest-runtime': '8.0.34', 'support-phase': 'eol', 'eol-date': '2026-11-10' }, { 'channel-version': 'x', 'latest-runtime': '1' }, { 'channel-version': '10.0', 'latest-runtime': '<b>' }] });
  assert.deepEqual(Object.keys(net), ['8.0']);
  assert.equal(net['8.0'].latest, '8.0.34');
  const rt = Main.parseRuntimes(`aviso\n${JSON.stringify({ os: { build: 22631 }, board: { maker: 'ASUSTeK COMPUTER INC.', product: 'TUF\u0007 B550', mobile: false }, vc: { x64: 'v14.44.35211.00', x86: 'abc' }, dx: { d3dx9: true, xinput13: 'sim' }, netfx: 533320, desktop: ['8.0.11', '../../x', '8.0.11'], missing: [{ name: 'PCI', code: 28, ids: '8086:7AE8' }, { name: 'X', code: 'a', ids: 'zz' }] })}`);
  assert.equal(rt.vc.x64, '14.44.35211.00');
  assert.equal(rt.vc.x86, null);
  assert.equal(rt.dx.xinput13, false);
  assert.deepEqual(rt.desktop, ['8.0.11']);
  assert.equal(rt.board.product, 'TUF  B550');
  assert.deepEqual(rt.missing.map((item) => [item.code, item.ids]), [[28, '8086:7AE8'], [null, null]]);
  const all = Main.parseAllDrivers(JSON.stringify({ devices: [dev('NVIDIA GeForce RTX 3060', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30', '10DE:2504')], others: dev('Logitech G502', 'MOUSE', 'Logitech', '1.0', '2023-01-01', '046D:C08B'), generic: 87 }));
  assert.equal(all.devices.length, 1);
  assert.equal(all.others[0].name, 'Logitech G502');
  assert.equal(all.generic, 87);
});

test('drivers: lê uma vez, consulta só as linhas da NVIDIA que existem e não quebra sem internet', async () => {
  const calls = [];
  const svc = Main.createDrivers({
    platform: 'win32', now: () => NOW,
    runPowerShellCode: async (script) => ({ stdout: script.includes('Win32_PnPSignedDriver | Where-Object { $_.DeviceName -and $_.DeviceClass }') ? JSON.stringify({ devices: [dev('NVIDIA GeForce RTX 3060', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30')], others: [], generic: 3 }) : JSON.stringify({ os: { build: 22631 }, desktop: ['8.0.11'] }) }),
    fetchJson: async (url) => { calls.push(url); if (url.includes('geforce')) return nvInfo; throw new Error('sem internet'); }
  });
  const first = await svc.scan();
  assert.equal(first.latest.nvidia.modern.version, '621.14');
  assert.equal(first.latest.dotnet, null);
  assert.equal(first.generic, 3);
  assert.equal(calls.filter((url) => url.includes('geforce')).length, 1);
  await svc.scan();
  assert.equal(calls.filter((url) => url.includes('geforce')).length, 1, 'a versão da NVIDIA fica em cache');
  const offline = await svc.scan({ online: false });
  assert.deepEqual(offline.latest, {});
  const linux = await Main.createDrivers({ platform: 'linux', runPowerShellCode: async () => { throw new Error('não chama'); }, fetchJson: async () => ({}) }).scan();
  assert.deepEqual(linux.devices, []);
});

const dotnetRelease = (url, hash) => ({ releases: [{ 'release-version': '8.0.34', windowsdesktop: { version: '8.0.34', files: [
  { name: 'windowsdesktop-runtime-win-arm64.exe', rid: 'win-arm64', url: 'https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/8.0.34/windowsdesktop-runtime-8.0.34-win-arm64.exe', hash: 'b'.repeat(128) },
  { name: 'windowsdesktop-runtime-win-x64.zip', rid: 'win-x64', url: 'https://builds.dotnet.microsoft.com/x.zip', hash: 'c'.repeat(128) },
  { name: 'windowsdesktop-runtime-win-x64.exe', rid: 'win-x64', url, hash }
] } }] });
const DN_URL = 'https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/8.0.34/windowsdesktop-runtime-8.0.34-win-x64.exe';

test('drivers: arquivo oficial do .NET só com link da Microsoft e SHA-512 de verdade', () => {
  assert.deepEqual(Main.parseDotnetRelease(dotnetRelease(DN_URL, 'a'.repeat(128))), { version: '8.0.34', url: DN_URL, sha512: 'a'.repeat(128) });
  assert.equal(Main.parseDotnetRelease(dotnetRelease('https://evil.example/x.exe', 'a'.repeat(128))), null);
  assert.equal(Main.parseDotnetRelease(dotnetRelease(DN_URL, 'a'.repeat(64))), null);
  assert.equal(Main.parseDotnetRelease({ releases: [] }), null);
  assert.equal(Main.parseDotnetRelease('lixo'), null);
});

test('drivers: notebook consulta o pacote de notebook da NVIDIA; .NET busca o arquivo de cada versão instalada', async () => {
  assert.match(Main.nvidiaUrl('modern', { notebook: true }), /psid=129&pfid=1006/);
  assert.match(Main.nvidiaUrl('legacy', { notebook: true }), /psid=102&pfid=821/);
  assert.match(Main.nvidiaUrl('modern'), /psid=131&pfid=1092/, 'desktop continua igual');
  const calls = [];
  const notebookNv = { ...nvInfo, IDS: [{ downloadInfo: { ...nvInfo.IDS[0].downloadInfo, DownloadURL: 'https://us.download.nvidia.com/Windows/621.14/621.14-notebook-win10-win11-64bit-international-dch-whql.exe' } }] };
  const svc = Main.createDrivers({
    platform: 'win32', now: () => NOW,
    runPowerShellCode: async (script) => ({ stdout: script.includes('Win32_PnPSignedDriver | Where-Object { $_.DeviceName -and $_.DeviceClass }') ? JSON.stringify({ devices: [dev('NVIDIA GeForce RTX 4060 Laptop GPU', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30')], others: [], generic: 3 }) : JSON.stringify({ os: { build: 22631 }, board: { mobile: true }, desktop: ['8.0.11'] }) }),
    fetchJson: async (url) => {
      calls.push(url);
      if (url.includes('geforce')) return url.includes('psid=129') ? notebookNv : nvInfo;
      if (url.endsWith('releases-index.json')) return { 'releases-index': [{ 'channel-version': '8.0', 'latest-runtime': '8.0.34', 'support-phase': 'active', 'releases.json': 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/8.0/releases.json' }] };
      if (url.endsWith('/8.0/releases.json')) return dotnetRelease(DN_URL, 'a'.repeat(128));
      throw new Error('?');
    }
  });
  const out = await svc.scan();
  assert.match(out.latest.nvidiaNotebook.modern.download, /-notebook-/);
  assert.equal(out.latest.nvidia.modern.version, '621.14', 'o desktop continua sendo lido (versão de referência)');
  assert.deepEqual(out.latest.dotnetFiles['8.0'], { version: '8.0.34', url: DN_URL, sha512: 'a'.repeat(128) });
  assert.ok(calls.includes('https://builds.dotnet.microsoft.com/dotnet/release-metadata/8.0/releases.json'));
});

function sample() {
  return {
    at: NOW,
    devices: [
      dev('NVIDIA GeForce RTX 4070 SUPER', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30', '10DE:2783'),
      dev('Intel(R) UHD Graphics 770', 'DISPLAY', 'Intel Corporation', '31.0.101.4502', '2023-06-10'),
      dev('Microsoft Basic Display Adapter', 'DISPLAY', 'Microsoft', '10.0', '2006-06-21'),
      dev('Realtek Gaming 2.5GbE Family Controller', 'NET', 'Realtek', '10.50.511.2021', '2021-05-11', '10EC:8125'),
      dev('Intel(R) Wi-Fi 6E AX211 160MHz', 'NET', 'Microsoft', '22.0.0.1', '2022-01-01', '8086:51F1'),
      dev('WAN Miniport (IP)', 'NET', 'Microsoft', '10.0', '2006-06-21'),
      dev('Realtek(R) Audio', 'MEDIA', 'Realtek Semiconductor Corp.', '6.0.9235.1', '2021-09-01'),
      dev('NVIDIA High Definition Audio', 'MEDIA', 'NVIDIA', '1.4', '2024-01-01'),
      dev('Intel(R) Management Engine Interface #1', 'SYSTEM', 'Intel', '2229.1.4.0', '2022-07-18'),
      dev('Standard NVM Express Controller', 'SCSIADAPTER', 'Microsoft', '10.0', '2006-06-21'),
      dev('Intel(R) Wireless Bluetooth(R)', 'BLUETOOTH', 'Intel Corporation', '23.60.0.1', '2026-06-20')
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

test('drivers: cartões, estados e botões sempre para o site oficial', () => {
  const model = D.build(sample(), NOW);
  const all = model.groups.flatMap((group) => group.items);
  const byName = (name) => all.find((item) => item.name === name);
  const gpu = byName('NVIDIA GeForce RTX 4070 SUPER');
  assert.equal(gpu.state, 'update');
  assert.equal(gpu.installed.version, '566.14');
  assert.equal(gpu.latest.version, '621.14');
  assert.equal(gpu.brand, 'nvidia');
  assert.equal(gpu.action.url, 'https://www.nvidia.com/en-us/drivers/details/283968/');
  assert.ok(!all.some((item) => /basic display|wan miniport|nvidia high definition/i.test(item.name)), 'sem adaptador virtual nem áudio do HDMI');
  assert.equal(byName('Intel(R) Wi-Fi 6E AX211 160MHz').state, 'generic');
  assert.equal(byName('Realtek Gaming 2.5GbE Family Controller').state, 'check', 'sem lista do fabricante o app não chuta: manda conferir');
  assert.ok(!all.some((item) => /provavelmente/i.test(item.note || '')), 'nenhum cartão adivinha que há versão nova');
  assert.equal(byName('Realtek Gaming 2.5GbE Family Controller').icon, 'i-lan');
  assert.equal(byName('Controladores de disco do Windows').installed.month, null, 'driver do Windows sem a data de 2006');
  assert.equal(byName('Visual C++ (32 bits)').state, 'missing');
  assert.equal(byName('DirectX 9 (componentes antigos)').state, 'missing');
  const dotnet = byName('.NET 8.0 Desktop Runtime');
  assert.equal(dotnet.installed.version, '8.0.30', 'a maior de cada versão');
  assert.equal(dotnet.state, 'update');
  assert.deepEqual(model.groups.find((group) => group.id === 'semdriver').items.map((item) => item.name), ['Dispositivo PCI'], 'desativado de propósito não é erro');
  const others = model.groups.find((group) => group.id === 'outros').items;
  assert.equal(others.filter((item) => item.name === 'Logitech G502 HERO').length, 1, 'sem repetir');
  assert.equal(others.find((item) => item.name === 'Logitech G502 HERO').brand, 'logitech');
  assert.equal(others.find((item) => item.name === 'Coisa Estranha').action, null, 'fabricante desconhecido: sem link inventado');
  assert.match(others[others.length - 1].name, /^87 dispositivos/);
  assert.equal(model.support.maker, 'ASUS');
  assert.equal(model.support.model, 'TUF GAMING B760M-PLUS WIFI');
  assert.ok(D.brands(model).includes('asus') && D.brands(model).includes('logitech'));
  assert.ok(model.summary.update >= 2 && model.summary.missing >= 3);
  assert.match(D.headline(model.summary), /^\d+ atualizaç/);
  // Todo botão abre um site que o processo principal aceita (https e domínio oficial).
  const mainSource = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  const extra = JSON.parse(`[${/const VENDOR_DOMAINS = \[([\s\S]*?)\];/.exec(mainSource)[1].replace(/\/\/[^\n]*\n/g, '').replace(/'/g, '"')}]`);
  const domains = [...extra, ...V.LIST.map((vendor) => vendor.domain)];
  for (const item of [...all, { action: { url: model.support.url } }].filter((entry) => entry.action)) {
    const url = new URL(item.action.url);
    assert.equal(url.protocol, 'https:', item.action.url);
    assert.ok(domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`)), `domínio não liberado: ${url.hostname}`);
  }
});

test('drivers: cada cartão sabe qual arquivo oficial baixar (e só o certo para aquele PC)', () => {
  const find = (model, re) => model.groups.flatMap((g) => g.items).find((item) => re.test(item.id));
  const data = sample();
  data.latest.dotnetFiles = { '8.0': { version: '8.0.34', url: DN_URL, sha512: 'a'.repeat(128) } };
  const desk = D.build(data, NOW);
  const gpu = find(desk, /^video-NVIDIA/);
  assert.equal(gpu.state, 'update');
  assert.deepEqual(gpu.download, { url: 'https://us.download.nvidia.com/Windows/621.14/x.exe', domains: ['nvidia.com'], fileName: 'nvidia-621.14.exe', signer: 'NVIDIA Corporation', size: '1.04 GB', primary: true, label: 'Baixar e instalar · 1.04 GB', silent: 'nvidia' });
  assert.equal(find(desk, /^video-Intel/).download.url, 'https://dsadata.intel.com/installer', 'vídeo Intel de desktop: o assistente oficial da Intel');
  const vc86 = find(desk, /^vc-x86$/);
  assert.equal(vc86.state, 'missing');
  assert.equal(vc86.download.fileName, 'vc_redist.x86.exe');
  assert.equal(vc86.download.signer, 'Microsoft Corporation');
  assert.equal(find(desk, /^vc-x64$/).download, null, 'Visual C++ em dia não ganha download');
  const dx = find(desk, /^directx9$/);
  assert.equal(dx.download.fileName, 'dxwebsetup.exe');
  assert.match(dx.download.url, /^https:\/\/download\.microsoft\.com\//);
  const net = find(desk, /^dotnet-8\.0$/);
  assert.equal(net.download.sha512, 'a'.repeat(128));
  assert.equal(net.download.url, DN_URL);
  assert.equal(D.downloadFor(desk, gpu.id).fileName, 'nvidia-621.14.exe');
  assert.equal(D.downloadFor(desk, 'id-que-nao-existe'), null);
  assert.equal(D.downloadFor(null, gpu.id), null);

  // Notebook: só o pacote de notebook; sem ele, nada de download (nunca o de desktop num notebook).
  const nb = sample();
  nb.runtimes.board = { ...nb.runtimes.board, mobile: true };
  const noNotebook = find(D.build(nb, NOW), /^video-NVIDIA/);
  assert.equal(noNotebook.download, null);
  nb.latest.nvidiaNotebook = { modern: { ...Main.parseNvidia(nvInfo), download: 'https://us.download.nvidia.com/Windows/621.14/621.14-notebook-win10-win11-64bit-international-dch-whql.exe' } };
  assert.match(find(D.build(nb, NOW), /^video-NVIDIA/).download.url, /-notebook-/);

  // Placa que a NVIDIA não atualiza mais: sem download.
  const old = sample();
  old.devices[0] = dev('NVIDIA GeForce GTX 760', 'DISPLAY', 'NVIDIA', '30.0.14.7514', '2021-01-01');
  assert.equal(find(D.build(old, NOW), /^video-NVIDIA/).download, null);
  // Link fora do domínio oficial nunca vira download.
  const evil = sample();
  evil.latest.nvidia.modern = { ...evil.latest.nvidia.modern, download: 'https://evil.example/x.exe' };
  assert.equal(find(D.build(evil, NOW), /^video-NVIDIA/).download, null);
});

test('drivers: notebook usa a página do fabricante do notebook e a busca da NVIDIA', () => {
  const data = sample();
  data.runtimes.board = { maker: 'Dell Inc.', product: '0X8DXD', systemMaker: 'Dell Inc.', model: 'G15 5520', mobile: true };
  const model = D.build(data, NOW);
  assert.deepEqual([model.support.maker, model.support.model, model.support.kind], ['Dell', 'G15 5520', 'notebook']);
  const gpu = model.groups[0].items.find((item) => /NVIDIA/.test(item.name));
  assert.equal(gpu.action.url, D.PAGES.nvidia, 'pacote de notebook é outro: abre a busca oficial');
  const empty = D.build({ devices: [], runtimes: null, latest: {} }, NOW);
  assert.equal(D.headline(empty.summary), 'Nenhum driver lido ainda');
});

test('fabricantes: lista sem repetição, domínios válidos e quem fez o driver primeiro', () => {
  const keys = new Set();
  for (const vendor of V.LIST) {
    assert.ok(!keys.has(vendor.key), `chave repetida: ${vendor.key}`);
    keys.add(vendor.key);
    assert.match(vendor.domain, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, vendor.key);
    if (vendor.host) assert.ok(vendor.host === vendor.domain || vendor.host.endsWith(`.${vendor.domain}`), vendor.key);
    if (vendor.drivers) { const url = new URL(vendor.drivers); assert.equal(url.protocol, 'https:'); assert.ok(url.hostname.endsWith(vendor.domain), `${vendor.key}: página fora do domínio`); }
    for (const id of vendor.ids) assert.match(id, /^[0-9A-F]{4}(:[0-9A-F]{4})?$/, `${vendor.key}: ${id}`);
  }
  assert.ok(V.LIST.length >= 150, 'cobre os fabricantes comuns');
  assert.equal(V.vendorOf({ name: 'Intel(R) Wi-Fi 6 AX201', provider: 'Microsoft' }).key, 'microsoft', 'o ícone é de quem fez o driver');
  assert.equal(V.vendorOf({ name: 'Dispositivo PCI', provider: '', ids: '8086:7AE8' }).key, 'intel');
  assert.equal(V.vendorOf({ name: 'USB Composite Device', provider: '(Standard USB Host Controller)', ids: '1532:0084' }).key, 'razer');
  assert.equal(V.vendorOf({ name: 'AMD GPIO Controller', provider: 'Advanced Micro Devices, Inc' }).key, 'amd');
  assert.equal(V.vendorOf({ name: 'Algo', provider: 'Foo Corp' }) || null, null);
});

test('ícones oficiais: só do domínio do fabricante, só imagem de verdade, com cache', async () => {
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(200)]);
  assert.equal(Icons.sniff(png), 'image/png');
  assert.equal(Icons.sniff(Buffer.from('<html><body>not found</body></html>')), null);
  assert.equal(Icons.sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>')), 'image/svg+xml');
  assert.equal(Icons.sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="4"/></svg>')), null);
  assert.equal(Icons.sniff(Buffer.from('<svg><script>alert(1)</script></svg>')), null);
  assert.ok(Icons.allowed('https://images.nvidia.com/a.png', 'nvidia.com'));
  assert.ok(!Icons.allowed('https://nvidia.com.evil.example/a.png', 'nvidia.com'));
  assert.ok(!Icons.allowed('http://www.nvidia.com/a.png', 'nvidia.com'));
  assert.ok(!Icons.allowed('https://user@www.nvidia.com/a.png', 'nvidia.com'));
  assert.deepEqual(Icons.iconLinks('<link rel="icon" href="/f.ico"><link rel="apple-touch-icon" sizes="180x180" href="/t.png"><link rel="icon" type="image/svg+xml" href="https://cdn.nvidia.com/i.svg"><link rel="mask-icon" href="/m.svg">', 'https://www.nvidia.com/'), ['https://cdn.nvidia.com/i.svg', 'https://www.nvidia.com/t.png', 'https://www.nvidia.com/f.ico']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-icons-'));
  try {
    const asked = [];
    const svc = Icons.createVendorIcons({ dir, now: () => NOW, fetchRaw: async (url) => {
      asked.push(url);
      if (url === 'https://www.nvidia.com/') return { url, bytes: Buffer.from('<link rel="icon" href="https://evil.example/x.png"><link rel="apple-touch-icon" href="/t.png">') };
      if (url === 'https://www.nvidia.com/t.png') return { url, bytes: png };
      if (url.startsWith('https://www.intel.com/')) return { url: 'https://evil.example/redirected.png', bytes: png }; // redirecionou para fora
      throw new Error('404');
    } });
    const first = await svc.icons(['nvidia', 'intel', 'nao-existe']);
    assert.deepEqual(Object.keys(first), ['nvidia']);
    assert.match(first.nvidia, /^data:image\/png;base64,/);
    assert.ok(!asked.some((url) => url.includes('evil.example')), 'nunca pede a outro domínio');
    const again = Icons.createVendorIcons({ dir, now: () => NOW + 1000, fetchRaw: async () => { throw new Error('não deveria buscar'); } });
    assert.deepEqual(Object.keys(await again.icons(['nvidia', 'intel'])), ['nvidia'], 'achado e "não achei" ficam em cache');
    const later = Icons.createVendorIcons({ dir, now: () => NOW + 2 * 24 * 3600 * 1000, fetchRaw: async (url) => ({ url, bytes: png }) });
    assert.ok((await later.icons(['intel'])).intel, '"não achei" vale só um dia');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('ícones do PC: cada componente com o ícone do próprio programa, nunca caminho de rede', async () => {
  assert.equal(Main.iconPath('"C:\\Program Files\\NVIDIA Corporation\\Installer2\\InstallerCore\\NVI2.DLL",0'), 'C:\\Program Files\\NVIDIA Corporation\\Installer2\\InstallerCore\\NVI2.DLL');
  assert.equal(Main.iconPath('C:\\ProgramData\\Package Cache\\{1}\\VC_redist.x64.exe,0'), 'C:\\ProgramData\\Package Cache\\{1}\\VC_redist.x64.exe');
  assert.equal(Main.iconPath('\\\\servidor\\share\\x.exe'), null, 'caminho de rede mandaria as credenciais do Windows');
  assert.equal(Main.iconPath('C:\\a\\..\\b.exe'), null);
  assert.equal(Main.iconPath('C:\\a\\b.txt'), null);
  const rt = Main.parseRuntimes(JSON.stringify({ systemRoot: 'C:\\WINDOWS', apps: [
    { name: 'Microsoft Visual C++ 2013 Redistributable (x86)', publisher: 'Microsoft Corporation', icon: 'C:\\PC\\vc2013.exe' },
    { name: 'Microsoft Visual C++ 2015-2022 Redistributable (x64) - 14.44', publisher: 'Microsoft Corporation', icon: 'C:\\PC\\VC_redist.x64.exe,0' },
    { name: 'Microsoft Windows Desktop Runtime - 8.0.11 (x64)', publisher: 'Microsoft Corporation', icon: 'C:\\PC\\windowsdesktop.exe,0' },
    { name: 'NVIDIA FrameView SDK', publisher: 'NVIDIA Corporation', icon: 'C:\\a\\fv.exe' },
    { name: 'NVIDIA Graphics Driver 566.14', publisher: 'NVIDIA Corporation', icon: 'C:\\a\\NVI2.DLL,0' },
    { name: 'NVIDIA PhysX System Software 9.23', publisher: 'NVIDIA Corporation', icon: 'C:\\a\\physx.ico' },
    { name: 'Logitech G HUB', publisher: 'Logitech', icon: '\\\\rede\\ghub.exe' }] }));
  assert.deepEqual(Main.iconSources(rt), { vs: 'C:\\PC\\VC_redist.x64.exe', dotnet: 'C:\\PC\\windowsdesktop.exe', physx: 'C:\\a\\physx.ico', directx: 'C:\\WINDOWS\\System32\\dxdiag.exe', nvidia: 'C:\\a\\NVI2.DLL' });
  const asked = [];
  const svc = Main.createDrivers({ platform: 'win32', now: () => NOW, fetchJson: async () => { throw new Error('offline'); },
    runPowerShellCode: async (script) => ({ stdout: script.includes('ConfigManagerErrorCode') ? JSON.stringify({ systemRoot: 'C:\\WINDOWS', apps: [{ name: 'NVIDIA Graphics Driver', publisher: 'NVIDIA Corporation', icon: 'C:\\a\\x.exe' }] }) : '{}' }),
    fileIcon: async (file) => { asked.push(file); return file.endsWith('dxdiag.exe') ? `data:image/png;base64,${'A'.repeat(300)}` : 'data:text/html;base64,PHNjcmlwdD4=' } });
  const out = await svc.scan();
  assert.deepEqual(Object.keys(out.icons), ['directx'], 'só PNG de verdade passa');
  const model = D.build(sample(), NOW);
  const vc = model.groups.find((group) => group.id === 'jogos').items.find((item) => item.id === 'vc-x64');
  assert.deepEqual([vc.brand, vc.brandAlt], ['vs', 'microsoft']);
  assert.ok(D.brands(model).includes('physx') && D.brands(model).includes('directx'));
});

test('drivers: textos da barra de download e de cada fase', () => {
  assert.equal(D.progressText({ received: 471859200, total: 713031680, speed: 13002342, eta: 19 }), '66% · 12,4 MB/s · faltam 19 s');
  assert.equal(D.progressText({ received: 471859200, total: 713031680, speed: 13002342, eta: 170 }), '66% · 12,4 MB/s · faltam 3 min');
  assert.equal(D.progressText({ received: 471859200, total: null, speed: 13002342, eta: null }), '450 MB · 12,4 MB/s');
  assert.equal(D.progressText({ received: 0, total: 1000, speed: null, eta: null }), '0%');
  assert.equal(D.progressText({ received: 150000, total: 300000, speed: 51200, eta: 3 }), '50% · 50 KB/s · faltam 3 s', 'arquivo pequeno: KB/s, nunca 0,0 MB/s');
  assert.equal(D.phaseText({ phase: 'queued', position: 2 }), 'Na fila (2º)');
  assert.equal(D.phaseText({ phase: 'verifying' }), 'Conferindo a assinatura…');
  assert.equal(D.phaseText({ phase: 'ready', signer: 'NVIDIA Corporation' }), '✓ Assinado pela NVIDIA');
  assert.equal(D.phaseText({ phase: 'ready', signer: 'Microsoft Corporation' }), '✓ Assinado pela Microsoft');
  assert.equal(D.phaseText({ phase: 'install-queued' }), 'Na fila para instalar');
  assert.equal(D.phaseText({ phase: 'installing' }), 'Instalando… siga a janela do fabricante');
  const errors = {
    offline: 'Sem internet. Tente de novo.', domain: 'O link saiu do site oficial, então parei.', redirects: 'O site redirecionou demais, então parei.',
    'too-big': 'O arquivo veio maior que o esperado, então parei.', hash: 'O arquivo não bateu com o oficial, então apaguei por segurança.',
    signature: 'O arquivo não veio assinado pelo fabricante, então apaguei por segurança.', disk: 'Sem espaço no disco.', http: 'O site do fabricante não respondeu.'
  };
  for (const [error, text] of Object.entries(errors)) assert.equal(D.phaseText({ phase: 'error', error }), text);
  assert.equal(D.phaseText({ phase: 'error', error: 'desconhecido' }), 'O download não terminou. Tente de novo.');
  assert.equal(D.phaseText({ phase: 'canceled' }), 'Download cancelado.');
});

test('drivers: depois de instalar, o cartão mantém o aviso e sabe se a versão mudou', () => {
  const item = { id: 'vc-x86', state: 'ok', download: null };
  assert.equal(D.keepsZone(item, null, false), false);
  assert.equal(D.keepsZone(item, null, true), true, 'aviso de reiniciar continua aparecendo mesmo sem download');
  assert.equal(D.keepsZone(item, { phase: 'installed' }, false), true);
  assert.equal(D.keepsZone(item, { phase: 'installing' }, false), true);
  assert.equal(D.keepsZone(item, { phase: 'downloading' }, false), true, 'nova leitura sem internet não some com a barra');
  assert.equal(D.keepsZone(item, { phase: 'ready' }, false), true);
  assert.equal(D.keepsZone(item, { phase: 'canceled' }, false), false);
  assert.equal(D.keepsZone({ ...item, download: { url: 'x' } }, null, false), true);
  assert.equal(D.installOutcome('ok'), 'updated');
  assert.equal(D.installOutcome('unknown'), 'updated');
  for (const state of ['update', 'missing', 'old', 'error']) assert.equal(D.installOutcome(state), 'unchanged');
  assert.equal(D.installOutcome(undefined), 'unchanged');
});

test('drivers: placa NVIDIA já em dia oferece reinstalar (botão discreto), não "Baixar" chamativo', () => {
  const data = sample();
  data.latest.nvidia.modern = { ...data.latest.nvidia.modern, version: '566.14' };
  const gpu = D.build(data, NOW).groups.flatMap((g) => g.items).find((x) => /^video-NVIDIA/.test(x.id));
  assert.equal(gpu.state, 'ok');
  assert.equal(gpu.download.primary, false);
  assert.match(gpu.download.label, /^Reinstalar/);
  const upd = D.build(sample(), NOW).groups.flatMap((g) => g.items).find((x) => /^video-NVIDIA/.test(x.id));
  assert.equal(upd.download.primary, true);
  assert.equal(D.phaseText({ phase: 'error', error: 'file' }), 'Não consegui gravar o arquivo no disco.');
});

test('drivers: guarda os códigos de hardware de cada peça e o modelo exato do PC', () => {
  const row = { ...dev('Realtek Audio', 'MEDIA', 'Realtek', '6.0.9500.1', '2025-01-01', '10EC:0295'), hwids: ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0295&SUBSYS_10280A6F&REV_1001', 'hdaudio\\func_01&ven_10ec&dev_0295', 'x'.repeat(201), 'PCI\\VEN<script>', 'A', 'B', 'C', 'D', 'E'], inf: 'oem42.inf' };
  const ms = { ...dev('Leitor de cartão SD', 'SDHOST', 'Microsoft', '10.0.22621.1', '2006-06-21', ''), hwids: ['PCI\\VEN_8086&DEV_51C1'] };
  const all = Main.parseAllDrivers(JSON.stringify({ devices: [row], others: [], genericDevices: [ms, { name: '', cls: 'X' }], generic: 87 }));
  assert.deepEqual(all.devices[0].hwids, ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0295&SUBSYS_10280A6F&REV_1001', 'HDAUDIO\\FUNC_01&VEN_10EC&DEV_0295', 'A', 'B'], 'até 6 códigos lidos, só os válidos');
  assert.equal(all.devices[0].inf, 'oem42.inf');
  assert.equal(all.genericDevices.length, 1);
  assert.deepEqual(all.genericDevices[0].hwids, ['PCI\\VEN_8086&DEV_51C1']);
  assert.equal(all.generic, 87, 'a contagem continua');
  const rt = Main.parseRuntimes(JSON.stringify({ board: { systemMaker: 'Dell Inc.', model: 'XPS 15 9530', sku: '0BEB', version: '\u0007Rev 1', bios: '1.12.0' }, missing: [{ name: 'Controlador', code: 28, cls: 'SYSTEM', ids: '8086:7AE8', hwids: ['PCI\\VEN_8086&DEV_7AE8&SUBSYS_0BEB1028'] }] }));
  assert.equal(rt.board.sku, '0BEB');
  assert.equal(rt.board.version, 'Rev 1');
  assert.equal(rt.board.bios, '1.12.0');
  assert.deepEqual(rt.missing[0].hwids, ['PCI\\VEN_8086&DEV_7AE8&SUBSYS_0BEB1028']);
});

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

test('oem: sem fabricante identificado não busca nada', async () => {
  const { svc, calls } = oemSvc({ board: { maker: 'Desconhecida', product: 'X', systemMaker: 'Montado', model: 'PC', mobile: false, sku: '', version: '', bios: '' }, fetchBytes: dellNet() });
  const r = await svc.scan();
  assert.equal(r.latest.oem, undefined);
  assert.equal(calls.net.length, 0);
});

test('oem: Dell completo (índice → catálogo), só pacotes que casam, BIOS à parte e cache de 6 h', async () => {
  const { svc, calls, tick } = oemSvc({ fetchBytes: dellNet() });
  const r = await full(svc);
  const oem = r.latest.oem;
  assert.equal(oem.oem, 'dell');
  assert.equal(oem.key, '0BEB');
  assert.equal(oem.error, undefined);
  assert.deepEqual(oem.packages.map((p) => p.id), ['dell-R1VKP'], 'só o pacote que casa com uma peça deste PC');
  assert.equal(oem.bios.version, '1.14.0');
  assert.ok(oem.at > 0);
  assert.ok(calls.ps.some((s) => s.includes("'Dell Inc.'") && s.includes("'Dell Technologies'")), 'confere a assinatura do .cab pelos nomes da Dell');
  const n = calls.net.length;
  tick(5 * 3600 * 1000);
  await svc.scan({ force: true });
  assert.equal(calls.net.length, n, 'segunda leitura dentro de 6 h não vai à rede');
  tick(2 * 3600 * 1000);
  await full(svc, { force: true });
  assert.ok(calls.net.length > n, 'depois de 6 h busca de novo');
});

test('oem: .cab assinado por outra empresa não é lido', async () => {
  const { svc } = oemSvc({ fetchBytes: dellNet(), org: 'Evil Corp' });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error.stage, 'signature');
  assert.equal(oem.error.source, 'dell');
  assert.deepEqual(oem.packages, []);
});

test('oem: lista remota inválida usa a local; "disabled" desliga a fonte', async () => {
  const url = 'https://raw.githubusercontent.com/Samuklvm/Project-Nexo/main/docs/drivers/fontes.json';
  const bad = oemSvc({ fetchBytes: dellNet({ [url]: () => Buffer.from('{"sources": 3}') }) });
  assert.deepEqual((await full(bad.svc)).latest.oem.packages.map((p) => p.id), ['dell-R1VKP']);
  const local = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'drivers', 'fontes.json'), 'utf8'));
  const off = oemSvc({ fetchBytes: dellNet({ [url]: () => Buffer.from(JSON.stringify({ ...local, disabled: ['dell'] })) }) });
  const oem = (await full(off.svc)).latest.oem;
  assert.equal(oem.disabled, true);
  assert.deepEqual(oem.packages, []);
  assert.equal(off.calls.net.filter((u) => /(^|\.)dell\.com$/i.test(new URL(u).hostname)).length, 0);
});

test('oem: erro de rede no índice vira erro com etapa e a leitura local continua inteira', async () => {
  const { svc } = oemSvc({ fetchBytes: dellNet({ 'https://downloads.dell.com/catalog/CatalogIndexPC.cab': () => { throw new Error('ECONNRESET'); } }) });
  const r = await full(svc);
  assert.deepEqual(r.latest.oem.error, { source: 'dell', stage: 'index', code: 'network' });
  assert.equal(r.devices.length, 1);
  assert.equal(r.runtimes.board.sku, '0BEB');
});

test('oem: script do .cab só aceita caminhos dentro da pasta de catálogos', () => {
  const s = Main.expandCabScript('C:\\Nexo\\driver-catalogs\\dell\\a.cab', 'C:\\Nexo\\driver-catalogs\\dell\\x', 'C:\\Nexo\\driver-catalogs');
  assert.match(s, /expand\.exe -F:\* 'C:\\Nexo\\driver-catalogs\\dell\\a\.cab' 'C:\\Nexo\\driver-catalogs\\dell\\x'/);
  assert.throws(() => Main.expandCabScript('C:\\Windows\\a.cab', 'C:\\Nexo\\driver-catalogs\\x', 'C:\\Nexo\\driver-catalogs'));
  assert.throws(() => Main.expandCabScript('C:\\Nexo\\driver-catalogs\\..\\a.cab', 'C:\\Nexo\\driver-catalogs\\x', 'C:\\Nexo\\driver-catalogs'));
});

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

test('oem: áudio Realtek casado vira cartão do pacote Dell no grupo Áudio, com Baixar', () => {
  const model = D.build(oemData(), NOW);
  const pkg = cardsOf(model).find((c) => c.id === 'oem-dell-R1VKP');
  assert.ok(pkg, 'tem o cartão do pacote');
  assert.equal(pkg.group, 'audio');
  assert.equal(pkg.kind, 'oem');
  assert.equal(pkg.state, 'update');
  assert.equal(pkg.brand, 'dell');
  assert.equal(pkg.installed.version, '6.0.9500.1');
  assert.equal(pkg.latest.version, '6.0.9600.1');
  assert.deepEqual(pkg.covers, ['Realtek Audio']);
  assert.equal(pkg.download.primary, true);
  assert.match(pkg.download.label, /^Baixar e instalar · Dell/);
  assert.equal(model.summary.update, 1);
  assert.equal(D.STATES.oem, 'Pacote do fabricante disponível');
});

test('oem: a peça coberta perde o botão do site e aponta para o pacote', () => {
  const model = D.build(oemData(), NOW);
  const audio = cardsOf(model).find((c) => c.id === 'audio-Realtek Audio');
  assert.equal(audio.coveredBy, 'oem-dell-R1VKP');
  assert.equal(audio.action, null);
});

test('oem: versão em outro formato vira "pacote do fabricante disponível" e não conta no topo; igual não vira cartão', () => {
  const odd = D.build(oemData({ installed: '6.0.1.9500.1' }), NOW);
  const pkg = cardsOf(odd).find((c) => c.id === 'oem-dell-R1VKP');
  assert.equal(pkg.state, 'oem');
  assert.equal(pkg.download.primary, false);
  assert.equal(odd.summary.update, 0);
  assert.equal(odd.summary.oem, 1);
  const same = D.build(oemData({ installed: '6.0.9600.1' }), NOW);
  assert.equal(cardsOf(same).some((c) => c.kind === 'oem'), false);
  assert.equal(cardsOf(same).find((c) => c.id === 'audio-Realtek Audio').coveredBy, undefined);
});

test('oem: vídeo continua com a NVIDIA mesmo com pacote da Dell; BIOS só no aviso', () => {
  const model = D.build(oemData(), NOW);
  assert.equal(cardsOf(model).some((c) => c.id === 'oem-dell-VID'), false);
  assert.equal(cardsOf(model).some((c) => c.id === 'oem-dell-BIOS1'), false);
  assert.equal(model.oem.label, 'Dell XPS 15 9530');
  assert.deepEqual(model.oem.bios, { version: '1.14.0', date: '2026-09-15', installed: '1.10.0', newer: true });
  assert.equal(model.oem.error, null);
});

test('oem: dispositivo sem driver que casa com um pacote vira atualização no grupo "Sem driver"', () => {
  const model = D.build(oemData({ missing: [{ name: 'PCI Serial IO', code: 28, ids: 'PCI:VEN_8086&DEV_7A4C', hwids: ['PCI\\VEN_8086&DEV_7A4C&SUBSYS_0BEB1028&REV_01'] }] }), NOW);
  const pkg = cardsOf(model).find((c) => c.id === 'oem-dell-7CHKN');
  assert.equal(pkg.group, 'semdriver');
  assert.equal(pkg.state, 'update');
  assert.equal(cardsOf(model).find((c) => c.id.startsWith('pnp-PCI Serial IO')).coveredBy, 'oem-dell-7CHKN');
});

test('oem: downloadFor devolve o plano com assinantes da Dell e das peças, md5 e tipo', () => {
  const model = D.build(oemData(), NOW);
  const plan = D.downloadFor(model, 'oem-dell-R1VKP');
  assert.equal(plan.url, DELL_PKGS.find((p) => p.id === 'dell-R1VKP').url);
  assert.deepEqual(plan.domains, ['downloads.dell.com', 'dl.dell.com']);
  assert.equal(plan.kind, 'exe');
  assert.equal(plan.source, 'dell');
  assert.ok(plan.signers.includes('Dell Inc.') && plan.signers.includes('Realtek Semiconductor Corp.'));
  assert.equal(plan.fileName, DELL_PKGS.find((p) => p.id === 'dell-R1VKP').fileName);
  assert.equal(D.downloadFor(model, 'oem-nada'), null);
});

test('oem: linha do topo nos três casos (conferida, fonte fora do ar, sem fabricante)', () => {
  const at = Date.parse('2026-11-12T14:32:00');
  assert.match(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, error: null }, at + 60000), /^Seu PC: Dell XPS 15 9530 · lista oficial da Dell conferida às \d{2}:\d{2}$/);
  assert.equal(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, error: { source: 'dell', stage: 'index', code: 'network' } }, at), 'Seu PC: Dell XPS 15 9530 · fonte da Dell fora do ar agora; tentando de novo mais tarde');
  assert.match(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, error: { source: 'dell', stage: 'signature', code: 'unsigned' } }, at), /não passou na conferência da assinatura/);
  assert.match(D.oemLine({ oem: 'msi', label: 'MSI MAG B550 TOMAHAWK', at, support: 'https://www.msi.com/Motherboard/MAG-B550-TOMAHAWK/support' }, at), /^Seu PC: MSI MAG B550 TOMAHAWK · a MSI não tem lista pública/);
  assert.match(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, disabled: true }, at), /pausad/);
  assert.equal(D.oemLine(null, at), '');
});

test('oem: texto das peças atendidas (até 3 nomes e "e mais N")', () => {
  assert.equal(D.coversText(['A']), 'Atualiza: A');
  assert.equal(D.coversText(['A', 'B', 'C']), 'Atualiza: A, B e C');
  assert.equal(D.coversText(['A', 'B', 'C', 'D', 'E']), 'Atualiza: A, B, C e mais 2');
  assert.equal(D.coversText([]), '');
  assert.equal(D.phaseText({ phase: 'ready', signer: null }), '✓ Baixado e conferido');
});


/* ---- Correções da revisão final ---- */
const HP_BOARD = { maker: 'HP', product: '8A4F', systemMaker: 'HP', model: 'OMEN 16', mobile: true, sku: '', version: '', bios: 'F.12' };
const http = (status) => () => { const e = new Error(`HTTP ${status}`); e.status = status; throw e; };
const hpNet = (routes) => async (url) => {
  if (url.endsWith('fontes.json')) return Buffer.from(fs.readFileSync(path.join(__dirname, '..', 'docs', 'drivers', 'fontes.json')));
  if (routes[url]) return routes[url]();
  return http(404)();
};
const REF = (rel) => `https://hpia.hpcloud.hp.com/ref/8A4F/8A4F_64_11.0.${rel}.cab`;

test('oem: modelo sem lista do fabricante (404) não é "fonte fora do ar" nem vigia', async () => {
  const { svc } = oemSvc({ board: HP_BOARD, org: 'HP Inc.', fetchBytes: hpNet({}) });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error, undefined);
  assert.equal(oem.noList, true);
  assert.match(D.oemLine(oem, NOW), /não publica lista de drivers para este modelo/);
});

test('oem: HP tenta o release de baixo quando o do PC ainda não existe', async () => {
  const { svc, calls } = oemSvc({ board: HP_BOARD, org: 'HP Inc.', fetchBytes: hpNet({ [REF('23H2')]: () => fixtureOem('hp-ref.xml') }) });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error, undefined);
  assert.equal(oem.noList, undefined);
  assert.ok(calls.net.includes(REF('23H2')));
});

test('oem: falha de servidor (500) continua sendo "fonte fora do ar"', async () => {
  const { svc } = oemSvc({ board: HP_BOARD, org: 'HP Inc.', fetchBytes: hpNet({ [REF('23H2')]: http(500) }) });
  const oem = (await full(svc)).latest.oem;
  assert.deepEqual(oem.error, { source: 'hp', stage: 'index', code: 'network' });
});

test('oem: Dell sem o código deste PC no índice = sem lista, não erro', async () => {
  const { svc } = oemSvc({ board: { ...DELL_BOARD, sku: '0FFF' }, fetchBytes: dellNet() });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error, undefined);
  assert.equal(oem.noList, true);
});

test('oem: a leitura não espera a busca do fabricante; busca lenta demais vira erro de tempo', async () => {
  const { svc } = oemSvc({ fetchBytes: () => new Promise(() => {}), oemLimitMs: 40 });
  const first = await svc.scan();
  assert.equal(first.devices.length, 1, 'a página abre com a leitura local');
  assert.equal(first.latest.oem.pending, true);
  assert.match(D.oemLine(first.latest.oem, NOW), /lendo a lista oficial da Dell/);
  await svc.oemSettled();
  const after = (await svc.scan()).latest.oem;
  assert.equal(after.pending, undefined);
  assert.equal(after.error.code, 'timeout');
});

test('oem: catálogo .cab assinado pela Microsoft (ou por fabricante de peça) não vale como da Dell', async () => {
  for (const org of ['Microsoft Corporation', 'Realtek Semiconductor Corp.']) {
    const { svc } = oemSvc({ fetchBytes: dellNet(), org });
    const oem = (await full(svc)).latest.oem;
    assert.equal(oem.error?.stage, 'signature', org);
  }
});

test('oem: peça com driver básico da Microsoft ganha o pacote do fabricante (não compara versão entre fabricantes)', () => {
  const data = oemData({ extra: [] });
  data.devices[0] = { ...dev('Realtek Audio', 'MEDIA', 'Microsoft', '10.0.22621.1', '2022-05-06'), hwids: [AUDIO_ID] };
  const pkg = cardsOf(D.build(data, NOW)).find((c) => c.id === 'oem-dell-R1VKP');
  assert.ok(pkg, 'tem o cartão');
  assert.equal(pkg.state, 'update');
});

test('oem: aviso de BIOS ignora firmware (Thunderbolt, SSD)', async () => {
  const xml = fixtureOem('dell-catalog.xml').toString('utf8').replace('<ComponentType value="BIOS" />', '<ComponentType value="FRMW" />');
  const { svc } = oemSvc({ fetchBytes: dellNet({ 'https://downloads.dell.com/FOLDER12345678M/1/0BEB_Catalog.cab': () => Buffer.from(xml) }) });
  const r = await full(svc);
  assert.equal(r.latest.oem.bios, undefined);
});


/* ---- Pontos pequenos da revisão e "saber ou não saber" ---- */
test('topo: conta cada peça uma vez (a coberta pelo pacote não entra) e separa desatualizado de driver genérico', () => {
  const model = D.build(oemData({ missing: [{ name: 'PCI Serial IO', code: 28, ids: 'PCI:VEN_8086&DEV_7A4C', hwids: ['PCI\\VEN_8086&DEV_7A4C&SUBSYS_0BEB1028&REV_01'] }] }), NOW);
  const cards = cardsOf(model);
  assert.ok(cards.some((c) => c.coveredBy && c.state === 'missing'), 'há uma peça faltando coberta pelo pacote');
  assert.equal(model.summary.missing, cards.filter((c) => !c.coveredBy && ['missing', 'problem'].includes(c.state)).length);
  assert.equal(D.headline({ total: 9, update: 0, missing: 0, old: 1, generic: 2 }), '1 driver desatualizado e 2 com o driver básico do Windows');
  assert.equal(D.headline({ total: 9, update: 1, missing: 0, old: 0, generic: 1 }), '1 atualização disponível e 1 com o driver básico do Windows');
});

test('BIOS: compara também o jeito da HP e da Lenovo de numerar', () => {
  assert.equal(D.biosNewer('T70 Ver. 01.15.00', '01.18.00 Rev.A'), true);
  assert.equal(D.biosNewer('N2IET98W (1.76)', '1.78'), true);
  assert.equal(D.biosNewer('1.14.0', '1.14.0'), false);
  assert.equal(D.biosNewer('1.10.0', '1.14.0'), true);
  assert.equal(D.biosNewer('F.12', '01.18.00'), false, 'formatos diferentes: não sabe, não avisa');
  assert.equal(D.biosNewer('', '1.2'), false);
});

test('download: erros novos do pacote têm texto próprio', () => {
  assert.match(D.phaseText({ phase: 'error', error: 'changed' }), /mudou depois do download/);
  assert.match(D.phaseText({ phase: 'error', error: 'inner' }), /instalador de dentro do pacote/);
});

/* ---------------- Projeto 2, parte 2: fabricantes de peça ---------------- */
test('parte 2: peças Intel sem pacote do PC ganham o assistente oficial da Intel (e não quando ele já está instalado)', () => {
  const model = D.build(sample(), NOW);
  const all = model.groups.flatMap((g) => g.items);
  const wifi = all.find((i) => i.name === 'Intel(R) Wi-Fi 6E AX211 160MHz');
  const plan = D.downloadFor(model, wifi.id);
  assert.equal(plan.url, 'https://dsadata.intel.com/installer');
  assert.deepEqual(plan.domains, ['dsadata.intel.com', 'downloadmirror.intel.com']);
  assert.equal(plan.fileName, 'Intel-Driver-and-Support-Assistant-Installer.exe');
  assert.equal(plan.signer, 'Intel Corporation');
  assert.match(plan.label, /assistente da Intel/);
  assert.equal(plan.primary, true, 'driver básico do Windows: o Nexo sabe que vale trocar');
  const bt = all.find((i) => i.name === 'Intel(R) Wireless Bluetooth(R)');
  assert.equal(D.downloadFor(model, bt.id).primary, false, 'sem lista para comparar: botão discreto');
  const data = sample();
  data.runtimes.uninstall.push({ name: 'Intel® Driver & Support Assistant', version: '25.6.1' });
  const withDsa = D.build(data, NOW);
  const wifi2 = withDsa.groups.flatMap((g) => g.items).find((i) => i.name === wifi.name);
  assert.equal(wifi2.download, null);
  assert.match(wifi2.note, /assistente da Intel já está instalado/);
});

test('parte 2: periférico Logitech sem o G HUB ganha o programa oficial; com ele instalado, em dia', () => {
  const model = D.build(sample(), NOW);
  const card = model.groups.find((g) => g.id === 'outros').items.find((i) => i.id === 'perif-logitech');
  assert.ok(card, 'tem o cartão do G HUB');
  assert.equal(card.state, 'check');
  assert.equal(card.download.url, 'https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe');
  assert.equal(card.download.primary, false);
  assert.ok(card.download.signers.includes('Logitech Inc'));
  const data = sample();
  data.runtimes.uninstall.push({ name: 'Logitech G HUB', version: '2026.6.981214' });
  const ok = D.build(data, NOW).groups.find((g) => g.id === 'outros').items.find((i) => i.id === 'perif-logitech');
  assert.equal(ok.state, 'ok');
  assert.equal(ok.download, null);
  assert.match(ok.note, /se atualiza sozinho/);
  const razer = sample();
  razer.others.push(dev('Razer DeathAdder V3', 'MOUSE', 'Razer Inc', '1.0', '2024-01-01', '1532:00B2'));
  const r = D.build(razer, NOW).groups.find((g) => g.id === 'outros').items.find((i) => i.id === 'perif-razer');
  assert.equal(r.download, null, 'Razer: sem link estável, abre o site');
  assert.match(r.action.url, /razer\.com/);
});

test('parte 2: Visual C++ antigo que falta vira cartão com Baixar oficial da Microsoft (32 bits)', () => {
  const model = D.build(sample(), NOW);
  const jogos = model.groups.find((g) => g.id === 'jogos').items;
  assert.ok(!jogos.some((i) => i.id === 'vc-2010'), '2010 já instalado');
  const c2013 = jogos.find((i) => i.id === 'vc-2013');
  assert.ok(c2013);
  assert.equal(c2013.download.url, 'https://download.microsoft.com/download/C/C/2/CC2DF5F8-4454-44B4-802D-5EA68D086676/vcredist_x86.exe');
  assert.equal(c2013.download.fileName, 'vcredist-2013-x86.exe');
  assert.equal(c2013.download.signer, 'Microsoft Corporation');
  assert.equal(c2013.download.primary, false, 'só se um jogo pedir');
  assert.ok(jogos.find((i) => i.id === 'vc-2005').download.url.startsWith('https://download.microsoft.com/download/8/B/4/8B42259F-5D70-43F4-AC2E-4B208FD8D66A/'));
});

test('parte 2: a leitura do PC traz os programas dos periféricos e o assistente da Intel', () => {
  assert.match(Main.RUNTIMES_SCRIPT, /Logitech G HUB/);
  assert.match(Main.RUNTIMES_SCRIPT, /SteelSeries GG/);
  assert.match(Main.RUNTIMES_SCRIPT, /Driver & Support Assistant|Driver . Support Assistant/);
  assert.match(Main.RUNTIMES_SCRIPT, /HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall/);
});

/* ---------------- Projeto 2, parte 3: Catálogo da Microsoft ---------------- */
test('parte 3: peça sem driver e sem fabricante conhecido busca no Catálogo da Microsoft; com fabricante, nunca', async () => {
  const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', 'mscatalog', n), 'utf8');
  const searched = [];
  const svc = Main.createDrivers({
    platform: 'win32', now: () => NOW,
    fetchJson: async () => { throw new Error('offline'); },
    fetchText: async (url) => { searched.push(url); return url.includes('Search.aspx') ? fx('search.html') : fx('dialog.txt'); },
    runPowerShellCode: async (script) => {
      if (script.includes('Win32_PnPSignedDriver | Where-Object')) return { stdout: JSON.stringify({ devices: [], others: [], generic: 0, genericDevices: [] }) };
      return { stdout: JSON.stringify({ os: { build: 22631 }, board: {}, missing: [
        { name: 'Controlador desconhecido', code: 28, ids: 'ABCD:1242', hwids: ['PCI\\VEN_ABCD&DEV_1242&SUBSYS_86751043'] },
        { name: 'Placa Realtek', code: 28, ids: '10EC:8125', hwids: ['PCI\\VEN_10EC&DEV_8125'] },
        { name: 'Desativado', code: 22, ids: 'ABCD:9999', hwids: ['PCI\\VEN_ABCD&DEV_9999'] }
      ] }) };
    }
  });
  const first = await svc.scan();
  assert.equal(first.latest.catalog.pending, true);
  await svc.oemSettled();
  const r = await svc.scan();
  assert.equal(searched.filter((u) => u.includes('Search.aspx')).length, 1, 'só a peça sem fabricante e sem driver');
  assert.ok(searched[0].includes('VEN_ABCD'));
  const model = D.build(r, NOW);
  const card = model.groups.find((g) => g.id === 'semdriver').items.find((i) => i.name === 'Controlador desconhecido');
  assert.equal(card.download.url, 'https://catalog.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab/leitor_1.3.0.0_x64.cab');
  assert.equal(card.download.kind, 'cab');
  assert.deepEqual(card.download.signers, ['Microsoft Corporation']);
  assert.equal(card.download.primary, true);
  assert.match(card.download.label, /Catálogo da Microsoft/);
  assert.match(card.note, /Catálogo da Microsoft: Fabricante X - Other hardware - Leitor \(1\.3\.0\.0, set\/2026\)/);
  assert.equal(D.downloadFor(model, card.id).fileName, 'catalogo-abcd-1242.cab');
});

/* ---------------- Projeto 2, parte 4: "Atualizar tudo" ---------------- */
test('parte 4: atualizar tudo segue a ordem certa (placa → … → vídeo por último) e não baixa o mesmo arquivo duas vezes', () => {
  const model = D.build(oemData({ missing: [{ name: 'PCI Serial IO', code: 28, ids: 'PCI:VEN_8086&DEV_7A4C', hwids: ['PCI\\\\VEN_8086&DEV_7A4C&SUBSYS_0BEB1028&REV_01'] }] }), NOW);
  const ids = D.updatePlan(model);
  const all = model.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.id })));
  const byId = Object.fromEntries(all.map((i) => [i.id, i]));
  assert.ok(ids.length >= 2);
  for (const id of ids) assert.equal(byId[id].download?.primary, true, `${id} é atualização conhecida`);
  const order = ['placa', 'disco', 'rede', 'audio', 'bluetooth', 'semdriver', 'outros', 'jogos', 'video'];
  const rank = ids.map((id) => order.indexOf(byId[id].group));
  assert.deepEqual(rank, [...rank].sort((a, b) => a - b), 'na ordem dos grupos');
  assert.equal(new Set(ids.map((id) => byId[id].download.url)).size, ids.length, 'sem arquivo repetido');
  assert.deepEqual(D.updatePlan(null), []);
});

/* ---------------- Projeto 3: inteligência ---------------- */
test('projeto 3: lê nas notas da NVIDIA para quais jogos o driver é Game Ready', () => {
  const notes = encodeURIComponent('<b>Game Ready for Warhammer 40,000: Dawn of War IV &amp; Where Winds Meet</b><br/>This new Game Ready Driver provides the best gaming experience for the latest new games including Assetto Corsa Rally.');
  const info = { Success: '1', IDS: [{ downloadInfo: { ...nvInfo.IDS[0].downloadInfo, ReleaseNotes: notes } }] };
  assert.deepEqual(Main.parseNvidia(info).gameReady, ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet']);
  assert.deepEqual(Main.parseNvidia(nvInfo).gameReady, []);
  const many = encodeURIComponent('<b>Game Ready for Alpha, Beta, Gamma and Delta</b>');
  assert.deepEqual(Main.parseNvidia({ Success: '1', IDS: [{ downloadInfo: { ...nvInfo.IDS[0].downloadInfo, ReleaseNotes: many } }] }).gameReady, ['Alpha', 'Beta', 'Gamma', 'Delta']);
});

test('projeto 3: o cartão de vídeo diz quais jogos Game Ready você tem instalados', () => {
  const data = sample();
  data.latest.nvidia.modern.gameReady = ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet', 'Cyberpunk 2077'];
  const model = D.build(data, NOW, { games: ['Where Winds Meet™', 'Counter-Strike 2', 'CYBERPUNK 2077'] });
  const gpu = model.groups.find((g) => g.id === 'video').items.find((i) => i.maker === 'NVIDIA');
  assert.deepEqual(gpu.gameReady, { all: ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet', 'Cyberpunk 2077'], yours: ['Where Winds Meet', 'Cyberpunk 2077'] });
  assert.equal(D.gameReadyText(gpu.gameReady), 'Game Ready para Where Winds Meet e Cyberpunk 2077, que você tem instalados.');
  assert.equal(D.gameReadyText({ all: ['A', 'B'], yours: [] }), 'Game Ready para A e B.');
  assert.equal(D.gameReadyText({ all: ['X'], yours: ['X'] }), 'Game Ready para X, que você tem instalado.');
  assert.equal(D.gameReadyText(null), '');
  const none = D.build(sample(), NOW);
  assert.equal(none.groups.find((g) => g.id === 'video').items.find((i) => i.maker === 'NVIDIA').gameReady, null);
});

test('projeto 3: histórico de versões guarda as mudanças e diz quais drivers subiram agora', () => {
  const m1 = { groups: [{ id: 'video', items: [{ id: 'video-a', installed: { version: '566.14' } }, { id: 'x', installed: null }] }] };
  const first = D.trackHistory({}, m1, NOW);
  assert.deepEqual(first.history, { 'video-a': [{ v: '566.14', at: NOW }] });
  assert.deepEqual(first.changed, [], 'primeira vez não comemora');
  const m2 = { groups: [{ id: 'video', items: [{ id: 'video-a', installed: { version: '621.14' } }] }] };
  const second = D.trackHistory(first.history, m2, NOW + 1000);
  assert.deepEqual(second.changed, ['video-a']);
  assert.deepEqual(second.history['video-a'].map((h) => h.v), ['566.14', '621.14']);
  assert.deepEqual(D.trackHistory(second.history, m2, NOW + 2000).changed, [], 'mesma versão não comemora de novo');
  let h = second.history;
  for (let i = 0; i < 10; i += 1) h = D.trackHistory(h, { groups: [{ items: [{ id: 'video-a', installed: { version: `700.${i}` } }] }] }, NOW + i).history;
  assert.equal(h['video-a'].length, 6, 'guarda só as 6 últimas');
  assert.match(D.historyText(second.history['video-a']), /^Antes: 566\.14 \(\d{2}\/\d{2}\)$/);
  assert.equal(D.historyText([{ v: '1', at: NOW }]), '');
});

/* ---------------- Projeto 4: usabilidade ---------------- */
test('projeto 4: ordem guiada dentro do grupo (o que precisa de ação primeiro), filtro de atenção, busca e chips', () => {
  const model = D.build(sample(), NOW);
  const order = ['update', 'missing', 'problem', 'generic', 'old', 'oem', 'check', 'ended', 'ok'];
  for (const g of model.groups) {
    const ranks = g.items.filter((i) => !i.plain).map((i) => order.indexOf(i.state));
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), `grupo ${g.id} em ordem`);
  }
  const att = D.filterModel(model, { attention: true });
  assert.ok(att.groups.length > 0);
  for (const g of att.groups) for (const i of g.items) assert.ok(D.needsAttention(i), `${i.id} precisa de atenção`);
  assert.ok(!att.groups.some((g) => g.items.length === 0), 'sem grupo vazio');
  const found = D.filterModel(model, { query: 'realtek' });
  assert.ok(found.groups.flatMap((g) => g.items).every((i) => /realtek/i.test(`${i.name} ${i.maker || ''} ${i.purpose}`)));
  assert.ok(found.groups.flatMap((g) => g.items).length >= 1);
  assert.deepEqual(D.filterModel(model, { query: 'xyzxyz' }).groups, []);
  assert.equal(D.filterModel(model, {}).groups.length, model.groups.length);
  const chips = D.chips(model);
  assert.deepEqual(chips.map((c) => c.id), model.groups.map((g) => g.id));
  const video = chips.find((c) => c.id === 'video');
  assert.equal(video.title, 'Vídeo');
  assert.equal(video.count, model.groups.find((g) => g.id === 'video').items.length);
  assert.equal(video.attention, model.groups.find((g) => g.id === 'video').items.filter(D.needsAttention).length);
  assert.equal(D.needsAttention({ state: 'update' }), true);
  assert.equal(D.needsAttention({ state: 'update', coveredBy: 'oem-x' }), false);
  assert.equal(D.needsAttention({ state: 'check' }), false);
  assert.equal(D.needsAttention({ state: 'ok' }), false);
  assert.equal(D.navDot({ summary: { update: 0, missing: 0 } }), false);
  assert.equal(D.navDot({ summary: { update: 1, missing: 0 } }), true);
  assert.equal(D.navDot(null), false);
});

/* ---------------- Projeto 5: constelação dos drivers ---------------- */
test('projeto 5: constelação com uma estrela por driver, uma constelação por grupo, cores do que o app sabe', () => {
  const model = D.build(sample(), NOW);
  const sky = D.constellation(model, { width: 1000, height: 160 });
  const items = model.groups.flatMap((g) => g.items).filter((i) => !i.plain);
  assert.equal(sky.stars.length, items.length);
  assert.deepEqual(sky.groups.map((g) => g.id), model.groups.map((g) => g.id));
  assert.equal(sky.groups.find((g) => g.id === 'placa').title, 'Placa', 'rótulo curto no céu');
  for (const s of sky.stars) {
    assert.ok(s.x >= 8 && s.x <= 992 && s.y >= 8 && s.y <= 132, `${s.id} dentro do céu (${s.x},${s.y})`);
    assert.ok(s.r >= 1.5 && s.r <= 5);
  }
  const tone = (state) => sky.stars.find((s) => s.state === state)?.tone;
  assert.equal(tone('update'), 'update');
  assert.equal(tone('missing'), 'missing');
  assert.equal(tone('ok'), 'ok');
  assert.equal(tone('check'), 'unknown', 'o que o app não sabe fica apagado');
  assert.deepEqual(D.constellation(model, { width: 1000, height: 160 }), sky, 'sempre o mesmo desenho para o mesmo PC');
  assert.ok(sky.lines.length >= sky.stars.length - sky.groups.length - 1);
  const xs = sky.groups.map((g) => g.x);
  assert.deepEqual(xs, [...xs].sort((a, b) => a - b), 'constelações da esquerda para a direita');
  assert.deepEqual(D.constellation(null, { width: 1000, height: 160 }), { groups: [], stars: [], lines: [] });
});

test('projeto 3: versão que desce (reinstalou um mais velho) entra no histórico mas não comemora', () => {
  const m = (v) => ({ groups: [{ items: [{ id: 'a', installed: { version: v } }] }] });
  const h1 = D.trackHistory({}, m('621.14'), NOW).history;
  const down = D.trackHistory(h1, m('566.14'), NOW + 1);
  assert.deepEqual(down.changed, []);
  assert.deepEqual(down.history.a.map((x) => x.v), ['621.14', '566.14']);
  assert.deepEqual(D.trackHistory(down.history, m('630.01'), NOW + 2).changed, ['a']);
  assert.deepEqual(D.trackHistory(h1, m('Adrenalin 26.1'), NOW + 3).changed, ['a'], 'formato que não compara: mudou é mudou');
});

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
test('atualizar tudo: ponto de restauração só some depois de criado; recusa do administrador para tudo', async () => {
  const f = bulkFake({ phases: { a: undefined, b: undefined, c: undefined }, results: { a: { ok: false, restore: null, note: 'assinatura' } } });
  const out = await D.runBulk({ ids: ['a', 'b', 'c'], restoreOn: true, ...f.deps });
  assert.deepEqual(f.log.filter((l) => l[0] === 'install').map((l) => [l[1], l[2]]), [['a', true], ['b', true], ['c', false]], 'b ainda pede o ponto (o de a não foi criado)');
  assert.deepEqual(out.done, ['b', 'c']);
  assert.deepEqual(out.failed, ['a']);
  const g = bulkFake({ phases: { a: undefined, b: undefined }, results: { a: { ok: false, declined: true } } });
  const out2 = await D.runBulk({ ids: ['a', 'b'], restoreOn: true, ...g.deps });
  assert.equal(out2.declined, true);
  assert.deepEqual(g.log.filter((l) => l[0] === 'install').map((l) => l[1]), ['a'], 'não pede administrador de novo');
  assert.ok(g.log.some((l) => l[0] === 'cancel' && l[1] === 'b'), 'cancela o download que sobrou');
});
test('atualizar tudo: já instalado conta como feito, parar cancela o que falta, sem limite de tempo para download lento', async () => {
  const f = bulkFake({ phases: { a: 'installed', b: undefined, c: undefined } });
  let stop = false;
  const out = await D.runBulk({ ids: ['a', 'b', 'c'], restoreOn: false, ...f.deps, install: async (id, o) => { stop = true; return f.deps.install(id, o); }, stopped: () => stop });
  assert.deepEqual(out.done, ['a', 'b']);
  assert.equal(out.stopped, true);
  assert.ok(f.log.some((l) => l[0] === 'cancel' && l[1] === 'c'));
  let ticks = 0;
  const slow = bulkFake({ phases: { a: undefined } });
  const res = await D.runBulk({ ids: ['a'], restoreOn: false, ...slow.deps, sleep: async () => { ticks += 1; if (ticks > 9000) slow.phase.a = 'ready'; } });
  assert.deepEqual(res.done, ['a'], 'esperou o download lento terminar');
});
test('atualizar tudo: nomes do confirmar com "+N" e o assistente da Intel dito com todas as letras', () => {
  const model = D.build(sample(), NOW);
  const ids = D.updatePlan(model);
  const names = D.bulkNames(model, ids, 3);
  assert.ok(names.length <= 4);
  if (ids.length > 3) assert.match(names[names.length - 1], /^e mais \d+$/);
  const intel = model.groups.flatMap((g) => g.items).find((i) => i.download?.fileName === 'Intel-Driver-and-Support-Assistant-Installer.exe' && i.download.primary);
  if (intel) assert.ok(D.bulkNames(model, [intel.id], 3)[0].includes('Assistente da Intel'));
});

test('Game Ready: não quebra nome de jogo com "and"/"&" e só diz "você tem" com o mesmo jogo', () => {
  const nv = (notes) => Main.parseNvidia({ Success: '1', IDS: [{ downloadInfo: { ...nvInfo.IDS[0].downloadInfo, ReleaseNotes: encodeURIComponent(`<b>Game Ready for ${notes}</b>`) } }] }).gameReady;
  assert.deepEqual(nv('Indiana Jones and the Great Circle'), ['Indiana Jones and the Great Circle']);
  assert.deepEqual(nv('Ratchet &amp; Clank: Rift Apart'), ['Ratchet & Clank: Rift Apart']);
  assert.deepEqual(nv('Warhammer 40,000: Dawn of War IV &amp; Where Winds Meet'), ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet']);
  assert.deepEqual(nv('Alpha, Beta and Gamma'), ['Alpha', 'Beta', 'Gamma']);
  const data = sample();
  data.latest.nvidia.modern.gameReady = ['Call of Duty: Black Ops 7', 'DOOM: The Dark Ages', 'Cyberpunk 2077', 'Hades II'];
  const gpu = D.build(data, NOW, { games: ['Call of Duty', 'DOOM', 'Cyberpunk 2077 Ultimate Edition', 'Hades'] }).groups.find((g) => g.id === 'video').items.find((i) => i.maker === 'NVIDIA');
  assert.deepEqual(gpu.gameReady.yours, ['Cyberpunk 2077'], 'edição do mesmo jogo vale; outro jogo da série, não');
});

test('constelação: peça coberta pelo pacote fica com a cor do pacote, não "em dia"', () => {
  const model = D.build(oemData({ installed: '6.0.1.9500.1' }), NOW);
  const sky = D.constellation(model, { width: 1000, height: 160 });
  const audio = sky.stars.find((s) => s.id === 'audio-Realtek Audio');
  assert.equal(audio.tone, 'unknown', 'pacote em estado neutro: estrela apagada');
  assert.equal(audio.covered, true);
  const upd = D.constellation(D.build(oemData(), NOW), { width: 1000, height: 160 }).stars.find((s) => s.id === 'audio-Realtek Audio');
  assert.equal(upd.tone, 'update');
});
test('pacote que cobre peça sem driver é sempre atualização (mesmo junto de peça com driver)', () => {
  const data = oemData({ installed: '6.0.1.9500.1', missing: [{ name: 'Audio sem driver', code: 28, ids: '10EC:0295', hwids: [AUDIO_ID] }] });
  const pkg = cardsOf(D.build(data, NOW)).find((c) => c.id === 'oem-dell-R1VKP');
  assert.equal(pkg.state, 'update');
});
test('periférico: só conta peça USB/HID (código PCI com o mesmo número não vale)', () => {
  const data = sample();
  data.others = [dev('Placa PCI estranha', 'SYSTEM', 'Foo', '1', '2024-01-01', '046D:1234')];
  data.genericDevices = [];
  assert.equal(D.build(data, NOW).groups.find((g) => g.id === 'outros')?.items.find((i) => i.id === 'perif-logitech'), undefined);
});
test('Visual C++ antigos: o resumo não repete os que faltam (eles têm cartão próprio)', () => {
  const card = D.build(sample(), NOW).groups.find((g) => g.id === 'jogos').items.find((i) => i.id === 'vc-antigos');
  assert.equal(card.note, null);
  assert.match(card.purpose, /cartão próprio|logo abaixo|abaixo/);
});
test('histórico: some o driver que não existe mais', () => {
  const h = { velho: [{ v: '1.0', at: 1 }], a: [{ v: '2.0', at: 1 }] };
  const out = D.trackHistory(h, { groups: [{ items: [{ id: 'a', installed: { version: '2.0' } }] }] }, NOW);
  assert.deepEqual(Object.keys(out.history), ['a']);
});
test('leitura do PC: programas dos periféricos vêm antes do resto da lista de programas', () => {
  const s = Main.RUNTIMES_SCRIPT;
  assert.match(s, /Select-Object -First 80/);
  assert.match(s, /Sort-Object/);
});
test('constelação: grupo grande ganha estrelas menores (não vira um borrão)', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, name: `X ${i}`, state: 'ok' }));
  const sky = D.constellation({ groups: [{ id: 'outros', title: 'Outros', items }, { id: 'rede', title: 'Rede', items: [{ id: 'r', name: 'R', state: 'ok' }] }] }, { width: 1000, height: 160 });
  const big = Math.max(...sky.stars.filter((s) => s.group === 'outros').map((s) => s.r));
  const small = sky.stars.find((s) => s.id === 'r').r;
  assert.ok(big < small, `${big} < ${small}`);
});

/* ---------------- Instalação sem janela: cada plano com o seu perfil ---------------- */
const planOf = (model, id) => model.groups.flatMap((g) => g.items).find((i) => i.id === id)?.download;
test('silencioso: cada fonte ganha o seu perfil e o botão diz "Baixar e instalar"', () => {
  const model = D.build(sample(), NOW);
  const nv = model.groups.flatMap((g) => g.items).find((i) => i.maker === 'NVIDIA' && i.id.startsWith('video-')).download;
  assert.equal(nv.silent, 'nvidia');
  assert.match(nv.label, /^Baixar e instalar/);
  assert.equal(planOf(model, 'vc-x86').silent, 'burn');
  assert.equal(planOf(model, 'perif-logitech').silent, 'lghub');
  assert.match(planOf(model, 'perif-logitech').label, /^Instalar o /);
  for (const year of ['2005', '2008', '2010']) { const p = planOf(model, `vc-${year}`); if (p) assert.equal(p.silent, `vc${year}`); }
  for (const year of ['2012', '2013']) { const p = planOf(model, `vc-${year}`); if (p) assert.equal(p.silent, 'burn'); }
  const intel = model.groups.flatMap((g) => g.items).find((i) => i.download?.fileName === 'Intel-Driver-and-Support-Assistant-Installer.exe');
  if (intel) assert.equal(intel.download.silent, 'detect');
  for (const item of model.groups.flatMap((g) => g.items)) if (item.download) assert.ok(item.download.silent === null || ['nvidia', 'amd', 'burn', 'vc2005', 'vc2008', 'vc2010', 'dell', 'hp', 'inno', 'nsis', 'msi', 'installshield', 'lghub', 'dxweb', 'detect'].includes(item.download.silent), `${item.id}: ${item.download.silent}`);
});
test('silencioso: pacote do fabricante do PC (Dell /s, HP /s, Lenovo Inno, zip pelo detect)', () => {
  const model = D.build(oemData(), NOW);
  const pkg = model.groups.flatMap((g) => g.items).find((i) => i.id.startsWith('oem-dell-'));
  assert.equal(pkg.download.silent, 'dell');
  const silentFor = (oem, kind) => D.silentFor({ source: oem, kind, fileName: `x.${kind}` });
  assert.equal(silentFor('hp', 'exe'), 'hp');
  assert.equal(silentFor('lenovo', 'exe'), 'inno');
  assert.equal(silentFor('asus', 'zip'), 'detect');
  assert.equal(silentFor('dell', 'msi'), 'msi');
});
test('silencioso: pacote do Catálogo não roda instalador (pnputil já é sem janela)', () => {
  assert.equal(D.silentFor({ kind: 'cab', fileName: 'catalogo-abcd-1234.cab', signers: ['Microsoft Corporation'] }), null);
});
test('AMD: vídeo e chipset (desktop) ganham "Baixar e instalar pelo site da AMD"', () => {
  const data = sample();
  data.devices = data.devices.filter((d) => !/NVIDIA|Intel\(R\) Management/.test(d.name));
  data.devices.push(dev('AMD Radeon RX 7800 XT', 'DISPLAY', 'Advanced Micro Devices, Inc.', '32.0.21025.1024', '2025-09-01', '1002:747E'));
  data.devices.push(dev('AMD GPIO Controller', 'SYSTEM', 'Advanced Micro Devices, Inc', '2.2.0.130', '2023-01-01'));
  const model = D.build(data, NOW);
  const all = model.groups.flatMap((g) => g.items);
  const gpu = all.find((i) => i.maker === 'AMD' && i.id.startsWith('video-'));
  assert.equal(gpu.download.via, 'amd-site');
  assert.match(gpu.download.label, /AMD/);
  assert.equal(gpu.download.primary, true, 'vídeo AMD: botão principal');
  assert.deepEqual(gpu.download.signers, ['Advanced Micro Devices, Inc.']);
  assert.equal(gpu.download.silent, 'amd');
  const chip = all.find((i) => i.id === 'placa-chipset');
  assert.equal(chip.download?.via, 'amd-site');
  data.runtimes.board.mobile = true;
  const nb = D.build(data, NOW).groups.flatMap((g) => g.items).find((i) => i.id === 'placa-chipset');
  assert.equal(nb.download?.via, undefined, 'notebook: chipset vem do fabricante do notebook');
});
test('textos: esperando a AMD, instalando sem janela e erros novos', () => {
  assert.match(D.phaseText({ id: 'video-amd', phase: 'site' }), /site da AMD/);
  assert.match(D.phaseText({ id: 'placa-chipset', phase: 'site' }), /placa-mãe/);
  assert.match(D.phaseText({ phase: 'installing', quiet: true }), /sem janela/);
  assert.match(D.phaseText({ phase: 'installing', quiet: false }), /janela do fabricante/);
  assert.notEqual(D.phaseText({ phase: 'error', error: 'site' }), D.phaseText({ phase: 'error', error: 'xyz' }));
});

/* ---------------- Correções da revisão (instalação silenciosa) ---------------- */
const amdData = () => {
  const data = sample();
  data.devices = data.devices.filter((d) => !/NVIDIA|Intel\(R\) Management/.test(d.name));
  data.devices.push(dev('AMD Radeon RX 7800 XT', 'DISPLAY', 'Advanced Micro Devices, Inc.', '32.0.21025.1024', '2025-09-01', '1002:747E'));
  data.devices.push(dev('AMD GPIO Controller', 'SYSTEM', 'Advanced Micro Devices, Inc', '2.2.0.130', '2023-01-01'));
  return data;
};
test('atualizar tudo: AMD em dia não entra (não reinstala o Adrenalin toda vez) e chipset AMD nunca entra', () => {
  const model = D.build(amdData(), NOW);
  const ids = D.updatePlan(model);
  assert.ok(!ids.some((id) => /amd|chipset/i.test(id)), ids.join(','));
  const gpu = model.groups.flatMap((g) => g.items).find((i) => i.maker === 'AMD' && i.id.startsWith('video-'));
  assert.equal(gpu.download.primary, true, 'o botão continua principal');
  assert.equal(gpu.download.bulk, false);
});
test('atualizar tudo: vídeo AMD sem driver entra, e dois cartões com o mesmo endereço (AMD) não se escondem', () => {
  // Windows recém-instalado: a Radeon aparece como "Adaptador de Vídeo Básico" (código 1002 = AMD).
  const data = amdData();
  data.devices = data.devices.map((d) => (/Radeon/.test(d.name) ? { ...d, name: 'Microsoft Basic Display Adapter', provider: 'Microsoft', maker: 'Microsoft', version: '10.0', date: '2006-06-21' } : d));
  const model = D.build(data, NOW);
  const gpu = model.groups.find((g) => g.id === 'video').items.find((i) => i.id === 'video-basico-amd');
  assert.ok(gpu, 'com o Intel integrado funcionando, a Radeon sem driver também aparece');
  assert.equal(gpu.maker, 'AMD');
  assert.equal(gpu.state, 'missing');
  assert.equal(gpu.download?.via, 'amd-site', 'o instalador de detecção da AMD resolve sem saber o modelo');
  assert.ok(D.updatePlan(model).includes(gpu.id));
});
test('atualizar tudo: espera o site da AMD e a instalação automática que já estava rodando', async () => {
  const phase = { a: 'site', b: 'installing' };
  let ticks = 0;
  const out = await D.runBulk({
    ids: ['a', 'b'], restoreOn: false,
    phaseOf: (id) => phase[id],
    start: async () => {}, cancel: async () => {},
    install: async () => ({ ok: true }),
    sleep: async () => { ticks += 1; if (ticks === 2) phase.a = 'ready'; if (ticks === 4) phase.b = 'installed'; }
  });
  assert.deepEqual(out.done.sort(), ['a', 'b']);
});
test('atualizar tudo: parar fecha o site da AMD que estava esperando', async () => {
  const phase = { a: 'ready', b: 'site' };
  const canceled = [];
  let stop = false;
  await D.runBulk({ ids: ['a', 'b'], restoreOn: false, phaseOf: (id) => phase[id], start: async () => {}, cancel: async (id) => { canceled.push(id); phase[id] = 'canceled'; }, install: async () => { stop = true; return { ok: true }; }, sleep: async () => {}, stopped: () => stop });
  assert.deepEqual(canceled, ['b']);
});
test('textos: instalando com detecção não promete "sem janela"', () => {
  assert.equal(D.phaseText({ phase: 'installing', quiet: null }), 'Instalando…');
});
test('vídeo básico: o código da peça diz de quem é (NVIDIA e Intel apontam para o site certo)', () => {
  const basic = (ids) => D.build({ at: NOW, devices: [dev('Microsoft Basic Display Adapter', 'DISPLAY', 'Microsoft', '10.0', '2006-06-21', ids)], others: [], generic: 0, runtimes: { os: { build: 22631 }, board: { mobile: false }, vc: {}, uninstall: [], dx: {}, desktop: [], missing: [] }, latest: {} }, NOW).groups.find((g) => g.id === 'video').items[0];
  assert.equal(basic('10DE:2783').maker, 'NVIDIA');
  assert.match(basic('10DE:2783').action.url, /nvidia\.com/);
  assert.equal(basic('8086:4680').maker, 'Intel');
  assert.equal(basic(null).maker, null);
  assert.equal(basic(null).name, 'Vídeo sem driver');
});
