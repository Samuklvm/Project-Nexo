/* A leitura dos aparelhos e dos drivers pelo coletor (electron/drivers/pnp.cjs), no lugar do PowerShell (v0.11.21, item 52). */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPnp, daPagina, daVerificacao, semDriver } = require('../electron/drivers/pnp.cjs');
const { createDrivers } = require('../electron/drivers.cjs');
const { PS_HEAD } = require('../electron/deep-scan/scripts-windows.cjs');
const { harness } = require('./deep-analysis.comum.cjs');

const aparelho = (nome, classe, provedor, extra = {}) => ({ nome, classe, provedor, fabricante: provedor, versao: '1.2.3.4', data: '2026-01-05', inf: 'oem7.inf', rank: 0x00ff0000, problema: 0, barramento: 'PCI', ids: ['PCI\\VEN_10DE&DEV_2504&SUBSYS_1'], compativeis: [], extensoes: [], pai: null, ...extra });
const LISTA = [
  aparelho('Placa', 'Display', 'NVIDIA'), aparelho('Ponte da Microsoft', 'System', 'Microsoft'), aparelho('Chipset', 'System', 'INTEL'),
  aparelho('Mouse', 'Mouse', 'Logitech', { ids: ['HID\\VID_046D&PID_C08B&REV_1'], rank: 0x80ff0000 }), aparelho('Teclado', 'Keyboard', 'Microsoft', { rank: null }),
  aparelho('Efeitos de som', 'SoftwareComponent', 'Realtek', { ids: ['SWC\\VEN_10EC&AID_0001', 'SWC\\VEN_10EC'], pai: 2 }),
  aparelho('Processador', 'Processor', 'Microsoft'), aparelho('Fila', 'PrintQueue', 'Fulano'),
  aparelho('Controlador', '', null, { inf: null, versao: null, data: null, rank: null, problema: 28, ids: ['PCI\\VEN_ABCD&DEV_1242', 'b', 'c', 'd', 'e', 'f', 'g'] })
];
const nomes = (lista) => lista.map((d) => d.name);

test('drivers pelo coletor: cada aparelho no grupo de sempre', () => {
  const p = daPagina(LISTA);
  assert.deepEqual([nomes(p.devices), nomes(p.others), nomes(p.genericDevices), p.generic], [['Placa', 'Chipset'], ['Mouse'], ['Teclado'], 1]);
  assert.deepEqual(p.devices[0], { name: 'Placa', cls: 'DISPLAY', provider: 'NVIDIA', maker: 'NVIDIA', version: '1.2.3.4', date: '2026-01-05', ids: '10DE:2504', signed: true, hwids: ['PCI\\VEN_10DE&DEV_2504&SUBSYS_1'], compat: [], partes: [], nota: 0x00ff0000, inf: 'oem7.inf' });
  assert.deepEqual(p.devices[1].partes, ['SWC\\VEN_10EC&AID_0001'], 'os componentes que o driver da peça criou vão com ela');
  assert.deepEqual([p.others[0].ids, p.others[0].signed, p.genericDevices[0].signed], ['046D:C08B', false, null], 'sem a nota do Windows, não se afirma nada da assinatura');
  assert.deepEqual(nomes(daVerificacao(LISTA)), ['Placa', 'Chipset']);
  const [falta, ...mais] = semDriver(LISTA);
  assert.deepEqual([falta.name, falta.code, falta.ids, falta.hwids.length, mais.length], ['Controlador', 28, 'ABCD:1242', 6, 0]);
});

test('drivers pelo coletor: resposta estranha vira null, e dois pedidos juntos são uma leitura só', async () => {
  for (const ruim of ['', 'nada', '{}', '[]', '[null,3]', '[{"ids":"texto"}]']) assert.equal(await createPnp({ coletor: async () => ruim }).ler(), null, ruim);
  assert.equal(await createPnp({ coletor: async () => { throw new Error('ENOENT'); } }).ler(), null);
  let vezes = 0;
  const pnp = createPnp({ coletor: async () => { vezes += 1; return JSON.stringify(LISTA); } });
  const [a, b] = await Promise.all([pnp.ler(), pnp.ler()]);
  assert.equal(a, b);
  assert.equal(vezes, 1);
  await pnp.ler();
  assert.equal(vezes, 2, 'depois de terminar, lê de novo');
});

test('página de Drivers: usa o coletor e só volta ao PowerShell se ele não responder', async () => {
  const pagina = async (stdout) => {
    const pedidos = [];
    const svc = createDrivers({
      platform: 'win32', pnp: createPnp({ coletor: async () => stdout }), fetchJson: async () => { throw new Error('offline'); },
      runPowerShellCode: async (script) => { pedidos.push(script); return { stdout: script.includes('Win32_PnPSignedDriver') ? '{"devices":[],"others":[],"generic":9}' : '{"os":{"build":26100},"missing":[{"name":"Do PowerShell","code":10}]}' }; }
    });
    return { lido: await svc.scan({ online: false }), pedidos };
  };
  const novo = await pagina(JSON.stringify(LISTA));
  assert.equal(novo.pedidos.length, 1);
  assert.ok(!novo.pedidos[0].includes('Win32_PnP'), 'os aparelhos não são perguntados duas vezes');
  assert.deepEqual([nomes(novo.lido.devices), novo.lido.generic, nomes(novo.lido.runtimes.missing)], [['Placa', 'Chipset'], 1, ['Controlador']]);
  const antigo = await pagina('');
  assert.equal(antigo.pedidos.length, 2);
  assert.deepEqual([antigo.lido.generic, nomes(antigo.lido.runtimes.missing)], [9, ['Do PowerShell']]);
});

test('verificação completa: os drivers vêm do mesmo lugar, sem o PowerShell', async () => {
  const placa = aparelho('Rede Teste 9000', 'Net', 'Realtek', { data: '2019-05-02' });
  const { analysis } = harness({ overrides: () => ({ aparelhos: async () => [placa] }) });
  const relatorio = await analysis.run();
  assert.deepEqual(relatorio.tests.drivers.net.map((d) => [d.name, d.date]), [['Rede Teste 9000', '2019-05-02']]);
});

test('a data do driver não anda um dia para trás no fuso do Brasil', () => {
  // O Windows guarda a data à meia-noite de Londres: lida na hora do PC, 21/06/2006 (a marca dos drivers do Windows) virava 20/06.
  assert.match(PS_HEAD, /function DU.*ToUniversalTime\(\)/);
  for (const arquivo of ['deep-scan/scripts-windows.cjs', 'deep-scan/leitura.cjs', 'drivers/scripts.cjs']) {
    const texto = fs.readFileSync(path.join(__dirname, '..', 'electron', arquivo), 'utf8');
    assert.doesNotMatch(texto, /\(D \$\w*\.DriverDate\)/, arquivo);
    assert.match(texto, /\(DU \$\w*\.DriverDate\)/, arquivo);
  }
});
