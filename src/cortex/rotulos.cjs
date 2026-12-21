/*
 * O nome legível de um sinal ou ajuste do Cortex ("cpu" → "o processador no limite"), para a Conversa e para o
 * pensamento em repouso. Puro: vale no processo principal e no processo auxiliar.
 */
'use strict';

const Sinais = require('./relations.js').SIGNALS || {};
const Lab = require('../lab.js');

const AJUSTES = new Map([...(Lab.SPACE || []), ...(Lab.LINUX_SPACE || [])].map((k) => [k.id, k]));

function rotulo(id) {
  const raw = String(id || '').split('>')[0];
  if (raw === 'rotina') return 'a variação normal deste PC';
  if (raw === 'desconhecida') return 'algo que o Nexo ainda não mede';
  if (raw.startsWith('ajuste:')) return `o ajuste ${AJUSTES.get(raw.slice(7))?.label || raw.slice(7)}`;
  return Sinais[raw]?.label || raw;
}

module.exports = { rotulo };
