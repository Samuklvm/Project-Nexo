/*
 * Cortex · o começo: atalho na paleta, jogo em primeiro plano e a janela da primeira escolha (uma vez por abertura).
 * Parte de src/views/cortex/ (a última a carregar).
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { Page, artClasses, bridge, corners, ensureArt, has, refresh, renderDot, spoolArt } = cx;
  Nexo.commands?.push({ label: 'Ir para o Cortex', hint: 'Página', run: () => Nexo.go('cortex') });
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

  /* ---------- Primeira escolha: em toda abertura, até a pessoa escolher ---------- */
  // Espera sem limite: o app pode abrir escondido na bandeja (iniciar com o sistema) e a janela de perfil pode
  // demorar. Tenta de novo quando a janela fica visível e quando o #modal-root esvazia; confere a escolha logo antes.
  let firstShowing = false;
  let firstDone = false; // já apareceu nesta abertura (escolhendo ou fechando): só volta na próxima
  let firstChecking = false;
  const modalRoot = document.getElementById('modal-root');
  const modalOpen = () => Boolean(modalRoot?.childElementCount);
  async function firstRun() {
    if (firstShowing || firstDone || firstChecking || document.hidden || modalOpen() || !has('cortexSettings') || !has('cortexSetSettings')) return;
    firstChecking = true; // a verificação inteira (duas leituras e a arte) conta: duas chamadas nunca abrem duas janelas
    try {
      const read = async () => { try { return await bridge.cortexSettings(); } catch { return null; } };
      const ok = (settings) => Page.canShowFirst({ hidden: document.hidden, modalOpen: modalOpen(), settings, showing: firstShowing || firstDone });
      if (!ok(await read())) return;
      await ensureArt();
      // Durante a espera pela arte outra janela pode ter aberto, ou a escolha pode ter sido feita em outro lugar: relê.
      let fresh = null;
      try { fresh = await bridge.cortexSettings(); } catch { fresh = null; }
      if (!Page.canShowFirst({ hidden: document.hidden, modalOpen: modalOpen(), settings: fresh, showing: firstShowing || firstDone })) return;
      showFirst(Page.firstRun(fresh), fresh);
    } finally { firstChecking = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(firstRun, 1200); });
  if (modalRoot) new MutationObserver(() => { if (!modalOpen()) setTimeout(firstRun, 900); }).observe(modalRoot, { childList: true });
  function showFirst(plan, current) {
    const root = document.getElementById('modal-root') || document.body;
    const back = document.createElement('div');
    back.className = ['cx-first', ...artClasses()].join(' ');
    const on = plan.recommendedOn;
    const why = 'A conversa com a IA na nuvem já está disponível quando conectada e é opcional: ela não é necessária para o Cortex executar estes testes locais.';
    const reco = '<span class="cx-reco">Recomendado</span>';
    back.innerHTML = `<div class="cx-first-card" role="dialog" aria-modal="true" aria-labelledby="cx-first-t" aria-describedby="cx-first-d">${corners()}
      <button type="button" class="cx-first-close" data-first="close" aria-label="Fechar sem escolher">×</button>
      <div class="cx-first-spool" aria-hidden="true">${spoolArt()}</div>
      <p class="cx-first-pre">O cérebro do Nexo</p>
      <h2 id="cx-first-t">Deixar o Nexo testar ajustes sozinho?</h2>
      <i class="cx-first-orn" aria-hidden="true"></i>
      <div id="cx-first-d"><p class="cx-first-lead">O Cortex investiga por que o PC fica lento. Às vezes, para provar uma causa, ele precisa testar um ajuste e medir a diferença.</p>
      <ul><li>Só ajustes de risco baixo.</li><li>Os testes automáticos só começam com o PC parado e sem jogo; se você voltar, o Cortex interrompe.</li><li>Ao terminar, o ajuste volta ao original; se a restauração falhar, o Nexo avisa.</li><li>Sem limite diário de testes. Verificações profundas e manutenções seguem os próprios intervalos.</li></ul>
      <p class="cx-first-why">${why}</p></div>
      <div class="cx-first-actions"><span class="cx-choice">${on ? '' : reco}<button type="button" class="cx-btn${on ? ' ghost' : ''}" data-first="off">Deixar desligado</button></span><span class="cx-choice">${on ? reco : ''}<button type="button" class="cx-btn${on ? '' : ' ghost'}" data-first="on">Deixar ligado</button></span></div>
      <p class="cx-first-foot">Dá para mudar a qualquer hora na página do Cortex.</p></div>`;
    const previous = document.activeElement;
    firstShowing = true;
    const close = () => {
      firstShowing = false; firstDone = true;
      document.removeEventListener('keydown', onKey, true);
      back.classList.add('out');
      setTimeout(() => back.remove(), 220);
      previous?.focus?.();
    };
    const onKey = (event) => {
      if (!back.isConnected) { firstShowing = false; document.removeEventListener('keydown', onKey, true); return; } // outra janela tomou o lugar
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key === 'Tab') {
        const focusable = [...back.querySelectorAll('button')];
        const index = focusable.indexOf(document.activeElement);
        event.preventDefault();
        focusable[(index + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length].focus();
      }
    };
    back.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-first]')?.dataset.first;
      if (!action) return;
      if (action === 'close') { close(); return; } // fechar sem escolher: mantém o padrão, não grava, pergunta na próxima abertura
      const permission = action === 'on' ? 'sozinho' : 'observar';
      back.querySelectorAll('button').forEach((button) => { button.disabled = true; });
      try {
        const result = await bridge.cortexSetSettings({ permission });
        if (result?.ok) { cx.settings = result.settings || cx.settings; showToast(action === 'on' ? 'Pronto: o Cortex pode testar ajustes de risco baixo com o PC parado.' : 'Pronto: o Cortex só observa. Dá para mudar na página dele.'); }
        else showToast(result?.reason || 'Não consegui guardar a escolha agora. Ela aparece de novo na próxima abertura.');
      } catch (error) { showToast(error.message || 'Não consegui guardar a escolha agora.'); }
      close();
      if (Nexo.state.view === 'cortex') refresh();
    });
    document.addEventListener('keydown', onKey, true);
    root.append(back);
    back.querySelector(`[data-first="${on ? 'on' : 'off'}"]`)?.focus();
  }
  setTimeout(() => firstRun(), 3200);
  setTimeout(() => { if (Nexo.state.view !== 'cortex') refresh(); }, 2600); // o ponto na barra
})();
