/* Fatia 21.4b: os drivers do Windows Update e a resposta de cada cartão (nenhum manda conferir no site). */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWindowsUpdate, doColetor, versaoDoTitulo } = require('../electron/drivers/windows-update.cjs');
const { createDrivers } = require('../electron/drivers.cjs');
const D = require('../src/drivers.js');

const ID = (n) => `${String(n).repeat(8)}-1111-2222-3333-444444444444`;
const CAB = (nome) => `https://catalog.s.download.windowsupdate.com/d/msdownload/update/driver/drvs/2026/10/${nome}.cab`;
const REDE = 'PCI\\VEN_10EC&DEV_8125&SUBSYS_87D71043&REV_05';
const cru = (n, extra) => ({ id: ID(n), titulo: 'Realtek - Net - 1125.21.903.2024', aparelho: 'pci\\ven_10ec&dev_8125&rev_05', data: '2026-09-03', provedor: 'Realtek', fabricante: 'Realtek', modelo: 'Realtek 2.5GbE', classe: 'Net', bytes: 1048576, falhas: [], ...extra });
const resposta = (drivers, extra) => JSON.stringify({ resultado: 2, erro: null, drivers, ...extra });
const peca = (name, cls, provider, hwids, extra) => ({ name, cls, provider, maker: provider, version: '10.50.511.2021', date: '2021-05-11', ids: '', signed: true, hwids, ...extra });
const PC = {
  devices: [
    peca('Realtek Gaming 2.5GbE Family Controller', 'NET', 'Realtek', [REDE], { ids: '10EC:8125' }),
    peca('Realtek(R) Audio', 'MEDIA', 'Realtek Semiconductor Corp.', ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897']),
    peca('Intel(R) Wi-Fi 6E AX211 160MHz', 'NET', 'Microsoft', ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086&REV_01'], { ids: '8086:51F1' }),
    peca('AMD Radeon RX 7800 XT', 'DISPLAY', 'Advanced Micro Devices, Inc.', ['PCI\\VEN_1002&DEV_747E&SUBSYS_1'], { ids: '1002:747E' })
  ],
  runtimes: { os: { build: 26100 }, board: {}, vc: {}, uninstall: [], desktop: [], missing: [{ name: 'Dispositivo PCI', code: 28, cls: '', ids: '8086:7AE8', hwids: ['PCI\\VEN_8086&DEV_7AE8&REV_11'] }] }
};
const montar = (windowsUpdate) => D.build({ ...PC, latest: { windowsUpdate } }, Date.now());
const cartao = (modelo, id) => modelo.groups.flatMap((g) => g.items).find((i) => i.id.startsWith(id));
const pronta = (...drivers) => ({ pending: false, at: Date.now(), erro: null, drivers: doColetor(resposta(drivers)).drivers.map((d) => ({ ...d, url: CAB(d.id) })) });

test('Windows Update: só aproveita o que entende, e firmware nunca entra', () => {
  const { drivers } = doColetor(resposta([cru(1), cru(2, { aparelho: 'UEFI\\RES_{6bd2efb9}' }), cru(3, { classe: 'Firmware' }), cru(4, { id: 'x' }), cru(5, { aparelho: null }), null]));
  assert.deepEqual(drivers.map((d) => d.id), [ID(1)]);
  assert.deepEqual([drivers[0].version, drivers[0].hwid, drivers[0].cls], ['1125.21.903.2024', 'PCI\\VEN_10EC&DEV_8125&REV_05', 'NET']);
  assert.deepEqual(['Intel - net - 23.60.1.2', 'Realtek Driver Update (6.0.1.2)', 'Sem número'].map(versaoDoTitulo), ['23.60.1.2', '6.0.1.2', null]);
  assert.equal(doColetor('lixo').erro, 'falhou');
  assert.equal(doColetor(resposta([], { resultado: 4, erro: '0x80070422' })).erro, 'desligado');
  assert.equal(doColetor(resposta([], { resultado: 4, erro: '0x8024402C' })).erro, 'falhou');
});

test('Windows Update: responde na hora, procura por trás, guarda e não insiste', async () => {
  let agora = 1e12; let buscas = 0; let guardado = null; let saida = resposta([cru(1)]);
  const criar = () => createWindowsUpdate({ coletor: async () => { buscas += 1; return saida; }, linkDe: async (id) => CAB(id), ler: () => guardado, gravar: (v) => { guardado = v; }, now: () => agora });
  const wu = criar();
  assert.deepEqual(wu.lookup(), { pending: true, at: null, erro: null, drivers: [] });
  wu.lookup();
  await wu.settled();
  assert.deepEqual([buscas, wu.lookup().pending, wu.lookup().drivers[0].url], [1, false, CAB(ID(1))]);
  agora += 5000;
  assert.equal(wu.lookup({ force: true }).pending, false, 'conferir de novo logo depois usa a mesma busca');
  const depois = criar(); // o app reabriu: a busca guardada vale
  assert.equal(depois.lookup().drivers.length, 1);
  agora += 7 * 3600e3;
  saida = 'lixo';
  assert.deepEqual([depois.lookup().pending, depois.lookup().drivers.length], [true, 1], 'enquanto pergunta, vale a última resposta');
  await depois.settled();
  assert.equal(depois.lookup().erro, 'falhou');
  assert.equal(guardado.drivers.length, 1, 'uma falha não apaga a última busca boa');
  assert.equal(buscas, 2);
});

test('página de Drivers: sem internet, o Windows Update nem é perguntado', async () => {
  const pedidos = [];
  const criar = () => createDrivers({ platform: 'win32', runPowerShellCode: async () => ({ stdout: '{"devices":[]}' }), fetchJson: async () => { throw new Error('offline'); }, windowsUpdate: { coletor: async () => { pedidos.push(1); return resposta([]); } } });
  assert.equal((await criar().scan({ online: false })).latest.windowsUpdate, undefined);
  assert.equal(pedidos.length, 0);
  const svc = criar();
  assert.equal((await svc.scan({ online: true })).latest.windowsUpdate.pending, true);
  await svc.oemSettled();
  assert.equal(pedidos.length, 1);
});

test('cartões: o que o Windows Update tem entra na peça certa, com o arquivo conferido da Microsoft', () => {
  const modelo = montar(pronta(cru(1), cru(2, { data: '2020-01-01' }), cru(3, { aparelho: PC.runtimes.missing[0].hwids[0], falhas: ['CVE-2026-1234'] }), cru(4, { aparelho: 'USB\\VID_1234&PID_5678', modelo: 'Leitor' })));
  const rede = cartao(modelo, 'rede-Realtek');
  assert.deepEqual([rede.state, rede.latest.version, rede.download.primary, rede.download.kind, rede.download.silent], ['update', '1125.21.903.2024', true, 'cab', null]);
  assert.deepEqual([rede.download.url, rede.download.signers], [CAB(ID(1)), ['Microsoft Corporation']]);
  const semDriver = cartao(modelo, 'pnp-Dispositivo PCI');
  assert.deepEqual([semDriver.state, semDriver.download.url], ['missing', CAB(ID(3))]);
  assert.match(semDriver.note, /CVE-2026-1234/);
  assert.equal(cartao(modelo, `wu-${ID(4)}`).name, 'Leitor', 'peça sem cartão ganha um');
  assert.equal(cartao(modelo, `wu-${ID(2)}`), undefined, 'o driver mais velho da mesma peça não aparece');
  assert.ok(D.updatePlan(modelo).includes(rede.id));
});

test('cartões: sem oferta, cada um diz como ficou', () => {
  const modelo = montar(pronta());
  assert.deepEqual([cartao(modelo, 'audio-').state, cartao(modelo, 'rede-Intel').state, cartao(modelo, 'video-AMD').state], ['ok', 'windows', 'check'], 'a AMD lança no site dela antes');
  assert.equal(modelo.summary.generic, 0);
  assert.equal(cartao(montar({ pending: true, at: null, erro: null, drivers: [] }), 'audio-').state, 'checking');
  assert.equal(cartao(montar({ pending: false, at: 1, erro: 'falhou', drivers: [] }), 'audio-').state, 'check');
  assert.equal(cartao(montar(undefined), 'rede-Intel').state, 'generic');
});

test('cartões: sem arquivo no Catálogo, quem instala é o Windows; complemento não toma o lugar do driver', () => {
  const wu = pronta(cru(1), cru(2, { classe: 'Extension', modelo: 'Painel' }));
  wu.drivers[0].url = 'https://exemplo.test/a.cab';
  const modelo = montar(wu);
  const rede = cartao(modelo, 'rede-Realtek');
  assert.deepEqual([rede.state, rede.download], ['update', null]);
  assert.match(rede.note, /instala este sozinho/);
  assert.equal(cartao(modelo, `wu-${ID(2)}`).state, 'update');
});

test('a mesma versão já instalada não vira atualização', () => {
  assert.equal(cartao(montar(pronta(cru(1, { titulo: 'Realtek - Net - 10.50.511.2021' }))), 'rede-Realtek').state, 'ok');
});

test('linha do Windows Update no topo', () => {
  assert.equal(D.windowsUpdateLine(null), '');
  assert.match(D.windowsUpdateLine({ pending: true }), /Perguntando/);
  assert.match(D.windowsUpdateLine({ erro: 'desligado' }), /desligado/);
  assert.match(D.windowsUpdateLine({ erro: 'falhou' }), /não respondeu/);
  assert.match(D.windowsUpdateLine({ at: Date.now() }), /conferido às \d/);
});

test('"Confira no site" não volta', () => {
  for (const ns of ['system', 'common']) {
    const textos = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'pt-BR', `${ns}.json`), 'utf8'));
    const achados = Object.entries(textos).filter(([chave, texto]) => /^(system\.)?drivers\./.test(chave) && /confira no site/i.test(texto));
    assert.deepEqual(achados, []);
  }
  assert.ok(!Object.values(D.STATES ?? {}).some((texto) => /site/i.test(texto)));
});
