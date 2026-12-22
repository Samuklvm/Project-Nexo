/*
 * Medição e veredito por bloco: parte de src/lab.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['lab/medicao'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { DEFAULT_LIMITS, GuardError, bootstrapBlock, finite, median, rng, round1, validateStep } = ctx;
  /**
   * Bootstrap circular por blocos da mediana das razões por par (Blueprints, Algoritmo 2): sorteia o início de cada
   * bloco, copia blocos seguidos dando a volta no fim da série, 2000 reamostras, IC de 95 %. Blocos preservam a
   * dependência entre pares vizinhos (o PC esquenta e esfria aos poucos). A semente sai dos próprios dados: a mesma
   * medição dá sempre o mesmo intervalo. Devolve o IC em %.
   */
  function blockBootstrap(values, limits = DEFAULT_LIMITS) {
    const n = values.length;
    const block = bootstrapBlock(n, limits);
    const resamples = Math.max(100, Math.min(20000, Math.round(limits.bootstrapResamples || 2000)));
    const alpha = finite(limits.bootstrapAlpha) && limits.bootstrapAlpha > 0 && limits.bootstrapAlpha < 1 ? limits.bootstrapAlpha : 0.05;
    const random = rng(values.reduce((acc, value, index) => (acc * 31 + Math.round(value * 1e6) + index) % 2147483647, 7));
    const stats = new Float64Array(resamples);
    const buffer = new Array(n);
    for (let r = 0; r < resamples; r += 1) {
      let write = 0;
      while (write < n) {
        const start = Math.floor(random() * n);
        for (let k = 0; k < block && write < n; k += 1) { buffer[write] = values[(start + k) % n]; write += 1; }
      }
      stats[r] = median(buffer);
    }
    stats.sort();
    const low = stats[Math.floor((alpha / 2) * resamples)];
    const high = stats[Math.min(resamples - 1, Math.floor((1 - alpha / 2) * resamples))];
    return { low: round1(low * 100), high: round1(high * 100), block, resamples };
  }

  /**
   * Compara pares intercalados (base, candidato). Ganho = mediana das razões por par; ruído = meia amplitude da base.
   * Exige consistência: a maioria dos pares precisa concordar com o sinal da mediana. Desde a 0.11.15 também exige o
   * bootstrap: "melhorou" só com o IC inferior > 0; "piorou" só com o IC superior < 0.
   */
  function judge(base, cand, limits = DEFAULT_LIMITS) {
    const pairs = [];
    for (let i = 0; i < Math.min(base.length, cand.length); i += 1) if (finite(base[i]) && finite(cand[i]) && base[i] > 0) pairs.push(cand[i] / base[i] - 1);
    const mb = median(base);
    const spread = base.filter(finite);
    const noisePct = mb && spread.length > 1 ? ((Math.max(...spread) - Math.min(...spread)) / 2 / mb) * 100 : null;
    if (pairs.length < 2 || !finite(noisePct)) return { verdict: 'inconclusivo', deltaPct: null, noisePct, consistency: null, confidence: 'baixa', pairs: pairs.length, reason: t('lab.medicao.medicoesInsuficientes') };
    const deltaPct = median(pairs) * 100;
    if (noisePct > limits.maxNoisePct) return { verdict: 'inconclusivo', deltaPct: round1(deltaPct), noisePct: round1(noisePct), consistency: null, confidence: 'baixa', pairs: pairs.length, reason: t('lab.medicao.ruidoAltoDemais') };
    const sign = Math.sign(deltaPct);
    const consistency = sign === 0 ? 0 : pairs.filter((value) => Math.sign(value) === sign).length / pairs.length;
    const threshold = Math.max(limits.minEffectPct, noisePct * 1.5);
    const ci = blockBootstrap(pairs, limits);
    let verdict = 'sem-diferenca';
    if (Math.abs(deltaPct) > threshold && consistency >= 2 / 3) {
      if (deltaPct > 0 && ci.low > 0) verdict = 'melhorou';
      else if (deltaPct < 0 && ci.high < 0) verdict = 'piorou';
    }
    const confidence = verdict === 'sem-diferenca' ? (pairs.length >= 5 ? 'media' : 'baixa') : pairs.length >= 5 && consistency === 1 ? 'alta' : 'media';
    return { verdict, deltaPct: round1(deltaPct), noisePct: round1(noisePct), consistency: round1(consistency), confidence, pairs: pairs.length, threshold: round1(threshold), ciLow: ci.low, ciHigh: ci.high, block: ci.block };
  }

  /**
   * Aplica só o que muda. Se o sistema recusar (ou aplicar pela metade), esquece o estado desses ajustes para a próxima
   * chamada aplicar tudo de novo — senão `current` diria que já está aplicado e a medição seguinte seria falsa.
   */
  async function applyConfig(system, current, target, baseline, arm = null) {
    const changes = [];
    for (const [id, value] of Object.entries(target)) {
      if (current[id] === value) continue;
      const knob = validateStep(id, value, baseline[id]);
      changes.push({ id, sub: knob.sub, setting: knob.setting, value });
    }
    if (!changes.length) return;
    try { await system.apply(changes); }
    catch (error) {
      for (const change of changes) delete current[change.id];
      if (arm) throw new GuardError('recusado', t('lab.medicao.windowsRecusouAjuste', { message: String(error?.message || error).slice(0, 160) }), { arm, soft: true });
      throw error;
    }
    for (const change of changes) current[change.id] = change.value;
  }
  Object.assign(ctx, { applyConfig, blockBootstrap, judge });
});
