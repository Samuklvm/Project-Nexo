/*
 * Tom da página: a noite índigo no app, tinta com ouro e seda no Cortex, luz de vela nos Ajustes.
 * O ui-kit.js e o salas.js põem o tema em <body data-rail-theme="…">; as cores ficam no theme.css.
 *   padrao     a noite com a cor de destaque da pessoa (e a Conversa, que mora no papel de parede)
 *   cortex     tinta quase preta, osso, ouro e seda vermelha (as salas do Cortex)
 *   risco      a mesma tinta com o vermelho de aviso (a sala Laboratório)
 *   santuario  tinta quente e luz de vela (Ajustes)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoRailTheme = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const THEMES = ['padrao', 'santuario', 'cortex', 'risco'];
  const BY_SALA = { investigacoes: 'cortex', analise: 'cortex', sessoes: 'cortex', laboratorio: 'risco', saude: 'cortex' };
  /** Tom de uma página e, dentro do Cortex, da sala aberta; fora dele, a sala não conta. */
  function themeFor(view, sala) {
    if (view === 'settings') return 'santuario';
    return view === 'cortex' && typeof sala === 'string' && Object.hasOwn(BY_SALA, sala) ? BY_SALA[sala] : 'padrao';
  }
  return { THEMES, BY_SALA, themeFor };
});
