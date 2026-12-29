/* A casca de verdade (electron/linux/mesa-casca.cjs) rodando sem administrador, numa pasta que imita /sys, /proc, /run e /etc. */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { CASCA } = require('../../electron/linux/mesa-casca.cjs');
const { createMesa } = require('../../electron/linux/mesa.cjs');

const CPU = '/sys/devices/system/cpu/cpufreq/policy0';

function pastaFalsa() {
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-mesa-')));
  const em = (arquivo) => path.join(raiz, arquivo);
  const por = (arquivo, texto) => { fs.mkdirSync(path.dirname(em(arquivo)), { recursive: true }); fs.writeFileSync(em(arquivo), texto); };
  const ler = (arquivo) => fs.readFileSync(em(arquivo), 'utf8').trim();
  por(`${CPU}/scaling_governor`, 'powersave\n');
  por(`${CPU}/energy_performance_preference`, 'balance_performance\n');
  por(`${CPU}/scaling_available_governors`, 'performance powersave\n');
  por('/sys/block/nvme0n1/queue/scheduler', '[none] mq-deadline kyber bfq\n');
  por('/sys/kernel/mm/lru_gen/enabled', '0x0007\n');
  por('/proc/sys/vm/page-cluster', '3\n');
  por('/proc/meminfo', 'MemTotal: 16000000 kB\nMemAvailable: 9000000 kB\n');
  por('/proc/swaps', 'Filename Type Size Used Priority\n/dev/zram0 partition 8000000 1000 100\n');
  por('/sys/block/zram0/comp_algorithm', 'lzo-rle [lz4] zstd\n');
  por('/sys/block/zram0/disksize', '8192000000\n');
  por('/sys/block/zram0/mm_stat', '1 2 3 4096 5 6 7\n');
  por('/sys/block/zram0/reset', '');
  por('/sys/block/zram0/mem_limit', '0');
  fs.mkdirSync(em('/run'));
  // Os programas que mexem na troca só anotam o que fariam.
  const programa = (nome, texto) => { por(`/bin/${nome}`, `#!/bin/sh\necho "${nome} $*" >> ${em('/feito')}\n${texto}\n`); fs.chmodSync(em(`/bin/${nome}`), 0o700); };
  programa('mkswap', 'exit 0');
  programa('swapoff', `[ ! -e ${em('/ocupada')} ] && sed -i '/zram0/d' ${em('/proc/swaps')}`);
  programa('swapon', `echo "/dev/zram0 partition 8000000 0 100" >> ${em('/proc/swaps')}`);
  // O udev segura o disco: enquanto "reset" é uma pasta, escrever nele falha, e cada espera da casca gasta uma vez.
  programa('sleep', `n=$(cat ${em('/segura')}); echo $((n - 1)) > ${em('/segura')}; [ "$n" -gt 1 ] || { rmdir ${em('/sys/block/zram0/reset')}; }`);
  programa('systemctl', 'echo discard,pri=100');
  // A placa de rede: cada programa guarda o que fez num arquivo, e o ping demora mais quando ela espera para avisar.
  por('/sys/class/net/enp5s0/operstate', 'up\n');
  por('/fila', 'qdisc mq 0: root \nqdisc fq_codel 0: parent :1 limit 10240p\n');
  por('/espera', 'on 3\n');
  por('/proc/sys/net/ipv4/tcp_congestion_control', 'cubic\n');
  por('/proc/sys/net/ipv4/tcp_available_congestion_control', 'reno cubic\n');
  por('/proc/sys/kernel/osrelease', '6.18.0-nexo\n');
  por('/lib/modules/6.18.0-nexo/modules.dep', 'kernel/net/ipv4/tcp_bbr.ko.zst:\n');
  programa('tc', `case "$*" in
    'qdisc show dev enp5s0') cat ${em('/fila')};;
    *' cake '*) [ ! -e ${em('/sem-cake')} ] && echo "qdisc cake 4e58: root refcnt 2 bandwidth \${10}" > ${em('/fila')};;
    *' htb default 1') echo 'qdisc htb 4e58: root refcnt 2 default 0x1' > ${em('/fila')};;
    *' fq_codel') [ ! -e ${em('/sem-fq')} ];;
    'qdisc del dev enp5s0 root') echo 'qdisc mq 0: root' > ${em('/fila')};;
    esac`);
  programa('ethtool', `read -r l u < ${em('/espera')}
    case "$1 $3" in
    '-c ') printf 'Coalesce parameters for enp5s0:\\nAdaptive RX: %s  TX: n/a\\nrx-usecs: %s\\nrx-frames: n/a\\n' "$l" "$u";;
    '-C adaptive-rx') echo "$4 $u" > ${em('/espera')};;
    '-C rx-usecs') [ ! -e ${em('/placa-teimosa')} ] && echo "$l $4" > ${em('/espera')};;
    esac`);
  programa('ping', `read -r l u < ${em('/espera')}; [ -e ${em('/sem-roteador')} ] && exit 1
    [ "$l $u" = 'off 0' ] && ms=0.21 || ms=0.48
    i=0; while [ $i -lt 150 ]; do i=$((i + 1)); echo "64 bytes from 192.168.0.1: icmp_seq=$i ttl=64 time=$ms ms"; done`);
  const casca = CASCA.replace('PATH=/usr/sbin', `PATH=${em('/bin')}:/usr/sbin`)
    .replace(/(^|[\s"=(<])\/(sys|proc|run|etc)\/(?!\$)/gm, (_, antes, qual) => `${antes}${raiz}/${qual}/`).replaceAll('|/sys/', `|${raiz}/sys/`).replaceAll('|/proc/', `|${raiz}/proc/`);
  por('/casca.sh', casca);
  const filhos = [];
  const abrir = (opcoes = {}) => createMesa({
    exe: (nome) => `/usr/bin/${nome}`,
    spawnFn: (_bin, _args, o) => { const f = spawn('/bin/sh', [em('/casca.sh')], o); filhos.push(f); return f; },
    prazoMs: 5000,
    ...opcoes
  });
  const segurar = (vezes) => { por('/segura', String(vezes)); fs.rmSync(em('/sys/block/zram0/reset')); fs.mkdirSync(em('/sys/block/zram0/reset')); };
  segurar.soltar = () => fs.rmdirSync(em('/sys/block/zram0/reset'));
  return { raiz, segurar, casca, em, por, ler, abrir, filhos, limpar: () => { for (const f of filhos) f.kill('SIGKILL'); fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 5 }); } };
}

module.exports = { pastaFalsa, CPU };
