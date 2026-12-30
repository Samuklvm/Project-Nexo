/* Fatia 21.5c: a nota do Windows calculada antes de baixar, os complementos que vão juntos e nenhum cartão mandando a pessoa procurar. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { aceita, posicao, vence } = require('../electron/drivers/pnp-rank.cjs');
const { paraOCatalogo } = require('../electron/drivers/quem-falta.cjs');
const { driverInstallBody } = require('../electron/elevate.cjs');
const { engineWith, settle, sha256 } = require('./driver-download.comum.cjs');
const D = require('../src/drivers.js');

const PECA = { hwids: ['PCI\\VEN_10EC&DEV_8125&SUBSYS_87D71043&REV_05', 'PCI\\VEN_10EC&DEV_8125&SUBSYS_87D71043'], compat: ['PCI\\VEN_10EC&DEV_8125&REV_05', 'PCI\\VEN_10EC&DEV_8125'] };

test('nota do Windows: a posição do código na lista da peça, com os parecidos depois de todos os exatos', () => {
  assert.deepEqual([['pci\\ven_10ec&dev_8125&subsys_87d71043'], ['PCI\\VEN_10EC&DEV_8125'], ['PCI\\VEN_10EC&DEV_8125', PECA.hwids[0]], ['PCI\\VEN_1&DEV_2'], []].map((c) => posicao(c, PECA)), [1, 0x2001, 0, null, null]);
  assert.equal(posicao(['X'], {}), null);
});

test('nota do Windows: código mais exato ganha da data; no empate, data e depois versão', () => {
  const d = (p, date, version) => ({ posicao: p, date, version });
  assert.equal(vence(d(1, '2024-01-01', '1.0'), d(0x2001, '2026-01-01', '9.0')), true);
  assert.equal(vence(d(1, '2026-01-10', '1.0'), d(1, '2026-01-01', '9.0')), true);
  assert.equal(vence(d(1, '2026-01-01', '1.0.10.0'), d(1, '2026-01-02', '1.0.9.0')), true, 'um dia de diferença é a mesma data: vale a versão');
  assert.equal(vence(d(1, '2026-01-01', '1.0'), d(1, '2026-01-01', '1.0')), false);
});

test('nota do Windows: só troca se o Windows aceitaria e se não for voltar no tempo', () => {
  const novo = { posicao: 1, date: '2026-04-13', version: '3.0' };
  const de = (nota, version = '2.0', date = '2025-01-01') => aceita(novo, { nota, version, date });
  assert.equal(aceita(novo, null), true, 'peça sem driver');
  assert.deepEqual([de(0x00ff0001), de(0x00ff2001), de(0x00ff0000), de(0x80ff0000)], [true, true, false, true]);
  assert.deepEqual([de(0x00ff0001, '3.0'), de(0x00ff0001, '4.0', '2026-09-01'), de(0x00ff2001, '4.0', '2026-09-01')], [false, false, false]);
  assert.deepEqual([de(null), de(undefined, '2.0', '2026-09-01')], [true, false], 'sem a nota, vale a data');
});

/* ---- Os complementos: extensão e componentes da mesma peça, numa instalação só ---- */
const CAB = (nome) => `https://catalog.sf.dl.delivery.mp.microsoft.com/files/${nome}.cab`;
const planoCab = (extra) => ({ url: CAB('base'), domains: ['catalog.sf.dl.delivery.mp.microsoft.com'], fileName: 'base.cab', signers: ['Microsoft Corporation'], ...extra });
const JUNTOS = ['ext', 'comp'].map((n) => ({ url: CAB(n), fileName: `${n}.cab` }));
const rotas = () => Object.fromEntries(['base', 'ext', 'comp'].map((n) => [CAB(n), { chunks: [Buffer.from(`pacote ${n}`)] }]));

test('complementos: baixam antes, passam pelas mesmas conferências e chegam juntos à instalação', async () => {
  const pedidos = [];
  const { engine, calls } = engineWith({ routes: rotas(), signer: 'Microsoft Corporation', elevate: async (tarefa, args) => { pedidos.push(args); return { result: { ok: true, code: 0 } }; } });
  engine.start('rede', planoCab({ juntos: JUNTOS }));
  assert.equal((await settle(engine, 'rede')).phase, 'ready');
  assert.deepEqual(calls.map((c) => c.url), [CAB('ext'), CAB('comp'), CAB('base')]);
  assert.equal((await engine.install('rede', { restorePoint: false })).ok, true);
  assert.deepEqual(pedidos[0].juntos.map((j) => j.sha256), ['ext', 'comp'].map((n) => sha256(Buffer.from(`pacote ${n}`))));
  assert.match(pedidos[0].file, /base\.cab$/);
});

test('complementos: um que falha derruba o cartão, e um fora das regras nem começa', async () => {
  const semExt = rotas();
  delete semExt[CAB('ext')];
  const { engine } = engineWith({ routes: semExt, signer: 'Microsoft Corporation' });
  engine.start('rede', planoCab({ juntos: JUNTOS }));
  assert.equal((await settle(engine, 'rede')).phase, 'error');
  for (const [plano, erro] of [
    [planoCab({ juntos: [{ url: 'https://evil.example/x.cab', fileName: 'x.cab' }] }), /site oficial/],
    [planoCab({ juntos: [{ url: CAB('x'), fileName: 'x.exe' }] }), /inválido/],
    [planoCab({ juntos: [{ url: CAB('x'), fileName: '..\\x.cab' }] }), /inválido/],
    [planoCab({ juntos: [{ url: CAB('x'), fileName: 'base.cab' }] }), /inválido/],
    [planoCab({ juntos: JUNTOS, signers: ['HP Inc.'] }), /inválido/]
  ]) assert.throws(() => engine.start('outro', plano), erro);
});

