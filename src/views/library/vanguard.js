/*
 * Jogos → guarda do Vanguard (A10, fatia 17.6). Com o Riot Vanguard instalado, o valor DevOverrideEnable do Windows
 * ligado faz o Vanguard recusar o jogo. O aviso aparece só nesse caso; o botão pede o UAC e zera o
 * valor pela lista fechada do elevate.cjs. O Nexo nunca reinicia sozinho: diz que precisa reiniciar e para aí.
 *
 * render(estado, t) é puro (testável); mount() liga o aviso no topo da biblioteca quando a tela Jogos abre.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.NexoVanguardGuard = api; api.mount(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** estado: { risco, devOverride } da checagem e, depois do clique, { feito, reinicio, recusado, falhou }. */
  function render(estado, t) {
    if (!estado) return '';
    if (estado.feito) {
      const texto = estado.reinicio ? t('library.vanguard.doneRestart') : t('library.vanguard.doneNoChange');
      return `<div class="art-banner" role="status"><div class="art-banner-copy"><strong>${esc(t('library.vanguard.doneTitle'))}</strong><span>${esc(texto)}</span></div></div>`;
    }
    if (!estado.risco) return '';
    let nota = '';
    if (estado.recusado) nota = `<span class="warn">${esc(t('library.vanguard.declined'))}</span>`;
    else if (estado.falhou) nota = `<span class="warn">${esc(t('library.vanguard.failed'))}</span>`;
    return `<div class="art-banner" role="alert"><div class="art-banner-copy"><strong>${esc(t('library.vanguard.title'))}</strong>`
      + `<span>${esc(t('library.vanguard.text', { valor: estado.devOverride }))}</span>${nota}</div>`
      + `<button class="btn primary sm" type="button" data-vanguard="fix">${esc(t('library.vanguard.fix'))}</button></div>`;
  }

  function mount() {
    if (typeof document === 'undefined') return;
    const bridge = window.nexoDesktop;
    const ancora = document.getElementById('lib-accounts');
    if (!ancora || !bridge?.detectVanguard) return;
    const host = document.createElement('div');
    host.id = 'lib-vanguard';
    ancora.after(host);
    const t = (key, vars) => window.NexoI18n?.t(key, vars, key) || key;
    let estado = null;
    let checado = 0;
    const desenhar = () => { host.innerHTML = render(estado, t); };
    const checar = async () => {
      if (Date.now() - checado < 60000 || estado?.feito) return;
      checado = Date.now();
      try { estado = await bridge.detectVanguard(); } catch { estado = null; }
      desenhar();
    };
    host.addEventListener('click', async (event) => {
      const b = event.target.closest('[data-vanguard="fix"]');
      if (!b) return;
      if (typeof window.setButtonBusy === 'function') window.setButtonBusy(b, true, t('library.vanguard.fixing'));
      let r = null;
      try { r = await bridge.fixVanguard(); } catch { r = null; }
      if (r?.ok) estado = { feito: true, reinicio: Boolean(r.reinicio) };
      else estado = { ...estado, recusado: Boolean(r?.recusado), falhou: !r?.recusado };
      desenhar();
    });
    window.Nexo?.on?.('view', (view) => { if (view === 'library') void checar(); });
    desenhar();
  }

  return { render, mount };
}));
