/*
 * A lista compartilhada de drivers (v0.11.21, fatia 21.5): o que sai deste PC, o que o servidor aceita e publica, e o que muda no
 * cartão. O caminho inteiro é testado junto: três PCs mandam, o cron compila, a lista passa pela conferência do app e volta.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const D = require('../src/drivers.js');
const { chipDe, createMalha, formato } = require('../electron/drivers/malha.cjs');
const { createCloud } = require('../electron/cloud.cjs');
const { createMsCatalog } = require('../electron/ms-catalog.cjs');
const Backup = require('../electron/driver-backup.cjs');
const { createD1 } = require('../server/test/d1-sqlite.cjs');

const DIA = 86400000;
const PLACA = 'NVIDIA GeForce RTX 4070';
const HWIDS = ['PCI\\VEN_10DE&DEV_2786&SUBSYS_40EE1458&REV_A1', 'PCI\\VEN_10DE&DEV_2786&SUBSYS_40EE1458'];
const CHIP = 'PCI\\VEN_10DE&DEV_2786';
const GUID = '0a1b2c3d-1111-2222-3333-444455556666';
let App; let Mesh;
test.before(async () => { App = await import('../server/src/app.js'); Mesh = await import('../server/src/routes/drivers-mesh.js'); });

/** Um PC: a malha dele, com a telemetria ligada e o relógio na mão. */
function pc({ enviar = async () => {}, doc = null, paradas = [], telemetria = true } = {}) {
  const c = { t: Date.UTC(2026, 11, 30), estado: null, saiu: [], telemetria, paradas, doc };
  c.malha = createMalha({
    ler: () => c.estado, gravar: (v) => { c.estado = structuredClone(v); }, telemetria: async () => c.telemetria, doc: () => c.doc, videoParou: () => c.paradas, now: () => c.t,
    enviar: async (relatos) => { await enviar(relatos); c.saiu.push(...relatos); }
  });
  c.instalar = (versao = '621.14', extra = {}) => c.malha.instalou({ cartao: 'video-1', pecas: [HWIDS], versao, guid: null, video: true, ...extra });
  c.passar = (dias) => { c.t += dias * DIA; return c.malha.rodar(); };
  return c;
}

test('o que sai é só o modelo do chip: nem a marca do PC, nem o número de série', () => {
  assert.equal(chipDe(HWIDS), CHIP);
  assert.equal(chipDe(['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_1458A194&REV_1005']), 'HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897');
  assert.equal(chipDe(['ACPI\\VEN_ELAN&DEV_0001']), 'ACPI\\ELAN0001');
  for (const ruim of [['USBSTOR\\DiskSamsung_T7_S6XNNS0T123456'], ['ROOT\\X'], [], null, ['USB\\VID_0BDA&PID_8771&SERIAL_0123456789']]) assert.equal(chipDe(ruim), null, JSON.stringify(ruim));
});

test('uma semana sem problema vira "bom", e sai uma vez só', async () => {
  const c = pc();
  await c.instalar('621.14', { guid: GUID });
  assert.equal(await c.passar(6), 0);
  assert.equal(await c.passar(1), 1);
  assert.equal(await c.passar(1), 0);
  assert.deepEqual(c.saiu, [{ peca: CHIP, versao: '621.14', resultado: 'bom', guid: GUID }]);
  await c.malha.deuErrado({ cartao: 'video-1', como: 'voltou', versao: '621.14' });
  await c.passar(0);
  assert.deepEqual(c.saiu.map((r) => r.resultado), ['bom', 'voltou'], 'voltou depois de um mês: o resultado muda');
});

test('o driver de vídeo que parou de responder conta, a não ser que já parasse antes de trocar', async () => {
  const c = pc();
  await c.instalar();
  c.paradas = [c.t + DIA];
  assert.equal(await c.passar(2), 1);
  assert.equal(c.saiu[0].resultado, 'travou');
  const velho = pc();
  velho.paradas = [velho.t - DIA, velho.t + DIA];
  await velho.instalar();
  await velho.passar(7);
  assert.equal(velho.saiu[0].resultado, 'bom');
  const cego = pc({ paradas: null });
  await cego.instalar();
  assert.equal(await cego.passar(10), 0, 'sem a leitura dos eventos, não diz que deu certo');
});

