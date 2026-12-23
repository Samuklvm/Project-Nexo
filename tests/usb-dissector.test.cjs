/*
 * As portas USB (v0.11.20, fatia 20.1, item 8): o mapa no Windows e no Linux e o que a Análise profunda diz dele. A
 * leitura de uma porta em C# é conferida em tests/privilege-host.test.cjs; o coletor de verdade, em sensor-host/testes.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createUsbDissector, doColetor } = require('../electron/usb-dissector.cjs');
const { doIncidente } = require('../src/cortex/quadro.cjs');
const Deep = require('../src/deep-analysis.js');

const RAIZ = path.join(__dirname, '..');
const aparelho = (id, extra = {}) => ({ id, pai: null, controlador: 0, porta: id, nome: `Aparelho ${id}`, hub: false, classes: [], hz: 0, ...extra });

test('Windows: a linha do coletor vira o mapa, com tudo conferido e cortado', async () => {
  const linha = JSON.stringify({ controladores: 2, aparelhos: [
    aparelho(1, { hub: true, nome: 'Hub', classes: ['USB'] }),
    aparelho(2, { pai: 1, nome: `Mouse\n${'x'.repeat(100)}`, classes: ['HIDClass', 'Mouse', 'Keyboard', 'mouse'], hz: 8000 }),
    aparelho(3, { pai: 99, classes: ['DiskDrive', 'toString', '__proto__'], hz: 99999, porta: 0 }),
    { nome: 'sem id' }, null
  ] });
  const mapa = await createUsbDissector({ platform: 'win32', coletor: async () => linha }).ler();
  assert.equal(mapa.controladores, 2);
  assert.deepEqual(mapa.aparelhos.map((a) => [a.id, a.pai, a.hub, a.tipos, a.hz]), [[1, null, true, [], null], [2, 1, false, ['mouse', 'teclado'], 8000], [3, null, false, ['disco'], null]]);
  assert.match(mapa.aparelhos[1].nome, /^Mouse x+$/);
  assert.equal(mapa.aparelhos[1].nome.length, 60);
  for (const ruim of ['', 'null', '{}', '[]', '{"aparelhos":3}', 'não é json', undefined]) assert.equal(doColetor(ruim), null, String(ruim));
  assert.equal(await createUsbDissector({ platform: 'win32', coletor: async () => { throw new Error('caiu'); } }).ler(), null);
  assert.equal(await createUsbDissector({ platform: 'darwin' }).ler(), null);
});

/** Um /sys de mentira: { 'caminho/arquivo': conteúdo } a partir da pasta dos aparelhos. */
function sysFalso(arquivos, pecas) {
  const erro = async () => { throw new Error('ENOENT'); };
  const rel = (p) => p.replace(/^\/sys\/bus\/usb\/devices\/?/, '');
  return {
    readFile: async (p) => arquivos[rel(p)] ?? erro(),
    realpath: async (p) => pecas[rel(p)] ?? erro(),
    readdir: async (p) => {
      const dentro = rel(p) ? `${rel(p)}/` : '';
      const nomes = new Set([...Object.keys(arquivos), ...Object.keys(pecas)].filter((f) => f.startsWith(dentro)).map((f) => f.slice(dentro.length).split('/')[0]));
      return nomes.size ? [...nomes] : erro();
    }
  };
}

test('Linux: /sys vira o mesmo mapa; dois barramentos do mesmo controlador contam um', async () => {
  const canal = (parte, ep, tipo, intervalo) => ({ [`${parte}/${ep}/type`]: `${tipo}\n`, [`${parte}/${ep}/interval`]: `${intervalo}\n` });
  const sys = sysFalso({
    '1-2/bDeviceClass': '09\n', '1-2/product': 'Hub\n',
    '1-2.3/product': 'Mouse 8K\n', '1-2.3/bDeviceClass': '00\n', '1-2.3/serial': 'SEGREDO\n',
    '1-2.3:1.0/bInterfaceClass': '03\n', '1-2.3:1.0/bInterfaceProtocol': '02\n', ...canal('1-2.3:1.0', 'ep_81', 'Interrupt', '125us'), ...canal('1-2.3:1.0', 'ep_01', 'Interrupt', '1us'),
    '1-2.10/manufacturer': 'Marca\n', '1-2.10/bDeviceClass': '00\n', '1-2.10:1.0/bInterfaceClass': '03\n', '1-2.10:1.0/bInterfaceProtocol': '01\n', ...canal('1-2.10:1.0', 'ep_82', 'Interrupt', '1ms'),
    '3-1/product': 'Webcam\n', '3-1/bDeviceClass': 'ef\n', '3-1:1.0/bInterfaceClass': '0e\n', '3-1:1.1/bInterfaceClass': '01\n', ...canal('3-1:1.1', 'ep_83', 'Isoc', '125us')
  }, { usb1: '/sys/devices/pci0000:00/0000:00:14.0/usb1', usb2: '/sys/devices/pci0000:00/0000:00:14.0/usb2', usb3: '/sys/devices/pci0000:00/0000:05:00.0/usb3' });
  const mapa = await createUsbDissector({ platform: 'linux', fs: sys, path: path.posix }).ler();
  assert.equal(mapa.controladores, 2);
  const por = Object.fromEntries(mapa.aparelhos.map((a) => [a.nome, a]));
  assert.deepEqual([por['Mouse 8K'].pai, por['Mouse 8K'].tipos, por['Mouse 8K'].hz, por['Mouse 8K'].porta], [por.Hub.id, ['mouse'], 8000, 3]);
  assert.deepEqual([por.Marca.tipos, por.Marca.hz, por.Marca.porta], [['teclado'], 1000, 10]);
  assert.deepEqual([por.Webcam.controlador, por.Webcam.tipos, por.Webcam.hz], [1, ['camera', 'audio'], null]);
  assert.doesNotMatch(JSON.stringify(mapa), /SEGREDO/, 'número de série não é lido');
  assert.equal(await createUsbDissector({ platform: 'linux', fs: sysFalso({}, {}), path: path.posix }).ler(), null);
});

