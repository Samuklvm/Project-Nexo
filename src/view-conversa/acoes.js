/*
 * Carregar e perguntar: parte de src/view-conversa.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/acoes'] = function instalar(ctx) {
  const {
    $, I, answerInvite, box, bridge, form, has, input, lastUserIndex, list, loadMind, msgs, openThinks, pack, packBtn,
    paintLive, render, renderList, scrollToEnd, search, send, stopTick, take, tell, tickThink, why
  } = ctx;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  // Copiar passa pelo processo principal (item 58): a tela não toca na área de transferência.
  const copiar = (text) => Promise.resolve().then(() => window.nexoDesktop.copyText(text));
  async function load() {
    if (!has('conversaGet')) { render(); return; }
    try {
      const [ia, conv] = await Promise.all([has('iaGet') ? bridge.iaGet().catch(() => null) : null, bridge.conversaGet()]);
      if (ia) { ctx.iaState = ia; ctx.connected = Boolean(ia.ready ?? ia.connected); }
      take(conv);
      ctx.busy = Boolean(conv.busy) || ctx.busy;
      ctx.loaded = true;
    } catch (error) { showToast?.(why(error)); }
    render({ scroll: true });
    tell();
  }

  /** O campo cresce com o texto, até um teto (depois rola), como no chat do Claude. */
  function grow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(220, input.scrollHeight)}px`;
  }

  async function ask(text, { again = false } = {}) {
    const imagem = again ? null : ctx.imagem;
    const q = String(text || '').trim() || (imagem ? t('cortex.conversa.imagem.pergunta') : '');
    if (!q || ctx.busy || !has('conversaSend') || (!imagem && ctx.comando(q))) return;
    if (again) ctx.redo = false; // "Gerar de novo" não troca a pergunta antiga
    const replace = ctx.redo && Boolean(ctx.data.conv?.id);
    ctx.busy = true; ctx.live = ''; ctx.thought = ''; ctx.thinkAt = 0; ctx.thinkEnd = 0; openThinks.delete('live'); ctx.step = { step: 'juntando' }; ctx.pendingQuestion = q;
    input.value = '';
    grow();
    render({ scroll: true }); tell();
    const id = ctx.data.conv?.id || null;
    try {
      // O sismógrafo mora aqui na tela (src/brain.js): vai junto para o pacote da pergunta.
      let sismografo = null;
      try { const s = Nexo.store?.brain?.sismografo?.(); if (s?.temp) sismografo = { temp: s.temp, regimes: (s.regimes || []).slice(0, 1) }; } catch { sismografo = null; }
      const trace = ctx.sobre?.trace || null; // "Questionar no Chat": o assunto da Caixa de Vidro vai junto
      take(await bridge.conversaSend(id, q, { ...(replace ? { refazer: true } : {}), ...(sismografo ? { sismografo } : {}), ...(trace ? { trace } : {}), ...(imagem ? { imagem: imagem.dados } : {}) }));
      sobre(null);
      const reply = msgs()[msgs().length - 1];
      if (imagem && reply?.kind !== 'imagem') ctx.tirarImagem(); // se ninguém conseguiu olhar, ela continua anexada
      if (reply?.motivo === 'desconectado') ctx.connected = false;
      if (reply?.role === 'assistant') ctx.afterReply?.(reply); // 0.11.17: as ações (Diário e navegação)
    } catch (error) {
      ctx.data = { ...ctx.data, conv: { ...ctx.data.conv, msgs: [...msgs(), { role: 'user', text: q, at: Date.now() }, { role: 'erro', text: why(error), at: Date.now() }] } };
    } finally {
      ctx.busy = false; ctx.step = null; ctx.pendingQuestion = ''; ctx.live = ''; ctx.thought = ''; ctx.redo = false; stopTick();
      render({ scroll: true }); tell();
      if (!input.disabled && Nexo.inSala?.('conversa')) input.focus();
    }
  }

  /** O assunto da Caixa de Vidro que a próxima pergunta leva: aparece em cima da caixa, com um X para tirar. */
  function sobre(assunto) {
    ctx.sobre = assunto;
    const chip = $('cv-sobre');
    if (!chip) return;
    chip.hidden = !assunto;
    $('cv-sobre-t').textContent = assunto ? t('cortex.conversa.sobre', { assunto: assunto.titulo }) : '';
  }
  Nexo.questionarCortex = ({ trace, titulo }) => {
    Nexo.showCortexPart?.('conversa', { scroll: true });
    sobre({ trace, titulo });
    if (!input.disabled) input.focus();
  };

  async function act(promise) {
    try { take(await promise); } catch (error) { showToast?.(why(error)); }
    render({ scroll: true });
  }

  async function togglePack(force) {
    const open = typeof force === 'boolean' ? force : pack.hidden;
    pack.hidden = !open;
    packBtn.setAttribute('aria-expanded', String(open));
    packBtn.classList.toggle('is-on', open);
    if (!open || !has('conversaPreview')) return;
    const body = $('cv-pack-body');
    body.innerHTML = '<p class="cv-note">…</p>';
    try {
      const p = await bridge.conversaPreview();
      body.innerHTML = `<p class="cv-note">${t('cortex.conversa.pack.texto')}</p><pre>${escapeHtml(p.pack)}</pre>`;
    } catch (error) { body.innerHTML = `<p class="cv-note">${escapeHtml(why(error))}</p>`; }
  }

  input.addEventListener('input', () => {
    grow();
    if (!ctx.busy) send.disabled = !input.value.trim() && !ctx.imagem;
    if (input.value.length === 1 && has('iaSentidoAquecer')) bridge.iaSentidoAquecer().catch(() => {}); // a busca por sentido já vai acordando
  });
  /** Editar a última pergunta: o texto volta para a caixa e o envio troca a pergunta e a resposta dela. */
  function editLast() {
    const all = msgs();
    const i = lastUserIndex(all);
    if (ctx.busy || i < 0) return;
    ctx.redo = true;
    input.value = all[i].text;
    grow(); render();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  function cancelEdit() { ctx.redo = false; input.value = ''; grow(); render(); }
  function stop() {
    if (has('conversaCancel')) bridge.conversaCancel().catch(() => {});
  }
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); void ask(input.value); return; }
    // Atalhos: ↑ com a caixa vazia edita a última pergunta; Esc cancela a edição.
    if (event.key === 'ArrowUp' && !input.value && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) { event.preventDefault(); editLast(); return; }
    if (event.key === 'Escape' && ctx.redo) { event.preventDefault(); cancelEdit(); }
  });
  // Esc para a resposta (a caixa fica desligada enquanto ele responde, então o atalho vale na sala toda).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !ctx.busy || !Nexo.inSala?.('conversa') || event.defaultPrevented) return;
    if (document.querySelector('#modal-root > *')) return; // uma janela por cima tem o Esc dela
    event.preventDefault();
    stop();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (ctx.busy) { stop(); return; }
    void ask(input.value);
  });
  search.addEventListener('input', renderList);
  list.addEventListener('keydown', (event) => {
    const field = event.target.closest('[data-cv-rename]');
    if (!field) return;
    if (event.key === 'Escape') { ctx.editing = null; renderList(); }
    if (event.key === 'Enter') { event.preventDefault(); const id = field.dataset.cvRename; ctx.editing = null; if (field.value.trim()) void act(bridge.conversaRename(id, field.value)); else renderList(); }
  });
  list.addEventListener('focusout', (event) => { if (event.target.closest('[data-cv-rename]') && ctx.editing) { ctx.editing = null; setTimeout(renderList, 0); } });
  box.addEventListener('click', (event) => {
    const idea = event.target.closest('[data-cv-idea]');
    if (idea) { void ask(idea.dataset.cvIdea); return; }
    const open = event.target.closest('[data-cv-open]');
    if (open) { if (!ctx.busy && open.dataset.cvOpen !== ctx.data.conv?.id) { pack.hidden = true; void act(bridge.conversaGet(open.dataset.cvOpen)); } return; }
    const edit = event.target.closest('[data-cv-edit]');
    if (edit) { ctx.editing = edit.dataset.cvEdit; renderList(); return; }
    const del = event.target.closest('[data-cv-del]');
    if (del) {
      const id = del.dataset.cvDel;
      if (ctx.armedDelete && ctx.armedDelete.id === id && ctx.armedDelete.until > Date.now()) { ctx.armedDelete = null; void act(bridge.conversaDelete(id)); } else { ctx.armedDelete = { id, until: Date.now() + 4000 }; renderList(); setTimeout(renderList, 4100); }
      return;
    }
    const retry = event.target.closest('[data-cv-retry]');
    if (retry) { void ask(msgs()[Number(retry.dataset.cvRetry)]?.text, { again: true }); return; }
    if (event.target.closest('[data-cv-edit-last]')) { editLast(); return; }
    const pin = event.target.closest('[data-cv-pin]');
    if (pin && has('conversaPin')) { const c = ctx.data.convs.find((x) => x.id === pin.dataset.cvPin); void act(bridge.conversaPin(pin.dataset.cvPin, !c?.fixada)); return; }
    const place = event.target.closest('[data-cv-place]');
    if (place) {
      const [kind, id] = place.dataset.cvPlace.split(':');
      if (kind === 'sala') Nexo.showCortexPart?.(id, { scroll: true }); else Nexo.go?.(id);
      return;
    }
    const code = event.target.closest('[data-cv-code]');
    if (code) {
      const text = code.closest('.cv-code')?.querySelector('code')?.textContent || '';
      copiar(text).then(() => { code.textContent = t('copy.done'); setTimeout(() => { code.textContent = t('copy.button'); }, 1600); }).catch(() => showToast?.(t('copy.failed')));
      return;
    }
    const link = event.target.closest('[data-cv-link]');
    if (link) {
      event.preventDefault();
      const url = link.dataset.cvLink;
      let host = '';
      try { host = new URL(url).hostname; } catch { return; }
      // Primeiro clique mostra para onde vai; o segundo (em 5 s) abre no navegador. Nada abre sozinho.
      if (ctx.armedLink && ctx.armedLink.url === url && ctx.armedLink.until > Date.now() && has('conversaOpenLink')) { ctx.armedLink = null; bridge.conversaOpenLink(url).catch((e) => showToast?.(why(e))); return; }
      ctx.armedLink = { url, until: Date.now() + 5000 };
      showToast?.(t('cortex.conversa.link.confirmar', { host }));
      return;
    }
    const copy = event.target.closest('[data-cv-copy]');
    if (copy) {
      copiar(msgs()[Number(copy.dataset.cvCopy)]?.text || '').then(() => {
        copy.innerHTML = I.check; copy.classList.add('is-done');
        setTimeout(() => { copy.innerHTML = I.copy; copy.classList.remove('is-done'); }, 1600);
      }).catch(() => showToast?.(t('copy.failed')));
      return;
    }
    const rate = event.target.closest('[data-cv-rate]');
    if (rate && has('conversaRate') && ctx.data.conv?.id) {
      const i = Number(rate.dataset.cvRate);
      const voto = msgs()[i]?.voto === rate.dataset.voto ? null : rate.dataset.voto;
      void act(bridge.conversaRate(ctx.data.conv.id, i, voto));
      return;
    }
    const inv = event.target.closest('[data-cv-inv]');
    if (inv && has('cortexConvite')) { void answerInvite(Number(inv.dataset.cvInv), inv.dataset.esc); return; }
    const col = event.target.closest('[data-cv-col]');
    if (col && has('cortexColateral')) { bridge.cortexColateral(col.dataset.cvCol, col.dataset.resp).catch((e) => showToast?.(why(e))).finally(() => { void loadMind(); }); return; }
    const action = event.target.closest('[data-cv]')?.dataset.cv;
    if (action === 'parar-teste' && has('cortexCancelActive')) { bridge.cortexCancelActive().then(() => showToast?.(t('cortex.conversa.inv.parei'))).catch((e) => showToast?.(why(e))); return; }
    if (action === 'conectar') Nexo.openIaGuide?.();
    if (action === 'pack') void togglePack();
    if (action === 'sem-assunto') { sobre(null); input.focus(); }
    if (action === 'nova' && !ctx.busy) { pack.hidden = true; ctx.redo = false; void act(bridge.conversaNew()).then(() => input.focus()); }
    if (action === 'exportar' && ctx.data.conv?.id && has('conversaExport')) {
      bridge.conversaExport(ctx.data.conv.id).then((r) => { if (r?.ok) showToast?.(t('cortex.conversa.ui.exportada')); }).catch((e) => showToast?.(why(e)));
    }
    if (action === 'fim') { scrollToEnd(); $('cv-end').hidden = true; }
  });

  if (has('onConversaStep')) bridge.onConversaStep((s) => { if (ctx.busy && s && typeof s.step === 'string') { ctx.step = s; render(); tell(); } });
  if (has('onConversaThought')) bridge.onConversaThought((d) => {
    if (!ctx.busy || ctx.live || !d || typeof d.add !== 'string' || !d.add) return;
    const first = !ctx.thought;
    ctx.thought += d.add;
    if (first) { ctx.thinkAt = Date.now(); ctx.thinkTick = setInterval(tickThink, 1000); render({ scroll: true }); tell(); return; }
    if (!ctx.liveFrame) ctx.liveFrame = requestAnimationFrame(paintLive);
  });
  Object.assign(ctx, { act, load });
};