test('trocou de versão antes de uma semana: a primeira não conta; peça que não ligou vale a última instalada', async () => {
  const c = pc();
  await c.instalar('610.10');
  await c.passar(2);
  await c.instalar('621.14');
  await c.malha.deuErrado({ cartao: 'video-1', como: 'parou' });
  await c.passar(0);
  assert.deepEqual(c.saiu.map((r) => [r.versao, r.resultado]), [['621.14', 'parou']]);
  await c.malha.deuErrado({ cartao: 'outro', como: 'parou' });
  assert.equal(await c.passar(0), 0, 'sem saber qual versão, não inventa');
});

test('telemetria desligada: não anota, não manda, e desligar apaga o que esperava', async () => {
  const c = pc({ telemetria: false });
  await c.instalar();
  await c.malha.deuErrado({ cartao: 'video-1', como: 'voltou', versao: '621.14', pecas: [HWIDS] });
  assert.equal(c.estado, null);
  c.telemetria = true;
  await c.instalar();
  c.telemetria = false;
  await c.passar(8);
  assert.deepEqual([c.estado, c.saiu], [[], []]);
});

test('envio que falha fica para a próxima; problema que chega no meio do envio não se perde', async () => {
  let falhar = true;
  const c = pc({ enviar: async () => { if (falhar) throw new Error('sem rede'); await c.malha.deuErrado({ cartao: 'video-1', como: 'voltou', versao: '621.14' }); } });
  await c.instalar();
  await assert.rejects(c.passar(8));
  falhar = false;
  assert.equal(await c.passar(0), 1);
  assert.equal(await c.passar(0), 1);
  assert.deepEqual(c.saiu.map((r) => r.resultado), ['bom', 'voltou']);
});

test('a conta: poucos PCs ou uma fatia pequena não acusam ninguém', () => {
  const casos = [[2, 2, false], [3, 3, true], [3, 10, true], [3, 40, false], [10, 100, true], [10, 400, false], [0, 50, false], [5, 4, false]];
  for (const [ruins, pcs, esperado] of casos) assert.equal(Mesh.ruim(ruins, pcs), esperado, `${ruins} de ${pcs}`);
});

function servidor() {
  const s = { t: Date.UTC(2026, 11, 30, 12), env: { DB: createD1(), SESSION_SECRET: 's'.repeat(48), DATA_KEY: 'd'.repeat(48) } };
  const app = App.createApp({ now: () => s.t, fetchImpl: async () => { throw new TypeError('sem rede'); } });
  s.pedir = (rota, { body, ip = '1.1.1.1' } = {}) => app.fetch(new Request(`https://api.exemplo${rota}`, { method: body ? 'POST' : 'GET', headers: { 'cf-connecting-ip': ip, 'content-type': 'application/json' }, ...(body ? { body } : {}) }), s.env, { waitUntil() {} });
  s.mandar = async (voter, relatos, ip = voter) => (await s.pedir('/v1/drivers-mesh', { ip, body: JSON.stringify({ voter, relatos }) })).status;
  s.lista = async () => (await s.pedir('/v1/cdn/drivers.json')).json();
  s.cron = () => app.scheduled({ cron: '17 6 * * *' }, s.env);
  return s;
}
const relato = (extra = {}) => ({ peca: CHIP, versao: '621.14', resultado: 'bom', guid: null, ...extra });

