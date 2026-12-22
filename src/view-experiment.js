/*
 * Experimento A/B do plano de energia, PAREADO e intercalado: A-B, B-A, A-B, B-A. Medir o plano atual inteiro e só depois o
 * novo deixava o novo sempre mais quente (o processador esquenta durante o teste) e ele parecia pior mesmo sendo igual ou
 * melhor. Intercalando, o aquecimento cai igual nos dois lados e o ganho é a mediana das razões de cada par.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const PAIRS = 4;
  const BENCH_MS = 1200;
  const SETTLE_MS = 900;
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const num = (value) => (Number.isFinite(value) ? numeroFixo(value) : '--');
  const signed = (value) => pctComSinal(value);
  const CANCELLED = Symbol('cancelado');

  function overall(single, multi) {
    const verdicts = [single.verdict, multi.verdict];
    if (verdicts.includes('melhorou') && verdicts.includes('piorou')) return 'misto';
    if (verdicts.includes('piorou')) return 'piorou';
    if (verdicts.includes('melhorou')) return 'melhorou';
    if (verdicts.every((verdict) => verdict === 'sem-diferenca')) return 'sem-diferenca';
    return 'inconclusivo';
  }

  const VERDICT_TEXT = porIdioma(() => ({
    melhorou: t('cortex.exp.novoPlanoFicouMais'),
    piorou: t('cortex.exp.novoPlanoFicouMais2'),
    misto: t('cortex.exp.resultadoMistoTipoCarga'),
    'sem-diferenca': t('cortex.exp.nestePcDiferencaFicou'),
    inconclusivo: t('cortex.exp.naoFoiPossivelConcluir')
  }));

  async function precheck() {
    const source = await desktopBridge.getPowerSource().catch(() => ({ onBattery: false }));
    const cpu = Nexo.state.snapshot?.cpuUsage;
    const temp = Nexo.store.hottest(Nexo.store.live().slice(-1)[0] || {});
    const blockers = [];
    if (Number.isFinite(cpu) && cpu >= 80) blockers.push(t('cortex.exp.processadorAgoraEspereCarga', { cpu: Math.round(cpu) }));
    if (Number.isFinite(temp) && temp >= 88) blockers.push(t('cortex.exp.temperaturaCNexoNao', { temp: Math.round(temp) }));
    return { blockers, warnings: NexoExperiment.contextWarnings({ onBattery: source.onBattery, cpuBefore: cpu }), temp };
  }

  /** Uma medição de um lado: um núcleo e vários núcleos, logo depois de o plano estabilizar. */
  async function measureSide(label, pair, ctx) {
    ctx.check(); ctx.detail = t('cortex.exp.parNucleo', { pair: pair + 1, pares: PAIRS, label }); ctx.render();
    const single = (await desktopBridge.runCpuBench({ mode: 'single', ms: BENCH_MS })).mopsPerSec;
    ctx.check(); ctx.detail = t('cortex.exp.parVariosNucleos', { pair: pair + 1, pares: PAIRS, label }); ctx.render();
    const multi = (await desktopBridge.runCpuBench({ mode: 'multi', ms: BENCH_MS })).mopsPerSec;
    return { single, multi };
  }

  /** Pares intercalados. Troca o plano direto (sem Diário a cada troca); o Diário registra só a troca final. */
  async function runPairs(current, target, ctx) {
    const a = { single: [], multi: [] };
    const b = { single: [], multi: [] };
    let active = current.guid;
    const use = async (plan) => {
      if (active === plan.guid) return;
      await desktopBridge.setPowerPlan(plan.guid);
      active = plan.guid;
      ctx.active = plan.guid;
      await sleep(SETTLE_MS);
    };
    ctx.detail = t('cortex.exp.aquecendoNucleos'); ctx.render();
    await desktopBridge.runCpuBench({ mode: 'single', ms: 400 });
    await desktopBridge.runCpuBench({ mode: 'multi', ms: 600 });
    for (let pair = 0; pair < PAIRS; pair += 1) {
      const order = pair % 2 ? [[target, b, t('cortex.exp.planoNovo')], [current, a, t('cortex.exp.planoAtual')]] : [[current, a, t('cortex.exp.planoAtual')], [target, b, t('cortex.exp.planoNovo')]];
      for (const [plan, side, label] of order) {
        // eslint-disable-next-line no-await-in-loop -- uma medição por vez: duas ao mesmo tempo disputariam o processador
        await use(plan);
        // eslint-disable-next-line no-await-in-loop -- idem
        const reading = await measureSide(label, pair, ctx);
        side.single.push(reading.single);
        side.multi.push(reading.multi);
      }
    }
    return { a, b, temp: Nexo.store.hottest(Nexo.store.live().slice(-1)[0] || {}) };
  }

  const noteItem = (text) => `<li>${escapeHtml(text)}</li>`;
  /** Lista de observações (vazia vira nada). */
  const notesList = (items) => (items.length ? `<ul class="notes">${items.map(noteItem).join('')}</ul>` : '');

  function resultHtml(current, target, a, b, single, multi, verdict, warnings) {
    const row = (name, before, after, cmp) => `<tr><th>${name}</th><td>${num(cmp.a.median)}</td><td>${num(cmp.b.median)}</td><td class="delta ${cmp.verdict}">${signed(cmp.deltaPct)}</td><td>±${num(cmp.noisePct)}%</td></tr>`;
    return `<table class="exp"><thead><tr><th></th><th>${escapeHtml(current.name)}</th><th>${escapeHtml(target.name)}</th><th>${t('cortex.exp.mudanca')}</th><th>${t('cortex.exp.ruido')}</th></tr></thead>
      <tbody>${row(t('cortex.exp.nucleo'), a.single, b.single, single)}${row(t('cortex.exp.variosNucleos'), a.multi, b.multi, multi)}</tbody></table>
      <p class="verdict v-${verdict}">${VERDICT_TEXT[verdict]}</p>
      ${notesList([...new Set([...warnings, ...single.notes, ...multi.notes])])}
      <p class="muted">${t('cortex.exp.paresIntercaladosAquecimentoPesa', { v: t('cortex.exp.valoresMilhoesOperacoesSegundo'), pares: PAIRS })}</p>`;
  }

  /** Fluxo completo: pré-checagem, confirmação, A, troca, B, comparação, decisão. */
  Nexo.experimentPowerPlan = async function experimentPowerPlan(target) {
    const current = Nexo.state.power?.active;
    if (!current || !target || current.guid === target.guid) return;
    if (!desktopBridge?.runCpuBench) { showToast(t('cortex.exp.experimentoDisponivelAplicativoDesktop')); return; }

    const check = await precheck();
    if (check.blockers.length) {
      await Nexo.dialog({ title: t('cortex.exp.agoraNaoBomMomento'), html: notesList(check.blockers), actions: [{ id: 'ok', label: t('cortex.exp.entendi'), tone: 'primary' }] }).done;
      return;
    }
    const answer = await Nexo.dialog({
      title: t('cortex.exp.medirContra', { novo: target.name, atual: current.name }), wide: true,
      html: `<p>${t('cortex.exp.nexoVaiMedirVelocidade')}</p>
        <ul><li>${t('cortex.exp.dura30s')}</li>
        <li>${t('cortex.exp.vocePodeCancelarQualquer')}</li>
        <li>${t('cortex.exp.fimVoceEscolheManter')}</li></ul>
        ${notesList(check.warnings)}`,
      actions: [{ id: 'no', label: t('cortex.exp.cancelar') }, { id: 'go', label: t('cortex.exp.iniciarTeste'), tone: 'primary' }]
    }).done;
    if (answer !== 'go') return;

    let cancelled = false;
    let entry = null;
    const steps = [t('cortex.exp.medirIntercalados', { atual: current.name, novo: target.name, pares: PAIRS }), t('cortex.exp.deixarAtivo', { name: target.name }), t('cortex.exp.compararRuido')].map((label) => ({ label, state: 'pending' }));
    const ctx = { detail: '', render: null, active: current.guid, check() { if (cancelled) throw CANCELLED; } };
    const dialog = Nexo.dialog({
      title: t('cortex.exp.experimentoAndamento'), wide: true, dismissible: false, html: '',
      actions: [{ id: 'cancel', label: t('cortex.exp.cancelarTeste'), keepOpen: true, onClick: () => { cancelled = true; desktopBridge.cancelCpuBench(); } }]
    });
    const stepItem = (step) => `<li data-state="${step.state}">${escapeHtml(step.label)}</li>`;
    ctx.render = () => dialog.setBody(`<ol class="steps">${steps.map(stepItem).join('')}</ol><p class="muted" aria-live="polite">${escapeHtml(ctx.detail)}</p>`);
    const mark = (index, state) => { steps[index].state = state; ctx.render(); };

    try {
      mark(0, 'running');
      const { a, b, temp } = await runPairs(current, target, ctx);
      mark(0, 'done'); ctx.check();

      mark(1, 'running'); ctx.detail = t('cortex.exp.registrandoTrocaDiario'); ctx.render();
      entry = await Nexo.switchPowerPlan(target, { notify: false });
      ctx.active = target.guid;
      mark(1, 'done');

      mark(2, 'running');
      const single = NexoExperiment.comparePaired(a.single, b.single);
      const multi = NexoExperiment.comparePaired(a.multi, b.multi);
      const verdict = overall(single, multi);
      const warnings = NexoExperiment.contextWarnings({ tempBefore: check.temp, tempAfter: temp, cpuBefore: Nexo.state.snapshot?.cpuUsage }).filter((text) => !/temperatura subiu/.test(text));
      const pick = (c) => ({ deltaPct: c.deltaPct, noisePct: c.noisePct, verdict: c.verdict, confidence: c.confidence });
      Nexo.journal.attachMeasurement(entry.id, { at: Date.now(), reps: PAIRS, paired: true, benchMs: BENCH_MS, verdict, single: pick(single), multi: pick(multi) });
      Nexo.emit('journal');
      mark(2, 'done');

      dialog.close('measured');
      const keepFirst = verdict === 'melhorou';
      const decision = await Nexo.dialog({
        title: t('cortex.exp.resultadoExperimento'), wide: true, dismissible: false,
        html: resultHtml(current, target, a, b, single, multi, verdict, warnings),
        actions: [{ id: 'revert', label: t('cortex.exp.voltar', { name: current.name }), tone: keepFirst ? '' : 'primary' }, { id: 'keep', label: t('cortex.exp.manter', { name: target.name }), tone: keepFirst ? 'primary' : '' }]
      }).done;
      if (decision === 'revert') await Nexo.revertJournal(entry.id);
      else showToast(t('cortex.exp.mantidoVocePodeReverter', { name: target.name }));
      recordActivity('experimento-de-energia', `${target.name}: ${NexoLab.verdictText(verdict)}`);
    } catch (error) {
      dialog.close('error');
      if (!entry && ctx.active !== current.guid) {
        // Cancelou no meio dos pares: volta o plano original direto (a troca ainda não foi para o Diário).
        const restored = await desktopBridge.setPowerPlan(current.guid).then(() => true, () => false);
        showToast(error === CANCELLED ? (restored ? t('cortex.exp.testeCanceladoRestaurado', { name: current.name }) : t('cortex.exp.testeCanceladoConfiraPlano')) : (error.message || t('cortex.exp.experimentoNaoPodeSer')));
      } else if (entry) {
        const reverted = await Nexo.revertJournal(entry.id);
        showToast(error === CANCELLED ? (reverted ? t('cortex.exp.testeCanceladoRestaurado', { name: current.name }) : t('cortex.exp.testeCanceladoConfiraPlano')) : (error.message || t('cortex.exp.experimentoNaoPodeSer')));
      } else showToast(error === CANCELLED ? t('cortex.exp.testeCanceladoNadaFoi') : (error.message || t('cortex.exp.experimentoNaoPodeSer')));
    }
  };
})();
