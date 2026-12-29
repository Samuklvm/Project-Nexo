/*
 * Ajustes como um lugar só. Aqui ficam:
 *  - a lista dos ajustes que têm um padrão (o losango de "mudado", "Restaurar o padrão" por painel, o "Desfazer"
 *    depois de cada mudança, os modos prontos, a cópia dos ajustes em arquivo e os atalhos na busca Ctrl+K);
 *  - o modo leve automático (na bateria e durante uma sessão de jogo), que liga o modo leve sem trocar a escolha da
 *    pessoa em "Efeitos visuais" e volta ao que ela escolheu quando a situação passa.
 * Privacidade, contas e perfil de uso ficam de fora de propósito: são escolhas que a pessoa faz uma a uma.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const lsGet = (key, fallback = null) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const lsSet = (key, value) => { try { localStorage.setItem(key, value); } catch { /* só nesta sessão */ } };

  /* ===================== Modo leve automático ===================== */
  const AUTO_KEY = 'nexo-auto-lite';
  const autoPrefs = (() => {
    try { const saved = JSON.parse(lsGet(AUTO_KEY, '{}')); return { battery: saved.battery === true, game: saved.game === true }; }
    catch { return { battery: false, game: false }; }
  })();
  let onBattery = false;
  let forced = null; // 'battery' | 'game' enquanto o modo leve automático está segurando
  let applying = false; // mudanças feitas por aqui (não contam como escolha da pessoa)
  const chosenEffects = () => (lsGet(Nexo.keys.effects) === 'lite' ? 'lite' : 'full');
  const REASONS = { battery: () => t('settings.autoLite.reasonBattery'), game: () => t('settings.autoLite.reasonGame') };

  function quietEffects(mode) { applying = true; try { Nexo.setEffects(mode, { save: false }); } finally { applying = false; } }

  function evaluateAuto() {
    const reason = autoPrefs.battery && onBattery ? 'battery' : autoPrefs.game && Nexo.recording?.() ? 'game' : null;
    if (reason && !forced && chosenEffects() === 'full') {
      forced = reason;
      quietEffects('lite');
      showToast(t('settings.autoLite.toast', { reason: REASONS[reason]() }));
    } else if (reason && forced) forced = reason;
    else if (!reason && forced) { forced = null; quietEffects(chosenEffects()); }
    renderAutoNote();
  }
  function renderAutoNote() {
    const note = document.getElementById('effects-auto-note');
    if (note) { note.hidden = !forced; note.textContent = forced ? t('settings.autoLite.note', { reason: REASONS[forced]() }) : ''; }
    const battery = document.getElementById('auto-lite-battery');
    const game = document.getElementById('auto-lite-game');
    if (battery) battery.checked = autoPrefs.battery;
    if (game) game.checked = autoPrefs.game;
  }
  // A pessoa escolheu um efeito na mão enquanto o automático segurava: a escolha dela manda.
  Nexo.on('effects', () => { if (!applying && forced) { forced = null; renderAutoNote(); } });
  Nexo.on('session-state', evaluateAuto);
  navigator.getBattery?.().then((battery) => {
    const update = () => { onBattery = !battery.charging; evaluateAuto(); };
    battery.addEventListener('chargingchange', update);
    update();
  }).catch(() => { /* sem informação de bateria: nunca liga por ela */ });

  Nexo.autoLite = {
    get: () => ({ ...autoPrefs }),
    set(patch) {
      for (const key of ['battery', 'game']) if (typeof patch?.[key] === 'boolean') autoPrefs[key] = patch[key];
      lsSet(AUTO_KEY, JSON.stringify(autoPrefs));
      evaluateAuto();
      Nexo.emit('auto-lite', { ...autoPrefs });
    },
    active: () => forced
  };
  document.getElementById('auto-lite-battery')?.addEventListener('change', (event) => Nexo.autoLite.set({ battery: event.target.checked }));
  document.getElementById('auto-lite-game')?.addEventListener('change', (event) => Nexo.autoLite.set({ game: event.target.checked }));

  /* ===================== A lista dos ajustes ===================== */
  const box = (id) => document.getElementById(id);
  // Interruptores que já têm quem os salve (view-account.js): mexer pelo próprio interruptor mantém um caminho só.
  const viaSwitch = (id) => ({
    get: () => Boolean(box(id)?.checked),
    set: (value) => { const input = box(id); if (!input || input.disabled || input.checked === value) return; input.checked = value; input.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  const skyDefaults = () => ({ ...(Nexo.sky?.defaults?.() || { fireflies: true, twinkle: true, meteors: true, showers: true, cursor: true, density: 'normal' }), hour: 'on' });
  const DENSITY = { pouco: 'pouco', normal: 'normal', muito: 'muito' };
  const onOff = (value) => (value ? t('settings.value.on') : t('settings.value.off'));

  const SETTINGS = [
    { id: 'wallpaper', sec: 'aparencia', key: 'settings.wallpaper.title', def: false, noBackup: true, noUndo: true,
      get: () => Boolean(document.documentElement.style.getPropertyValue('--wallpaper-image')),
      set: (value) => { if (!value) box('reset-wallpaper')?.click(); }, say: (value) => (value ? t('settings.value.ownImage') : t('settings.value.default')) },
    { id: 'effects', sec: 'aparencia', key: 'settings.effects.title', def: 'full', valid: (v) => v === 'full' || v === 'lite',
      get: chosenEffects, set: (v) => Nexo.setEffects(v), say: (v) => t(v === 'lite' ? 'settings.effects.lite' : 'settings.effects.full') },
    { id: 'accent', sec: 'aparencia', key: 'settings.accent.title', def: 'estrela', valid: (v) => Nexo.accents?.some((item) => item.id === v),
      get: () => Nexo.accent || 'estrela', set: (v) => Nexo.setAccent(v), say: (v) => Nexo.accents?.find((item) => item.id === v)?.label || v },
    { id: 'sky', sec: 'aparencia', key: 'settings.sky.title', def: skyDefaults(),
      valid: (v) => v && typeof v === 'object' && ['fireflies', 'twinkle', 'meteors', 'showers', 'cursor'].every((key) => typeof v[key] === 'boolean') && Boolean(DENSITY[v.density]) && (v.hour === 'on' || v.hour === 'off'),
      get: () => ({ ...(Nexo.sky?.prefs?.() || {}), hour: lsGet('nexo-sky-hour', 'on') === 'off' ? 'off' : 'on' }),
      set: (v) => { const { hour, ...sky } = v; Nexo.sky?.set?.(sky); Nexo.setSkyHour?.(hour !== 'off'); },
      say: (v) => t(`settings.sky.${Nexo.skyLevelOf?.(v) || 'custom'}`) },
    { id: 'liveRate', sec: 'desempenho', key: 'settings.liveRate.title', def: 'realtime', valid: (v) => ['realtime', 'balanced', 'eco'].includes(v),
      get: () => Nexo.liveRate || 'realtime', set: (v) => Nexo.setLiveRate(v), say: (v) => t(`settings.liveRate.${v}`) },
    { id: 'silencio', sec: 'desempenho', key: 'settings.silencio.title', def: { ligado: false, grade: NexoSilencio.VAZIA }, noUndo: true,
      valid: (v) => typeof v?.ligado === 'boolean' && NexoSilencio.limpar(v.grade) === v.grade,
      get: () => Nexo.silencio?.get() ?? { ligado: false, grade: NexoSilencio.VAZIA }, set: (v) => Nexo.silencio?.set(v), say: (v) => onOff(v.ligado) },
    { id: 'autoLite', sec: 'desempenho', key: 'settings.autoLite.title', def: { battery: false, game: false },
      valid: (v) => v && typeof v === 'object' && typeof v.battery === 'boolean' && typeof v.game === 'boolean',
      get: () => Nexo.autoLite.get(), set: (v) => Nexo.autoLite.set(v),
      say: (v) => [v.battery && t('settings.autoLite.battery'), v.game && t('settings.autoLite.game')].filter(Boolean).join(' + ') || onOff(false) },
    { id: 'arrumarJogo', sec: 'desempenho', key: 'settings.arrumar.title', def: true, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-arrumar'), say: onOff },
    { id: 'arrumarCriacao', sec: 'desempenho', key: 'settings.criacao.title', def: true, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-criacao'), say: onOff },
    { id: 'limparEspera', sec: 'desempenho', key: 'settings.espera.title', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-espera'), say: onOff },
    { id: 'dnsReserva', sec: 'desempenho', key: 'settings.dnsReserva.title', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-dns-reserva'), say: onOff },
    { id: 'placaFria', sec: 'desempenho', key: 'settings.placaFria.title', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-placa-fria'), say: onOff },
    { id: 'nvidiaStudio', sec: 'desempenho', key: 'settings.nvidiaStudio.title', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-nvidia-studio'), say: onOff },
    { id: 'pedirGameMode', sec: 'desempenho', key: 'settings.gamemode.title', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-gamemode'), say: onOff },
    { id: 'tray', sec: 'segundo-plano', key: 'settings.background.tray', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-tray'), say: onOff },
    { id: 'autoSession', sec: 'segundo-plano', key: 'settings.background.session', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-auto'), say: onOff },
    { id: 'openAtLogin', sec: 'segundo-plano', key: 'settings.background.login', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-login'), say: onOff },
    { id: 'onlineCovers', sec: 'segundo-plano', key: 'settings.background.covers', def: false, valid: (v) => typeof v === 'boolean', ...viaSwitch('set-covers'), say: onOff }
  ];
  const labelOf = (item) => t(item.key);
  const byId = Object.fromEntries(SETTINGS.map((item) => [item.id, item]));
  const SECTION_KEYS = { aparencia: 'settings.look.title', desempenho: 'settings.perf.title', 'segundo-plano': 'settings.background.title' };
  const undone = () => showToast(t('settings.undone'));
  const undoTo = (values) => ({ label: t('settings.undo'), run: () => { applyQuiet(values()); undone(); } });

  /** Compara valores simples e objetos (sem depender da ordem das chaves). */
  const canon = (value) => (value && typeof value === 'object' ? JSON.stringify(Object.keys(value).sort().map((key) => [key, value[key]])) : JSON.stringify(value));
  const same = (a, b) => canon(a) === canon(b);
  const read = (item) => { try { return item.get(); } catch { return item.def; } };
  const snapshot = (ids = SETTINGS.map((item) => item.id)) => Object.fromEntries(ids.map((id) => [id, read(byId[id])]));

  /* ---------- Desfazer ---------- */
  let last = null; // começa a valer depois da abertura (a inicialização do app não vira "mudança")
  let quiet = 0;
  let pending = 0;
  /** Aplica vários ajustes de uma vez sem gerar um "Desfazer" para cada um. */
  function applyQuiet(values) {
    quiet += 1;
    try { for (const [id, value] of Object.entries(values)) { const item = byId[id]; if (item && !same(read(item), value)) { try { item.set(value); } catch { /* um ajuste ruim não impede os outros */ } } } }
    finally { quiet -= 1; }
    settle(true);
  }
  /** Depois de qualquer mudança: atualiza os pontinhos e, se foi a pessoa, oferece desfazer. */
  function settle(silent = false) {
    clearTimeout(pending);
    pending = setTimeout(() => {
      refreshMarks();
      if (!last) return;
      const now = snapshot();
      const changed = SETTINGS.filter((item) => !item.noUndo && !same(now[item.id], last[item.id]));
      const before = last;
      last = now;
      if (silent || quiet || !changed.length) return;
      const undo = undoTo(() => Object.fromEntries(changed.map((item) => [item.id, before[item.id]])));
      const one = changed.length === 1 ? changed[0] : null;
      showToast(one ? `${labelOf(one)}: ${one.say(now[one.id])}.` : t('settings.manyChanged', { count: changed.length }), undo);
    }, 60);
  }
  setTimeout(() => { last = snapshot(); refreshMarks(); }, 1500);
  for (const event of ['accent', 'effects', 'live-rate', 'sky', 'auto-lite', 'silencio', 'wallpaper']) Nexo.on(event, () => settle(applying));
  document.addEventListener('change', (event) => {
    if (event.target.matches?.('#set-tray, #set-auto, #set-login, #set-covers')) settle();
  });
  desktopBridge?.onSettingsChanged?.(() => settle(true));

  /* ---------- Pontinho de "mudado" e Restaurar o padrão ---------- */
  function refreshMarks() {
    for (const item of SETTINGS) {
      const row = document.querySelector(`[data-setting="${item.id}"]`);
      const title = row?.querySelector('strong');
      if (!title) continue;
      const changed = !same(read(item), item.def);
      row.classList.toggle('is-changed', changed);
      title.classList.toggle('aj-mark', changed);
      if (changed) title.title = t('settings.changedFrom', { value: item.say(item.def) }); else title.removeAttribute('title');
    }
    for (const button of document.querySelectorAll('[data-reset-sec]')) {
      const sec = button.dataset.resetSec;
      button.hidden = !SETTINGS.some((item) => item.sec === sec && !same(read(item), item.def));
    }
    renderModes();
  }
  // O céu é redesenhado inteiro quando muda: o pontinho volta a ser marcado.
  const skyBox = box('sky-settings');
  if (skyBox) new MutationObserver(() => refreshMarks()).observe(skyBox, { childList: true });

  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-reset-sec]');
    if (!button) return;
    const sec = button.dataset.resetSec;
    const items = SETTINGS.filter((item) => item.sec === sec && !same(read(item), item.def));
    if (!items.length) return;
    const before = snapshot(items.map((item) => item.id));
    applyQuiet(Object.fromEntries(items.map((item) => [item.id, item.def])));
    const undoable = items.filter((item) => !item.noUndo);
    const name = SECTION_KEYS[sec] ? t(SECTION_KEYS[sec]) : sec;
    showToast(t('settings.resetDone', { name }), undoable.length ? undoTo(() => Object.fromEntries(undoable.map((item) => [item.id, before[item.id]]))) : null);
    recordActivity('ajustes', t('settings.resetLog', { name }));
  });

  /* ===================== Modos prontos (vários ajustes num clique) ===================== */
  const MODES = [
    { id: 'espetaculo', name: () => t('settings.modes.show'), text: () => t('settings.modes.showHelp'),
      art: '<circle cx="24" cy="24" r="7"/><path d="M24 6v6M24 36v6M6 24h6M36 24h6M11.3 11.3l4.2 4.2M32.5 32.5l4.2 4.2M11.3 36.7l4.2-4.2M32.5 15.5l4.2-4.2"/>',
      values: () => ({ effects: 'full', liveRate: 'realtime', sky: { ...skyDefaults(), density: 'muito' } }) },
    { id: 'jogo', name: () => t('settings.modes.game'), text: () => t('settings.modes.gameHelp'),
      art: '<path d="M14 34 34 14M34 34 14 14"/><path d="M10 38l4-4M38 38l-4-4M8 32l8 8M40 32l-8 8"/><circle cx="24" cy="24" r="3"/>',
      values: () => ({ liveRate: 'balanced', autoSession: true, autoLite: { ...Nexo.autoLite.get(), game: true } }) },
    { id: 'bateria', name: () => t('settings.modes.battery'), text: () => t('settings.modes.batteryHelp'),
      art: '<path d="M20 20h8v20h-8z"/><path d="M24 8c3 4 3.5 7 0 10-3.5-3-3-6 0-10z"/><path d="M16 40h16"/>',
      values: () => ({ effects: 'lite', liveRate: 'eco', sky: { ...read(byId.sky), density: 'pouco' }, autoLite: { ...Nexo.autoLite.get(), battery: true } }) }
  ];
  const modeOn = (mode) => Object.entries(mode.values()).every(([id, value]) => same(read(byId[id]), value));
  function renderModes() {
    const host = box('aj-modes');
    if (!host) return;
    host.innerHTML = MODES.map((mode) => {
      const on = modeOn(mode);
      const list = Object.entries(mode.values()).map(([id, value]) => `${labelOf(byId[id])}: ${byId[id].say(value)}`).join('\n');
      return `<div class="aj-mode${on ? ' is-on' : ''}" data-mode="${mode.id}" title="${escapeHtml(list)}">
        <svg viewBox="0 0 48 48" aria-hidden="true">${mode.art}</svg>
        <div><h4>${escapeHtml(mode.name())}</h4><p>${escapeHtml(mode.text())}</p></div>
        <button class="btn sm" type="button" data-use-mode="${mode.id}" ${on ? 'disabled' : ''}>${escapeHtml(on ? t('settings.modes.inUse') : t('settings.modes.use'))}</button>
      </div>`;
    }).join('');
  }
  function useMode(id) {
    const mode = MODES.find((item) => item.id === id);
    if (!mode) return;
    const values = mode.values();
    const before = snapshot(Object.keys(values));
    applyQuiet(values);
    showToast(t('settings.modes.done', { name: mode.name() }), undoTo(() => before));
    recordActivity('ajustes', t('settings.modes.log', { name: mode.name() }));
  }
  box('aj-modes')?.addEventListener('click', (event) => { const button = event.target.closest('[data-use-mode]'); if (button) useMode(button.dataset.useMode); });

  /* ===================== Cópia dos ajustes em arquivo ===================== */
  box('settings-export')?.addEventListener('click', () => {
    const values = Object.fromEntries(SETTINGS.filter((item) => !item.noBackup).map((item) => [item.id, read(item)]));
    const file = { app: 'Nexo Device Care', tipo: 'ajustes', versao: 1, criadoEm: new Date().toISOString(), valores: values };
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexo-ajustes-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(t('settings.backup.saved'));
  });
  box('settings-import')?.addEventListener('click', () => box('settings-file')?.click());
  box('settings-file')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 64 * 1024) throw new Error(t('settings.backup.tooBig'));
      const data = JSON.parse(await file.text());
      if (data?.tipo !== 'ajustes' || typeof data.valores !== 'object' || !data.valores) throw new Error(t('settings.backup.notOurs'));
      const accepted = {};
      for (const item of SETTINGS) {
        if (item.noBackup || !Object.hasOwn(data.valores, item.id)) continue;
        const value = data.valores[item.id];
        if (item.valid?.(value)) accepted[item.id] = value;
      }
      const ids = Object.keys(accepted);
      if (!ids.length) throw new Error(t('settings.backup.nothing'));
      const before = snapshot(ids);
      applyQuiet(accepted);
      showToast(t('settings.backup.loaded', { count: ids.length }), undoTo(() => before));
      recordActivity('ajustes', t('settings.backup.log'));
    } catch (error) { showToast(error instanceof SyntaxError ? t('settings.backup.notOurs') : error.message); }
  });

  /* ===================== Holofote e busca Ctrl+K ===================== */
  /** Leva até um ajuste (abrindo a aba dele) e faz ele brilhar por um instante. */
  Nexo.spotlight = function spotlight(element) {
    if (!element) return;
    if (Nexo.state.view !== 'settings') Nexo.go('settings');
    Nexo.reveal?.(element, { block: 'center' });
    requestAnimationFrame(() => {
      element.classList.remove('aj-glow');
      void element.offsetWidth; // reinicia a transição se o mesmo ajuste for chamado duas vezes
      element.classList.add('aj-glow');
      setTimeout(() => element.classList.remove('aj-glow'), 2400);
    });
  };
  const command = (label, run) => Nexo.commands?.push({ get label() { return label(); }, get hint() { return t('settings.hint'); }, run });
  for (const item of SETTINGS) command(() => labelOf(item), () => Nexo.spotlight(document.querySelector(`[data-setting="${item.id}"]`)));
  for (const mode of MODES) command(() => t('settings.modes.command', { name: mode.name() }), () => useMode(mode.id));
  command(() => t('settings.backup.command'), () => box('settings-export')?.click());

  Nexo.settingsHub = { list: () => SETTINGS.map((item) => ({ id: item.id, sec: item.sec, label: labelOf(item), def: item.def })), snapshot, same, useMode, refresh: refreshMarks };
  Nexo.on('view', (view) => { if (view === 'settings') refreshMarks(); });
  document.addEventListener('nexo:language-changed', () => { refreshMarks(); renderAutoNote(); });
  renderAutoNote();
})();