test('servidor: só aceita o formato exato, e no máximo dois envios por dia de cada endereço', async () => {
  const s = servidor();
  const ruins = [{ peca: 'PCI\\VEN_10DE&DEV_2786&SUBSYS_40EE1458' }, { peca: 'USB\\VID_0BDA&PID_8771&SERIAL_123456789' }, { versao: '<b>1</b>' }, { versao: 'x' }, { resultado: 'ótimo' }, { guid: 'https://evil.example/x.cab' }];
  for (const [i, extra] of ruins.entries()) assert.equal(await s.mandar(`pc-ruim-${i}`, [relato(extra)]), 400, JSON.stringify(extra));
  assert.equal(await s.mandar('curto', [relato()]), 400);
  assert.equal(await s.mandar('pc-vazio-0', []), 400);
  assert.equal(await s.mandar('pc-muitos-0', Array.from({ length: 21 }, () => relato())), 400);
  assert.deepEqual([await s.mandar('pc-aaaaaa', [relato()], 'x'), await s.mandar('pc-bbbbbb', [relato()], 'x'), await s.mandar('pc-cccccc', [relato()], 'x')], [200, 200, 429]);
  s.t += DIA;
  assert.equal(await s.mandar('pc-cccccc', [relato()], 'x'), 200);
  const linhas = s.env.DB.raw.prepare('SELECT voter FROM driver_mesh').all();
  assert.ok(linhas.length === 3 && linhas.every((l) => /^v:[0-9a-f]{24}$/.test(l.voter)), 'o código do PC nunca fica como veio');
});

test('servidor: cada PC conta uma vez, a lista sai uma vez por dia e o que é velho some', async () => {
  const s = servidor();
  assert.deepEqual(await s.lista(), { v: 1, ruins: [], catalogo: [] });
  await s.mandar('pc-repetido', [relato({ resultado: 'voltou' })]);
  await s.mandar('pc-repetido', [relato({ resultado: 'voltou' })]);
  await s.mandar('pc-segundo', [relato({ resultado: 'tela' })]);
  await s.cron();
  assert.deepEqual((await s.lista()).ruins, [], 'dois PCs só');
  await s.mandar('pc-terceiro', [relato({ resultado: 'travou' })]);
  assert.deepEqual((await s.lista()).ruins, [], 'ainda a lista de antes');
  await s.cron();
  assert.deepEqual((await s.lista()).ruins, [{ peca: CHIP, versao: '621.14', pcs: 3, ruins: 3 }]);
  s.t += 181 * DIA;
  await s.cron(); // a limpeza vem depois da lista
  await s.cron();
  assert.deepEqual((await s.lista()).ruins, []);
});

test('de ponta a ponta: três PCs voltam da versão, e o quarto PC é avisado antes de instalar', async () => {
  const s = servidor();
  for (const n of [1, 2, 3]) {
    const fsFalso = { readFile: async () => { throw new Error('ENOENT'); }, mkdir: async () => {}, writeFile: async () => {}, rename: async () => {}, rm: async () => {} };
    const cloud = createCloud({ fs: fsFalso, path, dir: 'x', serverUrl: 'https://api.exemplo', version: '0.11.21', fetchImpl: (url, init) => s.pedir(new URL(url).pathname, { ip: `10.0.0.${n}`, body: init.body }) });
    const c = pc({ enviar: (relatos) => cloud.driversMesh(relatos) });
    await c.instalar();
    await c.instalar('6.0.1.2', { cartao: 'som', video: false, guid: GUID, pecas: [['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&REV_1005']] });
    await c.malha.deuErrado({ cartao: 'video-1', como: 'voltou', versao: '621.14' });
    await c.passar(8);
    assert.equal(c.saiu.length, 2);
  }
  await s.cron();
  const doc = await s.lista();
  assert.ok(formato(doc));
  assert.deepEqual(doc, { v: 1, ruins: [{ peca: CHIP, versao: '621.14', pcs: 3, ruins: 3 }], catalogo: [{ peca: 'HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897', guids: [GUID] }] });
  const quarto = pc({ doc });
  assert.deepEqual(quarto.malha.dicas(['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_10280ABC']), [GUID]);
  const problemas = quarto.malha.problemas([{ name: PLACA, hwids: HWIDS }, { name: 'Outra', hwids: ['PCI\\VEN_8086&DEV_272B'] }]);
  assert.deepEqual(problemas, { [PLACA]: [{ versao: '621.14', pcs: 3, ruins: 3 }] });
  const { modelo, placa } = cartoes({ problemas });
  assert.deepEqual([placa.state, placa.download.primary, D.needsAttention(placa), D.updatePlan(modelo).includes(placa.id)], ['alerta', false, false, false]);
  assert.match(placa.note, /621\.14 deu problema em 3 de 3 PCs/);
  assert.match(D.STATES.alerta, /outros PCs/);
});

