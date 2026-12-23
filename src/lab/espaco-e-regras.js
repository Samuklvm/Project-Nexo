/*
 * Espaço de ajustes, objetivos e regras: parte de src/lab.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['lab/espaco-e-regras'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { LabSpace } = ctx;
  /** Espaço fechado de ajustes (src/lab-space.js). Nada fora daqui pode ser aplicado (validateStep). */
  const { SPACE, GROUPS, LINUX_SPACE } = LabSpace;
  const ALL = [...SPACE, ...LINUX_SPACE];
  const KNOB = new Map(ALL.map((knob) => [knob.id, knob]));
  const RISK_RANK = { baixo: 1, moderado: 2, alto: 3 };
  const NOVELTY_BONUS = { raro: 3, 'pouco-conhecido': 2, conhecido: 0 };
  /** Impacto esperado (0 a 3): decide a ordem das ideias nunca testadas, junto com o risco e a raridade. */
  const PRIOR = { perfepp: 3, boostmode: 3, minstate: 3, idledisable: 3, idlestatemax: 3, autonomous: 2, latperf: 2, mincores: 2, incpol: 2, boostpol: 2, aspm: 2, nvmeidle: 2, ahcilpm: 2,
    schedpolicy: 2, shortschedpolicy: 2, perfepp1: 2, cpconcurrency: 2, dectime: 2, perfcheck: 2, maxcores: 1, cooling: 1, cpulinux: 3, gamemode: 2, zramtipo: 2, pagecluster: 2, mglru: 2, agendadordisco: 1, diskidle: 0, distributeutil: 0, perfhistory: 1, heteropolicy: 1 };

  const BENCHES = ['single', 'multi', 'burst', 'frames', 'latency', 'timer', 'memory', 'aperto', 'disk', 'network'];
  const BENCH_LABEL = { get single() { return t('lab.regra.nucleo'); }, get multi() { return t('lab.regra.todosNucleos'); }, get burst() { return t('lab.regra.rajadasCurtasResposta'); }, get frames() { return t('lab.regra.ritmoQuadrosSimulacaoJogo'); }, get latency() { return t('lab.regra.latenciaAcordarNucleo'); },
    get timer() { return t('lab.regra.precisaoTimer'); }, get memory() { return t('lab.regra.latenciaMemoria'); }, get aperto() { return t('lab.regra.memoriaApertada'); }, get disk() { return t('lab.regra.discoGravacoesCurtasPausas'); }, get network() { return t('lab.regra.respostaRoteador'); } };
  /** Objetivo da sessão: o peso de cada teste no ganho composto. */
  const GOALS = {
    jogos: { get label() { return t('lab.regra.jogos'); }, weights: { single: 0.2, burst: 0.2, frames: 0.35, latency: 0.2, timer: 0.15, multi: 0.1, memory: 0.1, aperto: 0.1, disk: 0.1, network: 0.2 } },
    geral: { get label() { return t('lab.regra.usoGeral'); }, weights: { single: 0.2, multi: 0.2, burst: 0.2, frames: 0.1, latency: 0.15, timer: 0.05, memory: 0.1, aperto: 0.2, disk: 0.2, network: 0.1 } },
    pesado: { get label() { return t('lab.regra.trabalhoPesado'); }, weights: { multi: 0.5, single: 0.2, burst: 0.1, frames: 0.05, latency: 0.05, timer: 0.02, memory: 0.15, aperto: 0.2, disk: 0.15, network: 0.05 } },
    resposta: { get label() { return t('lab.regra.respostaInstantanea'); }, weights: { burst: 0.3, latency: 0.35, timer: 0.15, frames: 0.15, single: 0.1, memory: 0.05, aperto: 0.2, disk: 0.2, network: 0.2 } }
  };
  const DEFAULT_LIMITS = { maxTempC: 88, maxTempRiseC: 12, minEffectPct: 3, maxNoisePct: 12, settleMs: 1500, screenPairs: 2, pairs: 4, confirmPairs: 6, budgetMs: 20 * 60 * 1000,
    thermalTolC: 1.5, thermalSlopeCps: 0.08, thermalWaitMs: 120 * 1000, thermalAbort: false, bootstrapResamples: 2000, bootstrapAlpha: 0.05, bootstrapMinBlock: 4, bootstrapAdaptive: true, eta: 3 };
  /** TPE: fração das observações que conta como "boa" e meia-vida do esquecimento (medições antigas pesam menos). */
  const TPE_GAMMA = 0.25;
  const TPE_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;
  /** Medição feita com outro driver/Windows pesa só isto (prioriza o que foi medido no ambiente atual). */
  const TPE_OTHER_ENV = 0.25;
  const CONSENT_PHRASE = 'ENTENDO O RISCO';

  class GuardError extends Error {
    constructor(code, message, extra = {}) { super(message); this.name = 'GuardError'; this.code = code; Object.assign(this, extra); }
  }

  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const median = (list) => { const v = list.filter(finite).sort((a, b) => a - b); if (!v.length) { return null; } const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const round1 = (value) => Math.round(value * 10) / 10;
  const armKey = (arm) => `${arm.knob}=${arm.value}`;
  const comboKey = (keys) => `combo:${[...keys].sort((a, b) => (a < b ? -1 : Number(a > b))).join('+')}`;
  const valueLabel = (knob, value) => (knob.names?.[value] ? `${knob.names[value]}` : `${fmtNumber(value)}${knob.unit || ''}`);
  /** " (+1,2%)" depois do veredito, quando a medição deu um ganho ou uma perda. */
  /** Ganho com sinal, do jeito do idioma da tela: "+3,2%". */
  const signedPct = (value) => fmtNumber(value / 100, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
  /** O veredito por extenso (o código `verdict` é o que se compara e se guarda). */
  const VERDICT_TEXT = {
    get melhorou() { return t('lab.regra.vereditoMelhorou'); }, get piorou() { return t('lab.regra.vereditoPiorou'); }, get misto() { return t('lab.regra.vereditoMisto'); },
    get 'sem-diferenca'() { return t('lab.regra.vereditoSemDiferenca'); }, get inconclusivo() { return t('lab.regra.vereditoInconclusivo'); }, get recusado() { return t('lab.regra.vereditoRecusado'); }
  };
  const verdictText = (verdict) => VERDICT_TEXT[verdict] || String(verdict ?? '—');
  const deltaText = (outcome) => (finite(outcome?.compositeDelta) ? ` (${signedPct(outcome.compositeDelta)})` : '');
  /** Testes que medem o ajuste; `benchSupport` tira os que este PC não consegue rodar (ex.: rede sem roteador). */
  const benchesOf = (knob, benchSupport = null) => (knob?.affects || ['single', 'multi', 'burst']).filter((bench) => BENCHES.includes(bench) && (!benchSupport || benchSupport[bench] !== false));

  /** Valores que este PC aceita para o ajuste: o catálogo cortado pela faixa/índices que o próprio powercfg informou. */
  function supportedValues(knob, info) {
    if (!info) return knob.values;
    if (Array.isArray(info.indexes) && info.indexes.length) return knob.values.filter((value) => info.indexes.includes(value));
    if (finite(info.min) && finite(info.max)) return knob.values.filter((value) => value >= info.min && value <= info.max);
    if (Array.isArray(info.values)) return knob.values.filter((value) => info.values.includes(value));
    return knob.values;
  }

  /** Só valores do espaço fechado — ou o valor original deste PC, para poder voltar a ele. */
  function validateStep(knobId, value, baselineValue) {
    const knob = KNOB.get(knobId);
    if (!knob) throw new GuardError('fora-do-espaco', t('lab.regra.ajusteDesconhecido', { knobId: String(knobId).slice(0, 40) }));
    const max = finite(knob.max) ? Math.max(100, knob.max) : 100;
    const isBaseline = value === baselineValue && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
    if (!isBaseline && (!Number.isInteger(value) || value < 0 || value > max)) throw new GuardError('fora-do-espaco', t('lab.regra.valorInvalido', { label: knob.label }));
    if (!knob.values.includes(value) && !isBaseline) throw new GuardError('fora-do-espaco', t('lab.regra.naoFazParteEspacoRevisado', { knob: valueLabel(knob, value), label: knob.label }));
    return knob;
  }

  /**
   * TPE (Tree-structured Parzen Estimator) discreto e multivariado sobre a evidência guardada: cada observação é um
   * ajuste sozinho ou uma combinação (que carrega vários ajustes juntos, daí o "multivariado"). As observações são
   * ordenadas pelo ganho médio; o melhor quarto forma l(x) e o resto, g(x). Cada uma pesa pelo número de medições,
   * pelo esquecimento (meia-vida de 30 dias) e por ter sido medida no ambiente atual (driver de vídeo e Windows):
   * medição de outro driver pesa 1/4. Pontuação de um braço = log(l(x) / g(x)), com suavização de Laplace.
   */
  function tpeScores(evidence = {}, { envTag = null, now = Date.now() } = {}) {
    const obs = [];
    for (const [key, item] of Object.entries(evidence || {})) {
      if (!item || !item.n || !finite(item.mean)) continue;
      const arms = key.startsWith('combo:') ? key.slice(6).split('+') : [key];
      const age = finite(item.lastAt) ? Math.max(0, now - item.lastAt) : TPE_HALF_LIFE_MS;
      const env = envTag && item.env && item.env !== envTag ? TPE_OTHER_ENV : 1;
      obs.push({ arms, mean: item.mean, weight: Math.min(item.n, 10) * 0.5 ** (age / TPE_HALF_LIFE_MS) * env });
    }
    const scores = new Map();
    if (!obs.length) return scores;
    obs.sort((a, b) => b.mean - a.mean);
    const cut = Math.max(1, Math.ceil(obs.length * TPE_GAMMA));
    const tally = (list) => {
      const map = new Map();
      let total = 0;
      for (const item of list) { total += item.weight; for (const arm of item.arms) map.set(arm, (map.get(arm) || 0) + item.weight); }
      return { map, total };
    };
    const good = tally(obs.slice(0, cut));
    const bad = tally(obs.slice(cut));
    const keys = new Set(obs.flatMap((item) => item.arms));
    for (const key of keys) {
      const l = ((good.map.get(key) || 0) + 1) / (good.total + keys.size);
      const g = ((bad.map.get(key) || 0) + 1) / (bad.total + keys.size);
      scores.set(key, Math.log(l / g));
    }
    return scores;
  }

  /**
   * Escolhe as próximas ideias: primeiro o teste que parou no meio; depois as nunca testadas aqui (menor risco e mais promissoras primeiro), espalhadas
   * entre os grupos; depois pelo TPE (l(x)/g(x) da evidência, com esquecimento; o ganho médio desempata). Tabu fica de fora.
   * support: { id: { indexes | min/max } } lido do PC; hybrid: false tira os ajustes de núcleos de eficiência.
   * only: lista de ajustes (o Cortex pede um por vez); com ela, só esses viram braços. Sem ela (null), todos.
   * envTag: o ambiente atual (driver de vídeo + Windows), para o TPE dar mais peso ao que foi medido nele.
   */
  function chooseCandidates({ baseline = {}, evidence = {}, tabu = [], count = 4, allowRisk = 'moderado', support = null, hybrid = null, benchSupport = null, only = null, envTag = null, goal = 'geral', now = Date.now() } = {}) {
    const blocked = new Set(tabu);
    const wanted = Array.isArray(only) ? new Set(only.map(String)) : null;
    const maxRisk = RISK_RANK[allowRisk] || 1;
    const tpe = tpeScores(evidence, { envTag, now });
    const arms = [];
    for (const knob of ALL) {
      if (wanted && !wanted.has(knob.id)) continue;
      if (!finite(baseline[knob.id])) continue;
      if ((RISK_RANK[knob.risk] || 9) > maxRisk) continue;
      if (knob.hybrid && hybrid === false) continue;
      const benches = benchesOf(knob, benchSupport);
      if (!benches.length) continue; // nenhum teste deste PC enxerga o efeito: testar seria às cegas
      supportedValues(knob, support?.[knob.id]).forEach((value, index) => {
        if (value === baseline[knob.id]) return;
        const arm = { knob: knob.id, value };
        const key = armKey(arm);
        if (blocked.has(key)) return;
        const seen = evidence[key];
        const untested = !seen || !seen.n;
        // Um teste cortado no meio (a pessoa voltou ao PC) termina antes de qualquer ideia nova.
        const resumed = ctx.continua(seen, { goal, envTag, now, de: ctx.partida([knob.id], baseline) });
        const tpeScore = untested ? null : (tpe.get(key) ?? 0);
        const score = resumed ? 2000 : untested ? 1000 - (RISK_RANK[knob.risk] || 1) * 10 + (knob.prior ?? PRIOR[knob.id] ?? 1) * 4 + (NOVELTY_BONUS[knob.novelty] || 0) - index * 0.5 : tpeScore + (seen.mean || 0) * 0.01;
        arms.push({ ...arm, key, untested, ...(resumed ? { resumed } : {}), score, tpe: tpeScore === null ? null : round1(tpeScore), risk: knob.risk, group: knob.group, benches, novelty: untested ? 'inedito-aqui' : knob.novelty });
      });
    }
    arms.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    const picked = [];
    const usedKnobs = new Set();
    const perGroup = new Map();
    const limit = Math.max(1, Math.ceil(count / 5));
    // 1ª passada: um valor por ajuste, no máximo alguns por grupo (variedade); 2ª: um por ajuste; 3ª: o que sobrar.
    for (const arm of arms) { if (picked.length >= count) { break; } if (!usedKnobs.has(arm.knob) && (perGroup.get(arm.group) || 0) < limit) { picked.push(arm); usedKnobs.add(arm.knob); perGroup.set(arm.group, (perGroup.get(arm.group) || 0) + 1); } }
    for (const arm of arms) { if (picked.length >= count) { break; } if (!usedKnobs.has(arm.knob)) { picked.push(arm); usedKnobs.add(arm.knob); } }
    for (const arm of arms) { if (picked.length >= count) { break; } if (!picked.includes(arm)) picked.push(arm); }
    return picked;
  }

  /** Números do espaço neste PC: ajustes, opções (valores) e combinações possíveis (cada ajuste: original ou um valor). */
  function spaceStats({ baseline = null, support = null, hybrid = null, allowRisk = 'alto', platform = 'win32' } = {}) {
    const maxRisk = RISK_RANK[allowRisk] || 3;
    let knobs = 0;
    let options = 0;
    let log10 = 0;
    for (const knob of platform === 'linux' ? LINUX_SPACE : SPACE) {
      if (baseline && !finite(baseline[knob.id])) continue;
      if ((RISK_RANK[knob.risk] || 9) > maxRisk) continue;
      if (knob.hybrid && hybrid === false) continue;
      const values = supportedValues(knob, support?.[knob.id]).filter((value) => !baseline || value !== baseline[knob.id]);
      if (!values.length) continue;
      knobs += 1;
      options += values.length;
      log10 += Math.log10(values.length + 1);
    }
    return { knobs, options, log10: Math.round(log10 * 10) / 10, combinations: log10 < 15 ? Math.round(10 ** log10) : null };
  }

  /** Média corrente do ganho composto por ajuste; guardas e pioras contam à parte. */
  function updateEvidence(evidence, key, { delta = null, verdict = null, guard = false, env = null } = {}, now = Date.now()) {
    const previous = evidence[key] || { n: 0, mean: 0, wins: 0, losses: 0, guards: 0 };
    const next = { ...previous, lastAt: now, lastVerdict: guard ? 'guarda' : verdict };
    if (typeof env === 'string' && env) next.env = env.slice(0, 80);
    if (guard) next.guards += 1;
    if (finite(delta)) { next.n += 1; next.mean = previous.mean + (delta - previous.mean) / next.n; }
    if (verdict === 'melhorou') next.wins += 1;
    if (verdict === 'piorou' || verdict === 'misto') next.losses += 1;
    return { ...evidence, [key]: next };
  }

  /** Guardas avaliadas depois de CADA medição. */
  function evaluateGuards({ sample, startTemp, errorCount = 0, limits = DEFAULT_LIMITS }) {
    if (sample?.onBattery) return { ok: false, code: 'bateria', reason: t('lab.regra.pcPassouUsarBateriaTeste') };
    if (!finite(sample?.tempC)) return { ok: false, code: 'sem-temperatura', reason: t('lab.regra.leituraTemperaturaSumiuSemEla') };
    if (sample.tempC >= limits.maxTempC) return { ok: false, code: 'temperatura', reason: t('lab.regra.processadorChegouCLimiteC', { tempC: Math.round(sample.tempC), maxTempC: limits.maxTempC }) };
    // startTemp é a temperatura NORMAL deste mesmo teste no plano original (medida no aquecimento e no lado "base" de
    // cada par) — não a temperatura em repouso: rodar o teste já esquenta o processador, e isso não é culpa do ajuste.
    if (finite(startTemp) && sample.tempC - startTemp >= limits.maxTempRiseC) return { ok: false, code: 'aquecimento', reason: t('lab.regra.ajusteLigadoProcessadorFicouC', { tempC: Math.round(sample.tempC - startTemp), maxTempRiseC: limits.maxTempRiseC }) };
    if (errorCount > 0) return { ok: false, code: 'erros-windows', reason: tp('lab.regra.windowsRegistrouErros', errorCount) };
    return { ok: true };
  }

  /** Pré-condições. Consentimento reforçado: a pessoa digita a frase. */
  function assertRunnable(pre, consent) {
    if (!consent || consent.acknowledged !== true || String(consent.phrase || '').trim().toUpperCase() !== CONSENT_PHRASE) throw new GuardError('consentimento', t('lab.regra.iniciarMarqueAvisoDigite', { phrase: t('common.fraseRisco') }));
    if (!pre || !['win32', 'linux'].includes(pre.platform)) throw new GuardError('plataforma', t('lab.regra.laboratorioFuncionaWindowsLinux'));
    if (pre.pending) throw new GuardError('pendente', t('lab.regra.existeTesteAnteriorNaoTerminou'));
    if (pre.onBattery) throw new GuardError('bateria', t('lab.regra.liguePcTomadaLaboratorioNao'));
    if (!finite(pre.tempC)) throw new GuardError('sem-temperatura', t('lab.regra.semLeituraTemperaturaProcessadorLaboratorio'));
    if (pre.tempC >= 80) throw new GuardError('quente', t('lab.regra.processadorJaEstaCEspere', { tempC: Math.round(pre.tempC) }));
    if (finite(pre.cpuLoad) && pre.cpuLoad >= 50) throw new GuardError('ocupado', t('lab.regra.processadorEstaOcupadoFecheProgramas', { cpuLoad: Math.round(pre.cpuLoad) }));
    const available = ALL.filter((knob) => pre.knobs?.[knob.id]?.available);
    if (!available.length) throw new GuardError('sem-ajustes', t('lab.regra.estePcNaoExpoeNenhum'));
    return available.map((knob) => knob.id);
  }

  /**
   * Tamanho do bloco do bootstrap: raiz cúbica de n, mínimo 4 (Blueprints, Algoritmo 2). Adaptado ao lab (decisão de
   * 08/12/2026): com poucas medições, no máximo n/2, para haver pelo menos dois blocos. Com bloco >= n todo sorteio
   * repete a série inteira e o intervalo vira um ponto só.
   */
  function bootstrapBlock(n, limits = DEFAULT_LIMITS) {
    const block = Math.max(finite(limits.bootstrapMinBlock) ? limits.bootstrapMinBlock : 4, Math.round(Math.cbrt(n)));
    if (limits.bootstrapAdaptive === false) return Math.max(1, Math.min(block, n));
    return Math.max(1, Math.min(block, Math.floor(n / 2)));
  }

  /**
   * Veredito combinado entre os testes, coerente com o ganho composto (média ponderada pelo objetivo):
   *  - "melhorou" só com ganho composto positivo; "piorou" só com ganho composto negativo;
   *  - melhora num teste e piora real noutro de peso relevante = "misto" (troca, não ganho);
   *  - uma piora pequena num teste de peso baixo (< 15% do objetivo) não derruba um ganho claro: vira "melhorou" com o
   *    custo anotado. Antes, qualquer piora virava "piorou" mesmo com o total positivo ("+3%" e "piorou" na mesma linha).
   */
  function combine(results, weights = null, minEffectPct = DEFAULT_LIMITS.minEffectPct) {
    const entries = Object.entries(results);
    const verdicts = entries.map(([, result]) => result.verdict);
    const weightOf = (bench) => (weights ? (finite(weights[bench]) ? weights[bench] : 0.1) : 1);
    let sum = 0;
    let weight = 0;
    for (const [bench, result] of entries) {
      if (!finite(result.deltaPct)) continue;
      sum += result.deltaPct * weightOf(bench);
      weight += weightOf(bench);
    }
    const compositeDelta = weight > 0 ? round1(sum / weight) : null;
    // Limite inferior composto (média ponderada dos IC inferiores do bootstrap): é por ele que a eliminação sucessiva ordena.
    let lowSum = 0;
    let lowWeight = 0;
    for (const [bench, result] of entries) { if (finite(result.ciLow)) { lowSum += result.ciLow * weightOf(bench); lowWeight += weightOf(bench); } }
    const compositeLow = lowWeight > 0 ? round1(lowSum / lowWeight) : null;
    const gains = entries.filter(([, result]) => result.verdict === 'melhorou').map(([bench]) => bench);
    const losses = entries.filter(([, result]) => result.verdict === 'piorou').map(([bench]) => bench);
    const share = (list) => (weight > 0 ? list.reduce((total, bench) => total + weightOf(bench), 0) / weight : 0);
    const composite = finite(compositeDelta) ? compositeDelta : 0;
    let verdict = 'sem-diferenca';
    if (verdicts.every((v) => v === 'inconclusivo')) verdict = 'inconclusivo';
    else if (gains.length && losses.length) {
      if (share(losses) < 0.15 && composite >= minEffectPct) verdict = 'melhorou';
      else if (share(gains) < 0.15 && composite <= -minEffectPct) verdict = 'piorou';
      else verdict = 'misto';
    } else if (losses.length) verdict = composite < 0 ? 'piorou' : 'misto';
    else if (gains.length) verdict = composite > 0 ? 'melhorou' : 'sem-diferenca';
    return { verdict, compositeDelta, compositeLow, gains, losses };
  }

  /** Gerador determinístico (a mesma sessão sorteia as mesmas combinações; nos testes, resultado reproduzível). */
  function rng(seed) {
    let state = (Math.floor(Math.abs(seed)) % 2147483646) + 1;
    return () => { state = (state * 16807) % 2147483647; return (state - 1) / 2147483646; };
  }
  Object.assign(ctx, {
    ALL, BENCHES, BENCH_LABEL, CONSENT_PHRASE, DEFAULT_LIMITS, GOALS, GROUPS, GuardError, KNOB, LINUX_SPACE,
    RISK_RANK, SPACE, armKey, assertRunnable, benchesOf, bootstrapBlock, chooseCandidates, combine, comboKey,
    deltaText, evaluateGuards, finite, median, rng, round1, spaceStats, supportedValues, tpeScores, updateEvidence,
    signedPct, validateStep, valueLabel, verdictText
  });
});
