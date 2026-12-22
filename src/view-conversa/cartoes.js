/*
 * Cartões das ações da IA (0.11.17, itens 22 a 26): parte de src/view-conversa.js. A IA opera o app e o PC por
 * ferramentas com schema (electron/ia-tools/); cada pedido vira um cartão embaixo da resposta, com o que fez, o que
 * MEDIU e os botões que a matriz de confirmação pede:
 *   pendente  -> Confirmar / Recusar (nada roda antes do clique)
 *   feito     -> Desfazer (1 clique), quando a ação guardou a volta
 *   navegar   -> Abrir (a tela já leva lá quando a resposta chega)
 * Toda mudança feita (reversível ou destrutiva) entra no Diário (src/journal.js), com quem autorizou.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/cartoes'] = function instalar(ctx) {
  const { bridge, has, why } = ctx;
  const tr = (key, vars) => window.NexoI18n.t(`cortex.conversa.${key}`, vars);
  const ESTADOS = {
    feito: () => tr('acao.feito'), falhou: () => tr('acao.falhou'),
    pendente: () => tr('acao.pendente'), recusado: () => tr('acao.recusado'),
    desfeito: () => tr('acao.desfeito'), bloqueado: () => tr('acao.bloqueado')
  };
  const CLASSES = {
    leitura: () => tr('classe.leitura'), reversivel: () => tr('classe.reversivel'),
    destrutiva: () => tr('classe.destrutiva')
  };
  const toolName = (name) => { const nome = tr(`tool.${name}`); return nome.startsWith('cortex.') ? name.replace(/_/g, ' ') : nome; };
  const busyCards = new Set(); // cartões com um clique em andamento (o botão fica desligado)

  function card(a, i) {
    const busy = busyCards.has(a.id);
    const btn = (op, label, extra = '') => `<button class="btn sm${extra}" type="button" data-cv-acao="${i}:${escapeHtml(a.id)}:${op}"${busy ? ' disabled' : ''}>${label}</button>`;
    const buttons = [
      a.estado === 'pendente' ? btn('confirmar', tr('btn.confirmar'), ' primary') + btn('recusar', tr('btn.recusar')) : '',
      a.estado === 'feito' && a.desfazer ? btn('desfazer', tr('btn.desfazer')) : '',
      a.navegar ? `<button class="btn sm" type="button" data-cv-navegar="${i}:${escapeHtml(a.id)}">${tr('btn.abrir')}</button>` : ''
    ].join('');
    const medido = a.medido ? `<p class="cv-acao-medido"><b>${escapeHtml(window.NexoI18n.fmtNumber(a.medido.valor))}</b> ${escapeHtml(a.medido.unidade)}</p>` : '';
    return `<article class="cv-acao is-${a.estado}" data-classe="${a.classe}">
      <header><span class="cv-acao-dot" aria-hidden="true"></span><b>${escapeHtml(toolName(a.tool))}</b><small>${escapeHtml(CLASSES[a.classe]?.() || '')}</small><em>${escapeHtml(ESTADOS[a.estado]?.() || a.estado)}</em></header>
      ${a.resumo ? `<p>${escapeHtml(a.resumo)}</p>` : ''}${medido}${buttons ? `<div class="cv-acao-btns">${buttons}</div>` : ''}
    </article>`;
  }
  /** Os cartões de uma resposta (i = a posição da fala na conversa). */
  function acoesHtml(m, i) {
    const list = Array.isArray(m?.acoes) ? m.acoes : [];
    return list.length ? `<div class="cv-acoes" aria-label="${escapeHtml(tr('titulo'))}">${list.map((a) => card(a, i)).join('')}</div>` : '';
  }

  function navigate(nav) {
    if (!nav || typeof nav.view !== 'string') return;
    if (nav.view === 'cortex' && nav.part) Nexo.showCortexPart?.(nav.part, { scroll: true }); else Nexo.go?.(nav.view);
    if (nav.anchor) setTimeout(() => { const el = document.getElementById(nav.anchor); if (el) Nexo.spotlight?.(el); }, 250);
  }

  function journal(a, how) {
    if (!a || a.estado !== 'feito' || a.classe === 'leitura') return;
    try {
      Nexo.journal?.record?.({
        actionId: `ia:${a.tool}`, title: toolName(a.tool), risk: a.classe === 'destrutiva' ? 'medio' : 'baixo', reversible: Boolean(a.desfazer),
        before: a.desfazer || null, after: a.args || null, detail: a.resumo || '', authorization: how
      });
    } catch { /* o Diário é opcional */ }
  }

  /** A resposta chegou: o que rodou sozinho entra no Diário e a primeira navegação pedida leva a tela até lá. */
  function afterReply(m) {
    const list = Array.isArray(m?.acoes) ? m.acoes : [];
    for (const a of list) journal(a, tr('diario.sozinho'));
    const nav = list.find((a) => a.estado === 'feito' && a.navegar);
    if (nav) navigate(nav.navegar);
  }

  async function answer(i, id, op) {
    const convId = ctx.data.conv?.id;
    if (!convId || !has('conversaAcao') || busyCards.has(id)) return;
    busyCards.add(id);
    ctx.render();
    try {
      const out = await bridge.conversaAcao(convId, i, id, op);
      ctx.take(out);
      if (op === 'confirmar') journal(out.acao, tr('diario.pessoa'));
      if (op === 'desfazer' && out.acao?.estado === 'desfeito') showToast?.(tr('desfeito'));
      if (out.acao?.estado === 'feito' && out.acao.navegar) navigate(out.acao.navegar);
    } catch (error) { showToast?.(why(error)); }
    finally { busyCards.delete(id); ctx.render(); }
  }

  ctx.box.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-cv-acao]');
    if (btn) {
      const [i, id, op] = btn.dataset.cvAcao.split(':');
      void answer(Number(i), id, op);
      return;
    }
    const nav = event.target.closest('[data-cv-navegar]');
    if (nav) {
      const [i, id] = nav.dataset.cvNavegar.split(':');
      navigate(ctx.msgs()[Number(i)]?.acoes?.find((a) => a.id === id)?.navegar);
    }
  });

  Object.assign(ctx, { acoesHtml, afterReply });
};
