/*
 * Resultado: parte de src/view-optimizer.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-optimizer/resultado'] = function instalar(ctx) {
  const {
    LAST_KEY, Opt, STATUS, box, bridge, calm, esc, ico, nodeOf, num, paintPlanSky, pct, planHtml, renderRun,
    startMotion, state, stepsWithPicks
  } = ctx;
  /* ---------------- Resultado ---------------- */
  function metricRows(result) {
    const rows = Opt.METRICS.filter((metric) => result.comparison?.[metric.id]).map((metric) => {
      const c = result.comparison[metric.id];
      const tone = c.verdict === 'melhorou' ? 'ok' : c.verdict === 'piorou' ? 'bad' : 'muted';
      const word = c.verdict === 'melhorou' ? 'melhorou' : c.verdict === 'piorou' ? 'piorou' : c.verdict === 'inconclusivo' ? 'sem dados' : 'dentro do ruído';
      const values = metric.unit === 'ms' ? `${num(c.before, 1)} ms <i aria-hidden="true">→</i> ${num(c.after, 1)} ms` : `${pct(c.deltaPct ?? 0)}`;
      return `<li data-tone="${tone}"><span>${esc(metric.label)}</span><b>${values}</b><em>${esc(word)}${Number.isFinite(c.noisePct) && c.verdict !== 'inconclusivo' ? ` · ruído ±${num(c.noisePct, 1)}%` : ''}</em></li>`;
    });
    return rows.length ? `<ul class="opt-metrics">${rows.join('')}</ul>` : '<p class="muted">Sem medição comparável (a otimização parou antes de medir de novo).</p>';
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
            <span class="deep-kicker">${result.status === 'completed' ? 'Otimização concluída' : 'Otimização'}</span>
            <h3>${esc(summary.headline)}</h3>
            ${summary.lines.map((line) => `<p>${esc(line)}</p>`).join('')}
            ${result.status !== 'completed' && result.reason ? `<p class="opt-reason">${esc(result.reason)}</p>` : ''}
            <div class="opt-go-row left">${canRevert ? '<button class="btn" type="button" data-opt-revert="1">Reverter tudo</button>' : ''}${reboot ? `<button class="btn" type="button" data-reboot-test="${esc(reboot.id)}">Medir os controversos com reinício</button>` : ''}<button class="btn primary" type="button" data-opt-back="1">Voltar ao relatório</button></div>
          </div>
          <div class="opt-hero-sky"><svg class="deep-sky deep-chart opt-sky finished" id="opt-run-sky" viewBox="0 0 1000 320" aria-hidden="true">${Nexo.deepView.chart(Nexo.deepView.report(), {}, {}, 'opt-done')}</svg></div>
        </div>
        <div class="deep-grid">
          <section class="deep-card">${`<h4>${ico('i-spark')}Antes e depois</h4>`}<p class="muted">Mesmas medições, antes e depois. Só conta o que passou do ruído e apareceu na maioria das rodadas.</p>${metricRows(result)}</section>
          <section class="deep-card">${`<h4>${ico('i-check')}O que foi feito</h4>`}${rows ? `<ul class="opt-done">${rows}</ul>` : '<p class="muted">Nada foi aplicado.</p>'}</section>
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
      Nexo.journal.record({ actionId: 'opt-run', title: `Otimização do PC (${done} ${done === 1 ? 'ajuste' : 'ajustes'})`, risk: result.records.some((record) => record.risk === 'moderado') ? 'moderado' : 'baixo', reversible: done > 0, riskSession: true,
        authorization: 'confirmação na interface, frase digitada quando havia risco moderado e permissão de administrador (UAC)', before: { runId: result.id }, after: { count: done, titles: result.records.filter((record) => !record.undone).map((record) => record.title).slice(0, 40) },
        detail: [result.summary?.headline, ...(result.summary?.lines || [])].filter(Boolean).join(' ') });
    }
    if (result.lab) {
      const memory = Nexo.labMemory?.() || { evidence: {}, tabu: [], runs: [] };
      Nexo.labSaveMemory?.({ evidence: result.lab.evidence || memory.evidence, tabu: result.lab.tabu || memory.tabu, runs: memory.runs });
      if (result.lab.adopted) {
        Nexo.journal.record({ actionId: 'power-plan-switch', title: 'Plano ajustado pelo laboratório (Otimizar este PC)', risk: 'moderado', reversible: true, riskSession: true, authorization: 'modo autônomo da otimização, com consentimento reforçado', before: result.lab.adopted.before, after: { guid: result.lab.adopted.guid, name: result.lab.adopted.name } });
        Nexo.loadPower?.();
      }
    }
    Nexo.emit('journal');
    try { localStorage.setItem(LAST_KEY, JSON.stringify({ at: Date.now(), id: result.id || null, headline: result.summary?.headline || '', status: result.status })); } catch { /* só nesta sessão */ }
    recordActivity('Otimizar este PC', result.summary?.headline || result.status);
    showToast(result.status === 'completed' ? `Otimização concluída: ${(result.summary?.headline || '').toLowerCase()}.` : result.reason || 'A otimização parou.');
    renderResult();
    celebrate();
  }

  /* ---------------- Execução ---------------- */
  async function runNow() {
    const steps = stepsWithPicks();
    const ack = document.getElementById('opt-ack')?.checked === true;
    const phrase = document.getElementById('opt-phrase')?.value || '';
    try { Opt.assertConsent(steps, { acknowledged: ack, phrase }); } catch (error) { showToast(error.message); (document.getElementById(ack ? 'opt-phrase' : 'opt-ack'))?.focus(); return; }
    state.running = true;
    state.live = { stage: 'preparar', detail: 'Conferindo se dá para medir direito', log: [], steps: {}, startedAt: Date.now(), measure: null, lab: null };
    renderRun();
    setAppStatus('Otimizando o PC');
    startMotion();
    let result = null;
    try {
      const memory = Nexo.labMemory?.() || { evidence: {}, tabu: [], runs: [] };
      result = await bridge.runOptimization({ selected: steps.filter((step) => step.selected).map((step) => step.id), consent: { acknowledged: ack, phrase }, allowRisk: state.allowRisk, labMemory: { evidence: memory.evidence, tabu: memory.tabu, runs: memory.runs } });
    } catch (error) {
      result = { status: 'aborted', reason: error.message || 'A otimização parou.', steps: {}, records: [], comparison: {}, summary: { headline: 'A otimização parou', lines: [error.message || ''] } };
    } finally {
      state.running = false;
      setAppStatus('Monitoramento ativo');
    }
    finish(result);
  }

  /* ---------------- Desenho geral e eventos ---------------- */
  function render() {
    if (state.running) { renderRun(); return; }
    if (state.result) { renderResult(); return; }
    if (state.loading) {
      box.innerHTML = `<div class="opt-loading"><svg class="deep-sky deep-chart opt-sky" id="opt-plan-sky" viewBox="0 0 1000 320" aria-hidden="true">${Nexo.deepView.chart(Nexo.deepView.report(), {}, {}, 'opt-load')}</svg><p class="deep-now"><i class="deep-dot" aria-hidden="true"></i><strong>Lendo o PC: início com o Windows, placas de rede, energia e o Raio-X…</strong></p></div>`;
      Nexo.deepView.space(document.getElementById('opt-plan-sky'), 'chart');
      return;
    }
    if (state.error || !state.plan) {
      box.innerHTML = `<div class="opt-empty"><h3>Não deu para montar o plano</h3><p>${esc(state.error || 'Tente de novo.')}</p><div class="opt-go-row left"><button class="btn" type="button" data-opt-back="1">Voltar ao relatório</button><button class="btn primary" type="button" data-opt-retry="1">Tentar de novo</button></div></div>`;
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
      if (!answer?.supported) { state.error = 'A otimização automática funciona no Windows.'; state.plan = null; }
      else {
        state.plan = answer;
        state.picked = new Set(answer.plan.steps.filter((step) => step.selected).map((step) => step.id));
      }
    } catch (error) {
      state.error = error.message || 'Não consegui montar o plano.';
      state.plan = null;
    } finally { state.loading = false; render(); }
  }

  /* ---------------- Plano ---------------- */
  /** Abre o plano. focus (vindo de uma proposta do Cortex): marca esse item (se dá para marcar) e rola até ele. */
  async function open(options = {}) {
    if (!bridge?.planOptimization) { showToast('A otimização automática funciona no aplicativo para Windows.'); return; }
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
    const ok = await Nexo.confirm({ title: 'Reverter a otimização?', body: 'Tudo o que esta otimização mudou volta ao que era (o Windows pede permissão uma vez, se houver ajustes de sistema). O plano de energia ajustado pelo laboratório se reverte pelo Diário.', confirmLabel: 'Reverter tudo', tone: 'danger' });
    if (!ok) return;
    try {
      const answer = await bridge.revertOptimization({ runId: result.id });
      for (const record of result.records || []) record.undone = true;
      const entry = Nexo.journal.list(100).find((item) => item.actionId === 'opt-run' && item.before?.runId === result.id && item.status === 'applied');
      if (entry && !answer.remaining) Nexo.journal.markReverted(entry.id, 'tudo de volta');
      Nexo.emit('journal');
      showToast(answer.failed ? `${answer.reverted} revertido(s); ${answer.failed} não ${answer.declined ? '(sem a permissão do Windows)' : 'voltaram'}.` : `Pronto: ${answer.reverted} ${answer.reverted === 1 ? 'ajuste voltou' : 'ajustes voltaram'} ao que era.`);
      renderResult();
    } catch (error) { showToast(error.message || 'Não consegui reverter.'); }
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
