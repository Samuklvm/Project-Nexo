/* 0.11.21, item 24: a placa de rede no Linux (a casca é a de verdade, com tc, ethtool e ping de mentira) e, no Windows, os ajustes que só entram com medição. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { execFile } = require('node:child_process');
const { pastaFalsa } = require('./helpers/mesa-falsa.cjs');
const { createAjustesRede, interpretarEspera, interpretarFila, interpretarRota, itemDaRede, valeAPena } = require('../electron/linux/ajustes-rede.cjs');
const { redeSegurou } = require('../electron/windows/rede-dpc.cjs');
const { linuxTool } = require('../electron/system-path.cjs');
const Actions = require('../electron/optimizer-actions.cjs');
const Opt = require('../src/optimizer.js');

const BOOT = '0f3f2c6e-1111-4222-8333-444455556666';
const ROTA = 'Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\nwlan0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0\nenp5s0\t00000000\t0100A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0\nenp5s0\t0000A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0\n';
const motivo = (qual) => (e) => (e.motivo || e.message) === qual;
const medida = (envio, at = Date.now()) => ({ at, parada: { ping: 10 }, download: { ping: 40, mbps: 300 }, envio: { ping: envio, mbps: 50 } });

test('leituras: a rota de menor custo, a dona da fila e a espera da placa', () => {
  assert.deepEqual(interpretarRota(ROTA), { placa: 'enp5s0', roteador: '192.168.0.1' });
  assert.equal(interpretarRota('Iface\n'), null);
  assert.equal(interpretarFila('qdisc mq 0: root \nqdisc fq_codel 0: parent :1 limit 10240p'), '0');
  assert.equal(interpretarFila('qdisc noqueue 0: root refcnt 2 \n'), '0');
  assert.equal(interpretarFila('qdisc cake 4e58: root refcnt 2 bandwidth 45Mbit'), '4e58');
  assert.equal(interpretarFila(''), null);
  assert.deepEqual(interpretarEspera('Coalesce parameters for x:\nAdaptive RX: on  TX: off\nrx-usecs: 3\n'), { ligado: true, us: 3 });
  assert.deepEqual(interpretarEspera('Adaptive RX: n/a  TX: n/a\nrx-usecs:\t0\n'), { ligado: false, us: 0 });
  assert.equal(interpretarEspera('rx-usecs: n/a\n'), null);
});

test('no Debian e no Ubuntu, o tc e o ethtool moram em /usr/sbin', () => {
  assert.equal(linuxTool('tc', (arquivo) => arquivo === '/usr/sbin/tc'), '/usr/sbin/tc');
  assert.equal(linuxTool('tc', () => false), null);
});

test('a espera da placa só sai com ganho de verdade, maior que a diferença entre medições iguais', () => {
  const e = (meio, pior = meio + 0.2) => ({ meio, pior });
  assert.equal(valeAPena([e(0.5), e(0.52)], [e(0.3), e(0.31)]), true);
  assert.equal(valeAPena([e(0.5), e(0.5)], [e(0.45), e(0.45)]), false, 'pouco');
  assert.equal(valeAPena([e(0.7), e(0.5)], [e(0.4), e(0.4)]), false, 'ruído');
  assert.equal(valeAPena([e(0.5), e(0.5)], [e(0.3, 2), e(0.3, 2)]), false, 'os piores pioraram');
});

/** As leituras sem senha usam os mesmos programas de mentira da casca, e /proc e /sys da pasta. */
function montar(t, { medir = async () => medida(14), ultima = medida(180), bateria = false } = {}) {
  const p = pastaFalsa();
  t.after(p.limpar);
  p.por('/proc/net/route', ROTA);
  p.por('/proc/sys/kernel/random/boot_id', `${BOOT}\n`);
  p.por('/sys/class/net/enp5s0/device/vendor', '0x8086');
  p.por('/sys/class/power_supply/hidpp_battery_0/type', 'Battery\n');
  p.por('/sys/class/power_supply/hidpp_battery_0/scope', 'Device\n');
  if (bateria) p.por('/sys/class/power_supply/BAT0/type', 'Battery\n');
  const sistema = { readFile: (f, c) => fs.promises.readFile(p.em(f), c), stat: (f) => fs.promises.stat(p.em(f)), readdir: (f) => fs.promises.readdir(p.em(f)) };
  const estado = { teste: ultima, guardado: null };
  const mesa = p.abrir();
  const rede = createAjustesRede({
    fs: sistema, mesa, medir, ultima: () => estado.teste, guardado: () => estado.guardado, guardar: (v) => { estado.guardado = v; }, sleep: async () => {},
    achar: (nome) => p.em(`/bin/${nome}`), run: (exe, args) => new Promise((pronto) => { execFile(exe, args, (erro, stdout) => pronto({ code: erro ? 1 : 0, stdout })); })
  });
  return { p, rede, mesa, estado };
}
const comPlaca = (nome, opcoes, corpo) => test(nome, { skip: process.platform !== 'linux' }, async (t) => corpo(montar(t, opcoes)));

