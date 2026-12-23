/*
 * A medição da memória apertada (v0.11.21, item 18): um processo do Nexo entra num grupo com teto de memória e usa mais
 * do que cabe. Só ele aperta; o jogo, o navegador e o resto do PC continuam com a memória deles. Sem senha: quem cria o
 * grupo é o systemd da própria pessoa.
 *
 *   createAperto({ fs, run, abrir }) → { pode() → boolean, medir(ms) → { porMs, toques } }
 *   abrir() → { pid, pedir(dados) → Promise, encerrar() }: o processo de electron/workers/aperto.cjs
 */
'use strict';

const { linuxTool } = require('../system-path.cjs');

const MB = 1048576;
const TETO = 160 * MB;
const TOTAL = 320 * MB;
const TROCA = 512 * MB;
/** Livre no PC para o teste não apertar mais ninguém, e livre na troca para caber o que sai. */
const LIVRE_KB = 1.5 * 1048576;
const TROCA_LIVRE_KB = 400 * 1024;
const PRAZO_MS = 5000;

function createAperto({ fs, run, abrir, memoria, achar = linuxTool, uid = process.getuid?.() }) {
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').catch(() => '');
  const minha = `/sys/fs/cgroup/user.slice/user-${uid}.slice/user@${uid}.service`;

  async function pode() {
    if (!Number.isInteger(uid) || !achar('busctl')) return false;
    if (!(await ler(`${minha}/cgroup.subtree_control`)).split(/\s+/).includes('memory')) return false;
    const livre = Number(/^MemAvailable:\s+(\d+)/m.exec(await ler('/proc/meminfo'))?.[1]);
    const { zram } = await memoria.ler();
    return livre > LIVRE_KB && Boolean(zram) && zram.tamanhoKB - zram.usadoKB > TROCA_LIVRE_KB;
  }

  /** Um grupo passageiro, só com este processo. Ele some sozinho quando o processo sai. */
  async function apertar(pid) {
    const unidade = `nexo-aperto-${pid}.scope`;
    const feito = await run(achar('busctl'), ['--user', 'call', 'org.freedesktop.systemd1', '/org/freedesktop/systemd1', 'org.freedesktop.systemd1.Manager',
      'StartTransientUnit', 'ssa(sv)a(sa(sv))', unidade, 'fail',
      '4', 'PIDs', 'au', '1', String(pid), 'MemoryMax', 't', String(TETO), 'MemorySwapMax', 't', String(TROCA), 'CollectMode', 's', 'inactive-or-failed', '0'], PRAZO_MS);
    if (feito.code !== 0) throw new Error('aperto-grupo');
    for (let i = 0; i < 20; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- o systemd grava logo depois de responder
      const onde = /^0::(.+)$/m.exec(await ler(`/proc/${pid}/cgroup`))?.[1] || '';
      // eslint-disable-next-line no-await-in-loop -- idem
      if (onde.endsWith(unidade) && (await ler(`/sys/fs/cgroup${onde}/memory.max`)).trim() === String(TETO)) return;
      // eslint-disable-next-line no-await-in-loop -- idem
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    throw new Error('aperto-grupo');
  }

  async function medir(ms) {
    const processo = await abrir();
    try {
      await apertar(processo.pid);
      return await processo.pedir({ ms, total: TOTAL });
    } finally { processo.encerrar(); }
  }

  return { pode, medir };
}

module.exports = { createAperto, TETO, TOTAL };
