/*
 * A memória apertada no Linux (v0.11.21, item 18): como o sistema escolhe o que sai da memória (MGLRU), quantas páginas
 * ele traz de volta por vez (page-cluster) e com que programa a memória comprimida (zram) aperta os dados. Aqui só há
 * leitura, sem senha; mudar é com a mesa (linux/mesa.cjs), e só no laboratório, onde cada troca é medida.
 *
 * createMemoriaLinux({ fs }) → { ler() → { mglru, cluster, zram } }
 *   mglru:   0 a 7 (1 ligado, 2 e 4 as partes que dependem do processador) ou null (o núcleo não tem)
 *   cluster: 0 = uma página por vez, 3 = oito, ou null
 *   zram:    { disco, tipo, tipos, usadoKB, tamanhoKB, porque } ou null; porque: por que a troca não é oferecida, ou ''
 */
'use strict';

const MGLRU = '/sys/kernel/mm/lru_gen/enabled';
const CLUSTER = '/proc/sys/vm/page-cluster';
const RECEITAS = ['/etc/systemd/zram-generator.conf', '/run/systemd/zram-generator.conf', '/usr/local/lib/systemd/zram-generator.conf', '/usr/lib/systemd/zram-generator.conf'];
const DO_NEXO = '99-nexo.conf';

/** "lzo [lz4] zstd" → { atual: 'lz4', todos: ['lzo','lz4','zstd'] } */
function escolhido(texto) {
  const partes = String(texto).trim().split(/\s+/).filter(Boolean);
  const atual = partes.find((p) => p.startsWith('['));
  return { atual: atual ? atual.slice(1, -1) : null, todos: partes.map((p) => p.replace(/^\[|\]$/g, '')) };
}

/** /proc/swaps → [{ nome, tamanhoKB, usadoKB, prioridade }] */
function trocas(texto) {
  return String(texto).split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c.length >= 5)
    .map((c) => ({ nome: c[0], tamanhoKB: Number(c[2]), usadoKB: Number(c[3]), prioridade: Number(c[4]) }));
}

function createMemoriaLinux({ fs }) {
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').then((v) => v.trim(), () => null);
  const numero = async (arquivo) => { const v = await ler(arquivo); return v ? Number(v) : null; };

  /** Trocar o tipo apaga e refaz o disco: só quando dá para refazer igual. */
  async function porque(disco) {
    const pasta = `/sys/block/${disco}`;
    const guarda = await ler(`${pasta}/backing_dev`);
    if (guarda && guarda !== 'none') return 'disco-junto';
    if (await ler(`${pasta}/recomp_algorithm`)) return 'recompressao';
    const pedacos = await Promise.all(RECEITAS.map(async (receita) => {
      const nomes = await fs.readdir(`${receita}.d`).catch(() => []);
      return nomes.filter((n) => n.endsWith('.conf') && n !== DO_NEXO).map((n) => `${receita}.d/${n}`);
    }));
    const receitas = await Promise.all([...RECEITAS, ...pedacos.flat()].map((receita) => ler(receita)));
    // "zstd(level=3)": o nível não aparece em lugar nenhum depois de aplicado, então não daria para devolver.
    const nivel = (linha) => { const [chave, valor = ''] = linha.split('='); return chave.trim() === 'compression-algorithm' && valor.includes('('); };
    return receitas.some((r) => (r || '').split('\n').some(nivel)) ? 'nivel-proprio' : '';
  }

  async function zram() {
    const ligadas = trocas(await ler('/proc/swaps') || '');
    const emZram = ligadas.filter((t) => /^\/dev\/zram\d{1,2}$/.test(t.nome));
    // Com outra troca em disco, o aperto da medição poderia ir parar no SSD.
    if (emZram.length !== 1 || ligadas.length !== 1) return null;
    const [{ nome, tamanhoKB, usadoKB }] = emZram;
    const disco = nome.slice('/dev/'.length);
    const { atual, todos } = escolhido(await ler(`/sys/block/${disco}/comp_algorithm`) || '');
    return atual ? { disco, tipo: atual, tipos: todos, usadoKB, tamanhoKB, porque: await porque(disco) } : null;
  }

  return {
    async ler() {
      const [mglru, cluster, memoria] = await Promise.all([numero(MGLRU), numero(CLUSTER), zram()]);
      return { mglru, cluster, zram: memoria };
    }
  };
}

module.exports = { createMemoriaLinux, escolhido, trocas, MGLRU, CLUSTER };
