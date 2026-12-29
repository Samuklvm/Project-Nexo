/*
 * Pacotes que somem no caminho, num Linux de verdade (.github/workflows/linux-helper.yml): a mesma procura do app, com o ping
 * e o TCP do sistema, numa internet de mentira que joga pacote fora de verdade. Pede root (sudo).
 *
 *   nxpc (o PC) ── nxro (o caminho: aceita tudo, avisa, joga fora calado, ou joga fora só o ping) ── nxin (o servidor)
 *
 *   node tests/helpers/mtu-real.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const { execFile, execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const http = require('node:http');
const { createMtu, criarEnvio, sondarPeloPing } = require('../../electron/net/mtu-qos.cjs');

const SUDO = '/usr/bin/sudo';
const raiz = (texto) => execFileSync(SUDO, ['sh', '-c', texto], { encoding: 'utf8' });
const dentroDe = (rede, args) => ['ip', 'netns', 'exec', rede, ...args];
const DESTINOS = ['203.0.113.2', '203.0.113.3']; // TEST-NET-3 (RFC 5737), só para exemplos: NOSONAR
const SERVIDOR = "require('http').createServer((q, r) => { q.resume(); q.on('end', () => r.end('ok')); }).listen(8080, '203.0.113.2', () => console.log('pronto'))"; // NOSONAR

/** Roda dentro da rede do PC de mentira. */
async function medirAqui(mtu) {
  const run = (exe, args, timeout) => new Promise((pronto) => { execFile(exe, args, { timeout }, (erro, stdout, stderr) => pronto({ code: erro ? 1 : 0, stdout, stderr })); });
  const enviar = criarEnvio({ https: http, url: `http://${DESTINOS[0]}:8080/`, limiteMs: 3000 }); // NOSONAR: servidor deste teste, no mesmo PC
  const mtus = createMtu({ sondar: sondarPeloPing(run, (nome) => `/usr/bin/${nome}`), enviar });
  const inicio = Date.now();
  const lido = await mtus.medir(mtu, DESTINOS);
  console.log(JSON.stringify({ ...lido, levou: Date.now() - inicio }));
}

const desmontar = () => raiz('for n in nxpc nxro nxin; do ip netns del $n 2>/dev/null; done; true');
function montar() {
  raiz(`set -e
    for n in nxpc nxro nxin; do ip netns add $n; ip -n $n link set lo up; done
    ip link add pc0 netns nxpc type veth peer name ro0 netns nxro
    ip link add ro1 netns nxro type veth peer name in0 netns nxin
    ip -n nxpc addr add 198.51.100.2/24 dev pc0; ip -n nxro addr add 198.51.100.1/24 dev ro0
    ip -n nxro addr add 203.0.113.1/24 dev ro1; ip -n nxin addr add 203.0.113.2/24 dev in0; ip -n nxin addr add 203.0.113.3/24 dev in0
    ip -n nxpc link set pc0 up; ip -n nxro link set ro0 up; ip -n nxro link set ro1 up; ip -n nxin link set in0 up
    ip -n nxpc route add default via 198.51.100.1; ip -n nxin route add default via 203.0.113.1
    ip netns exec nxro sysctl -qw net.ipv4.ip_forward=1
    ip netns exec nxpc ethtool -K pc0 tso off gso off gro off; ip netns exec nxro ethtool -K ro0 tso off gso off gro off
    ip netns exec nxro ethtool -K ro1 tso off gso off gro off; ip netns exec nxin ethtool -K in0 tso off gso off gro off`);
}
const regra = (texto) => raiz(`ip netns exec nxro iptables -F FORWARD; ${texto ? `ip netns exec nxro iptables -A FORWARD ${texto} -j DROP` : 'true'}; ip -n nxpc route flush cache`);
function medir(mtu = 1500) {
  const lido = JSON.parse(execFileSync(SUDO, dentroDe('nxpc', [process.execPath, __filename, '--aqui', String(mtu)]), { encoding: 'utf8' }));
  console.log(JSON.stringify(lido));
  return lido;
}

async function main() {
  desmontar();
  montar();
  const servidor = spawn(SUDO, dentroDe('nxin', [process.execPath, '-e', SERVIDOR]), { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await once(servidor.stdout, 'data');
    assert.equal(medir().estado, 'certo');
    regra('-m length --length 1453:65535');
    const buraco = medir();
    assert.deepEqual([buraco.estado, buraco.cabe], ['buraco', 1452]);
    raiz(`ip -n nxpc link set pc0 mtu ${buraco.cabe}`);
    assert.equal(medir(buraco.cabe).estado, 'certo', 'com o tamanho certo, nada mais some');
    raiz('ip -n nxpc link set pc0 mtu 1500');
    regra('-p icmp -m length --length 1401:65535');
    assert.equal(medir().estado, 'so-ping', 'só o ping grande é barrado: não há o que consertar');
    regra('');
    raiz('ip -n nxro link set ro1 mtu 1400');
    assert.equal(medir().estado, 'avisa', 'o caminho avisa: o sistema se ajusta sozinho');
    console.log('ok');
  } finally {
    desmontar();
    servidor.kill();
  }
}

const tarefa = process.argv[2] === '--aqui' ? medirAqui(Number(process.argv[3])) : main();
tarefa.catch((erro) => { console.error(erro); process.exitCode = 1; });
