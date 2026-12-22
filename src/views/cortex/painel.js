/*
 * Cortex · o painel inteiro: desenhar tudo, recarregar da ponte (com fila) e os cliques e teclas da página.
 * Parte de src/views/cortex/.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const {
    GUARDADOS, RESUMO_VISTO, RISK_LABEL, bridge, choose, details, ensureArt, load, lower, panel, pickPact,
    pickRisk, quietOn, readKept, renderBanner, renderBestiary, renderCamara, renderDiscoveries, renderDot,
    renderExtremo, renderList, renderNeeds, renderPacts, renderPage, renderProposals, renderRebootPlan,
    renderState, renderStats, renderTabs, renderToolAsk, renderVigilia, scrollToTarget, showPart
  } = cx;

  function renderAll() {
    renderCamara(); renderVigilia(); renderExtremo();
    renderBanner(); renderState(); renderStats(); renderPacts(); renderTabs(); renderList(); renderPage(); renderBestiary(); renderNeeds(); renderDot(); renderToolAsk(); renderProposals(); renderDiscoveries(); renderRebootPlan();
  }
  Nexo.on?.('imunidade', () => renderDot());
  document.addEventListener('nexo:language-changed', () => {
    if (Nexo.state?.view === 'cortex') renderAll();
  });
  // Troca de idioma (17.2): os pensamentos voltam do principal recontados no idioma novo.
  document.addEventListener('nexo:locale-changed', () => { details.clear(); if (Nexo.state?.view === 'cortex') void refresh(); });

  /* ---------- Atualização ---------- */
  let loading = null; let again = false; let lastTesting = null;
  async function refresh() {
    if (loading) { again = true; return loading; }
    loading = (async () => {
      const page = Nexo.state.view === 'cortex';
      await ensureArt();
      await load({ withDetails: page });
      const testing = cx.stats?.testando || null;
      cx.noteConclusions();
      if (page) {
        renderAll();
        if (cx.scrollAfterRender) { cx.scrollAfterRender = false; requestAnimationFrame(scrollToTarget); } // o topo cresceu: as abas (ou a seção pedida) descem
        if (testing && testing !== lastTesting) cx.burst(panel.querySelector('.cx-spool'), [['spark', 'faisca']]);
      } else renderDot();
      lastTesting = testing;
    })().finally(() => { loading = null; if (again) { again = false; void refresh(); } });
    return loading;
  }
  // Com a página aberta e à vista, o estado do topo se atualiza sozinho (ritmo, teste em andamento, números).
  setInterval(async () => {
    if (Nexo.state?.view !== 'cortex' || document.visibilityState !== 'visible' || loading || !bridge?.cortexStats) return;
    const [stats, rhythm] = await Promise.all([bridge.cortexStats().catch(() => null), bridge.cortexRhythm?.().catch(() => null)]);
    if (stats) cx.stats = stats;
    if (rhythm) cx.rhythm = rhythm;
    renderState(); renderStats(); renderVigilia();
  }, 15000);
  let soonTimer = 0;
  const soon = () => { clearTimeout(soonTimer); soonTimer = setTimeout(refresh, 350); };

  panel.addEventListener('click', async (event) => {
    const target = event.target.closest('button');
    // As salas têm os próprios botões (análise, sessões, laboratório, saúde): data-risk lá é o risco do plano ou do lab.
    if (!target || target.disabled || target.closest('.cx-sala, #cx-parts')) return;
    if (target.dataset.gotoSala) { showPart(target.dataset.gotoSala, { scroll: true }); return; }
    if (target.hasAttribute('data-perm')) { showPart('investigacoes', { scroll: true, anchor: 'cx-pact-t' }); return; }
    if (target.hasAttribute('data-quiet')) {
      const on = !quietOn();
      cx.keptOpen = false;
      await choose({ semInterrupcoes: on }, on ? t('cortex.painel.semInterrupcoesNaoChamo') : t('cortex.painel.prontoVolteiAvisarQuando'));
      renderState(); renderVigilia(); renderToolAsk(); renderDot();
      return;
    }
    if (target.hasAttribute('data-kept')) { cx.keptOpen = !cx.keptOpen; renderToolAsk(); return; }
    if (target.hasAttribute('data-resumo-ok')) {
      try {
        const ate = cx.settings?.semInterrupcoes?.ultimo?.ate || Date.now();
        localStorage.setItem(RESUMO_VISTO, String(ate));
        localStorage.setItem(GUARDADOS, JSON.stringify(readKept().filter((k) => k.at > ate)));
      } catch { /* sem armazenamento: aparece de novo */ }
      renderToolAsk();
      return;
    }
    if (target.dataset.pact) { pickPact(target.dataset.pact); return; }
    if (target.dataset.risk) { pickRisk(target.dataset.risk); return; }
    if (target.hasAttribute('data-consent-cancel')) { cx.pendingRisk = null; cx.pactNote = ''; renderPacts(); return; }
    if (target.hasAttribute('data-consent-go')) {
      const phrase = fraseDoRisco(panel.querySelector('#cx-consent')?.value || '');
      choose({ permission: 'pedir', maxRisk: cx.pendingRisk, consent: phrase }, t('cortex.inv.teto', { nivel: lower(RISK_LABEL[cx.pendingRisk] || '') }));
      return;
    }
    if (target.dataset.tab) { cx.tab = target.dataset.tab; cx.selected = null; renderTabs(); renderList(); renderPage(); return; }
    if (target.dataset.answer) {
      const inv = Number(target.dataset.inv);
      const yes = target.dataset.answer === 'yes';
      setButtonBusy(target, true, yes ? t('cortex.painel.combinado') : t('cortex.painel.tudoBem'));
      try {
        const result = await (yes ? bridge.cortexApprove(inv) : bridge.cortexDeny(inv));
        showToast(result?.ok ? (yes ? t('cortex.painel.combinadoCortexTestaQuando') : t('cortex.painel.tudoBemCortexNao')) : result?.reason || t('cortex.painel.essePedidoJaNao'));
      } catch (error) { showToast(error.message || t('cortex.painel.naoConseguiResponderPedido')); }
      details.delete(inv);
      await refresh();
      return;
    }
    if (target.dataset.inv) { cx.selected = Number(target.dataset.inv); renderList(); renderPage(); }
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.id === 'cx-consent') { event.preventDefault(); panel.querySelector('[data-consent-go]')?.click(); return; }
    if (event.target.closest?.('.cx-sala')) return;
    // Grupos de escolha (pacto e modos do extremo): setas e Home/End andam entre as opções e levam o Tab junto
    // (roving tabindex: só uma opção do grupo fica na ordem do Tab). Escolher continua sendo Espaço/Enter.
    const option = event.target.closest?.('.cx-pact, .cx-ext-modos [role="radio"]');
    if (!option || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const group = option.closest('[role="radiogroup"]') || panel;
    const all = [...group.querySelectorAll(option.matches('.cx-pact') ? '.cx-pact' : '[role="radio"]')].filter((b) => !b.disabled);
    if (!all.length) return;
    const i = all.indexOf(option);
    const next = event.key === 'Home' ? all[0] : event.key === 'End' ? all[all.length - 1] : all[(i + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length];
    for (const b of all) b.tabIndex = b === next ? 0 : -1;
    next.focus();
  });
  Object.assign(cx, { refresh, soon });
})();
