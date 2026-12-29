/* Fatia 21.4c: as listas oficiais da Intel, da AMD e da NVIDIA, e o cartão de cada peça respondido por elas. */
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { EventEmitter } = require('node:events');
const { lerDoZip } = require('../electron/drivers/zip.cjs');
const Intel = require('../electron/drivers/intel.cjs');
const Amd = require('../electron/drivers/amd.cjs');
const { createFabricantes } = require('../electron/drivers/fabricantes.cjs');
const { createJanelaAmd } = require('../electron/drivers/janela-amd.cjs');
const { createDrivers, nvidiaUrl } = require('../electron/drivers.cjs');
const D = require('../src/drivers.js');

/** Um .zip de verdade, com um arquivo comprimido e outro guardado do jeito que está. */
function criarZip(arquivos) {
  const partes = []; const indice = []; let pos = 0;
  Object.entries(arquivos).forEach(([nome, conteudo], i) => {
    const cru = Buffer.from(conteudo); const dados = i % 2 ? cru : zlib.deflateRawSync(cru); const n = Buffer.from(nome);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(i % 2 ? 0 : 8, 8); local.writeUInt32LE(dados.length, 18); local.writeUInt32LE(cru.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(i % 2 ? 0 : 8, 10); central.writeUInt32LE(dados.length, 20); central.writeUInt32LE(cru.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(pos, 42);
    partes.push(local, n, dados); indice.push(central, n); pos += 30 + n.length + dados.length;
  });
  const dir = Buffer.concat(indice); const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(indice.length / 2, 8); fim.writeUInt16LE(indice.length / 2, 10); fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, fim]);
}
const arquivo = (nome, sistemas) => ({ Url: `https://downloadmirror.intel.com/1/${nome}`, Hash: 'AB'.repeat(20), Size: 1048576, OperatingSystems: sistemas });
const pacote = (Id, nome, componentes, extra) => ({ Id, Name: `Intel® ${nome}`, Version: '1', DisplayReleaseDate: '2026-12-08T00:00:00', IsBeta: false, IntelSystemOnly: false, Files: [arquivo(`${nome}.exe`, ['windows-11-24h2-64', 'windows-10-22h2-64'])], Components: componentes, ...extra });
const comp = (Version, DetectionValues, extra) => ({ Category: 'Wireless', Version, DetectionType: 'Default', DetectionValues, OperatingSystemOverrides: [], ...extra });
const LISTA = [
  pacote(1, 'WiFi', [comp('24.90.0.3', ['VEN_8086&DEV_51F1&SUBSYS_*8086'])]),
  pacote(2, 'WiFi-velho', [comp('23.40.0.1', ['VEN_8086&DEV_51F1'])]),
  pacote(3, 'Cabo', [comp('12.19.2.68', ['VEN_8086&DEV_15F3']), comp('12.18.9.10', ['VEN_8086&DEV_15F3']), comp('13.0.0.1', ['VEN_8086&DEV_15F3'], { OperatingSystemOverrides: ['windows-11-25h2-64'] })]),
  pacote(4, 'Video', [comp('32.0.101.7095', ['VEN_8086&DEV_A780'], { Category: 'Graphics' })]),
  pacote(5, 'Beta', [comp('99.0.0.1', ['VEN_8086&DEV_51F1'])], { IsBeta: true }),
  pacote(6, 'Fora', [comp('99.0.0.1', ['VEN_8086&DEV_51F1'])], { Files: [{ ...arquivo('Fora.exe', ['windows-11-24h2-64']), Url: 'https://exemplo.test/Fora.exe' }] }),
  pacote(7, 'Programa', [comp('99.0.0.1', ['VEN_8086&DEV_51F1'], { Category: 'OtherDownloads' })])
];
const ZIP = criarZip({ 'software-configurations.json': `\uFEFF${JSON.stringify(LISTA)}`, 'meta.json': '{}' });
const artigo = (nome, revisao, data, tamanho = '983 MB') => `<article class="x driver-download-details"><h4>${nome}</h4><strong>Revision Number</strong>${revisao ? `<p>${revisao}</p>` : ''}</div><strong>File Size</strong><p>${tamanho}</p><strong>Release Date</strong><p>\n ${data}\n</p></article>`;
const pagina = (artigos) => ['Windows 11 - 64-Bit Edition', 'Windows 10 - 64-Bit Edition'].map((so) => `<div class="accordion-item" id="a"><h2><button class="b" type="button">\n${so}\n</button></h2>${artigos}</div>`).join('');
const RDNA = pagina(artigo('Auto-Detect and Install', '', '2026-12-16', '46 MB') + artigo('AMD Software: Adrenalin Edition', 'Adrenalin 26.12.2 Optional', '2026-12-20') + artigo('AMD Software: Adrenalin Edition', 'Adrenalin 26.12.1 WHQL (Recommended)', '2026-12-16'));
const POLARIS = pagina(artigo('AMD Software: Adrenalin Edition', 'Adrenalin 26.10.1', '2026-10-02'));
const CHIPSET = pagina(artigo('AMD Chipset Drivers', '8.11.26.148', '2026-12-03', '79 MB') + artigo('AMD RAID Installer', '9.9.9.9', '2026-12-03'));

