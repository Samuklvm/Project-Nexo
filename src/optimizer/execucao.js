/*
 * Execução: parte de src/optimizer.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['optimizer/execucao'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtList, fmtNumber, lowerFirst } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { CONSENT_PHRASE, RISK_RANK, finite, median, round1 } = ctx;
  /** Precisa da frase digitada? Sim quando há algo moderado ou alto marcado (inclusive o laboratório). */
  function needsPhrase(steps) {
    return steps.some((step) => step.selected && (RISK_RANK[step.risk] || 1) >= 2);
  }
  function assertConsent(steps, consent) {
    if (!consent || consent.acknowledged !== true) throw Object.assign(new Error(t('cortex.otimizacao.confirmeAvisoComecar')), { code: 'consentimento' });
    if (needsPhrase(steps) && String(consent.phrase || '').trim().toUpperCase() !== CONSENT_PHRASE) throw Object.assign(new Error(t('cortex.otimizacao.haAjustesRiscoModeradoMarcados', { phrase: t('common.fraseRisco') })), { code: 'consentimento' });
  }

  /* ======================================================================================================
   * Medição antes e depois (sem alternar: o que precisa de administrador ou de reinício não dá para ligar e
   * desligar várias vezes). Ruído = maior meia amplitude dos dois lados; só conta o que passa dele com folga e
   * aparece na maioria das rodadas.
   * ==================================================================================================== */
  const METRICS = [
    { id: 'single', get label() { return t('cortex.otimizacao.nucleo'); }, unit: 'pts', better: 'up', min: 3, group: 'processador' },
    { id: 'multi', get label() { return t('cortex.otimizacao.todosNucleos'); }, unit: 'pts', better: 'up', min: 3, group: 'processador' },
    { id: 'burst', get label() { return t('cortex.otimizacao.respostaRajadas'); }, unit: 'pts', better: 'up', min: 4, group: 'processador' },
    { id: 'frames', get label() { return t('cortex.otimizacao.ritmoQuadrosSimulacao'); }, unit: 'pts', better: 'up', min: 4, group: 'processador' },
    { id: 'latency', get label() { return t('cortex.otimizacao.latenciaAcordarNucleo'); }, unit: 'pts', better: 'up', min: 5, group: 'processador' },
    { id: 'gatewayMs', get label() { return t('cortex.otimizacao.pingAteRoteador'); }, unit: 'ms', better: 'down', min: 10, floor: 0.6, group: 'rede' },
    { id: 'gatewayJitter', get label() { return t('cortex.otimizacao.variacaoPingAteRoteador'); }, unit: 'ms', better: 'down', min: 15, floor: 0.4, group: 'rede' },
    { id: 'internetMs', get label() { return t('cortex.otimizacao.pingAteInternet'); }, unit: 'ms', better: 'down', min: 6, floor: 1.5, group: 'rede' },
    { id: 'internetJitter', get label() { return t('cortex.otimizacao.variacaoPingAteInternet'); }, unit: 'ms', better: 'down', min: 15, floor: 0.8, group: 'rede' }
  ];
  const METRIC = new Map(METRICS.map((item) => [item.id, item]));

  function compareMetric(metric, before, after) {
    const b = before.filter(finite);
    const a = after.filter(finite);
    const mb = median(b);
    const ma = median(a);
    if (b.length < 2 || a.length < 2 || !finite(mb) || !finite(ma) || mb <= 0) return { verdict: 'inconclusivo', before: mb, after: ma, deltaPct: null, noisePct: null };
    const half = (list) => (Math.max(...list) - Math.min(...list)) / 2;
    const noisePct = (Math.max(half(b), half(a)) / mb) * 100;
    const raw = ((ma - mb) / mb) * 100;
    const gain = metric.better === 'up' ? raw : -raw;
    // Em ms baixos, 0,3 ms é "muito" em porcentagem e nada na prática: exige também uma diferença absoluta mínima.
    const absolute = Math.abs(ma - mb);
    const threshold = Math.max(metric.min, noisePct * 1.5);
    const majority = (sign) => {
      const hits = a.filter((value) => (metric.better === 'up' ? (value - mb) * sign > 0 : (mb - value) * sign > 0)).length;
      return hits / a.length >= 2 / 3;
    };
    let verdict = 'sem-diferenca';
    if (Math.abs(gain) > threshold && (!metric.floor || absolute >= metric.floor)) {
      if (gain > 0 && majority(1)) verdict = 'melhorou';
      else if (gain < 0 && majority(-1)) verdict = 'piorou';
    }
    return { verdict, before: round1(mb), after: round1(ma), deltaPct: round1(gain), noisePct: round1(noisePct) };
  }
  function compareAll(before, after) {
    const out = {};
    for (const metric of METRICS) {
      if (!before?.[metric.id]?.length || !after?.[metric.id]?.length) continue;
      out[metric.id] = compareMetric(metric, before[metric.id], after[metric.id]);
    }
    return out;
  }
  const groupOf = (id) => METRIC.get(id)?.group;

  /* ======================================================================================================
   * Execução
   * ==================================================================================================== */
  const BENCHES = ['single', 'multi', 'burst', 'frames', 'latency'];
  const DEFAULTS = { rounds: 3, labBudgetMin: 12, labArms: 8 };
  const IMMEDIATE = new Set(['nic', 'qos', 'power-plan', 'power-mode']);
  const REBOOT_NOTE = { get reiniciar() { return t('cortex.otimizacao.valeDepoisReiniciar'); }, get sessao() { return t('cortex.otimizacao.valeDepoisSairEntrarNovo'); } };

  /**
   * `system` (processo principal ou simulado nos testes):
   *   preflight() → { platform, onBattery, tempC, cpuLoad, busy }
   *   bench(name) → número (maior = melhor);  ping() → { gatewayMs, gatewayJitter, internetMs, internetJitter }
   *   apply(changes, { restorePoint }) → { records: [{ id, stepId, ok, error, before, after }], restore, declined }
   *   revert(records) → { records: [{ id, ok }], declined }
   *   lab(options) → resultado do laboratório (NexoLab.run);  waitNetwork() → boolean;  sleep(ms);  now()
   * options: consent, allowRisk, goal, signal ({ cancelled }), emit(event), rounds, labBudgetMin
   */
  /**
   * Aplica um conjunto de passos de uma vez (uma permissão do Windows para tudo que precisa de administrador) e
   * registra o resultado de cada um. Usado pela otimização completa e pelo "Resolver agora" de cada achado.
   */
  async function applySteps(system, steps, result, { mark, say, restorePoint }) {
    const changes = steps.map((step) => ({ ...step.change, stepId: step.id }));
    const outcome = await system.apply(changes, { restorePoint });
    result.restore = outcome.restore || null;
    if (outcome.restore?.ok) say(outcome.restore.created ? t('cortex.otimizacao.pontoRestauracaoWindowsCriado') : t('cortex.otimizacao.pontoRestauracao', { note: outcome.restore.note || t('cortex.otimizacao.usandoRecente') }));
    else if (outcome.restore) say(t('cortex.otimizacao.semPontoRestauracaoCadaMudanca', { note: outcome.restore.note || t('cortex.otimizacao.windowsNaoCriou') }));
    if (outcome.declined) say(t('cortex.otimizacao.voceRecusouPermissaoWindowsAjustes'));
    for (const record of outcome.records || []) {
      const step = steps.find((item) => item.id === record.stepId);
      if (!step) continue;
      if (record.ok) {
        const reboot = step.method === 'reiniciar' ? 'reiniciar' : step.reboot || 'nao';
        result.records.push({ ...record, kind: step.kind, category: step.category, title: step.title, risk: step.risk, reboot, immediate: IMMEDIATE.has(step.kind) || (step.kind === 'scan' && reboot === 'nao') });
        mark(step, 'feito', REBOOT_NOTE[reboot] || '');
      } else mark(step, 'falhou', record.error || (outcome.declined && step.admin ? t('cortex.otimizacao.semPermissaoWindows') : t('cortex.otimizacao.windowsRecusou')));
    }
    for (const step of steps) if (!result.steps[step.id]) mark(step, 'falhou', t('cortex.otimizacao.naoChegouSerAplicado'));
    result.rebootPending = result.records.some((record) => record.reboot !== 'nao');
    return outcome;
  }

  /**
   * "Resolver agora" de um achado: aplica só os passos pedidos, sem a medição longa (são correções de efeito
   * conhecido). O laboratório (que precisa medir) fica de fora: esse vai pela otimização completa.
   */
  async function fix(system, plan, ids, options = {}) {
    const wanted = new Set((ids || []).map(String));
    const steps = (plan?.steps || []).filter((step) => wanted.has(step.id) && ['aplicar', 'reiniciar'].includes(step.method) && !step.blocked).map((step) => ({ ...step, selected: true }));
    const now = system.now || (() => Date.now());
    const result = { startedAt: now(), endedAt: null, status: 'running', reason: null, quick: true, comparison: {}, steps: {}, records: [], restore: null, undone: [], rebootPending: false, log: [] };
    const say = (message) => result.log.push({ t: now(), message });
    const mark = (step, status, note = '') => { result.steps[step.id] = { status, note }; };
    try {
      if (!steps.length) throw Object.assign(new Error(t('cortex.otimizacao.esseAjusteNaoPodeSer')), { code: 'vazio' });
      assertConsent(steps, options.consent);
      const pre = await system.preflight?.();
      if (pre && pre.platform && pre.platform !== 'win32') throw Object.assign(new Error(t('cortex.otimizacao.correcaoAutomaticaFuncionaWindows')), { code: 'plataforma' });
      if (pre?.busy) throw Object.assign(new Error(pre.busy), { code: 'ocupado' });
      await applySteps(system, steps, result, { mark, say, restorePoint: steps.some((step) => (RISK_RANK[step.risk] || 1) >= 2) });
      if (result.records.some((record) => record.kind === 'nic')) await system.waitNetwork?.();
      result.status = result.records.length ? 'completed' : 'aborted';
      if (!result.records.length) result.reason = Object.values(result.steps)[0]?.note || t('cortex.otimizacao.nadaFoiAplicado');
    } catch (error) {
      result.status = 'aborted';
      result.reason = String(error?.message || error).slice(0, 240);
      result.code = error?.code || 'erro';
    }
    result.endedAt = now();
    return result;
  }
  async function run(system, plan, options = {}) {
    const steps = (plan?.steps || []).filter((step) => step.selected && step.method !== 'manual' && step.method !== 'testar' && !step.blocked);
    const settings = { ...DEFAULTS, ...options };
    const emit = typeof options.emit === 'function' ? options.emit : () => {};
    const now = system.now || (() => Date.now());
    const signal = options.signal || {};
    const result = { startedAt: now(), endedAt: null, status: 'running', reason: null, before: null, after: null, comparison: {}, steps: {}, records: [], restore: null, lab: null, undone: [], rebootPending: false, log: [] };
    const say = (message) => { const entry = { t: now(), message }; result.log.push(entry); emit({ type: 'log', ...entry }); };
    const stage = (name, detail = '') => emit({ type: 'stage', stage: name, detail });
    const mark = (step, status, note = '') => { result.steps[step.id] = { status, note }; emit({ type: 'step', id: step.id, category: step.category, status, note }); };
    const cancelled = () => Boolean(signal.cancelled);
    const checkCancel = () => { if (cancelled()) throw Object.assign(new Error(signal.motivo || t('cortex.otimizacao.voceCancelouOtimizacao')), { code: 'cancelado' }); };
    let applied = false;

    const measure = async (side) => {
      const out = Object.fromEntries(METRICS.map((metric) => [metric.id, []]));
      for (let round = 0; round < settings.rounds; round += 1) {
        // Ordem alternada entre as rodadas: o calor de um teste não pesa sempre no mesmo.
        const order = round % 2 ? [...BENCHES].reverse() : BENCHES;
        for (const bench of order) {
          checkCancel();
          const score = await system.bench(bench).catch(() => null);
          if (finite(score)) out[bench].push(score);
        }
        const ping = await system.ping().catch(() => null);
        for (const key of ['gatewayMs', 'gatewayJitter', 'internetMs', 'internetJitter']) if (finite(ping?.[key])) out[key].push(ping[key]);
        emit({ type: 'measure', side, round: round + 1, rounds: settings.rounds });
      }
      return out;
    };

    try {
      stage('preparar', t('cortex.otimizacao.conferindoMedirDireito'));
      assertConsent(plan.steps || [], options.consent);
      const pre = await system.preflight();
      if (pre?.platform !== 'win32') throw Object.assign(new Error(t('cortex.otimizacao.otimizacaoAutomaticaFuncionaWindows')), { code: 'plataforma' });
      if (pre.busy) throw Object.assign(new Error(pre.busy), { code: 'ocupado' });
      if (pre.onBattery) throw Object.assign(new Error(t('cortex.otimizacao.liguePcTomadaBateriaMedicao')), { code: 'bateria' });
      if (finite(pre.cpuLoad) && pre.cpuLoad >= 50) throw Object.assign(new Error(t('cortex.otimizacao.processadorEstaOcupadoFecheProgramas', { cpuLoad: Math.round(pre.cpuLoad) })), { code: 'ocupado' });
      if (!steps.length) throw Object.assign(new Error(t('cortex.otimizacao.nadaMarcadoOtimizar')), { code: 'vazio' });
      say(plan.game ? tp('cortex.otimizacao.planoPassosJogo', steps.length, { game: plan.game.name }) : tp('cortex.otimizacao.planoPassos', steps.length));

      stage('antes', t('cortex.otimizacao.medindoPcComoEsta'));
      result.before = await measure('antes');
      say(t('cortex.otimizacao.medicaoAntesPronta'));

      const direct = steps.filter((step) => step.kind !== 'lab');
      if (direct.length) {
        checkCancel();
        const admin = direct.some((step) => step.admin);
        stage('aplicar', admin ? t('cortex.otimizacao.aplicandoWindowsVaiPedirPermissao') : t('cortex.otimizacao.aplicando'));
        await applySteps(system, direct, result, { mark, say, restorePoint: true });
        applied = true;
        if (result.records.some((record) => record.kind === 'nic')) {
          stage('rede', t('cortex.otimizacao.esperandoInternetVoltarPlacaRede'));
          const back = await system.waitNetwork();
          say(back ? t('cortex.otimizacao.internetVolta') : t('cortex.otimizacao.internetDemorouVoltarMedicaoRede'));
        }
      }

      const labStep = steps.find((step) => step.kind === 'lab');
      if (labStep) {
        checkCancel();
        stage('laboratorio', t('cortex.otimizacao.laboratorioMedindoAjustesEnergiaPares'));
        mark(labStep, 'rodando');
        try {
          const lab = await system.lab({ consent: options.consent, allowRisk: options.allowRisk || 'moderado', goal: options.goal || 'jogos', knobs: labStep.change.knobs, budgetMin: settings.labBudgetMin, maxArms: settings.labArms, signal });
          result.lab = lab;
          if (lab?.status === 'cancelled') checkCancel();
          if (lab?.adopted) { mark(labStep, 'feito', t('cortex.otimizacao.planoAdotado', { name: lab.adopted.name, gain: fmtNumber((lab.combination?.compositeDelta ?? 0) / 100, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }) })); }
          else mark(labStep, lab?.status === 'completed' ? 'sem-ganho' : 'falhou', lab?.status === 'completed' ? t('cortex.otimizacao.nenhumAjusteGanhouAlemRuido') : (lab?.reason || t('cortex.otimizacao.laboratorioParou')));
        } catch (error) {
          if (error?.code === 'cancelado') throw error;
          mark(labStep, 'falhou', String(error?.message || error).slice(0, 160));
        }
      }

      stage('depois', t('cortex.otimizacao.medindoNovoMesmoJeito'));
      result.after = await measure('depois');
      result.comparison = compareAll(result.before, result.after);

      /* Conferir: piorou além do ruído logo depois de mudanças que valem na hora? Confirma com mais uma medição e,
         se continuar pior, desfaz as suspeitas (rede para o que é de rede; o resto para o processador) e mede de novo. */
      const worse = Object.entries(result.comparison).filter(([, value]) => value.verdict === 'piorou').map(([id]) => id);
      const suspectsFor = (groups) => result.records.filter((record) => {
        if (!record.immediate || record.undone) return false;
        const network = ['nic', 'qos'].includes(record.kind);
        return (groups.has('rede') && network) || (groups.has('processador') && !network);
      });
      if (worse.length) {
        const groups = new Set(worse.map(groupOf));
        const suspects = suspectsFor(groups);
        if (suspects.length) {
          stage('conferir', t('cortex.otimizacao.algoPiorouConferindoNaoFoi'));
          const again = await measure('confirmacao');
          const confirm = compareAll(result.before, again);
          const still = worse.filter((id) => confirm[id]?.verdict === 'piorou');
          if (still.length) {
            const culprits = suspectsFor(new Set(still.map(groupOf)));
            say(tp('cortex.otimizacao.piorouVerdadeDesfazendoAjustesValem', culprits.length, { still: fmtList(still.map((id) => lowerFirst(METRIC.get(id).label))) }));
            const undo = await system.revert(culprits);
            for (const record of undo.records || []) {
              if (!record.ok) continue;
              const original = result.records.find((item) => item.id === record.id);
              if (original) { original.undone = true; result.undone.push(original.id); mark({ id: original.stepId, category: original.category }, 'desfeito', t('cortex.otimizacao.piorouMedicaoVoltouEra')); }
            }
            const final = await measure('depois-de-desfazer');
            result.after = final;
            result.comparison = compareAll(result.before, final);
          } else {
            say(t('cortex.otimizacao.segundaMedicaoDiferencaSumiuEra'));
            result.after = again;
            result.comparison = confirm;
          }
        }
      }
      result.status = 'completed';
    } catch (error) {
      result.status = error?.code === 'cancelado' ? 'cancelled' : 'aborted';
      result.reason = String(error?.message || error).slice(0, 240);
      result.code = error?.code || 'erro';
      say(result.reason);
    }
    if (applied && result.status === 'cancelled') say(t('cortex.otimizacao.jaFoiAplicadoContinuaDiario'));
    result.endedAt = now();
    stage('fim', result.status);
    emit({ type: 'done' });
    return result;
  }
  Object.assign(ctx, {
    BENCHES, DEFAULTS, METRIC, METRICS, assertConsent, compareAll, compareMetric, fix, groupOf, needsPhrase, run
  });
});
