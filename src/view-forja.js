/*
 * O selo "Forja fria" na tela (v0.11.20, item 38): na página do jogo e no relatório da sessão. A conta é do processo
 * principal (electron/imunidade/forja.cjs); aqui só o texto. Sem resposta, nada aparece.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = typeof desktopBridge !== 'undefined' ? desktopBridge : window.nexoDesktop;

  const ler = (jogo) => Promise.resolve(bridge?.imunidadeForja?.(jogo)).catch(() => null);
  const html = (selo) => {
    const dica = t(`imunidade.forja.${selo.motivo}`, { total: selo.total });
    return `<span class="chip forja-fria" title="${escapeHtml(dica)}">${escapeHtml(t('imunidade.forja.selo', { feitas: selo.feitas, total: selo.total }))}</span>`;
  };

  window.NexoForja = {
    ler,
    /** No relatório: a partida desta sessão foi a número `feitas + 1` desde a troca. */
    frase: (selo) => (selo ? `<p class="notes-line">${escapeHtml(t(`imunidade.forja.sessao.${selo.motivo}`, { vez: selo.feitas + 1, total: selo.total }))}</p>` : ''),
    async preencher(lugar, jogo) {
      const selo = lugar && await ler(jogo);
      if (selo && lugar.isConnected) lugar.innerHTML = html(selo);
    }
  };
})();
