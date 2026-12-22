/*
 * Nexo na nuvem, pela interface: sincronização entre PCs (com o login do Google), telemetria diária anônima e
 * relatórios de erro. Sincronização e telemetria começam desligadas e a pessoa liga; os relatórios de erro começam ligados
 * e a pessoa pode desligar, sem nada pessoal, e o e-mail neles é opcional. Trazer dados de outro PC é sempre uma escolha
 * explícita: qual PC e quais partes.
 */
(function () {
  const bridge = desktopBridge;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  if (!bridge?.cloudStatus) return;
  const body = () => document.getElementById('cloud-sync-body');
  const view = { status: null, account: null, devices: null, busy: false };
  const when = (at) => (at ? new Date(at).toLocaleString(window.NexoI18n?.locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--');
  const size = (bytes) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

  /* ---------- O que viaja entre PCs ---------- */
  const lsGet = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const SECTIONS = {
    preferencias: {
      // A limpeza automática não viaja: ela apaga arquivos, então cada PC confirma a sua.
      get label() { return t('settings.cloud.preferencias'); }, get hint() { return t('settings.cloud.efeitosVisuaisModoLeve'); },
      collect: () => ({ effects: lsGet(Nexo.keys.effects), liveRate: lsGet('nexo-live-rate'), accent: lsGet('nexo-accent'), skyHour: lsGet('nexo-sky-hour'), sky: Nexo.sky?.prefs?.() || null, autoLite: Nexo.autoLite?.get?.() || null }),
      apply: (data) => {
        if (['lite', 'full'].includes(data?.effects)) Nexo.setEffects?.(data.effects);
        if (['realtime', 'balanced', 'eco'].includes(data?.liveRate)) Nexo.setLiveRate?.(data.liveRate);
        if (typeof data?.accent === 'string' && Nexo.accents?.some((item) => item.id === data.accent)) Nexo.setAccent?.(data.accent);
        if (['on', 'off'].includes(data?.skyHour)) Nexo.setSkyHour?.(data.skyHour === 'on');
        if (data?.autoLite && typeof data.autoLite === 'object') Nexo.autoLite?.set?.({ battery: data.autoLite.battery === true, game: data.autoLite.game === true });
        if (data?.sky && typeof data.sky === 'object') {
          const patch = {};
          for (const key of ['fireflies', 'twinkle', 'meteors', 'showers', 'cursor']) if (typeof data.sky[key] === 'boolean') patch[key] = data.sky[key];
          if (['pouco', 'normal', 'muito'].includes(data.sky.density)) patch.density = data.sky.density;
          if (Object.keys(patch).length) { Nexo.sky?.set?.(patch); Nexo.renderSkySettings?.(); }
        }
      }
    },
    perfil: {
      get label() { return t('settings.cloud.perfilUso'); }, get hint() { return t('settings.cloud.jogosTrabalhoOuGeral'); },
      collect: () => readJSON(Nexo.keys.profile, null),
      apply: (data) => { if (typeof data === 'string' && window.NexoProfiles?.isValid?.(data)) Nexo.setProfile?.(data); }
    },
    sessoes: {
      get label() { return t('settings.cloud.sessoesJogoGravadas'); }, get hint() { return t('settings.cloud.relatoriosFpsGargalosJuntam'); },
      collect: () => readJSON(Nexo.keys.sessions, []),
      apply: (data) => {
        if (!Array.isArray(data)) return;
        const mine = readJSON(Nexo.keys.sessions, []);
        const byId = new Map((Array.isArray(mine) ? mine : []).map((item) => [item.id, item]));
        for (const item of data) if (item && typeof item.id === 'string' && !byId.has(item.id)) byId.set(item.id, item);
        writeJSON(Nexo.keys.sessions, [...byId.values()].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)).slice(0, 10));
        Nexo.emit('learned');
      }
    },
    atividade: {
      get label() { return t('settings.cloud.historicoAtividades'); }, get hint() { return t('settings.cloud.nexoFezJuntamDeste'); },
      collect: () => readJSON(Nexo.keys.activity, []),
      apply: (data) => {
        if (!Array.isArray(data)) return;
        const mine = readJSON(Nexo.keys.activity, []);
        const seen = new Set();
        const merged = [...(Array.isArray(mine) ? mine : []), ...data].filter((item) => item && typeof item.title === 'string' && Number.isFinite(item.timestamp))
          .filter((item) => { const key = `${item.timestamp}|${item.title}`; if (seen.has(key)) { return false; } seen.add(key); return true; })
          .sort((a, b) => b.timestamp - a.timestamp).slice(0, 20);
        writeJSON(Nexo.keys.activity, merged);
        window.renderActivity?.(merged);
      }
    }
  };
  /** A cópia precisa caber em 1 MB no servidor: se passar, as sessões mais antigas ficam de fora (as daqui não mudam). */
  const LIMIT = 900 * 1024;
  function collectAll() {
    const out = Object.fromEntries(Object.entries(SECTIONS).map(([name, section]) => [name, section.collect()]));
    const bytes = () => new TextEncoder().encode(JSON.stringify(out)).length;
    if (Array.isArray(out.sessoes)) while (out.sessoes.length && bytes() > LIMIT) out.sessoes = out.sessoes.slice(0, -1);
    return out;
  }
  /** Sync 2.0 (src/view-sync2.js): as mesmas partes, recolhidas e aplicadas por ele. */
  window.NexoSyncSections = {
    collect: collectAll,
    apply: (merged) => { for (const [name, section] of Object.entries(SECTIONS)) if (merged && merged[name] !== undefined) { try { section.apply(merged[name]); } catch { /* uma parte ruim não impede as outras */ } } }
  };

  /*
   * ---------- Telemetria (src/telemetry.js monta o resumo) ----------
   * Cada dia fechado sai uma vez; o dia de HOJE sai como parcial (no máximo a cada 2 h, o processo principal controla),
   * para quem usa o app um dia só também aparecer. Roda ao abrir e a cada 30 min (o app pode ficar dias aberto na
   * bandeja). Falha não some mais em silêncio: vai para o registro de erros e para a linha de estado em Privacidade.
   */
  let sending = null;
  function sendTelemetry() {
    if (sending) return sending;
    sending = (async () => {
      const daily = Nexo.telemetry;
      if (!daily) return;
      if (!view.status) { try { view.status = await bridge.cloudStatus(); } catch { return; } }
      if (!view.status?.configured) return;
      for (const day of daily.pending()) {
        // Desligada: o dia fica de fora de vez (o que foi juntado sem a sua permissão nunca sai depois).
        // Mais de 6 dias: o servidor já não aceita.
        if (!view.status?.telemetry || day < daily.dayOf(Date.now() - 6 * 86400000)) { daily.markSent(day); continue; }
        const data = daily.summary(day);
        if (!data) { daily.markSent(day); continue; }
        let result;
        // Um dia por vez, do mais antigo ao mais novo: se um envio falha, os dias seguintes esperam a próxima tentativa.
        // eslint-disable-next-line no-await-in-loop -- sequencial de propósito (ordem e parada no primeiro erro)
        try { result = await bridge.cloudTelemetry({ day, data }); } catch { return; } // registrado no processo principal
        if (result?.sent || result?.already || result?.old || result?.invalid) daily.markSent(day);
        else break;
      }
      if (view.status?.telemetry) {
        const data = daily.today?.();
        if (data) await bridge.cloudTelemetry({ day: daily.dayOf(), data, partial: true }).catch(() => {});
      }
    })().finally(async () => {
      sending = null;
      try { view.status = await bridge.cloudStatus(); syncToggles(); renderPrivacyStatus(); } catch { /* fica o estado anterior */ }
    });
    return sending;
  }
  setInterval(() => { sendTelemetry(); }, 30 * 60000);

  /** Linha de estado embaixo dos interruptores: último envio e o último problema (para a pessoa e para nós). */
  function renderPrivacyStatus() {
    const s = view.status;
    let line = document.getElementById('cloud-share-status');
    const anchor = document.getElementById('cloud-email-row');
    if (!anchor) return;
    if (!line) { line = document.createElement('p'); line.id = 'cloud-share-status'; line.className = 'muted small cloud-share-status'; line.setAttribute('aria-live', 'polite'); anchor.after(line); }
    if (!s?.configured || (!s.telemetry && !s.errors && !s.count)) { line.textContent = ''; return; }
    const parts = [];
    if (s.count) parts.push(s.lastPulseDay ? (s.lastPulseDay === new Date().toISOString().slice(0, 10) ? t('settings.cloud.contadoPelaUltimaVez') : t('settings.cloud.countedAt', { day: s.lastPulseDay.split('-').reverse().slice(0, 2).join('/') })) : t('settings.cloud.contagemLigadaPcEntra'));
    if (s.telemetry) parts.push(s.lastTelemetryAt ? t('settings.cloud.telemetryAt', { when: when(s.lastTelemetryAt) }) : t('settings.cloud.telemetriaLigadaPrimeiroResumo'));
    if (s.telemetryProblem) parts.push(t('settings.cloud.telemetryProblem', { message: s.telemetryProblem.message }));
    if (s.errors && s.errorsProblem) parts.push(t('settings.cloud.errorsProblem', { message: s.errorsProblem.message }));
    if (s.forgetEmailPending) parts.push(t('settings.cloud.mailAindaVaiSair'));
    if (s.saveProblem) parts.push(t('settings.cloud.saveProblem', { code: s.saveProblem.code }));
    line.textContent = parts.join(' ');
  }
  async function pushNow({ quiet = true } = {}) {
    if (!view.status?.connected || !view.status?.sync) return;
    try {
      await bridge.cloudPush(collectAll());
      view.status = await bridge.cloudStatus();
      if (!quiet) showToast(t('settings.cloud.copiaDestePcEnviada'));
      render();
    } catch (error) { if (!quiet) showToast(error.message || t('settings.cloud.naoConseguiEnviarCopia')); }
  }

  /* ---------- Tela ---------- */
  function render() {
    const box = body();
    if (!box) return;
    const s = view.status;
    syncToggles();
    if (!s) { box.innerHTML = '<p class="muted">' + t('settings.sync2.loading') + '</p>'; return; }
    if (!s.configured) { box.innerHTML = '<p class="muted">' + t('settings.cloud.servidorNexoAindaNao') + '</p>'; return; }
    if (!view.account?.profile) { box.innerHTML = '<p class="muted">' + t('settings.cloud.entreContaGoogleLogo') + '</p>'; return; }
    if (!s.connected) {
      box.innerHTML = `<p>${escapeHtml(t('settings.cloud.account', { email: view.account.profile.email }))}</p>
        <p class="muted">${escapeHtml(t('settings.cloud.connectBody', { parts: Object.values(SECTIONS).map((section) => section.label.toLowerCase()).join(', ') }))}</p>
        <div class="btn-row"><button class="btn primary" type="button" data-cloud="connect">${t('settings.cloud.ligarSincronizacao2')}</button></div>`;
      return;
    }
    const devices = view.devices?.devices || null;
    const others = devices ? devices.filter((device) => !device.current) : [];
    const lastCopy = s.lastSyncAt ? t('settings.cloud.lastCopy', { when: when(s.lastSyncAt) }) : t('settings.cloud.noCopy');
    const deviceItem = (device) => `<li><div><strong>${escapeHtml(device.name)}</strong><span class="muted">${escapeHtml(t('settings.cloud.deviceMeta', { when: when(device.updatedAt), size: size(device.size), v: device.appVersion || '?' }))}</span></div><div class="btn-row"><button class="btn sm primary" type="button" data-pull="${escapeHtml(device.deviceId)}">${t('settings.cloud.trazerDados')}</button><button class="btn sm ghost" type="button" data-forget="${escapeHtml(device.deviceId)}">${t('settings.cloud.apagarCopia')}</button></div></li>`;
    let deviceList = '';
    if (devices) deviceList = others.length ? `<ul class="cloud-devices">${others.map(deviceItem).join('')}</ul>` : '<p class="muted">Nenhum outro PC com cópia nesta conta. Ligue a sincronização no outro PC e ele aparece aqui.</p>';
    box.innerHTML = `<p>${escapeHtml(t('settings.cloud.as', { email: s.email }))} ${escapeHtml(lastCopy)}</p>
      <div class="btn-row"><button class="btn sm" type="button" data-cloud="push">${t('settings.cloud.enviarCopiaAgora')}</button><button class="btn sm" type="button" data-cloud="devices">${t('settings.cloud.trazerDadosOutroPc')}</button>${s.admin ? `<button class="btn sm primary" type="button" data-cloud="admin">${t('settings.cloud.abrirPainelCriador')}</button>` : ''}</div>
      ${deviceList}
      <div class="btn-row cloud-danger"><button class="btn sm ghost" type="button" data-cloud="disconnect">${t('settings.cloud.desligarSincronizacao2')}</button><button class="btn sm ghost danger-text" type="button" data-cloud="delete">${t('settings.cloud.apagarMeusDadosServidor')}</button></div>`;
  }

  function syncToggles() {
    const s = view.status;
    const telemetry = document.getElementById('cloud-telemetry');
    const count = document.getElementById('cloud-count');
    const errors = document.getElementById('cloud-errors');
    const email = document.getElementById('cloud-error-email');
    const disabled = !s?.configured;
    if (telemetry) { telemetry.checked = Boolean(s?.telemetry); telemetry.disabled = disabled; }
    if (count) { count.checked = s?.count !== false; count.disabled = disabled; }
    if (errors) { errors.checked = Boolean(s?.errors); errors.disabled = disabled; }
    // O e-mail vai com a sincronização ligada (confirmado pelo servidor) OU com a conta Google entrada no app.
    const hasEmail = Boolean(s?.connected || view.account?.profile?.email);
    if (email) { email.checked = Boolean(s?.errorEmail && hasEmail); email.disabled = disabled || !s?.errors || !hasEmail; }
    renderPrivacyStatus();
    Nexo.emit('cloud-status', { configured: Boolean(s?.configured), connected: Boolean(s?.connected), count: s?.count !== false, telemetry: Boolean(s?.telemetry), errors: Boolean(s?.errors), errorEmail: Boolean(email?.checked) });
  }

  async function refresh() {
    try { [view.status, view.account] = await Promise.all([bridge.cloudStatus(), bridge.getAccount?.().catch(() => null)]); } catch { view.status = null; }
    // Um erro ao desenhar não pode impedir o resto (antes impedia o envio da telemetria e a pergunta inicial).
    try { render(); } catch (error) { desktopBridge?.reportError?.({ message: `Privacidade: ${error?.message || error}`, stack: error?.stack, context: { tela: 'settings' } }); }
  }

  /** Pergunta o que trazer de outro PC e aplica só as partes marcadas. */
  async function choosePull(device) {
    const names = device.sections.filter((name) => SECTIONS[name]);
    if (!names.length) { showToast(t('settings.cloud.essaCopiaNaoTem')); return; }
    let picked = [];
    const choice = (name) => `<label class="switch"><input type="checkbox" data-section="${name}" checked /><i></i><span><strong>${escapeHtml(SECTIONS[name].label)}</strong><small>${escapeHtml(SECTIONS[name].hint)}</small></span></label>`;
    const dialog = Nexo.dialog({
      title: t('settings.cloud.pullTitle', { name: device.name }),
      html: `<p class="muted">${t('settings.cloud.escolhaTrazerPreferenciasPerfil')}</p><div class="cloud-pick">${names.map(choice).join('')}</div>`,
      actions: [{ id: 'cancel', label: t('app.cancel') }, { id: 'ok', label: t('settings.cloud.trazerMarquei'), tone: 'primary', onClick: () => { picked = [...document.querySelectorAll('.cloud-pick [data-section]')].filter((input) => input.checked).map((input) => input.dataset.section); } }]
    });
    if (await dialog.done !== 'ok' || !picked.length) return;
    try {
      const only = picked.includes('preferencias') ? [...picked, 'preferenciasapp'] : picked;
      const data = await bridge.cloudPull(device.deviceId, only);
      for (const name of picked) { try { SECTIONS[name].apply(data?.sections?.[name]); } catch { /* uma parte ruim não impede as outras */ } }
      recordActivity('Sincronização', t('settings.cloud.pulledLog', { name: device.name, n: picked.length }));
      showToast(t('settings.cloud.pulled', { parts: picked.map((name) => SECTIONS[name].label.toLowerCase()).join(', '), name: device.name }));
    } catch (error) { showToast(error.message || t('settings.cloud.naoConseguiTrazerDados')); }
  }

  /** Ações da sincronização (ligar, enviar, listar PCs, desligar, apagar os dados do servidor, painel), uma por vez. */
  async function act(name) {
    if (view.busy) return;
    view.busy = true;
    try {
      if (name === 'connect') {
        const ok = await Nexo.confirm({ title: t('settings.cloud.ligarSincronizacao'), body: t('settings.cloud.navegadorAbreConfirmarLogin'), confirmLabel: t('settings.cloud.on') });
        if (!ok) return;
        showToast(t('settings.cloud.confirmeLoginNavegador'));
        view.status = await bridge.cloudConnect();
        await pushNow({ quiet: true });
        showToast(t('settings.cloud.sincronizacaoLigada'));
      }
      if (name === 'push') await pushNow({ quiet: false });
      if (name === 'devices') view.devices = await bridge.cloudDevices();
      if (name === 'admin') await bridge.cloudAdmin();
      if (name === 'disconnect') {
        if (!await Nexo.confirm({ title: t('settings.cloud.desligarSincronizacao'), body: t('settings.cloud.pcMandarCopiasCopias'), confirmLabel: t('settings.cloud.off') })) return;
        view.status = await bridge.cloudDisconnect();
        view.devices = null;
      }
      if (name === 'delete') {
        if (!await Nexo.confirm({ title: t('settings.cloud.apagarSeusDadosServidor'), body: t('settings.cloud.apagaCopiasTodosSeus'), confirmLabel: t('settings.cloud.apagarTudo'), tone: 'danger' })) return;
        view.status = await bridge.cloudDeleteRemote();
        view.devices = null;
        showToast(t('settings.cloud.seusDadosForamApagados'));
      }
    } catch (error) { showToast(error.message || t('settings.cloud.naoDeuCerto')); }
    finally { view.busy = false; await refresh(); }
  }

  body()?.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.cloud) void act(button.dataset.cloud);
    const device = (view.devices?.devices || []).find((item) => item.deviceId === (button.dataset.pull || button.dataset.forget));
    if (button.dataset.pull && device) void choosePull(device);
    if (button.dataset.forget && device) {
      if (!await Nexo.confirm({ title: t('settings.cloud.forgetTitle', { name: device.name }), body: t('settings.cloud.soCopiaServidorSome'), confirmLabel: t('settings.data.eraseDo') })) return;
      try { await bridge.cloudForget(device.deviceId); view.devices = await bridge.cloudDevices(); render(); } catch (error) { showToast(error.message || t('settings.cloud.naoConseguiApagar')); }
    }
  });

  async function setOption(patch, message) {
    try { view.status = await bridge.cloudSet({ ...patch, asked: true }); showToast(message); } catch (error) { showToast(error.message || t('settings.cloud.naoConseguiSalvar')); }
    render();
    if (patch.telemetry) sendTelemetry();
  }
  document.getElementById('cloud-count')?.addEventListener('change', (event) => setOption({ count: event.target.checked }, event.target.checked ? t('settings.cloud.obrigadoPcVoltaEntrar') : t('settings.cloud.contagemDesligadaPcNao')));
  document.getElementById('cloud-telemetry')?.addEventListener('change', (event) => setOption({ telemetry: event.target.checked }, event.target.checked ? t('settings.cloud.obrigadoTelemetriaMandaResumo') : t('settings.cloud.telemetriaDesligada')));
  document.getElementById('cloud-errors')?.addEventListener('change', (event) => setOption({ errors: event.target.checked }, event.target.checked ? t('settings.cloud.obrigadoErrosAvisosApp') : t('settings.cloud.relatoriosErroDesligadosNada')));
  document.getElementById('cloud-error-email')?.addEventListener('change', (event) => setOption({ errorEmail: event.target.checked }, event.target.checked ? t('settings.cloud.mailVaiJuntoErros') : t('settings.cloud.errosVaoSemMail')));

  /** Resposta da janela de boas-vindas (src/boas-vindas.js): grava e, se ligou, manda o primeiro resumo. */
  Nexo.setCloudChoice = async ({ telemetry }) => {
    view.status = await bridge.cloudSet({ asked: true, telemetry: telemetry === true });
    render();
    if (telemetry) sendTelemetry();
  };

  Nexo.on('view', (name) => { if (name === 'settings') void refresh(); });
  // O papel no painel do criador mudou no servidor (entrou ou saiu da equipe): redesenha com o botão certo.
  bridge?.onCloudChanged?.(() => { if (Nexo.state.view === 'settings') void refresh(); });
  Nexo.on('account', (account) => {
    view.account = account;
    bridge.cloudStatus().catch(() => view.status).then((status) => {
      view.status = status;
      try { render(); } catch (error) { console.error('[privacidade] não desenhou', error); }
      if (account?.profile && status?.connected && status?.sync) return pushNow();
      return status;
    }).catch((error) => console.error('[privacidade] estado da conta', error));
  });
  // Os envios agendados começam mesmo se a primeira leitura falhar (cada um trata o próprio erro).
  const startSchedules = () => {
    setTimeout(() => { sendTelemetry(); }, 60000);
    setTimeout(() => pushNow(), 90000);
  };
  refresh().finally(startSchedules).catch((error) => console.error('[privacidade] primeira leitura', error));
  // De hora em hora: o dia (em UTC) que acabou sai logo, mesmo com o Nexo aberto o tempo todo na bandeja.
  setInterval(sendTelemetry, 3600 * 1000);
  setInterval(() => pushNow(), 30 * 60 * 1000);
})();
