/*
 * A sessão do laboratório (run): parte de src/lab.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['lab/sessao'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, fmtNumber, fmtPercent } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const {
    DEFAULT_LIMITS, GOALS, GuardError, KNOB, applyConfig, armKey, assertRunnable, benchesOf, chooseCandidates,
    combine, comboKey, deltaText, evaluateGuards, finite, judge, median, rng, round1, spaceStats, updateEvidence,
    signedPct, valueLabel, verdictText
  } = ctx;
  async function run(system, options = {}) {
    const limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
    const goal = GOALS[options.goal] ? options.goal : 'geral';
    const { weights } = GOALS[goal];
    const emit = typeof options.emit === 'function' ? options.emit : () => {};
    const now = system.now || (() => Date.now());
    const signal = options.signal || {};
    const startedAt = now();
    const random = rng(startedAt || 1);
    const only = Array.isArray(options.onlyKnobs) ? options.onlyKnobs.map(String) : null;
    // Com onlyKnobs (o Cortex), combinação só quando ele pede (rodada do modo extremo); um ajuste por vez, nenhuma.
    const comboCount = Math.max(0, Math.min(8, Number.isInteger(options.combos) ? options.combos : only ? 0 : 2));
    const result = { riskSession: true, startedAt, endedAt: null, status: 'running', reason: null, autonomy: options.autonomy === 'autonomo' ? 'autonomo' : 'assistido', goal,
      restorePoint: null, baseline: null, arms: [], combos: [], combination: null, adopted: null, evidence: { ...(options.evidence || {}) }, tabu: [...(options.tabu || [])], log: [], restoreFailed: false, budgetHit: false, stats: null };
    const say = (message) => { const entry = { t: now(), message }; result.log.push(entry); emit({ type: 'log', ...entry }); };
    const stage = (name, detail = '') => emit({ type: 'stage', stage: name, detail });
    const checkCancel = () => { if (signal.cancelled) throw new GuardError('cancelado', signal.motivo || t('lab.sessao.voceCancelouTeste')); };
    const overBudget = () => now() - startedAt > limits.budgetMs;
    let began = false;
    let envTag = null;
    const current = {};
    /* Temperatura normal de cada teste no plano ORIGINAL (aquecimento + lado "base" dos pares). A guarda de aquecimento
       compara o candidato com ela — e não com a temperatura em repouso da pré-checagem, que fazia o teste abortar no
       aquecimento sem ter mudado nada. */
    const refTemp = {};
    const refFor = (bench) => {
      if (finite(refTemp[bench])) return refTemp[bench];
      const all = Object.values(refTemp).filter(finite);
      return all.length ? Math.max(...all) : null;
    };
    let lastTemp = null;
    /* Erros do Windows contados por janela (desde a última conferência), para culpar o ajuste que estava ligado. */
    let errorCursor = startedAt;
    result.thermal = { idle: null, reference: refTemp, spikes: 0, cooldowns: 0, target: null, unsettled: 0, rebased: 0 };
    /* Base térmica da sessão (Algoritmo 2): a temperatura estável depois do aquecimento. Antes de cada lado do A/B/B/A
       o lab espera voltar a ela, para o calor do lado anterior não pesar no seguinte. */
    let thermalTarget = null;

    /* `checkErrors`: a consulta ao log do Windows (um PowerShell) roda uma vez por lado do par, depois do último teste
       — não no meio dos benchmarks, onde pesaria na medição seguinte. */
    const measure = async (bench, arm, side = 'cand', checkErrors = true) => {
      checkCancel();
      const score = await system.bench(bench);
      let sample = await system.sample();
      let errorCount = 0;
      if (checkErrors) {
        const checkAt = now();
        errorCount = await system.errorEventsSince(errorCursor);
        errorCursor = checkAt;
      }
      const reference = side === 'cand' ? refFor(bench) : null;
      let guard = evaluateGuards({ sample, startTemp: reference, errorCount, limits });
      // Pico de um instante (sensor que pula) não é aquecimento: confere de novo depois de um respiro.
      if (!guard.ok && guard.code === 'aquecimento') {
        await system.sleep(1500);
        sample = await system.sample();
        guard = evaluateGuards({ sample, startTemp: reference, errorCount: 0, limits });
        if (guard.ok) result.thermal.spikes += 1;
      }
      if (!guard.ok) throw new GuardError(guard.code, guard.reason, { arm: side === 'cand' || guard.code === 'erros-windows' ? arm : null, side, bench });
      if (side !== 'cand' && finite(sample.tempC)) refTemp[bench] = Math.max(finite(refTemp[bench]) ? refTemp[bench] : -Infinity, sample.tempC);
      lastTemp = finite(sample.tempC) ? sample.tempC : lastTemp;
      return { score, tempC: sample.tempC };
    };
    /** Perto do limite absoluto, espera esfriar (até ~20 s) antes de medir, em vez de abortar por calor acumulado. */
    const coolDown = async () => {
      if (!finite(lastTemp) || lastTemp < limits.maxTempC - 8) return;
      result.thermal.cooldowns += 1;
      for (let i = 0; i < 10; i += 1) {
        checkCancel();
        await system.sleep(2000);
        const sample = await system.sample();
        lastTemp = finite(sample?.tempC) ? sample.tempC : lastTemp;
        if (!finite(lastTemp) || lastTemp < limits.maxTempC - 10) return;
      }
    };

    /** Espera a temperatura parar de mudar (inclinação <= 0,08 °C/s, até 2 min) e devolve a leitura estável. */
    const stableTemp = async () => {
      const deadline = now() + limits.thermalWaitMs;
      let prev = await system.sample();
      if (!finite(prev?.tempC)) return null;
      for (;;) {
        checkCancel();
        await system.sleep(2000);
        const curr = await system.sample();
        if (!finite(curr?.tempC)) return prev.tempC;
        if (Math.abs(curr.tempC - prev.tempC) / 2 <= limits.thermalSlopeCps || now() >= deadline) return curr.tempC;
        prev = curr;
      }
    };
    /**
     * Normalização térmica (Blueprints, Algoritmo 2, waitForThermalBaseline): espera a temperatura voltar à base
     * (±1,5 °C) e parar de mudar (<= 0,08 °C/s), por até 2 min. Adaptado (decisão de 08/12/2026): se não assentar, esse
     * lado conta como ruidoso em vez de parar a sessão (thermalAbort: true volta ao Blueprint puro). Mais frio que a
     * base e estável: a base do PC desceu (a sala esfriou) e passa a ser a nova base.
     */
    const thermalSettle = async () => {
      if (!finite(thermalTarget)) return true;
      const deadline = now() + limits.thermalWaitMs;
      let prev = await system.sample();
      if (!finite(prev?.tempC)) return true; // sem leitura, a guarda de temperatura já para o teste na medição
      for (;;) {
        checkCancel();
        await system.sleep(2000);
        const curr = await system.sample();
        if (!finite(curr?.tempC)) return true;
        lastTemp = curr.tempC;
        if (Math.abs(curr.tempC - prev.tempC) / 2 <= limits.thermalSlopeCps) {
          if (Math.abs(curr.tempC - thermalTarget) <= limits.thermalTolC) return true;
          if (curr.tempC < thermalTarget - limits.thermalTolC) { thermalTarget = curr.tempC; result.thermal.target = round1(curr.tempC); result.thermal.rebased += 1; return true; }
        }
        prev = curr;
        if (now() >= deadline) break;
      }
      result.thermal.unsettled += 1;
      if (limits.thermalAbort) throw new GuardError('termica-instavel', t('lab.sessao.temperaturaNaoVoltouBaseC', { thermalTarget: Math.round(thermalTarget), thermalWaitMs: Math.round(limits.thermalWaitMs / 1000) }));
      return false;
    };

    /**
     * Blocos A/B/B/A (base, candidato, candidato, base): cada dois pares formam um bloco contrabalanceado, e o número
     * de pares é sempre par, para o aquecimento e a deriva ao longo do teste se anularem por inteiro. A temperatura
     * volta à base sempre que o lado muda (antes de A1, B1 e A2, como no Algoritmo 2). `previous` junta medições de
     * uma rodada anterior do mesmo teste (a eliminação sucessiva aumenta a fidelidade de quem sobrevive).
     */
    const abTest = async (config, requested, arm, benches, label, previous = null) => {
      const pairs = Math.max(2, requested + (requested % 2));
      const base = previous?.raw.base || Object.fromEntries(benches.map((bench) => [bench, []]));
      const cand = previous?.raw.cand || Object.fromEntries(benches.map((bench) => [bench, []]));
      const temps = previous?.raw.temps || { base: [], cand: [] };
      const offset = previous?.pairsDone || 0;
      let noisy = previous?.noisy || 0;
      let sides = previous?.sides || 0;
      let prevSide = null;
      for (let i = 0; i < pairs; i += 1) {
        // Bloco A/B/B/A: par par = base→candidato, par ímpar = candidato→base.
        const order = (offset + i) % 2 === 0 ? ['base', 'cand'] : ['cand', 'base'];
        for (const side of order) {
          await applyConfig(system, current, side === 'base' ? result.baseline : config, result.baseline, side === 'cand' ? arm : null);
          await system.sleep(limits.settleMs);
          await coolDown();
          sides += 1;
          let disturbed = false;
          if (side !== prevSide && !(await thermalSettle())) disturbed = true;
          prevSide = side;
          // Outro programa pesando no processador estragaria a medição: espera ele sossegar (até alguns segundos).
          if (typeof system.quiet === 'function') { const calm = await system.quiet(); if (calm && calm.ok === false) disturbed = true; }
          if (disturbed) { noisy += 1; result.noisy = (result.noisy || 0) + 1; }
          for (const [index, bench] of benches.entries()) {
            const reading = await measure(bench, arm, side, index === benches.length - 1);
            (side === 'base' ? base : cand)[bench].push(reading.score);
            temps[side].push(reading.tempC);
          }
        }
        emit({ type: 'trial', arm: label, pair: i + 1, pairs, block: Math.floor((offset + i) / 2) + 1 });
      }
      const results = Object.fromEntries(benches.map((bench) => [bench, judge(base[bench], cand[bench], limits)]));
      // Mais da metade das medições com outro programa pesando: o resultado não vale (nem para o bem, nem para o mal).
      if (noisy * 2 > sides) for (const bench of benches) results[bench] = { ...results[bench], verdict: 'inconclusivo', confidence: 'baixa', reason: t('lab.sessao.outroProgramaUsouProcessadorOu') };
      // Diferença de temperatura do MESMO teste com e sem o ajuste (os dois lados já estão aquecidos).
      const tempDelta = finite(median(temps.cand)) && finite(median(temps.base)) ? round1(median(temps.cand) - median(temps.base)) : null;
      return { results, tempDelta, noisy, ...combine(results, weights, limits.minEffectPct), raw: { base, cand, temps }, pairsDone: offset + pairs, blocks: (offset + pairs) / 2, sides, noisyRaw: noisy };
    };
    const strip = ({ raw, noisyRaw, sides, ...rest }) => rest;
    const describe = (keys) => keys.map((key) => { const [id, value] = key.split('='); const knob = KNOB.get(id); return `${knob?.label || id} → ${knob ? valueLabel(knob, Number(value)) : value}`; }).join(' + ');
    const resultText = (outcome) => `${verdictText(outcome.verdict)}${deltaText(outcome)}`;
    const configOf = (keys) => { const config = { ...result.baseline }; for (const key of keys) { const [id, value] = key.split('='); config[id] = Number(value); } return config; };
    const benchesFor = (keys) => [...new Set(keys.flatMap((key) => benchesOf(KNOB.get(key.split('=')[0]), benchSupportRef.value)))];
    const benchSupportRef = { value: null };

    try {
      stage('preflight', t('lab.sessao.conferindoSeguroComecar'));
      const pre = await system.preflight();
      const available = assertRunnable(pre, options.consent);
      result.thermal.idle = pre.tempC;
      lastTemp = pre.tempC;
      const support = Object.fromEntries(Object.entries(pre.knobs || {}).filter(([, info]) => info?.available));
      const benchSupport = pre.benches || null;
      benchSupportRef.value = benchSupport;
      const load = finite(pre.cpuLoad) ? fmtPercent(Math.round(pre.cpuLoad) / 100) : '?';
      const checked = { tempC: Math.round(pre.tempC), load, available: available.length, label: GOALS[goal].label };
      say(pre.hybrid === true ? t('lab.sessao.preChecagemOkHibrido', checked) : t('lab.sessao.preChecagemOkTomadaC', checked));

      stage('ponto', t('lab.sessao.criandoPontoRestauracaoWindows'));
      checkCancel();
      result.restorePoint = await system.createRestorePoint();
      if (result.restorePoint?.ok) say(result.restorePoint.created ? t('lab.sessao.pontoRestauracaoCriado') : t('lab.sessao.pontoRestauracao', { note: result.restorePoint.note || t('lab.sessao.usandoRecente') }));
      else if (options.requireRestorePoint !== false) throw new GuardError('sem-ponto', t('lab.sessao.semPontoRestauracaoTesteNao', { note: result.restorePoint?.note || t('lab.sessao.motivoDesconhecido') }));
      else say(t('lab.sessao.seguindoSemPontoRestauracaoComo', { note: result.restorePoint?.note || t('lab.sessao.falhou') }));

      stage('preparar', t('lab.sessao.clonandoPlanoEnergiaAmbienteTestes'));
      checkCancel();
      began = true;
      await system.begin();
      result.baseline = await system.readConfig();
      Object.assign(current, result.baseline);
      result.stats = spaceStats({ baseline: result.baseline, support, hybrid: pre.hybrid ?? null, allowRisk: options.allowRisk || 'moderado', platform: pre.platform });
      say(t('lab.sessao.ambienteTestesProntoCloneSeu', { knobs: result.stats.knobs, options: result.stats.options, log10: result.stats.log10 }));

      envTag = typeof options.envTag === 'string' && options.envTag ? options.envTag.slice(0, 80) : typeof pre.env === 'string' && pre.env ? pre.env.slice(0, 80) : null;
      result.env = envTag;
      const candidates = chooseCandidates({ baseline: result.baseline, evidence: result.evidence, tabu: result.tabu, count: Math.max(1, Math.min(48, options.maxArms || 4)), allowRisk: options.allowRisk || 'moderado', support, hybrid: pre.hybrid ?? null, benchSupport, only, envTag, now: now() });
      const sessionBenches = [...new Set(candidates.flatMap((arm) => arm.benches))];
      stage('aquecer', t('lab.sessao.aquecendoEstabilizarMedicao'));
      // Aquecimento no plano original: só as guardas absolutas valem aqui; o que ele medir vira o "normal" de cada teste.
      const warmBenches = sessionBenches.length ? sessionBenches : ['single'];
      for (const [index, bench] of warmBenches.entries()) await measure(bench, null, 'warm', index === warmBenches.length - 1);
      const warm = Object.values(refTemp).filter(finite);
      if (warm.length) say(t('lab.sessao.aquecidoCTestesPlanoOriginal', { max: Math.round(Math.max(...warm)), tempC: Math.round(pre.tempC) }));
      thermalTarget = await stableTemp();
      result.thermal.target = finite(thermalTarget) ? round1(thermalTarget) : null;
      if (finite(thermalTarget)) say(t('lab.sessao.baseTermicaCAntesCada', { thermalTarget: Math.round(thermalTarget), tolerance: fmtNumber(limits.thermalTolC) }));
      const armLabel = (arm) => { const name = describe([arm.key]); return arm.untested ? t('lab.sessao.ineditoAqui', { arm: name }) : name; };
      say(candidates.length ? t('lab.sessao.ideiasEscolhidasHoje', { candidates: candidates.map(armLabel).join('; ') }) : t('lab.sessao.nenhumaIdeiaNovaTudoEspaco'));

      /*
       * Eliminação sucessiva (Successive Halving, eta = 3) sobre as propostas do TPE (Blueprints, Laboratório Profundo):
       * na rodada 0 todos ganham um bloco A/B/B/A (2 pares); a cada rodada só o melhor terço (pelo IC inferior do
       * bootstrap, entre os que prometem ganho) segue, com a fidelidade multiplicada por eta até o teto de pares.
       */
      const screenPairs = Math.min(limits.screenPairs, limits.pairs);
      const eta = Math.max(2, Math.round(limits.eta || 3));
      const screened = [];
      for (const arm of candidates) {
        if (overBudget()) { result.budgetHit = true; say(t('lab.sessao.tempoMaximoSessaoAtingidoRestante')); break; }
        const knob = KNOB.get(arm.knob);
        stage('testar', `${knob.label}: ${valueLabel(knob, result.baseline[arm.knob])} → ${valueLabel(knob, arm.value)}`);
        const config = { ...result.baseline, [arm.knob]: arm.value };
        let outcome;
        try { outcome = await abTest(config, screenPairs, arm, arm.benches, arm.key); }
        catch (error) {
          if (!(error instanceof GuardError) || error.code !== 'recusado') throw error;
          // O PC recusou o valor: vira tabu e a sessão segue com a próxima ideia (o plano volta ao original antes).
          if (!result.tabu.includes(arm.key)) result.tabu.push(arm.key);
          result.evidence = updateEvidence(result.evidence, arm.key, { guard: true, env: envTag }, now());
          const refused = { key: arm.key, knob: arm.knob, group: knob.group, value: arm.value, from: result.baseline[arm.knob], label: knob.label, valueLabel: valueLabel(knob, arm.value), fromLabel: valueLabel(knob, result.baseline[arm.knob]), risk: knob.risk, novelty: arm.novelty, benches: arm.benches, verdict: 'recusado', compositeDelta: null, tempDelta: null, results: {}, reason: error.message };
          result.arms.push(refused);
          emit({ type: 'arm', arm: refused });
          say(t('lab.sessao.naoSeraMaisTentadoNeste', { label: knob.label, knob: valueLabel(knob, arm.value), message: error.message }));
          await applyConfig(system, current, result.baseline, result.baseline);
          continue;
        }
        screened.push({ arm, knob, config, outcome, rung: 0 });
      }
      const promising = (outcome) => outcome.verdict === 'melhorou' || (finite(outcome.compositeDelta) && outcome.compositeDelta > limits.minEffectPct / 2 && outcome.verdict !== 'piorou');
      const rankOf = (outcome) => (finite(outcome.compositeLow) ? outcome.compositeLow : finite(outcome.compositeDelta) ? outcome.compositeDelta : -Infinity);
      const maxRungs = Math.max(2, Math.floor(Math.log(Math.max(1, screened.length)) / Math.log(eta)) + 1);
      let entered = screened.length;
      let alive = screened;
      for (let rung = 1; rung < maxRungs && alive.length && !overBudget(); rung += 1) {
        const target = Math.min(limits.pairs, screenPairs * eta ** rung);
        const keep = alive.filter((item) => promising(item.outcome) && item.outcome.pairsDone < target)
          .sort((a, b) => rankOf(b.outcome) - rankOf(a.outcome))
          .slice(0, Math.max(1, Math.floor(entered / eta)));
        if (!keep.length) break;
        const cut = { rung: rung + 1, keep: keep.length, entered, target: target + (target % 2) };
        say(keep.length < entered ? t('lab.sessao.eliminacaoSucessivaMelhorTerco', cut) : t('lab.sessao.eliminacaoSucessivaRodadaSeguemAgora', cut));
        for (const item of keep) {
          if (overBudget()) { result.budgetHit = true; break; }
          stage('testar', t('lab.sessao.maisMedicoesRodada', { label: item.knob.label, rung: rung + 1 }));
          item.outcome = await abTest(item.config, target - item.outcome.pairsDone, item.arm, item.arm.benches, item.arm.key, item.outcome);
          item.rung = rung;
        }
        entered = keep.length;
        alive = keep;
      }
      for (const { arm, knob, outcome, rung } of screened) {
        const record = { key: arm.key, knob: arm.knob, group: knob.group, value: arm.value, from: result.baseline[arm.knob], label: knob.label, valueLabel: valueLabel(knob, arm.value), fromLabel: valueLabel(knob, result.baseline[arm.knob]), risk: knob.risk, novelty: arm.novelty, benches: arm.benches, rung, ...strip(outcome) };
        result.arms.push(record);
        result.evidence = updateEvidence(result.evidence, arm.key, { delta: outcome.compositeDelta, verdict: outcome.verdict, env: envTag }, now());
        emit({ type: 'arm', arm: record });
        const details = [resultText(outcome)];
        if (outcome.pairsDone > screenPairs) details.push(t('lab.sessao.comPares', { pairs: outcome.pairsDone }));
        if (finite(outcome.compositeLow) && outcome.verdict === 'melhorou') details.push(t('lab.sessao.piorCasoProvavel', { low: signedPct(outcome.compositeLow) }));
        say(t('lab.sessao.resultadoAjuste', { label: knob.label, value: record.valueLabel, result: details.join('; ') }));
      }

      const winners = new Map();
      for (const arm of result.arms) {
        if (arm.verdict !== 'melhorou') continue;
        const best = winners.get(arm.knob);
        if (!best || arm.compositeDelta > best.compositeDelta) winners.set(arm.knob, arm);
      }
      const chosen = [...winners.values()].sort((a, b) => b.compositeDelta - a.compositeDelta).slice(0, 4);

      /* Combinações inéditas: ajustes que, sozinhos, deram sinal de ganho (ou ficaram neutros) podem render juntos.
         Na exploração radical, entram também ajustes que ninguém testou neste PC, de grupos diferentes. */
      const pool = result.arms.filter((arm) => ['melhorou', 'sem-diferenca'].includes(arm.verdict) && finite(arm.compositeDelta) && arm.compositeDelta > 0).sort((a, b) => b.compositeDelta - a.compositeDelta);
      const wildPool = options.wild && !only ? chooseCandidates({ baseline: result.baseline, evidence: result.evidence, tabu: result.tabu, count: 24, allowRisk: options.allowRisk || 'moderado', support, hybrid: pre.hybrid ?? null, benchSupport, envTag, now: now() }).filter((arm) => arm.untested) : [];
      const tried = new Set([...Object.keys(result.evidence).filter((key) => key.startsWith('combo:') && result.evidence[key]?.n), ...result.tabu]);
      const chosenKey = chosen.length > 1 ? comboKey(chosen.map((arm) => arm.key)) : null;
      const novel = [];
      for (let attempt = 0; attempt < 60 && novel.length < comboCount; attempt += 1) {
        const source = [...pool.map((arm) => ({ key: arm.key, knob: arm.knob, group: arm.group })), ...wildPool.map((arm) => ({ key: arm.key, knob: arm.knob, group: arm.group }))];
        if (source.length < 2) break;
        const size = Math.min(source.length, 2 + Math.floor(random() * 3));
        const keys = [];
        const knobs = new Set();
        for (let tries = 0; tries < 20 && keys.length < size; tries += 1) {
          const item = source[Math.floor(random() * source.length)];
          if (knobs.has(item.knob)) continue;
          knobs.add(item.knob); keys.push(item.key);
        }
        if (keys.length < 2) continue;
        const key = comboKey(keys);
        if (key === chosenKey || tried.has(key) || novel.some((combo) => combo.key === key)) continue;
        novel.push({ key, keys, wild: keys.some((k) => wildPool.some((arm) => arm.key === k)) });
      }
      for (const combo of novel) {
        if (overBudget()) { result.budgetHit = true; say(t('lab.sessao.tempoMaximoAtingidoAntesTerminar')); break; }
        stage('combinar', t('lab.sessao.combinacaoInedita', { keys: describe(combo.keys) }));
        const outcome = await abTest(configOf(combo.keys), limits.pairs, { knob: 'combo', value: 0, comboKey: combo.key }, benchesFor(combo.keys), 'combinacao');
        const record = { key: combo.key, keys: combo.keys, wild: combo.wild, label: describe(combo.keys), ...strip(outcome) };
        result.combos.push(record);
        result.evidence = updateEvidence(result.evidence, combo.key, { delta: outcome.compositeDelta, verdict: outcome.verdict, env: envTag }, now());
        emit({ type: 'combo', combo: record });
        say(t('lab.sessao.combinacaoInedita2', { keys: describe(combo.keys), result: resultText(outcome) }));
      }

      /* Confirmação: a melhor candidata (os vencedores juntos e/ou a melhor combinação inédita) com 5 pares. */
      const finalists = [];
      if (chosen.length) finalists.push({ keys: chosen.map((arm) => arm.key), expected: Math.max(...chosen.map((arm) => arm.compositeDelta)) });
      const [bestNovel] = result.combos.filter((combo) => combo.verdict === 'melhorou').sort((a, b) => b.compositeDelta - a.compositeDelta);
      if (bestNovel && (!finalists.length || bestNovel.compositeDelta > finalists[0].expected)) finalists.push({ keys: bestNovel.keys, expected: bestNovel.compositeDelta });
      for (const finalist of finalists) {
        if (result.budgetHit || overBudget()) { result.budgetHit = true; break; }
        stage('confirmar', finalist.keys.length > 1 ? t('lab.sessao.confirmandoCombinacao', { count: finalist.keys.length, pairs: limits.confirmPairs }) : t('lab.sessao.confirmandoMelhorAjuste', { pairs: limits.confirmPairs }));
        const outcome = strip(await abTest(configOf(finalist.keys), limits.confirmPairs, null, benchesFor(finalist.keys), 'combinacao'));
        const confirmed = { config: configOf(finalist.keys), knobs: finalist.keys, replicates: outcome.pairsDone, ...outcome };
        if (finalist.keys.length > 1) result.evidence = updateEvidence(result.evidence, comboKey(finalist.keys), { delta: outcome.compositeDelta, verdict: outcome.verdict, env: envTag }, now());
        emit({ type: 'combination', combination: confirmed });
        say(t('lab.sessao.confirmacao', { keys: describe(finalist.keys), result: resultText(outcome) }));
        const better = !result.combination || (confirmed.verdict === 'melhorou' && (result.combination.verdict !== 'melhorou' || confirmed.compositeDelta > result.combination.compositeDelta));
        if (better) result.combination = confirmed;
      }
      result.status = 'completed';
    } catch (error) {
      if (error instanceof GuardError) {
        result.status = error.code === 'cancelado' ? 'cancelled' : 'aborted';
        result.reason = error.message;
        result.guard = error.code;
        if (error.arm) {
          const key = error.arm.comboKey || armKey(error.arm);
          result.evidence = updateEvidence(result.evidence, key, { guard: true, env: envTag }, now());
          if (!result.tabu.includes(key)) result.tabu.push(key);
          say(error.arm.comboKey ? t('lab.sessao.guardaDisparadaDuranteEssaCombinacao', { message: error.message }) : t('lab.sessao.guardaDisparadaDuranteEsseAjuste', { arm: describe([key]), message: error.message }));
        } else say(error.message);
      } else {
        result.status = 'aborted';
        result.reason = t('lab.sessao.erroInesperado', { message: error?.message || error });
        say(result.reason);
      }
    } finally {
      if (began) {
        stage('restaurar', t('lab.sessao.voltandoPlanoOriginal'));
        try { const restored = await system.restore(); result.restoreFailed = !restored?.ok; }
        catch { result.restoreFailed = true; }
        say(result.restoreFailed ? t('lab.sessao.atencaoNaoConseguiVoltarPlano') : t('lab.sessao.planoOriginalVoltaCloneTestes'));
      }
    }

    if (began && !result.restoreFailed && result.status === 'completed' && result.combination?.verdict === 'melhorou' && result.autonomy === 'autonomo' && result.combination.replicates >= limits.confirmPairs) {
      try {
        result.adopted = await system.adopt(result.combination.config);
        say(t('lab.sessao.modoAutonomoCombinacaoConfirmadaFoi', { name: result.adopted?.name || 'Nexo — Ajustado' }));
      } catch (error) { say(t('lab.sessao.naoConseguiAdotarCombinacao', { message: error?.message || error })); }
    }
    if (began && !result.restoreFailed) { try { await system.finish(); } catch { /* a trava será limpa na recuperação */ } }
    result.endedAt = now();
    stage('fim', result.status);
    emit({ type: 'done', result });
    return result;
  }
  Object.assign(ctx, { run });
});
