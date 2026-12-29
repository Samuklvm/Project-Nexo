/* Diário de alterações (página Atividade), detalhes de cada operação (catálogo) e reversão. */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const { fmtDate, fmtNumber } = window.NexoI18n;
  const STATUS = { get applied() { return t('activity.status.applied'); }, get reverted() { return t('activity.status.reverted'); }, get failed() { return t('activity.status.failed'); } };
  const when = (at) => fmtDate(at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const falhou = (error) => (error.message ? t('activity.falhaReverter', { erro: error.message }) : t('activity.falhaReverterSemDetalhe'));

  /** O que cada tela devolve por conta própria. */
  const DAS_TELAS = { silencio: () => Nexo.silencio.desfazer(), microfone: (entry) => Nexo.somDoPc.desfazer(entry), 'tela-hz': (entry) => Nexo.telaDoPc.desfazer(entry), 'lab-linux': (entry) => Nexo.labLinux.desfazer(entry), 'rede-linux': (entry) => Nexo.redeLinux.desfazer(entry) };

  function summaryOf(entry) {
    if (entry.actionId === 'power-plan-switch') return `${entry.before?.name || '?'} → ${entry.after?.name || '?'}`;
    if (entry.actionId === 'lab-session' || entry.actionId === 'perf-log-users') return entry.detail || '';
    if (Number.isFinite(entry.after?.removedCount)) return plural('activity.itens', entry.after.removedCount, { bytesFreed: formatBytes(entry.after.bytesFreed || 0) });
    return entry.detail || '';
  }

  function measureLine(measure) {
    if (!measure) return '';
    const label = { single: t('activity.nucleo'), multi: t('activity.variosNucleos') };
    return ['single', 'multi'].filter((key) => measure[key]).map((key) => {
      const result = measure[key];
      return result.verdict === 'sem-diferenca' ? t('activity.dentroRuidoRuido', { key: label[key], deltaPct: pctComSinal(result.deltaPct), noisePct: fmtNumber(result.noisePct, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
        : t('activity.confianca', { key: label[key], deltaPct: pctComSinal(result.deltaPct), confidence: textoConfianca(result.confidence) });
    }).join(' · ');
  }

  /** Desenha o Diário de alterações (as 30 mais recentes) com os botões de reverter e de detalhes. */
  function renderJournal() {
    const list = document.getElementById('journal-list');
    if (!list) return;
    const entries = Nexo.journal.list(30);
    document.getElementById('journal-empty').hidden = entries.length > 0;
    list.innerHTML = entries.map((entry) => {
      const info = NexoCatalog.get(entry.actionId);
      const canRevert = entry.status === 'applied' && entry.reversible === true;
      const measured = measureLine(entry.measure);
      const reverted = entry.revertedAt ? ` · ${t('activity.revertida', { revertedAt: when(entry.revertedAt) })}` : '';
      const measureRow = measured ? `<div class="j-measure">${t('activity.medicao')} ${escapeHtml(measured)}</div>` : '';
      const noteRow = entry.revertNote && entry.status !== 'reverted' ? `<div class="j-meta">${escapeHtml(entry.revertNote)}</div>` : '';
      const revertButton = canRevert ? `<button class="btn sm" type="button" data-revert="${escapeHtml(entry.id)}">${t('activity.reverter')}</button>` : '';
      const infoButton = info ? `<button class="btn sm ghost" type="button" data-op="${escapeHtml(entry.actionId)}">${t('activity.detalhesOperacao')}</button>` : '';
      return `<li class="j-item" data-id="${escapeHtml(entry.id)}" data-status="${escapeHtml(entry.status)}">
        <div class="j-head"><strong>${escapeHtml(entry.title)}</strong>
          <span class="chip risk-${escapeHtml(entry.risk)}">${escapeHtml(NexoCatalog.RISK_LABEL[entry.risk] || entry.risk)}</span>
          <span class="chip status-${escapeHtml(entry.status)}">${escapeHtml(STATUS[entry.status] || entry.status)}</span>${entry.riskSession ? `<span class="chip risk-alto">${t('activity.sessaoRisco')}</span>` : ''}</div>
        <div class="j-meta">${when(entry.at)} · ${escapeHtml(summaryOf(entry))}${reverted}</div>
        ${measureRow}
        ${noteRow}
        <div class="j-actions">${revertButton}${infoButton}</div>
      </li>`;
    }).join('');
  }

  /** Painel com tudo o que o catálogo sabe sobre uma operação (o que altera, risco, reversão, fonte, validação). */
  Nexo.showOperation = function showOperation(id) {
    const entry = NexoCatalog.get(id);
    if (!entry) { showToast(t('activity.naoHaDetalhesOperacao')); return; }
    const admin = entry.exigeAdmin === true ? t('activity.exigeAdministrador') : entry.exigeAdmin === false ? t('activity.naoExigeAdministrador') : t('activity.administradorValidarMaquinaReal');
    const rows = [
      [t('activity.altera'), entry.oQueAltera], [t('activity.podeAjudar'), entry.porQuePodeAjudar], [t('activity.quandoPodeNaoAjudar'), entry.quandoNaoAjuda],
      [t('activity.podeMudar'), entry.oQuePodeMudar], [t('activity.comoFeito'), entry.mecanismo], [t('activity.comoReverter'), entry.reversao], [t('activity.comoMedimos'), entry.medicao],
      [t('activity.compatibilidade'), `${entry.compat.windows}. ${entry.compat.hardware}.`], [t('activity.estadoValidacao'), entry.estado]
    ];
    const sourceItem = (source) => {
      const title = source.url ? `<button class="link" type="button" data-doc="${escapeHtml(source.url)}">${escapeHtml(source.titulo)}</button>` : escapeHtml(source.titulo);
      return `<li>${title} <span class="chip">${escapeHtml(t(`catalogo.evidencia.${source.evidencia}`))}</span></li>`;
    };
    const sources = entry.fontes.map(sourceItem).join('');
    const rowItem = ([name, text]) => `<div><dt>${name}</dt><dd>${escapeHtml(text)}</dd></div>`;
    const dialog = Nexo.dialog({
      title: entry.titulo, wide: true,
      html: `<div class="chips-row"><span class="chip risk-${entry.risco}">${NexoCatalog.RISK_LABEL[entry.risco]}</span>
        <span class="chip">${entry.reversivel === true ? t('activity.reversivel') : entry.reversivel === 'parcial' ? t('activity.reversaoParcial') : t('activity.naoReversivel')}</span>
        <span class="chip">${entry.persistente ? t('activity.persistente') : t('activity.temporaria')}</span><span class="chip">${entry.exigeReinicio ? t('activity.exigeReiniciar') : t('activity.semReinicio')}</span><span class="chip">${admin}</span></div>
        <dl class="op">${rows.map(rowItem).join('')}<div><dt>${t('activity.fontes')}</dt><dd><ul class="sources">${sources}</ul></dd></div></dl>`,
      actions: [{ id: 'close', label: t('activity.fechar'), tone: 'primary' }]
    });
    document.querySelector('.dialog-body').addEventListener('click', (event) => {
      const button = event.target.closest('[data-doc]');
      if (button) desktopBridge?.openDoc?.(button.dataset.doc);
    });
    return dialog;
  };

  /** Reverte uma alteração do diário, avisando se o estado atual mudou desde que o Nexo alterou. */
  Nexo.revertJournal = async function revertJournal(id) {
    const entry = Nexo.journal.get(id);
    if (!entry) return false;
    if (entry.actionId === 'perf-log-users') {
      const access = await desktopBridge.getFpsAccess().catch(() => null);
      const check = Nexo.journal.canRevert(entry, access ? { member: access.member } : null);
      if (!check.ok) { showToast(check.reason); return false; }
      const done = await Nexo.revokeFpsAccess();
      if (done) { Nexo.journal.markReverted(id, t('activity.usuarioRemovidoGrupo')); Nexo.emit('journal'); }
      return done;
    }
    if (/^net-/.test(entry.actionId) && Nexo.revertNetwork) {
      const check = Nexo.journal.canRevert(entry, null);
      if (!check.ok) { showToast(check.reason); return false; }
      try { return await Nexo.revertNetwork(entry); }
      catch (error) {
        Nexo.journal.update(id, { revertNote: falhou(error) });
        showToast(error.message || t('activity.naoFoiPossivelReverter'));
        Nexo.emit('journal');
        return false;
      }
    }
    if (Object.hasOwn(DAS_TELAS, entry.actionId)) {
      const check = Nexo.journal.canRevert(entry, null);
      if (!check.ok) { showToast(check.reason); return false; }
      try {
        if (!await DAS_TELAS[entry.actionId](entry)) return false;
        Nexo.journal.markReverted(id, t('activity.valorAnteriorVolta'));
        showToast(t('activity.voltou', { title: entry.title }));
        Nexo.emit('journal');
        return true;
      } catch (error) {
        Nexo.journal.update(id, { revertNote: falhou(error) });
        showToast(error.message || t('activity.naoFoiPossivelReverter'));
        Nexo.emit('journal');
        return false;
      }
    }
    if (entry.actionId === 'opt-irq') {
      const check = Nexo.journal.canRevert(entry, null);
      if (!check.ok) { showToast(check.reason); return false; }
      try {
        const answer = await desktopBridge.revertOptimization({ runId: entry.before.runId, ids: [entry.before.recordId] });
        if (answer.failed) throw new Error(t('activity.placaNaoVoltou'));
        Nexo.journal.markReverted(id, t('activity.valorAnteriorVolta'));
        showToast(t('activity.voltouAoReiniciar', { title: entry.title }));
        Nexo.emit('journal');
        return true;
      } catch (error) {
        Nexo.journal.update(id, { revertNote: falhou(error) });
        showToast(error.message || t('activity.naoFoiPossivelReverter'));
        Nexo.emit('journal');
        return false;
      }
    }
    if (entry.actionId === 'opt-run') {
      const check = Nexo.journal.canRevert(entry, null);
      if (!check.ok) { showToast(check.reason); return false; }
      if (!await Nexo.confirm({ title: t('activity.reverterOtimizacao'), body: t('activity.tudoEssaOtimizacaoMudou'), confirmLabel: t('activity.reverter'), tone: 'danger' })) return false;
      try {
        const answer = await desktopBridge.revertOptimization({ runId: entry.before.runId });
        if (!answer.remaining) {
          Nexo.journal.markReverted(id, plural('activity.ajustesDeVolta', answer.reverted));
          Nexo.journal.placasVoltaram(entry.before.runId, null, t('activity.valorAnteriorVolta'));
        } else Nexo.journal.update(id, { revertNote: t(answer.declined ? 'activity.voltaramSemPermissao' : 'activity.voltaramParte', { reverted: answer.reverted, remaining: answer.remaining }) });
        showToast(answer.remaining ? t('activity.parteOtimizacaoNaoVoltou') : t('activity.otimizacaoRevertidaTudoVoltou'));
        Nexo.emit('journal');
        return !answer.remaining;
      } catch (error) {
        Nexo.journal.update(id, { revertNote: falhou(error) });
        showToast(error.message || t('activity.naoFoiPossivelReverter'));
        Nexo.emit('journal');
        return false;
      }
    }
    if (entry.actionId === 'registry-tweak') {
      const scan = await desktopBridge.scanSystem().catch(() => null);
      const now = scan?.items?.find((item) => item.id === entry.before.id);
      const check = Nexo.journal.canRevert(entry, now ? { values: now.values } : null);
      if (!check.ok) { showToast(check.reason); return false; }
      if (check.conflict && !await Nexo.confirm({ title: t('activity.reverterMesmoAssim'), body: check.reason, confirmLabel: t('activity.reverter'), tone: 'danger' })) return false;
      try {
        await desktopBridge.applyTweaks([{ id: entry.before.id, values: entry.before.values, revert: true }]);
        Nexo.journal.markReverted(id, t('activity.valorAnteriorVolta'));
        showToast(t(entry.after?.reboot === 'reiniciar' ? 'activity.voltouAoReiniciar' : 'activity.voltou', { title: entry.title }));
        Nexo.emit('journal');
        Nexo.emit('scan-changed');
        return true;
      } catch (error) {
        Nexo.journal.update(id, { revertNote: falhou(error) });
        showToast(error.message || t('activity.naoFoiPossivelReverter'));
        Nexo.emit('journal');
        return false;
      }
    }
    await Nexo.loadPower?.();
    const active = Nexo.state.power?.active;
    const check = Nexo.journal.canRevert(entry, { activeGuid: active?.guid, activeName: active?.name });
    if (!check.ok) { showToast(check.reason); return false; }
    if (check.conflict) {
      const confirmed = await Nexo.confirm({ title: t('activity.reverterMesmoAssim'), body: check.reason, confirmLabel: t('activity.reverter'), tone: 'danger' });
      if (!confirmed) return false;
    }
    try {
      const result = await desktopBridge.setPowerPlan(entry.before.guid);
      Nexo.state.power = { plans: result.plans, active: result.plans.find((plan) => plan.active) || null };
      Nexo.journal.markReverted(id, t('activity.revertidaSucesso'));
      showToast(t('activity.planoEnergiaVoltou', { name: entry.before.name }));
      Nexo.emit('journal');
      Nexo.emit('power');
      return true;
    } catch (error) {
      Nexo.journal.update(id, { revertNote: falhou(error) });
      showToast(error.message || t('activity.naoFoiPossivelReverter'));
      Nexo.emit('journal');
      return false;
    }
  };

  document.getElementById('journal-list')?.addEventListener('click', (event) => {
    const revert = event.target.closest('[data-revert]');
    if (revert) Nexo.revertJournal(revert.dataset.revert);
    const operation = event.target.closest('[data-op]');
    if (operation) Nexo.showOperation(operation.dataset.op);
  });
  document.addEventListener('click', (event) => {
    const info = event.target.closest('.info[data-op]');
    if (info) Nexo.showOperation(info.dataset.op);
  });
  /** A linha das cópias de antes de mudar: quantas há e de quando é a última. */
  async function renderCopies() {
    const status = document.getElementById('copies-status');
    if (!status || !desktopBridge?.listCopies) return;
    const copies = await desktopBridge.listCopies().catch(() => []);
    status.textContent = copies.length
      ? NexoI18n.t('activity.copiesLast', { when: window.NexoI18n.fmtDate(copies[0].at, { dateStyle: 'short', timeStyle: 'short' }), count: copies.length })
      : NexoI18n.t('activity.copiesNone');
  }
  document.getElementById('copies-open')?.addEventListener('click', async () => {
    const answer = await desktopBridge.openCopiesFolder().catch(() => null);
    if (!answer?.ok) showToast(NexoI18n.t('activity.copiesFailed'));
  });
  const render = () => { renderJournal(); void renderCopies(); };
  Nexo.on('journal', render);
  document.addEventListener('nexo:locale-changed', renderCopies);
  Nexo.on('view', (view) => { if (view === 'activity') render(); });
  renderJournal();
})();
