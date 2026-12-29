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