comPlaca('fila: o ping melhorou, então fica depois de a mesa fechar, e desfazer devolve a do Linux', {}, async ({ p, rede, estado }) => {
  assert.equal((await rede.ver()).fila.estado, 'pode');
  const r = await rede.organizar();
  assert.deepEqual({ ficou: r.ficou, antes: r.antes, depois: r.depois, tipo: r.item.tipo, mbps: r.item.mbps }, { ficou: true, antes: 170, depois: 4, tipo: 'cake', mbps: 45 });
  assert.match(p.ler('/fila'), /cake 4e58: root refcnt 2 bandwidth 45000kbit/);
  assert.equal(itemDaRede(r.item), true);
  const { fila } = await rede.ver();
  assert.equal(fila.estado, 'ligada');
  assert.equal(fila.item.mbps, 45);
  assert.equal(await rede.desfazer(r.item), true);
  assert.equal(p.ler('/fila'), 'qdisc mq 0: root');
  assert.equal(estado.guardado.fila, null);
});

comPlaca('fila: sem melhora, ou com a medição falhando no meio, volta tudo', { medir: async () => medida(120) }, async ({ p, rede, estado }) => {
  assert.equal((await rede.organizar()).ficou, false);
  assert.equal(p.ler('/fila'), 'qdisc mq 0: root');
  assert.equal(estado.guardado, null);
  assert.equal(fs.existsSync(p.em('/run/nexo-mesa')), false);
});
comPlaca('fila: a segunda medição pegou a internet ainda cheia: a conta não vira melhora', { medir: async () => ({ parada: { ping: 160 }, envio: { ping: 165 } }) }, async ({ rede }) => {
  assert.equal((await rede.organizar()).ficou, false);
});
comPlaca('fila: a internet caiu na segunda medição', { medir: async () => { throw new Error('sem-resposta'); } }, async ({ p, rede }) => {
  await assert.rejects(rede.organizar(), /sem-resposta/);
  assert.equal(p.ler('/fila'), 'qdisc mq 0: root');
});

comPlaca('fila: sem o CAKE usa o fq_codel; sem nenhum dos dois, nada muda', {}, async ({ p, rede }) => {
  p.por('/sem-cake', '');
  const r = await rede.organizar();
  assert.equal(r.item.tipo, 'fq_codel');
  await rede.desfazer(r.item);
  p.por('/sem-fq', '');
  await assert.rejects(rede.organizar(), motivo('recusou'));
  assert.equal(p.ler('/fila'), 'qdisc mq 0: root');
});

comPlaca('fila: a de outro programa não é tocada, nem para pôr nem para tirar', {}, async ({ p, rede, mesa }) => {
  p.por('/fila', 'qdisc cake 8001: root refcnt 2 bandwidth 20Mbit\n');
  assert.deepEqual((await rede.ver()).fila, { estado: 'nao', porque: 'alguem' });
  await mesa.abrir();
  await assert.rejects(mesa.fila('enp5s0', 45000), motivo('alguem'));
  await mesa.filaSai('enp5s0');
  assert.match(p.ler('/fila'), /8001/);
  for (const [placa, kbit] of [['../enp5s0', 45000], ['wlan9', 45000], ['enp5s0;id', 45000], ['enp5s0', '9$x'], ['enp5s0', 5]]) await assert.rejects(mesa.fila(placa, kbit), motivo('fora'), placa);
  await mesa.fechar();
});

comPlaca('o Nexo cai com a fila e a espera mudadas: a casca devolve as duas', {}, async ({ p, mesa }) => {
  await mesa.abrir();
  await mesa.fila('enp5s0', 45000);
  assert.equal(await mesa.avisos('enp5s0', false, 0), 'off/0');
  p.filhos[0].stdin.destroy();
  await once(p.filhos[0], 'close');
  assert.equal(p.ler('/fila'), 'qdisc mq 0: root');
  assert.equal(p.ler('/espera'), 'on 3');
});