const peca = (name, cls, provider, hwid, version, date = '2025-01-10') => ({ name, cls, provider, maker: provider, version, date, ids: hwid.replace(/^.*(?:VEN|VID)_([0-9A-F]{4})&(?:DEV|PID)_([0-9A-F]{4}).*$/, '$1:$2'), signed: true, hwids: [hwid] });
const WIFI = peca('Intel(R) Wi-Fi 6E AX211 160MHz', 'NET', 'Intel', 'PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086&REV_01', '23.60.1.2');
const CABO = peca('Intel(R) Ethernet Controller I225-V', 'NET', 'Intel', 'PCI\\VEN_8086&DEV_15F3&SUBSYS_87D21043&REV_03', '12.19.2.64');
const UHD = peca('Intel(R) UHD Graphics 770', 'DISPLAY', 'Intel Corporation', 'PCI\\VEN_8086&DEV_A780&SUBSYS_88821043&REV_04', '31.0.101.5000');
const RX = peca('AMD Radeon RX 7800 XT', 'DISPLAY', 'Advanced Micro Devices, Inc.', 'PCI\\VEN_1002&DEV_747E&SUBSYS_1', '32.0.12033.1030');
const PSP = peca('AMD PSP 11.0 Device', 'SYSTEM', 'Advanced Micro Devices, Inc.', 'PCI\\VEN_1022&DEV_1649&SUBSYS_1', '5.39.0.0');
const semNada = { pending: false, at: 1, erro: null, drivers: [] };
const doPC = (devices, { board = {}, uninstall = [], amd = null, missing = [], ...latest } = {}) => D.build({ devices, runtimes: { os: { build: 26100 }, board, vc: {}, uninstall, desktop: [], amd, missing }, latest }, Date.now());
const cartao = (modelo, id) => modelo.groups.flatMap((g) => g.items).find((i) => i.id.startsWith(id));
const daIntel = (pecas) => ({ pending: false, intel: { pending: false, at: 1, erro: false, drivers: Intel.paraPecas(Intel.doFeed(ZIP, 26100), pecas) }, amd: {} });
const daAmd = (amd) => ({ pending: false, intel: null, amd });

test('zip: lê só o arquivo pedido, e pacote quebrado é recusado', () => {
  assert.equal(lerDoZip(ZIP, ['meta.json']).get('meta.json').toString(), '{}');
  assert.throws(() => lerDoZip(ZIP.subarray(0, 200), ['meta.json']));
  assert.throws(() => lerDoZip(ZIP, ['software-configurations.json'], { max: 100 }), 'arquivo maior que o combinado não abre');
});

