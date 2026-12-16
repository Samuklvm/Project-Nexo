/*
 * Sync 2.0 · o desenho do painel (item 19): estado da fila, último cursor de cada PC, conflitos resolvidos, PCs do
 * cofre, o que sincroniza, por onde viaja, rede de casa e backup portátil. Só monta HTML a partir do estado; os
 * cliques ficam em src/view-sync2.js. Todo texto passa por escapeHtml.
 */
(window.NexoPartes = window.NexoPartes || {})['view-sync2/painel'] = function instalar() {
  const I = () => window.NexoI18n;
  const t = (key, vars, fallback) => I()?.t(key, vars, fallback) ?? fallback ?? key;
  const tp = (key, count, vars) => I()?.tp?.(key, count, vars) ?? `${count}`;
  const h = (value) => escapeHtml(String(value ?? ''));
  const ago = (at) => (at ? (I()?.fmtRelative ? I().fmtRelative(at - Date.now()) : new Date(at).toLocaleString()) : t('settings.sync2.panel.never'));
  const CATS = ['preferencias', 'perfil', 'sessoes', 'atividade', 'conversa', 'memoria', 'cofre'];
  const VIAS = ['servidor', 'drive', 'onedrive'];

  /** Um código de erro (do processo principal) vira frase da tela. */
  const ERRORS = { tamanho: 'tamanho', palavra: 'palavra', conferencia: 'conferencia', senha: 'senha', 'senha-curta': 'senhaCurta', formato: 'formato', 'sem-cofre': 'semCofre', 'sem-login': 'semLogin' };
  function errorText(error) {
    if (!error) return '';
    if (ERRORS[error.code]) return t(`settings.sync2.err.${ERRORS[error.code]}`);
    if (error.status === 403) return t('settings.sync2.err.prova');
    if (error.offline) return t('settings.sync2.err.offline');
    return String(error.message || '');
  }

  const button = (action, label, tone = '', extra = '') => `<button class="btn sm ${tone}" type="button" data-s2="${action}" ${extra}>${h(label)}</button>`;
  const stat = (label, value) => `<div class="s2-stat"><small>${h(label)}</small><strong>${h(value)}</strong></div>`;

  /** Sem cofre: criar, entrar com as palavras ou pedir aprovação. */
  function none() {
    return `<div class="s2-none"><strong>${h(t('settings.sync2.none.title'))}</strong><p class="muted">${h(t('settings.sync2.none.body'))}</p>
      <div class="btn-row">${button('create', t('settings.sync2.create'), 'primary')}${button('join-open', t('settings.sync2.joinWords'))}${button('request', t('settings.sync2.request'))}${button('seed-import', t('settings.sync2.seed.import'), 'ghost')}</div></div>`;
  }
  /** As 24 palavras, uma vez (ou quando a pessoa pede de novo). */
  function words(list, persistent = true) {
    const items = list.map((word, index) => `<li><small>${index + 1}</small>${h(word)}</li>`).join('');
    return `<div class="s2-words" role="region" aria-label="${h(t('settings.sync2.words.title'))}"><strong>${h(t('settings.sync2.words.title'))}</strong><p class="muted">${h(t('settings.sync2.words.body'))}</p>
      <ol class="s2-word-grid">${items}</ol>${persistent ? '' : `<p class="muted small">${h(t('settings.sync2.words.memoryOnly'))}</p>`}
      <div class="btn-row">${button('words-done', t('settings.sync2.words.done'), 'primary')}</div></div>`;
  }
  function joinForm(error) {
    return `<form class="s2-join" data-s2-form="join"><label for="s2-words">${h(t('settings.sync2.join.label'))}</label>
      <textarea id="s2-words" rows="3" spellcheck="false" autocomplete="off"></textarea>${error ? `<p class="s2-error" role="alert">${h(errorText(error))}</p>` : ''}
      <div class="btn-row"><button class="btn sm primary" type="submit">${h(t('settings.sync2.join.submit'))}</button>${button('cancel', t('settings.sync2.cancel'), 'ghost')}</div></form>`;
  }
  function waiting(code, status) {
    const note = status === 'revogado' ? t('settings.sync2.code.revoked') : status === 'pendente' ? t('settings.sync2.code.pending') : '';
    return `<div class="s2-code"><strong>${h(t('settings.sync2.code.title', { code }))}</strong><p class="muted">${h(t('settings.sync2.code.body'))}</p>
      ${note ? `<p class="muted small" aria-live="polite">${h(note)}</p>` : ''}<div class="btn-row">${button('check', t('settings.sync2.code.check'), 'primary')}${button('cancel', t('settings.sync2.cancel'), 'ghost')}</div></div>`;
  }

  /** Painel com o cofre aberto. */
  function panel(s, devices) {
    const queue = s.queue || {};
    const counts = s.counts || {};
    const lastError = s.lastError ? (s.lastError.offline ? t('settings.sync2.panel.offline') : t('settings.sync2.panel.lastError', { message: s.lastError.message })) : '';
    const vault = (s.cofre || []).length;
    const integrity = s.integrity ? (s.integrity.ok
      ? t('settings.sync2.integrity.ok', { when: ago(s.integrity.checkedAt), records: s.integrity.records })
      : t('settings.sync2.integrity.fixed', { when: ago(s.integrity.checkedAt), buckets: (s.integrity.divergentBuckets || []).length, pulled: s.integrity.pulled || 0, requeued: s.integrity.requeued || 0 })) : '';
    return `<div class="s2-stats">
        ${stat(t('settings.sync2.panel.queue'), t('settings.sync2.panel.queueValue', { batches: queue.batches || 0, records: queue.pendingRecords || 0 }))}
        ${stat(t('settings.sync2.panel.last'), ago(s.lastSyncAt))}
        ${stat(t('settings.sync2.panel.conflicts'), counts.conflitos || 0)}
        ${stat(t('settings.sync2.panel.corrupt'), counts.estragados || 0)}
        ${stat(t('settings.sync2.panel.via'), t(`settings.sync2.via.${s.transporte || 'servidor'}`))}
      </div>
      ${lastError ? `<p class="s2-error" role="status">${h(lastError)}</p>` : ''}${integrity ? `<p class="muted small">${h(integrity)}</p>` : ''}
      ${vault ? `<p class="muted small">${h(tp('settings.sync2.panel.vault', vault))}</p>` : ''}
      <div class="btn-row">${button('run', t('settings.sync2.run'), 'primary')}${button('verify', t('settings.sync2.verify'))}${button('words-show', t('settings.sync2.showWords'), 'ghost')}</div>
      ${deviceList(s, devices)}${categories(s.categories || {})}${vias(s)}${lan(s.lan || {})}${seed()}`;
  }
  function deviceList(s, data) {
    if (s.transporte !== 'servidor' || !data) return `<h4>${h(t('settings.sync2.devices.title'))}</h4><p class="muted small">${h(t('settings.sync2.devices.serverOnly'))}</p>`;
    const rows = (data.devices || []).map((d) => {
      const state = d.status === 'pendente' ? t('settings.sync2.devices.pending', { code: d.code || '------' }) : t(`settings.sync2.devices.${d.status === 'revogado' ? 'revoked' : 'approved'}`);
      const facts = [state, t('settings.sync2.devices.cursor', { cursor: d.cursor || 0 }), d.lastSeen ? t('settings.sync2.devices.seen', { when: ago(d.lastSeen) }) : ''].filter(Boolean).join(' · ');
      const actions = d.current ? `<em>${h(t('settings.sync2.devices.this'))}</em>`
        : `${d.status === 'pendente' ? button('approve', t('settings.sync2.devices.approve'), 'primary', `data-id="${h(d.deviceId)}"`) : ''}${d.status !== 'revogado' ? button('revoke', t('settings.sync2.devices.revoke'), 'ghost', `data-id="${h(d.deviceId)}"`) : ''}`;
      return `<li><div><strong>${h(d.name || 'PC')}</strong><small>${h(facts)}</small></div><div class="btn-row">${actions}</div></li>`;
    }).join('');
    return `<h4>${h(t('settings.sync2.devices.title'))}</h4><ul class="s2-devices">${rows}</ul>`;
  }
  function categories(cats) {
    const row = (name) => `<label class="switch"><input type="checkbox" data-s2-cat="${name}" ${cats[name] ? 'checked' : ''} /><i></i><span><strong>${h(t(`settings.sync2.cat.${name}`))}</strong><small>${h(t(`settings.sync2.cat.${name}Hint`))}</small></span></label>`;
    return `<h4>${h(t('settings.sync2.cat.title'))}</h4><div class="s2-cats">${CATS.map(row).join('')}</div>`;
  }
  function vias(s) {
    const current = s.transporte || 'servidor';
    const pick = VIAS.map((kind) => `<button type="button" data-s2="via" data-kind="${kind}" aria-pressed="${kind === current}">${h(t(`settings.sync2.via.${kind}`))}</button>`).join('');
    const off = ['drive', 'onedrive'].filter((kind) => s.conectado?.[kind]).map((kind) => button('disconnect', t('settings.sync2.via.disconnect', { name: t(`settings.sync2.via.${kind}`) }), 'ghost', `data-kind="${kind}"`)).join('');
    return `<h4>${h(t('settings.sync2.via.title'))}</h4><div class="segmented sm" role="group" aria-label="${h(t('settings.sync2.via.title'))}">${pick}</div><p class="muted small">${h(t('settings.sync2.via.hint'))}</p>${off ? `<div class="btn-row">${off}</div>` : ''}`;
  }
  function lan(state) {
    const peers = state.running && state.peers?.length ? ` · ${tp('settings.sync2.lan.peers', state.peers.length)}` : '';
    return `<label class="switch s2-lan"><input type="checkbox" data-s2-lan ${state.on ? 'checked' : ''} /><i></i><span><strong>${h(t('settings.sync2.lan.label'))}${h(peers)}</strong><small>${h(t('settings.sync2.lan.hint'))}</small></span></label>`;
  }
  function seed() {
    return `<h4>${h(t('settings.sync2.seed.title'))}</h4><p class="muted small">${h(t('settings.sync2.seed.hint'))}</p>
      <div class="s2-seed"><label class="sr-only" for="s2-seed-pass">${h(t('settings.sync2.seed.password'))}</label><input id="s2-seed-pass" type="password" minlength="8" autocomplete="new-password" placeholder="${h(t('settings.sync2.seed.password'))}" />
      <label class="s2-check"><input type="checkbox" id="s2-seed-vault" /> ${h(t('settings.sync2.seed.withVault'))}</label>
      <div class="btn-row">${button('seed-export', t('settings.sync2.seed.export'))}${button('seed-import', t('settings.sync2.seed.import'), 'ghost')}</div></div>`;
  }

  return { t, errorText, none, words, joinForm, waiting, panel };
};