test('no Linux de verdade, se houver portas USB, o mapa tem a forma certa', { skip: process.platform !== 'linux' }, async () => {
  const mapa = await createUsbDissector({ platform: 'linux', fs: fs.promises, path }).ler();
  for (const a of mapa?.aparelhos ?? []) assert.ok(a.controlador < mapa.controladores);
});

const mapaCom = (controladores, ...aparelhos) => ({ controladores, aparelhos: aparelhos.map(([id, extra]) => ({ id, pai: null, controlador: 0, porta: id, nome: `A${id}`, hub: false, tipos: [], hz: null, ...extra })) });
const MOUSE = { nome: 'Mouse 8K', tipos: ['mouse', 'teclado'], hz: 8000 };
const achados = (usb, profile = {}) => Deep.buildFindings({ profile: { ...profile, usb } }).filter((f) => f.id.startsWith('usb-'));

test('Análise profunda: atrás de hub, dividindo com aparelho pesado, ou em boa porta', () => {
  const [hub] = achados(mapaCom(2, [1, { hub: true }], [2, { ...MOUSE, pai: 1 }], [3, { pai: 1, nome: 'Webcam', tipos: ['camera'] }]));
  assert.deepEqual([hub.id, hub.severity], ['usb-mouse-hub', 'media']);
  assert.match(hub.evidence.join(' '), /8\.000.*Webcam/);
  assert.equal(achados(mapaCom(1, [1, { hub: true }], [2, { ...MOUSE, pai: 1 }]))[0].severity, 'baixa', 'sozinho no hub incomoda menos');

  const camera = [3, { nome: 'Webcam', tipos: ['camera'] }];
  const [dividido] = achados(mapaCom(2, [2, MOUSE], camera, [4, { nome: 'Teclado', tipos: ['teclado'], hz: 1000, controlador: 1 }]));
  assert.equal(dividido.id, 'usb-mouse-dividido');
  assert.match(dividido.action.how, /perto de onde está ligado: Teclado/);
  assert.match(achados(mapaCom(2, [2, MOUSE], camera))[0].action.how, /outra porta USB/);
  assert.equal(achados(mapaCom(1, [2, MOUSE], camera))[0].id, 'usb-mouse-ok', 'com um controlador só não há para onde mudar');
  assert.equal(achados(mapaCom(2, [2, MOUSE], camera, [5, { tipos: ['disco'], controlador: 1 }]))[0].id, 'usb-mouse-ok', 'o outro grupo também está cheio');

  for (const nada of [null, {}, mapaCom(2, [2, { ...MOUSE, hz: 1000 }], camera), mapaCom(1, [2, { tipos: ['bluetooth'], hz: 8000 }])]) assert.deepEqual(achados(nada), []);
  assert.deepEqual(achados(mapaCom(1, [2, MOUSE]), { virtual: true }), [], 'numa máquina virtual a porta não é a do aparelho');
  for (const f of [hub, dividido]) assert.doesNotMatch([f.title, f.detail, ...f.evidence, f.action.how].join(' '), /cortex\.|undefined|\{/);
});

test('meio milissegundo na pilha USB é pista, não explicação', () => {
  const inc = { at: 1000, motivo: 'travadinha', quadroEm: 1000, quadroMs: 200 };
  const pulso = { perto: () => ({ cobre: 1, piorMs: 0.3 }) };
  assert.deepEqual(doIncidente(inc, { pulso, perto: [{ tipo: 'usb-lento', comum: false }] }).map((m) => m.tipo), ['so-do-jogo']);
  assert.doesNotMatch(fs.readFileSync(path.join(RAIZ, 'sensor-host', 'MapaUsb.cs'), 'utf8'), /iSerial|OpenProcess/);
});
