/*
 * Cortex · o cabeçalho da área aberta: nome, para que serve, o que o Cortex está fazendo ali agora, o que ele está
 * vigiando ("Agora no Cortex") e as ações rápidas da área. As listas ficam em dois menus (<details>), com o texto à
 * vista: antes eram uma coluna de ícones sem nome.
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { $id, KNOBS, Page, bridge, has, panel, showPart } = cx;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const SALAS = {
    investigacoes: () => t('cortex.room.investigacoes.text'),
    analise: () => t('cortex.room.analise.text'),
    sessoes: () => t('cortex.room.sessoes.text'),
    laboratorio: () => t('cortex.room.laboratorio.text'),
    saude: () => t('cortex.room.saude.text'),
    conversa: () => ''
  };
  let health = null; let healthAt = 0;
  const icon = (name) => window.NexoFeatures?.icon?.(name) || '';
  const riskyAsks = () => cx.items.filter((item) => item.status === 'aguardando' && item.pedido?.type === 'intervir' && (KNOBS.get(String(item.pedido.target).replace(/^ajuste:/, ''))?.risk || 'baixo') !== 'baixo');
  const recording = () => Boolean(document.getElementById('rec-live') && !document.getElementById('rec-live').hidden);
  /** Os dois menus moram no cabeçalho da área; na Conversa, no topo do chat. */
  function placeTools() {
    const tools = panel.querySelector('.cx-camara-tools');
    const home = cx.part === 'conversa' ? $id('cv-top') : panel.querySelector('.cx-camara-head');
    if (tools && home && tools.parentElement !== home) home.append(tools);
  }
  function renderCamara() {
    const host = $id('cx-camara-head');
    if (!host) return;
    placeTools();
    if (cx.part === 'conversa') { renderSkills(); return; } // a Conversa ocupa a área toda e tem o próprio topo
    if (cx.part === 'saude' && has('cortexHealth') && Date.now() - healthAt > 60000) { healthAt = Date.now(); bridge.cortexHealth().then((h) => { health = h; renderCamara(); }).catch(() => {}); }
    const now = Page.agora(cx.part, { stats: cx.stats, settings: cx.settings, rhythm: cx.rhythm, toolAsk: cx.toolAsk, proposals: cx.proposals, health, recording: recording(), riskyAsks: riskyAsks().length, conversa: window.NexoConversaView?.status?.() || null });
    host.dataset.sala = cx.part;
    host.innerHTML = `<h3 class="sr-only">${escapeHtml(t(`cortex.room.${cx.part}.name`))}</h3><p>${escapeHtml(SALAS[cx.part]?.() || '')}</p>
      <p class="cx-agora"><i class="cx-agora-dot" aria-hidden="true"></i>${escapeHtml(now)}</p>`;
    renderSkills();
  }
  function renderSkills() {
    const menu = $id('cx-hab');
    const skills = window.NexoFeatures?.forSala?.(cx.part)?.skills || [];
    menu.hidden = !skills.length;
    menu.innerHTML = skills.length ? `<summary class="btn sm">${t('cortex.room.actions')}<b>${skills.length}</b></summary><ul>${skills.map((k) => `<li><button type="button" data-skill="${escapeHtml(k.id)}" title="${escapeHtml(k.hint)}">${icon(k.icon)}<span>${escapeHtml(k.title)}</span><em>${escapeHtml(k.label || '')}</em></button></li>`).join('')}</ul>` : '';
  }
  /** O que o Cortex está fazendo e vigiando agora, com o significado escrito em cada linha. */
  function renderVigilia() {
    const menu = $id('cx-vigilia');
    if (!menu) return;
    const now = Page.vigilia({ stats: cx.stats, settings: cx.settings, rhythm: cx.rhythm, toolAsk: cx.toolAsk })
      .map((entry) => (entry.id === 'testes-hoje' ? { ...entry, label: t('cortex.todayTestsLabel'), text: t('cortex.todayTestsDetail', { count: String(cx.stats.testesHoje) }) } : entry));
    const readings = (window.NexoFeatures?.forSala?.(cx.part)?.readings || []).slice(0, 8);
    const mente = cx.part === 'conversa' ? window.NexoMenteViva?.linhas() || [] : [];
    const calls = now.filter((e) => e.estado === 'espera').length;
    const row = (e) => `<li data-estado="${e.estado}"><button type="button" data-vig-sala="${e.sala || ''}">${icon(e.icon)}<span><strong>${escapeHtml(e.label)}</strong>${escapeHtml(e.text)}</span></button></li>`;
    const read = (r) => `<li data-tone="${escapeHtml(r.tone)}"><div>${icon(r.icon)}<span><strong>${escapeHtml(`${r.title}: ${r.value}`)}</strong>${escapeHtml(r.detail)}</span></div></li>`;
    menu.innerHTML = `<summary class="btn sm">${t('cortex.room.watching')}${calls ? `<b data-calls>${calls}</b>` : ''}</summary><ul>${mente.map(row).join('')}${now.map(row).join('')}${readings.map(read).join('')}</ul>`;
  }
  // Os dois menus: um aberto por vez; clique fora e Esc fecham (o foco volta para o botão).
  const menus = [...panel.querySelectorAll('.cx-pop')];
  for (const menu of menus) {
    menu.addEventListener('toggle', () => { if (menu.open) for (const other of menus) if (other !== menu) other.open = false; });
    menu.addEventListener('keydown', (event) => { if (event.key === 'Escape' && menu.open) { event.stopPropagation(); menu.open = false; menu.querySelector('summary')?.focus(); } });
  }
  document.addEventListener('pointerdown', (event) => { for (const menu of menus) if (menu.open && !menu.contains(event.target)) menu.open = false; });
  $id('cx-vigilia')?.addEventListener('click', (event) => {
    const b = event.target.closest('[data-vig-sala]');
    if (!b?.dataset.vigSala) return;
    $id('cx-vigilia').open = false;
    showPart(b.dataset.vigSala, { scroll: true });
  });
  $id('cx-hab')?.addEventListener('click', async (event) => {
    const b = event.target.closest('[data-skill]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try { const message = await window.NexoFeatures?.runSkill?.(cx.part, b.dataset.skill); if (message) showToast(message); } finally { b.disabled = false; renderCamara(); }
  });
  Object.assign(cx, { icon, renderCamara, renderVigilia, riskyAsks });
})();