function cartoes(extra) {
  const NOW = Date.parse('2026-12-29T12:00:00Z');
  const modelo = D.build({
    platform: 'win32', at: NOW, others: [], genericDevices: [], generic: 0, runtimes: { os: { build: 26200 }, board: {}, missing: [] },
    devices: [{ name: PLACA, cls: 'DISPLAY', provider: 'NVIDIA', version: '32.0.15.6614', date: '2025-10-30', ids: '10DE:2786' }],
    latest: { nvidia: { modern: { version: '621.14', date: '2026-11-04', download: 'https://us.download.nvidia.com/Windows/621.14/621.14-desktop-win10-win11-64bit-international-dch-whql.exe', details: 'https://www.nvidia.com/en-us/drivers/details/1/' } } }, ...extra
  }, NOW);
  return { modelo, placa: modelo.groups.flatMap((g) => g.items).find((i) => i.id === `video-${PLACA}`) };
}

test('cartão: problema em outra versão não muda nada, e a volta da própria pessoa fala mais alto', () => {
  const problemas = { [PLACA]: [{ versao: '621.14', pcs: 30, ruins: 6 }] };
  assert.equal(cartoes({ problemas: { [PLACA]: [{ versao: '600.00', pcs: 30, ruins: 6 }] } }).placa.state, 'update');
  assert.equal(cartoes({ problemas, segurados: { [`video-${PLACA}`]: '621.14' } }).placa.state, 'held');
});

test('lista fora do formato é recusada inteira', () => {
  const boa = { v: 1, ruins: [{ peca: CHIP, versao: '1.0', pcs: 9, ruins: 4 }], catalogo: [{ peca: CHIP, guids: [GUID] }] };
  assert.ok(formato(boa));
  for (const ruim of [null, {}, { ...boa, v: 2 }, { ...boa, ruins: [{ ...boa.ruins[0], ruins: 10 }] }, { ...boa, ruins: [{ ...boa.ruins[0], versao: '<img>' }] }, { ...boa, catalogo: [{ peca: CHIP, guids: ['https://evil.example'] }] }]) assert.equal(Boolean(formato(ruim)), false, JSON.stringify(ruim));
});

test('catálogo: as dicas só entram quando a busca não responde, e a página da Microsoft é que decide', async () => {
  const pagina = (ids) => `<div id="archDiv">AMD64</div><span id="ScopedViewHandler_version">9.0.0.1</span><span id="ScopedViewHandler_versionDate">12/1/2026</span><span id="ScopedViewHandler_driverClass">Display</span><div id="driverhwIDs">${ids.map((id) => `<div>${id.replaceAll('&', '&amp;')}</div>`).join('')}</div>`;
  const perguntar = async ({ busca, ids = [CHIP] }) => {
    const pedidos = [];
    const cat = createMsCatalog({ dicas: () => [GUID], fetchText: async (url) => {
      pedidos.push(/Search|Scoped|Dialog/.exec(url)[0]);
      if (url.includes('Search.aspx')) return busca();
      if (url.includes('ScopedViewInline')) return pagina(ids);
      return "downloadInformation[0].files[0].url = 'https://catalog.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/a/x.cab';";
    } });
    const peca = [{ key: 'k', hwids: HWIDS, instalado: null }];
    cat.lookup(peca, {});
    await cat.settled();
    const { items, estados } = cat.lookup(peca, {});
    return { achado: items.k?.id ?? null, estado: estados.k, pedidos };
  };
  const semRede = () => { throw new Error('mudou'); };
  assert.deepEqual(await perguntar({ busca: semRede }), { achado: GUID, estado: 'conferido', pedidos: ['Search', 'Scoped', 'Dialog'] });
  assert.equal((await perguntar({ busca: () => '<html>página nova</html>' })).achado, GUID);
  const deOutra = await perguntar({ busca: semRede, ids: ['PCI\\VEN_10DE&DEV_0001'] });
  assert.deepEqual([deOutra.achado, deOutra.estado], [null, 'falhou'], 'a dica não serve nesta peça: continua sem resposta');
});

