/*
 * Execução: parte de src/optimizer.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['optimizer/execucao'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { CONSENT_PHRASE, RISK_RANK, finite, median, round1 } = ctx;
  /** Precisa da frase digitada? Sim quando há algo moderado ou alto marcado (inclusive o laboratório). */
  function needsPhrase(steps) {
    return steps.some((step) => step.selected && (RISK_RANK[step.risk] || 1) >= 2);
  }
  function assertConsent(steps, consent) {
    if (!consent || consent.acknowledged !== true) throw Object.assign(new Error('Confirme o aviso para começar.'), { code: 'consentimento' });
    if (needsPhrase(steps) && String(consent.phrase || '').trim().toUpperCase() !== CONSENT_PHRASE) throw Object.assign(new Error(`Há ajustes de risco moderado marcados: digite "${CONSENT_PHRASE}" para começar.`), { code: 'consentimento' });
  }

  /* ======================================================================================================
   * Medição antes e depois (sem alternar: o que precisa de administrador ou de reinício não dá para ligar e
   * desligar várias vezes). Ruído = maior meia amplitude dos dois lados; só conta o que passa dele com folga e
   * aparece na maioria das rodadas.
   * ==================================================================================================== */
  const METRICS = [
    { id: 'single', label: 'Um núcleo', unit: 'pts', better: 'up', min: 3, group: 'processador' },
    { id: 'multi', label: 'Todos os núcleos', unit: 'pts', better: 'up', min: 3, group: 'processador' },
    { id: 'burst', label: 'Resposta a rajadas', unit: 'pts', better: 'up', min: 4, group: 'processador' },
    { id: 'frames', label: 'Ritmo de quadros (simulação)', unit: 'pts', better: 'up', min: 4, group: 'processador' },
    { id: 'latency', label: 'Latência para acordar um núcleo', unit: 'pts', better: 'up', min: 5, group: 'processador' },
    { id: 'gatewayMs', label: 'Ping até o roteador', unit: 'ms', better: 'down', min: 10, floor: 0.6, group: 'rede' },
    { id: 'gatewayJitter', label: 'Variação do ping até o roteador', unit: 'ms', better: 'down', min: 15, floor: 0.4, group: 'rede' },
    { id: 'internetMs', label: 'Ping até a internet', unit: 'ms', better: 'down', min: 6, floor: 1.5, group: 'rede' },
    { id: 'internetJitter', label: 'Variação do ping até a internet', unit: 'ms', better: 'down', min: 15, floor: 0.8, group: 'rede' }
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
  const REBOOT_NOTE = { reiniciar: 'vale depois de reiniciar', sessao: 'vale depois de sair e entrar de novo no Windows' };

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
    if (outcome.restore?.ok) say(outcome.restore.created ? 'Ponto de restauração do Windows criado.' : `Ponto de restauração: ${outcome.restore.note || 'usando um recente'}.`);
    else if (outcome.restore) say(`Sem ponto de restauração (${outcome.restore.note || 'o Windows não criou'}); cada mudança continua no Diário com o valor anterior.`);
    if (outcome.declined) say('Você recusou a permissão do Windows: os ajustes que precisam de administrador ficaram de fora.');
    for (const record of outcome.records || []) {
      const step = steps.find((item) => item.id === record.stepId);
      if (!step) continue;
      if (record.ok) {
        const reboot = step.method === 'reiniciar' ? 'reiniciar' : step.reboot || 'nao';
        result.records.push({ ...record, kind: step.kind, category: step.category, title: step.title, risk: step.risk, reboot, immediate: IMMEDIATE.has(step.kind) || (step.kind === 'scan' && reboot === 'nao') });
        mark(step, 'feito', REBOOT_NOTE[reboot] || '');
      } else mark(step, 'falhou', record.error || (outcome.declined && step.admin ? 'sem a permissão do Windows' : 'o Windows recusou'));
    }
    for (const step of steps) if (!result.steps[step.id]) mark(step, 'falhou', 'não chegou a ser aplicado');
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
      if (!steps.length) throw Object.assign(new Error('Esse ajuste não pode ser feito daqui.'), { code: 'vazio' });
      assertConsent(steps, options.consent);
      const pre = await system.preflight?.();
      if (pre && pre.platform && pre.platform !== 'win32') throw Object.assign(new Error('A correção automática funciona no Windows.'), { code: 'plataforma' });
      if (pre?.busy) throw Object.assign(new Error(pre.busy), { code: 'ocupado' });
      await applySteps(system, steps, result, { mark, say, restorePoint: steps.some((step) => (RISK_RANK[step.risk] || 1) >= 2) });
      if (result.records.some((record) => record.kind === 'nic')) await system.waitNetwork?.();
      result.status = result.records.length ? 'completed' : 'aborted';
      if (!result.records.length) result.reason = Object.values(result.steps)[0]?.note || 'Nada foi aplicado.';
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
    const checkCancel = () => { if (cancelled()) throw Object.assign(new Error(signal.motivo || 'Você cancelou a otimização.'), { code: 'cancelado' }); };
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
      stage('preparar', 'Conferindo se dá para medir direito');
      assertConsent(plan.steps || [], options.consent);
      const pre = await system.preflight();
      if (pre?.platform !== 'win32') throw Object.assign(new Error('A otimização automática funciona no Windows.'), { code: 'plataforma' });
      if (pre.busy) throw Object.assign(new Error(pre.busy), { code: 'ocupado' });
      if (pre.onBattery) throw Object.assign(new Error('Ligue o PC na tomada: na bateria, a medição não vale (e o Windows segura o desempenho).'), { code: 'bateria' });
      if (finite(pre.cpuLoad) && pre.cpuLoad >= 50) throw Object.assign(new Error(`O processador está ${Math.round(pre.cpuLoad)}% ocupado. Feche programas pesados para a medição ser justa.`), { code: 'ocupado' });
      if (!steps.length) throw Object.assign(new Error('Nada marcado para otimizar.'), { code: 'vazio' });
      say(`Plano com ${steps.length} ${steps.length === 1 ? 'passo' : 'passos'}${plan.game ? ` (jogo: ${plan.game.name})` : ''}.`);

      stage('antes', 'Medindo o PC como está');
      result.before = await measure('antes');
      say('Medição de antes pronta.');

      const direct = steps.filter((step) => step.kind !== 'lab');
      if (direct.length) {
        checkCancel();
        const admin = direct.some((step) => step.admin);
        stage('aplicar', admin ? 'Aplicando (o Windows vai pedir permissão uma vez)' : 'Aplicando');
        await applySteps(system, direct, result, { mark, say, restorePoint: true });
        applied = true;
        if (result.records.some((record) => record.kind === 'nic')) {
          stage('rede', 'Esperando a internet voltar (a placa de rede reiniciou)');
          const back = await system.waitNetwork();
          say(back ? 'Internet de volta.' : 'A internet demorou para voltar; a medição de rede pode ficar de fora.');
        }
      }

      const labStep = steps.find((step) => step.kind === 'lab');
      if (labStep) {
        checkCancel();
        stage('laboratorio', 'Laboratório: medindo os ajustes de energia em pares');
        mark(labStep, 'rodando');
        try {
          const lab = await system.lab({ consent: options.consent, allowRisk: options.allowRisk || 'moderado', goal: options.goal || 'jogos', knobs: labStep.change.knobs, budgetMin: settings.labBudgetMin, maxArms: settings.labArms, signal });
          result.lab = lab;
          if (lab?.status === 'cancelled') checkCancel();
          if (lab?.adopted) { mark(labStep, 'feito', `plano "${lab.adopted.name}" adotado (${lab.combination?.compositeDelta > 0 ? '+' : ''}${String(lab.combination?.compositeDelta ?? 0).replace('.', ',')}%)`); }
          else mark(labStep, lab?.status === 'completed' ? 'sem-ganho' : 'falhou', lab?.status === 'completed' ? 'nenhum ajuste ganhou além do ruído; o plano ficou como estava' : (lab?.reason || 'o laboratório parou'));
        } catch (error) {
          if (error?.code === 'cancelado') throw error;
          mark(labStep, 'falhou', String(error?.message || error).slice(0, 160));
        }
      }

      stage('depois', 'Medindo de novo, do mesmo jeito');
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
          stage('conferir', 'Algo piorou: conferindo se não foi acaso');
          const again = await measure('confirmacao');
          const confirm = compareAll(result.before, again);
          const still = worse.filter((id) => confirm[id]?.verdict === 'piorou');
          if (still.length) {
            const culprits = suspectsFor(new Set(still.map(groupOf)));
            say(`Piorou de verdade: ${still.map((id) => METRIC.get(id).label.toLowerCase()).join(', ')}. Desfazendo ${culprits.length} ${culprits.length === 1 ? 'ajuste que vale na hora' : 'ajustes que valem na hora'}.`);
            const undo = await system.revert(culprits);
            for (const record of undo.records || []) {
              if (!record.ok) continue;
              const original = result.records.find((item) => item.id === record.id);
              if (original) { original.undone = true; result.undone.push(original.id); mark({ id: original.stepId, category: original.category }, 'desfeito', 'piorou na medição; voltou ao que era'); }
            }
            const final = await measure('depois-de-desfazer');
            result.after = final;
            result.comparison = compareAll(result.before, final);
          } else {
            say('Na segunda medição a diferença sumiu: era oscilação do PC, não o ajuste.');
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
    if (applied && result.status === 'cancelled') say('O que já foi aplicado continua no Diário, com "Reverter".');
    result.endedAt = now();
    stage('fim', result.status);
    emit({ type: 'done' });
    return result;
  }
  Object.assign(ctx, {
    BENCHES, DEFAULTS, METRIC, METRICS, assertConsent, compareAll, compareMetric, fix, groupOf, needsPhrase, run
  });
});
