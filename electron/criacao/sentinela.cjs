/*
 * Sentinela de quem edita vídeo (v0.11.21, item 4). Quando um editor abre, confere o disco onde os caches dele moram: acima de 80% a
 * edição engasga e a exportação pode parar no meio. Avisa uma vez por dia por disco, e não apaga nada.
 */
'use strict';

const CHEIO = 0.8;
const DE_QUEM = { 'Premiere Pro': ['adobe'], 'Media Encoder': ['adobe'], Audition: ['adobe'], 'After Effects': ['adobe', 'after-effects'], 'DaVinci Resolve': ['resolve'] };

function createSentinela({ lugares, primeiraVezHoje, avisar }) {
  return {
    async abriu(programa) {
      const ids = DE_QUEM[programa?.name];
      if (!ids) return null;
      const cheio = (await lugares()).filter((l) => ids.includes(l.id) && l.disco?.uso > CHEIO).sort((a, b) => b.disco.uso - a.disco.uso)[0];
      if (!cheio || !await primeiraVezHoje(`disco-de-edicao:${cheio.disco.raiz}`)) return null;
      const aviso = { programa: programa.name, disco: cheio.disco.raiz, uso: cheio.disco.uso, livre: cheio.disco.livre };
      avisar(aviso);
      return aviso;
    }
  };
}

module.exports = { createSentinela, CHEIO };