test('complementos: o administrador confere a cópia de cada um antes de abrir, e a instalação é uma só', () => {
  const dir = 'C:\\Users\\a\\driver-downloads';
  const base = { dir, file: `${dir}\\base.cab`, kind: 'cab', signers: ['Microsoft Corporation'], sha256: 'a'.repeat(64) };
  const corpo = driverInstallBody({ ...base, juntos: [{ file: `${dir}\\ext.cab`, sha256: 'b'.repeat(64) }] });
  const [conferir, abrir, instalar] = ['-ne $j.h', 'expand.exe -F:* $c $d', '/add-driver'].map((trecho) => corpo.indexOf(trecho));
  assert.ok(conferir > 0 && conferir < abrir && abrir < instalar);
  assert.equal(corpo.split('/add-driver').length, 2);
  assert.doesNotMatch(driverInstallBody(base), /\$j\.h/);
  for (const juntos of [[{ file: 'C:\\fora\\ext.cab', sha256: 'b'.repeat(64) }], [{ file: `${dir}\\ext.exe`, sha256: 'b'.repeat(64) }], [{ file: `${dir}\\ext.cab`, sha256: 'nada' }]]) assert.throws(() => driverInstallBody({ ...base, juntos }));
});

/* ---- Um PC cheio: nenhum cartão pede para a pessoa conferir por conta própria ---- */
const CLASSES = ['NET', 'MEDIA', 'SYSTEM', 'HDC', 'BLUETOOTH'];
const FABRICANTES = ['Realtek', 'Intel', 'Advanced Micro Devices, Inc.', 'MediaTek', 'Marca Sem Site'];
const CHEIO = Array.from({ length: 50 }, (_, i) => {
  const codigo = `PCI\\VEN_${(0xa000 + (i % 5)).toString(16).toUpperCase()}&DEV_${(0x1000 + i).toString(16)}`;
  return { name: `Peça ${i}`, cls: CLASSES[i % 5], provider: FABRICANTES[(i * 3 + 1) % 5], maker: '', version: '1.2.3.4', date: '2023-05-11', ids: '', signed: true, nota: 0x00ff0001, hwids: [`${codigo}&SUBSYS_1`], compat: [codigo], partes: [] };
});
const PC = { devices: CHEIO, others: [], generic: 0, genericDevices: [], runtimes: { os: { build: 26100 }, board: {}, vc: {}, uninstall: [], desktop: [], missing: [] } };
const cartoes = (latest) => D.build({ ...PC, latest }, Date.now()).groups.flatMap((g) => g.items).filter((i) => i.name?.startsWith('Peça') || i.sourceName);
const DESLIGADO = { pending: false, at: null, erro: 'desligado', drivers: [] };

test('50 peças: com o Windows Update respondendo, nenhum cartão fica em "Confira"', () => {
  const lista = cartoes({ windowsUpdate: { pending: false, at: Date.now(), erro: null, drivers: [] } });
  assert.ok(lista.length >= 40);
  assert.deepEqual(lista.filter((i) => i.state === 'check').map((i) => i.name), []);
});

test('50 peças: com o Windows Update desligado, o Catálogo responde por todas, com o estado de cada uma', () => {
  const pedidos = paraOCatalogo({ ...PC, missing: [], latest: { windowsUpdate: DESLIGADO } });
  assert.equal(pedidos.length, 50);
  assert.deepEqual(pedidos[0].instalado, { nota: 0x00ff0001, version: '1.2.3.4', date: '2023-05-11' });
  const com = (estado, items = {}) => cartoes({ windowsUpdate: DESLIGADO, catalog: { pending: estado === 'perguntando', items, estados: Object.fromEntries(pedidos.map((p) => [p.key, estado])) } });
  const estados = (lista) => [...new Set(lista.map((i) => i.state))];
  assert.deepEqual(estados(com('conferido')), ['ok']);
  assert.deepEqual(estados(com('perguntando')), ['checking']);
  assert.deepEqual(estados(com('sem-codigo')), ['ok']);
  const achado = { id: '9f8e7d6c-aaaa-bbbb-cccc-ddddeeeeffff', title: 'Realtek - Net', version: '2.0.0.0', date: '2026-04-13', url: CAB('novo') };
  const cartao = com('conferido', { [pedidos[0].key]: achado }).find((i) => i.state === 'update');
  assert.deepEqual([cartao.latest.version, cartao.download.url, cartao.download.kind], ['2.0.0.0', CAB('novo'), 'cab']);
  assert.ok(com('falhou').every((i) => i.state === 'check'), 'sem resposta de ninguém, não se afirma que está em dia');
});

test('quem vai ao Catálogo: espera o Windows Update, e não pergunta o que ele ou o fabricante do PC já resolvem', () => {
  const orfa = { name: 'Dispositivo PCI', code: 28, ids: '10EC:8125', ...PECA };
  const pedir = (windowsUpdate, missing = [orfa]) => paraOCatalogo({ ...PC, missing, latest: { windowsUpdate } }).map((p) => p.key);
  assert.deepEqual(pedir({ pending: true, at: null, erro: null, drivers: [] }), []);
  const comOferta = (url) => ({ pending: false, at: 1, erro: null, drivers: [{ hwid: 'PCI\\VEN_10EC&DEV_8125', url }] });
  assert.deepEqual(pedir(comOferta(CAB('x'))), []);
  assert.deepEqual(pedir(comOferta(null)), ['Dispositivo PCI-10EC:8125'], 'oferta sem arquivo não serve');
  assert.deepEqual(pedir({ ...DESLIGADO, at: 1, erro: null }, [{ ...orfa, code: 22 }]), []);
});
