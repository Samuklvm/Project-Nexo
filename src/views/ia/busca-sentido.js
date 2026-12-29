/*
 * Ajustes → IA → Busca por sentido (v0.11.19): baixar ou remover o modelo que deixa o Cortex achar lembranças pela
 * ideia, e não só pelas mesmas palavras. O download só começa quando a pessoa pede; a conta roda neste PC.
 *
 * render(estado, t, tamanho) é puro (testável); mount() liga depois do cartão das IAs.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.NexoBuscaSentido = api; api.mount(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ERROS = new Set(['hash', 'espaco', 'rede']);
  const RONDA_MS = 1000;
  const MARCA = '<span class="conn-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.4 15.4 20 20M10.5 7.5v6M7.5 10.5h6"/></svg></span>';

  function render(estado, t, tamanho) {
    const e = estado || {};
    const botao = (acao, texto, classe) => `<button class="btn sm ${classe}" type="button" data-sentido="${acao}">${esc(texto)}</button>`;
    let corpo;
    if (e.baixando) {
      const espera = { medida: 'settings.sentido.esperaMedida', jogo: 'settings.sentido.esperaJogo' }[e.espera];
      corpo = `<p class="notes-line" role="status">${esc(t(espera || 'settings.sentido.baixando', { pct: e.pct }))}</p>`
        + `<div class="progress-track slim" role="progressbar" aria-label="${esc(t('settings.sentido.titulo'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Number(e.pct) || 0}"><span data-css="width:${Number(e.pct) || 0}%"></span></div>`
        + `<div class="btn-row">${espera ? botao('seguir', t('settings.sentido.mesmoAssim'), 'ghost') : ''}${botao('cancelar', t('settings.sentido.cancelar'), 'ghost')}</div>`;
    } else if (e.instalado) {
      corpo = `<p class="notes-line">${esc(t('settings.sentido.ligada'))}</p><div class="btn-row">${botao('remover', t('settings.sentido.remover', { tamanho: tamanho(e.bytes) }), 'ghost')}</div>`;
    } else {
      const erro = ERROS.has(e.erro) ? `<p class="notes-line warn">${esc(t(`settings.sentido.erro.${e.erro}`))}</p>` : '';
      corpo = `${erro}<div class="btn-row">${botao('baixar', t(e.pct > 0 ? 'settings.sentido.continuar' : 'settings.sentido.baixar', { tamanho: tamanho(e.bytes) }), 'primary')}</div>`;
    }
    return `<article class="conn-card" data-brand="ia"><header>${MARCA}<div><h4>${esc(t('settings.sentido.titulo'))}</h4><p class="muted">${esc(t('settings.sentido.texto'))}</p></div></header>${corpo}</article>`;
  }

  function mount() {
    if (typeof document === 'undefined') return;
    const bridge = window.nexoDesktop;
    const ancora = document.getElementById('ia-card');
    if (!ancora || !bridge?.iaSentido) return;
    const host = document.createElement('div');
    host.id = 'ia-sentido';
    host.className = 'ia-host';
    (document.getElementById('ia-raiox') || ancora).after(host);
    const I18n = window.NexoI18n;
    let estado = null;
    let relogio = null;
    function mostrar(novo) {
      estado = novo;
      host.innerHTML = render(estado, I18n.t, (n) => I18n.fmtBytes(n));
      clearTimeout(relogio);
      if (estado?.baixando) relogio = setTimeout(() => { void ler(); }, RONDA_MS);
    }
    async function ler() {
      try { mostrar(await bridge.iaSentido()); } catch { /* o app está fechando: fica o que estava na tela */ }
    }
    const ACOES = { baixar: () => bridge.iaSentidoBaixar(), seguir: () => bridge.iaSentidoBaixar(true), cancelar: bridge.iaSentidoCancelar, remover: bridge.iaSentidoRemover };
    host.addEventListener('click', async (event) => {
      const b = event.target.closest('[data-sentido]');
      if (!b) return;
      b.disabled = true;
      try { mostrar(await ACOES[b.dataset.sentido]()); } catch (erro) { b.disabled = false; window.showToast?.(String(erro?.message || erro)); }
    });
    window.Nexo?.on?.('view', (view) => { if (view === 'settings') void ler(); });
    document.addEventListener('nexo:locale-changed', () => { if (estado) mostrar(estado); });
    void ler();
  }

  return { mount, render };
}));
