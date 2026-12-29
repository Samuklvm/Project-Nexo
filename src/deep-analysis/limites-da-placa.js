/*
 * O limite de energia e as ventoinhas da placa de vídeo, só para ler (v0.11.21, item 33). Um limite abaixo do de fábrica tira
 * FPS sem ninguém perceber: costuma ser um perfil antigo do Afterburner. O Nexo mostra e explica, e nunca muda esses valores.
 *   limites (de deepNvidia ou gpu-sysfs.cjs): { limite, padrao, maximo } em W, ventoinha em %, fixa (a pessoa travou o giro?)
 * Parte de src/deep-analysis.js.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/limites-da-placa'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, fmtPercent } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { F, finite } = ctx;
  const FOLGA = 0.03; // o driver arredonda
  const QUENTE = 80;
  const GIRO_BAIXO = 35;

  /** @param {object} stress o resumo da placa sob carga, com `limites` */
  function limitesFindings(stress, profile, add) {
    const { limites } = stress || {};
    if (!limites || profile.kind === 'laptop' || profile.kind === 'handheld') return; // em notebook, quem decide é o fabricante
    const { limite, padrao, maximo, ventoinha, fixa } = limites;
    const so = t('cortex.da.limites.soLe');
    if (limite > 0 && padrao > 0) {
      const dados = { limite: Math.round(limite), padrao: Math.round(padrao) };
      const evidence = [t('cortex.da.limites.evidencia', dados), finite(maximo) ? t('cortex.da.limites.maximo', { maximo: Math.round(maximo) }) : null, stress.powerHits > 0 ? t('cortex.da.limites.bateu') : null].filter(Boolean);
      if (limite < padrao * (1 - FOLGA)) add(F('gpu-limite-baixo', 'video', stress.powerHits > 0 ? 'media' : 'baixa', t('cortex.da.limites.baixo', dados), t('cortex.da.limites.baixoDetalhe'), { evidence, confidence: 'alta', action: { how: `${t('cortex.da.limites.baixoComo')} ${so}` } }));
      else if (limite > padrao * (1 + FOLGA)) add(F('gpu-limite-alto', 'video', 'info', t('cortex.da.limites.alto', dados), t('cortex.da.limites.altoDetalhe'), { evidence, confidence: 'alta', action: { how: `${t('cortex.da.limites.altoComo')} ${so}` } }));
    }
    const quente = finite(stress.tempPeak) && stress.tempPeak >= QUENTE;
    const lenta = finite(ventoinha) && ventoinha < GIRO_BAIXO;
    if (!quente || !(lenta || fixa)) return;
    const evidence = [t('cortex.da.limites.calor', { calor: stress.tempPeak }), finite(ventoinha) ? t('cortex.da.limites.giro', { giro: fmtPercent(ventoinha / 100) }) : null].filter(Boolean);
    add(F('gpu-ventoinha', 'video', 'media', t(fixa ? 'cortex.da.limites.fixa' : 'cortex.da.limites.lenta'), t(fixa ? 'cortex.da.limites.fixaDetalhe' : 'cortex.da.limites.lentaDetalhe'), { evidence, confidence: 'media', action: { how: `${t('cortex.da.limites.ventoinhaComo')} ${so}` } }));
  }

  Object.assign(ctx, { limitesFindings });
});
