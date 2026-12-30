/*
 * Eventos e atualização da página: parte de src/view-drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/eventos'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const {
    D, RESTORE_KEY, SILENT_KEY, abrir, afterInstall, bridge, comChave, daPagina, downloads, fechar, filter, itemDe, load,
    loadBackups, logos, notes, remember, render, restoreLine, runBulk, silentConsent, store, updateCard
  } = ctx;
  const ocupado = () => Boolean(ctx.bulk || ctx.backupBusy);
  const erroOu = (error, chave) => error?.message || t(chave);

  /** Um clique (e um "sim"): o driver que estava antes volta, e a versão nova deixa de ser oferecida como atualização. */
  async function voltarDriver(id) {
    const item = itemDe(id);
    if (!item?.anterior || ocupado()) return;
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
  /** Um clique: baixa e instala sozinho quando o arquivo fica pronto (o resultado chega por onDriverAutoInstalled). */
  async function baixar(id, botao) {
    botao.disabled = true;
    if (!(await silentConsent()) || !(await comChave([id]))) { botao.disabled = false; return; }
    notes.delete(id);
    remember(id);
    try {
      const item = await bridge.downloadDriver(id, { install: true, key: true, restorePoint: ctx.restoreOn, window: !ctx.silentOn });
      if (item?.id) { downloads.set(item.id, { ...downloads.get(item.id), ...item }); updateCard(item.id); }
      else if (item?.note) showToast(item.note);
    } catch (error) { showToast(erroOu(error, 'drivers.naoConseguiComecarDownload')); botao.disabled = false; }
  }
  async function instalarPronto(id, botao) {
    const withPoint = ctx.restoreOn && botao.dataset.noRestore !== '1';
    const withWindow = !ctx.silentOn || botao.dataset.window === '1';
    botao.disabled = true; // clique duplo não manda dois pedidos
    if ((!withWindow && !(await silentConsent())) || !(await comChave([id]))) { botao.disabled = false; return; }
    notes.delete(id);
    remember(id);
    let result = null;
    try { result = await bridge.installDriver(id, { key: true, restorePoint: withPoint, window: withWindow }); } catch (error) { result = { ok: false, note: erroOu(error, 'drivers.naoConseguiAbrirInstalador') }; }
    await afterInstall(id, result);
  }
  async function atualizarTudo() {
    const ids = D.updatePlan(ctx.model);
    if (!ids.length || ocupado() || !(await silentConsent()) || !(await comChave(ids))) return;
    const corpo = [t('drivers.nexoBaixaTudoSite'), ctx.restoreOn ? t('drivers.antesPrimeiroCriaPonto') : '', t(ctx.silentOn ? 'drivers.tudoSemJanelasPode' : 'drivers.cadaInstaladorAbreFrente')].filter(Boolean).join(' ');
    const ok = await Nexo.confirm({ title: tp('drivers.atualizarItens', ids.length), body: corpo, items: D.bulkNames(ctx.model, ids, 8), confirmLabel: t('drivers.atualizarTudo') });
    if (ok) runBulk().catch(() => { ctx.bulk = null; render(); });
  }
  /** Parar no meio de "Atualizar tudo": o que está instalando termina; o que só esperava a vez (ou o jogo fechar) sai da fila. */
  function pararLote() {
    if (!ctx.bulk) return;
    ctx.bulk.stop = true;
    const atual = downloads.get(ctx.bulk.current);
    if (atual?.phase === 'install-queued') void tentar(() => bridge.cancelDriverDownload(atual.id));
    ctx.renderDoca();
  }
  /** O Windows olha de novo todas as peças ligadas, e a lista é lida outra vez para dizer se esta voltou. */
  async function procurarDeNovo(id) {
    if (ocupado()) return;
    ctx.backupBusy = 'procurar';
    ctx.renderInspetor();
    let r = null;
    try { r = await bridge.driversProcurar(); } catch { /* sem resposta conta como falha */ }
    ctx.backupBusy = '';
    if (r?.ok) await load(true); else ctx.renderInspetor();
    const continua = itemDe(id)?.final === 'rescue_needed' ? 'continua' : 'voltou';
    showToast(t(`drivers.procurar.${r?.ok ? continua : r?.motivo || 'falhou'}`));
  }
  const reiniciar = () => {
    const nomes = [...ctx.esperando()].map((id) => itemDe(id)?.name).filter(Boolean);
    return Nexo.reiniciarPC({ titulo: t('drivers.docaReinicie'), texto: nomes.length ? t('drivers.docaEsperamNomes', { nomes: window.NexoI18n.fmtList(nomes) }) : '' });
  };
  async function fazerBackup() {
    if (ocupado()) return;
    ctx.backupBusy = 'backup';
    render();
    let r = null;
    try { r = await bridge.backupDrivers(); } catch (error) { r = { ok: false, note: error?.message }; }
    ctx.backupBusy = '';
    showToast(r?.ok ? [tp('drivers.backupFeitoN', r.count), r.note, t('drivers.useAbrirPasta')].filter(Boolean).join(' ') : r?.note || t('drivers.backupNaoTerminou'));
    await loadBackups();
    render();
  }
  async function restaurarBackup(name) {
    if (ocupado()) return;
    const chosen = (ctx.backups || []).find((x) => x.name === name);
    const quando = chosen ? window.NexoI18n.fmtDate(chosen.at, { dateStyle: 'short', timeStyle: 'short' }) : name;
    if (!(await Nexo.confirm({ title: t('drivers.restaurarDriversDesteBackup'), body: t('drivers.restaurarBackupCorpo', { quando }), confirmLabel: t('recursos.restaurar') }))) return;
    ctx.backupBusy = 'restore';
    render();
    let r = null;
    try { r = await bridge.restoreDriverBackup(name); } catch (error) { r = { ok: false, note: error?.message }; }
    ctx.backupBusy = '';
    showToast(r?.ok ? t(r.restart ? 'drivers.driversRestauradosReiniciePc' : 'drivers.driversRestaurados') : r?.note || t('drivers.restauracaoNaoTerminou'));
    if (r?.nothing) await loadBackups(); else await load(true);
  }
  async function apagarAnteriores() {
    if (ocupado() || !(await Nexo.confirm({ title: t('drivers.apagarAnterioresTitulo'), body: t('drivers.apagarAnterioresCorpo'), confirmLabel: t('drivers.apagarAnteriores') }))) return;
    try { const r = await bridge.forgetPreviousDrivers(); showToast(t('drivers.anterioresApagados', { espaco: window.NexoI18n.fmtBytes(r?.bytes || 0) })); } catch (error) { showToast(erroOu(error, 'drivers.restauracaoNaoTerminou')); }
    await load(true);
  }
  async function copiar(texto, botao) {
    const dito = botao.hasAttribute('data-comando') ? 'drivers.comandoCopiado' : 'drivers.codigoCopiado';
    try { await window.nexoDesktop.copyText(texto); showToast(t(dito)); } catch { showToast(t('drivers.naoConseguiCopiar')); }
  }
  /** Game Ready ou Studio: é a mesma chave dos Ajustes, e a lista é conferida de novo com a escolha. */
  function escolherNvidia(qual) {
    const chave = document.getElementById('set-nvidia-studio');
    if (!chave || chave.checked === (qual === 'studio')) return;
    chave.addEventListener('nexo:guardado', () => { load(true); }, { once: true });
    chave.click();
    ctx.renderInspetor();
  }
  const tentar = async (acao, chave) => { try { await acao(); } catch (error) { if (chave) showToast(erroOu(error, chave)); } };

  /** Cada botão da página pelo atributo dele: (valor do atributo, o botão). */
  const CLIQUES = {
    'data-driver-download': baixar,
    'data-driver-continue': async (id, botao) => { botao.disabled = true; try { await bridge.continueDriverDownload(id); } catch { botao.disabled = false; } },
    'data-driver-cancel': (id) => tentar(() => bridge.cancelDriverDownload(id)),
    'data-driver-folder': (id) => tentar(() => bridge.showDriverFile(id), 'drivers.naoConseguiAbrirPasta'),
    'data-driver-install': instalarPronto,
    'data-driver-volta': voltarDriver,
    'data-driver-url': (url) => tentar(() => bridge.openVendorPage(url), 'drivers.naoConseguiAbrirSite'),
    'data-driver-copy': copiar,
    'data-driver-bulk': atualizarTudo,
    'data-driver-bulk-stop': pararLote,
    'data-driver-procurar': procurarDeNovo,
    'data-driver-backup': fazerBackup,
    'data-driver-backup-open': (name) => tentar(() => bridge.openDriverBackup(name), 'drivers.naoConseguiAbrirPasta'),
    'data-driver-backup-restore': restaurarBackup,
    'data-driver-esquecer': apagarAnteriores,
    'data-driver-segmento': (id) => { filter.segmento = id; render(); document.querySelector(`[data-driver-segmento="${CSS.escape(id)}"]`)?.focus(); },
    'data-driver-abrir': (id) => { if (ctx.escolhido === id && ctx.painelLargo()) fechar(); else abrir(id, { foco: true }); },
    'data-driver-meupc': () => abrir(null, { foco: true }),
    'data-driver-fechar': fechar,
    'data-driver-studio': escolherNvidia,
    'data-driver-depois': () => ctx.deixarParaDepois(),
    'data-driver-reiniciar': reiniciar
  };
  const SELETOR = Object.keys(CLIQUES).map((atributo) => `[${atributo}]`).join(',');
  document.addEventListener('click', (event) => {
    const alvo = event.target.closest?.(SELETOR);
    if (alvo && daPagina(alvo)) {
      if (alvo.disabled) return;
      const atributo = Object.keys(CLIQUES).find((a) => alvo.hasAttribute(a));
      void CLIQUES[atributo](alvo.getAttribute(atributo), alvo);
      return;
    }
    // Janela estreita: clicar fora do painel fecha, como em qualquer gaveta.
    const painel = document.getElementById('drivers-inspetor');
    if (painel?.dataset.aberto === 'true' && !ctx.painelLargo() && event.target.closest?.('.drivers-view') && !event.target.closest('#drivers-inspetor, .driver')) fechar();
  });
  document.addEventListener('keydown', (event) => {
    const painel = document.getElementById('drivers-inspetor');
    if (event.key === 'Escape' && !event.defaultPrevented && painel?.dataset.aberto === 'true' && painel.closest('.view.active') && !document.querySelector('.modal-root:not(:empty), .palette:not([hidden])')) fechar();
  });
  document.addEventListener('change', (event) => {
    const { id, checked } = event.target || {};
    if (id !== 'drivers-silent' && id !== 'drivers-restore') return;
    const label = event.target.closest('.drivers-restore');
    label?.classList.toggle('on', checked);
    const small = label?.querySelector('small');
    if (id === 'drivers-silent') { ctx.silentOn = checked; store.set(SILENT_KEY, checked ? '1' : '0'); }
    else { ctx.restoreOn = checked; store.set(RESTORE_KEY, checked ? '1' : '0'); }
    if (small) small.textContent = id === 'drivers-restore' ? restoreLine() : t(checked ? 'drivers.aceitaLicencaFabricanteRecusa' : 'drivers.cadaInstaladorAbreJanela');
  });
  // Os detalhes técnicos abertos continuam abertos quando o painel é redesenhado ou outra peça é escolhida.
  document.getElementById('drivers-inspetor')?.addEventListener('toggle', (event) => { if (event.target.matches?.('.di-tecnico')) ctx.tecnicoAberto = event.target.open; }, true);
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
  let searchTimer = null;
  document.getElementById('drivers-search')?.addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { filter.query = String(event.target.value || '').slice(0, 80); if (ctx.model) ctx.renderLista(); }, 120);
  });
  // A bolinha da barra lateral: uma leitura quieta um minuto depois de abrir o app (com cache, sem pressa).
  // Não roda durante uma sessão gravada (medição de jogo): tenta de novo a cada 5 minutos.
  const quietScan = () => { if (ctx.model || ctx.loading) return; if (Nexo.recording?.()) { setTimeout(quietScan, 5 * 60000); return; } load(false); };
  setTimeout(quietScan, 60000);
  /** Abre a página de Drivers na primeira peça de um grupo (os botões de correção da análise usam). */
  Nexo.openDrivers = (groupId = null) => { ctx.focus = groupId; Nexo.go('drivers'); if (ctx.model) render(); };
  /** Ctrl+K: a busca de drivers, a peça pelo nome e "Atualizar tudo". */
  const noDrivers = (acao) => () => { Nexo.go('drivers'); acao(); };
  Nexo.commands.push(
    { get label() { return t('drivers.buscarNosDrivers'); }, get hint() { return t('drivers.drivers'); }, run: noDrivers(() => document.getElementById('drivers-search')?.focus()) },
    { get label() { return t('drivers.conferirDrivers'); }, get hint() { return t('drivers.drivers'); }, run: noDrivers(() => load(true)) }
  );
};
