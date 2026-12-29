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
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lab-space.js'), [require('./lab/espaco-e-regras.js'), require('./lab/continuar.js'), require('./lab/termica.js'), require('./lab/medicao.js'), require('./lab/sessao.js')]);
  else root.NexoLab = factory(root.NexoLabSpace, ['espaco-e-regras', 'continuar', 'termica', 'medicao', 'sessao'].map((nome) => root.NexoPartes[`lab/${nome}`]));
})(typeof self !== 'undefined' ? self : this, function (LabSpace, partes) {
  const ctx = { LabSpace };
  partes.forEach((instalar) => instalar(ctx)); // na ordem: cada parte usa os nomes das anteriores
  const {
    ALL, BENCHES, BENCH_LABEL, CONSENT_PHRASE, DEFAULT_LIMITS, GOALS, GROUPS, GuardError, KNOB, LINUX_SPACE,
    RISK_RANK, SPACE, armKey, assertRunnable, benchesOf, blockBootstrap, bootstrapBlock, chooseCandidates, combine,
    comboKey, estavel, evaluateGuards, finite, judge, run, sanearProvas, spaceStats, supportedValues, tpeScores, updateEvidence,
    validateStep, valueLabel, verdictText
  } = ctx;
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
        wins: Math.max(0, Math.floor(item.wins) || 0), losses: Math.max(0, Math.floor(item.losses) || 0), guards: Math.max(0, Math.floor(item.guards) || 0), lastAt: finite(item.lastAt) ? item.lastAt : null, lastVerdict: typeof item.lastVerdict === 'string' ? item.lastVerdict.slice(0, 20) : null, ...(typeof item.env === 'string' && item.env ? { env: item.env.slice(0, 80) } : {}), ...sanearProvas(item.ab) };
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
    for (const [id, group] of Object.entries(groups || {})) if (!GROUPS[id] && group && typeof group.label === 'string') GROUPS[id] = { get label() { return group.label; }, get hint() { return String(group.hint || ''); } };
    let added = 0;
    for (const knob of Array.isArray(list) ? list : []) {
      if (!knob || typeof knob.id !== 'string' || KNOB.has(knob.id) || !/^[a-z0-9-]{2,48}$/.test(knob.id)) continue;
      if (!Array.isArray(knob.values) || knob.values.length < 2 || !knob.values.every((value) => Number.isInteger(value) && value >= 0 && value <= 100)) continue;
      if (!RISK_RANK[knob.risk] || !GROUPS[knob.group]) continue;
      // Cópia que mantém os textos vivos (nome, explicação e opções acompanham o idioma da tela).
      const frozen = Object.freeze(Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(knob), deep: { value: true, enumerable: true }, values: { value: Object.freeze([...knob.values]), enumerable: true } }));
      DEEP.push(frozen);
      ALL.push(frozen);
      KNOB.set(frozen.id, frozen);
      added += 1;
    }
    return added;
  }
  const spaceFor = (platform, { deep = false } = {}) => {
    // `soPessoa`: só na rodada que a pessoa começa; o Cortex sozinho (deep) nem cogita.
    if (platform === 'linux') return deep ? LINUX_SPACE.filter((knob) => !knob.soPessoa) : LINUX_SPACE;
    return deep ? [...SPACE, ...DEEP] : SPACE;
  };
  return { SPACE, LINUX_SPACE, GROUPS, GOALS, spaceFor, registerKnobs, deepKnobs: () => [...DEEP], BENCHES, BENCH_LABEL, DEFAULT_LIMITS, CONSENT_PHRASE, GuardError, validateStep, chooseCandidates, tpeScores, blockBootstrap, bootstrapBlock, estavel, supportedValues, spaceStats, updateEvidence, evaluateGuards, assertRunnable, judge, combine, run, armKey, comboKey, valueLabel, verdictText, benchesOf, sanitizeMemory, knob: (id) => KNOB.get(id) || null };
});
