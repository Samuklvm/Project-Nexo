/*
 * Cortex · o começo: jogo em primeiro plano e o ponto na barra lateral.
 * Parte de src/views/cortex/ (a última a carregar).
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { bridge, has, refresh, renderDot } = cx;
  // Portão de interrupção: o que a pessoa está fazendo muda o "vale a pena avisar?" mesmo sem nada novo no Cortex.
  bridge?.onWatchGame?.((event) => {
    if (event?.type === 'start') cx.gameOn = true;
    if (event?.type === 'end') { cx.gameOn = false; cx.gameEnd = Date.now(); }
    renderDot();
  });
  if (has('currentWatchedGame')) bridge.currentWatchedGame().then((g) => { cx.gameOn = Boolean(g); renderDot(); }).catch(() => {});
  window.addEventListener('focus', renderDot);
  window.addEventListener('blur', renderDot);
  setInterval(() => { if (document.visibilityState === 'visible') renderDot(); }, 30000);

  // A primeira escolha (até onde o Cortex vai sozinho) é o segundo passo de src/boas-vindas.js.
  Nexo.on('cortex-settings', (settings) => { cx.settings = settings || cx.settings; if (Nexo.state.view === 'cortex') refresh(); });
  setTimeout(() => { if (Nexo.state.view !== 'cortex') refresh(); }, 2600); // o ponto na barra
})();