test('ligação no app: a volta pedida na página de Drivers vira um relato, e a lista chega à leitura', async () => {
  const Module = require('node:module');
  const fs = require('node:fs');
  const os = require('node:os');
  const pasta = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-malha-')));
  const estado = new Map(); const canais = {}; const enviados = [];
  const nx = {
    errorLog: { record() {} }, registerIpcHandler: (nome, fn) => { canais[nome] = fn; }, sendToWindow() {}, withTimeout: () => undefined, abrirExterno: async () => {}, notifyOnce() {}, settings: {},
    runPowerShellCode: async () => ({ code: 1, stdout: '' }), coletor: 'coletor', elevate: async () => ({ result: { ok: true, restart: false } }), cortex: { observeEvent() {} }, guarda: { jogo: () => false }, portao: {},
    runCode: async () => ({ stdout: JSON.stringify([{ nome: 'Placa', classe: 'Display', provedor: 'NVIDIA', fabricante: 'NVIDIA', versao: '32.0.15.6614', data: '2025-10-30', inf: 'oem1.inf', problema: 0, ids: HWIDS, compativeis: [], extensoes: [], pai: null }]) }),
    abrirEstado: () => ({ load: (chave) => (estado.has(chave) ? { value: estado.get(chave) } : null), save: (chave, valor) => estado.set(chave, valor) }),
    cdn: { guardada: () => ({ v: 1, ruins: [{ peca: CHIP, versao: '621.14', pcs: 5, ruins: 4 }], catalogo: [] }), ler: async () => null }, flags: { valor: () => true },
    withCloud: async () => ({ status: async () => ({ telemetry: true }), driversMesh: async (relatos) => { enviados.push(...relatos); } })
  };
  const nada = () => {};
  const original = Module._load;
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform');
  const relogios = [];
  const aqui = process.cwd();
  process.chdir(pasta); // fora do Windows, a pasta das cópias (com barra invertida) vira um caminho relativo
  const { setTimeout: esperar } = global;
  Module._load = (pedido, ...resto) => (pedido === 'electron' ? { app: { getPath: () => pasta, getVersion: () => '0.11.21', isPackaged: false }, BrowserWindow: nada, session: { fromPartition: nada }, shell: {}, net: {}, screen: {} } : original(pedido, ...resto));
  Object.defineProperty(process, 'platform', { value: 'win32' });
  global.setTimeout = (fn, ms, ...resto) => { if (ms >= 30000) { relogios.push({ fn, ms }); return { unref: nada }; } return esperar(fn, ms, ...resto); };
  try {
    delete require.cache[require.resolve('../electron/ipc/drivers.cjs')];
    require('../electron/ipc/drivers.cjs')(nx);
    const lido = await canais['drivers:scan'](null, { online: false });
    assert.deepEqual(lido.problemas, { Placa: [{ versao: '621.14', pcs: 5, ruins: 4 }] });
    const raiz = path.join(path.dirname(Backup.backupRootFor({ documents: pasta })), 'Drivers anteriores', '2026-12-29 10h00');
    fs.mkdirSync(raiz, { recursive: true });
    fs.writeFileSync(path.join(raiz, Backup.META), JSON.stringify({ at: 1, cartao: 'video-Placa', nova: '621.14', versoes: { Placa: '32.0.15.6614' } }));
    assert.equal((await canais['drivers:go-back'](null, '2026-12-29 10h00')).ok, true);
    await relogios.find((r) => r.ms === 6 * 60 * 1000).fn();
    await new Promise((ok) => { esperar(ok, 50); });
    assert.deepEqual(enviados, [{ peca: CHIP, versao: '621.14', resultado: 'voltou', guid: null }]);
    assert.equal(estado.get('drivers-segurados')['video-Placa'], '621.14');
  } finally {
    process.chdir(aqui);
    Module._load = original; global.setTimeout = esperar; Object.defineProperty(process, 'platform', plataforma);
    fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 });
  }
});
