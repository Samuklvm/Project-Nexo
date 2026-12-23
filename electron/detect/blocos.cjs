/*
 * Processadores Ryzen de dois blocos (v0.11.20, item 43): cada bloco tem o próprio cache, e conversar com o outro custa
 * várias vezes mais. Um jogo que cabe num bloco só anda mais liso nele. O Windows e o Linux decidem onde cada linha de
 * execução roda; aqui só se vê, pelo uso de cada núcleo, se o trabalho ficou junto ou partido.
 *
 *   createBlocos({ ... }) → { ler(porNucleo) → null | { espalhado, foraDoCache } }
 *     espalhado     o trabalho caberia num bloco e está partido entre os dois
 *     foraDoCache   (só nos X3D) o bloco mais ocupado é o que não tem o cache extra
 */
const { decodeCpu } = require('../../src/hardware-kb.js');

const PASTA = '/sys/devices/system/cpu';
const MINIMO = 1; // núcleos ocupados: abaixo disso não há jogo pesado para julgar
const PARTIDO = 0.3;

/** "0-7,16-23" → os números. */
function lista(texto) {
  return String(texto).trim().split(',').flatMap((parte) => {
    const [de, ate = de] = parte.split('-').map(Number);
    return Number.isInteger(de) && Number.isInteger(ate) && ate >= de && ate - de < 1024 ? Array.from({ length: ate - de + 1 }, (_, i) => de + i) : [];
  });
}

/** Os modelos de dois blocos iguais: Ryzen 9 de mesa (12 e 16 núcleos) e os HX de notebook feitos da mesma peça. */
function temDoisBlocos(nome) {
  if (/Ryzen\s+AI/i.test(nome)) return false; // um chip só, com núcleos de dois tamanhos
  return /Ryzen\s+9\s+(?:PRO\s+)?(?:3900|3950|5900|5950|7900|7950|9900|9950)(?!H)/i.test(nome) || /Ryzen\s+9\s+(?:7840|7845|7940|7945|8840|8940|8945|9850|9955)HX/i.test(nome);
}

function createBlocos({ platform = process.platform, cpus = require('os').cpus, readFile = (arquivo) => require('fs').readFileSync(arquivo, 'utf8') } = {}) {
  let blocos; // undefined = ainda não olhou; null = não é o caso deste PC

  function peloLinux(total) {
    const grupos = new Map();
    for (let n = 0; n < total; n += 1) {
      const pasta = `${PASTA}/cpu${n}/cache/index3`;
      const nucleos = lista(readFile(`${pasta}/shared_cpu_list`));
      if (nucleos.length && !grupos.has(nucleos[0])) grupos.set(nucleos[0], { nucleos, cache: Number.parseInt(readFile(`${pasta}/size`), 10) || 0 });
    }
    let achados = [...grupos.values()].sort((a, b) => a.nucleos[0] - b.nucleos[0]);
    // Nos Ryzen 3000, cada bloco tem dois caches: 0 e 1 num, 2 e 3 no outro.
    if (achados.length === 4) achados = [0, 2].map((i) => ({ nucleos: [...achados[i].nucleos, ...achados[i + 1].nucleos], cache: achados[i].cache }));
    return achados;
  }
  function peloModelo(total) {
    const metade = total / 2;
    return [0, 1].map((b) => ({ nucleos: Array.from({ length: metade }, (_, i) => b * metade + i), cache: 0 }));
  }
  function achar() {
    const lidos = cpus();
    const nome = String(lidos[0]?.model || '');
    if (!temDoisBlocos(nome) || lidos.length % 2) return null;
    let achados;
    try { achados = platform === 'linux' ? peloLinux(lidos.length) : peloModelo(lidos.length); } catch { return null; }
    if (achados.length !== 2 || achados[0].nucleos.length !== achados[1].nucleos.length) return null;
    // O cache extra: no Linux, o tamanho diz; no Windows, nos quatro modelos que têm só um, é o primeiro bloco.
    const extra = achados[0].cache === achados[1].cache ? 0 : Number(achados[1].cache > achados[0].cache);
    return { partes: achados.map((a) => a.nucleos), extra: decodeCpu({ name: nome })?.dualCcdX3d ? extra : null };
  }

  function ler(porNucleo) {
    if (blocos === undefined) blocos = achar();
    if (!blocos || !Array.isArray(porNucleo) || !porNucleo.length) return null;
    const uso = blocos.partes.map((nucleos) => nucleos.reduce((soma, n) => soma + (porNucleo[n] || 0) / 100, 0));
    const total = uso[0] + uso[1];
    const cabe = blocos.partes[0].length / 2; // os núcleos de verdade: cada um conta duas vezes na lista
    if (total < MINIMO || total > cabe) return null;
    const ocupado = uso[1] > uso[0] ? 1 : 0;
    return { espalhado: Math.min(...uso) / total >= PARTIDO, foraDoCache: blocos.extra === null ? null : ocupado !== blocos.extra && uso[ocupado] / total >= 1 - PARTIDO };
  }
  return { ler };
}

module.exports = { createBlocos, lista, temDoisBlocos };
