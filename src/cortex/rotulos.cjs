/*
 * O nome legível de um sinal ou ajuste do Cortex ("cpu" → "o processador no limite"), para a Conversa e para o
 * pensamento em repouso. Puro: vale no processo principal e no processo auxiliar.
 */
'use strict';

const Sinais = require('./relations.js').SIGNALS || {};
const Lab = require('../lab.js');
const { t } = require('../i18n.js');

const AJUSTES = new Map([...(Lab.SPACE || []), ...(Lab.LINUX_SPACE || [])].map((k) => [k.id, k]));

function rotulo(id) {
  const raw = String(id || '').split('>')[0];
  if (raw === 'rotina') return t('cortex.rotulo.rotina');
  if (raw === 'desconhecida') return t('cortex.rotulo.desconhecida');
  if (raw.startsWith('ajuste:')) return t('cortex.rotulo.ajuste', { nome: AJUSTES.get(raw.slice(7))?.label || raw.slice(7) });
  return Sinais[raw]?.label || raw;
}

module.exports = { rotulo };
