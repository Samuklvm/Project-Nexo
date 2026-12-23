/*
 * O resumo do PC no Linux (v0.11.20), com os mesmos campos do anel de sensores do Windows (electron/shm-reader.cjs): o
 * pulso, a sonda de sessão e a Caixa-Preta leem os dois do mesmo jeito.
 *
 * "dpc" é o tempo de softirq e "intr" o de interrupção (/proc/stat): as mesmas duas etapas em que um driver atrasa o jogo.
 *
 * createLinuxAnel({ fs, gpu, now }) → .ler() → { t, cpu, dpc, intr, intrSeg, gpu, gpu3d, vramDedMB, vramShrMB, fgPid,
 * fgTelaCheia, zonas, repeticoes } (null = "não sei"); a primeira leitura só marca o ponto de partida do processador.
 */
'use strict';

const MIN_MS = 200; // duas leituras coladas dariam uma conta sem precisão: repete a última

/** /proc/stat → os tempos do processador, em centésimos de segundo, e o total de interrupções atendidas. */
function interpretarStat(texto) {
  const tempos = /^cpu +(\d[\d ]*)$/m.exec(String(texto))?.[1].split(' ').map(Number);
  const interrupcoes = Number(/^intr (\d+)/m.exec(String(texto))?.[1]);
  if (!tempos || tempos.length < 7) return null;
  // user, nice, system, idle, iowait, irq, softirq, steal; os de convidado já estão dentro de user e nice.
  const total = tempos.slice(0, 8).reduce((a, b) => a + b, 0);
  return { total, parado: tempos[3] + tempos[4], irq: tempos[5], softirq: tempos[6], interrupcoes: Number.isFinite(interrupcoes) ? interrupcoes : null };
}

function createLinuxAnel({ fs, gpu, now = Date.now }) {
  let antes = null;
  let ultimo = { cpu: null, dpc: null, intr: null, intrSeg: null };

  async function processador(t) {
    if (antes && t >= antes.t && t - antes.t < MIN_MS) return ultimo;
    const lido = interpretarStat(await fs.readFile('/proc/stat', 'utf8').catch(() => ''));
    if (!lido) return { cpu: null, dpc: null, intr: null, intrSeg: null };
    const de = antes;
    antes = { t, ...lido };
    const total = de ? lido.total - de.total : 0;
    if (total <= 0) return ultimo;
    const parte = (campo) => Math.min(100, Math.max(0, ((lido[campo] - de[campo]) / total) * 100));
    const segundos = (t - de.t) / 1000;
    ultimo = {
      cpu: 100 - parte('parado'), dpc: parte('softirq'), intr: parte('irq'),
      intrSeg: lido.interrupcoes === null || de.interrupcoes === null || segundos <= 0 ? null : Math.max(0, Math.round((lido.interrupcoes - de.interrupcoes) / segundos))
    };
    return ultimo;
  }
  return {
    async ler() {
      const t = now();
      const [cpu, placa] = await Promise.all([processador(t), gpu.ler()]);
      return {
        t, ...cpu, gpu: placa?.gpu ?? null, gpu3d: null, vramDedMB: placa?.vramDedMB ?? null, vramShrMB: placa?.vramShrMB ?? null,
        fgPid: null, fgTelaCheia: null, zonas: null, repeticoes: placa?.repeticoes ?? null
      };
    },
    fechar() { antes = null; }
  };
}

module.exports = { createLinuxAnel, interpretarStat };
