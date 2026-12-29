/* Teste com reinício: escolhe ajustes no Raio-X, mede o PC depois de reiniciar sem e com eles (ordem ABBA) e diz se houve ganho. */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const RT = window.NexoRebootTest;
  if (!bridge?.rebootStatus || !RT) return;
  const el = () => document.getElementById('reboot-test');
  const BOOT_MINUTES = 5.5; // reinício + espera do Windows sossegar + medição
  const VERDICT_TONE = { melhorou: 'risk-baixo', piorou: 'risk-alto', inconclusivo: 'risk-moderado' };
  const OVERALL = { ganho: [() => t('cortex.reboot.seloGanho'), 'risk-baixo'], perda: [() => t('cortex.reboot.seloPerda'), 'risk-alto'], misto: [() => t('cortex.reboot.seloMisto'), 'risk-moderado'], empate: [() => t('cortex.reboot.seloEmpate'), ''], inconclusivo: [() => t('cortex.reboot.seloInconclusivo'), 'risk-moderado'] };
  const CONFIG = { get A() { return t('cortex.reboot.semAjustesValoresAntes'); }, get B() { return t('cortex.reboot.ajustes'); } };
  const view = { status: null, progress: null, composing: null, options: { protocol: 'completo', goal: 'jogos', auto: false }, hidden: false, timer: null, rescanned: null };
  const dec = (value, digits = 1) => (Number.isFinite(value) ? numeroFixo(value, digits) : '--');
  const signed = (value) => (Number.isFinite(value) ? `${value > 0 ? '+' : ''}${dec(value)}%` : '--');
  const when = (at) => (Number.isFinite(at) ? window.NexoI18n.fmtDate(at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--');
  const metricValue = (metric, value) => {
    if (!Number.isFinite(value)) return '--';
    const number = dec(value, metric.unit === 'pts' || metric.unit === '' ? 0 : 1);
    return metric.unit && metric.unit !== 'pts' ? `${number} ${metric.unit}` : number;
  };
  /** Observação curta da tela (a do estado do teste), ou nada. */
  const noteLine = (note) => (note ? `<p class="notes-line">${escapeHtml(note)}</p>` : '');

  function segment(name, current, entries) {
    const button = ([value, label]) => `<button type="button" data-rt-${name}="${value}" aria-pressed="${value === current}">${escapeHtml(label)}</button>`;
    return `<div class="segmented sm" role="group">${entries.map(button).join('')}</div>`;
  }

  function timeline(state) {
    const bootItem = (config, index) => {
      const boot = state.boots[index];
      const now = index === state.step && state.status === 'running';
      let label = t('cortex.reboot.bootN', { n: index + 1 });
      if (boot) label = t('cortex.reboot.bootMedido', { n: index + 1 });
      else if (now) label = t('cortex.reboot.agora');
      return `<li class="${boot ? 'done' : now ? 'now' : ''}"><strong>${config}</strong><span>${label}</span></li>`;
    };
    return `<ol class="rt-boots">${state.order.map(bootItem).join('')}</ol>`;
  }

  function resultTable(result) {
    const rows = result.metrics.filter((item) => item.a.length || item.b.length);
    const row = (item) => {
      const metric = RT.METRIC.get(item.id);
      const [label, tone] = [NexoLab.verdictText(item.verdict), VERDICT_TONE[item.verdict] || ''];
      const note = metric.note ? `<small class="muted"> (${escapeHtml(metric.note)})</small>` : '';
      const noise = Number.isFinite(item.noisePct) ? `±${dec(item.noisePct)}%` : '--';
      return `<tr><td>${escapeHtml(item.label)}${note}</td><td>${metricValue(metric, item.medianA)}</td><td>${metricValue(metric, item.medianB)}</td><td>${signed(item.gainPct)}</td><td>${noise}</td><td><span class="chip ${tone}">${label}</span></td></tr>`;
    };
    return `<div class="table-scroll"><table class="exp rt-table"><thead><tr><th>${t('cortex.reboot.medida')}</th><th>${t('cortex.reboot.sem')}</th><th>${t('cortex.reboot.b')}</th><th>${t('cortex.reboot.diferenca')}</th><th>${t('cortex.reboot.variacaoEntreBoots')}</th><th>${t('cortex.reboot.veredito')}</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`;
  }

  function verdictCard(state, result, final) {
    const [selo, tone] = OVERALL[result.overall] || [() => String(result.overall), ''];
    const kept = state.kept === 'B' ? t('cortex.reboot.ajustesFicaramAplicadosEstao') : t('cortex.reboot.pcFicouValoresAntes');
    const linha = [plural('cortex.reboot.bootsSemECom', result.counts.A, { b: result.counts.B }), result.discarded ? plural('cortex.reboot.bootsPcOcupado', result.discarded) : '', final ? kept : ''].filter(Boolean).join(' · ');
    return `<div class="rt-verdict"><span class="chip ${tone}">${escapeHtml(selo())}</span><strong>${escapeHtml(RT.OVERALL_TEXT[result.overall] || '')}</strong>
      <span class="muted">${escapeHtml(t('cortex.reboot.ganhoComposto', { objetivo: RT.GOALS[state.goal]?.label || state.goal }))} <strong>${signed(result.composite)}</strong> · ${escapeHtml(linha)}</span></div>${resultTable(result)}`;
  }

  /** Tela de montar o teste com reinício: ajustes escolhidos, ordem, objetivo e o tempo estimado. */
  function composeHtml() {
    const list = view.composing;
    const { order } = RT.PROTOCOLS[view.options.protocol];
    const admin = list.some((change) => change.admin);
    const permissions = RT.permissionCount(order, admin);
    const changeItem = (change) => `<li><strong>${escapeHtml(change.label)}</strong><span class="muted">${escapeHtml(change.beforeLabel)} → ${escapeHtml(change.afterLabel)}</span></li>`;
    const permissionText = permissions ? plural('cortex.reboot.windowsVaiPedir', permissions) : '';
    return `<div class="rt-head"><div><span class="badge risk sm">${t('cortex.reboot.testeReinicio')}</span><h4>${plural('cortex.reboot.medirAjustesReiniciando', list.length)}</h4>
        <p class="muted">${t('cortex.reboot.comoFunciona', { ordem: order.join(', ') })}</p></div></div>
      <ul class="rt-changes">${list.map(changeItem).join('')}</ul>
      <div class="rt-options">
        <div class="lab-field"><span>${t('cortex.reboot.ordem')}</span>${segment('protocol', view.options.protocol, Object.entries(RT.PROTOCOLS).map(([id, item]) => [id, item.label.split(/[(（]/)[0].trim()]))}<small>${t('cortex.reboot.maisReiniciosSeparamMelhor', { label: escapeHtml(RT.PROTOCOLS[view.options.protocol].label) })}</small></div>
        <div class="lab-field"><span>${t('cortex.reboot.objetivo')}</span>${segment('goal', view.options.goal, Object.entries(RT.GOALS).map(([id, item]) => [id, item.label]))}</div>
        <label class="toggle-line"><input type="checkbox" id="rt-auto" ${view.options.auto ? 'checked' : ''} /> ${t('cortex.reboot.reiniciarSozinhoEntreMedicoes')}</label>
      </div>
      <p class="notes-line">${[t('cortex.reboot.tempoTotal', { minutos: Math.round(order.length * BOOT_MINUTES), order: order.length }), permissionText, t('cortex.reboot.salveTudo')].filter(Boolean).join(' ')}</p>
      <div class="rt-actions"><button class="btn ghost" type="button" data-rt="close">${t('app.back')}</button><button class="btn danger" type="button" data-rt="start">${t('cortex.reboot.comecarTeste')}</button></div>`;
  }

  /** Tela do teste em andamento: boots medidos, o próximo passo e o resultado parcial. */
  function runningHtml(status) {
    const { state } = status;
    const progress = view.progress && view.progress.stage === 'medindo' ? view.progress : null;
    const config = state.order[state.step];
    let body = '';
    if (status.busy && progress) {
      body = `<p><strong>${escapeHtml(t('cortex.reboot.medindoBootDe', { n: state.step + 1, total: state.order.length, config: CONFIG[config] }))}</strong> ${t('cortex.reboot.naoUsePcAte')}</p><div class="progress-track"><span data-css="width:${Math.max(3, progress.pct)}%"></span></div><p class="muted">${escapeHtml(progress.text || '')}</p>`;
    } else if (status.busy) {
      body = `<p class="muted">${escapeHtml(view.progress?.text || t('cortex.reboot.trabalhando'))}</p>`;
    } else if (status.action === 'switch') {
      body = `<p>${t(config === 'B' ? 'cortex.reboot.faltaAplicar' : 'cortex.reboot.faltaVoltar', { step: state.step + 1 })}</p><div class="rt-actions"><button class="btn danger" type="button" data-rt="continue">${config === 'B' ? t('cortex.reboot.aplicarEContinuar') : t('cortex.reboot.voltarEContinuar')}</button></div>`;
    } else if (status.action === 'measure') {
      body = '<p>' + t('cortex.reboot.pcReiniciouProntoMedir') + '</p><div class="rt-actions"><button class="btn primary" type="button" data-rt="continue">' + t('cortex.reboot.medirAgora') + '</button></div>';
    } else {
      const seconds = status.restartAt ? Math.max(0, Math.round((status.restartAt - Date.now()) / 1000)) : null;
      const restartControl = seconds !== null ? `<span class="chip risk-moderado">${t('cortex.reboot.reiniciandoS', { seconds })}</span><button class="btn ghost" type="button" data-rt="abort-restart">${t('cortex.reboot.naoReiniciarAgora')}</button>` : '<button class="btn danger" type="button" data-rt="restart">' + t('cortex.reboot.reiniciarAgora') + '</button>';
      body = `<p><strong>${escapeHtml(t('cortex.reboot.reinicieParaMedir', { n: state.step + 1, total: state.order.length, config: CONFIG[config] }))}</strong> ${t('cortex.reboot.depoisDeEntrar')}</p>
        <div class="rt-actions">${restartControl}</div>`;
    }
    const preview = status.preview ? `<details class="rt-preview"><summary>${t('cortex.reboot.parcialAteAgora')}</summary>${verdictCard(state, status.preview, false)}</details>` : '';
    return `<div class="rt-head"><div><span class="badge risk sm">${t('cortex.reboot.testeReinicio')}</span><h4>${plural('cortex.reboot.ajustesEmTeste', state.changes.length, { createdAt: when(state.createdAt) })}</h4></div><button class="btn ghost sm" type="button" data-rt="cancel">${t('cortex.reboot.cancelarTesteVoltaOriginal')}</button></div>
      ${timeline(state)}${noteLine(state.note)}${body}
      ${preview}`;
  }

  function finishedHtml(status) {
    const { state } = status;
    return `<div class="rt-head"><div><span class="badge risk sm">${t('cortex.reboot.testeReinicio')}</span><h4>${state.status === 'cancelled' ? t('cortex.reboot.testeCancelado') : t('cortex.reboot.resultado')} · ${plural('cortex.lab.nAjustes', state.changes.length)} · ${when(state.finishedAt)}</h4></div><button class="btn ghost sm" type="button" data-rt="hide">${t('window.close')}</button></div>
      ${timeline(state)}${noteLine(state.note)}
      ${state.result ? verdictCard(state, state.result, true) : '<p class="muted">' + t('cortex.reboot.semBootsSuficientesVeredito') + '</p>'}`;
  }

  function historyHtml(status) {
    const list = (status?.history || []).filter((item) => item.id !== status?.state?.id);
    if (!list.length) return '';
    const pastItem = (item) => {
      const [selo, tone] = OVERALL[item.result?.overall] || [() => t('cortex.reboot.semVeredito'), ''];
      return `<li><span class="chip ${tone}">${escapeHtml(selo())}</span><span>${when(item.finishedAt || item.createdAt)} · ${plural('cortex.lab.nAjustes', item.changes.length)}: ${escapeHtml(item.changes.slice(0, 3).map((change) => change.label).join(', '))}${item.changes.length > 3 ? '…' : ''}</span><span class="muted">${[Number.isFinite(item.result?.composite) ? signed(item.result.composite) : '', item.kept === 'B' ? t('cortex.reboot.ajustesFicaram') : t('cortex.reboot.voltouOriginal')].filter(Boolean).join(' · ')}</span></li>`;
    };
    return `<details class="rt-history"><summary>${t('cortex.reboot.testesAnteriores', { n: list.length })}</summary><ul>${list.map(pastItem).join('')}</ul></details>`;
  }

  /** Escolhe e desenha a tela do teste com reinício (montar, em andamento ou resultado). */
  function render() {
    const box = el();
    if (!box) return;
    const { status } = view;
    // Enquanto mede um boot, o painel para de ler o sistema (a própria leitura atrapalharia a medida).
    Nexo.state.rebootMeasuring = Boolean(status?.busy && status?.state?.status === 'running' && view.progress?.stage === 'medindo');
    let html = '';
    if (view.composing) html = composeHtml();
    else if (status?.state?.status === 'running') html = runningHtml(status);
    else if (status?.state && !view.hidden) html = finishedHtml(status);
    html += historyHtml(status);
    box.hidden = !html;
    box.innerHTML = html;
    clearTimeout(view.timer);
    if (status?.restartAt) view.timer = setTimeout(render, 1000);
  }

  /** Quando o teste termina com os ajustes mantidos, eles entram no Diário (para reverter como qualquer ajuste do Raio-X). */
  async function journalIfNeeded() {
    const state = view.status?.state;
    if (!state || state.status === 'running' || state.kept !== 'B' || state.journaled) return;
    for (const change of state.changes) {
      Nexo.journal.record({ actionId: 'registry-tweak', title: change.label, risk: 'moderado', reversible: true, riskSession: true,
        authorization: change.admin ? t('cortex.reboot.testeReinicioConfirmadoInterface') : t('cortex.reboot.testeReinicioConfirmadoInterface2'),
        before: { id: change.id, values: change.before, label: change.beforeLabel }, after: { id: change.id, values: change.after, label: change.afterLabel, reboot: change.reboot },
        ganhos: [{ tipo: 'conjunto', pct: state.result?.composite }], detail: t('cortex.reboot.mantidoPeloTesteReinicio', { beforeLabel: change.beforeLabel, afterLabel: change.afterLabel, overall: state.result ? RT.OVERALL_TEXT[state.result.overall] : t('cortex.reboot.semVeredito') }) });
    }
    Nexo.emit('journal');
    recordActivity('teste-com-reinicio', plural('cortex.reboot.ajustesMantidos', state.changes.length));
    await bridge.rebootAck(state.id).catch(() => {});
    view.status = { ...view.status, state: { ...state, journaled: true } };
  }

  async function refresh() {
    view.status = await bridge.rebootStatus().catch(() => view.status);
    render();
    await journalIfNeeded();
    // Terminou agora: o Raio-X relê o PC uma vez (os valores podem ter voltado ou ficado).
    const finished = view.status?.state && view.status.state.status !== 'running' ? view.status.state.id : null;
    if (finished && view.rescanned !== finished) { if (view.rescanned !== null) { Nexo.emit('scan-changed'); } view.rescanned = finished; }
  }

  /** Ações do teste com reinício (começar, reiniciar, continuar, cancelar, fechar). */
  async function act(name) {
    try {
      if (name === 'close') { view.composing = null; render(); return; }
      if (name === 'hide') { view.hidden = true; render(); return; }
      if (name === 'start') {
        const { order } = RT.PROTOCOLS[view.options.protocol];
        const ok = await Nexo.confirm({ title: t('cortex.reboot.comecarTesteReinicio'), tone: 'danger', confirmLabel: t('cortex.reboot.comecar'),
          body: t('cortex.reboot.pcVaiReiniciarVezes', { order: order.length }),
          items: view.composing.map((change) => `${change.label}: ${change.beforeLabel} → ${change.afterLabel}`).slice(0, 12) });
        if (!ok) return;
        view.status = await bridge.rebootStart({ changes: view.composing, ...view.options });
        view.composing = null;
        view.hidden = false;
        render();
        if (view.options.auto) await act('restart');
        return;
      }
      if (name === 'restart') {
        const answer = await Nexo.reiniciarPC({
          titulo: t('cortex.reboot.reiniciarPcAgora'), texto: t('cortex.reboot.windowsReinicia15Segundos'), contagem: false,
          seguir: (opcoes) => bridge.rebootRestart(opcoes), direto: view.options.auto && view.status?.state?.step === 0
        });
        if (answer.cancelado) return;
      }
      if (name === 'abort-restart') await bridge.rebootAbortRestart();
      if (name === 'continue') { view.progress = { stage: 'trabalhando', text: t('cortex.reboot.continuandoTeste') }; view.status = { ...view.status, busy: true }; render(); view.status = await bridge.rebootContinue(); }
      if (name === 'cancel') {
        const ok = await Nexo.confirm({ title: t('cortex.reboot.cancelarTesteReinicio'), body: t('cortex.reboot.nexoVoltaTodosAjustes'), confirmLabel: t('cortex.reboot.cancelarTeste'), cancelLabel: t('cortex.reboot.continuarTestando'), tone: 'danger' });
        if (!ok) return;
        view.status = await bridge.rebootCancel();
        view.hidden = false;
      }
      await refresh();
    } catch (error) { showToast(error.message || t('cortex.reboot.naoDeuCerto')); await refresh(); }
  }

  /** Chamado pelo Raio-X com os ajustes marcados. */
  Nexo.composeRebootTest = (list) => {
    if (view.status?.state?.status === 'running') { showToast(t('cortex.reboot.jaExisteTesteReinicio')); el()?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    view.composing = list.map(({ item, option }) => ({ id: item.id, label: item.label, before: item.values, after: option.values, beforeLabel: item.current, afterLabel: option.label, reboot: item.reboot, admin: item.admin }));
    view.hidden = false;
    render();
    el()?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  el()?.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.rt) { void act(button.dataset.rt); return; }
    for (const name of ['protocol', 'goal']) {
      const value = button.dataset[`rt${name[0].toUpperCase()}${name.slice(1)}`];
      if (value) { view.options[name] = value; render(); }
    }
  });
  el()?.addEventListener('change', (event) => { if (event.target.id === 'rt-auto') view.options.auto = event.target.checked; });
  bridge.onRebootProgress?.((progress) => {
    view.progress = progress;
    const working = ['medindo', 'trocando', 'trabalhando'].includes(progress.stage);
    if (view.status) view.status = { ...view.status, busy: working };
    render();
    if (!working) void refresh();
  });
  bridge.onRebootStatus?.((status) => { view.status = status; render(); void journalIfNeeded(); });
  bridge.onRebootShow?.(() => { Nexo.go('lab'); view.hidden = false; refresh().then(() => { el()?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return true; }).catch((error) => console.error('[teste com reinício] não abriu', error)); });
  Nexo.on?.('view', (name) => { if (name === 'lab') void refresh(); });
  if (Nexo.platform !== 'linux') void refresh();
})();
