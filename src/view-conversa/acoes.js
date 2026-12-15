/*
 * Ações locais, carregar e perguntar: parte de src/view-conversa.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/acoes'] = function instalar(ctx) {
  const {
    $, C, I, answerInvite, box, bridge, cancelledMeasurement, form, has, input, lastUserIndex, list, loadMind,
    localMeasurement, msgs, openThinks, pack, packBtn, paintLive, render, renderList, scrollToEnd, search, send,
    stopTick, take, tell, tickThink, why
  } = ctx;
  async function runCommand(command) {
    if (command.startsWith('cpu-bench-')) {
      if (!has('runCpuBench')) return 'Esta versão do Nexo não oferece a medição de CPU pelo chat.';
      const mode = command.slice('cpu-bench-'.length);
      const result = await localMeasurement(() => bridge.runCpuBench({ mode, ms: 800 }));
      if (result?.cancelled) return cancelledMeasurement;
      if (!Number.isFinite(result?.mopsPerSec) || result.mopsPerSec < 0) throw new Error('A medição de CPU terminou sem um resultado válido.');
      const modeName = { single: 'single-core', multi: 'multi-core', burst: 'burst' }[mode] || mode;
      return `Medi a CPU no modo ${modeName}: ${result.mopsPerSec.toFixed(2)} M operações por segundo, usando ${result.threads} ${result.threads === 1 ? 'thread' : 'threads'}. Foi uma medição curta; a carga do processador pode subir durante o teste.`;
    }
    if (command === 'memory-bench' || command === 'disk-bench') {
      if (!has('runLocalBench')) return 'Esta versão do Nexo não oferece essa medição local pelo chat.';
      const mode = command.slice(0, command.indexOf('-bench'));
      const result = await localMeasurement(() => bridge.runLocalBench({ mode, ms: 800 }));
      if (result?.cancelled) return cancelledMeasurement;
      if (!Number.isFinite(result?.mopsPerSec) || result.mopsPerSec <= 0) throw new Error('A medição terminou sem um resultado válido.');
      if (mode === 'memory') {
        const reads = Number(result.detail?.readsPerUs);
        if (!Number.isFinite(reads) || reads <= 0) throw new Error('A medição de memória terminou sem um resultado válido.');
        return `Medi a latência da memória: ${reads.toFixed(2)} leituras dependentes por microssegundo. É uma verificação curta, não um teste de estabilidade da RAM.`;
      }
      const { samples, p50 } = result.detail || {};
      if (!Number.isFinite(samples) || samples < 1 || !Number.isFinite(p50) || p50 < 0) throw new Error('A medição de disco terminou sem um resultado válido.');
      return `Medi a gravação aleatória no disco: mediana de ${p50.toFixed(0)} µs em ${samples} gravações. O Nexo usou e removeu um arquivo temporário de 4 MiB.`;
    }
    if (command === 'in-use') {
      // Primeira peça do Cortex como um "Jarvis" do PC: o pedido em frase livre vira uma mudança local, com a volta dita.
      if (!has('cortexSettings') || !has('cortexSetSettings')) return 'Não consegui acessar o controle local do Cortex agora. Nada mudou.';
      const before = await bridge.cortexSettings();
      const patch = before?.permission === 'observar' ? { permission: 'sozinho', emUso: true } : { emUso: true };
      const result = await bridge.cortexSetSettings(patch);
      if (!result?.ok) return `Não consegui ligar: ${result?.reason || 'o Cortex não aceitou a mudança agora.'}`;
      const switched = patch.permission ? 'Você estava em “Só observar”, então passei para “Testar sozinho” (só ajustes de risco baixo). ' : '';
      return `${switched}Combinado: vou continuar testando mesmo com você usando o PC. Cada ajuste volta ao original no fim, e eu ainda paro com jogo aberto, na bateria, com o PC quente ou com outro programa pesado rodando. A verificação completa e as manutenções continuam esperando o PC parado. As medições com você no PC podem variar mais, então só chamo de “provado” o que passar da margem de ruído. Para voltar ao normal, é só dizer “espere o PC ficar parado”.`;
    }
    if (command === 'quiet-on' || command === 'quiet-off') {
      // "Sem interrupções" (fatia 4): o pedido em frase livre vira a chave local do Cortex.
      if (!has('cortexSettings') || !has('cortexSetSettings')) return 'Não consegui acessar o controle local do Cortex agora. Nada mudou.';
      const on = command === 'quiet-on';
      const before = await bridge.cortexSettings();
      const was = before?.semInterrupcoes?.on === true;
      if (was === on) return on ? 'O “Sem interrupções” já está ligado: não chamo a sua atenção sozinho. Para voltar ao normal, é só dizer “pode voltar a me avisar”.' : 'O “Sem interrupções” já está desligado: eu aviso quando valer a pena, nunca no meio de um jogo.';
      const result = await bridge.cortexSetSettings({ semInterrupcoes: on });
      if (!result?.ok) return `Não consegui mudar: ${result?.reason || 'o Cortex não aceitou a mudança agora.'}`;
      if (on) return 'Combinado: “Sem interrupções” ligado. Não chamo a sua atenção sozinho: nada de bolinha no menu, pedidos ou notificação no começo do jogo. O que já estava autorizado continua, e o que eu achar fica guardado para um resumo. Um pedido guardado nunca vale como “sim”. Você ainda pode me perguntar o que quiser aqui. Para voltar, diga “pode voltar a me avisar” ou use a chave no topo do Cortex.';
      return 'Pronto, voltei a avisar, só quando valer mais do que atrapalhar (nunca no meio de um jogo). O resumo do que guardei enquanto você estava sem interrupções está no topo do Cortex.';
    }
    if (command === 'idle-only') {
      const stopped = has('cortexCancelActive') ? (await bridge.cortexCancelActive())?.ok === true : false;
      let wasInUse = false;
      if (has('cortexSettings') && has('cortexSetSettings')) {
        const cur = await bridge.cortexSettings();
        if (cur?.emUso) {
          const out = await bridge.cortexSetSettings({ emUso: false });
          // Só confirma com out.ok === true: sem isso o Cortex continua testando com a pessoa no PC.
          if (out?.ok !== true) return `${stopped ? 'Interrompi o trabalho ativo do Cortex. ' : ''}Não consegui voltar a esperar o PC parado: ${out?.reason || 'o Cortex não aceitou a mudança agora.'} Os testes com você no PC continuam ligados; tente de novo ou use a página do Cortex.`;
          wasInUse = true;
        }
      }
      return `${stopped ? 'Interrompi o trabalho ativo do Cortex. ' : ''}${wasInUse ? 'Parei de testar com você no PC. ' : ''}Combinado: os testes automáticos voltam a esperar o PC ficar parado e sem jogo. O pedido “teste agora” vale apenas para uma ação e não muda essa regra.`;
    }
    if (!has('cortexSettings') || !has('cortexList') || !has('cortexGet') || !has('cortexTestNow')) {
      return 'Não consegui acessar o controle local do Cortex agora. Nenhum teste foi iniciado.';
    }
    const [settings, investigations] = await Promise.all([bridge.cortexSettings(), bridge.cortexList({ limit: 50 })]);
    const waiting = (Array.isArray(investigations) ? investigations : []).filter((item) => item?.status === 'aguardando');
    if (!waiting.length) return 'Não há um pedido de teste aguardando no Cortex. Não iniciei uma ação nova.';
    if (waiting.length > 1) {
      const items = waiting.slice(0, 5).map((item) => `#${item.inv}: ${item.symptom || 'investigação'}`).join('; ');
      return `Há mais de um pedido aguardando (${items}). Não escolhi por você; abra Cortex → Investigações e decida qual testar.`;
    }
    if (settings?.permission === 'observar') {
      const detail = await bridge.cortexGet(waiting[0].inv);
      if (detail?.pedido?.type !== 'medir') return 'O Cortex está em “Só observar” e este pedido mudaria um ajuste. Escolha primeiro “Pedir antes de testar” ou “Testar sozinho” na página do Cortex.';
    }
    const result = await bridge.cortexTestNow(waiting[0].inv);
    if (!result?.ok) return `Não iniciei o teste: ${result?.reason || 'o Cortex recusou o pedido pelas travas de segurança.'}`;
    return `O Cortex executou o próximo passo que estava aguardando na investigação #${waiting[0].inv}. Confira o resultado em Cortex → Investigações. A permissão automática não foi alterada.`;
  }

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
    const q = String(text || '').trim();
    if (!q || ctx.busy || (!has('conversaSend') && !has('conversaControl'))) return;
    const command = C.commandOf?.(q);
    const runLocal = Boolean(command && has('conversaControl'));
    if (runLocal || again) ctx.redo = false; // ação local e "Gerar de novo" não trocam a pergunta antiga
    const replace = ctx.redo && Boolean(ctx.data.conv?.id);
    ctx.busy = true; ctx.live = ''; ctx.thought = ''; ctx.thinkAt = 0; ctx.thinkEnd = 0; openThinks.delete('live'); ctx.localAction = runLocal ? command : null; ctx.step = { step: runLocal ? (command === 'test-now' ? 'cortex-test' : command === 'idle-only' ? 'cortex-idle' : command === 'in-use' ? 'cortex-in-use' : command.startsWith('quiet-') ? 'cortex-quiet' : command.startsWith('cpu-bench-') ? 'cpu-bench' : 'local-bench') : 'juntando' }; ctx.pendingQuestion = q;
    input.value = '';
    grow();
    render({ scroll: true }); tell();
    const id = ctx.data.conv?.id || null;
    try {
      if (runLocal) {
        const answer = await runCommand(command);
        take(await bridge.conversaControl(id, q, answer));
      } else {
        // O sismógrafo mora aqui na tela (src/brain.js): vai junto para o pacote da pergunta.
        let sismografo = null;
        try { const s = Nexo.store?.brain?.sismografo?.(); if (s?.temp) sismografo = { temp: s.temp, regimes: (s.regimes || []).slice(0, 1) }; } catch { sismografo = null; }
        take(await bridge.conversaSend(id, q, { ...(replace ? { refazer: true } : {}), ...(sismografo ? { sismografo } : {}) }));
      }
      const reply = msgs()[msgs().length - 1];
      if (reply?.role === 'erro' && reply.kind === 'desconectado') ctx.connected = false;
    } catch (error) {
      ctx.data = { ...ctx.data, conv: { ...ctx.data.conv, msgs: [...msgs(), { role: 'user', text: q, at: Date.now() }, { role: 'erro', text: why(error), at: Date.now() }] } };
    } finally {
      ctx.busy = false; ctx.localAction = null; ctx.step = null; ctx.pendingQuestion = ''; ctx.live = ''; ctx.thought = ''; ctx.redo = false; stopTick();
      render({ scroll: true }); tell();
      if (!input.disabled && Nexo.inSala?.('conversa')) input.focus();
    }
  }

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
    body.innerHTML = '<p class="cv-note">Montando…</p>';
    try {
      const p = await bridge.conversaPreview();
      body.innerHTML = `<p class="cv-note">Junto com cada pergunta vão as últimas falas desta conversa e este resumo, montado na hora a partir da memória do Cortex. Antes de sair do PC, o Nexo ainda esconde o seu usuário, a pasta pessoal, e-mails, IPs, endereços MAC e chaves. Nada muda no PC por causa da conversa.</p><pre>${escapeHtml(p.pack)}</pre>`;
    } catch (error) { body.innerHTML = `<p class="cv-note">${escapeHtml(why(error))}</p>`; }
  }

  input.addEventListener('input', () => { grow(); if (!ctx.busy) send.disabled = !input.value.trim(); });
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
    if (ctx.localAction === 'test-now' && has('cortexCancelActive')) bridge.cortexCancelActive().catch(() => {});
    else if (ctx.localAction?.startsWith('cpu-bench-') && has('cancelCpuBench')) bridge.cancelCpuBench().catch(() => {});
    else if ((ctx.localAction === 'memory-bench' || ctx.localAction === 'disk-bench') && has('cancelLocalBench')) bridge.cancelLocalBench().catch(() => {});
    else if (!ctx.localAction && has('conversaCancel')) bridge.conversaCancel().catch(() => {});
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
      navigator.clipboard?.writeText(text).then(() => { code.textContent = 'Copiado'; setTimeout(() => { code.textContent = 'Copiar'; }, 1600); }).catch(() => showToast?.('Não consegui copiar.'));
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
      showToast?.(`Este link abre ${host} no navegador. Clique de novo para abrir.`);
      return;
    }
    const copy = event.target.closest('[data-cv-copy]');
    if (copy) {
      navigator.clipboard?.writeText(msgs()[Number(copy.dataset.cvCopy)]?.text || '').then(() => {
        copy.innerHTML = I.check; copy.classList.add('is-done');
        setTimeout(() => { copy.innerHTML = I.copy; copy.classList.remove('is-done'); }, 1600);
      }).catch(() => showToast?.('Não consegui copiar.'));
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
    if (action === 'parar-teste' && has('cortexCancelActive')) { bridge.cortexCancelActive().then(() => showToast?.('Parei o teste. Ele volta tudo ao original e não conta.')).catch((e) => showToast?.(why(e))); return; }
    if (action === 'conectar') Nexo.spotlight?.(document.getElementById('ia-sheet'));
    if (action === 'pack') void togglePack();
    if (action === 'nova' && !ctx.busy) { pack.hidden = true; ctx.redo = false; void act(bridge.conversaNew()).then(() => input.focus()); }
    if (action === 'exportar' && ctx.data.conv?.id && has('conversaExport')) {
      bridge.conversaExport(ctx.data.conv.id).then((r) => { if (r?.ok) showToast?.('Conversa exportada em Markdown.'); }).catch((e) => showToast?.(why(e)));
    }
    if (action === 'fim') { scrollToEnd(); $('cv-end').hidden = true; }
  });

  if (has('onConversaStep')) bridge.onConversaStep((s) => { if (ctx.busy && s && typeof s.step === 'string') { ctx.step = s; render(); tell(); } });
  if (has('onConversaThought')) bridge.onConversaThought((d) => {
    if (!ctx.busy || ctx.localAction || ctx.live || !d || typeof d.add !== 'string' || !d.add) return;
    const first = !ctx.thought;
    ctx.thought += d.add;
    if (first) { ctx.thinkAt = Date.now(); ctx.thinkTick = setInterval(tickThink, 1000); render({ scroll: true }); tell(); return; }
    if (!ctx.liveFrame) ctx.liveFrame = requestAnimationFrame(paintLive);
  });
  Object.assign(ctx, { act, load });
};
