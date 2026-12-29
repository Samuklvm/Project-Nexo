/* v0.11.21, A11: o DNS que não deixa a internet parar (electron/net/auto-dns.cjs, doh.cjs, electron/ipc/dns.cjs). */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createReservaDeDns, maisRapido, marcaDaRede, naoMexer, servidores } = require('../electron/net/auto-dns.cjs');
const { createDoh, pergunta } = require('../electron/net/doh.cjs');
const { analyze } = require('../electron/net-doctor.cjs');
const { netDnsBody } = require('../electron/elevate.cjs');
const { VERBOS } = require('../electron/broker/verbos.cjs');

const CASA = { ifIndex: 7, adapter: { name: 'Wi-Fi' }, gateway: '192.168.0.1', dnsV4: ['192.168.0.1'], staticV4: [], staticV6: [], empresa: false, virtual: false };

test('DNS: rede de empresa, VPN e servidor próprio não se tocam; o do roteador, sim', () => {
  assert.equal(naoMexer(CASA), '');
  assert.equal(naoMexer({ ...CASA, dnsV4: ['200.150.10.1'] }), ''); // o DNS da operadora
  assert.equal(naoMexer({ ...CASA, empresa: true }), 'empresa');
  assert.equal(naoMexer({ ...CASA, virtual: true }), 'vpn');
  for (const ip of ['10.0.0.5', '192.168.0.9', '172.20.1.1', '127.0.0.1', '100.100.100.100']) assert.equal(naoMexer({ ...CASA, dnsV4: [ip] }), 'proprio', ip);
  assert.equal(naoMexer({ ...CASA, dnsV4: ['192.168.0.1', '10.0.0.5'] }), 'proprio');
  assert.equal(naoMexer({ ...CASA, dnsV4: ['9.9.9.9'], staticV4: ['9.9.9.9'] }), 'escolhido');
});

