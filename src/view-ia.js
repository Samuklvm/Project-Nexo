/*
 * Ajustes → Conexões → IA na nuvem (fatia 1: OpenRouter). Conectar pelo navegador ou colar uma chave, ver o modelo
 * grátis que o Nexo escolheu (e por quê), a cota grátis de hoje, testar e desconectar. Modelos pagos ficam num canto,
 * desligados por padrão, com teto do mês e o aviso de que essa parte ainda vai mudar.
 * A chave nunca chega aqui: a tela só recebe "conectado" e os números da conta.
 * Fatia 5: o Groq, o primeiro provedor grátis além do OpenRouter (chave colada; entra quando os grátis do OpenRouter
 * não respondem, ou sozinho).
 */
(() => {
  const bridge = window.nexoDesktop;
  const host = document.getElementById('ia-card');
  if (!host) return;
  let state = null;
  let lastTest = null;

  const time = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  // O Electron embrulha o erro do processo principal ("Error invoking remote method 'ia:x': Error: …"): mostra só a frase.
  const why = (error) => String((error && error.message) || '').replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '') || 'Não foi possível concluir.';
  const status = (on, label) => `<span class="conn-status${on ? ' on' : ''}"><i></i>${escapeHtml(label)}</span>`;

  function quota(s) {
    if (s.exhaustedUntil) return `<p class="notes-line warn">A cota grátis de hoje acabou. Ela volta às ${escapeHtml(time(s.exhaustedUntil))}.</p>`;
    const d = s.key && s.key.daily;
    if (d && Number.isFinite(d.limit) && Number.isFinite(d.used)) {
      return `<p class="muted">Cota grátis de hoje: <b>${d.used} de ${d.limit}</b> perguntas usadas${d.limit <= 50 ? ' (com US$ 10 em créditos comprados uma vez, o OpenRouter libera 1000 por dia)' : ''}.</p>`;
    }
    return s.usedToday ? `<p class="muted">Perguntas feitas hoje pelo Nexo: <b>${s.usedToday}</b>.</p>` : '';
  }

  /** O cartão do Groq: grátis, opcional, o próximo da fila depois do OpenRouter. */
  function groqCard(s) {
    const g = s.groq || { connected: false };
    const label = g.connected ? (g.invalid ? 'chave recusada' : 'conectado') : 'desconectado';
    const model = g.model
      ? `<div class="ia-model"><small>Modelo do Groq escolhido pelo Nexo</small><b>${escapeHtml(g.model.name)}</b><ul class="conn-brings">${g.model.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>${g.alternatives.length ? `<small>Se ele chegar no limite: ${g.alternatives.map((m) => escapeHtml(m.name)).join(', ')}.</small>` : ''}</div>`
      : g.limitedUntil ? `<p class="notes-line warn">Os modelos grátis do Groq chegaram no limite. O primeiro volta às ${escapeHtml(time(g.limitedUntil))}.</p>`
        : g.connected ? '<p class="muted">A lista de modelos do Groq ainda não foi baixada.</p>' : '';
    const body = g.connected
      ? `<p class="muted">Conectado com a sua chave. ${s.connected ? 'O Groq entra quando os modelos grátis do OpenRouter estão ocupados ou a cota do dia acabou, continuando da mesma frase se a resposta tiver caído no meio.' : 'Sem o OpenRouter, a Conversa usa só o Groq.'}</p>
        ${g.invalid ? '<p class="notes-line warn">O Groq não aceitou mais a chave. Cole uma chave nova.</p>' : ''}
        ${!g.persistent ? '<p class="notes-line warn">Este sistema não tem cofre de senhas disponível: a chave vale só até fechar o Nexo e não fica salva no disco.</p>' : ''}
        ${model}${g.usedToday ? `<p class="muted">Respostas do Groq hoje: <b>${g.usedToday}</b>.</p>` : ''}
        ${!s.connected && lastTest ? `<blockquote class="ia-test"><p>${escapeHtml(lastTest.text)}</p><small>${escapeHtml(lastTest.model)} · ${(lastTest.ms / 1000).toFixed(1)} s</small></blockquote>` : ''}
        <div class="btn-row">${s.connected ? '' : '<button class="btn primary sm" type="button" data-ia="test">Testar a IA</button>'}<button class="btn sm ghost" type="button" data-ia="groq-off">Desconectar o Groq</button></div>`
      : `<p class="muted">Um segundo provedor <b>grátis</b> e opcional, sem cartão. Ele entra quando os modelos grátis do OpenRouter estão ocupados ou a cota do dia acabou (e funciona sozinho, se você não usar o OpenRouter). Cada modelo do Groq tem o próprio limite grátis por dia: quando um chega no limite, o Nexo passa para o próximo. Por padrão, o Groq não guarda o que você manda.</p>
        <label class="field"><span>Cole a chave do Groq (começa com “gsk_”). Ela fica cifrada neste PC e só é usada para falar com o Groq.</span><div class="key-row"><input id="ia-groq-key" type="password" autocomplete="off" placeholder="gsk_…" /><button class="btn sm" type="button" data-ia="groq-key">Usar chave</button></div></label>
        <div class="btn-row"><button class="link" type="button" data-ia="groq-keys">Criar uma chave grátis no Groq</button></div>`;
    return `<article class="conn-card" data-brand="ia"><header><span class="conn-mark" data-mark="ia" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M13 3 5 13h6l-1 8 8-10h-6z"/></svg></span><div><h4>Groq</h4><ul class="conn-brings"><li>Grátis, sem cartão</li><li>Respostas muito rápidas</li></ul></div>${status(g.connected && !g.invalid, label)}</header>${body}</article>`;
  }

  function render() {
    const s = state;
    if (!bridge?.iaGet) { host.innerHTML = '<p class="muted">Disponível no aplicativo desktop.</p>'; return; }
    if (!s) { host.innerHTML = '<p class="muted">Carregando…</p>'; return; }
    const motivos = s.recommended ? `<ul class="conn-brings">${s.recommended.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>` : '';
    const model = s.recommended
      ? `<div class="ia-model"><small>Modelo grátis escolhido pelo Nexo</small><b>${escapeHtml(s.recommended.name)}</b>${motivos}${s.alternatives.length ? `<small>Se ele estiver ocupado: ${s.alternatives.map((m) => escapeHtml(m.name)).join(', ')}.</small>` : ''}</div>`
      : `<p class="muted">${s.modelsAt ? 'Não achei nenhum modelo grátis na lista do OpenRouter agora.' : 'A lista de modelos ainda não foi baixada.'}</p>`;
    const changed = s.changed ? `<p class="notes-line">O modelo “${escapeHtml(s.changed.from)}” deixou de ser grátis; o Nexo passou a usar “${escapeHtml(s.changed.to)}”. <button class="link" type="button" data-ia="dismiss">Entendi</button></p>` : '';
    const vault = s.connected && !s.persistent ? '<p class="notes-line warn">Este sistema não tem cofre de senhas disponível: a chave vale só até fechar o Nexo e não fica salva no disco.</p>' : '';
    const invalid = s.invalid ? '<p class="notes-line warn">O OpenRouter não aceitou mais a chave. Conecte de novo.</p>' : '';
    const tested = lastTest ? `<blockquote class="ia-test"><p>${escapeHtml(lastTest.text)}</p><small>${escapeHtml(lastTest.model)} · ${(lastTest.ms / 1000).toFixed(1)} s${lastTest.via === 'pago' ? ' · modelo pago' : ''}</small></blockquote>` : '';
    const paid = `<details class="ia-paid"${s.paid.on ? ' open' : ''}><summary>Modelos pagos (usa os seus créditos do OpenRouter)</summary>
        <p class="notes-line">${escapeHtml(s.paidNotice)}</p>
        <label class="switch compact"><input type="checkbox" data-ia-paid="on" ${s.paid.on ? 'checked' : ''}/><i></i><span>Usar um modelo pago quando os grátis não responderem</span></label>
        <label class="field"><span>Teto de gasto por mês (US$). Passou dele, o Nexo volta só para os grátis.</span><div class="key-row"><input id="ia-cap" type="number" min="0" max="1000" step="0.5" value="${Number(s.paid.capUsd) || 0}" /><button class="btn sm" type="button" data-ia="cap">Salvar teto</button></div></label>
        ${s.key && Number.isFinite(s.key.usageMonthly) ? `<small class="muted">Gasto da conta neste mês: US$ ${s.key.usageMonthly.toFixed(2)}.</small>` : ''}
      </details>`;
    const keyBlock = `<details class="steam-key"><summary>Já tenho uma chave do OpenRouter (grátis ou paga)</summary>
        <label class="field"><span>Cole a chave (começa com “sk-or-”). Ela fica cifrada neste PC e só é usada para falar com o OpenRouter.</span><div class="key-row"><input id="ia-key" type="password" autocomplete="off" placeholder="sk-or-…" /><button class="btn sm" type="button" data-ia="key">Usar chave</button></div></label>
        <div class="btn-row"><button class="link" type="button" data-ia="keys">Onde pego a minha chave?</button></div></details>`;

    const body = s.connected
      ? `<p class="muted">Conectado ${s.source === 'oauth' ? 'pelo navegador (uma chave criada só para o Nexo)' : 'com a sua chave'}. Converse com ela no Cortex, na sala <button class="link" type="button" data-ia="conversa">Conversa</button>.</p>
        ${invalid}${vault}${changed}${model}${quota(s)}${tested}
        <div class="btn-row"><button class="btn primary sm" type="button" data-ia="test">Testar a IA</button><button class="btn sm ghost" type="button" data-ia="models">Atualizar modelos</button><button class="btn sm ghost" type="button" data-ia="off">Desconectar</button></div>
        ${paid}`
      : `<p class="muted">A IA do Nexo usa modelos <b>grátis</b> na nuvem, com a sua própria conta do OpenRouter: o Nexo escolhe sempre o melhor modelo grátis e confere se ele continua grátis. Antes de qualquer texto sair do PC, o Nexo tira o seu nome de usuário, pastas pessoais, e-mails, IPs e chaves.</p>
        <p class="muted">Conectar abre o site do OpenRouter no navegador; lá você entra (ou cria uma conta grátis) e autoriza o Nexo. O Nexo nunca vê a sua senha.</p>
        <div class="btn-row"><button class="btn primary sm" type="button" data-ia="connect">Conectar com o OpenRouter</button></div>
        ${keyBlock}`;
    host.innerHTML = `<article class="conn-card" data-brand="ia"><header><span class="conn-mark" data-mark="ia" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></span><div><h4>OpenRouter</h4><ul class="conn-brings"><li>Modelos grátis</li><li>Sua própria conta</li></ul></div>${status(s.connected && !s.invalid, s.connected ? (s.invalid ? 'chave recusada' : 'conectado') : 'desconectado')}</header>${body}</article>${groqCard(s)}`;
  }

  async function refresh() {
    if (!bridge?.iaGet) { render(); return; }
    try { state = await bridge.iaGet(); } catch { state = null; }
    render();
  }

  host.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-ia]');
    if (!button) return;
    const action = button.dataset.ia;
    if (action === 'conversa') { Nexo.go('cortex'); Nexo.showCortexPart?.('conversa', { scroll: true }); return; }
    try {
      if (action === 'connect') {
        setButtonBusy(button, true, 'Esperando o OpenRouter…');
        showToast('Continue no navegador, na página do OpenRouter. O Nexo espera até 5 minutos.');
        try { state = await bridge.iaConnect(); lastTest = null; showToast('OpenRouter conectado.'); } finally { setButtonBusy(button, false); }
      }
      if (action === 'key') {
        setButtonBusy(button, true, 'Conferindo…');
        try { state = await bridge.iaSetKey(document.getElementById('ia-key').value); lastTest = null; showToast('Chave aceita pelo OpenRouter.'); } finally { setButtonBusy(button, false); }
      }
      if (action === 'keys') bridge.openLink('openrouterkeys');
      if (action === 'groq-keys') bridge.openLink('groqkeys');
      if (action === 'groq-key') {
        setButtonBusy(button, true, 'Conferindo…');
        try { state = await bridge.iaSetGroqKey(document.getElementById('ia-groq-key').value); showToast('Chave aceita pelo Groq.'); } finally { setButtonBusy(button, false); }
      }
      if (action === 'groq-off') {
        state = await bridge.iaDisconnectGroq();
        showToast('Groq desconectado. A chave continua na sua conta do Groq; dá para apagá-la em “API Keys” no site.', { label: 'Abrir', run: () => bridge.openLink('groqkeys') });
      }
      if (action === 'off') {
        state = await bridge.iaDisconnect(); lastTest = null;
        showToast('Desconectado. A chave continua na sua conta do OpenRouter; dá para apagá-la em “Chaves” no site.', { label: 'Abrir', run: () => bridge.openLink('openrouterkeys') });
      }
      if (action === 'models') { setButtonBusy(button, true, 'Atualizando…'); try { state = await bridge.iaRefreshModels(); } finally { setButtonBusy(button, false); } }
      if (action === 'dismiss') state = await bridge.iaDismissChange();
      if (action === 'cap') { state = await bridge.iaSetPaid({ capUsd: Number(document.getElementById('ia-cap').value) }); showToast('Teto salvo.'); }
      if (action === 'test') {
        setButtonBusy(button, true, 'Perguntando…');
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
