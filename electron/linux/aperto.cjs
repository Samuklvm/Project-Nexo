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
/** Daqui para cima o Linux só empurra páginas para a troca. O limite duro fica bem acima: encostar nele encerra o
 *  processo (acontecia em 1 de cada 20 medições, quando o sistema não achava página livre a tempo). */
const TETO = 160 * MB;
const DURO = 288 * MB;
const TOTAL = 320 * MB;
const TROCA = 512 * MB;
/** Livre no PC para o teste não apertar mais ninguém, e livre na troca para caber o que sai. */
const LIVRE_KB = 1.5 * 1048576;
const TROCA_LIVRE_KB = 400 * 1024;
const PRAZO_MS = 5000;
/** Além do tempo pedido: encher os dados e assentar leva uns 3 s num PC comum. */
const FOLGA_MS = 30000;

function createAperto({ fs, run, abrir, memoria, achar = linuxTool, uid = process.getuid?.(), folga = FOLGA_MS }) {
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
      '5', 'PIDs', 'au', '1', String(pid), 'MemoryHigh', 't', String(TETO), 'MemoryMax', 't', String(DURO), 'MemorySwapMax', 't', String(TROCA), 'CollectMode', 's', 'inactive-or-failed', '0'], PRAZO_MS);
    if (feito.code !== 0) throw new Error('aperto-grupo');
    for (let i = 0; i < 20; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- o systemd grava logo depois de responder
      const onde = /^0::(.+)$/m.exec(await ler(`/proc/${pid}/cgroup`))?.[1] || '';
      // eslint-disable-next-line no-await-in-loop -- idem
      if (onde.endsWith(unidade) && (await ler(`/sys/fs/cgroup${onde}/memory.high`)).trim() === String(TETO)) return;
      // eslint-disable-next-line no-await-in-loop -- idem
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    throw new Error('aperto-grupo');
  }

  /** Um PC que travou o processo na troca não pode segurar o laboratório: passou do prazo, a medição é perdida. */
  async function medir(ms) {
    const processo = await abrir();
    let relogio;
    const prazo = new Promise((_, reject) => { relogio = setTimeout(() => reject(new Error('aperto-prazo')), ms * 2 + folga); });
    try {
      await apertar(processo.pid);
      return await Promise.race([prazo, processo.pedir({ ms, total: TOTAL })]);
    } finally { clearTimeout(relogio); processo.encerrar(); }
  }

  return { pode, medir };
}

module.exports = { createAperto, TETO, TOTAL };