comPlaca('fila: só com um teste recente em que o envio derrubou o ping, e nunca em notebook', {}, async ({ p, rede, estado }) => {
  const porque = async () => (await rede.ver()).fila.porque;
  estado.teste = medida(180, Date.now() - 31 * 60000);
  assert.equal(await porque(), 'sem-teste');
  estado.teste = null;
  assert.equal(await porque(), 'sem-teste');
  estado.teste = medida(25);
  assert.equal(await porque(), 'boa');
  p.por('/sys/class/power_supply/BAT0/type', 'Battery\n');
  assert.equal(await porque(), 'notebook');
  await assert.rejects(rede.organizar(), /mudou/);
  assert.equal(p.filhos.length, 0, 'nem chega a pedir a senha');
});

const JEITO = '/proc/sys/net/ipv4/tcp_congestion_control';
comPlaca('envio: só onde a fila não cabe; o ping melhorou sem perder velocidade, então fica, e desfazer devolve', { bateria: true }, async ({ p, rede }) => {
  const visto = await rede.ver();
  assert.deepEqual([visto.fila.porque, visto.envio.estado], ['notebook', 'pode']);
  const r = await rede.enviar();
  assert.deepEqual({ ficou: r.ficou, antes: r.antes, depois: r.depois, item: r.item }, { ficou: true, antes: 170, depois: 4, item: { peca: 'envio', placa: 'enp5s0', antes: 'cubic', boot: BOOT } });
  assert.equal(p.ler(JEITO), 'bbr', 'continua depois de a mesa fechar');
  assert.equal(itemDaRede(r.item), true);
  assert.equal((await rede.ver()).envio.estado, 'ligada');
  await rede.desfazer(r.item);
  assert.equal(p.ler(JEITO), 'cubic');
  await rede.enviar();
  p.por(JEITO, 'htcp\n');
  await rede.desfazer(r.item);
  assert.equal(p.ler(JEITO), 'htcp', 'outra pessoa ou programa já trocou');
});
comPlaca('envio: mais lento, sem melhora ou com a internet caindo no meio, volta', { bateria: true, medir: async () => ({ parada: { ping: 10 }, envio: { ping: 14, mbps: 30 } }) }, async ({ p, rede, mesa }) => {
  assert.equal((await rede.enviar()).ficou, false, 'o ping caiu porque o envio caiu');
  assert.equal(p.ler(JEITO), 'cubic');
  await mesa.abrir();
  for (const mal of ['', 'a;id', '../x', 'B']) await assert.rejects(mesa.envio(mal), motivo('fora'), mal);
  await mesa.envio('bbr');
  p.filhos.at(-1).stdin.destroy();
  await once(p.filhos.at(-1), 'close');
  assert.equal(p.ler(JEITO), 'cubic', 'o Nexo caiu, e o jeito de antes voltou');
});
comPlaca('envio: com a fila à mão, sem o BBR ou já nele, não é oferecido', {}, async ({ p, rede, estado }) => {
  const porque = async () => (await rede.ver()).envio.porque;
  assert.equal(await porque(), 'fila');
  await assert.rejects(rede.enviar(), /mudou/);
  p.por('/sys/class/power_supply/BAT0/type', 'Battery\n');
  estado.teste = medida(25);
  assert.equal(await porque(), 'boa');
  fs.rmSync(p.em('/lib/modules/6.18.0-nexo/modules.dep'));
  assert.equal(await porque(), 'sem-bbr');
  p.por(JEITO, 'bbr\n');
  assert.equal(await porque(), 'ja');
});

comPlaca('avisos: mede com, sem, sem, com; ganhou, fica; desfazer devolve o valor de antes', {}, async ({ p, rede }) => {
  const r = await rede.responder();
  assert.equal(r.ficou, true);
  assert.deepEqual(r.item.antes, { ligado: true, us: 3 });
  assert.equal(p.ler('/espera'), 'off 0');
  assert.equal((await rede.ver()).avisos.estado, 'ligada');
  await rede.desfazer(r.item);
  assert.equal(p.ler('/espera'), 'on 3');
  assert.equal((await rede.ver()).avisos.estado, 'pode');
});

