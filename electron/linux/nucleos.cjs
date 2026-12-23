/*
 * Quanto cada núcleo do processador gastou atendendo placas (v0.11.20, item 13, sem administrador). O Linux conta esse
 * tempo em /proc/stat (colunas irq e softirq) sem dizer de qual driver foi: para isso existe o olhar profundo
 * (profundo.cjs). Um núcleo tomado por elas atrasa o que estiver rodando nele, mesmo com os outros parados.
 *
 * createNucleos({ ler }) → { fatia(): { nucleo, parte } | null, zerar() }: o pior núcleo desde a última pergunta
 */
'use strict';

const LINHA = /^cpu(\d+) (.+)$/gm;

/** /proc/stat → Map(núcleo → { total, placas }) em tiques. */
function interpretar(texto) {
  const nucleos = new Map();
  for (const [, numero, resto] of String(texto).matchAll(LINHA)) {
    const n = resto.trim().split(' ').slice(0, 8).map(Number); // user nice system idle iowait irq softirq steal
    if (n.length >= 7 && n.every(Number.isFinite)) nucleos.set(Number(numero), { total: n.reduce((a, b) => a + b, 0), placas: n[5] + n[6] });
  }
  return nucleos;
}

function createNucleos({ ler }) {
  let antes = null;
  return {
    async fatia() {
      const de = antes;
      const lido = interpretar(await ler('/proc/stat'));
      antes = lido;
      let pior = null;
      for (const [nucleo, { total, placas }] of lido) {
        const era = de?.get(nucleo);
        if (!era || total <= era.total) continue;
        const parte = Math.min(100, Math.max(0, ((placas - era.placas) / (total - era.total)) * 100));
        if (!pior || parte > pior.parte) pior = { nucleo, parte };
      }
      return pior;
    },
    zerar() { antes = null; }
  };
}

module.exports = { createNucleos, interpretar };
