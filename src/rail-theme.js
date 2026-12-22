/*
 * Tom da barra lateral: o app inteiro tem um visual só (carvão, osso e ouro), então quase toda página usa o "padrao".
 * O ui-kit.js põe o tema em <body data-rail-theme="…"> a cada troca de página; o theme.css tem a regra do "risco".
 *   padrao  o visual de sempre
 *   risco   o vermelho de aviso na sala Laboratório do Cortex (a antiga Otimização extrema)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoRailTheme = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const THEMES = ['padrao', 'risco'];
  const BY_SALA = { laboratorio: 'risco' };
  /** Tema da barra: só uma sala do Cortex muda o tom; fora dele, a sala não conta. */
  function themeFor(view, sala) {
    return view === 'cortex' && typeof sala === 'string' && Object.hasOwn(BY_SALA, sala) ? BY_SALA[sala] : 'padrao';
  }
  return { THEMES, BY_SALA, themeFor };
});
