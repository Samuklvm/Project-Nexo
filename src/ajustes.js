/*
 * Ajustes em seis abas (Geral, Conta e nuvem, Aparência, Desempenho, Privacidade, Sobre e versão). Uma aba por vez na
 * tela; a busca olha as seis de uma vez e mostra só o que bate, com o nome da aba em cima.
 * Quem quer levar a pessoa até um ajuste chama Nexo.reveal(elemento): abre a aba certa, abre o que estiver recolhido e
 * rola até ele. A antiga página Atualizações mora na aba Sobre.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const panel = document.querySelector('[data-view-panel="settings"]');
  const tablist = document.getElementById('aj-tabs');
  if (!panel || !tablist) return;
  const tabs = [...tablist.querySelectorAll('[data-aj-tab]')];
  const panels = [...panel.querySelectorAll('[data-aj-panel]')];
  const nameOf = (id) => (tabs.find((tab) => tab.dataset.ajTab === id)?.textContent || id).trim();
  let current = 'geral';

  function showTab(id, { focus = false } = {}) {
    if (!panels.some((item) => item.dataset.ajPanel === id)) return;
    if (panel.classList.contains('is-searching')) { search.value = ''; clearSearch(); }
    const changed = id !== current;
    current = id;
    for (const tab of tabs) {
      const on = tab.dataset.ajTab === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    }
    for (const item of panels) item.hidden = item.dataset.ajPanel !== id;
    if (changed) document.getElementById('stage')?.scrollTo({ top: 0 });
  }
  Nexo.openSettingsTab = (id) => showTab(id);

  tablist.addEventListener('click', (event) => { const tab = event.target.closest('[data-aj-tab]'); if (tab) showTab(tab.dataset.ajTab); });
  tablist.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const index = tabs.findIndex((tab) => tab.dataset.ajTab === current);
    let next = null;
    if (step) next = (index + step + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    showTab(tabs[next].dataset.ajTab, { focus: true });
  });

  /** Leva até um elemento de qualquer tela já aberta: em Ajustes, abre antes a aba dele e o que estiver recolhido. */
  Nexo.reveal = function reveal(element, { block = 'start' } = {}) {
    if (!element) return;
    const home = element.closest('[data-aj-panel]');
    if (home) showTab(home.dataset.ajPanel);
    for (let box = element.closest('details'); box; box = box.parentElement?.closest('details')) box.open = true;
    const still = Nexo.effectsLite || matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => element.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block }));
  };

  /* ---------- Busca: texto e palavras-chave, sem acento e sem diferença de maiúsculas ---------- */
  const fold = (text) => String(text || '').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const search = document.getElementById('aj-search');
  const empty = document.getElementById('aj-empty');
  const ITEMS = '[data-setting], [data-keywords], .setting-row, label.switch, .conn-card, .aj-mode';
  let firstHit = null;
  function clearSearch() {
    panel.classList.remove('is-searching');
    panel.querySelectorAll('.is-hit').forEach((element) => element.classList.remove('is-hit'));
    panel.querySelectorAll('.is-miss').forEach((element) => element.classList.remove('is-miss'));
    for (const item of panels) { delete item.dataset.ajName; item.hidden = item.dataset.ajPanel !== current; }
    empty.hidden = true;
    firstHit = null;
  }
  function runSearch() {
    const words = fold(search.value).split(/\s+/).filter(Boolean);
    clearSearch();
    if (!words.length) return;
    panel.classList.add('is-searching');
    const matches = (element) => { const text = fold(`${element.textContent} ${element.dataset.keywords || ''}`); return words.every((word) => text.includes(word)); };
    for (const item of panels) {
      const hits = [...item.querySelectorAll(ITEMS)].filter(matches);
      // Só os achados mais de dentro ficam marcados (o painel inteiro não acende junto com a linha certa).
      const inner = hits.filter((hit) => !hits.some((other) => other !== hit && hit.contains(other)));
      inner.forEach((hit) => hit.classList.add('is-hit'));
      for (const sheet of item.querySelectorAll(':scope > .sheet')) sheet.classList.toggle('is-miss', !inner.some((hit) => sheet === hit || sheet.contains(hit)));
      item.dataset.ajName = nameOf(item.dataset.ajPanel);
      item.hidden = !inner.length;
      firstHit ??= inner[0] || null;
    }
    empty.hidden = Boolean(firstHit);
    if (!firstHit) empty.textContent = t('settings.searchEmpty', { query: search.value.trim() });
  }
  search?.addEventListener('input', runSearch);
  search?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && firstHit) { event.preventDefault(); Nexo.spotlight?.(firstHit); }
    if (event.key === 'Escape' && search.value) { event.preventDefault(); search.value = ''; clearSearch(); }
  });

  const hint = () => t('settings.hint');
  Nexo.commands?.push({ get label() { return t('settings.search'); }, get hint() { return hint(); }, run: () => { Nexo.go('settings'); requestAnimationFrame(() => search?.focus()); } });
  for (const tab of tabs) Nexo.commands?.push({ get label() { return nameOf(tab.dataset.ajTab); }, get hint() { return hint(); }, run: () => { Nexo.go('settings'); showTab(tab.dataset.ajTab); } });

  /* ---------- O manto do viajante: um segredo no pé da aba Sobre ---------- */
  function drawRelic() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'aj-relic';
    button.setAttribute('aria-label', t('settings.relic.label'));
    button.innerHTML = `<svg viewBox="0 0 230 104" aria-hidden="true">
      <path class="relic-stone" d="M30 102c-9-20-2-46 22-56 24-10 58-8 78 4 20 12 26 32 18 52z"/>
      <path class="relic-crack" d="M70 50l6 10-5 8 7 12"/>
      <path class="relic-cloak" d="M38 66c10-14 34-20 56-15 12 3 17 10 14 20-3 11 3 22 10 31H90c-5-5-12-5-18 0H62c-6-4-14-4-20 0h-6c-2-12-2-24 2-36z"/>
      <path class="relic-hood" d="M40 66c-6-6-4-14 4-17 8-3 16 1 18 8"/>
      <path class="relic-fold" d="M54 60c3 12 2 28-4 42M72 54c4 14 4 32 0 48M92 54c5 14 8 30 10 48"/>
      <path class="relic-clasp" d="M60 56l2.3 5 5.2.7-3.9 3.5 1 5.1-4.6-2.6-4.6 2.6 1-5.1-3.9-3.5 5.2-.7z"/>
      <g class="relic-mask" transform="translate(166 74) rotate(-16)">
        <path class="mask-face" d="M0-26c13 0 20 9 20 22 0 15-9 28-20 28S-20 11-20-4c0-13 7-22 20-22z"/>
        <path class="mask-eye" d="M-12-2c3-5 8-6 10-2-3 1-6 2-10 2zM12-2c-3-5-8-6-10-2 3 1 6 2 10 2z"/>
        <path class="mask-crack" d="M7-24l-3 8 4 5-4 8"/>
        <path class="mask-star" d="M0-21l1.6 5 5 1.6-5 1.6L0-8l-1.6-4.8-5-1.6 5-1.6z"/>
        <path class="mask-line" d="M-8 13c5 3 11 3 16 0"/>
      </g>
      <g transform="translate(206 92) rotate(70)"><path class="relic-lamp" d="M0 -12 6 -7H-6z"/><path class="relic-lamp" d="M-5 -7h10l-1 12H-4z"/><path class="relic-lamp" d="M-5 5h10l-1.6 2.6h-6.8z"/></g>
      <circle class="relic-fly-halo" cx="196" cy="40" r="10"/><circle class="relic-fly" cx="196" cy="40" r="2.3"/>
    </svg>`;
    button.addEventListener('click', () => showToast(t('settings.relic.toast')));
    document.getElementById('aj-sobre')?.append(button);
  }
  drawRelic();
  // Os "números e atalhos" dos Ajustes (src/features/tela.js) entram no fim da aba Sobre, não embaixo de todas as abas.
  const about = document.getElementById('aj-sobre');
  if (about) about.dataset.featsHost = 'settings';
})();
