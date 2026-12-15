/*
 * Cortex · sala Conversa: a câmara (o que a IA está fazendo agora) e a vigília (as sentinelas com a dica).
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { $id, KNOBS, Page, bridge, has, panel, showPart } = cx;
  const SALAS = {
    investigacoes: { nome: 'A Biblioteca', papel: 'Investigações', texto: 'Onde o Cortex guarda cada pergunta, cada prova e cada causa que já descobriu neste PC.' },
    analise: { nome: 'O Observatório', papel: 'Análise e otimização', texto: 'Onde o Cortex estuda as peças e o sistema e decide o que vale mudar, sempre com prova.' },
    sessoes: { nome: 'A Câmara dos Registros', papel: 'Sessões', texto: 'Cada jogo e cada trabalho gravado fica aqui para sempre, lido minuto a minuto.' },
    laboratorio: { nome: 'A Câmara de Alquimia', papel: 'Laboratório', texto: 'Onde o Cortex testa ajustes com o PC parado e volta tudo ao original no fim.' },
    saude: { nome: 'O Santuário', papel: 'Saúde', texto: 'Onde o Cortex cuida dos discos e do sistema para o PC durar anos.' },
    conversa: { nome: 'A Câmara dos Ecos', papel: 'Conversa', texto: 'Onde você fala com o Cortex. Ele responde com o que já sabe deste PC e diz quando ainda é só suspeita.' }
  };
  let health = null; let healthAt = 0;
  const icon = (name) => window.NexoFeatures?.icon?.(name) || '';
  const riskyAsks = () => cx.items.filter((item) => item.status === 'aguardando' && item.pedido?.type === 'intervir' && (KNOBS.get(String(item.pedido.target).replace(/^ajuste:/, ''))?.risk || 'baixo') !== 'baixo');
  const recording = () => Boolean(document.getElementById('rec-live') && !document.getElementById('rec-live').hidden);
  function renderCamara() {
    const host = $id('cx-camara-head');
    if (!host) return;
    const sala = SALAS[cx.part] || SALAS.investigacoes;
    if (cx.part === 'saude' && has('cortexHealth') && Date.now() - healthAt > 60000) { healthAt = Date.now(); bridge.cortexHealth().then((h) => { health = h; renderCamara(); }).catch(() => {}); }
    const now = Page.agora(cx.part, { stats: cx.stats, settings: cx.settings, rhythm: cx.rhythm, toolAsk: cx.toolAsk, proposals: cx.proposals, health, recording: recording(), riskyAsks: riskyAsks().length, conversa: window.NexoConversaView?.status?.() || null });
    const skills = window.NexoFeatures?.forSala?.(cx.part)?.skills || [];
    const open = host.querySelector('.cx-hab')?.open;
    host.dataset.sala = cx.part;
    host.innerHTML = `<div class="cx-camara-id"><span class="cx-camara-papel">${escapeHtml(sala.papel)}</span><h3>${escapeHtml(sala.nome)}</h3><p>${escapeHtml(sala.texto)}</p></div>
      <p class="cx-agora"><i class="cx-agora-dot" aria-hidden="true"></i>${escapeHtml(now)}</p>
      ${skills.length ? `<details class="cx-hab"${open ? ' open' : ''}><summary>Habilidades desta câmara <span>${skills.length}</span></summary><ul>${skills.map((k) => `<li><button type="button" data-skill="${escapeHtml(k.id)}" title="${escapeHtml(k.hint)}">${icon(k.icon)}<span>${escapeHtml(k.title)}</span><em>${escapeHtml(k.label || '')}</em></button></li>`).join('')}</ul></details>` : ''}`;
  }
  function renderVigilia() {
    const list = $id('cx-vig-list');
    if (!list) return;
    const now = Page.vigilia({ stats: cx.stats, settings: cx.settings, rhythm: cx.rhythm, toolAsk: cx.toolAsk }).map((entry) => {
      if (entry.id !== 'testes-hoje') return entry;
      const count = String(cx.stats.testesHoje);
      const t = (key, fallback) => window.NexoI18n?.t(key, fallback) || fallback;
      return {
        ...entry,
        label: t('cortex.todayTestsLabel', 'Tests today'),
        text: t('cortex.todayTestsDetail', 'Today’s total: {count}. There is no daily limit; each test still follows safety checks.').replace('{count}', count)
      };
    });
    const readings = (window.NexoFeatures?.forSala?.(cx.part)?.readings || []).slice(0, 8);
    const row = (e) => `<li><button type="button" class="cx-vig" data-estado="${e.estado}" data-vig-sala="${e.sala || ''}" aria-label="${escapeHtml(`${e.label}: ${e.text}`)}" data-tip-t="${escapeHtml(e.label)}" data-tip="${escapeHtml(e.text)}">${icon(e.icon)}</button></li>`;
    const read = (r) => `<li><button type="button" class="cx-vig" data-estado="olho" data-tone="${escapeHtml(r.tone)}" aria-label="${escapeHtml(`${r.title}: ${r.value}`)}" data-tip-t="${escapeHtml(`${r.title}: ${r.value}`)}" data-tip="${escapeHtml(r.detail)}">${icon(r.icon)}</button></li>`;
    list.innerHTML = now.map(row).join('') + (readings.length ? `<li class="cx-vig-sep" aria-hidden="true"></li>${readings.map(read).join('')}` : '');
  }
  /* Balão da vigília: ao passar o mouse (ou focar pelo teclado), diz o que o ícone significa e o que ele está fazendo. */
  const tip = document.createElement('div');
  tip.className = 'cx-vig-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  panel.append(tip);
  function showTip(button) {
    if (!button?.dataset.tipT) { tip.hidden = true; return; }
    tip.innerHTML = `<strong>${escapeHtml(button.dataset.tipT)}</strong>${button.dataset.tip ? `<span>${escapeHtml(button.dataset.tip)}</span>` : ''}`;
    tip.dataset.estado = button.dataset.estado || '';
    tip.hidden = false;
    const b = button.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, b.left - p.left - w - 14)}px`;
    tip.style.top = `${Math.max(0, b.top - p.top + b.height / 2 - tip.offsetHeight / 2)}px`;
  }
  const vig = $id('cx-vigilia');
  vig?.addEventListener('pointerover', (event) => showTip(event.target.closest('.cx-vig')));
  vig?.addEventListener('pointerleave', () => { tip.hidden = true; });
  vig?.addEventListener('focusin', (event) => showTip(event.target.closest('.cx-vig')));
  vig?.addEventListener('focusout', () => { tip.hidden = true; });
  vig?.addEventListener('click', (event) => { const b = event.target.closest('[data-vig-sala]'); if (b?.dataset.vigSala) showPart(b.dataset.vigSala, { scroll: true }); });
  $id('cx-camara-head')?.addEventListener('click', async (event) => {
    const b = event.target.closest('[data-skill]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try { const message = await window.NexoFeatures?.runSkill?.(cx.part, b.dataset.skill); if (message) showToast(message); } finally { b.disabled = false; renderCamara(); }
  });
  Object.assign(cx, { icon, renderCamara, renderVigilia, riskyAsks });
})();
