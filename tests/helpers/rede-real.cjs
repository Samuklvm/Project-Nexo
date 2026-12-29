/*
 * A fila de envio e a espera da placa num Linux de verdade (.github/workflows/linux-helper.yml): a mesma casca e as mesmas
 * decisões do app, com o `sudo` no lugar do pedido de senha. A internet é de mentira, com três redes separadas:
 *
 *   nxpc (o PC) ── nxro (o modem: 20 Mbps e uma fila comprida, sem organização) ── nxin (o servidor)
 *
 *   node tests/helpers/rede-real.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { createAjustesRede } = require('../../electron/linux/ajustes-rede.cjs');
const { createMesa } = require('../../electron/linux/mesa.cjs');
const { linuxTool } = require('../../electron/system-path.cjs');

const SUDO = '/usr/bin/sudo';
const raiz = (texto) => execFileSync(SUDO, ['sh', '-c', texto], { encoding: 'utf8' });
const EM_PC = ['ip', 'netns', 'exec', 'nxpc'];
const noPc = (args) => execFileSync(SUDO, [...EM_PC, ...args], { encoding: 'utf8' });
const filhos = [];
const criarMesa = (dentro) => createMesa({ exe: (nome) => `/usr/bin/${nome}`, spawnFn: (_pkexec, args, o) => { const f = spawn(SUDO, [...dentro, ...args.slice(1)], o); filhos.push(f); return f; } });

const SERVIDOR = "require('net').createServer((s) => { s.on('error', () => {}); s.resume(); }).listen(9, '203.0.113.2', () => console.log('pronto'))";
const ENVIAR = "const b = Buffer.alloc(1 << 20); for (let i = 0; i < 4; i++) { const s = require('net').connect(9, '203.0.113.2'); s.on('error', () => {}); const mais = () => { while (s.write(b)); s.once('drain', mais); }; s.once('connect', mais); } setTimeout(() => process.exit(0), 6000)";

function montar() {
  raiz(`set -e
    for n in nxpc nxro nxin; do ip netns add $n; ip -n $n link set lo up; done
    ip link add pc0 netns nxpc type veth peer name ro0 netns nxro
    ip link add ro1 netns nxro type veth peer name in0 netns nxin
    ip -n nxpc addr add 198.51.100.2/24 dev pc0; ip -n nxro addr add 198.51.100.1/24 dev ro0
    ip -n nxro addr add 203.0.113.1/24 dev ro1; ip -n nxin addr add 203.0.113.2/24 dev in0
    ip -n nxpc link set pc0 up; ip -n nxro link set ro0 up; ip -n nxro link set ro1 up; ip -n nxin link set in0 up
    ip -n nxpc route add default via 198.51.100.1; ip -n nxin route add default via 203.0.113.1
    ip netns exec nxro sysctl -qw net.ipv4.ip_forward=1
    tc -n nxro qdisc add dev ro1 root tbf rate 20mbit burst 32k limit 1000000`);
}
const desmontar = () => raiz('for n in nxpc nxro nxin; do ip netns del $n 2>/dev/null; done; true');

/** A metade dos pings até o servidor, em ms. */
function ping() {
  const vezes = [...noPc(['ping', '-n', '-i', '0.1', '-c', '30', '-W', '3', '203.0.113.2']).matchAll(/time=([\d.]+)/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  return vezes[Math.floor(vezes.length / 2)];
}
/** Quanto já passou pelo modem, em bytes. */
const passou = () => Number(/Sent (\d+) bytes/.exec(raiz('tc -n nxro -s qdisc show dev ro1'))[1]);
async function medir() {
  const parada = ping();
  const enviando = spawn(SUDO, [...EM_PC, process.execPath, '-e', ENVIAR], { stdio: 'inherit' });
  const acabou = once(enviando, 'exit');
  await new Promise((pronto) => { setTimeout(pronto, 2000); });
  const [comeco, desde] = [passou(), Date.now()];
  const cheia = ping();
  const mbps = (passou() - comeco) * 8 / 1000 / (Date.now() - desde);
  await acabou;
  // O que ficou na fila do modem ainda leva um tempo para sair.
  await new Promise((pronto) => { setTimeout(pronto, 3000); });
  return { at: Date.now(), parada: { ping: parada }, envio: { ping: cheia, mbps } };
}

async function fila() {
  const servidor = spawn(SUDO, ['ip', 'netns', 'exec', 'nxin', process.execPath, '-e', SERVIDOR], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(servidor.stdout, 'data');
  let teste = await medir();
  console.log('antes:', JSON.stringify(teste));
  assert.ok(teste.envio.ping > teste.parada.ping + 100, 'a internet de mentira precisa ter o defeito');
  assert.ok(teste.envio.mbps > 15, 'o envio enche a internet');
  let guardado = null;
  let notebook = false;
  // A placa de mentira não tem "device", e as rotas são as da rede separada.
  const ler = (arquivo, ...r) => {
    if (arquivo.startsWith('/sys/class/power_supply/BAT0')) return Promise.resolve(arquivo.endsWith('type') ? 'Battery' : 'System');
    return /^\/proc\/(sys\/)?net\//.test(arquivo) ? Promise.resolve(noPc(['cat', arquivo])) : fs.promises.readFile(arquivo, ...r);
  };
  const rede = createAjustesRede({
    fs: { readFile: ler, readdir: async () => (notebook ? ['BAT0'] : []), stat: async (arquivo) => { if (!arquivo.endsWith('/device')) throw new Error('ENOENT'); } },
    run: async (exe, args) => { try { return { code: 0, stdout: noPc([exe, ...args]) }; } catch (erro) { return { code: erro.status, stdout: String(erro.stdout) }; } }, achar: linuxTool,
    mesa: criarMesa(EM_PC), medir: async () => { teste = await medir(); console.log('depois:', JSON.stringify(teste), noPc(['tc', 'qdisc', 'show', 'dev', 'pc0']).trim()); return teste; },
    ultima: () => teste, guardado: () => guardado, guardar: (v) => { guardado = v; }
  });
  const original = noPc(['tc', 'qdisc', 'show', 'dev', 'pc0']);
  const r = await rede.organizar();
  console.log(JSON.stringify(r));
  assert.equal(r.ficou, true, 'o ping com o envio cheio caiu');
  assert.ok(teste.parada.ping < 20, 'a internet de mentira ficou parada antes de medir');
  assert.equal(r.item.tipo, 'cake');
  assert.match(noPc(['tc', 'qdisc', 'show', 'dev', 'pc0']), /cake 4e58: root/);
  await rede.desfazer(r.item);
  assert.equal(noPc(['tc', 'qdisc', 'show', 'dev', 'pc0']), original);

  // O Nexo caindo no meio, e um sistema sem o CAKE: o mesmo limite, com o fq_codel.
  const mesa = criarMesa(EM_PC);
  await mesa.abrir();
  assert.equal(await mesa.fila('pc0', 18000), 'cake');
  filhos.at(-1).stdin.destroy();
  await once(filhos.at(-1), 'close');
  assert.equal(noPc(['tc', 'qdisc', 'show', 'dev', 'pc0']), original, 'o Nexo caiu, e a fila saiu sozinha');
  raiz(`${EM_PC.join(' ')} sh -c 'tc qdisc replace dev pc0 root handle 4e58: htb default 1 && tc class replace dev pc0 parent 4e58: classid 4e58:1 htb rate 18000kbit && tc qdisc replace dev pc0 parent 4e58:1 fq_codel'`);
  const reserva = await medir();
  console.log('com o fq_codel:', JSON.stringify(reserva));
  assert.ok(reserva.envio.ping < reserva.parada.ping + 60);
  raiz(`${EM_PC.join(' ')} tc qdisc del dev pc0 root`);

  // O mesmo PC, agora um notebook: sem fila, com o jeito BBR de enviar. O módulo dele, quem carrega é o próprio Linux.
  notebook = true;
  teste = await medir();
  console.log('antes do BBR:', JSON.stringify(teste));
  const jeito = () => noPc(['cat', '/proc/sys/net/ipv4/tcp_congestion_control']).trim();
  const deAntes = jeito();
  const visto = await rede.ver();
  assert.deepEqual([visto.fila.porque, visto.envio.estado], ['notebook', 'pode'], JSON.stringify(visto));
  const b = await rede.enviar();
  console.log(JSON.stringify(b));
  assert.equal(b.ficou, true, 'o BBR derrubou o ping sem perder envio');
  assert.equal(jeito(), 'bbr');
  await rede.desfazer(b.item);
  assert.equal(jeito(), deAntes);
}

/** Uma placa de mentira do próprio Linux, que aceita mudar a espera. */
async function espera() {
  raiz('modprobe netdevsim && echo "77 1" > /sys/bus/netdevsim/new_device && udevadm settle && sleep 1');
  try {
    const placa = fs.readdirSync('/sys/bus/netdevsim/devices/netdevsim77/net')[0];
    raiz(`ethtool -C ${placa} rx-usecs 30`);
    const ver = () => raiz(`ethtool -c ${placa} | grep -E '^(Adaptive|rx-usecs:)'`);
    const antes = ver();
    console.log(placa, antes);
    const mesa = criarMesa([]);
    await mesa.abrir();
    assert.equal(await mesa.avisos(placa, false, 0), 'off/0');
    console.log('eco:', await mesa.eco('127.0.0.1'));
    await mesa.fechar();
    assert.equal(ver(), antes);
  } finally { raiz('echo 77 > /sys/bus/netdevsim/del_device'); }
}

desmontar();
montar();
void fila().then(espera).then(() => { console.log('a rede mudou, foi medida e voltou'); return 0; }, (error) => { console.error(error); return 1; })
  .then((codigo) => { raiz('ip netns pids nxin | xargs -r kill; true'); desmontar(); process.exit(codigo); });
