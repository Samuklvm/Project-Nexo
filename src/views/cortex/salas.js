/*
 * Cortex · navegação entre as salas em abas (Conversa, Investigações, Análise e otimização, Sessões, Laboratório e
 * Saúde): a sala aberta é anunciada pelo evento 'sala', Nexo.inSala(id) e Nexo.showCortexPart.
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { $id, panel } = cx;

  /* ---------- Salas (abas): Conversa | Investigações | Análise e otimização | Sessões | Laboratório | Saúde ---------- */
  // 0.11.17 (item 20): a Conversa é a tela principal do Cortex (abre nela); as outras salas ficam a um clique.
  const PARTS = ['conversa', 'investigacoes', 'analise', 'sessoes', 'laboratorio', 'saude'];
  cx.part = 'conversa';
  /** Mostra uma sala; com scroll, rola até as abas (vindo de um atalho de outra página: "Analisar", "Ver sessão"…). */
  cx.scrollAfterRender = false; // vindo de um atalho: rola de novo depois que o topo encher (m-8)
  let scrollTarget = null; // id de uma seção dentro da sala (Nexo.go(view, { anchor })): o atalho rola até ela, não até as abas
  function scrollToParts() {
    const nav = $id('cx-parts');
    const stage = $id('stage');
    if (nav && stage) stage.scrollTo({ top: Math.max(0, stage.scrollTop + nav.getBoundingClientRect().top - stage.getBoundingClientRect().top - 12), behavior: 'auto' });
  }
  /** Rola até a seção pedida pelo atalho (se ela existir e estiver visível) ou, sem ela, até as abas. */
  function scrollToTarget() {
    const el = scrollTarget ? $id(scrollTarget) : null;
    const stage = $id('stage');
    if (el && stage && el.offsetParent !== null) stage.scrollTo({ top: Math.max(0, stage.scrollTop + el.getBoundingClientRect().top - stage.getBoundingClientRect().top - 16), behavior: 'auto' });
    else scrollToParts();
  }
  /*
   * A sala aberta é anunciada uma vez por troca (evento 'sala'), para os módulos que moram nela acordarem: o Nexo.go de
   * um atalho troca a página e a aba no mesmo instante, então os dois pedidos viram um só (microtarefa).
   */
  let announcing = false;
  function announce() {
    if (announcing) return;
    announcing = true;
    queueMicrotask(() => { announcing = false; if (Nexo.state.view === 'cortex') Nexo.emit?.('sala', cx.part); });
  }
  /** A barra lateral no tom da sala (o Laboratório leva a seda vermelha do risco). */
  function railTone() {
    if (Nexo.state.view === 'cortex' && window.NexoRailTheme) document.body.dataset.railTheme = window.NexoRailTheme.themeFor('cortex', cx.part);
  }
  function showPart(next, { scroll = false, focus = false, anchor = null } = {}) {
    if (!PARTS.includes(next)) return;
    cx.part = next;
    for (const id of PARTS) {
      const tabEl = $id(`cx-part-${id}`);
      const box = $id(`cx-${id}`);
      const on = id === cx.part;
      tabEl?.setAttribute('aria-selected', String(on));
      tabEl?.setAttribute('tabindex', on ? '0' : '-1');
      if (box) box.hidden = !on;
    }
    panel.dataset.part = cx.part;
    railTone();
    try { if (cx.scene.on) cx.setSceneRoom(cx.part); else cx.ensureScene(); } catch { /* o cenário ainda não foi criado (abertura da página) */ }
    if (focus) $id(`cx-part-${cx.part}`)?.focus();
    if (focus || scroll) $id(`cx-part-${cx.part}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); // aba fora da faixa (abas com rolagem)
    if (scroll) { scrollTarget = anchor || null; scrollToTarget(); cx.scrollAfterRender = true; }
    try { cx.renderCamara(); cx.renderVigilia(); } catch { /* a página ainda está abrindo */ }
    Nexo.emit?.('cortex-part', cx.part);
    announce();
  }
  Nexo.showCortexPart = showPart;
  Nexo.cortexPart = () => cx.part;
  Nexo.inSala = (id) => Nexo.state.view === 'cortex' && cx.part === id;
  Nexo.on?.('view', (view) => { if (view === 'cortex') { railTone(); announce(); } });
  Nexo.on?.('conversa', () => { if (cx.part === 'conversa') { try { cx.renderCamara(); } catch { /* a página ainda está abrindo */ } } });
  $id('cx-parts')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-cx-part]');
    if (button) showPart(button.dataset.cxPart);
  });
  $id('cx-parts')?.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const i = PARTS.indexOf(cx.part);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? PARTS.length - 1 : (i + (event.key === 'ArrowLeft' ? -1 : 1) + PARTS.length) % PARTS.length;
    showPart(PARTS[next], { focus: true });
  });
  Object.assign(cx, { scrollToTarget, showPart });
})();
