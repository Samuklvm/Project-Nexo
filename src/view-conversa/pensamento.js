/*
 * Pensamento do Cortex, convites e a lista: parte de src/view-conversa.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/pensamento'] = function instalar(ctx) {
  const {
    $, C, I, SIGIL, bridge, form, greet, has, hm, ideas, input, lastUserIndex, list, log, msgs, off, pad, reduce,
    room, row, scroller, search, send, stepText, thinkBlock, toHtml, tool, whole, why
  } = ctx;
  /* ---------- Fase 3: pensamento em repouso, humor e convites ---------- */
  const MOOD_ICON = { animado: '✦', curioso: '◇', tranquilo: '○', gentil: '◌', alerta: '△', preocupado: '◬', sério: '□', humilde: '▽' };
  function renderMood() {
    const el = $('cv-mood');
    if (!el) return;
    const h = ctx.mind?.humor;
    el.hidden = !h || !h.humor;
    if (el.hidden) return;
    el.textContent = `${MOOD_ICON[h.humor] || '○'} ${h.humor}`;
    el.title = `O humor do Cortex agora (muda o jeito de falar, nunca os fatos). Volta devagar ao temperamento calmo dele.`;
  }
  function renderInvites() {
    const host = $('cv-invite');
    if (!host) return;
    const itens = Array.isArray(ctx.invites?.itens) ? ctx.invites.itens : [];
    const testing = ctx.testingInv != null || ctx.invites?.testando;
    host.hidden = !itens.length && !testing;
    if (host.hidden) { host.innerHTML = ''; return; }
    if (testing) {
      host.innerHTML = `<div class="cv-inv is-running"><strong>O Cortex está testando agora</strong><p>Se você precisar do PC, pare: o teste volta tudo ao original e não conta como resultado.</p><div class="cv-inv-acts"><button type="button" class="cv-inv-btn" data-cv="parar-teste">Parar o teste</button></div></div>`;
      return;
    }
    const x = itens[0];
    const more = itens.length > 1 ? `<small class="cv-inv-more">+${itens.length - 1} ${itens.length === 2 ? 'outro pedido' : 'outros pedidos'}</small>` : '';
    if (x.tipo === 'colateral') {
      host.innerHTML = `<div class="cv-inv"><strong>Uma dúvida antes de recomendar</strong><p>${escapeHtml(x.texto)}</p><div class="cv-inv-acts"><button type="button" class="cv-inv-btn" data-cv-col="${escapeHtml(x.knob)}" data-resp="tudo-bem">Tudo bem</button><button type="button" class="cv-inv-btn ghost" data-cv-col="${escapeHtml(x.knob)}" data-resp="importa">Isso importa para mim</button>${more}</div></div>`;
      return;
    }
    host.innerHTML = `<div class="cv-inv"><strong>Posso rodar um teste?</strong>
      <dl><dt>Objetivo</dt><dd>${escapeHtml(x.objetivo)}</dd><dt>O que testo</dt><dd>${escapeHtml(x.alvo)}</dd><dt>Duração</dt><dd>${escapeHtml(x.duracao)}</dd><dt>O que muda</dt><dd>${escapeHtml(x.alteracoes)}</dd><dt>Volta</dt><dd>${escapeHtml(x.volta)}</dd></dl>
      <div class="cv-inv-acts"><button type="button" class="cv-inv-btn" data-cv-inv="${Number(x.inv)}" data-esc="agora">Testar agora</button><button type="button" class="cv-inv-btn ghost" data-cv-inv="${Number(x.inv)}" data-esc="depois">Depois</button><button type="button" class="cv-inv-btn ghost" data-cv-inv="${Number(x.inv)}" data-esc="nao">Não</button>${more}</div></div>`;
  }
  ctx.mindAt = 0;

  const welcome = () => `<li class="cv-hello">${SIGIL}<h3>${greet()}. O que você quer saber deste PC?</h3><p>Respondo com o que a minha memória guarda e digo quando algo ainda é só suspeita. Se você pedir claramente “teste agora”, o Nexo pode executar um único pedido já aguardando no Cortex, e você pode me pedir para continuar testando mesmo com você usando o PC; os demais ajustes continuam nos controles do app.</p></li>`;

  /* ---------- A barra das conversas ---------- */
  function when(t) {
    if (!t) return '';
    const d = new Date(t); const today = new Date();
    const days = Math.floor((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (days <= 0) return hm(t);
    if (days === 1) return 'ontem';
    if (days < 7) return `há ${days} dias`;
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  function mindHtml() {
    const itens = Array.isArray(ctx.mind?.itens) ? ctx.mind.itens.slice(0, 4) : [];
    if (!itens.length) return '';
    const item = (x) => x.tipo === 'preparada'
      ? `<li><small>Resposta preparada · ${escapeHtml(when(x.at))}</small><p><b>${escapeHtml(x.pergunta || 'Pergunta provável')}</b> ${escapeHtml(x.texto)}</p>${x.pergunta ? `<button type="button" class="cv-mind-ask" data-cv-idea="${escapeHtml(x.pergunta)}">Perguntar isso</button>` : ''}</li>`
      : `<li><small>Reflexão · ${escapeHtml(when(x.at))}</small><p>${escapeHtml(x.texto)}</p></li>`;
    return `<li class="cv-mind"><h4>Enquanto o PC estava parado, pensei…</h4><ul>${itens.map(item).join('')}</ul></li>`;
  }
  function renderList() {
    const q = search.value.trim().toLowerCase();
    const items = ctx.data.convs.filter((c) => !q || c.titulo.toLowerCase().includes(q));
    if (!items.length) { list.innerHTML = `<li class="cv-side-empty">${q ? 'Nenhuma conversa com esse nome.' : 'As suas conversas aparecem aqui.'}</li>`; return; }
    list.innerHTML = items.map((c) => {
      const on = c.id === ctx.data.conv?.id;
      const armed = ctx.armedDelete && ctx.armedDelete.id === c.id && ctx.armedDelete.until > Date.now();
      if (ctx.editing === c.id) return `<li class="cv-side-item is-on"><input class="cv-rename" data-cv-rename="${escapeHtml(c.id)}" value="${escapeHtml(c.titulo)}" maxlength="80" aria-label="Novo nome da conversa" /></li>`;
      return `<li class="cv-side-item${on ? ' is-on' : ''}${ctx.data.busy === c.id ? ' is-busy' : ''}${c.fixada ? ' is-pinned' : ''}"><button class="cv-side-open" type="button" data-cv-open="${escapeHtml(c.id)}"${on ? ' aria-current="true"' : ''}><span>${c.fixada ? `<i class="cv-pin-mark" title="Fixada">${I.pin}</i>` : ''}${escapeHtml(c.titulo)}</span><small>${escapeHtml(when(c.at))}</small></button>
        <span class="cv-side-acts">${tool(`data-cv-pin="${escapeHtml(c.id)}"`, I.pin, c.fixada ? 'Desafixar' : 'Fixar no topo', Boolean(c.fixada))}${tool(`data-cv-edit="${escapeHtml(c.id)}"`, I.pen, 'Renomear')}${tool(`data-cv-del="${escapeHtml(c.id)}"`, I.trash, armed ? 'Clique de novo para apagar' : 'Apagar conversa', armed)}</span></li>`;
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
    return `<li class="cv-msg cv-cortex cv-live" aria-live="off">${thinkBlock('live', ctx.thought, (ctx.thinkEnd || Date.now()) - ctx.thinkAt)}<div class="cv-text">${toHtml(ctx.live)}</div>${swap}</li>`;
  }
  /** Ainda raciocinando, sem texto: "Pensando… N s" (o tempo conta) com o raciocínio que já chegou, recolhido. */
  function thinkingRow() {
    return `<li class="cv-msg cv-cortex cv-thinking-live" aria-live="off">${thinkBlock('live', ctx.thought, Date.now() - ctx.thinkAt, true)}</li>`;
  }
  function tickThink() {
    const t = log.querySelector('.cv-think.is-live .cv-think-time');
    if (t) t.textContent = whole(Date.now() - ctx.thinkAt);
    if (ctx.busy && ctx.thought && !ctx.live) $('cv-chip-text').textContent = `Pensando… ${whole(Date.now() - ctx.thinkAt)}`;
  }
  function stopTick() { if (ctx.thinkTick) { clearInterval(ctx.thinkTick); ctx.thinkTick = 0; } }

  /* ---------- O provedor da conversa (automático ou um conectado) ---------- */
  function pickOptions() {
    const out = [];
    for (const p of ctx.iaState?.providers || []) if (p.connected && !p.invalid) out.push({ id: p.id, label: p.name });
    if (ctx.iaState?.byok?.capUsd > 0) for (const p of ctx.iaState?.paidKeys || []) if (p.connected && !p.invalid) out.push({ id: p.id, label: `${p.name} (pago)` });
    return out;
  }
  function renderPick() {
    const pick = $('cv-pick');
    if (!pick) return;
    const opts = pickOptions();
    const cur = ctx.data.conv?.modelo || 'auto';
    pick.hidden = !opts.length || !has('conversaModel');
    pick.disabled = ctx.busy;
    const html = `<option value="auto">Automático</option>${opts.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('')}${cur !== 'auto' && !opts.some((o) => o.id === cur) ? `<option value="${escapeHtml(cur)}">${escapeHtml(cur)} (desconectado)</option>` : ''}`;
    if (pick.dataset.html !== html) { pick.innerHTML = html; pick.dataset.html = html; }
    pick.value = cur;
  }

  function render({ scroll = false } = {}) {
    const ready = has('conversaSend');
    off.hidden = ctx.connected !== false && ready;
    room.hidden = !off.hidden;
    if (!ready) { off.innerHTML = '<div class="cv-silence"><p>A conversa com o Cortex está disponível no aplicativo desktop.</p></div>'; return; }
    if (ctx.connected === false) {
      off.innerHTML = `<div class="cv-silence">${SIGIL}
        <h3>A câmara está em silêncio</h3>
        <p>Para conversar com o Cortex, conecte a IA na nuvem (OpenRouter). Ela é opcional e tem modelos grátis. Sem ela, o Nexo continua completo.</p>
        <p class="cv-note">A cada pergunta vai junto um resumo do que o Cortex sabe deste PC, sem o nome do PC, o seu usuário, IPs ou chaves. Dá para ver esse resumo antes.</p>
        <button class="cv-go" type="button" data-cv="conectar">Conectar a IA na nuvem</button></div>`;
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
    ideas.innerHTML = C.SUGESTOES.map((q) => `<button type="button" class="cv-idea" data-cv-idea="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('');
    $('cv-title').textContent = ctx.data.conv?.id ? ctx.data.conv.titulo : 'Nova conversa';
    // O botão de enviar vira "parar" enquanto o Cortex pensa (como no chat do Claude).
    send.innerHTML = ctx.busy ? I.stop : I.enter;
    send.classList.toggle('is-stop', ctx.busy);
    const tr = (key, fallback) => window.NexoI18n?.t(`cortex.conversa.${key}`, fallback) || fallback;
    send.setAttribute('aria-label', ctx.busy ? tr('pararResposta', 'Parar a resposta') : tr('perguntar', 'Perguntar'));
    send.title = ctx.busy ? tr('parar', 'Parar') : tr('perguntarEnter', 'Perguntar (Enter)');
    send.disabled = !ctx.busy && !input.value.trim();
    input.disabled = ctx.busy;
    input.placeholder = ctx.redo ? 'Edite a pergunta (Esc cancela)' : all.length ? 'Responder' : 'Pergunte ao Cortex sobre este PC';
    form.classList.toggle('is-editing', ctx.redo && !ctx.busy);
    $('cv-export')?.toggleAttribute('hidden', !all.length || ctx.busy);
    renderPick();
    const lastReply = [...all].reverse().find((m) => m.role === 'assistant');
    const model = lastReply?.model || ctx.iaState?.recommended?.id;
    const name = model ? C.modelName(model) : 'Cortex';
    $('cv-model').textContent = name;
    $('cv-tier').textContent = lastReply?.via === 'local' ? 'Local' : lastReply?.via === 'pago' ? 'Pago' : 'Grátis';
    $('cv-chip-text').textContent = ctx.busy ? (ctx.live ? 'Escrevendo…' : ctx.thought ? `Pensando… ${whole(Date.now() - ctx.thinkAt)}` : 'Pensando…') : name;
    $('cv-chip').classList.toggle('is-busy', ctx.busy);
    renderList();
    if (scroll) requestAnimationFrame(scrollToEnd);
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
        showToast?.(r?.ok ? 'Teste concluído. O resultado está na investigação, em Investigações.' : `Não testei agora: ${r?.reason || 'as travas de segurança não deixaram.'}`);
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
