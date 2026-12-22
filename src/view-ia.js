/*
 * Ajustes → Conexões → IA na nuvem (fatia 1: OpenRouter). Conectar pelo navegador ou colar uma chave, ver o modelo
 * grátis que o Nexo escolheu (e por quê), a cota grátis de hoje, testar e desconectar. Modelos pagos ficam num canto,
 * desligados por padrão, com teto do mês e o aviso de que essa parte ainda vai mudar.
 * A chave nunca chega aqui: a tela só recebe "conectado" e os números da conta.
 * Fatia 5: o Groq, o primeiro provedor grátis além do OpenRouter (chave colada; entra quando os grátis do OpenRouter
 * não respondem, ou sozinho). 0.11.15: NVIDIA NIM, Google AI Studio e Mistral, na mesma fila, um cartão para cada.
 */
(() => {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = window.nexoDesktop;
  const host = document.getElementById('ia-card');
  if (!host) return;
  let state = null;
  let lastTest = null;

  const time = (at) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  // O Electron embrulha o erro do processo principal ("Error invoking remote method 'ia:x': Error: …"): mostra só a frase.
  const why = (error) => String((error && error.message) || '').replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '') || t('settings.ia.naoFoiPossivelConcluir');
  const status = (on, label) => `<span class="conn-status${on ? ' on' : ''}"><i></i>${escapeHtml(label)}</span>`;

  function quota(s) {
    if (s.exhaustedUntil) return `<p class="notes-line warn">${t('settings.ia.cotaGratisHojeAcabou')} ${escapeHtml(time(s.exhaustedUntil))}.</p>`;
    const d = s.key && s.key.daily;
    if (d && Number.isFinite(d.limit) && Number.isFinite(d.used)) {
      return `<p class="muted">${t('settings.ia.cotaGratisHoje')} <b>${d.used} de ${d.limit}</b> perguntas usadas${d.limit <= 50 ? ' (com US$ 10 em créditos comprados uma vez, o OpenRouter libera 1000 por dia)' : ''}.</p>`;
    }
    return s.usedToday ? `<p class="muted">${t('settings.ia.perguntasFeitasHojePelo')} <b>${s.usedToday}</b>.</p>` : '';
  }

  /*
   * Os provedores grátis da fila depois do OpenRouter (Groq → NVIDIA NIM → Google AI Studio → Mistral): um cartão para
   * cada, com o texto de cada um. Os que podem treinar com o que é enviado avisam e ficam no fim da fila.
   */
  const ICON_BOLT = '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M13 3 5 13h6l-1 8 8-10h-6z"/>';
  const ICON_CHIP = '<rect x="6" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>';
  const ICON_SPARK = '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M12 3c.8 4.6 3.4 7.2 9 9-5.6 1.8-8.2 4.4-9 9-.8-4.6-3.4-7.2-9-9 5.6-1.8 8.2-4.4 9-9z"/>';
  const ICON_WIND = '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>';
  const PROV = porIdioma(() => ({
    groq: {
      icon: ICON_BOLT, brings: [t('settings.ia.gratisSemCartao'), t('settings.ia.respostasMuitoRapidas')], placeholder: 'gsk_…', link: 'groqkeys',
      intro: 'Um provedor <b>grátis</b> e opcional, sem cartão. Ele entra quando os modelos grátis do OpenRouter estão ocupados ou a cota do dia acabou (e funciona sozinho, se você não usar o OpenRouter). Cada modelo do Groq tem o próprio limite grátis por dia: quando um chega no limite, o Nexo passa para o próximo. Por padrão, o Groq não guarda o que você manda.'
    },
    nvidia: {
      icon: ICON_CHIP, brings: [t('settings.ia.gratisSemCartao'), t('settings.ia.modelosGrandesAbertos')], placeholder: 'nvapi-…', link: 'nvidiakeys',
      intro: 'Os modelos abertos que a NVIDIA hospeda (Nemotron, Llama, DeepSeek e outros), <b>grátis</b> para testar. Entra depois do Groq. O limite é da conta, cerca de 40 perguntas por minuto somando todos os modelos: quando chega nele, o Nexo pula a NVIDIA por um minuto. A NVIDIA não treina com o que você manda. Criar a chave pode pedir a confirmação de um número de telefone.'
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

  /** O cartão de um provedor da fila (g: o resumo dele em state.providers). */
  function providerCard(s, g) {
    const c = PROV[g.id];
    if (!c) return '';
    const id = g.id;
    const name = escapeHtml(g.name);
    const label = g.connected ? (g.invalid ? 'chave recusada' : 'conectado') : 'desconectado';
    const list = Array.isArray(s.providers) ? s.providers : [g];
    const at = list.findIndex((x) => x.id === id);
    const queue = [...(s.connected ? ['OpenRouter'] : []), ...list.slice(0, Math.max(0, at)).filter((x) => x.connected && !x.invalid).map((x) => x.name)];
    const model = g.model
      ? `<div class="ia-model"><small>${t('settings.ia.modelo')} ${name} escolhido pelo Nexo</small><b>${escapeHtml(g.model.name)}</b><ul class="conn-brings">${g.model.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>${g.alternatives.length ? `<small>${t('settings.ia.eleChegarLimite', { join: g.alternatives.map((m) => escapeHtml(m.name)).join(', ') })}</small>` : ''}</div>`
      : g.limitedUntil ? `<p class="notes-line warn">${t('settings.ia.chegaramLimite', { v: t('settings.ia.modelosGratis'), name, now: g.limitedUntil - Date.now() > 3 * 3600000 ? 'Voltam' : t('settings.ia.primeiroVolta'), limitedUntil: escapeHtml(time(g.limitedUntil)) })}</p>`
        : g.connected ? (g.modelCount === 0 && !g.invalid ? `<p class="muted">${t('settings.ia.aindaNaoFoiBaixada', { v: t('settings.ia.listaModelos'), name })}</p>` : '') : '';
    const trains = c.trainsNote ? `<p class="notes-line">${escapeHtml(c.trainsNote)}</p>` : '';
    const where = queue.length ? t('settings.ia.entraQuandoNaoResponder', { name, join: queue.join(', '), queue: queue.length > 1 ? 'conseguem' : 'consegue' }) : t('settings.ia.primeiroFilaAgoraConversa', { name });
    const body = g.connected
      ? `<p class="muted">${t('settings.ia.conectadoChave')} ${where}</p>
        ${g.invalid ? `<p class="notes-line warn">${t('settings.ia.naoAceitouMaisChave', { name })}</p>` : ''}
        ${!g.persistent ? '<p class="notes-line warn">' + t('settings.ia.sistemaNaoTemCofre') + '</p>' : ''}
        ${trains}${model}${g.usedToday ? `<p class="muted">${t('settings.ia.respostasHoje', { name })} <b>${g.usedToday}</b>.</p>` : ''}
        ${!s.connected && lastTest && lastTest.via === id ? `<blockquote class="ia-test"><p>${escapeHtml(lastTest.text)}</p><small>${escapeHtml(lastTest.model)} · ${(lastTest.ms / 1000).toFixed(1)} s</small></blockquote>` : ''}
        <div class="btn-row">${s.connected ? '' : '<button class="btn primary sm" type="button" data-ia="test">' + t('settings.ia.testarIa') + '</button>'}<button class="btn sm ghost" type="button" data-ia="prov-off" data-prov="${id}">${t('settings.ia.desconectar')} ${name}</button></div>`
      : `<p class="muted">${c.intro}</p>${trains}
        ${c.account ? `<label class="field"><span>ID da conta da Cloudflare (32 letras e números)</span><input id="ia-${id}-account" type="text" autocomplete="off" spellcheck="false" placeholder="0123abcd…" /></label>` : ''}
        <label class="field"><span>${c.local ? t('settings.ia.enderecoLlamaServerNeste') : t('settings.ia.coleElaFicaCifrada', { account: c.account ? t('settings.ia.tokenApi2') : t('settings.ia.chave'), name, account2: c.account ? '' : ` (${escapeHtml(g.keyHint)})`, name2: name })}</span><div class="key-row"><input id="ia-${id}-key" type="${c.local ? 'text' : 'password'}" autocomplete="off" placeholder="${escapeHtml(c.placeholder)}" /><button class="btn sm" type="button" data-ia="prov-key" data-prov="${id}">${c.local ? 'Usar' : t('settings.ia.usarChave')}</button></div></label>
        <div class="btn-row"><button class="link" type="button" data-ia="prov-keys" data-prov="${id}">${c.local ? t('settings.ia.comoRodarLlamaServer') : t('settings.ia.criarGratis', { account: c.account ? t('settings.ia.token') : t('settings.ia.chave2'), name })}</button></div>`;
    return `<article class="conn-card" data-brand="ia" data-prov-card="${id}"><header><span class="conn-mark" data-mark="ia" aria-hidden="true"><svg viewBox="0 0 24 24">${c.icon}</svg></span><div><h4>${name}</h4><ul class="conn-brings">${c.brings.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul></div>${status(g.connected && !g.invalid, label)}</header>${body}</article>`;
  }
  /*
   * Chaves pagas de outros provedores (OpenAI, Google, Anthropic), com teto local do mês: só entram quando todos os grátis falham,
   * e o Nexo soma o custo de cada resposta para nunca passar do teto. O aviso de "em construção" vale aqui também.
   */
  function byokCard(s) {
    const list = Array.isArray(s.paidKeys) ? s.paidKeys : [];
    if (!list.length) return '';
    const b = s.byok || { capUsd: 0, spentUsd: 0 };
    const money = (v) => `US$ ${Number(v || 0).toFixed(2)}`;
    const rows = list.map((k) => {
      const opts = k.models.map((m) => `<option value="${escapeHtml(m.id)}"${m.id === k.model ? ' selected' : ''}>${t('settings.ia.usMilhaoTokens', { label: escapeHtml(m.label), in: m.in, out: m.out })}</option>`).join('');
      const name = escapeHtml(k.name);
      return k.connected
        ? `<div class="ia-paid-key"><p class="muted"><b>${name}</b>: conectado.${k.invalid ? ` <span class="warn">${t('settings.ia.chaveFoiRecusadaCole')}</span>` : ''}${!k.persistent ? ' A chave vale só até fechar o Nexo (sem cofre de senhas).' : ''}</p>
          <label class="field"><span>Modelo</span><select data-byok-model="${k.id}">${opts}</select></label>
          <div class="btn-row"><button class="btn sm ghost" type="button" data-ia="prov-off" data-prov="${k.id}">Desconectar ${name}</button></div></div>`
        : `<div class="ia-paid-key"><label class="field"><span>${t('settings.ia.chavePaga')} ${name} (${escapeHtml(k.keyHint)}). Fica cifrada neste PC.</span><div class="key-row"><input id="ia-${k.id}-key" type="password" autocomplete="off" placeholder="${{ openai: 'sk-…', anthropic: 'sk-ant-…' }[k.id] || 'AIza…'}" /><button class="btn sm" type="button" data-ia="prov-key" data-prov="${k.id}">${t('settings.ia.usarChave')}</button></div></label>
          <div class="btn-row"><button class="link" type="button" data-ia="prov-keys" data-prov="${k.id}">${t('settings.ia.ondePegoChave')}</button></div></div>`;
    }).join('');
    return `<article class="conn-card" data-brand="ia" data-prov-card="pagos"><header><span class="conn-mark" data-mark="ia" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M14.8 9.3c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1.2 1.7 2.8 2.1 2.8.9 2.8 2.1-1.2 2-2.8 2c-1.3 0-2.4-.5-2.9-1.5M12 6.5v11"/></svg></span><div><h4>${t('settings.ia.chavesPagas')}</h4><ul class="conn-brings"><li>${t('settings.ia.openaiGoogleAnthropic')}</li><li>${t('settings.ia.tetoMes')}</li></ul></div>${status(list.some((k) => k.connected) && b.capUsd > 0, b.capUsd > 0 ? `${money(b.spentUsd)} de ${money(b.capUsd)}` : 'sem teto')}</header>
      <p class="notes-line">${escapeHtml(s.paidNotice || '')}</p>
      <p class="muted">${t('settings.ia.useSuasChavesPagas')}</p>
      <label class="field"><span>${t('settings.ia.tetoMesChavesPagas', { spentUsd: money(b.spentUsd) })}</span><div class="key-row"><input id="ia-byok-cap" type="number" min="0" max="1000" step="0.5" value="${Number(b.capUsd) || 0}" /><button class="btn sm" type="button" data-ia="byok-cap">${t('settings.ia.salvarTeto')}</button></div></label>
      ${rows}</article>`;
  }

  /** O cartão do Groq: grátis, opcional, o primeiro da fila depois do OpenRouter. */
  const groqCard = (s) => providerCard(s, s.groq || { id: 'groq', name: 'Groq', keyHint: t('settings.ia.comecaGsk'), connected: false });
  /** Todos os provedores da fila (estado antigo, sem providers: só o Groq). */
  const providerCards = (s) => (Array.isArray(s.providers) && s.providers.length ? s.providers.map((g) => providerCard(s, g)).join('') : groqCard(s));

  function render() {
    const s = state;
    if (!bridge?.iaGet) { host.innerHTML = '<p class="muted">' + t('settings.ia.disponivelAplicativoDesktop') + '</p>'; return; }
    if (!s) { host.innerHTML = '<p class="muted">' + t('settings.ia.carregando') + '</p>'; return; }
    const motivos = s.recommended ? `<ul class="conn-brings">${s.recommended.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>` : '';
    const model = s.recommended
      ? `<div class="ia-model"><small>${t('settings.ia.modeloGratisEscolhidoPelo')}</small><b>${escapeHtml(s.recommended.name)}</b>${motivos}${s.alternatives.length ? `<small>Se ele estiver ocupado: ${s.alternatives.map((m) => escapeHtml(m.name)).join(', ')}.</small>` : ''}</div>`
      : `<p class="muted">${s.modelsAt ? t('settings.ia.naoAcheiNenhumModelo') : t('settings.ia.listaModelosAindaNao')}</p>`;
    const changed = s.changed ? `<p class="notes-line">${t('settings.ia.deixouSerGratisNexo', { v: t('settings.ia.modelo2'), from: escapeHtml(s.changed.from), to: escapeHtml(s.changed.to) })} <button class="link" type="button" data-ia="dismiss">Entendi</button></p>` : '';
    const vault = s.connected && !s.persistent ? '<p class="notes-line warn">' + t('settings.ia.sistemaNaoTemCofre') + '</p>' : '';
    const invalid = s.invalid ? '<p class="notes-line warn">' + t('settings.ia.openrouterNaoAceitouMais') + '</p>' : '';
    const tested = lastTest ? `<blockquote class="ia-test"><p>${escapeHtml(lastTest.text)}</p><small>${escapeHtml(lastTest.model)} · ${(lastTest.ms / 1000).toFixed(1)} s${lastTest.via === 'pago' ? ' · modelo pago' : ''}</small></blockquote>` : '';
    const paid = `<details class="ia-paid"${s.paid.on ? ' open' : ''}><summary>${t('settings.ia.modelosPagosUsaSeus')}</summary>
        <p class="notes-line">${escapeHtml(s.paidNotice)}</p>
        <label class="switch compact"><input type="checkbox" data-ia-paid="on" ${s.paid.on ? 'checked' : ''}/><i></i><span>${t('settings.ia.usarModeloPagoQuando')}</span></label>
        <label class="field"><span>Teto de gasto por mês (US$). Passou dele, o Nexo volta só para os grátis.</span><div class="key-row"><input id="ia-cap" type="number" min="0" max="1000" step="0.5" value="${Number(s.paid.capUsd) || 0}" /><button class="btn sm" type="button" data-ia="cap">${t('settings.ia.salvarTeto')}</button></div></label>
        ${s.key && Number.isFinite(s.key.usageMonthly) ? `<small class="muted">${t('settings.ia.gastoContaNesteMes', { usageMonthly: s.key.usageMonthly.toFixed(2) })}</small>` : ''}
      </details>`;
    const keyBlock = `<details class="steam-key"><summary>${t('settings.ia.jaTenhoChaveOpenrouter')}</summary>
        <label class="field"><span>${t('settings.ia.coleChaveComecaSk')}</span><div class="key-row"><input id="ia-key" type="password" autocomplete="off" placeholder="sk-or-…" /><button class="btn sm" type="button" data-ia="key">${t('settings.ia.usarChave')}</button></div></label>
        <div class="btn-row"><button class="link" type="button" data-ia="keys">${t('settings.ia.ondePegoMinhaChave')}</button></div></details>`;

    const body = s.connected
      ? `<p class="muted">${t('settings.ia.conectadoConverseElaCortex', { source: s.source === 'oauth' ? t('settings.ia.peloNavegadorChaveCriada') : t('settings.ia.chave3') })} <button class="link" type="button" data-ia="conversa">Conversa</button>.</p>
        ${invalid}${vault}${changed}${model}${quota(s)}${tested}
        <div class="btn-row"><button class="btn primary sm" type="button" data-ia="test">${t('settings.ia.testarIa')}</button><button class="btn sm ghost" type="button" data-ia="models">${t('settings.ia.atualizarModelos')}</button><button class="btn sm ghost" type="button" data-ia="off">Desconectar</button></div>
        ${paid}`
      : `<p class="muted">${t('settings.ia.iaNexoUsaModelos')} <b>grátis</b> ${t('settings.ia.nuvemPropriaContaOpenrouter')}</p>
        <p class="muted">${t('settings.ia.conectarAbreSiteOpenrouter')}</p>
        <div class="btn-row"><button class="btn primary sm" type="button" data-ia="connect">${t('settings.ia.conectarOpenrouter')}</button></div>
        ${keyBlock}`;
    host.innerHTML = `<article class="conn-card" data-brand="ia"><header><span class="conn-mark" data-mark="ia" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></span><div><h4>OpenRouter</h4><ul class="conn-brings"><li>${t('settings.ia.modelosGratis2')}</li><li>${t('settings.ia.propriaConta')}</li></ul></div>${status(s.connected && !s.invalid, s.connected ? (s.invalid ? 'chave recusada' : 'conectado') : 'desconectado')}</header>${body}</article>
      ${group('outros', NexoI18n.t('settings.ai.others'), providerCards(s))}${group('pagas', NexoI18n.t('settings.ai.paid'), byokCard(s))}`;
  }

  /** Provedores extras ficam recolhidos: quem só quer a IA grátis vê um botão, não oito formulários. */
  const group = (id, title, html) => (html ? `<details class="aj-more" data-ia-group="${id}"${host.querySelector(`[data-ia-group="${id}"]`)?.open ? ' open' : ''}><summary>${escapeHtml(title)}</summary>${html}</details>` : '');

  async function refresh() {
    if (!bridge?.iaGet) { render(); return; }
    try { state = await bridge.iaGet(); } catch { state = null; }
    render();
  }

  host.addEventListener('change', async (event) => {
    const sel = event.target.closest('[data-byok-model]');
    if (!sel || !bridge?.iaSetByok) return;
    try { state = await bridge.iaSetByok({ model: { [sel.dataset.byokModel]: sel.value } }); showToast(t('settings.ia.modeloPagoSalvo')); } catch (error) { showToast(why(error)); }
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
      const provName = (state?.providers || []).find((p) => p.id === prov)?.name || prov;
      const provLink = { openai: 'openaikeys', anthropic: 'anthropickeys', googlepago: 'geminikeys', groq: 'groqkeys', nvidia: 'nvidiakeys', cloudflare: 'cloudflarekeys', gemini: 'geminikeys', mistral: 'mistralkeys', llamacpp: 'llamacpp' }[prov];
      if (action === 'prov-keys' && provLink) bridge.openLink(provLink);
      if (action === 'prov-key') {
        setButtonBusy(button, true, t('settings.ia.conferindo'));
        const account = document.getElementById(`ia-${prov}-account`);
        const value = document.getElementById(`ia-${prov}-key`).value.trim();
        try { state = await bridge.iaSetProviderKey(prov, account ? `${account.value.trim().toLowerCase()}:${value}` : value); showToast(prov === 'llamacpp' ? 'llama-server encontrado.' : `Chave aceita pelo ${provName}.`); } finally { setButtonBusy(button, false); }
      }
      if (action === 'prov-off') {
        state = await bridge.iaDisconnectProvider(prov);
        showToast(t('settings.ia.desconectadoChaveContinuaConta2', { provName }), provLink ? { label: 'Abrir', run: () => bridge.openLink(provLink) } : undefined);
      }
      if (action === 'off') {
        state = await bridge.iaDisconnect(); lastTest = null;
        showToast(t('settings.ia.desconectadoChaveContinuaConta'), { label: 'Abrir', run: () => bridge.openLink('openrouterkeys') });
      }
      if (action === 'models') { setButtonBusy(button, true, t('settings.ia.atualizando')); try { state = await bridge.iaRefreshModels(); } finally { setButtonBusy(button, false); } }
      if (action === 'dismiss') state = await bridge.iaDismissChange();
      if (action === 'byok-cap') { state = await bridge.iaSetByok({ capUsd: Number(document.getElementById('ia-byok-cap').value) }); showToast(t('settings.ia.tetoChavesPagasSalvo')); }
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
  render();
})();
