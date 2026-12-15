/*
 * Nexo Brain — motor local de análise.
 * O que "aprender" significa aqui, de forma honesta e verificável:
 *  1. Rotina: médias e variações por hora da semana (168 faixas), atualizadas continuamente.
 *  2. Lentidões: episódios sustentados de CPU, RAM, temperatura e queda de clock.
 *  3. Culpados: quais programas estavam no topo durante cada episódio.
 *  4. Confiança: ajustada pelo feedback "ajudou / não ajudou" de cada tipo de sugestão.
 * Tudo roda e fica neste computador. Nenhum dado sai daqui.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cortex/raciocinio.js'), [require('./brain/episodios.js'), require('./brain/previsoes-e-avisos.js')]);
  else root.NexoBrain = factory(root.NexoRaciocinio, ['episodios', 'previsoes-e-avisos'].map((nome) => root.NexoPartes[`brain/${nome}`]));
})(typeof self !== 'undefined' ? self : this, function (Raciocinio, partes) {
  const parte = { Raciocinio };
  partes.forEach((instalar) => instalar(parte)); // episodios, previsoes-e-avisos
  const { METRICS, WEEKDAYS, buildInsights, confidenceWith, create, forecastDisk, healthScore } = parte;

  return { create, forecastDisk, healthScore, buildInsights, confidenceWith, WEEKDAYS, METRICS };
});
