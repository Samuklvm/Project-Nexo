/*
 * Laboratório do Nexo — "Otimização extrema (beta)".
 *
 * Um motor de experimentos autônomo, mas confinado:
 *  - só mexe num ESPAÇO FECHADO de ajustes reversíveis (configurações do processador num CLONE do plano de energia);
 *  - cada ideia é testada NA HORA, neste PC, com medição A/B intercalada contra o ruído medido — sem presunção nem boato;
 *  - guardas de segurança (bateria, temperatura, aquecimento, erros graves do Windows) abortam o teste no ato;
 *  - tudo volta ao estado original no fim, aconteça o que acontecer (finally); se a volta falhar, a trava fica
 *    para o Nexo recuperar na próxima abertura;
 *  - aprende entre execuções: guarda evidência por ajuste e escolhe o próximo com prioridade para o que nunca
 *    foi testado aqui e, depois, pelo critério UCB (ganho médio + bônus de incerteza); o que disparou guarda vira tabu.
 *
 * "Inédito" aqui significa honestamente "nunca testado NESTE computador" — combinações de ajustes ocultos que quase
 * ninguém mexe. O Nexo não gera comandos em tempo de execução: o sistema real é injetado (electron/lab-system.cjs).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lab-space.js'));
  else root.NexoLab = factory(root.NexoLabSpace);
})(typeof self !== 'undefined' ? self : this, function (LabSpace) {
  /** Espaço fechado de ajustes (src/lab-space.js). Nada fora daqui pode ser aplicado (validateStep). */
  const { SPACE, GROUPS, LINUX_SPACE } = LabSpace;
  const ALL = [...SPACE, ...LINUX_SPACE];
  const KNOB = new Map(ALL.map((knob) => [knob.id, knob]));
  const RISK_RANK = { baixo: 1, moderado: 2, alto: 3 };
  const NOVELTY_BONUS = { raro: 3, 'pouco-conhecido': 2, conhecido: 0 };
  /** Impacto esperado (0 a 3): decide a ordem das ideias nunca testadas, junto com o risco e a raridade. */
  const PRIOR = { perfepp: 3, boostmode: 3, minstate: 3, idledisable: 3, idlestatemax: 3, autonomous: 2, latperf: 2, mincores: 2, incpol: 2, boostpol: 2, aspm: 2, nvmeidle: 2, ahcilpm: 2,
    schedpolicy: 2, shortschedpolicy: 2, perfepp1: 2, cpconcurrency: 2, dectime: 2, perfcheck: 2, maxcores: 1, cooling: 1, diskidle: 0, distributeutil: 0, perfhistory: 1, heteropolicy: 1 };

  const BENCHES = ['single', 'multi', 'burst', 'frames', 'latency', 'timer', 'memory', 'disk', 'network'];
  const BENCH_LABEL = { single: 'um núcleo', multi: 'todos os núcleos', burst: 'rajadas curtas (resposta)', frames: 'ritmo de quadros (simulação de jogo)', latency: 'latência para acordar um núcleo',
    timer: 'precisão do timer', memory: 'latência da memória', disk: 'disco (gravações curtas com pausas)', network: 'resposta do roteador' };
  /** Objetivo da sessão: o peso de cada teste no ganho composto. */
  const GOALS = {
    jogos: { label: 'Jogos', weights: { single: 0.2, burst: 0.2, frames: 0.35, latency: 0.2, timer: 0.15, multi: 0.1, memory: 0.1, disk: 0.1, network: 0.2 } },
    geral: { label: 'Uso geral', weights: { single: 0.2, multi: 0.2, burst: 0.2, frames: 0.1, latency: 0.15, timer: 0.05, memory: 0.1, disk: 0.2, network: 0.1 } },
    pesado: { label: 'Trabalho pesado', weights: { multi: 0.5, single: 0.2, burst: 0.1, frames: 0.05, latency: 0.05, timer: 0.02, memory: 0.15, disk: 0.15, network: 0.05 } },
    resposta: { label: 'Resposta instantânea', weights: { burst: 0.3, latency: 0.35, timer: 0.15, frames: 0.15, single: 0.1, memory: 0.05, disk: 0.2, network: 0.2 } }
  };
  /* Pares sempre em número par: cada dois pares formam um bloco A/B/B/A completo (0.11.15). Normalização térmica,
     bootstrap circular por blocos e eliminação sucessiva seguem o Algoritmo 2 dos Blueprints (ver run e judge).
     thermalAbort/bootstrapAdaptive: adaptação ao lab do Nexo (poucas medições por teste); os valores do Blueprint
     puro são thermalAbort: true e bootstrapAdaptive: false. */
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
  const valueLabel = (knob, value) => (knob.names?.[value] ? `${knob.names[value]}` : `${String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${knob.unit || ''}`);
  /** " (+1,2%)" depois do veredito, quando a medição deu um ganho ou uma perda. */
  const deltaText = (outcome) => (finite(outcome?.compositeDelta) ? ` (${outcome.compositeDelta > 0 ? '+' : ''}${outcome.compositeDelta}%)` : '');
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
    if (!knob) throw new GuardError('fora-do-espaco', `Ajuste desconhecido: ${String(knobId).slice(0, 40)}.`);
    const max = finite(knob.max) ? Math.max(100, knob.max) : 100;
    const isBaseline = value === baselineValue && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
    if (!isBaseline && (!Number.isInteger(value) || value < 0 || value > max)) throw new GuardError('fora-do-espaco', `Valor inválido para ${knob.label}.`);
    if (!knob.values.includes(value) && !isBaseline) throw new GuardError('fora-do-espaco', `${valueLabel(knob, value)} não faz parte do espaço revisado de ${knob.label}.`);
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
   * Escolhe as próximas ideias: primeiro as nunca testadas aqui (menor risco e mais promissoras primeiro), espalhadas
   * entre os grupos; depois pelo TPE (l(x)/g(x) da evidência, com esquecimento; o ganho médio desempata). Tabu fica de fora.
   * support: { id: { indexes | min/max } } lido do PC; hybrid: false tira os ajustes de núcleos de eficiência.
   * only: lista de ajustes (o Cortex pede um por vez); com ela, só esses viram braços. Sem ela (null), todos.
   * envTag: o ambiente atual (driver de vídeo + Windows), para o TPE dar mais peso ao que foi medido nele.
   */
  function chooseCandidates({ baseline = {}, evidence = {}, tabu = [], count = 4, allowRisk = 'moderado', support = null, hybrid = null, benchSupport = null, only = null, envTag = null, now = Date.now() } = {}) {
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
        const tpeScore = untested ? null : (tpe.get(key) ?? 0);
        const score = untested ? 1000 - (RISK_RANK[knob.risk] || 1) * 10 + (knob.prior ?? PRIOR[knob.id] ?? 1) * 4 + (NOVELTY_BONUS[knob.novelty] || 0) - index * 0.5 : tpeScore + (seen.mean || 0) * 0.01;
        arms.push({ ...arm, key, untested, score, tpe: tpeScore === null ? null : round1(tpeScore), risk: knob.risk, group: knob.group, benches, novelty: untested ? 'inedito-aqui' : knob.novelty });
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
    if (sample?.onBattery) return { ok: false, code: 'bateria', reason: 'O PC passou a usar a bateria; o teste parou.' };
    if (!finite(sample?.tempC)) return { ok: false, code: 'sem-temperatura', reason: 'A leitura de temperatura sumiu; sem ela o laboratório não continua.' };
    if (sample.tempC >= limits.maxTempC) return { ok: false, code: 'temperatura', reason: `O processador chegou a ${Math.round(sample.tempC)} °C (limite ${limits.maxTempC} °C).` };
    // startTemp é a temperatura NORMAL deste mesmo teste no plano original (medida no aquecimento e no lado "base" de
    // cada par) — não a temperatura em repouso: rodar o teste já esquenta o processador, e isso não é culpa do ajuste.
    if (finite(startTemp) && sample.tempC - startTemp >= limits.maxTempRiseC) return { ok: false, code: 'aquecimento', reason: `Com o ajuste ligado, o processador ficou ${Math.round(sample.tempC - startTemp)} °C mais quente que o normal neste mesmo teste (limite ${limits.maxTempRiseC} °C).` };
    if (errorCount > 0) return { ok: false, code: 'erros-windows', reason: `O Windows registrou ${errorCount} erro(s) grave(s) de hardware, energia ou vídeo durante o teste.` };
    return { ok: true };
  }

  /** Pré-condições. Consentimento reforçado: a pessoa digita a frase. */
  function assertRunnable(pre, consent) {
    if (!consent || consent.acknowledged !== true || String(consent.phrase || '').trim().toUpperCase() !== CONSENT_PHRASE) throw new GuardError('consentimento', `Para iniciar, marque o aviso e digite "${CONSENT_PHRASE}".`);
    if (!pre || !['win32', 'linux'].includes(pre.platform)) throw new GuardError('plataforma', 'O laboratório funciona no Windows e no Linux.');
    if (pre.pending) throw new GuardError('pendente', 'Existe um teste anterior que não terminou. Use "Recuperar" antes de começar outro.');
    if (pre.onBattery) throw new GuardError('bateria', 'Ligue o PC na tomada: o laboratório não roda na bateria.');
    if (!finite(pre.tempC)) throw new GuardError('sem-temperatura', 'Sem leitura de temperatura do processador o laboratório não roda (é uma das guardas).');
    if (pre.tempC >= 80) throw new GuardError('quente', `O processador já está a ${Math.round(pre.tempC)} °C. Espere esfriar.`);
    if (finite(pre.cpuLoad) && pre.cpuLoad >= 50) throw new GuardError('ocupado', `O processador está ${Math.round(pre.cpuLoad)}% ocupado. Feche programas pesados para a medição ser justa.`);
    const available = ALL.filter((knob) => pre.knobs?.[knob.id]?.available);
    if (!available.length) throw new GuardError('sem-ajustes', 'Este PC não expõe nenhum dos ajustes do laboratório.');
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
    if (pairs.length < 2 || !finite(noisePct)) return { verdict: 'inconclusivo', deltaPct: null, noisePct, consistency: null, confidence: 'baixa', pairs: pairs.length, reason: 'medições insuficientes' };
    const deltaPct = median(pairs) * 100;
    if (noisePct > limits.maxNoisePct) return { verdict: 'inconclusivo', deltaPct: round1(deltaPct), noisePct: round1(noisePct), consistency: null, confidence: 'baixa', pairs: pairs.length, reason: 'ruído alto demais' };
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
      if (arm) throw new GuardError('recusado', `O Windows recusou o ajuste: ${String(error?.message || error).slice(0, 160)}`, { arm, soft: true });
      throw error;
    }
    for (const change of changes) current[change.id] = change.value;
  }

  /**
   * Executa uma sessão de risco. `system` é o adaptador do Windows (ou um simulado nos testes).
   * options: consent, autonomy ('assistido' | 'autonomo'), goal (jogos | geral | pesado | resposta), maxArms, combos,
   *          wild (exploração radical), limits, evidence, tabu, allowRisk, requireRestorePoint, signal ({ cancelled }), emit(event),
   *          onlyKnobs (só esses ajustes viram braços: é o lab como braço do Cortex; combinação só com combos explícito, a rodada do modo extremo)
   *
   * Etapas: pré-checagem → ponto de restauração → clone do plano → aquecimento e base térmica → triagem (um bloco
   * A/B/B/A) → eliminação sucessiva (o melhor terço ganha mais pares) → combinações inéditas → confirmação (6 pares,
   * 3 blocos) → restauração. Guardas depois de cada medição. envTag: o ambiente (driver de vídeo + Windows) para o TPE.
   */
  /* eslint-disable no-await-in-loop -- Sequencial de propósito: cada medição precisa da máquina só para ela (dois testes
     ao mesmo tempo disputariam o processador e o calor, e a comparação A/B perderia o sentido), e cada ajuste é aplicado,
     medido e desfeito antes do próximo. */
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
    const checkCancel = () => { if (signal.cancelled) throw new GuardError('cancelado', 'Você cancelou o teste.'); };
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
      if (limits.thermalAbort) throw new GuardError('termica-instavel', `A temperatura não voltou à base (${Math.round(thermalTarget)} °C) em ${Math.round(limits.thermalWaitMs / 1000)} s; o teste parou.`);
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
      if (noisy * 2 > sides) for (const bench of benches) results[bench] = { ...results[bench], verdict: 'inconclusivo', confidence: 'baixa', reason: 'outro programa usou o processador ou a temperatura não voltou à base durante a medição' };
      // Diferença de temperatura do MESMO teste com e sem o ajuste (os dois lados já estão aquecidos).
      const tempDelta = finite(median(temps.cand)) && finite(median(temps.base)) ? round1(median(temps.cand) - median(temps.base)) : null;
      return { results, tempDelta, noisy, ...combine(results, weights, limits.minEffectPct), raw: { base, cand, temps }, pairsDone: offset + pairs, blocks: (offset + pairs) / 2, sides, noisyRaw: noisy };
    };
    const strip = ({ raw, noisyRaw, sides, ...rest }) => rest;
    const describe = (keys) => keys.map((key) => { const [id, value] = key.split('='); const knob = KNOB.get(id); return `${knob?.label || id} → ${knob ? valueLabel(knob, Number(value)) : value}`; }).join(' + ');
    const configOf = (keys) => { const config = { ...result.baseline }; for (const key of keys) { const [id, value] = key.split('='); config[id] = Number(value); } return config; };
    const benchesFor = (keys) => [...new Set(keys.flatMap((key) => benchesOf(KNOB.get(key.split('=')[0]), benchSupportRef.value)))];
    const benchSupportRef = { value: null };

    try {
      stage('preflight', 'Conferindo se é seguro começar');
      const pre = await system.preflight();
      const available = assertRunnable(pre, options.consent);
      result.thermal.idle = pre.tempC;
      lastTemp = pre.tempC;
      const support = Object.fromEntries(Object.entries(pre.knobs || {}).filter(([, info]) => info?.available));
      const benchSupport = pre.benches || null;
      benchSupportRef.value = benchSupport;
      const load = finite(pre.cpuLoad) ? `${Math.round(pre.cpuLoad)}%` : '?';
      say(`Pré-checagem ok: na tomada, ${Math.round(pre.tempC)} °C, processador ${load} ocupado. Ajustes disponíveis neste PC: ${available.length}${pre.hybrid === true ? ' (processador híbrido)' : ''}. Objetivo: ${GOALS[goal].label}.`);

      stage('ponto', 'Criando ponto de restauração do Windows');
      checkCancel();
      result.restorePoint = await system.createRestorePoint();
      if (result.restorePoint?.ok) say(result.restorePoint.created ? 'Ponto de restauração criado.' : `Ponto de restauração: ${result.restorePoint.note || 'usando um recente'}.`);
      else if (options.requireRestorePoint !== false) throw new GuardError('sem-ponto', `Sem ponto de restauração o teste não começa (${result.restorePoint?.note || 'motivo desconhecido'}).`);
      else say(`Seguindo sem ponto de restauração, como você escolheu (${result.restorePoint?.note || 'falhou'}). O plano original continua intacto.`);

      stage('preparar', 'Clonando o plano de energia para o ambiente de testes');
      checkCancel();
      began = true;
      await system.begin();
      result.baseline = await system.readConfig();
      Object.assign(current, result.baseline);
      result.stats = spaceStats({ baseline: result.baseline, support, hybrid: pre.hybrid ?? null, allowRisk: options.allowRisk || 'moderado', platform: pre.platform });
      say(`Ambiente de testes pronto: um clone do seu plano, que é apagado no fim. ${result.stats.knobs} ajustes e ${result.stats.options} opções liberados para este PC (cerca de 10^${result.stats.log10} combinações possíveis).`);

      envTag = typeof options.envTag === 'string' && options.envTag ? options.envTag.slice(0, 80) : typeof pre.env === 'string' && pre.env ? pre.env.slice(0, 80) : null;
      result.env = envTag;
      const candidates = chooseCandidates({ baseline: result.baseline, evidence: result.evidence, tabu: result.tabu, count: Math.max(1, Math.min(48, options.maxArms || 4)), allowRisk: options.allowRisk || 'moderado', support, hybrid: pre.hybrid ?? null, benchSupport, only, envTag, now: now() });
      const sessionBenches = [...new Set(candidates.flatMap((arm) => arm.benches))];
      stage('aquecer', 'Aquecendo para estabilizar a medição');
      // Aquecimento no plano original: só as guardas absolutas valem aqui; o que ele medir vira o "normal" de cada teste.
      const warmBenches = sessionBenches.length ? sessionBenches : ['single'];
      for (const [index, bench] of warmBenches.entries()) await measure(bench, null, 'warm', index === warmBenches.length - 1);
      const warm = Object.values(refTemp).filter(finite);
      if (warm.length) say(`Aquecido: ${Math.round(Math.max(...warm))} °C nos testes com o plano original (em repouso estava ${Math.round(pre.tempC)} °C). A guarda de aquecimento compara cada ajuste com isso.`);
      thermalTarget = await stableTemp();
      result.thermal.target = finite(thermalTarget) ? round1(thermalTarget) : null;
      if (finite(thermalTarget)) say(`Base térmica: ${Math.round(thermalTarget)} °C. Antes de cada lado do A/B/B/A, o laboratório espera a temperatura voltar a ela (±${String(limits.thermalTolC).replace('.', ',')} °C).`);
      const armLabel = (arm) => `${KNOB.get(arm.knob).label} → ${valueLabel(KNOB.get(arm.knob), arm.value)}${arm.untested ? ' (inédito aqui)' : ''}`;
      say(candidates.length ? `Ideias escolhidas para hoje: ${candidates.map(armLabel).join('; ')}.` : 'Nenhuma ideia nova: tudo o que o espaço permite já foi testado ou bloqueado.');

      /*
       * Eliminação sucessiva (Successive Halving, eta = 3) sobre as propostas do TPE (Blueprints, Laboratório Profundo):
       * na rodada 0 todos ganham um bloco A/B/B/A (2 pares); a cada rodada só o melhor terço (pelo IC inferior do
       * bootstrap, entre os que prometem ganho) segue, com a fidelidade multiplicada por eta até o teto de pares.
       */
      const screenPairs = Math.min(limits.screenPairs, limits.pairs);
      const eta = Math.max(2, Math.round(limits.eta || 3));
      const screened = [];
      for (const arm of candidates) {
        if (overBudget()) { result.budgetHit = true; say('Tempo máximo da sessão atingido; o restante fica para a próxima.'); break; }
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
          say(`${knob.label} → ${valueLabel(knob, arm.value)}: ${error.message} Não será mais tentado neste PC.`);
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
        say(`Eliminação sucessiva, rodada ${rung + 1}: ${keep.length} de ${entered} seguem${keep.length < entered ? ' (o melhor terço)' : ''}, agora com ${target + (target % 2)} pares.`);
        for (const item of keep) {
          if (overBudget()) { result.budgetHit = true; break; }
          stage('testar', `${item.knob.label}: mais medições (rodada ${rung + 1})`);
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
        const pairsText = outcome.pairsDone > screenPairs ? `, com ${outcome.pairsDone} pares` : '';
        const ciText = finite(outcome.compositeLow) && outcome.verdict === 'melhorou' ? `; pior caso provável ${outcome.compositeLow > 0 ? '+' : ''}${outcome.compositeLow}%` : '';
        say(`${knob.label} → ${record.valueLabel}: ${outcome.verdict}${deltaText(outcome)}${pairsText}${ciText}.`);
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
        if (overBudget()) { result.budgetHit = true; say('Tempo máximo atingido antes de terminar as combinações.'); break; }
        stage('combinar', `Combinação inédita: ${describe(combo.keys)}`);
        const outcome = await abTest(configOf(combo.keys), limits.pairs, { knob: 'combo', value: 0, comboKey: combo.key }, benchesFor(combo.keys), 'combinacao');
        const record = { key: combo.key, keys: combo.keys, wild: combo.wild, label: describe(combo.keys), ...strip(outcome) };
        result.combos.push(record);
        result.evidence = updateEvidence(result.evidence, combo.key, { delta: outcome.compositeDelta, verdict: outcome.verdict, env: envTag }, now());
        emit({ type: 'combo', combo: record });
        say(`Combinação inédita ${describe(combo.keys)}: ${outcome.verdict}${deltaText(outcome)}.`);
      }

      /* Confirmação: a melhor candidata (os vencedores juntos e/ou a melhor combinação inédita) com 5 pares. */
      const finalists = [];
      if (chosen.length) finalists.push({ keys: chosen.map((arm) => arm.key), expected: Math.max(...chosen.map((arm) => arm.compositeDelta)) });
      const [bestNovel] = result.combos.filter((combo) => combo.verdict === 'melhorou').sort((a, b) => b.compositeDelta - a.compositeDelta);
      if (bestNovel && (!finalists.length || bestNovel.compositeDelta > finalists[0].expected)) finalists.push({ keys: bestNovel.keys, expected: bestNovel.compositeDelta });
      for (const finalist of finalists) {
        if (result.budgetHit || overBudget()) { result.budgetHit = true; break; }
        const what = finalist.keys.length > 1 ? `a combinação (${finalist.keys.length} ajustes)` : 'o melhor ajuste';
        stage('confirmar', `Confirmando ${what} com ${limits.confirmPairs} repetições`);
        const outcome = strip(await abTest(configOf(finalist.keys), limits.confirmPairs, null, benchesFor(finalist.keys), 'combinacao'));
        const confirmed = { config: configOf(finalist.keys), knobs: finalist.keys, replicates: outcome.pairsDone, ...outcome };
        if (finalist.keys.length > 1) result.evidence = updateEvidence(result.evidence, comboKey(finalist.keys), { delta: outcome.compositeDelta, verdict: outcome.verdict, env: envTag }, now());
        emit({ type: 'combination', combination: confirmed });
        say(`Confirmação de ${describe(finalist.keys)}: ${outcome.verdict}${deltaText(outcome)}.`);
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
          say(`Guarda disparada durante ${error.arm.comboKey ? 'uma combinação' : key}: ${error.message} ${error.arm.comboKey ? 'Essa combinação' : 'Esse ajuste'} não será mais tentado neste PC.`);
        } else say(error.message);
      } else {
        result.status = 'aborted';
        result.reason = `Erro inesperado: ${error?.message || error}`;
        say(result.reason);
      }
    } finally {
      if (began) {
        stage('restaurar', 'Voltando ao plano original');
        try { const restored = await system.restore(); result.restoreFailed = !restored?.ok; }
        catch { result.restoreFailed = true; }
        say(result.restoreFailed ? 'ATENÇÃO: não consegui voltar ao plano original agora. O Nexo tenta de novo na próxima abertura (trava de recuperação mantida).' : 'Plano original de volta; o clone de testes foi apagado.');
      }
    }

    if (began && !result.restoreFailed && result.status === 'completed' && result.combination?.verdict === 'melhorou' && result.autonomy === 'autonomo' && result.combination.replicates >= limits.confirmPairs) {
      try {
        result.adopted = await system.adopt(result.combination.config);
        say(`Modo autônomo: a combinação confirmada foi adotada como o plano "${result.adopted?.name || 'Nexo — Ajustado'}". Dá para reverter pelo Diário.`);
      } catch (error) { say(`Não consegui adotar a combinação: ${error?.message || error}.`); }
    }
    if (began && !result.restoreFailed) { try { await system.finish(); } catch { /* a trava será limpa na recuperação */ } }
    result.endedAt = now();
    stage('fim', result.status);
    emit({ type: 'done', result });
    return result;
  }
  /* eslint-enable no-await-in-loop */

  /** Higieniza evidência e tabu vindos do armazenamento do navegador antes de entrar no motor. */
  function sanitizeMemory(evidence, tabu) {
    const clean = {};
    const validArm = (key) => { const [id, raw, extra] = String(key).split('='); const knob = KNOB.get(id); return extra === undefined && knob && /^\d+$/.test(raw || '') && knob.values.includes(Number(raw)); };
    const valid = (key) => {
      const text = String(key);
      if (!text.startsWith('combo:')) return validArm(text);
      const parts = text.slice(6).split('+');
      return parts.length >= 2 && parts.length <= 6 && parts.every(validArm) && new Set(parts.map((part) => part.split('=')[0])).size === parts.length;
    };
    for (const [key, item] of Object.entries(evidence && typeof evidence === 'object' ? evidence : {})) {
      if (!valid(key) || !item || typeof item !== 'object') continue;
      clean[key] = { n: Math.max(0, Math.min(1000, Math.floor(item.n) || 0)), mean: finite(item.mean) ? Math.max(-100, Math.min(100, item.mean)) : 0,
        wins: Math.max(0, Math.floor(item.wins) || 0), losses: Math.max(0, Math.floor(item.losses) || 0), guards: Math.max(0, Math.floor(item.guards) || 0), lastAt: finite(item.lastAt) ? item.lastAt : null, lastVerdict: typeof item.lastVerdict === 'string' ? item.lastVerdict.slice(0, 20) : null, ...(typeof item.env === 'string' && item.env ? { env: item.env.slice(0, 80) } : {}) };
    }
    return { evidence: clean, tabu: (Array.isArray(tabu) ? tabu : []).filter(valid).slice(0, 256) };
  }

  /*
   * Laboratório profundo (0.11.15): ajustes do registro do Raio-X que valem na hora viram braços do lab. Quem conhece
   * o catálogo do Raio-X (o main, em Node) registra os braços aqui; a tela do laboratório da pessoa continua só com o
   * plano de energia (spaceFor sem `deep`). Cada valor é o índice de uma opção do catálogo do Raio-X.
   */
  const DEEP = [];
  function registerKnobs(list, groups = {}) {
    for (const [id, group] of Object.entries(groups || {})) if (!GROUPS[id] && group && typeof group.label === 'string') GROUPS[id] = { label: group.label, hint: String(group.hint || '') };
    let added = 0;
    for (const knob of Array.isArray(list) ? list : []) {
      if (!knob || typeof knob.id !== 'string' || KNOB.has(knob.id) || !/^[a-z0-9-]{2,48}$/.test(knob.id)) continue;
      if (!Array.isArray(knob.values) || knob.values.length < 2 || !knob.values.every((value) => Number.isInteger(value) && value >= 0 && value <= 100)) continue;
      if (!RISK_RANK[knob.risk] || !GROUPS[knob.group]) continue;
      const frozen = Object.freeze({ ...knob, deep: true, values: Object.freeze([...knob.values]) });
      DEEP.push(frozen);
      ALL.push(frozen);
      KNOB.set(frozen.id, frozen);
      added += 1;
    }
    return added;
  }
  const spaceFor = (platform, { deep = false } = {}) => (platform === 'linux' ? LINUX_SPACE : deep ? [...SPACE, ...DEEP] : SPACE);
  return { SPACE, LINUX_SPACE, GROUPS, GOALS, spaceFor, registerKnobs, deepKnobs: () => [...DEEP], BENCHES, BENCH_LABEL, DEFAULT_LIMITS, CONSENT_PHRASE, GuardError, validateStep, chooseCandidates, tpeScores, blockBootstrap, bootstrapBlock, supportedValues, spaceStats, updateEvidence, evaluateGuards, assertRunnable, judge, combine, run, armKey, comboKey, valueLabel, benchesOf, sanitizeMemory, knob: (id) => KNOB.get(id) || null };
});
