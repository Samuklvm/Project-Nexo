/*
 * O disco que avisou que vai perder dados (v0.11.21, item 43). A sala Saúde lê tudo a cada 6 h; este aviso não pode
 * esperar tanto, então uma leitura leve roda a cada meia hora e passa por cima do jogo e do "Sem interrupções".
 *   Windows: o registro de saúde pelo serviço de ajustes (sem ele, só a leitura da sala avisa). Linux: o UDisks2.
 * Só avisa: nunca escreve, desmonta nem conserta disco.
 *
 *   createDiscoUrgente({ ler, avisar }) → { conferir(), avaliar(discos) }
 *   ler() → [{ id, nome, log }], no formato da Imunidade.
 */
'use strict';

const { nvme } = require('../../src/cortex/imunidade-pecas.js');

function createDiscoUrgente({ ler, avisar }) {
  function avaliar(discos) {
    const urgentes = (Array.isArray(discos) ? discos : []).filter((d) => d?.log && nvme(d.log).urgente);
    for (const disco of urgentes) avisar(disco);
    return urgentes.length;
  }
  return { avaliar, conferir: async () => avaliar(await ler().catch(() => null)) };
}

module.exports = { createDiscoUrgente };
