/*
 * Os ajustes da placa de rede que só entram com medição (v0.11.21, item 24): o vigia de travadas viu, em mais de uma
 * travada de jogo, um driver de rede segurando o processador (DPC e interrupção). Um caso só pode ser acaso, e sem caso
 * nenhum não há o que consertar.
 *
 *   redeSegurou(incidentes) → { vezes, quem } | null     incidentes: nx.cortex.incidentes(), os últimos 30 dias
 */
'use strict';

const { donoDe } = require('../../src/cortex/imunidade.js');

const MINIMO = 2;

function redeSegurou(incidentes) {
  const vezes = new Map();
  for (const { jogo, driver } of incidentes || []) if (jogo && driver && donoDe(driver)?.area === 'rede') vezes.set(driver, (vezes.get(driver) || 0) + 1);
  const total = [...vezes.values()].reduce((soma, n) => soma + n, 0);
  if (total < MINIMO) return null;
  return { vezes: total, quem: [...vezes].sort((a, b) => b[1] - a[1])[0][0] };
}

module.exports = { redeSegurou };
