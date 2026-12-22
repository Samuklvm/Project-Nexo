/*
 * Aparência: cor de destaque, tom do céu pela hora do dia e quanto o céu se mexe (Parado, Calmo, Normal ou Cheio).
 * Tudo fica neste PC (localStorage) e entra na sincronização junto das preferências.
 */
(function () {
  const ACCENT_KEY = 'nexo-accent';
  const HOUR_KEY = 'nexo-sky-hour';
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const ACCENTS = [
    { id: 'estrela', get label() { return t('settings.accent.estrela'); }, a: '#7dbfd3', b: '#77a8c7' },
    { id: 'nebulosa', get label() { return t('settings.accent.nebulosa'); }, a: '#bba4dc', b: '#d299bd' },
    { id: 'meteoro', get label() { return t('settings.accent.meteoro'); }, a: '#e299b4', b: '#e2b186' },
    { id: 'aurora', get label() { return t('settings.accent.aurora'); }, a: '#86cfa8', b: '#7dbfd3' },
    { id: 'vagalume', get label() { return t('settings.accent.vagalume'); }, a: '#d0d884', b: '#dac27e' },
    { id: 'brasa', get label() { return t('settings.accent.brasa'); }, a: '#e5a27d', b: '#da837a' },
    { id: 'lua', get label() { return t('settings.accent.lua'); }, a: '#ddd6ca', b: '#b7b1a5' }
  ];
  const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* só nesta sessão */ } };

  Nexo.accents = ACCENTS;
  Nexo.setAccent = (id, { save = true } = {}) => {
    const accent = ACCENTS.find((item) => item.id === id) || ACCENTS[0];
    if (accent.id === 'estrela') delete document.body.dataset.accent; else document.body.dataset.accent = accent.id;
    if (save) write(ACCENT_KEY, accent.id);
    document.querySelectorAll('#accent-picker button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.accent === accent.id)));
    Nexo.accent = accent.id;
    Nexo.emit('accent', accent.id);
  };

  /** Hora do céu: anoitecer (18–20h), noite (20–1h), madrugada (1–5h), amanhecer (5–7h), dia (7–18h). */
  const skyHour = (date = new Date()) => { const h = date.getHours(); return h >= 18 && h < 20 ? 'anoitecer' : h >= 20 || h < 1 ? 'noite' : h < 5 ? 'madrugada' : h < 7 ? 'amanhecer' : 'dia'; };
  Nexo.skyHour = skyHour;
  const applyHour = () => { if (read(HOUR_KEY, 'on') === 'on') document.body.dataset.skyHour = skyHour(); else delete document.body.dataset.skyHour; };
  setInterval(applyHour, 5 * 60 * 1000).unref?.();

  function renderPicker() {
    const box = document.getElementById('accent-picker');
    if (!box) return;
    box.innerHTML = ACCENTS.map((item) => `<button type="button" data-accent="${item.id}" data-css="--a:${item.a};--b:${item.b}" title="${item.label}" aria-label="${item.label}" aria-pressed="${String((Nexo.accent || 'estrela') === item.id)}"></button>`).join('');
  }
  document.getElementById('accent-picker')?.addEventListener('click', (event) => { const button = event.target.closest('button[data-accent]'); if (button) Nexo.setAccent(button.dataset.accent); });

  /* Quatro níveis no lugar de uma chave por efeito: cada um liga um conjunto (o mesmo formato de sempre no arquivo de preferências). */
  const all = (on) => ({ fireflies: on, twinkle: on, meteors: on, showers: on, cursor: on });
  const SKY_LEVELS = {
    parado: { ...all(false), density: 'pouco' },
    calmo: { ...all(false), fireflies: true, twinkle: true, density: 'pouco' },
    normal: { ...all(true), density: 'normal' },
    cheio: { ...all(true), density: 'muito' }
  };
  const LEVEL_NAME = { parado: () => t('settings.sky.parado'), calmo: () => t('settings.sky.calmo'), normal: () => t('settings.sky.normal'), cheio: () => t('settings.sky.cheio') };
  /** Nível que combina com as preferências, ou null quando elas vieram de uma mistura antiga. */
  Nexo.skyLevelOf = (prefs) => Object.keys(SKY_LEVELS).find((id) => Object.entries(SKY_LEVELS[id]).every(([key, value]) => prefs?.[key] === value)) || null;
  function setSkyLevel(id) {
    if (!Object.hasOwn(SKY_LEVELS, id)) return;
    write(HOUR_KEY, id === 'parado' ? 'off' : 'on');
    applyHour();
    Nexo.sky.set(SKY_LEVELS[id]);
    renderSky();
  }

  /** Desenha a linha do céu vivo em Ajustes. */
  function renderSky() {
    const box = document.getElementById('sky-settings');
    if (!box || !Nexo.sky) return;
    const level = Nexo.skyLevelOf(Nexo.sky.prefs());
    const button = (id) => `<button type="button" data-sky-level="${id}" aria-pressed="${String(level === id)}">${escapeHtml(LEVEL_NAME[id]())}</button>`;
    box.innerHTML = `<div class="setting-row"><div><strong>${escapeHtml(t('settings.sky.title'))}</strong><p class="muted">${escapeHtml(t('settings.sky.help'))}</p></div>
      <div class="segmented sm" role="group" aria-label="${escapeHtml(t('settings.sky.title'))}">${Object.keys(SKY_LEVELS).map(button).join('')}</div></div>`;
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-sky-level]');
    if (button) setSkyLevel(button.dataset.skyLevel);
  });
  document.addEventListener('nexo:language-changed', () => { renderPicker(); renderSky(); });

  /** Liga ou desliga o céu que acompanha a hora (também usado pela sincronização entre PCs). */
  Nexo.setSkyHour = (on) => { write(HOUR_KEY, on ? 'on' : 'off'); applyHour(); renderSky(); };
  // Preferências trazidas de outro PC: a tela de Ajustes mostra o que mudou.
  Nexo.renderSkySettings = renderSky;

  Nexo.setAccent(read(ACCENT_KEY, 'estrela'), { save: false });
  applyHour();
  renderPicker();
  renderSky();
})();
