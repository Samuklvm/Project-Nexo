/*
 * Pensamento do Cortex, convites e a lista: parte de src/view-conversa.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/pensamento'] = function instalar(ctx) {
  const {
    $, C, I, SIGIL, bridge, form, greet, has, hm, ideas, input, lastUserIndex, list, log, msgs, off, pad, reduce,
    room, row, scroller, search, send, stepText, thinkBlock, toHtml, tool, whole, why
  } = ctx;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  /* ---------- Fase 3: pensamento em repouso, humor e convites ---------- */
  function renderMood() {
    const el = $('cv-mood');
    if (!el) return;
    const h = ctx.mind?.humor;
    el.hidden = !h || !h.humor;
    if (el.hidden) return;
    el.textContent = t('cortex.conversa.ui.humor', { humor: h.humor });
    el.title = t('cortex.conversa.ui.humorDica');
  }
  function renderInvites() {
    const host = $('cv-invite');
    if (!host) return;
    const itens = Array.isArray(ctx.invites?.itens) ? ctx.invites.itens : [];
    const testing = ctx.testingInv != null || ctx.invites?.testando;
    host.hidden = !itens.length && !testing;
    if (host.hidden) { host.innerHTML = ''; return; }
    if (testing) {
      host.innerHTML = `<div class="cv-inv is-running"><div><strong>${t('cortex.conversa.inv.testando')}</strong><p>${t('cortex.conversa.inv.testandoTexto')}</p></div><div class="cv-inv-acts"><button type="button" class="btn sm" data-cv="parar-teste">${t('cortex.conversa.inv.parar')}</button></div></div>`;
      return;
    }
    const x = itens[0];
    const more = itens.length > 1 ? `<small class="cv-inv-more">${itens.length === 2 ? t('cortex.conversa.inv.maisUm') : t('cortex.conversa.inv.mais', { n: itens.length - 1 })}</small>` : '';
    if (x.tipo === 'colateral') {
      host.innerHTML = `<div class="cv-inv"><div><strong>${t('cortex.conversa.inv.duvida')}</strong><p>${escapeHtml(x.texto)}</p></div><div class="cv-inv-acts"><button type="button" class="btn sm primary" data-cv-col="${escapeHtml(x.knob)}" data-resp="tudo-bem">${t('cortex.conversa.inv.tudoBem')}</button><button type="button" class="btn sm" data-cv-col="${escapeHtml(x.knob)}" data-resp="importa">${t('cortex.conversa.inv.importa')}</button>${more}</div></div>`;
      return;
    }
    // O essencial fica à vista (por que, o que muda e quanto dura); o resto abre em Detalhes.
    const row = (key, value) => `<dt>${t(`cortex.conversa.inv.${key}`)}</dt><dd>${escapeHtml(value)}</dd>`;
    const act = (esc, tone) => `<button type="button" class="btn sm ${tone}" data-cv-inv="${Number(x.inv)}" data-esc="${esc}">${t(`cortex.conversa.inv.${esc}`)}</button>`;
    host.innerHTML = `<div class="cv-inv"><div><strong>${t('cortex.conversa.inv.posso')}</strong><p>${escapeHtml(x.objetivo)} ${escapeHtml(x.alteracoes)}</p></div>
      <div class="cv-inv-acts">${act('agora', 'primary')}${act('depois', '')}${act('nao', 'ghost')}</div>
      <details><summary>${t('cortex.conversa.inv.detalhes', { tempo: escapeHtml(x.duracao) })}${more}</summary><dl>${row('alvo', x.alvo)}${row('volta', x.volta)}</dl></details></div>`;
  }
  ctx.mindAt = 0;

  const welcome = () => `<li class="cv-msg cv-cortex cv-hello">${SIGIL}<div><h3>${t('cortex.conversa.ola', { saudacao: greet() })}</h3><p>${t('cortex.conversa.olaTexto')}</p></div></li>`;

  /* ---------- A barra das conversas ---------- */
  function daysAgo(at) {
    const d = new Date(at); const today = new Date();
    return Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  }
  function when(at) {
    if (!at) return '';
    const d = new Date(at); const days = daysAgo(at);
    if (days <= 0) return hm(at);
    if (days === 1) return t('cortex.conversa.quando.ontem');
    if (days < 7) return t('cortex.conversa.quando.dias', { n: days });
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  /** Em que pedaço da lista a conversa cai: fixadas, hoje, ontem, últimos 7 dias ou mais antigas. */
  function groupOf(c) {
    if (c.fixada) return t('cortex.conversa.grupo.fixadas');
    const days = c.at ? daysAgo(c.at) : 0;
    if (days <= 0) return t('cortex.conversa.grupo.hoje');
    if (days === 1) return t('cortex.conversa.grupo.ontem');
    return days < 7 ? t('cortex.conversa.grupo.semana') : t('cortex.conversa.grupo.antigas');
  }
  function mindHtml() {
    const itens = Array.isArray(ctx.mind?.itens) ? ctx.mind.itens.slice(0, 4) : [];
    if (!itens.length) return '';
    const item = (x) => x.tipo === 'preparada'
      ? `<li><small>${t('cortex.conversa.mente.preparada', { quando: escapeHtml(when(x.at)) })}</small><p><b>${escapeHtml(x.pergunta || t('cortex.conversa.mente.provavel'))}</b> ${escapeHtml(x.texto)}</p>${x.pergunta ? `<button type="button" class="btn sm" data-cv-idea="${escapeHtml(x.pergunta)}">${t('cortex.conversa.mente.perguntar')}</button>` : ''}</li>`
      : `<li><small>${t('cortex.conversa.mente.reflexao', { quando: escapeHtml(when(x.at)) })}</small><p>${escapeHtml(x.texto)}</p></li>`;
    return `<li class="cv-mind"><h4>${t('cortex.conversa.mente.titulo')}</h4><ul>${itens.map(item).join('')}</ul></li>`;
  }
  function renderList() {
    const q = search.value.trim().toLowerCase();
    const items = ctx.data.convs.filter((c) => !q || c.titulo.toLowerCase().includes(q));
    if (!items.length) { list.innerHTML = `<li class="cv-side-empty">${q ? t('cortex.conversa.lista.nada') : t('cortex.conversa.lista.vazia')}</li>`; return; }
    let group = '';
    const item = (c) => {
      const on = c.id === ctx.data.conv?.id;
      const armed = ctx.armedDelete && ctx.armedDelete.id === c.id && ctx.armedDelete.until > Date.now();
      if (ctx.editing === c.id) return `<li class="cv-side-item is-on"><input class="cv-rename" data-cv-rename="${escapeHtml(c.id)}" value="${escapeHtml(c.titulo)}" maxlength="80" aria-label="${t('cortex.conversa.lista.novoNome')}" /></li>`;
      return `<li class="cv-side-item${on ? ' is-on' : ''}${ctx.data.busy === c.id ? ' is-busy' : ''}${c.fixada ? ' is-pinned' : ''}"><button class="cv-side-open" type="button" data-cv-open="${escapeHtml(c.id)}"${on ? ' aria-current="true"' : ''}><span>${c.fixada ? `<i class="cv-pin-mark" title="${t('cortex.conversa.lista.fixada')}">${I.pin}</i>` : ''}${escapeHtml(c.titulo)}</span><small>${escapeHtml(when(c.at))}</small></button>
        <span class="cv-side-acts">${tool(`data-cv-pin="${escapeHtml(c.id)}"`, I.pin, c.fixada ? t('cortex.conversa.lista.desafixar') : t('cortex.conversa.lista.fixar'), Boolean(c.fixada))}${tool(`data-cv-edit="${escapeHtml(c.id)}"`, I.pen, t('cortex.conversa.lista.renomear'))}${tool(`data-cv-del="${escapeHtml(c.id)}"`, I.trash, armed ? t('cortex.conversa.lista.apagarSim') : t('cortex.conversa.lista.apagar'), armed)}</span></li>`;
    };
    list.innerHTML = items.map((c) => {
      const name = groupOf(c);
      const head = name === group ? '' : `<li class="cv-side-group">${escapeHtml(name)}</li>`;
      group = name;
      return head + item(c);
    }).join('');
    const field = list.querySelector('.cv-rename');
    if (field) { field.focus(); field.select(); }
  }

  function scrollToEnd() {
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduce.matches || Nexo.effectsLite ? 'auto' : 'smooth' });
  }

  /** A resposta sendo escrita: o raciocínio já recolhido, o texto até agora com um cursor no fim e, se o modelo trocou no meio, o aviso. */
  function liveRow() {
    const swap = ctx.step?.step === 'retomando' ? `<p class="cv-cut cv-shimmer">${escapeHtml(stepText(ctx.step))}</p>` : '';
    return `<li class="cv-msg cv-cortex cv-live" aria-live="off">${SIGIL}${thinkBlock('live', ctx.thought, (ctx.thinkEnd || Date.now()) - ctx.thinkAt)}<div class="cv-text">${toHtml(ctx.live)}</div>${swap}</li>`;
  }
  /** Ainda raciocinando, sem texto: "Pensando… N s" (o tempo conta) com o raciocínio que já chegou, recolhido. */
  function thinkingRow() {
    return `<li class="cv-msg cv-cortex cv-thinking-live" aria-live="off">${SIGIL}${thinkBlock('live', ctx.thought, Date.now() - ctx.thinkAt, true)}</li>`;
  }
  function tickThink() {
    const clock = log.querySelector('.cv-think.is-live .cv-think-time');
    if (clock) clock.textContent = whole(Date.now() - ctx.thinkAt);
  }
  function stopTick() { if (ctx.thinkTick) { clearInterval(ctx.thinkTick); ctx.thinkTick = 0; } }

  /* ---------- O provedor da conversa (automático ou um conectado) ---------- */
  function pickOptions() {
    const out = [];
    for (const p of ctx.iaState?.providers || []) if (p.connected && !p.invalid) out.push({ id: p.id, label: p.name });
    if (ctx.iaState?.byok?.capUsd > 0) for (const p of ctx.iaState?.paidKeys || []) if (p.connected && !p.invalid) out.push({ id: p.id, label: t('cortex.conversa.quem.pago', { name: p.name }) });
    return out;
  }
  function renderPick() {
    const pick = $('cv-pick');
    if (!pick) return;
    const opts = pickOptions();
    const cur = ctx.data.conv?.modelo || 'auto';
    pick.hidden = !opts.length || !has('conversaModel');
    pick.disabled = ctx.busy;
    const html = `<option value="auto">${t('cortex.conversa.quem.auto')}</option>${opts.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('')}${cur !== 'auto' && !opts.some((o) => o.id === cur) ? `<option value="${escapeHtml(cur)}">${t('cortex.conversa.quem.fora', { name: escapeHtml(cur) })}</option>` : ''}`;
    if (pick.dataset.html !== html) { pick.innerHTML = html; pick.dataset.html = html; }
    pick.value = cur;
  }

  function placeholder(count) {
    if (ctx.redo) return t('cortex.conversa.caixa.editar');
    return count ? t('cortex.conversa.caixa.responder') : t('cortex.conversa.caixa.perguntar');
  }
  const TIERS = { local: () => t('cortex.conversa.tier.local'), pago: () => t('cortex.conversa.tier.pago') };
  const tierText = (via) => (TIERS[via] ? TIERS[via]() : t('cortex.conversa.tier.gratis'));
  /** O que ele está fazendo; o modelo fica só na caixa, para o nome não aparecer duas vezes. */
  function stateText() {
    if (!ctx.busy) return t('cortex.conversa.estado.pronto');
    return ctx.live ? t('cortex.conversa.estado.escrevendo') : t('cortex.conversa.estado.pensando');
  }
  function render({ scroll = false } = {}) {
    const ready = has('conversaSend');
    off.hidden = ctx.connected !== false && ready;
    room.hidden = !off.hidden;
    if (!ready) { off.innerHTML = `<div class="cv-silence"><p>${t('cortex.conversa.off.desktop')}</p></div>`; return; }
    if (ctx.connected === false) {
      off.innerHTML = `<div class="cv-silence">${SIGIL}
        <h3>${t('cortex.conversa.off.titulo')}</h3>
        <p>${t('cortex.conversa.off.texto')}</p>
        <p>${t('cortex.conversa.off.privado')}</p></div>`;
      return;
    }
    const every = msgs();
    // Editando a última pergunta: enquanto a nova vai, a antiga e a resposta dela saem da tela (como no Claude).
    const all = ctx.busy && ctx.redo && lastUserIndex(every) >= 0 ? every.slice(0, lastUserIndex(every)) : every;
    const items = all.map((m, i) => row(m, i, all));
    if (ctx.busy) {
      if (ctx.pendingQuestion) items.push(row({ role: 'user', text: ctx.pendingQuestion, at: Date.now() }, -1, all));
      items.push(ctx.live ? liveRow() : ctx.thought ? thinkingRow() : `<li class="cv-msg cv-cortex cv-thinking">${SIGIL}<p class="cv-shimmer">${escapeHtml(stepText(ctx.step))}</p></li>`);
    }
    const empty = !all.length && !ctx.busy;
    room.classList.toggle('is-empty', empty);
    // O raciocínio ao vivo tem rolagem própria: guarda onde a pessoa estava nele antes de redesenhar (0.11.18).
    const antes = log.querySelector('.cv-think.is-live .cv-think-body, .cv-live .cv-think-body');
    const onde = antes ? { top: antes.scrollTop, fim: antes.scrollHeight - antes.scrollTop - antes.clientHeight < 24 } : null;
    log.innerHTML = (empty ? welcome() + mindHtml() : '') + items.join('');
    const depois = onde && log.querySelector('.cv-think.is-live .cv-think-body, .cv-live .cv-think-body');
    if (depois) depois.scrollTop = onde.fim ? depois.scrollHeight : onde.top;
    ideas.hidden = !empty;
    ideas.innerHTML = C.SUGESTOES.map((q) => `<button type="button" class="btn sm cv-idea" data-cv-idea="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('');
    $('cv-title').textContent = ctx.data.conv?.id ? ctx.data.conv.titulo : t('cortex.conversa.ui.nova');
    // O botão de enviar vira "parar" enquanto o Cortex pensa (como no chat do Claude).
    send.innerHTML = ctx.busy ? I.stop : I.enter;
    send.classList.toggle('is-stop', ctx.busy);
    const tr = (key, fallback) => window.NexoI18n?.t(`cortex.conversa.${key}`, fallback) || fallback;
    send.setAttribute('aria-label', ctx.busy ? tr('pararResposta', 'Parar a resposta') : tr('perguntar', 'Perguntar'));
    send.title = ctx.busy ? tr('parar', 'Parar') : tr('perguntarEnter', 'Perguntar (Enter)');
    send.disabled = !ctx.busy && !input.value.trim();
    input.disabled = ctx.busy;
    input.placeholder = placeholder(all.length);
    form.classList.toggle('is-editing', ctx.redo && !ctx.busy);
    $('cv-export')?.toggleAttribute('hidden', !all.length || ctx.busy);
    renderPick();
    const lastReply = [...all].reverse().find((m) => m.role === 'assistant');
    const model = lastReply?.model || ctx.iaState?.recommended?.id;
    const name = model ? C.modelName(model) : 'Cortex';
    $('cv-model').textContent = name;
    $('cv-tier').textContent = tierText(lastReply?.via);
    $('cv-chip-text').textContent = stateText();
    $('cv-chip').classList.toggle('is-busy', ctx.busy);
    renderList();
    if (scroll) requestAnimationFrame(empty ? () => { scroller.scrollTop = 0; } : scrollToEnd); // conversa vazia começa pela saudação
  }
  async function loadMind() {
    ctx.mindAt = Date.now();
    const [m, c] = await Promise.all([has('cortexRepouso') ? bridge.cortexRepouso().catch(() => null) : null, has('cortexConvites') ? bridge.cortexConvites().catch(() => null) : null]);
    if (m) ctx.mind = m;
    if (c) ctx.invites = c;
    renderMood(); renderInvites();
    if (!msgs().length && !ctx.busy) render();
  }
  async function answerInvite(inv, escolha) {
    if (escolha === 'agora') {
      ctx.testingInv = inv; renderInvites();
      try {
        const r = await bridge.cortexConvite(inv, 'agora');
        showToast?.(r?.ok ? t('cortex.conversa.inv.pronto') : t('cortex.conversa.inv.naoTestei', { motivo: r?.reason || t('cortex.conversa.inv.travas') }));
      } catch (e) { showToast?.(why(e)); } finally { ctx.testingInv = null; void loadMind(); }
      return;
    }
    try { const r = await bridge.cortexConvite(inv, escolha); if (r && r.ok === false && r.reason) showToast?.(r.reason); } catch (e) { showToast?.(why(e)); }
    void loadMind();
  }
  const nearEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  /** "Ir para o fim": aparece quando a pessoa rola para cima (com a resposta chegando ou não). */
  function showEnd() {
    const btn = $('cv-end');
    if (btn) btn.hidden = nearEnd() || !msgs().length && !ctx.busy;
  }
  /** Atualiza só a linha ao vivo (uma vez por quadro), sem redesenhar a conversa inteira a cada palavra. */
  function paintLive() {
    ctx.liveFrame = 0;
    if (!ctx.busy || (!ctx.live && !ctx.thought)) return;
    const row = log.querySelector(ctx.live ? '.cv-live' : '.cv-thinking-live');
    if (!row) { render({ scroll: true }); return; }
    const follow = nearEnd();
    patchLive(row);
    if (follow) scroller.scrollTop = scroller.scrollHeight;
    else showEnd();
  }
  /**
   * Atualiza a linha ao vivo no lugar (0.11.18). Antes ela era trocada inteira a cada quadro: o raciocínio aberto (que
   * tem rolagem própria) voltava para o topo e não dava para rolar até o fim dele enquanto a IA pensava, e o que a
   * pessoa abriu ou fechou se perdia. Agora só o texto muda; quem estava no fim do raciocínio continua acompanhando.
   */
  function patchLive(row) {
    const molde = document.createElement('template');
    molde.innerHTML = ctx.live ? liveRow() : thinkingRow();
    const novo = molde.content.firstElementChild;
    const partes = (el) => [...el.children].map((c) => c.className).join('|');
    if (!novo || partes(novo) !== partes(row)) { row.replaceWith(novo || ''); return; } // mudou de forma: troca inteira
    const body = row.querySelector('.cv-think-body');
    const nb = novo.querySelector('.cv-think-body');
    if (body && nb) {
      const seguir = body.scrollHeight - body.scrollTop - body.clientHeight < 24;
      body.innerHTML = nb.innerHTML;
      if (seguir) body.scrollTop = body.scrollHeight;
    }
    const sum = row.querySelector('.cv-think > summary');
    const ns = novo.querySelector('.cv-think > summary');
    if (sum && ns && sum.innerHTML !== ns.innerHTML) sum.innerHTML = ns.innerHTML;
    const text = row.querySelector(':scope > .cv-text');
    const nt = novo.querySelector(':scope > .cv-text');
    if (text && nt) text.innerHTML = nt.innerHTML;
  }

  const status = () => ({ connected: ctx.connected, busy: ctx.busy, writing: Boolean(ctx.busy && ctx.live), model: ctx.busy && ctx.step?.model ? C.modelName(ctx.step.model) : null });
  window.NexoConversaView = { status };
  const tell = () => Nexo.emit?.('conversa', status());
  const take = (out) => { if (out && Array.isArray(out.convs)) ctx.data = out; };
  Object.assign(ctx, {
    answerInvite, loadMind, nearEnd, paintLive, render, renderList, renderPick, scrollToEnd, stopTick, take, tell,
    tickThink
  });
};
