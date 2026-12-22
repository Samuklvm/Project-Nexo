/* Ajustes > Registro de erros: o que deu errado neste PC, agrupado, para ver, copiar e (quando ligado) mandar ao criador. */
(function () {
  const bridge = desktopBridge;
  const body = () => document.getElementById('errors-body');
  if (!body()) return;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const SOURCE = { principal: () => t('settings.errors.src.main'), interface: () => t('settings.errors.src.ui'), ipc: () => t('settings.errors.src.ipc'), servico: () => t('settings.errors.src.service'), processo: () => t('settings.errors.src.process') };
  const state = { data: null, warnings: false, open: new Set() };
  const LABEL = { tela: () => t('settings.errors.ctx.view'), acao: () => t('settings.errors.ctx.action'), codigo: () => t('settings.errors.ctx.code'), nome: () => t('settings.errors.ctx.name') };
  /** Contexto guardado como JSON vira "tela: hardware · ação: scan:apply". */
  const pretty = (context) => {
    try {
      const value = JSON.parse(context);
      if (!value || typeof value !== 'object') return String(context);
      return Object.entries(value).filter(([, item]) => item !== null && item !== undefined && item !== '').map(([key, item]) => `${LABEL[key]?.() || key}: ${typeof item === 'object' ? JSON.stringify(item) : item}`).join(' · ');
    } catch { return String(context); }
  };
  const when = (at) => new Date(at).toLocaleString(NexoI18n.locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  /** Desenha o registro de erros agrupado (e os avisos, se a pessoa pedir). */
  function render() {
    const box = body();
    if (!bridge?.listErrors) { box.innerHTML = '<p class="muted">' + escapeHtml(t('settings.errors.desktopOnly')) + '</p>'; return; }
    const groups = (state.data?.groups || []).filter((group) => state.warnings || group.level !== 'aviso');
    const hiddenWarnings = (state.data?.groups || []).filter((group) => group.level === 'aviso').length;
    if (!groups.length) {
      const hidden = !state.warnings && hiddenWarnings ? ` ${t('settings.errors.hidden', { n: hiddenWarnings })}` : '';
      box.innerHTML = `<p class="muted">${escapeHtml(t('settings.errors.none') + hidden)}</p>`;
      return;
    }
    const item = (group) => {
      const context = group.context ? ` · ${escapeHtml(pretty(group.context).slice(0, 160))}` : '';
      const stack = group.stack ? `<details data-signature="${escapeHtml(group.signature)}"${state.open.has(group.signature) ? ' open' : ''}><summary>${t('settings.errors.details')}</summary><pre>${escapeHtml(group.stack.split('\n').slice(0, 12).join('\n'))}</pre></details>` : '';
      return `
      <li class="${group.level === 'aviso' ? 'is-warning' : ''}">
        <div class="errors-main"><strong>${escapeHtml(group.message)}</strong>
          <span class="muted">${escapeHtml(SOURCE[group.source]?.() || group.source)}${context}</span>
          <div class="chips-row"><span class="chip ${group.level === 'aviso' ? 'risk-moderado' : 'risk-alto'}">${group.level === 'aviso' ? t('settings.errors.warning') : t('settings.errors.error')}</span><span class="chip">${group.count}×</span><span class="chip">${t('settings.errors.last', { when: when(group.lastAt) })}</span><span class="chip">${escapeHtml(t('settings.errors.version', { v: group.versions.join(', ') }))}</span></div>
          ${stack}
        </div></li>`;
    };
    box.innerHTML = `<ul class="errors-list">${groups.slice(0, 60).map(item).join('')}</ul>
      <p class="muted">${escapeHtml(t('settings.errors.total', { n: state.data.total, dir: state.data.dir || 'logs' }))}</p>`;
  }

  async function refresh() {
    try { state.data = await bridge.listErrors({ limit: 200 }); } catch (error) { state.data = null; body().innerHTML = `<p class="notes-line">${escapeHtml(t('settings.errors.readFail', { message: error.message || '' }))}</p>`; return; }
    render();
  }

  document.getElementById('errors-refresh')?.addEventListener('click', refresh);
  document.getElementById('errors-warnings')?.addEventListener('change', (event) => { state.warnings = event.target.checked; render(); });
  body().addEventListener('toggle', (event) => {
    const signature = event.target?.dataset?.signature;
    if (!signature) return;
    if (event.target.open) state.open.add(signature); else state.open.delete(signature);
  }, true);
  const trCopy = (key, pt) => { try { const v = window.NexoI18n?.t?.(key, pt); return typeof v === 'string' && v && v !== key ? v : pt; } catch { return pt; } };
  document.getElementById('errors-copy')?.addEventListener('click', async () => {
    try {
      const text = await bridge.exportErrors();
      await window.nexoDesktop.copyText(text);
      showToast(trCopy('copy.errorsReport', 'Relatório copiado. Dá para colar num e-mail ou em "Relatar um problema".'));
    } catch { showToast(trCopy('copy.errorsFailed', 'Não consegui copiar o relatório.')); }
  });
  document.getElementById('errors-folder')?.addEventListener('click', () => { bridge.openErrorFolder?.().catch(() => showToast(t('settings.errors.folderFail'))); });
  document.getElementById('errors-clear')?.addEventListener('click', async () => {
    if (!await Nexo.confirm({ title: t('settings.errors.clearTitle'), body: t('settings.errors.clearBody'), confirmLabel: t('settings.errors.clearDo') })) return;
    // Só diz que limpou se limpou mesmo (arquivo travado ou sem permissão volta como falha).
    let result = null;
    try { result = await bridge.clearErrors(); } catch (error) { result = { ok: false, failed: [{ code: error?.message || 'erro' }] }; }
    if (result?.ok === false) showToast(t('settings.errors.clearFail', { codes: (result.failed || []).map((item) => item.code).join(', ') }));
    else showToast(t('settings.errors.cleared'));
    state.open.clear();
    void refresh();
  });
  Nexo.on?.('view', (view) => { if (view === 'settings') void refresh(); });
  Nexo.commands?.push({ get label() { return t('settings.errors.command'); }, get hint() { return t('page.settings'); }, run: () => { Nexo.go('settings', { anchor: 'errors-sheet' }); void refresh(); } });
  document.addEventListener('nexo:language-changed', () => { if (state.data) render(); });
})();
