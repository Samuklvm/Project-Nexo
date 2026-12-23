/*
 * Ajustes → Conexões → IA na nuvem (fatia 1: OpenRouter). Conectar pelo navegador ou colar uma chave, ver o modelo
 * grátis que o Nexo escolheu (e por quê), a cota grátis de hoje, testar e desconectar. Modelos pagos ficam num canto,
 * desligados por padrão, com teto do mês e o aviso de que essa parte ainda vai mudar.
 * A chave nunca chega aqui: a tela só recebe "conectado" e os números da conta.
 * Fatia 5: o Groq, o primeiro provedor grátis além do OpenRouter (chave colada; entra quando os grátis do OpenRouter
 * não respondem, ou sozinho). 0.11.15: NVIDIA NIM, Google AI Studio e Mistral, na mesma fila, um cartão para cada.
 * 0.11.18: as chaves pagas (src/views/ia/pagas.js) e o guia "Qual IA usar" (src/views/ia/guia.js) têm arquivo próprio.
 */
(() => {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = window.nexoDesktop;
  const host = document.getElementById('ia-card');
  if (!host) return;
  let state = null;
  let lastTest = null;
  let picked = 'openrouter'; // o provedor escolhido no guia
  /** Um bloco recolhido continua como a pessoa deixou quando a tela é redesenhada. */
  const isOpen = (id) => Boolean(host.querySelector(`[data-ia-open="${id}"]`)?.open);

  const I18n = window.NexoI18n;
  const time = (at) => I18n.fmtDate(at, { hour: '2-digit', minute: '2-digit' });
  const money = (usd) => I18n.fmtNumber(Number(usd) || 0, { style: 'currency', currency: 'USD' });
  const seconds = (ms) => `${I18n.fmtNumber(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
  /** Como começa a chave de cada provedor: quem cola a errada percebe antes de mandar. */
  const PREFIX = { groq: 'gsk_', nvidia: 'nvapi-', gemini: 'AIza', openai: 'sk-', anthropic: 'sk-ant-' };
  function keyHint(id) {
    if (id === 'mistral') return t('settings.ia.32LetrasNumeros');
    if (id === 'cloudflare') return t('settings.ia.tokenApi');
    if (id === 'zai') return t('settings.ia.zai.placeholder');
    if (id === 'googlepago') return t('settings.ia.hint.billing', { prefix: 'AIza' });
    return t('settings.ia.hint.starts', { prefix: PREFIX[id] || '' });
  }
  // O Electron embrulha o erro do processo principal ("Error invoking remote method 'ia:x': Error: …"): mostra só a frase.
  const why = (error) => String((error && error.message) || '').replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '') || t('settings.ia.naoFoiPossivelConcluir');
  const mark = (icon) => `<span class="conn-mark" data-mark="ia" aria-hidden="true"><svg viewBox="0 0 24 24">${icon}</svg></span>`;
  const status = (on, label) => `<span class="conn-status${on ? ' on' : ''}"><i></i>${escapeHtml(label)}</span>`;

  function quota(s) {
    if (s.exhaustedUntil) return `<p class="notes-line warn">${escapeHtml(t('settings.ia.quota.back', { time: time(s.exhaustedUntil) }))}</p>`;
    const d = s.key && s.key.daily;
    if (d && Number.isFinite(d.limit) && Number.isFinite(d.used)) {
      return `<p class="muted">${escapeHtml(t('settings.ia.quota.used', { used: I18n.fmtNumber(d.used), limit: I18n.fmtNumber(d.limit) }))}${d.limit <= 50 ? ` ${escapeHtml(t('settings.ia.quota.more'))}` : ''}</p>`;
    }
    return s.usedToday ? `<p class="muted">${escapeHtml(t('settings.ia.quota.asked', { n: I18n.fmtNumber(s.usedToday) }))}</p>` : '';
  }

  /*
   * Os provedores grátis da fila depois do OpenRouter (Groq → NVIDIA NIM → Google AI Studio → Mistral): um cartão para
   * cada, com o texto de cada um. Os que podem treinar com o que é enviado avisam e ficam no fim da fila.
   */
  const ICON_BOLT = '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M13 3 5 13h6l-1 8 8-10h-6z"/>';
  const ICON_CHIP = '<rect x="6" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>';
  const ICON_SPARK = '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M12 3c.8 4.6 3.4 7.2 9 9-5.6 1.8-8.2 4.4-9 9-.8-4.6-3.4-7.2-9-9 5.6-1.8 8.2-4.4 9-9z"/>';
  const ICON_WIND = '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>';
  const ICON_STAR = '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/>';
  const ICON_MONEY = '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M14.8 9.3c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1.2 1.7 2.8 2.1 2.8.9 2.8 2.1-1.2 2-2.8 2c-1.3 0-2.4-.5-2.9-1.5M12 6.5v11"/>';
  const PROV = porIdioma(() => ({
    groq: {
      icon: ICON_BOLT, brings: [t('settings.ia.gratisSemCartao'), t('settings.ia.respostasMuitoRapidas')], placeholder: 'gsk_…', link: 'groqkeys',
      intro: t('settings.ia.groq.intro')
    },
    nvidia: {
      icon: ICON_CHIP, brings: [t('settings.ia.gratisSemCartao'), t('settings.ia.modelosGrandesAbertos')], placeholder: 'nvapi-…', link: 'nvidiakeys',
      intro: t('settings.ia.nvidia.intro')
    },
    gemini: {
      icon: ICON_SPARK, brings: [t('settings.ia.gratisSemCartao'), t('settings.ia.geminiGemmaGoogle')], placeholder: 'AIza…', link: 'geminikeys',
      intro: t('settings.ia.modelosGeminiGemmaPela'),
      trainsNote: t('settings.ia.planoGratisForaUniao')
    },
    cloudflare: {
      icon: '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M7 18h11a3.5 3.5 0 0 0 .4-7A6 6 0 0 0 7.1 9.6 4.2 4.2 0 0 0 7 18z"/>',
      brings: [t('settings.ia.gratisSemCartao'), t('settings.ia.cotaDiariaConta')], placeholder: t('settings.ia.tokenApi'), link: 'cloudflarekeys', account: true,
      intro: t('settings.ia.modelosAbertosCloudflareWorkers')
    },
    zai: {
      icon: ICON_STAR, brings: [t('settings.ia.gratisSemCartao'), t('settings.ia.zai.brings')], placeholder: t('settings.ia.zai.placeholder'), link: 'zaikeys',
      intro: t('settings.ia.zai.intro')
    },
    mistral: {
      icon: ICON_WIND, brings: [t('settings.ia.gratisPlanoExperiment'), t('settings.ia.modelosEuropeus')], placeholder: t('settings.ia.32LetrasNumeros'), link: 'mistralkeys',
      intro: t('settings.ia.modelosMistralPeloPlano'),
      trainsNote: t('settings.ia.planoExperimentMistralPode')
    },
    llamacpp: {
      icon: '<rect x="3" y="4" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M8 20h8M12 16v4"/>',
      brings: [t('settings.ia.rodaPc'), t('settings.ia.nadaSaiPc')], placeholder: 'http://127.0.0.1:8080', link: 'llamacpp', local: true,
      intro: t('settings.ia.opcionalQuemJaRoda')
    }
  }));

  /** "conectado", "desconectado" ou "chave recusada", no canto do cartão. */
  const stateLabel = (on, invalid) => t(on ? (invalid ? 'settings.ia.state.refused' : 'settings.ia.state.on') : 'settings.ia.state.off');
  const testBox = (paid) => `<blockquote class="ia-test"><p>${escapeHtml(lastTest.text)}</p><small>${escapeHtml(lastTest.model)} · ${seconds(lastTest.ms)}${paid ? ` · ${escapeHtml(t('settings.ia.paidModel'))}` : ''}</small></blockquote>`;

  /** Por que este modelo: o motor manda { c: código, n: número }; uma lista salva por uma versão antiga já é texto. */
  const reason = (r) => (typeof r === 'string' ? r : t(`settings.ia.why.${r.c}`, { n: I18n.fmtNumber(r.n || 0) }));
  const reasons = (m) => m.reasons.map((r) => `<li>${escapeHtml(reason(r))}</li>`).join('');

  /** O modelo que o Nexo escolheu, ou por que não há um agora (limite, lista ainda não baixada). */
  function providerModel(g) {
    const vars = { name: g.name };
    if (g.model) {
      const others = g.alternatives.length ? `<small>${escapeHtml(t('settings.ia.eleChegarLimite', { join: g.alternatives.map((m) => m.name).join(', ') }))}</small>` : '';
      return `<div class="ia-model"><small>${escapeHtml(t('settings.ia.modelOf', vars))}</small><b>${escapeHtml(g.model.name)}</b><ul class="conn-brings">${reasons(g.model)}</ul>${others}</div>`;
    }
    if (g.limitedUntil) {
      const all = g.limitedUntil - Date.now() > 3 * 3600000;
      return `<p class="notes-line warn">${escapeHtml(t(all ? 'settings.ia.limit.all' : 'settings.ia.limit.first', { ...vars, time: time(g.limitedUntil) }))}</p>`;
    }
    return g.connected && g.modelCount === 0 && !g.invalid ? `<p class="muted">${escapeHtml(t('settings.ia.listPending', vars))}</p>` : '';
  }

  /** O cartão de um provedor da fila (g: o resumo dele em state.providers). */
  function providerCard(s, g) {
    const c = PROV[g.id];
    if (!c) return '';
    const id = g.id;
    const name = escapeHtml(g.name);
    const vars = { name: g.name };
    const list = Array.isArray(s.providers) ? s.providers : [g];
    const at = list.findIndex((x) => x.id === id);
    const queue = [...(s.connected ? ['OpenRouter'] : []), ...list.slice(0, Math.max(0, at)).filter((x) => x.connected && !x.invalid).map((x) => x.name)];
    const trains = c.trainsNote ? `<p class="notes-line">${escapeHtml(c.trainsNote)}</p>` : '';
    const where = queue.length ? t('settings.ia.queue.after', { ...vars, others: queue.join(', ') }) : t('settings.ia.primeiroFilaAgoraConversa', vars);
    const fieldLabel = c.local ? t('settings.ia.enderecoLlamaServerNeste') : t(c.account ? 'settings.ia.pasteToken' : 'settings.ia.pasteKey', { ...vars, hint: c.account ? '' : keyHint(id) });
    const createLabel = c.local ? t('settings.ia.comoRodarLlamaServer') : t(c.account ? 'settings.ia.createToken' : 'settings.ia.createKey', vars);
    const connectedText = c.local || g.auto ? t('settings.ia.connectedLocal') : t('settings.ia.conectadoChave');
    const body = g.connected
      ? `<p class="muted">${escapeHtml(connectedText)} ${escapeHtml(where)}</p>
        ${g.invalid ? `<p class="notes-line warn">${escapeHtml(t('settings.ia.naoAceitouMaisChave', vars))}</p>` : ''}
        ${g.persistent ? '' : `<p class="notes-line warn">${escapeHtml(t('settings.ia.sistemaNaoTemCofre'))}</p>`}
        ${trains}${providerModel(g)}${g.usedToday ? `<p class="muted">${escapeHtml(t('settings.ia.answersToday', { ...vars, n: I18n.fmtNumber(g.usedToday) }))}</p>` : ''}
        ${!s.connected && lastTest && lastTest.via === id ? testBox(false) : ''}
        <div class="btn-row">${s.connected ? '' : `<button class="btn primary sm" type="button" data-ia="test">${escapeHtml(t('settings.ia.testarIa'))}</button>`}<button class="btn sm ghost" type="button" data-ia="prov-off" data-prov="${id}">${escapeHtml(t('settings.ia.disconnectName', vars))}</button></div>`
      : `<p class="muted">${escapeHtml(c.intro)}</p>${trains}
        <div data-ia-form>${c.account ? `<label class="field"><span>${escapeHtml(t('settings.ia.cloudflareAccount'))}</span><input data-campo="conta" type="text" autocomplete="off" spellcheck="false" placeholder="0123abcd…" /></label>` : ''}
        <label class="field"><span>${escapeHtml(fieldLabel)}</span><div class="key-row"><input data-campo="chave" type="${c.local ? 'text' : 'password'}" autocomplete="off" placeholder="${escapeHtml(c.placeholder)}" /><button class="btn sm" type="button" data-ia="prov-key" data-prov="${id}">${escapeHtml(t(c.local ? 'settings.ia.use' : 'settings.ia.usarChave'))}</button></div></label></div>
        <div class="btn-row"><button class="link" type="button" data-ia="prov-keys" data-prov="${id}">${escapeHtml(createLabel)}</button></div>`;
    return `<article class="conn-card" data-brand="ia" data-prov-card="${id}"><header>${mark(c.icon)}<div><h4>${name}</h4><ul class="conn-brings">${c.brings.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul></div>${status(g.connected && !g.invalid, stateLabel(g.connected, g.invalid))}</header>${body}</article>`;
  }

  /** O cartão do Groq: grátis, opcional, o primeiro da fila depois do OpenRouter. */
  const groqCard = (s) => providerCard(s, s.groq || { id: 'groq', name: 'Groq', connected: false });
  /** Todos os provedores da fila (estado antigo, sem providers: só o Groq). */
  const providerCards = (s) => (Array.isArray(s.providers) && s.providers.length ? s.providers.map((g) => providerCard(s, g)).join('') : groqCard(s));

  function render() {
    const s = state;
    if (!bridge?.iaGet) { host.innerHTML = '<p class="muted">' + t('settings.ia.disponivelAplicativoDesktop') + '</p>'; return; }
    if (!s) { host.innerHTML = '<p class="muted">' + t('settings.ia.carregando') + '</p>'; return; }
    const model = s.recommended
      ? `<div class="ia-model"><small>${escapeHtml(t('settings.ia.modeloGratisEscolhidoPelo'))}</small><b>${escapeHtml(s.recommended.name)}</b><ul class="conn-brings">${reasons(s.recommended)}</ul>${s.alternatives.length ? `<small>${escapeHtml(t('settings.ia.ifBusy', { join: s.alternatives.map((m) => m.name).join(', ') }))}</small>` : ''}</div>`
      : `<p class="muted">${escapeHtml(t(s.modelsAt ? 'settings.ia.naoAcheiNenhumModelo' : 'settings.ia.listaModelosAindaNao'))}</p>`;
    const changed = s.changed ? `<p class="notes-line">${escapeHtml(t('settings.ia.modelChanged', { from: s.changed.from, to: s.changed.to }))} <button class="link" type="button" data-ia="dismiss">${escapeHtml(t('settings.ia.gotIt'))}</button></p>` : '';
    const vault = s.connected && !s.persistent ? `<p class="notes-line warn">${escapeHtml(t('settings.ia.sistemaNaoTemCofre'))}</p>` : '';
    const invalid = s.invalid ? `<p class="notes-line warn">${escapeHtml(t('settings.ia.openrouterNaoAceitouMais'))}</p>` : '';
    const tested = lastTest ? testBox(lastTest.via === 'pago') : '';
    const paid = `<details class="ia-paid"${s.paid.on ? ' open' : ''}><summary>${escapeHtml(t('settings.ia.modelosPagosUsaSeus'))}</summary>
        <p class="notes-line">${escapeHtml(t('settings.ia.paidNotice'))}</p>
        <label class="switch compact"><input type="checkbox" data-ia-paid="on" ${s.paid.on ? 'checked' : ''}/><i></i><span>${escapeHtml(t('settings.ia.usarModeloPagoQuando'))}</span></label>
        <label class="field"><span>${escapeHtml(t('settings.ia.orCap'))}</span><div class="key-row"><input id="ia-cap" type="number" min="0" max="1000" step="0.5" value="${Number(s.paid.capUsd) || 0}" /><button class="btn sm" type="button" data-ia="cap">${escapeHtml(t('settings.ia.salvarTeto'))}</button></div></label>
        ${s.key && Number.isFinite(s.key.usageMonthly) ? `<small class="muted">${escapeHtml(t('settings.ia.accountSpent', { usd: money(s.key.usageMonthly) }))}</small>` : ''}
      </details>`;
    const keyBlock = `<details class="steam-key"><summary>${escapeHtml(t('settings.ia.jaTenhoChaveOpenrouter'))}</summary>
        <label class="field"><span>${escapeHtml(t('settings.ia.coleChaveComecaSk'))}</span><div class="key-row"><input id="ia-key" type="password" autocomplete="off" placeholder="sk-or-…" /><button class="btn sm" type="button" data-ia="key">${escapeHtml(t('settings.ia.usarChave'))}</button></div></label>
        <div class="btn-row"><button class="link" type="button" data-ia="keys">${escapeHtml(t('settings.ia.ondePegoMinhaChave'))}</button></div></details>`;

    const body = s.connected
      ? `<p class="muted">${escapeHtml(t(s.source === 'oauth' ? 'settings.ia.connectedBrowser' : 'settings.ia.conectadoChave'))} <button class="link" type="button" data-ia="conversa">${escapeHtml(t('settings.ia.talk'))}</button></p>
        ${invalid}${vault}${changed}${model}${quota(s)}${tested}
        <div class="btn-row"><button class="btn primary sm" type="button" data-ia="test">${escapeHtml(t('settings.ia.testarIa'))}</button><button class="btn sm ghost" type="button" data-ia="models">${escapeHtml(t('settings.ia.atualizarModelos'))}</button><button class="btn sm ghost" type="button" data-ia="off">${escapeHtml(t('settings.ia.disconnect'))}</button></div>
        ${paid}`
      : `<p class="muted">${escapeHtml(t('settings.ia.openrouterIntro'))}</p>
        <p class="muted">${escapeHtml(t('settings.ia.conectarAbreSiteOpenrouter'))}</p>
        <div class="btn-row"><button class="btn primary sm" type="button" data-ia="connect">${escapeHtml(t('settings.ia.conectarOpenrouter'))}</button></div>
        ${keyBlock}`;
    const ctx = { t, esc: escapeHtml, money, num: I18n.fmtNumber, dia: (at) => I18n.fmtDate(at, { dateStyle: 'long', timeZone: 'UTC' }), hora: time, dica: keyHint, status, icone: mark(ICON_MONEY), aberto: isOpen, escolhido: picked };
    host.innerHTML = `${window.NexoIaGuia.render(s, ctx)}<article class="conn-card" data-brand="ia"><header>${mark(ICON_STAR)}<div><h4>OpenRouter</h4><ul class="conn-brings"><li>${escapeHtml(t('settings.ia.modelosGratis2'))}</li><li>${escapeHtml(t('settings.ia.propriaConta'))}</li></ul></div>${status(s.connected && !s.invalid, stateLabel(s.connected, s.invalid))}</header>${body}</article>
      ${group('outros', t('settings.ai.others'), providerCards(s))}${group('pagas', t('settings.ai.paid'), window.NexoIaPagas.cartao(s, ctx))}`;
  }

  /** Provedores extras ficam recolhidos: quem só quer a IA grátis vê um botão, não oito formulários. */
  const group = (id, title, html) => (html ? `<details class="aj-more" data-ia-open="${id}"${isOpen(id) ? ' open' : ''}><summary>${escapeHtml(title)}</summary>${html}</details>` : '');

  async function refresh() {
    if (!bridge?.iaGet) { render(); return; }
    try { state = await bridge.iaGet(); } catch { state = null; }
    render();
  }

  host.addEventListener('change', async (event) => {
    if (event.target.name === 'ia-guia') { picked = event.target.value; render(); host.querySelector(`[name="ia-guia"][value="${picked}"]`)?.focus(); return; }
    const sel = event.target.closest('[data-byok-model], [data-byok-on]');
    if (!sel || !bridge?.iaSetByok) return;
    const chave = sel.dataset.byokOn; // um liga e desliga; sem ele, é a escolha do modelo
    try { state = await bridge.iaSetByok(chave ? { [chave]: sel.checked } : { model: { [sel.dataset.byokModel]: sel.value } }); if (!chave) showToast(t('settings.ia.modeloPagoSalvo')); } catch (error) { showToast(why(error)); }
    render();
  });

  host.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-ia]');
    if (!button) return;
    const action = button.dataset.ia;
    if (action === 'conversa') { Nexo.go('cortex'); Nexo.showCortexPart?.('conversa', { scroll: true }); return; }
    try {
      if (action === 'connect') {
        setButtonBusy(button, true, t('settings.ia.esperandoOpenrouter'));
        showToast(t('settings.ia.continueNavegadorPaginaOpenrouter'));
        try { state = await bridge.iaConnect(); lastTest = null; showToast(t('settings.ia.openrouterConectado')); } finally { setButtonBusy(button, false); }
      }
      if (action === 'key') {
        setButtonBusy(button, true, t('settings.ia.conferindo'));
        try { state = await bridge.iaSetKey(document.getElementById('ia-key').value); lastTest = null; showToast(t('settings.ia.chaveAceitaPeloOpenrouter')); } finally { setButtonBusy(button, false); }
      }
      if (action === 'keys') bridge.openLink('openrouterkeys');
      const prov = button.dataset.prov;
      const provName = [...(state?.providers || []), ...(state?.paidKeys || [])].find((p) => p.id === prov)?.name || prov;
      /** O campo do mesmo formulário do botão: o guia e o cartão têm os mesmos campos na tela. */
      const field = (nome) => button.closest('[data-ia-form]')?.querySelector(`[data-campo="${nome}"]`);
      const provLink = { openai: 'openaikeys', anthropic: 'anthropickeys', googlepago: 'geminikeys', groq: 'groqkeys', nvidia: 'nvidiakeys', cloudflare: 'cloudflarekeys', zai: 'zaikeys', gemini: 'geminikeys', mistral: 'mistralkeys', llamacpp: 'llamacpp' }[prov];
      if (action === 'prov-keys' && provLink) bridge.openLink(provLink);
      if (action === 'prov-key') {
        setButtonBusy(button, true, t('settings.ia.conferindo'));
        const account = field('conta');
        const value = field('chave').value.trim();
        try { state = await bridge.iaSetProviderKey(prov, account ? `${account.value.trim().toLowerCase()}:${value}` : value); showToast(prov === 'llamacpp' ? t('settings.ia.llamaFound') : t('settings.ia.keyAccepted', { name: provName })); } finally { setButtonBusy(button, false); }
      }
      if (action === 'prov-off') {
        state = await bridge.iaDisconnectProvider(prov);
        showToast(t('settings.ia.desconectadoChaveContinuaConta2', { provName }), provLink ? { label: t('settings.ia.open'), run: () => bridge.openLink(provLink) } : undefined);
      }
      if (action === 'off') {
        state = await bridge.iaDisconnect(); lastTest = null;
        showToast(t('settings.ia.desconectadoChaveContinuaConta'), { label: t('settings.ia.open'), run: () => bridge.openLink('openrouterkeys') });
      }
      if (action === 'models') { setButtonBusy(button, true, t('settings.ia.atualizando')); try { state = await bridge.iaRefreshModels(); } finally { setButtonBusy(button, false); } }
      if (action === 'dismiss') state = await bridge.iaDismissChange();
      if (action === 'byok-cap') { const tokens = field('tokens'); state = await bridge.iaSetByok({ capUsd: Number(field('teto').value), ...(tokens ? { tokensDia: Number(tokens.value) } : {}) }); showToast(t('settings.ia.tetoChavesPagasSalvo')); }
      if (action === 'cap') { state = await bridge.iaSetPaid({ capUsd: Number(document.getElementById('ia-cap').value) }); showToast(t('settings.ia.tetoSalvo')); }
      if (action === 'test') {
        setButtonBusy(button, true, t('settings.ia.perguntando'));
        try { const out = await bridge.iaTest(); lastTest = out; state = out.state || state; } finally { setButtonBusy(button, false); }
      }
    } catch (error) { showToast(why(error)); await refresh(); return; }
    render();
    Nexo.emit('ia', state);
  });
  host.addEventListener('change', async (event) => {
    if (event.target.dataset.iaPaid !== 'on') return;
    try { state = await bridge.iaSetPaid({ on: event.target.checked }); render(); }
    catch (error) { event.target.checked = !event.target.checked; showToast(why(error)); }
  });
  Nexo.on('view', (view) => { if (view === 'settings') refresh().catch((error) => showToast(why(error))); });
  document.addEventListener('nexo:locale-changed', render);
  /** A Conversa manda para cá quem quer outra IA: abre o guia já no lugar. */
  Nexo.openIaGuide = () => {
    const guide = host.querySelector('[data-ia-open="guia"]');
    if (guide) guide.open = true;
    Nexo.spotlight?.(guide || document.getElementById('ia-sheet'));
  };
  render();
})();
