/*
 * Quem do jogo está parado, e esperando o quê (v0.11.20, item 11). Uma leitura de /proc na hora da pressão: cada linha de
 * trabalho do jogo no estado "D" (parada dentro do sistema) e a função do Linux em que ela parou (wchan). Não abre nem
 * toca o processo do jogo, só lê o que o sistema já mostra a qualquer programa do mesmo usuário.
 *
 * createEspera({ fs }) → .quem(pid) → [{ nome, onde: 'disco'|'memoria'|'video'|null, funcao }]
 */
'use strict';

const MAX_LINHAS = 512; // um jogo grande passa de 200
const LUGARES = [
  ['memoria', /swap|reclaim|compact|oom|alloc_pages/],
  ['video', /dma_fence|drm|amdgpu|radeon|i915|\bxe_|nvidia|nouveau|ttm/],
  ['disco', /io_schedule|folio_wait|wait_on_page|filemap|bio_|blk_|ext4|btrfs|xfs|f2fs|ntfs|jbd2|nfs|fuse|submit_/]
];

const lugar = (funcao) => LUGARES.find(([, sinal]) => sinal.test(funcao))?.[0] || null;

function createEspera({ fs }) {
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').catch(() => '');
  async function linha(pasta) {
    const stat = await ler(`${pasta}/stat`);
    const fim = stat.lastIndexOf(')');
    if (stat[fim + 2] !== 'D') return null;
    const funcao = (await ler(`${pasta}/wchan`)).trim();
    return { nome: stat.slice(stat.indexOf('(') + 1, fim).slice(0, 15), onde: lugar(funcao), funcao: funcao === '0' ? '' : funcao.slice(0, 60) };
  }
  return {
    async quem(pid) {
      if (!Number.isInteger(pid) || pid < 2) return [];
      const linhas = (await fs.readdir(`/proc/${pid}/task`).catch(() => [])).slice(0, MAX_LINHAS);
      return (await Promise.all(linhas.map((tid) => linha(`/proc/${pid}/task/${tid}`)))).filter(Boolean);
    }
  };
}

module.exports = { createEspera, lugar };
