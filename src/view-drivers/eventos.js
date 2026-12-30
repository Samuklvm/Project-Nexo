/*
 * Eventos e atualização da página: parte de src/view-drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/eventos'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const {
    ATTENTION_KEY, D, RESTORE_KEY, SILENT_KEY, afterInstall, bridge, comChave, downloads, filter, groupsBox, load,
    loadBackups, logos, notes, remember, render, renderHero, restoreLine, runBulk, silentConsent, store,
    updateCard
  } = ctx;
  /** Um clique (e um "sim"): o driver que estava antes volta, e a versão nova deixa de ser oferecida como atualização. */
  async function voltarDriver(id) {
    const item = ctx.model?.groups.flatMap((g) => g.items).find((x) => x.id === id);
    if (!item?.anterior) return;
    const quando = window.NexoI18n.fmtDate(item.anterior.at, { dateStyle: 'short' });
    const corpo = t(id.startsWith('video-') ? 'drivers.voltarCorpoVideo' : 'drivers.voltarCorpo', { nome: item.name, versao: item.anterior.versao, quando });
    if (!(await Nexo.confirm({ title: t('drivers.voltarTitulo', { versao: item.anterior.versao }), body: corpo, confirmLabel: t('drivers.voltarConfirma') }))) return;
    ctx.backupBusy = 'restore';
    notes.set(id, { tone: 'info', text: t('drivers.voltandoDriver') });
    render();
    let r = null;
    try { r = await bridge.goBackDriver(item.anterior.name); } catch (error) { r = { ok: false, note: error?.message }; }
    ctx.backupBusy = '';
    if (r?.ok) notes.set(id, { tone: r.restart ? 'warn' : 'info', restart: r.restart === true, text: t(r.restart ? 'drivers.voltouReinicie' : 'drivers.voltouPronto') });
    else notes.set(id, { tone: 'bad', text: r?.note || t('drivers.restauracaoNaoTerminou') });
    await load(true);
  }
  document.addEventListener('click', async (event) => {
    const open = event.target.closest?.('[data-driver-url]');
    if (open && open.closest('.drivers-view')) {
      try { await bridge.openVendorPage(open.dataset.driverUrl); } catch (error) { showToast(error?.message || t('drivers.naoConseguiAbrirSite')); }
      return;
    }
    const down = event.target.closest?.('[data-driver-download]');
    if (down && down.closest('.drivers-view')) {
      const id = down.dataset.driverDownload;
      if (down.disabled) return;
      down.disabled = true;
      if (!(await silentConsent()) || !(await comChave([id]))) { down.disabled = false; return; }
      notes.delete(id);
      remember(id);
      // Um clique: baixa e instala sozinho quando o arquivo fica pronto (o resultado chega por onDriverAutoInstalled).
      try { const item = await bridge.downloadDriver(id, { install: true, key: true, restorePoint: ctx.restoreOn, window: !ctx.silentOn }); if (item?.id) { downloads.set(item.id, { ...downloads.get(item.id), ...item }); updateCard(item.id); } else if (item?.note) showToast(item.note); } catch (error) { showToast(error?.message || t('drivers.naoConseguiComecarDownload')); down.disabled = false; }
      return;
    }
    const segue = event.target.closest?.('[data-driver-continue]');
    if (segue && segue.closest('.drivers-view')) { segue.disabled = true; try { await bridge.continueDriverDownload(segue.dataset.driverContinue); } catch { segue.disabled = false; } return; }
    const stop = event.target.closest?.('[data-driver-cancel]');
    if (stop && stop.closest('.drivers-view')) { try { await bridge.cancelDriverDownload(stop.dataset.driverCancel); } catch { /* já terminou */ } return; }
    const folder = event.target.closest?.('[data-driver-folder]');
    if (folder && folder.closest('.drivers-view')) { try { await bridge.showDriverFile(folder.dataset.driverFolder); } catch { showToast(t('drivers.naoConseguiAbrirPasta')); } return; }
    const inst = event.target.closest?.('[data-driver-install]');
    if (inst && inst.closest('.drivers-view')) {
      const id = inst.dataset.driverInstall;
      const withPoint = ctx.restoreOn && inst.dataset.noRestore !== '1';
      const withWindow = !ctx.silentOn || inst.dataset.window === '1';
      if (inst.disabled) return;
      inst.disabled = true; // clique duplo não manda dois pedidos
      if ((!withWindow && !(await silentConsent())) || !(await comChave([id]))) { inst.disabled = false; return; }
      notes.delete(id);
      remember(id);
      let result = null;
      try { result = await bridge.installDriver(id, { key: true, restorePoint: withPoint, window: withWindow }); } catch (error) { result = { ok: false, note: error?.message || t('drivers.naoConseguiAbrirInstalador') }; }
      await afterInstall(id, result);
      return;
    }
    const chip = event.target.closest?.('[data-driver-chip]');
    if (chip && chip.closest('.drivers-view')) {
      const target = groupsBox()?.querySelector(`.drivers-group[data-group="${CSS.escape(chip.dataset.driverChip)}"]`);
      target?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    if (event.target.closest?.('[data-driver-bulk]') && event.target.closest('.drivers-view')) {
      const ids = D.updatePlan(ctx.model);
      if (!ids.length || !(await silentConsent()) || !(await comChave(ids))) return;
      const ok = await Nexo.confirm({ title: tp('drivers.atualizarItens', ids.length), body: [t('drivers.nexoBaixaTudoSite'), ctx.restoreOn ? t('drivers.antesPrimeiroCriaPonto') : '', ctx.silentOn ? t('drivers.tudoSemJanelasPode') : t('drivers.cadaInstaladorAbreFrente')].filter(Boolean).join(' '), items: D.bulkNames(ctx.model, ids, 8), confirmLabel: t('drivers.atualizarTudo') });
      if (ok) runBulk().catch(() => { ctx.bulk = null; renderHero(); });
      return;
    }
    if (event.target.closest?.('[data-driver-bulk-stop]') && ctx.bulk) { ctx.bulk.stop = true; renderHero(); return; }
    if (event.target.closest?.('[data-driver-backup]') && event.target.closest('.drivers-view') && !ctx.bulk && !ctx.backupBusy) {
      ctx.backupBusy = 'backup';
      renderHero();
      let r = null;
      try { r = await bridge.backupDrivers(); } catch (error) { r = { ok: false, note: error?.message }; }
      ctx.backupBusy = '';
      showToast(r?.ok ? [tp('drivers.backupFeitoN', r.count), r.note, t('drivers.useAbrirPasta')].filter(Boolean).join(' ') : r?.note || t('drivers.backupNaoTerminou'));
      await loadBackups();
      return;
    }
    const bOpen = event.target.closest?.('[data-driver-backup-open]');
    if (bOpen && bOpen.closest('.drivers-view')) { try { await bridge.openDriverBackup(bOpen.dataset.driverBackupOpen); } catch (error) { showToast(error?.message || t('drivers.naoConseguiAbrirPasta')); } return; }
    const bRestore = event.target.closest?.('[data-driver-backup-restore]');
    if (bRestore && bRestore.closest('.drivers-view') && !ctx.bulk && !ctx.backupBusy) {
      const name = bRestore.dataset.driverBackupRestore;
      const chosen = (ctx.backups || []).find((x) => x.name === name);
      const ok = await Nexo.confirm({ title: t('drivers.restaurarDriversDesteBackup'), body: t('drivers.restaurarBackupCorpo', { quando: chosen ? window.NexoI18n.fmtDate(chosen.at, { dateStyle: 'short', timeStyle: 'short' }) : name }), confirmLabel: t('recursos.restaurar') });
      if (!ok) return;
      ctx.backupBusy = 'restore';
      renderHero();
      let r = null;
      try { r = await bridge.restoreDriverBackup(name); } catch (error) { r = { ok: false, note: error?.message }; }
      ctx.backupBusy = '';
      showToast(r?.ok ? (r.restart ? t('drivers.driversRestauradosReiniciePc') : t('drivers.driversRestaurados')) : r?.note || t('drivers.restauracaoNaoTerminou'));
      if (r?.nothing) { await loadBackups(); return; }
      await load(true);
      return;
    }
    const back = event.target.closest?.('[data-driver-volta]');
    if (back && back.closest('.drivers-view') && !ctx.bulk && !ctx.backupBusy) { await voltarDriver(back.dataset.driverVolta); return; }
    if (event.target.closest?.('[data-driver-esquecer]') && event.target.closest('.drivers-view') && !ctx.bulk && !ctx.backupBusy) {
      if (!(await Nexo.confirm({ title: t('drivers.apagarAnterioresTitulo'), body: t('drivers.apagarAnterioresCorpo'), confirmLabel: t('drivers.apagarAnteriores') }))) return;
      try { const r = await bridge.forgetPreviousDrivers(); showToast(t('drivers.anterioresApagados', { espaco: window.NexoI18n.fmtBytes(r?.bytes || 0) })); } catch (error) { showToast(error?.message || t('drivers.restauracaoNaoTerminou')); }
      await load();
      return;
    }
    const jump = event.target.closest?.('[data-driver-jump]');
    if (jump && jump.closest('.drivers-view')) {
      const find = () => groupsBox()?.querySelector(`.driver[data-id="${CSS.escape(jump.dataset.driverJump)}"]`);
      // Escondido pelo filtro ou pela busca: limpa os dois para o cartão aparecer.
      if (!find() && (filter.attention || filter.query)) {
        filter.attention = false; filter.query = ''; store.set(ATTENTION_KEY, '0');
        const input = document.getElementById('drivers-search'); if (input) input.value = '';
        render();
      }
      const target = find();
      if (target) { target.closest('details')?.setAttribute('open', ''); target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash'); setTimeout(() => target.classList.remove('flash'), 1800); }
      return;
    }
    const copy = event.target.closest?.('[data-driver-copy]');
    if (copy) {
      const trCopy = (key, pt) => { try { const v = window.NexoI18n?.t?.(key, pt); return typeof v === 'string' && v && v !== key ? v : pt; } catch { return pt; } };
      try { await window.nexoDesktop.copyText(copy.dataset.driverCopy); showToast(copy.hasAttribute('data-comando') ? t('drivers.comandoCopiado') : trCopy('copy.driverModel', t('drivers.modeloCopiadoColeBusca'))); } catch { showToast(trCopy('copy.failed', t('drivers.naoConseguiCopiar'))); }
    }
  });
  document.addEventListener('change', (event) => {
    if (event.target?.id === 'drivers-silent') {
      ctx.silentOn = event.target.checked;
      store.set(SILENT_KEY, ctx.silentOn ? '1' : '0');
      const label = event.target.closest('.drivers-silent');
      label?.classList.toggle('on', ctx.silentOn);
      const small = label?.querySelector('small');
      if (small) small.textContent = ctx.silentOn ? t('drivers.aceitaLicencaFabricanteRecusa') : t('drivers.cadaInstaladorAbreJanela');
      return;
    }
    if (event.target?.id !== 'drivers-restore') return;
    ctx.restoreOn = event.target.checked;
    store.set(RESTORE_KEY, ctx.restoreOn ? '1' : '0');
    event.target.closest('.drivers-restore')?.classList.toggle('on', ctx.restoreOn);
    const line = document.getElementById('drivers-restore-line');
    if (line) line.textContent = restoreLine();
  });
  bridge.onDriverAutoInstalled?.((payload) => { if (payload?.id) afterInstall(payload.id, payload.result); });
  bridge.onDriverDownload?.((item) => {
    if (!item?.id) return;
    downloads.set(item.id, item);
    if (item.phase === 'installed') { notes.delete(item.id); }
    updateCard(item.id);
  });
  bridge.driverDownloads?.().then((list) => { for (const item of list || []) if (item?.id) downloads.set(item.id, item); if (ctx.model) render(); }).catch(() => {});
  document.getElementById('drivers-refresh')?.addEventListener('click', () => { ctx.asked = new Set(Object.keys(logos)); load(true); });
  Nexo.on('view', (view) => { if (view === 'drivers') load(false); });
  // Estrela do céu pelo teclado: Enter ou espaço levam ao cartão, como o clique.
  document.getElementById('drivers-sky')?.addEventListener('keydown', (event) => {
    const star = event.target.closest?.('[data-driver-jump]');
    if (!star || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    star.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  // Filtro e busca (projeto 4): só redesenha a lista, o campo de busca não perde o foco.
  document.addEventListener('change', (event) => {
    if (event.target?.id !== 'drivers-attention') return;
    filter.attention = event.target.checked;
    store.set(ATTENTION_KEY, filter.attention ? '1' : '0');
    if (ctx.model) render();
  });
  let searchTimer = null;
  document.getElementById('drivers-search')?.addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { filter.query = String(event.target.value || '').slice(0, 80); if (ctx.model) render(); }, 120);
  });
  // A bolinha da barra lateral: uma leitura quieta um minuto depois de abrir o app (com cache, sem pressa).
  // Não roda durante uma sessão gravada (medição de jogo): tenta de novo a cada 5 minutos.
  const quietScan = () => { if (ctx.model || ctx.loading) return; if (Nexo.recording?.()) { setTimeout(quietScan, 5 * 60000); return; } load(false); };
  setTimeout(quietScan, 60000);
  /** Abre a página de Drivers num grupo (os botões de correção da análise usam). */
  Nexo.openDrivers = (groupId = null) => { ctx.focus = groupId; Nexo.go('drivers'); if (ctx.model) render(); };
};
