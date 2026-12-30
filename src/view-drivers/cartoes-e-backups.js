/*
 * Leitura, logos e instalação em lote: parte de src/view-drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/cartoes-e-backups'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const {
    COMPONENTS, D, HISTORY_KEY, RESTORE_AT_KEY, bridge, celebrate, downloads, groupsBox, itemDe, itens, logos, loadBackups, notes, pick,
    restoreLine, sleep, store, suave, updateCard, versionAtRequest, versionNow
  } = ctx;
  function render() {
    ctx.renderLista();
    ctx.renderInspetor();
    ctx.renderDoca();
    const box = groupsBox();
    if (!box || !ctx.model) return;
    // Comemoração só com a página aberta (a leitura quieta do começo guarda para quando a pessoa abrir).
    const visible = box.closest('.view')?.classList.contains('active');
    if (celebrate.size && visible) setTimeout(() => { celebrate.clear(); box.querySelectorAll('.driver.celebrate').forEach((li) => li.classList.remove('celebrate')); }, 1700);
    if (ctx.focus) {
      const target = box.querySelector(`.driver[data-group="${CSS.escape(ctx.focus)}"]`);
      ctx.focus = null;
      if (target) irPara(target);
    }
  }
  /** Leva a pessoa até uma linha da lista e abre os detalhes dela. */
  function irPara(li) {
    li.closest('details')?.setAttribute('open', '');
    li.scrollIntoView({ block: 'center', behavior: suave() });
    if (ctx.painelLargo()) ctx.abrir(li.dataset.id);
    li.classList.remove('flash');
    void li.offsetWidth;
    li.classList.add('flash');
    setTimeout(() => li.classList.remove('flash'), 1800);
  }

  /** Pede ao processo principal os ícones oficiais que a página vai mostrar e troca no lugar, sem redesenhar a lista. */
  async function loadLogos() {
    const wanted = D.brands(ctx.model).filter((key) => !logos[key] && !ctx.asked.has(key) && !(COMPONENTS.has(key) && ctx.localLogos[key]));
    if (!wanted.length || !bridge.vendorIcons) return;
    wanted.forEach((key) => ctx.asked.add(key));
    let found = {};
    try { found = (await bridge.vendorIcons(wanted)) || {}; } catch { return; }
    for (const [key, data] of Object.entries(found)) {
      if (typeof data !== 'string' || !/^data:image\/(png|x-icon|jpeg|gif|webp|svg\+xml);base64,/.test(data)) continue;
      logos[key] = data;
      for (const box of document.querySelectorAll(`.drivers-view [data-brand="${CSS.escape(key)}"], .drivers-view [data-brand-alt="${CSS.escape(key)}"]`)) {
        const best = pick(box.dataset.brand) || pick(box.dataset.brandAlt);
        if (!best) continue;
        let img = box.querySelector('img.driver-logo');
        if (!img) {
          img = document.createElement('img');
          img.className = 'driver-logo';
          img.alt = '';
          img.decoding = 'async';
          img.draggable = false;
          box.prepend(img);
        }
        if (img.getAttribute('src') !== best) img.src = best;
        box.classList.add('has-logo');
      }
    }
  }
  /*
   * A lista do fabricante do PC chega em segundo plano: a página abre com o que já tem e pergunta de novo a cada 4 s
   * (no máximo 2 min) até a lista chegar; aí os cartões dos pacotes aparecem.
   */
  let oemTimer = null;
  let oemTries = 0;
  function watchOem(reset = false) {
    clearTimeout(oemTimer);
    if (reset) oemTries = 0;
    if (!(ctx.model?.oem?.pending || ctx.model?.catalogPending || ctx.model?.windowsUpdate?.pending || ctx.model?.fabricantesPending) || oemTries >= 30) return;
    oemTries += 1;
    oemTimer = setTimeout(async () => {
      if (ctx.loading) { watchOem(); return; }
      try {
        const data = await bridge.scanDrivers({ force: false });
        ctx.model = D.build(data, Date.now(), { games: ctx.gameNames || [] });
        ctx.localLogos = { ...ctx.localLogos, ...Object.fromEntries(Object.entries(data?.icons || {}).filter(([, value]) => typeof value === 'string' && /^data:image\/png;base64,/.test(value))) };
        render();
        if (!ctx.model.oem?.pending) void loadLogos();
      } catch { /* tenta de novo na próxima volta */ }
      watchOem();
    }, 4000);
  }

  async function load(force = false) {
    if (ctx.loading) { render(); return; }
    if (ctx.model && !force) { render(); return; }
    ctx.loading = true;
    ctx.failed = false;
    const button = document.getElementById('drivers-refresh');
    if (button) button.disabled = true;
    render();
    try {
      const data = await bridge.scanDrivers({ force });
      if (ctx.gameNames === null) { try { ctx.gameNames = (await bridge.listGames() || []).filter((g) => g?.kind !== 'app').map((g) => g.name).filter(Boolean).slice(0, 500); } catch { ctx.gameNames = []; } }
      ctx.model = D.build(data, Date.now(), { games: ctx.gameNames });
      // Driver que subiu de versão desde a última leitura: comemora no cartão e guarda no histórico.
      const tracked = D.trackHistory(ctx.history, ctx.model, Date.now());
      ctx.history = tracked.history;
      store.set(HISTORY_KEY, JSON.stringify(ctx.history));
      for (const id of tracked.changed) celebrate.add(id);
      ctx.localLogos = Object.fromEntries(Object.entries(data?.icons || {}).filter(([, value]) => typeof value === 'string' && /^data:image\/png;base64,/.test(value)));
      void loadLogos();
    } catch {
      ctx.failed = true;
    } finally {
      ctx.loading = false;
      if (button) button.disabled = false;
      render();
      watchOem(true);
      if (ctx.backups === null && Nexo.platform !== 'linux') void loadBackups();
      if (ctx.model) { void ctx.lerSelos(); if (!ctx.sessoes) void ctx.lerSessoes(); }
    }
  }
  /** O que fazer com o resultado de uma instalação (do clique em Instalar ou do "Baixar e instalar" automático). */
  async function afterInstall(id, result) {
    if (result?.canceled) { versionAtRequest.delete(id); updateCard(id); return; } // a pessoa desistiu antes de começar
    if (result?.restore?.created && result.restore.at) { ctx.restoreAt = result.restore.at; store.set(RESTORE_AT_KEY, ctx.restoreAt); const line = document.getElementById('drivers-restore-line'); if (line) line.textContent = restoreLine(); }
    if (result?.ok) {
      if (result.restart) notes.set(id, { tone: 'warn', restart: true, text: t('drivers.reiniciePcTerminarInstalacao') });
      else if (result.windowed && result.note) notes.set(id, { tone: 'info', text: result.note });
      const itemOf = () => itemDe(id);
      const before = versionAtRequest.has(id) ? versionAtRequest.get(id) : itemOf()?.installed?.version || null;
      versionAtRequest.delete(id);
      await load(true);
      // Confere se mudou mesmo (instalador cancelado também sai com código 0): estado novo "em dia" ou versão diferente.
      const after = itemOf();
      const now = after?.installed?.version || null;
      if (D.installOutcome(after?.state) === 'updated' || (now && now !== before)) celebrate.add(id);
      else if (!result.restart) {
        notes.set(id, { tone: 'warn', text: t('drivers.instaladorFechouMasVersao') });
        const dl = downloads.get(id);
        if (dl?.phase === 'installed') downloads.set(id, { ...dl, phase: 'ready' });
      }
      render();
    } else if (result?.restore && result.restore.ok === false) {
      versionAtRequest.delete(id);
      notes.set(id, { tone: 'warn', text: result.note || t('drivers.pontoRestauracaoNaoFoi'), retry: true });
      updateCard(id);
    } else {
      versionAtRequest.delete(id);
      notes.set(id, { tone: result?.declined || result?.nothing || result?.voltou ? 'warn' : 'bad', text: result?.note || t('drivers.instaladorFechouSemTerminar'), window: result?.hung === true, restart: result?.restart === true });
      if (result?.voltou) { await load(true); render(); } else updateCard(id);
    }
  }

  /** Atualizar tudo: o passo a passo é do NexoDrivers.runBulk; aqui só as ações da tela e o resumo honesto no fim. */
  async function runBulk() {
    const ids = D.updatePlan(ctx.model);
    if (!ids.length || ctx.bulk) return;
    ctx.bulk = { ids, index: 0, current: null, phase: 'download', done: [], failed: [], stop: false };
    const before = new Map(ids.map((id) => [id, versionNow(id)]));
    const already = new Set();
    render();
    const out = await D.runBulk({
      ids, restoreOn: ctx.restoreOn,
      phaseOf: (id) => downloads.get(id)?.phase,
      start: async (id) => { const item = await bridge.downloadDriver(id); if (item?.id) { downloads.set(item.id, { ...downloads.get(item.id), ...item }); updateCard(item.id); } },
      cancel: async (id) => { await bridge.cancelDriverDownload(id); },
      install: async (id, options) => {
        const result = await bridge.installDriver(id, { ...options, key: true, window: !ctx.silentOn });
        if (result?.restore?.created && result.restore.at) { ctx.restoreAt = result.restore.at; store.set(RESTORE_AT_KEY, ctx.restoreAt); }
        if (result?.ok && result.restart) notes.set(id, { tone: 'warn', restart: true, text: t('drivers.reiniciePcTerminarInstalacao') });
        else if (result?.ok && result.windowed && result.note) notes.set(id, { tone: 'info', text: result.note });
        else if (!result?.ok && result?.note) notes.set(id, { tone: 'warn', text: result.note, window: result.hung === true });
        if (result?.nothing) already.add(id);
        if (result?.ok) ctx.bulk.done.push(id); else if (!result?.canceled) ctx.bulk.failed.push(id);
        return result;
      },
      sleep, stopped: () => Boolean(ctx.bulk?.stop),
      onStep: ({ index, id, phase }) => { Object.assign(ctx.bulk, { index, current: id, phase }); ctx.renderDoca(); }
    }).catch(() => ({ done: ctx.bulk.done, failed: ctx.bulk.failed, stopped: true }));
    ctx.bulk = null;
    await load(true);
    // Instalador cancelado também sai com código 0: só conta o que mudou de verdade na leitura nova.
    const items = new Map(itens().map((i) => [i.id, i]));
    const changed = (id) => { const v = items.get(id)?.installed?.version || null; return Boolean(v) && v !== before.get(id); };
    const really = out.done.filter((id) => notes.get(id)?.restart || D.installOutcome(items.get(id)?.state) === 'updated' || changed(id));
    for (const id of out.done.filter((x) => !really.includes(x))) notes.set(id, { tone: 'warn', text: t('drivers.instaladorFechouMasVersao') });
    render();
    const why = out.declined ? t('drivers.voceRecusouPermissaoAdministrador') : out.stopped ? t('drivers.pareiAntesFim') : '';
    // "Já estava instalado" não é falha: conta à parte.
    const had = already.size ? tp('drivers.jaEstavam', already.size) : '';
    const rest = ids.length - really.length - already.size;
    showToast((rest === 0 ? [tp('drivers.prontoAtualizados', really.length), had] : [t('drivers.atualizeiDe', { really: really.length, ids: ids.length }), had, why, t('drivers.outrosComAviso')]).filter(Boolean).join(' '));
  }
  Object.assign(ctx, { afterInstall, irPara, load, render, runBulk });
};
