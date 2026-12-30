/* Conta Google (opcional) e preferências de segundo plano (bandeja, sessão automática, início com o Windows, capas). */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  let account = null;
  let packaged = true; // até o processo principal responder, esconde as opções de desenvolvedor

  /* Botões das marcas (Google e Steam): o "carregando" troca só o texto e mantém a logo. */
  const googleButton = () => `<button class="gsi-btn" type="button" id="account-in"><span class="gsi-icon" aria-hidden="true"><svg><use href="#i-google"/></svg></span><span class="gsi-label" data-label>${t('settings.account.google')}</span></button>`;
  const steamButton = (label = t('settings.conn.steamIn')) => `<button class="steam-btn" type="button" data-conn="steam-in"><svg class="steam-logo" aria-hidden="true"><use href="#i-steam"/></svg><span class="steam-label" data-label><small>${label}</small><b>STEAM</b></span></button>`;
  function brandBusy(button, busy, label) {
    const slot = button?.querySelector('[data-label]');
    if (!slot) { setButtonBusy(button, busy, label); return; }
    if (busy) { slot.dataset.idle = slot.innerHTML; slot.textContent = label; } else if (slot.dataset.idle) slot.innerHTML = slot.dataset.idle;
    button.disabled = busy;
    button.classList.toggle('is-busy', busy);
  }
  Nexo.brandBusy = brandBusy;
  const perksList = () => [['i-user', t('settings.account.perk1')], ['i-refresh', t('settings.account.perk2')], ['i-check', t('settings.account.perk3')]];

  function avatarHtml(url) { return url ? `<img src="${escapeHtml(url)}" alt="" />` : '<svg><use href="#i-user"/></svg>'; }

  /** Desenha o cartão da conta Google (entrar, sair, quem está conectado). */
  function render() {
    const profile = account?.profile;
    document.getElementById('account-avatar').innerHTML = avatarHtml(account?.avatar);
    document.getElementById('account-avatar-lg').innerHTML = avatarHtml(account?.avatar);
    setText('account-chip-label', profile ? profile.name.split(' ')[0] : t('settings.account.enter'));
    document.getElementById('account-chip').classList.toggle('signed', Boolean(profile));
    setText('account-name', profile ? profile.name : t('settings.account.title'));
    document.getElementById('account-sheet')?.classList.toggle('signed', Boolean(profile));
    const perks = document.getElementById('account-perks');
    if (perks) { perks.hidden = !profile && !account?.configured; perks.innerHTML = perksList().map(([icon, text]) => `<li class="${profile ? 'got' : ''}"><svg aria-hidden="true"><use href="#${icon}"/></svg>${escapeHtml(text)}</li>`).join(''); }
    const noLogin = () => (packaged ? t('settings.account.off') : t('settings.account.offDev'));
    const signedOut = () => (account?.configured ? t('settings.account.invite') : noLogin());
    setText('account-detail', profile ? t('settings.account.since', { email: profile.email, date: new Date(profile.signedInAt).toLocaleDateString(window.NexoI18n?.locale) }) : signedOut());
    const actions = document.getElementById('account-actions');
    actions.innerHTML = profile ? '<span class="gsi-chip"><svg aria-hidden="true"><use href="#i-google"/></svg>Google</span><button class="btn sm ghost" type="button" id="account-out">' + escapeHtml(t('settings.account.leave')) + '</button>'
      : account?.configured ? googleButton()
      : packaged ? '' : `<button class="btn sm" type="button" id="account-import">${t('settings.account.import')}</button>`;
    setText('account-note', accountNote(profile));
  }
  function accountNote(profile) {
    if (profile) return account.encrypted ? t('settings.account.noteInEnc') : t('settings.account.noteIn');
    if (account?.configured) return t('settings.account.noteOut');
    return packaged ? t('settings.account.noteOff') : t('settings.account.noteDev');
  }

  async function refresh() {
    if (!bridge?.getAccount) return;
    try { account = await bridge.getAccount(); } catch { account = null; }
    render();
    Nexo.emit('account', account);
  }

  async function signIn() {
    const button = document.getElementById('account-in');
    brandBusy(button, true, t('settings.account.opening'));
    showToast(t('settings.account.wait'));
    try { account = await bridge.signIn(); render(); Nexo.emit('account', account); showToast(t('settings.account.hello', { name: account.profile.name.split(' ')[0] })); recordActivity('conta-google-conectada', account.profile.email); }
    catch (error) { showToast(error.message || t('settings.account.fail')); render(); }
  }

  document.getElementById('account-actions').addEventListener('click', async (event) => {
    if (event.target.closest('#account-in')) void signIn();
    if (event.target.closest('#account-out')) {
      if (!await Nexo.confirm({ title: t('settings.account.leaveTitle'), body: t('settings.account.leaveBody'), confirmLabel: t('settings.account.leaveDo') })) return;
      account = await bridge.signOut(); render(); Nexo.emit('account', account); showToast(t('settings.account.left'));
    }
    if (event.target.closest('#account-import')) { try { account = await bridge.importOAuthConfig(); render(); if (account.configured) showToast(t('settings.account.imported')); } catch (error) { showToast(error.message); } }
  });
  document.getElementById('account-chip').addEventListener('click', () => { Nexo.go('settings', { anchor: 'account-sheet' }); });

  /* ---------- Segundo plano ---------- */
  const TOGGLES = { 'set-tray': 'tray', 'set-auto': 'autoSession', 'set-login': 'openAtLogin', 'set-covers': 'onlineCovers', 'set-arrumar': 'arrumarJogo', 'set-criacao': 'arrumarCriacao', 'set-espera': 'limparEspera', 'set-dns-reserva': 'dnsReserva', 'set-placa-fria': 'placaFria', 'set-nvidia-studio': 'nvidiaStudio', 'set-gamemode': 'pedirGameMode' };
  let daLoja = false; // versão da Microsoft Store: quem liga o início é o Windows
  let semEspera = false; // o serviço de ajustes não está neste PC
  function applySettings(settings) {
    for (const [id, key] of Object.entries(TOGGLES)) document.getElementById(id).checked = Boolean(settings[key]);
    document.getElementById('set-login').disabled = !settings.packaged;
    if (settings.loja && !daLoja) {
      daLoja = true;
      const ajuda = document.querySelector('[data-i18n="settings.background.loginHelp"]');
      if (ajuda) { ajuda.dataset.i18n = 'settings.background.loginStore'; ajuda.textContent = t('settings.background.loginStore'); }
    }
    document.getElementById('set-espera').disabled = semEspera || !settings.arrumarJogo; // faz parte do cuidado de cima
    document.getElementById('set-dns-reserva').disabled = semEspera;
    document.getElementById('set-criacao').disabled = !settings.arrumarJogo;
    // Importar credenciais e integrações é coisa de quem gera a build: some na versão instalada.
    if (packaged !== Boolean(settings.packaged)) { packaged = Boolean(settings.packaged); render(); }
    const importButton = document.getElementById('integrations-import');
    if (importButton) importButton.hidden = packaged;
  }
  for (const [id, key] of Object.entries(TOGGLES)) {
    document.getElementById(id).addEventListener('change', async (event) => {
      if (daLoja && key === 'openAtLogin') {
        event.target.checked = false;
        try { await bridge.openWindowsSettings('startup'); } catch (error) { showToast(error.message); }
        return;
      }
      try { applySettings(await bridge.setSettings({ [key]: event.target.checked })); event.target.dispatchEvent(new CustomEvent('nexo:guardado')); }
      catch (error) { event.target.checked = !event.target.checked; showToast(error.message || t('settings.saveFail')); }
    });
  }
  bridge?.onSettingsChanged?.((settings) => applySettings({ ...settings, packaged }));

  /** O que o Nexo arrumou no último jogo (ou está arrumando agora), embaixo do ajuste. */
  function mostrarArrumado(estado) {
    const linha = document.getElementById('arrumar-ultimo');
    const { ultimo } = estado || {};
    let texto = '';
    if (estado?.disponivel === false) texto = t('settings.arrumar.semColetor');
    else if (ultimo) {
      const partes = [
        ultimo.fundo > 0 && plural('settings.arrumar.fundo', ultimo.fundo),
        ultimo.abas > 0 && plural('settings.arrumar.abas', ultimo.abas),
        ['cache', 'rapidos', 'anti-cheat', 'negado'].includes(ultimo.nucleos) && t({ cache: 'settings.arrumar.nucleosCache', rapidos: 'settings.arrumar.nucleosRapidos' }[ultimo.nucleos] || 'settings.arrumar.protegido'),
        ultimo.energia === 'subiu' && t('settings.arrumar.energia'),
        ultimo.memoria > 0 && t('settings.espera.soltou', { tamanho: NexoI18n.fmtBytes(ultimo.memoria) })
      ].filter(Boolean);
      texto = t(ultimo.aberto ? 'settings.arrumar.agora' : 'settings.arrumar.antes', { jogo: ultimo.nome, lista: partes.length ? NexoI18n.fmtList(partes) : t('settings.arrumar.nada') });
    }
    linha.textContent = texto;
    linha.hidden = !texto;
    semEspera = estado?.servico === false || estado?.disponivel === false;
    if (semEspera) for (const id of ['set-espera', 'set-dns-reserva']) document.getElementById(id).disabled = true;
    const nota = document.getElementById('espera-nota');
    nota.hidden = estado?.servico !== false;
    nota.textContent = nota.hidden ? '' : t('settings.espera.semServico');
  }
  bridge?.onGameTuning?.(mostrarArrumado);
  /** As ventoinhas da placa: o que está acontecendo agora, ou por que o Nexo não mexeu nelas. */
  const SEM_PLACA_FRIA = { 'sem-nvidia': 'semNvidia', 'driver-antigo': 'driverAntigo', 'sem-ventoinha': 'semVentoinha', 'outro-programa': 'outroPrograma', 'sem-leitura': 'semLeitura', negado: 'negado', medindo: 'medindo' };
  function mostrarPlacaFria(estado) {
    const { servico, ultimo } = estado || {};
    const giro = (valor) => NexoI18n.fmtPercent(valor / 100);
    let texto = '';
    if (servico === false || ultimo?.motivo === 'sem-servico') texto = t('settings.espera.semServico');
    else if (Object.hasOwn(SEM_PLACA_FRIA, ultimo?.motivo || '')) texto = t(`settings.placaFria.${SEM_PLACA_FRIA[ultimo.motivo]}`);
    else if (ultimo?.aberto && ultimo.giro) texto = t('settings.placaFria.agora', { jogo: ultimo.nome, calor: ultimo.calor, giro: giro(ultimo.giro) });
    else if (ultimo?.pico && !ultimo.aberto) texto = t('settings.placaFria.antes', { jogo: ultimo.nome, giro: giro(ultimo.pico) });
    const linha = document.getElementById('placa-fria-ultimo');
    linha.textContent = texto;
    linha.hidden = !texto;
    document.getElementById('set-placa-fria').disabled = servico === false;
  }
  bridge?.onGpuCooling?.(mostrarPlacaFria);
  Nexo.on('view', (view) => { if (view === 'settings') { void refresh(); bridge?.getSettings?.().then(applySettings).catch(() => {}); bridge?.gameTuning?.().then(mostrarArrumado).catch(() => {}); bridge?.gpuCooling?.().then(mostrarPlacaFria).catch(() => {}); } });

  /* ---------- Contas e conexões (Steam deste PC, Xbox, Discord) ---------- */
  let connections = null;
  const avatar = (url) => {
    const picture = url ? `<img src="${escapeHtml(url)}" alt="" />` : '<svg><use href="#i-user"/></svg>';
    return `<span class="avatar md">${picture}</span>`;
  };
  const MARKS = {
    steam: '<svg aria-hidden="true"><use href="#i-steam"/></svg>',
    xbox: '<svg aria-hidden="true"><use href="#i-game"/></svg>',
    discord: '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.331c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>'
  };
  const mark = (brand) => `<span class="conn-mark" data-mark="${brand}">${MARKS[brand]}</span>`;
  const brings = (list) => `<ul class="conn-brings">${list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
  const status = (on, label) => `<span class="conn-status${on ? ' on' : ''}"><i></i>${escapeHtml(label)}</span>`;
  /** Desenha os cartões de Steam, Xbox e Discord com o estado de cada conexão. */
  function renderConnections() {
    const c = connections;
    const grid = document.getElementById('conn-grid');
    if (!c) { grid.innerHTML = `<p class="muted">${t('settings.conn.desktopOnly')}</p>`; return; }
    const { steam } = c;
    // "Entrar com a Steam": login oficial da Steam no navegador; jogos da conta e conquistas vêm pelo servidor do Nexo.
    const steamLogin = steam.loginAvailable !== false ? steamButton() : '';
    const keyBlock = `<details class="steam-key"${steam.hasKey ? ' open' : ''}><summary>${t('settings.conn.ownKey')}</summary>
        <label class="field"><span>${t('settings.conn.ownKeyHelp')}</span><div class="key-row"><input id="steam-key" type="password" placeholder="${steam.hasKey ? t('settings.conn.keySaved') : t('settings.conn.keyHint')}" autocomplete="off" spellcheck="false" /><button class="btn sm" type="button" data-conn="steam-key">${steam.hasKey ? t('settings.conn.keySwap') : t('settings.conn.keySave')}</button></div></label>
        <div class="btn-row"><button class="link" type="button" data-conn="steam-keypage">${t('settings.conn.keyWhere')}</button>${steam.hasKey ? `<button class="link" type="button" data-conn="steam-clearkey">${t('settings.conn.keyClear')}</button>` : ''}</div></details>`;
    const hidden = steam.signedIn && steam.visible === false ? `<p class="notes-line warn">${t('settings.conn.hidden')} <button class="link" type="button" data-conn="steam-privacy">${t('settings.conn.hiddenOpen')}</button></p>` : '';
    const ownedText = (steam.owned ?? null) !== null ? ` ${t('settings.conn.owned', { n: steam.owned })}` : '';
    const loginInvite = steamLogin ? `<p class="muted">${t('settings.conn.steamInvite')}</p><div class="btn-row">${steamLogin}</div>` : '';
    const loginRow = steamLogin ? `<div class="btn-row">${steamLogin}</div>` : '';
    const pickUser = (user) => `<button type="button" data-steam="${escapeHtml(user.steamId)}">${avatar(user.avatar)}<span><b>${escapeHtml(user.personaName)}</b><small>${user.mostRecent ? t('settings.conn.thisAccount') : t('settings.conn.otherAccount')}</small></span></button>`;
    const localPick = steam.installed && steam.detected?.length ? `<p class="muted">${t('settings.conn.localPick')}</p><div class="conn-pick">${steam.detected.map(pickUser).join('')}</div>` : '';
    const steamBody = steam.connected && steam.signedIn
      ? `<div class="conn-who">${avatar(steam.avatar)}<div><b>${escapeHtml(steam.personaName)}</b><small>${t('settings.conn.steamSigned')}${ownedText}</small></div></div>${hidden}
        <div class="btn-row">${steamButton(t('settings.conn.steamAgain'))}<button class="btn sm ghost" type="button" data-conn="steam-off">${t('settings.conn.steamOut')}</button></div>`
      : steam.connected
        ? `<div class="conn-who">${avatar(steam.avatar)}<div><b>${escapeHtml(steam.personaName)}</b><small>${t('settings.conn.steamLocal')}</small></div></div>
          ${loginInvite}
          ${keyBlock}<div class="btn-row"><button class="btn sm ghost" type="button" data-conn="steam-off">${t('settings.conn.disconnect')}</button></div>`
        : `<p class="muted">${t('settings.conn.steamOff')}</p>
          ${loginRow}
          ${localPick}`;
    const { xbox } = c;
    const xboxBody = !xbox.configured ? `<p class="muted">${t('settings.conn.xboxSoon')}</p>`
      : xbox.connected ? `<div class="conn-who">${avatar(xbox.avatar)}<div><b>${escapeHtml(xbox.gamertag)}</b><small>${t('settings.conn.xboxOn', { n: xbox.titles })}</small></div></div><div class="btn-row"><button class="btn sm" type="button" data-conn="xbox-in">${t('settings.conn.xboxRefresh')}</button><button class="btn sm ghost" type="button" data-conn="xbox-off">${t('settings.conn.disconnect')}</button></div>`
      : `<p class="muted">${t('settings.conn.xboxOff')}</p><button class="btn primary sm" type="button" data-conn="xbox-in">${t('settings.conn.xboxIn')}</button>`;
    const d = c.discord;
    const discordBody = !d.configured ? `<p class="muted">${t('settings.conn.discordNone')}</p>`
      : `<label class="switch compact"><input type="checkbox" data-discord="enabled" ${d.enabled ? 'checked' : ''}/><i></i><span>${t('settings.conn.discordShow')}</span></label>
        <label class="switch compact"><input type="checkbox" data-discord="showGame" ${d.showGame ? 'checked' : ''} ${d.enabled ? '' : 'disabled'}/><i></i><span>${t('settings.conn.discordGame')}</span></label>
        <label class="switch compact"><input type="checkbox" data-discord="showNexo" ${d.showNexo ? 'checked' : ''} ${d.enabled ? '' : 'disabled'}/><i></i><span>${t('settings.conn.discordIdle')}</span></label>
        <small class="muted">${t('settings.conn.discordHelp')}</small>`;
    grid.innerHTML = `
      <article class="conn-card" data-brand="steam"><header>${mark('steam')}<div><h4>Steam</h4>${brings([t('settings.conn.bringGames'), t('settings.conn.bringTime'), t('settings.conn.bringAch')])}</div>${status(steam.connected, word(steam.connected))}</header>${steamBody}</article>
      <article class="conn-card" data-brand="xbox"><header>${mark('xbox')}<div><h4>Xbox</h4>${brings(['Gamertag', t('settings.conn.bringHistory'), t('settings.conn.bringArt')])}</div>${status(xbox.connected, xbox.configured ? word(xbox.connected) : t('settings.conn.soon'))}</header>${xboxBody}</article>
      <article class="conn-card" data-brand="discord"><header>${mark('discord')}<div><h4>Discord</h4>${brings([t('settings.conn.bringStatus')])}</div>${status(d.enabled && d.configured, d.enabled && d.configured ? t('settings.conn.on') : t('settings.conn.off'))}</header>${discordBody}</article>`;
  }
  const word = (on) => (on ? t('settings.conn.connected') : t('settings.conn.disconnected'));
  async function refreshConnections() {
    if (!bridge?.getConnections) { renderConnections(); return; }
    try { connections = await bridge.getConnections(); } catch { connections = null; }
    renderConnections();
  }
  const changed = (value) => { connections = value; renderConnections(); Nexo.emit('connections', value); };
  document.getElementById('conn-grid').addEventListener('click', async (event) => {
    const pick = event.target.closest('[data-steam]');
    const action = event.target.closest('[data-conn]')?.dataset.conn;
    try {
      if (pick) { changed(await bridge.connectSteam(pick.dataset.steam)); showToast(t('settings.conn.steamOk')); }
      if (action === 'steam-in') {
        const button = event.target.closest('button');
        brandBusy(button, true, t('settings.conn.steamWait'));
        showToast(t('settings.account.wait'));
        try {
          changed(await bridge.signInSteam());
          const s = connections.steam;
          showToast(s.visible === false ? t('settings.conn.steamHiddenToast', { name: s.personaName }) : t('settings.conn.steamOkName', { name: s.personaName }));
        } finally { brandBusy(button, false); }
      }
      if (action === 'steam-privacy') bridge.openLink('steamprivacy');
      if (action === 'steam-off') changed(await bridge.disconnectSteam());
      if (action === 'steam-keypage') bridge.openLink('steamkey');
      if (action === 'steam-clearkey') changed(await bridge.setSteamKey(''));
      if (action === 'steam-key') {
        const input = document.getElementById('steam-key');
        const button = event.target.closest('button');
        setButtonBusy(button, true, t('settings.conn.keyChecking'));
        try { changed(await bridge.setSteamKey(input.value)); showToast(t('settings.conn.keyOk', { n: connections.steam.owned ?? 0 })); }
        finally { setButtonBusy(button, false); }
      }
      if (action === 'xbox-in') { showToast(t('settings.account.wait')); changed(await bridge.signInXbox()); showToast(t('settings.conn.xboxOk', { name: connections.xbox.gamertag })); }
      if (action === 'xbox-off') changed(await bridge.signOutXbox());
    } catch (error) { showToast(error.message || t('settings.conn.fail')); if (String(error.message).includes(t('conta.steam.steamNaoDevolveuListaConfira'))) bridge.openLink('steamprivacy'); }
  });
  document.getElementById('conn-grid').addEventListener('change', async (event) => {
    const key = event.target.dataset.discord;
    if (!key) return;
    try { changed(await bridge.setDiscord({ [key]: event.target.checked })); }
    catch (error) { event.target.checked = !event.target.checked; showToast(error.message || t('settings.conn.discordFail')); void refreshConnections(); }
  });
  document.getElementById('integrations-import').addEventListener('click', async () => { try { changed(await bridge.importIntegrations()); } catch (error) { showToast(error.message); } });
  Nexo.openConnections = () => Nexo.go('settings', { anchor: 'connections-sheet' });
  document.addEventListener('nexo:language-changed', () => { render(); if (connections) renderConnections(); });
  Nexo.on('view', (view) => { if (view === 'settings') void refreshConnections(); });
  void refresh();
})();