comPlaca('avisos: placa que não aceita, roteador mudo e Wi-Fi não mudam nada', {}, async ({ p, rede }) => {
  p.por('/placa-teimosa', '');
  await assert.rejects(rede.responder(), motivo('recusou'));
  fs.rmSync(p.em('/placa-teimosa'));
  p.por('/sem-roteador', '');
  await assert.rejects(rede.responder(), motivo('sem-resposta'));
  assert.equal(p.ler('/espera'), 'on 3');
  p.por('/sys/class/net/enp5s0/wireless/x', '');
  assert.deepEqual((await rede.ver()).avisos, { estado: 'nao', porque: 'sem-fio' });
});

comPlaca('o PC reiniciou desde então: desfazer não pede senha, porque já voltou', {}, async ({ p, rede, estado }) => {
  const r = await rede.organizar();
  p.por('/proc/sys/kernel/random/boot_id', '11111111-1111-4222-8333-444455556666\n');
  p.por('/fila', 'qdisc mq 0: root\n');
  assert.equal(await rede.desfazer(r.item), true);
  assert.equal(p.filhos.length, 1);
  assert.equal(estado.guardado.fila, null);
});

test('o que a tela devolve do Diário só passa no formato que o Nexo grava', () => {
  const bom = { peca: 'avisos', placa: 'enp5s0', antes: { ligado: true, us: 3 }, boot: BOOT };
  assert.equal(itemDaRede(bom), true);
  for (const mal of [null, {}, { ...bom, placa: 'a b' }, { ...bom, boot: 'x' }, { ...bom, antes: { ligado: true, us: '3' } }, { ...bom, peca: 'disco' }, { ...bom, peca: 'envio' }, { ...bom, peca: 'envio', antes: 'a b' }]) assert.equal(itemDaRede(mal), false);
});

test('Windows: um driver de rede em duas travadas de jogo é medição; uma vez, ou outro driver, não', () => {
  const caso = (driver, jogo = true) => ({ jogo, driver });
  assert.deepEqual(redeSegurou([caso('ndis.sys'), caso('nvlddmkm.sys'), caso('ndis.sys'), caso('rt68cx21x64.sys')]), { vezes: 3, quem: 'ndis.sys' });
  assert.equal(redeSegurou([caso('ndis.sys'), caso('nvlddmkm.sys')]), null);
  assert.equal(redeSegurou([caso('ndis.sys', false), caso('ndis.sys', false), { jogo: true }]), null);
  assert.equal(redeSegurou(null), null);
});

test('Windows: RSS e LSO só aparecem com a medição; o EEE aparece, mas só vem marcado com ela', () => {
  const nics = [{ guid: '{11111111-2222-3333-4444-555555555555}', name: 'Realtek PCIe 2.5GbE', media: 'ethernet', props: [{ keyword: '*EEE', value: '1', valid: ['0', '1'] }, { keyword: '*RSS', value: '0', valid: ['0', '1'] }, { keyword: '*LsoV2IPv4', value: '1', valid: ['0', '1'] }, { keyword: 'GigaLite', value: '1', valid: ['0', '1'] }] }];
  const de = (segurou) => Opt.buildPlan({ report: { profile: { platform: 'win32' }, findings: [] }, nics, nicTweaks: Actions.NIC_TWEAKS, redeSegurou: segurou }).steps.filter((s) => s.kind === 'nic').map((s) => [s.change.keyword, s.selected, s.why.includes('ndis.sys')]);
  assert.deepEqual(de(null), [['*EEE', false, false], ['GigaLite', true, false]]);
  assert.deepEqual(de({ vezes: 3, quem: 'ndis.sys' }), [['*EEE', true, true], ['GigaLite', true, false], ['*RSS', true, true], ['*LsoV2IPv4', true, true]]);
  assert.equal(Actions.validateChange({ id: 'c1', kind: 'nic', guid: nics[0].guid, keyword: '*RSS', value: '1' }).value, '1');
  assert.throws(() => Actions.validateChange({ id: 'c1', kind: 'nic', guid: nics[0].guid, keyword: '*RSS', value: '0' }));
});

test('fiação: a tela confirma antes, e a IA não usa os canais que mudam a rede', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const tela = ler('src/view-rede-linux.js');
  assert.ok(tela.indexOf('Nexo.confirm') < tela.indexOf('bridge.testLinuxNetwork('));
  assert.match(ler('electron/mcp/catalogo-canais.cjs'), /apaga: 'rede-linux:testar rede-linux:desfazer/);
  assert.match(ler('electron/ipc/rede-linux.cjs'), /labState\.running/);
});
