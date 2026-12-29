/*
 * Resultado: parte de src/view-optimizer.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-optimizer/resultado'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const {
    LAST_KEY, Opt, STATUS, box, bridge, calm, esc, ico, nodeOf, num, paintPlanSky, pct, planHtml, renderRun,
    startMotion, state, stepsWithPicks
  } = ctx;
  /* ---------------- Resultado ---------------- */
  function metricRows(result) {
    const rows = Opt.METRICS.filter((metric) => result.comparison?.[metric.id]).map((metric) => {
      const c = result.comparison[metric.id];
      const tone = c.verdict === 'melhorou' ? 'ok' : c.verdict === 'piorou' ? 'bad' : 'muted';
      const word = c.verdict === 'melhorou' ? t('cortex.otim.melhorou') : c.verdict === 'piorou' ? t('cortex.otim.piorou') : c.verdict === 'inconclusivo' ? t('cortex.otim.semDados') : t('cortex.otim.dentroRuido');
      const values = metric.unit === 'ms' ? `${num(c.before, 1)} ms <i aria-hidden="true">→</i> ${num(c.after, 1)} ms` : `${pct(c.deltaPct ?? 0)}`;
      return `<li data-tone="${tone}"><span>${esc(metric.label)}</span><b>${values}</b><em>${esc(word)}${Number.isFinite(c.noisePct) && c.verdict !== 'inconclusivo' ? ` · ${t('cortex.otim.ruido', { noisePct: num(c.noisePct, 1) })}` : ''}</em></li>`;
    });
    return rows.length ? `<ul class="opt-metrics">${rows.join('')}</ul>` : `<p class="muted">${t('cortex.otim.semMedicaoComparavel')}</p>`;
  }

  function renderResult() {
    const result = state.result;
    if (!result) return;
    const steps = stepsWithPicks();
    const done = steps.filter((step) => result.steps?.[step.id]);
    const rows = done.map((step) => {
      const status = result.steps[step.id];
      const [label, tone] = STATUS[status.status] || [status.status, 'muted'];
      return `<li data-tone="${tone}"><span class="opt-dot" aria-hidden="true"></span><div><strong>${esc(step.title)}</strong>${status.note ? `<small>${esc(status.note)}</small>` : ''}</div><em>${esc(label)}</em></li>`;
    }).join('');
    const canRevert = (result.records || []).some((record) => !record.undone) && result.id;
    const reboot = steps.find((step) => step.method === 'testar');
    const summary = result.summary || { headline: '', lines: [] };
    box.innerHTML = `<div class="opt-result">
        <div class="opt-hero result">
          <div class="opt-hero-text">
            <span class="deep-kicker">${result.status === 'completed' ? t('cortex.otim.otimizacaoConcluida') : t('cortex.otim.otimizacao')}</span>
            <h3>${esc(summary.headline)}</h3>
            ${summary.lines.map((line) => `<p>${esc(line)}</p>`).join('')}
            ${result.status !== 'completed' && result.reason ? `<p class="opt-reason">${esc(result.reason)}</p>` : ''}
            <div class="opt-go-row left">${canRevert ? '<button class="btn" type="button" data-opt-revert="1">' + t('cortex.otim.reverterTudo') + '</button>' : ''}${reboot ? `<button class="btn" type="button" data-reboot-test="${esc(reboot.id)}">${t('cortex.otim.medirControversos')}</button>` : ''}<button class="btn primary" type="button" data-opt-back="1">${t('cortex.otim.voltarRelatorio')}</button></div>
          </div>
          <div class="opt-hero-sky"><svg class="deep-sky deep-chart opt-sky finished" id="opt-run-sky" viewBox="0 0 1000 320" aria-hidden="true">${Nexo.deepView.chart(Nexo.deepView.report(), {}, {}, 'opt-done')}</svg></div>
        </div>
        <div class="deep-grid">
          <section class="deep-card">${`<h4>${ico('i-spark')}${t('cortex.otim.antesDepois')}</h4>`}<p class="muted">${t('cortex.otim.mesmasMedicoesAntesDepois')}</p>${metricRows(result)}</section>
          <section class="deep-card">${`<h4>${ico('i-check')}${t('cortex.otim.oQueFoiFeito')}</h4>`}${rows ? `<ul class="opt-done">${rows}</ul>` : '<p class="muted">' + t('cortex.otim.nadaFoiAplicado') + '</p>'}</section>
        </div>
      </div>`;
    const sky = document.getElementById('opt-run-sky');
    const boosted = new Set(done.filter((step) => result.steps[step.id].status === 'feito').map(nodeOf));
    const undone = new Set(done.filter((step) => result.steps[step.id].status === 'desfeito').map(nodeOf));
    for (const star of sky.querySelectorAll('.deep-star')) { star.querySelector('.deep-badge')?.remove(); star.dataset.opt = undone.has(star.dataset.node) ? 'undone' : boosted.has(star.dataset.node) ? 'boosted' : 'idle'; }
    Nexo.deepView.space(sky, 'chart');
  }

  /** No fim: um cometa atravessa a carta e as estrelas otimizadas brilham juntas. */
  function celebrate() {
    const sky = document.getElementById('opt-run-sky');
    if (!sky || calm() || state.result?.status !== 'completed') return;
    sky.insertAdjacentHTML('beforeend', '<g class="opt-comet"><line x1="-90" y1="0" x2="0" y2="0" /><circle r="3" /></g>');
    sky.classList.add('celebrate');
    setTimeout(() => { sky.querySelector('.opt-comet')?.remove(); sky.classList.remove('celebrate'); }, 2600);
  }

  function finish(result) {
    state.result = result;
    if (result.records?.length && result.id) {
      const done = result.records.filter((record) => !record.undone).length;
      Nexo.journal.record({ actionId: 'opt-run', title: plural('cortex.otim.otimizacaoPcN', done), risk: result.records.some((record) => record.risk === 'moderado') ? 'moderado' : 'baixo', reversible: done > 0, riskSession: true,
        authorization: t('cortex.otim.confirmacaoInterfaceFraseDigitada'), before: { runId: result.id }, after: { count: done, titles: result.records.filter((record) => !record.undone).map((record) => record.title).slice(0, 40) },
        detail: [result.summary?.headline, ...(result.summary?.lines || [])].filter(Boolean).join(' '), ganhos: done ? NexoPlacar.daComparacao(result.comparison) : [] });
      Nexo.journal.recordPlacas(result.id, result.records.filter((record) => record.kind === 'irq' && !record.undone), t('cortex.otim.confirmacaoInterfaceFraseDigitada'));
    }
    if (result.lab) {
      const memory = Nexo.labMemory?.() || { evidence: {}, tabu: [], runs: [] };
      Nexo.labSaveMemory?.({ evidence: result.lab.evidence || memory.evidence, tabu: result.lab.tabu || memory.tabu, runs: memory.runs });
      if (result.lab.adopted) {
        Nexo.journal.record({ actionId: 'power-plan-switch', title: t('cortex.otim.planoAjustadoPeloLaboratorio'), risk: 'moderado', reversible: true, riskSession: true, authorization: t('cortex.otim.modoAutonomoOtimizacaoConsentimento'), before: result.lab.adopted.before, after: { guid: result.lab.adopted.guid, name: result.lab.adopted.name }, ganhos: [{ tipo: 'conjunto', pct: result.lab.combination?.compositeDelta }] });
        Nexo.loadPower?.();
      }
    }
    Nexo.emit('journal');
    try { localStorage.setItem(LAST_KEY, JSON.stringify({ at: Date.now(), id: result.id || null, headline: result.summary?.headline || '', status: result.status })); } catch { /* só nesta sessão */ }
    recordActivity('otimizar-este-pc', result.summary?.headline || result.status);
    showToast(result.status === 'completed' ? t('cortex.otim.otimizacaoConcluida2', { toLowerCase: (result.summary?.headline || '').toLowerCase() }) : result.reason || t('cortex.otim.otimizacaoParou'));
    renderResult();
    celebrate();
  }

  /* ---------------- Execução ---------------- */
  async function runNow() {
    const steps = stepsWithPicks();
    const ack = document.getElementById('opt-ack')?.checked === true;
    const phrase = fraseDoRisco(document.getElementById('opt-phrase')?.value || '');
    try { Opt.assertConsent(steps, { acknowledged: ack, phrase }); } catch (error) { showToast(error.message); (document.getElementById(ack ? 'opt-phrase' : 'opt-ack'))?.focus(); return; }
    state.running = true;
    state.live = { stage: 'preparar', detail: t('cortex.otim.conferindoMedirDireito'), log: [], steps: {}, startedAt: Date.now(), measure: null, lab: null };
    renderRun();
    setAppStatus(t('cortex.otim.otimizandoPc'));
    startMotion();
    let result = null;
    try {
      const memory = Nexo.labMemory?.() || { evidence: {}, tabu: [], runs: [] };
      result = await bridge.runOptimization({ selected: steps.filter((step) => step.selected).map((step) => step.id), consent: { acknowledged: ack, phrase }, allowRisk: state.allowRisk, labMemory: { evidence: memory.evidence, tabu: memory.tabu, runs: memory.runs } });
    } catch (error) {
      result = { status: 'aborted', reason: error.message || t('cortex.otim.otimizacaoParou'), steps: {}, records: [], comparison: {}, summary: { headline: t('cortex.otim.otimizacaoParou2'), lines: [error.message || ''] } };
    } finally {
      state.running = false;
      setAppStatus(t('cortex.otim.monitoramentoAtivo'));
    }
    finish(result);
  }

  /* ---------------- Desenho geral e eventos ---------------- */
  function render() {
    if (state.running) { renderRun(); return; }
    if (state.result) { renderResult(); return; }
    if (state.loading) {
      box.innerHTML = `<div class="opt-loading"><svg class="deep-sky deep-chart opt-sky" id="opt-plan-sky" viewBox="0 0 1000 320" aria-hidden="true">${Nexo.deepView.chart(Nexo.deepView.report(), {}, {}, 'opt-load')}</svg><p class="deep-now"><i class="deep-dot" aria-hidden="true"></i><strong>${t('cortex.otim.lendoPcInicioWindows')}</strong></p></div>`;
      Nexo.deepView.space(document.getElementById('opt-plan-sky'), 'chart');
      return;
    }
    if (state.error || !state.plan) {
      box.innerHTML = `<div class="opt-empty"><h3>${t('cortex.otim.naoDeuMontarPlano')}</h3><p>${esc(state.error || t('cortex.otim.tenteDeNovo'))}</p><div class="opt-go-row left"><button class="btn" type="button" data-opt-back="1">${t('cortex.otim.voltarRelatorio')}</button><button class="btn primary" type="button" data-opt-retry="1">${t('cortex.otim.tentarNovo')}</button></div></div>`;
      return;
    }
    box.innerHTML = planHtml();
    paintPlanSky();
  }

  async function loadPlan() {
    state.loading = true;
    state.error = null;
    state.result = null;
    render();
    try {
      const answer = await bridge.planOptimization({ game: state.game || null, allowRisk: state.allowRisk });
      if (!answer?.supported) { state.error = t('cortex.otim.otimizacaoAutomaticaFuncionaWindows'); state.plan = null; }
      else {
        state.plan = answer;
        state.picked = new Set(answer.plan.steps.filter((step) => step.selected).map((step) => step.id));
      }
    } catch (error) {
      state.error = error.message || t('cortex.otim.naoConseguiMontarPlano');
      state.plan = null;
    } finally { state.loading = false; render(); }
  }

  /* ---------------- Plano ---------------- */
  /** Abre o plano. focus (vindo de uma proposta do Cortex): marca esse item (se dá para marcar) e rola até ele. */
  async function open(options = {}) {
    if (!bridge?.planOptimization) { showToast(t('cortex.otim.otimizacaoAutomaticaFuncionaAplicativo')); return; }
    if (Nexo.state.view !== 'cortex' || Nexo.cortexPart?.() !== 'analise') Nexo.go('analysis');
    if (state.running) { Nexo.deepView.show('opt'); return; }
    Nexo.deepView.show('opt');
    box.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    if (!state.games.length) state.games = await bridge.optimizerGames().catch(() => []);
    await loadPlan();
    const focus = typeof options?.focus === 'string' ? options.focus : null;
    const step = focus ? (state.plan?.plan.steps || []).find((item) => item.id === focus) : null;
    if (!step) return;
    if (!step.blocked && !['manual', 'testar'].includes(step.method)) { state.picked.add(step.id); render(); }
    const row = [...box.querySelectorAll('[data-step]')].find((el) => el.dataset.step === step.id);
    if (row) { row.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); row.classList.add('flash'); }
  }

  async function revertAll() {
    const result = state.result;
    if (!result?.id) return;
    const ok = await Nexo.confirm({ title: t('cortex.otim.reverterOtimizacao'), body: t('cortex.otim.tudoOtimizacaoMudouVolta'), confirmLabel: t('cortex.otim.reverterTudo'), tone: 'danger' });
    if (!ok) return;
    try {
      const answer = await bridge.revertOptimization({ runId: result.id });
      for (const record of result.records || []) record.undone = true;
      if (!answer.failed) Nexo.journal.placasVoltaram(result.id, null, t('cortex.otim.tudoVolta'));
      const entry = Nexo.journal.list(100).find((item) => item.actionId === 'opt-run' && item.before?.runId === result.id && item.status === 'applied');
      if (entry && !answer.remaining) Nexo.journal.markReverted(entry.id, t('cortex.otim.tudoVolta'));
      Nexo.emit('journal');
      showToast(answer.failed ? plural(answer.declined ? 'cortex.otim.revertidosSemPermissao' : 'cortex.otim.revertidosParte', answer.reverted, { failed: answer.failed }) : plural('cortex.otim.prontoVoltaram', answer.reverted));
      renderResult();
    } catch (error) { showToast(error.message || t('cortex.otim.naoConseguiReverter')); }
  }

  function rebootTest(id) {
    const step = (state.plan?.plan.steps || []).find((item) => item.id === id);
    const list = Array.isArray(step?.changes) ? step.changes : [];
    if (!list.length || !Nexo.composeRebootTest) return;
    Nexo.go('lab');
    Nexo.composeRebootTest(list.map((change) => ({ item: { id: change.id, label: change.label, values: change.before, current: change.beforeLabel, reboot: change.reboot, admin: change.admin }, option: { values: change.after, label: change.afterLabel } })));
  }
  /** Marcar ou desmarcar não redesenha a lista inteira (mantém o foco e a rolagem): só os números e a carta. */
  function refreshCounts() {
    const html = document.createElement('div');
    html.innerHTML = planHtml();
    for (const selector of ['.opt-facts', '.opt-go']) {
      const fresh = html.querySelector(selector);
      const current = box.querySelector(selector);
      if (!fresh || !current) continue;
      if (selector === '.opt-go') {
        const ack = document.getElementById('opt-ack')?.checked;
        const phrase = document.getElementById('opt-phrase')?.value || '';
        current.replaceWith(fresh);
        if (ack) document.getElementById('opt-ack').checked = true;
        const input = document.getElementById('opt-phrase');
        if (input) input.value = phrase;
      } else current.replaceWith(fresh);
    }
    for (const section of box.querySelectorAll('.opt-section')) {
      const fresh = html.querySelector(`.opt-section[data-cat="${section.dataset.cat}"] header span`);
      const current = section.querySelector('header span');
      if (fresh && current) current.textContent = fresh.textContent;
    }
    paintPlanSky();
  }

  box.addEventListener('change', (event) => {
    const pick = event.target.closest('[data-pick]');
    if (pick) { if (pick.checked) state.picked.add(pick.dataset.pick); else state.picked.delete(pick.dataset.pick); refreshCounts(); return; }
    if (event.target.id === 'opt-game') { state.game = event.target.value; void loadPlan(); }
  });
  box.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.risk) { state.allowRisk = button.dataset.risk; void loadPlan(); }
    else if (button.dataset.optRun) void runNow();
    else if (button.dataset.optCancel) { bridge.cancelOptimization?.(); setText('opt-action', 'cancelando…'); }
    else if (button.dataset.optBack) { state.result = null; Nexo.deepView.back(); }
    else if (button.dataset.optRetry) void loadPlan();
    else if (button.dataset.optRevert) void revertAll();
    else if (button.dataset.rebootTest) rebootTest(button.dataset.rebootTest);
    else if (button.dataset.goto) Nexo.go(button.dataset.goto);
  });
  Object.assign(ctx, { metricRows, open });
};