test('DNS: dois provedores, o mais rápido primeiro, pelo caminho criptografado quando os dois respondem por ele', () => {
  assert.deepEqual(servidores('google'), ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888', '2606:4700:4700::1111']);
  assert.deepEqual(servidores('outro'), servidores('cloudflare'));
  const comum = { cloudflare: { medianMs: 10 }, google: { medianMs: 20 } };
  assert.deepEqual(maisRapido({ comum }), { id: 'cloudflare', ms: 10, doh: false });
  assert.deepEqual(maisRapido({ comum, doh: { cloudflare: { medianMs: 40 }, google: { medianMs: 30 } } }), { id: 'google', ms: 30, doh: true });
  assert.equal(maisRapido({ comum, doh: { cloudflare: { medianMs: null }, google: { medianMs: 30 } } }).id, 'cloudflare');
  assert.equal(maisRapido({}), null);
});

test('DNS criptografado: pergunta no formato da RFC, a primeira só abre a conexão, resposta estranha não conta', async () => {
  assert.equal(pergunta('a.bc').toString('hex'), '000001000001000000000000016102626300' + '00010001');
  const vistas = [];
  const respostas = (n) => (n === 2 ? Buffer.from('<html>') : Buffer.concat([Buffer.from([0, 0, 0x81, n % 2 ? 0x80 : 0x83]), Buffer.alloc(8)]));
  let relogio = 0;
  const https = { Agent: class { destroy() { vistas.push('fechou'); } }, get(url, opcoes, pronto) {
    const n = vistas.push(url) - 1;
    const pedido = new EventEmitter();
    setImmediate(() => { relogio += n ? 10 * n : 500; const r = Object.assign(new EventEmitter(), { statusCode: 200 }); pronto(r); r.emit('data', respostas(n)); r.emit('end'); });
    return pedido;
  } };
  const medir = createDoh({ https, randomBytes: () => Buffer.from('ab'), now: () => relogio });
  assert.deepEqual(await medir('https://dns.google/dns-query', ['a.com', 'b.com', 'c.com']), { medianMs: 30, failures: 1 });
  assert.equal(vistas.length, 6);
  assert.match(vistas[1], /^https:\/\/dns\.google\/dns-query\?dns=[\w-]+$/);
});

/** Uma casa de mentira: quais servidores respondem, e o que o Nexo fez com a placa. */
function casa({ vivos = ['192.168.0.1', '1.1.1.1', '8.8.8.8'], info = CASA, servico = true } = {}) {
  const c = { vivos: new Set(vivos), info, servico, quer: true, estado: null, feito: [], avisos: [], leituras: 0, ip: '192.168.0.20', nome: 'Wi-Fi' };
  const aplicar = (o) => { if (!c.servico) return false; c.feito.push(o); return true; };
  c.reserva = createReservaDeDns({
    quer: () => c.quer, servidoresAgora: () => c.info.dnsV4, lerRede: async () => { c.leituras += 1; return c.info; },
    responde: async (ip) => c.vivos.has(ip), trocar: async () => aplicar('publico'), voltar: async (antes) => aplicar(antes.dhcp ? 'da rede' : antes.servers.join()),
    placas: () => ({ [c.nome]: [{ family: 'IPv4', address: c.ip, netmask: '255.255.255.0', internal: false }] }),
    ler: () => c.estado, gravar: (e) => { c.estado = e; }, avisar: (o) => c.avisos.push(o), dormir: async () => {}
  });
  c.voltas = async (n) => { for (let i = 0; i < n; i += 1) await c.reserva.conferir(); };
  return c;
}

test('Reserva: o DNS da rede para, o público entra; quando ele volta, o Nexo devolve', async () => {
  const c = casa();
  await c.voltas(3);
  assert.deepEqual([c.feito, c.leituras], [[], 0]); // com tudo bem, nem lê a rede
  c.vivos.delete('192.168.0.1');
  await c.voltas(8);
  assert.deepEqual([c.feito, c.avisos], [['publico'], ['entrou']]);
  c.vivos.add('192.168.0.1');
  await c.voltas(5);
  assert.deepEqual([c.feito, c.avisos, c.estado], [['publico', 'da rede'], ['entrou', 'saiu'], null]);
});

test('Reserva: internet fora do ar não é culpa do DNS, e rede de empresa ou DNS escolhido ficam como estão', async () => {
  const semInternet = casa({ vivos: [] });
  await semInternet.voltas(3);
  assert.deepEqual([semInternet.feito, semInternet.leituras], [[], 0]);
  for (const muda of [{ empresa: true }, { virtual: true }, { gateway: '10.0.0.1' }, { staticV4: ['192.168.0.1'] }]) {
    const c = casa({ vivos: ['1.1.1.1'], info: { ...CASA, ...muda } });
    await c.voltas(4);
    assert.deepEqual([c.feito, c.avisos, c.leituras], [[], [], 1], JSON.stringify(muda)); // olha uma vez e não insiste
  }
});

test('Reserva: outra rede, ajuste desligado ou desinstalar devolvem; sem o serviço, só avisa', async () => {
  const mudou = casa({ vivos: ['1.1.1.1'] });
  await mudou.voltas(1);
  mudou.ip = null; // Wi-Fi desligado: ainda não dá para saber
  const placas = mudou.nome; mudou.nome = 'nenhuma';
  await mudou.voltas(6);
  assert.deepEqual(mudou.feito, ['publico']);
  Object.assign(mudou, { nome: placas, ip: '10.1.2.3' });
  await mudou.voltas(1);
  assert.deepEqual([mudou.feito, mudou.estado], [['publico', 'da rede'], null]);

  const desligou = casa({ vivos: ['1.1.1.1'] });
  await desligou.voltas(1);
  desligou.quer = false; desligou.servico = false;
  await desligou.voltas(1);
  assert.ok(desligou.estado); // o serviço não atendeu: tenta de novo na próxima volta
  desligou.servico = true;
  await desligou.voltas(1);
  assert.deepEqual([desligou.feito, desligou.estado], [['publico', 'da rede'], null]);

  const saindo = casa({ vivos: ['1.1.1.1'] });
  await saindo.voltas(1);
  assert.equal(await saindo.reserva.devolver(), true);
  assert.deepEqual(saindo.feito, ['publico', 'da rede']);

  const semServico = casa({ vivos: ['1.1.1.1'], servico: false });
  await semServico.voltas(5);
  assert.deepEqual([semServico.feito, semServico.avisos, semServico.estado], [[], ['parado'], null]);
});

test('A marca da rede não guarda o endereço, e muda só com a rede', () => {
  const placa = (address) => ({ 'Wi-Fi': [{ family: 'IPv4', address, netmask: '255.255.255.0', internal: false }] });
  const marca = marcaDaRede(placa('192.168.0.20'), 'Wi-Fi');
  assert.match(marca, /^[0-9a-f]{16}$/);
  assert.equal(marcaDaRede(placa('192.168.0.77'), 'Wi-Fi'), marca);
  assert.notEqual(marcaDaRede(placa('192.168.1.20'), 'Wi-Fi'), marca);
  assert.equal(marcaDaRede({}, 'Wi-Fi'), null);
});

test('Diagnóstico: DNS lento de empresa vira aviso sem botão; com a reserva em uso, há como voltar', () => {
  const lento = (info, mais = {}) => analyze({ platform: 'win32', info, dnsSystem: [{ server: info.dnsV4[0], medianMs: 400, failures: 0, tries: 6, freshMs: 900 }], dnsPublic: { cloudflare: { medianMs: 12, freshMs: 30 }, google: { medianMs: 20, freshMs: 40 } }, ...mais });
  const casaLenta = lento(CASA, { dnsDoh: { cloudflare: { medianMs: 50 }, google: { medianMs: 30 } } });
  assert.equal(casaLenta.fixes.find((f) => f.id === 'dns-publico').provider, 'google');
  const empresa = lento({ ...CASA, empresa: true });
  assert.ok(!empresa.fixes.some((f) => f.id === 'dns-publico'));
  assert.match(empresa.checks.find((c) => c.id === 'dns').detail, /empresa ou escola/);
  const comReserva = lento(CASA, { reserva: { at: Date.now() } });
  assert.ok(comReserva.fixes.some((f) => f.id === 'dns-rede'));
});

test('A troca pede criptografia só quando o DNS era o da rede', () => {
  assert.deepEqual(VERBOS['net-dns'].montar({ ifIndex: 7, servers: ['1.1.1.1'], doh: true }).args, { ifIndex: 7, servers: ['1.1.1.1'], doh: true });
  assert.equal(VERBOS['net-dns'].ler({ ok: true, doh: true }).doh, true);
  assert.match(netDnsBody({ ifIndex: 7, servers: ['1.1.1.1', '2606:4700:4700::1111'], doh: true }), /if \(\$true -and [\s\S]*foreach \(\$ip in @\('1\.1\.1\.1', '2606:4700:4700::1111'\)\)/);
  assert.match(netDnsBody({ ifIndex: 7, servers: ['1.1.1.1'] }), /if \(\$false -and /);
  assert.match(netDnsBody({ ifIndex: 7, reset: true }), /if \(\$true -and [\s\S]*foreach \(\$ip in @\(\)\)/);
});
