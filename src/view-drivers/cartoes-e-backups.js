/*
 * Cartões, cópias de segurança e instalação em lote: parte de src/view-drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/cartoes-e-backups'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const {
    COMPONENTS, D, HISTORY_KEY, RESTORE_AT_KEY, bridge, celebrate, downloads, filter, group, groupsBox, heroBox,
    ico, logos, notes, pick, renderBar, renderSky, restoreLine, restoreSwitch, silentSwitch, sleep, store, tile,
    timeText, toolsRow, updateCard, versionAtRequest, versionNow
  } = ctx;
  /** A chave do topo: ponto de restauração antes de instalar (vale para todos os drivers). */
  function restoreToggle() {
    return `<div class="drivers-switches">${restoreSwitch()}${silentSwitch()}</div>`;
  }

  function renderHero() {
    const box = heroBox();
    if (!box) return;
    if (ctx.loading && !ctx.model) { box.innerHTML = '<h3 class="drivers-headline">' + t('drivers.lendoDrivers') + '</h3><p class="drivers-sub">' + t('drivers.nexoPerguntaWindowsInstalado') + '</p>'; return; }
    if (ctx.failed && !ctx.model) { box.innerHTML = '<h3 class="drivers-headline">' + t('drivers.naoConseguiLerDrivers') + '</h3><p class="drivers-sub">' + t('drivers.windowsNaoRespondeuTempo') + '</p>'; return; }
    if (!ctx.model) return;
    const s = ctx.model.summary;
    // Dourado quando há algo a fazer (os itens com erro já ficam marcados na lista); verde com tudo em dia.
    const tone = s.missing || s.update || s.old ? 'warn' : 'good';
    if (ctx.model.linux) {
      const firmware = t(ctx.model.online ? 'drivers.firmwareConferido' : 'drivers.firmwareSemConferir');
      box.innerHTML = `<div class="drivers-status"><h3 class="drivers-headline" data-tone="${tone}">${escapeHtml(D.headline(s))}</h3><p class="drivers-sub">${escapeHtml(t('drivers.conferido', { at: timeText(ctx.model.at), online: firmware }))}</p><p class="drivers-rule">${t('drivers.linuxDriversVemSistema')}. ${t('drivers.atualizePeloGerenciadorPacotes')}</p></div>`;
      return;
    }
    const support = ctx.model.support;
    const fromOem = ctx.model.oem && !ctx.model.oem.error && !ctx.model.oem.disabled && D.OEM_NAME[ctx.model.oem.oem] && ctx.model.oem.packages;
    const online = ctx.model.online ? (fromOem ? t('drivers.versoesNvidiaNetOem', { oem: D.OEM_NAME[ctx.model.oem.oem] }) : t('drivers.versoesNvidiaNet')) : t('drivers.semAcessoAosSites');
    const line = D.oemLine(ctx.model.oem, Date.now());
    const oemBox = line ? `<p class="drivers-oem" data-tone="${ctx.model.oem.error ? 'warn' : 'good'}">${tile(ctx.model.oem.oem, 'i-board', 'do-logo')}<span>${escapeHtml(line)}</span></p>` : '';
    const wu = D.windowsUpdateLine(ctx.model.windowsUpdate, Date.now());
    const wuBox = wu ? `<p class="drivers-oem" data-tone="${ctx.model.windowsUpdate.erro ? 'warn' : 'good'}">${tile('microsoft', 'i-win', 'do-logo')}<span>${escapeHtml(wu)}</span></p>` : '';
    const bios = ctx.model.oem?.bios?.newer ? `<div class="drivers-bios"><span class="db-ico">${ico('i-alert')}</span><div><strong>${t('drivers.biosDisponivel', { version: escapeHtml(ctx.model.oem.bios.version) })}</strong><span>${[ctx.model.oem.bios.installed ? t('drivers.biosVoceTem', { installed: escapeHtml(ctx.model.oem.bios.installed) }) : '', support?.kind === 'notebook' ? t('drivers.biosNaoEntraNotebook') : t('drivers.biosNaoEntra')].filter(Boolean).join(' ')}</span></div></div>` : '';
    const supportBox = support ? `<div class="drivers-support">${support.brand ? tile(support.brand, 'i-board', 'ds-logo') : ''}<span class="ds-label">${support.kind === 'notebook' ? t('drivers.notebook') : support.kind === 'computador' ? t('drivers.computador') : t('drivers.placaMae')}</span><strong>${escapeHtml(`${support.maker}${support.model ? ` ${support.model}` : ''}`)}</strong><span class="ds-hint">${t('drivers.chipsetAudioRedeFeitos')}</span>${bios}<div class="ds-actions"><button class="btn sm" type="button" data-driver-url="${escapeHtml(support.url)}">${escapeHtml(t('drivers.paginaSuporteDe', { marca: support.maker }))}</button>${support.model ? `<button class="btn sm ghost" type="button" data-driver-copy="${escapeHtml(support.model)}">${t('drivers.copiarModelo')}</button>` : ''}</div></div>` : '';
    box.innerHTML = `<div class="drivers-status"><h3 class="drivers-headline" data-tone="${tone}">${escapeHtml(D.headline(s))}</h3><p class="drivers-sub">${escapeHtml(t('drivers.conferido', { at: timeText(ctx.model.at), online }))}</p>${oemBox}${wuBox}${support ? '' : bios}<p class="drivers-rule">${t('drivers.deOndeVem')}</p>${restoreToggle()}${toolsRow()}</div>${supportBox}`;
  }
  async function loadBackups() {
    try { ctx.backups = await bridge.driverBackups(); } catch { ctx.backups = []; }
    renderHero();
  }
  function render() {
    renderHero();
    const box = groupsBox();
    if (!box) return;
    if (!ctx.model) {
      box.innerHTML = ctx.loading ? `<section class="drivers-group loading" aria-hidden="true">${'<div class="driver skeleton-row"><span class="skeleton"></span><span class="skeleton short"></span></div>'.repeat(4)}</section>` : '';
      return;
    }
    renderBar();
    renderSky();
    const view = D.filterModel(ctx.model, filter);
    box.innerHTML = view.groups.length ? view.groups.map(group).join('') : `<section class="drivers-group drivers-empty"><strong>${filter.query ? t('drivers.nadaEsseNome') : t('drivers.nadaPedindoAtencao')}</strong><span>${filter.query ? t('drivers.tenteOutroNome') : t('drivers.tudoEmDiaDesligueFiltro')}</span></section>`;
    // Comemoração só com a página aberta (a leitura quieta do começo guarda para quando a pessoa abrir).
    const visible = box.closest('.view')?.classList.contains('active');
    if (celebrate.size && visible) setTimeout(() => { celebrate.clear(); box.querySelectorAll('.driver.celebrate').forEach((li) => li.classList.remove('celebrate')); }, 1700);
    if (ctx.focus) {
      const target = box.querySelector(`[data-group="${CSS.escape(ctx.focus)}"]`);
      ctx.focus = null;
      if (target) { target.closest('details')?.setAttribute('open', ''); target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); target.classList.add('flash'); setTimeout(() => target.classList.remove('flash'), 1800); }
    }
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
    }
  }
  /** O que fazer com o resultado de uma instalação (do clique em Instalar ou do "Baixar e instalar" automático). */
  async function afterInstall(id, result) {
    if (result?.restore?.created && result.restore.at) { ctx.restoreAt = result.restore.at; store.set(RESTORE_AT_KEY, ctx.restoreAt); const line = document.getElementById('drivers-restore-line'); if (line) line.textContent = restoreLine(); }
    if (result?.ok) {
      if (result.restart) notes.set(id, { tone: 'warn', restart: true, text: t('drivers.reiniciePcTerminarInstalacao') });
      else if (result.windowed && result.note) notes.set(id, { tone: 'info', text: result.note });
      const itemOf = () => ctx.model?.groups.flatMap((g) => g.items).find((x) => x.id === id);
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
    renderHero();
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
        if (result?.ok) ctx.bulk.done.push(id); else ctx.bulk.failed.push(id);
        return result;
      },
      sleep, stopped: () => Boolean(ctx.bulk?.stop),
      onStep: ({ index, id, phase }) => { Object.assign(ctx.bulk, { index, current: id, phase }); renderHero(); }
    }).catch(() => ({ done: ctx.bulk.done, failed: ctx.bulk.failed, stopped: true }));
    ctx.bulk = null;
    await load(true);
    // Instalador cancelado também sai com código 0: só conta o que mudou de verdade na leitura nova.
    const items = new Map((ctx.model?.groups || []).flatMap((g) => g.items).map((i) => [i.id, i]));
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
  Object.assign(ctx, { afterInstall, load, loadBackups, render, renderHero, runBulk });
};