test('Intel: só a peça certa, no Windows certo; na dúvida entre duas versões, a menor', () => {
  const pacotes = Intel.doFeed(ZIP, 26100);
  assert.deepEqual(pacotes.map((p) => p.id), ['1', '2', '3', '4'], 'beta, endereço de fora e programa não entram');
  const achados = Intel.paraPecas(pacotes, [WIFI, CABO, UHD, RX]);
  assert.deepEqual(achados.map((a) => a.version), ['24.90.0.3', '12.18.9.10', '32.0.101.7095']);
  assert.deepEqual([achados[0].sha1, achados[0].fileName, achados[0].date], ['ab'.repeat(20), 'intel-WiFi.exe', '2026-12-08']);
  const outroFabricante = { hwids: ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00941A56&REV_01'] };
  assert.equal(Intel.paraPecas(pacotes, [outroFabricante])[0].version, '23.40.0.1', 'o "*8086" não serve para a placa de outro fabricante');
  assert.deepEqual(Intel.doFeed(ZIP, 26200), [], 'Windows que o pacote não diz atender');
  assert.deepEqual([Intel.windowsDe(19045), Intel.windowsDe(26100), Intel.windowsDe(9600)], ['windows-10-22h2-64', 'windows-11-24h2-64', null]);
});

test('AMD: a versão recomendada da página, e o pacote certo na de chipset', () => {
  assert.deepEqual(Amd.daPagina(RDNA, 'rdna'), { version: '26.12.1', date: '2026-12-16', size: '983 MB' });
  assert.deepEqual(Amd.daPagina(CHIPSET, 'chipset', { win11: false }), { version: '8.11.26.148', date: '2026-12-03', size: '79 MB' });
  assert.equal(Amd.daPagina('<html>página nova</html>', 'rdna'), null);
});

test('AMD: a linha de cada placa', () => {
  const linhas = { 'AMD Radeon RX 7800 XT': 'rdna', 'AMD Radeon(TM) 780M Graphics': 'rdna', 'AMD Radeon RX 580': 'polaris', 'AMD Radeon(TM) RX Vega 10 Graphics': 'polaris', 'AMD Radeon(TM) Graphics': 'comum', 'AMD Radeon R9 380 Series': 'antiga', 'AMD Radeon HD 7700': 'antiga', 'AMD Radeon Pro W6600': null, 'NVIDIA GeForce RTX 4070': null };
  for (const [nome, linha] of Object.entries(linhas)) assert.equal(D.amdLine(nome), linha, nome);
  assert.deepEqual(D.amdDoPC([RX, PSP], {}), ['rdna', 'chipset']);
  assert.deepEqual(D.amdDoPC([{ ...RX, name: 'AMD Radeon(TM) Graphics' }, PSP], { mobile: true }), ['rdna', 'polaris'], 'chipset de notebook é do fabricante dele');
});

test('fabricantes: só pergunta a quem tem peça no PC, responde na hora e não perde a lista quando falha', async () => {
  let agora = 1e12; let falhar = false; const pedidos = [];
  const f = createFabricantes({ now: () => agora, fetchBytes: async (url, opcoes) => {
    pedidos.push(url); assert.ok(opcoes.domains.length && opcoes.maxBytes);
    if (falhar) throw new Error('offline');
    if (url === Intel.FEED) return ZIP;
    return Buffer.from(url === Amd.PAGINAS.rdna ? RDNA : CHIPSET);
  } });
  assert.deepEqual(f.lookup({ aparelhos: [RX], build: 26100 }), { pending: false, intel: null, amd: {} });
  const perguntar = () => f.lookup({ aparelhos: [WIFI, RX], build: 26100, linhasAmd: ['rdna', 'chipset'] });
  assert.equal(perguntar().pending, true);
  await f.settled();
  const r = perguntar();
  assert.deepEqual([r.pending, r.intel.drivers[0].version, r.amd.rdna.version, r.amd.chipset.version, pedidos.length], [false, '24.90.0.3', '26.12.1', '8.11.26.148', 3]);
  agora += 7 * 3600e3; falhar = true;
  perguntar(); await f.settled();
  assert.deepEqual([perguntar().intel.erro, perguntar().intel.drivers.length, perguntar().amd.rdna.version, pedidos.length], [true, 1, '26.12.1', 6]);
});

test('cartões Intel: o pacote dela entra com o arquivo conferido; em dia, ela confirma', () => {
  const modelo = doPC([WIFI, CABO], { fabricantes: daIntel([WIFI, CABO]), windowsUpdate: semNada });
  const wifi = cartao(modelo, 'rede-Intel(R) Wi-Fi');
  assert.deepEqual([wifi.state, wifi.latest.version, wifi.download.url, wifi.download.sha1, wifi.download.primary, wifi.download.silent], ['update', '24.90.0.3', 'https://downloadmirror.intel.com/1/WiFi.exe', 'ab'.repeat(20), true, 'detect']);
  assert.match(wifi.note, /lista oficial da Intel/);
  const cabo = cartao(modelo, 'rede-Intel(R) Ethernet');
  assert.deepEqual([cabo.state, cabo.download], ['ok', null]);
  assert.match(cabo.note, /confirma/);
});

test('cartões Intel: entre ela e o Windows Update, vale o mais novo; no notebook, o vídeo é do Windows Update', () => {
  const wu = (version, alvo) => ({ ...semNada, drivers: [{ id: '11111111-1111-2222-3333-444444444444', hwid: alvo.hwids[0], title: `Intel - ${version}`, version, date: '2026-12-20', cls: alvo.cls, url: 'https://catalog.s.download.windowsupdate.com/d/x.cab', falhas: [] }] });
  const rede = (v) => cartao(doPC([WIFI], { fabricantes: daIntel([WIFI]), windowsUpdate: wu(v, WIFI) }), 'rede-');
  assert.equal(rede('24.100.0.1').download.kind, 'cab');
  assert.equal(rede('24.10.0.1').download.kind, 'exe');
  const video = (board, windowsUpdate, item = UHD) => cartao(doPC([item], { board, fabricantes: daIntel([item]), windowsUpdate }), 'video-');
  assert.equal(video({}, semNada).state, 'update');
  assert.deepEqual([video({ mobile: true }, semNada).state, video({ mobile: true }, semNada).download.primary], ['ok', false]);
  assert.match(video({ mobile: true }, semNada).note, /fabricante do notebook/);
  assert.equal(video({ mobile: true }, wu('31.0.101.6000', UHD)).download.kind, 'cab');
  assert.equal(video({ mobile: true }, { pending: true, at: null, erro: null, drivers: [] }).state, 'checking');
});

test('cartão de vídeo Intel: sem resposta dela, o Windows Update sozinho não diz "em dia"', () => {
  const com = (intel) => cartao(doPC([UHD], { fabricantes: { pending: false, amd: {}, intel }, windowsUpdate: semNada }), 'video-').state;
  assert.equal(com({ pending: true, at: null, erro: false, drivers: [] }), 'checking');
  assert.equal(com({ pending: false, at: 5, erro: true, drivers: [] }), 'check');
  assert.equal(com({ pending: false, at: 5, erro: false, drivers: [] }), 'ok', 'a Intel respondeu, e não lança mais nada para ela');
});

test('cartão de vídeo AMD: compara o Adrenalin; sem ele, a data do driver, com folga', () => {
  const amd = { rdna: Amd.daPagina(RDNA, 'rdna'), polaris: Amd.daPagina(POLARIS, 'polaris') };
  const com = (extra, item = RX, resposta = amd) => cartao(doPC([item], { fabricantes: daAmd(resposta), windowsUpdate: semNada, ...extra }), 'video-');
  assert.deepEqual([com({ amd: '26.11.1' }).state, com({ amd: '26.12.1' }).state, com({ amd: '26.12.1' }).latest.version], ['update', 'ok', 'Adrenalin 26.12.1']);
  assert.deepEqual([com({ amd: '26.11.1' }).download.via, com({ amd: '26.11.1' }).download.bulk, com({ amd: '26.12.1' }).download.primary], ['amd-site', true, false]);
  assert.deepEqual([com({}).state, com({}, { ...RX, date: '2026-11-20' }).state], ['update', 'ok']);
  assert.equal(com({ amd: '26.10.1' }, { ...RX, name: 'AMD Radeon(TM) Graphics' }).state, 'ok', 'pode ser das duas linhas: vale a menor');
  assert.deepEqual([com({}, { ...RX, name: 'AMD Radeon R9 380 Series' }).state, com({}, { ...RX, name: 'AMD Radeon R9 380 Series' }).download], ['ended', null]);
  assert.equal(com({}, RX, { rdna: { pending: true, at: null, erro: false } }).state, 'checking');
  assert.equal(com({}, RX, { rdna: { pending: false, at: 5, erro: true } }).state, 'check');
  assert.equal(com({}, { ...RX, name: 'AMD Radeon Pro W6600' }).state, 'ok', 'a profissional fica com o Windows Update');
});

test('cartão do chipset AMD: compara o pacote instalado; sem ele, é opcional', () => {
  const amd = { chipset: Amd.daPagina(CHIPSET, 'chipset') };
  const com = (version, board) => cartao(doPC([PSP], { board, fabricantes: daAmd(amd), windowsUpdate: semNada, uninstall: version ? [{ name: 'AMD Chipset Software', version }] : [] }), 'placa-chipset');
  assert.deepEqual([com('7.10.20.742').state, com('7.10.20.742').installed.version, com('7.10.20.742').download.primary], ['update', '7.10.20.742', true]);
  assert.deepEqual([com('8.11.26.148').state, com('8.11.26.148').download.primary], ['ok', false]);
  assert.equal(com(null).state, 'ok');
  assert.match(com(null).note, /opcional/);
  assert.equal(com('7.10.20.742', { mobile: true }).download, null);
});

test('NVIDIA: o Studio quando a pessoa pede, com o Game Ready de reserva; profissionais têm linha própria', async () => {
  assert.match(nvidiaUrl('modern', { studio: true }), /upCRD=1/);
  assert.match(nvidiaUrl('legacy', { studio: true }), /upCRD=0/);
  assert.match(nvidiaUrl('pro', { notebook: true }), /psid=122&pfid=967/);
  const info = (Version, Name) => ({ Success: '1', IDS: [{ downloadInfo: { Version, Name, ReleaseDateTime: 'Tue Dec 01, 2026', DetailsURL: 'https://www.nvidia.com/x', DownloadURL: 'https://us.download.nvidia.com/x.exe', DownloadURLFileSize: '900 MB' } }] });
  const placa = peca('NVIDIA GeForce RTX 4070', 'DISPLAY', 'NVIDIA', 'PCI\\VEN_10DE&DEV_2786&SUBSYS_1', '32.0.15.6614');
  const rodar = async (studio, temStudio) => {
    const svc = createDrivers({ platform: 'win32', nvidiaStudio: () => studio, runPowerShellCode: async () => ({ stdout: JSON.stringify({ devices: [placa], os: { build: 26100 }, board: {} }) }),
      fetchJson: async (url) => { if (!/upCRD=1/.test(url)) return info('621.60', 'GeForce Game Ready Driver'); return temStudio ? info('621.47', 'NVIDIA Studio Driver') : { Success: '0' }; } });
    return (await svc.scan()).latest.nvidia.modern.version;
  };
  assert.deepEqual([await rodar(false, true), await rodar(true, true), await rodar(true, false)], ['621.60', '621.47', '621.60']);
  const quadro = { ...placa, name: 'NVIDIA Quadro P2000', version: '31.0.15.8200' };
  const oficial = { version: '582.99', date: '2026-11-01', name: 'NVIDIA RTX Driver', details: null, download: 'https://us.download.nvidia.com/x.exe', size: '700 MB' };
  const c = cartao(doPC([quadro], { nvidia: { 'pro-legacy': oficial }, windowsUpdate: semNada }), 'video-');
  assert.deepEqual([c.state, c.download.fileName], ['update', 'nvidia-582.99.exe']);
  assert.equal(cartao(doPC([{ ...placa, name: 'Tesla T4' }], { windowsUpdate: semNada }), 'video-').state, 'ok', 'placa de servidor fica com o Windows Update');
});

test('janela da AMD: uma página por vez, e a seguinte abre quando a anterior termina', () => {
  const janelas = []; const eventos = [];
  class Janela extends EventEmitter {
    constructor(opcoes) { super(); this.opcoes = opcoes; this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: () => {}, executeJavaScript: async () => null }); janelas.push(this); }
    isDestroyed() { return this.fim === true; } destroy() { this.fim = true; this.emit('closed'); } hide() {} show() {} focus() {} isVisible() { return false; }
    async loadURL(url) { this.url = url; }
  }
  const ses = Object.assign(new EventEmitter(), { setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {}, setDevicePermissionHandler: () => {} });
  const cancelar = {};
  const downloads = { external: (id) => ({ id, created: true }), setCancel: (id, fn) => { cancelar[id] = fn; }, failed: (id, code) => eventos.push(`${id}:${code}`), progress: () => {}, arrived: async (id) => { eventos.push(`${id}:chegou`); } };
  const amd = createJanelaAmd({ BrowserWindow: Janela, session: () => ses, downloads, guarda: { vigiar: async () => {}, largar: () => {} }, dir: () => require('node:os').tmpdir(), titulo: () => 'AMD', medidas: () => ({}), pai: () => null, abrirForaDoApp: () => {} });
  for (const id of ['video-rx', 'placa-chipset', 'video-outra']) amd.abrir(id, {}, null);
  assert.equal(janelas.length, 1);
  cancelar['video-outra'](); // desistiu antes da vez dela
  const item = Object.assign(new EventEmitter(), { getURL: () => 'https://drivers.amd.com/drivers/amd-software-adrenalin-edition-26.12.1-minimalsetup.exe', getFilename: () => 'amd-software-adrenalin-edition-26.12.1-minimalsetup.exe', setSavePath: () => {}, cancel: () => {}, isPaused: () => false });
  ses.emit('will-download', {}, item, janelas[0].webContents);
  item.emit('done', {}, 'completed');
  assert.deepEqual([janelas.length, janelas[0].fim, janelas[1].url, janelas[1].opcoes.show], [2, true, Amd.PAGINAS.chipset, false]);
  let recusado = false;
  ses.emit('will-download', {}, Object.assign(new EventEmitter(), { getURL: () => 'https://drivers.amd.com/drivers/amd_raid_software.exe', getFilename: () => 'amd_raid_software.exe', cancel: () => { recusado = true; } }), janelas[1].webContents);
  assert.equal(recusado, true, 'outro instalador da mesma página não passa');
  cancelar['placa-chipset']();
  assert.deepEqual([eventos, janelas.length, ses.listenerCount('will-download')], [['video-rx:chegou', 'placa-chipset:canceled'], 2, 0]);
});
