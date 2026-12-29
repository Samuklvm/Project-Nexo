'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const { netMtuBody } = require('../electron/elevate.cjs');
const { analyze } = require('../electron/net-doctor.cjs');
const { createMtu, criarEnvio, sondarPeloColetor, sondarPeloPing } = require('../electron/net/mtu-qos.cjs');

const DOIS = ['203.0.113.2', '203.0.113.3']; // endereços de exemplo (RFC 5737): NOSONAR
const RAPIDO = async () => ({ ok: true, ms: 40 });
const TRAVA = async (bytes) => ({ ok: bytes < 1000, ms: bytes < 1000 ? 40 : 5000 });
/** Um caminho que joga fora calado o que passa de `cabe`, e às vezes perde um pacote à toa. */
const caminho = (cabe, { avisa = false, perde = 0, mudo = '' } = {}) => {
  let n = 0;
  return async (ip, tamanhos) => tamanhos.map((tamanho) => {
    n += 1;
    if (ip === mudo || (perde && n % perde === 0)) return 'sumiu';
    if (tamanho <= (typeof cabe === 'number' ? cabe : cabe[ip])) return 'ok';
    return avisa ? 'grande' : 'sumiu';
  });
};
const medir = (sondar, enviar = TRAVA, mtu = 1500) => createMtu({ sondar, enviar }).medir(mtu, DOIS);

test('Acha o tamanho exato quando o caminho joga fora calado e o envio trava', async () => {
  for (const cabe of [1280, 1281, 1337, 1400, 1452, 1492, 1499]) assert.deepEqual(await medir(caminho(cabe)), { estado: 'buraco', mtu: 1500, cabe });
  assert.equal((await medir(caminho(1452, { perde: 7 }))).cabe, 1452, 'pacote perdido à toa não muda a conta');
});

test('Não acusa o que não é defeito', async () => {
  assert.equal((await medir(caminho(1500))).estado, 'certo');
  assert.equal((await medir(caminho(1492, { avisa: true }))).estado, 'avisa');
  assert.equal((await medir(caminho(1400), RAPIDO)).estado, 'so-ping', 'a rede só barra ping grande');
  assert.equal((await medir(caminho({ [DOIS[0]]: 1400, [DOIS[1]]: 1452 }))).estado, 'incerto', 'os dois precisam concordar');
  assert.equal((await medir(caminho(1400, { mudo: DOIS[1] }))).estado, 'incerto');
  assert.equal((await medir(caminho(500))).estado, 'incerto', 'ping bloqueado');
  assert.equal((await medir(caminho(1400), async () => ({ ok: false, ms: 5000 }))).estado, 'so-ping', 'sem internet nem para o envio pequeno, não dá para culpar o tamanho');
  assert.equal((await medir(async () => { throw new Error('sem coletor'); })).estado, 'incerto');
  for (const mtu of [null, 1280, 576, NaN]) assert.equal((await medir(caminho(1400), TRAVA, mtu)).estado, 'incerto');
});

test('Placa com pacote gigante: a procura não passa do que a internet usa', async () => {
  const vistos = [];
  await medir(async (ip, tamanhos) => { vistos.push(...tamanhos); return tamanhos.map(() => 'ok'); }, TRAVA, 9000);
  assert.equal(Math.max(...vistos), 1500);
});

test('O ping do Linux e o coletor do Windows falam a mesma língua', async () => {
  const pedidos = [];
  const sondar = sondarPeloPing(async (exe, args) => {
    pedidos.push(args);
    const dados = Number(args[args.indexOf('-s') + 1]);
    if (dados > 1472) return { code: 1, stdout: '', stderr: 'ping: local error: message too long, mtu=1500' };
    return { code: dados > 1424 ? 1 : 0, stdout: '' };
  }, () => '/usr/bin/ping');
  assert.deepEqual(await sondar(DOIS[0], [1400, 1500, 1501]), ['ok', 'sumiu', 'grande']);
  assert.ok(pedidos.every((args) => args.includes('do') && args.at(-1) === DOIS[0]));
  assert.deepEqual(await sondarPeloPing(null, () => null)(DOIS[0], [1400]), ['sumiu']);
  const coletor = [];
  assert.deepEqual(await sondarPeloColetor(async (args) => { coletor.push(...args); return '["ok","sumiu"]\r\n'; })(DOIS[0], [1400, 1500]), ['ok', 'sumiu']);
  assert.deepEqual(coletor, ['--ping-df', DOIS[0], '1400', '1500']);
});

test('O envio de verdade conta até o servidor receber tudo, e desiste do que trava', async () => {
  const recebidos = [];
  const servidor = http.createServer((pedido, resposta) => {
    if (pedido.url === '/trava') return;
    let n = 0;
    pedido.on('data', (parte) => { n += parte.length; });
    pedido.on('end', () => { recebidos.push(n); resposta.end('ok'); });
  });
  await new Promise((pronto) => { servidor.listen(0, '127.0.0.1', pronto); }); // NOSONAR: este PC
  const base = `http://127.0.0.1:${servidor.address().port}`; // NOSONAR: este PC
  try {
    assert.equal((await criarEnvio({ https: http, url: `${base}/` })(48 * 1024)).ok, true);
    assert.deepEqual(recebidos, [48 * 1024]);
    assert.equal((await criarEnvio({ https: http, url: `${base}/trava`, limiteMs: 80 })(200)).ok, false);
  } finally { servidor.closeAllConnections(); await new Promise((pronto) => { servidor.close(pronto); }); }
});

test('Diagnóstico: a correção só aparece no Windows, fora de VPN e de empresa', () => {
  const ver = (platform, info, estado = 'buraco') => {
    const r = analyze({ platform, info: { ifIndex: 7, gateway: '192.168.0.1', dnsV4: ['192.168.0.1'], ...info }, mtu: { estado, mtu: 1500, cabe: 1452 } });
    return { nivel: r.checks.find((c) => c.id === 'mtu')?.level, detalhe: r.checks.find((c) => c.id === 'mtu')?.detail, fix: r.fixes.find((f) => f.id === 'mtu-certo') };
  };
  const casa = ver('win32', {});
  assert.equal(casa.nivel, 'problema');
  assert.equal(casa.fix.mtu, 1452);
  assert.doesNotMatch(casa.detalhe, /roteador/);
  for (const [platform, info] of [['linux', {}], ['win32', { empresa: true }], ['win32', { virtual: true }], ['win32', { ifIndex: 0 }]]) {
    const semBotao = ver(platform, info);
    assert.equal(semBotao.fix, undefined);
    assert.match(semBotao.detalhe, /roteador/);
  }
  assert.ok(ver('win32', { staticV4: ['9.9.9.9'] }).fix, 'DNS escolhido pela pessoa não impede'); // NOSONAR: DNS público da Quad9
  for (const estado of ['certo', 'avisa', 'so-ping']) assert.equal(ver('win32', {}, estado).nivel, 'ok');
  assert.equal(ver('win32', {}, 'incerto').nivel, undefined, 'sem certeza, não diz nada');
});

test('A troca do tamanho confere os números e lê de volta', () => {
  assert.match(netMtuBody({ ifIndex: 7, mtu: 1452 }), /-InterfaceIndex 7 -AddressFamily IPv4 -NlMtuBytes 1452[\s\S]*NlMtu -eq 1452/);
  for (const ruim of [{ ifIndex: 0, mtu: 1452 }, { ifIndex: 7, mtu: 1279 }, { ifIndex: 7, mtu: 9217 }, { ifIndex: 7, mtu: '1452; calc' }, { ifIndex: 7 }]) assert.throws(() => netMtuBody(ruim));
});
