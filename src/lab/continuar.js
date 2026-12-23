/*
 * O teste que continua de onde parou (0.11.19, itens 63 e 64): parte de src/lab.js.
 * Instalada por ele; os nomes das outras partes chegam por ctx.
 *
 * Cada par medido entra na conta de src/cortex/sequential-ab.js, guardada na evidência do ajuste. Se a pessoa voltar ao
 * PC no meio, nada se perde: na próxima janela ociosa o e-valor da sessão de antes multiplica o da nova. A prova só
 * continua valendo com o mesmo valor de partida, o mesmo Windows e driver de vídeo e o mesmo objetivo.
 *
 *   criarProvas({ limits, goal, weights, env, now }) → { abrir, par, ler, decidiu, guardar, fechar, somar }
 *   estavel(leituras) → boolean · esperarEstavel({ system, conferir }) → true | false | null (sem como ler)
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['lab/continuar'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const Ab = typeof module === 'object' && module.exports ? require('../cortex/sequential-ab.js') : self.NexoSequentialAb;
  const { GOALS, finite, round1 } = ctx;
  const VALIDADE_MS = 30 * 24 * 60 * 60 * 1000; // um mês depois, o PC já é outro
  // g = 1: num teste curto o efeito que interessa é do tamanho do ruído ou maior. 80 pares sem decidir: chega.
  const CONTA = { g: 1, maxAmostras: 80 };
  const DECIDIDOS = new Set(['melhor', 'pior', 'igual', 'inconclusivo']);
  const emPct = (efeito) => round1(Math.expm1(efeito) * 100);
  /** Há um teste cortado no meio que ainda pode continuar? (para ele vir antes das ideias novas) */
  const continua = (item, { goal, envTag, now, de }) => {
    const p = item?.ab?.[goal];
    return Boolean(p?.cortado && p.de === de && (p.env || null) === (envTag || null) && now - p.at <= VALIDADE_MS);
  };
  /** De que valores do PC a prova partiu: "perfepp:33". Mudou o original, a comparação é outra. */
  const partida = (ids, baseline) => [...ids].sort((a, b) => a.localeCompare(b)).map((id) => `${id}:${baseline?.[id]}`).join(',');

  function criarProvas({ limits, goal, weights, env = null, now }) {
    const abertas = new Map();
    /** A prova deste ajuste: a de antes, com a sessão dela fechada, ou uma nova. */
    function abrir(evidence, key, de) {
      if (abertas.has(key)) return abertas.get(key);
      const antes = evidence[key]?.ab?.[goal];
      const vale = antes && antes.de === de && (antes.env || null) === env && now() - antes.at <= VALIDADE_MS;
      const estado = vale ? structuredClone(antes.st) : Ab.criar({ ...CONTA, minEfeito: Math.log1p(limits.minEffectPct / 100) });
      if (vale && Ab.cabe(estado)) Ab.novaSessao(estado); // com um ou dois pares só, eles entram na sessão de agora
      const prova = { key, de, estado, herdados: Ab.ler(estado).n };
      abertas.set(key, prova);
      return prova;
    }
    /**
     * Um par base/candidato: o ganho médio dos testes (em ln, com o peso do objetivo) e a diferença da carga lida ANTES
     * de cada lado. As duas cargas de um par são lidas com o mesmo plano ligado, então o ajuste não mexe nelas.
     */
    function par(prova, { base, cand, cargaBase, cargaCand }) {
      let soma = 0;
      let peso = 0;
      for (const [bench, a] of Object.entries(base)) {
        const b = cand[bench];
        if (!(a > 0) || !(b > 0)) continue;
        const w = finite(weights[bench]) ? weights[bench] : 0.1;
        soma += w * Math.log(b / a);
        peso += w;
      }
      const x = finite(cargaBase) && finite(cargaCand) ? (cargaCand - cargaBase) / 100 : 0;
      return peso > 0 && Ab.somar(prova.estado, { d: soma / peso, x });
    }
    const ler = (prova) => Ab.ler(prova.estado);
    const decidiu = (prova) => DECIDIDOS.has(ler(prova).veredito);
    const por = (evidence, key, ab) => {
      const item = evidence[key] || { n: 0, mean: 0, wins: 0, losses: 0, guards: 0, lastAt: null, lastVerdict: null };
      const { ab: velha, ...resto } = item;
      return { ...evidence, [key]: Object.keys(ab).length ? { ...resto, ab } : resto };
    };
    /** Guarda depois de cada par: um corte a qualquer momento só perde o par que estava no meio. */
    const guardar = (evidence, prova, cortado = true) => por(evidence, prova.key, { ...evidence[prova.key]?.ab, [goal]: { st: structuredClone(prova.estado), de: prova.de, env, at: now(), cortado } });
    /** O teste acabou nesta sessão. Decidido: a prova cumpriu o papel. Sem decidir: fica para se somar à próxima vez. */
    function fechar(evidence, key) {
      const prova = abertas.get(key);
      if (!prova) return evidence;
      if (!decidiu(prova)) return guardar(evidence, prova, false);
      return esquecer(evidence, key);
    }
    function esquecer(evidence, key) {
      abertas.delete(key);
      if (!evidence[key]?.ab) return evidence;
      const { [goal]: usada, ...outras } = evidence[key].ab;
      return por(evidence, key, outras);
    }
    /**
     * O veredito do teste com a prova somada de todas as sessões. Ela decide só o que a medição de agora deixou em aberto;
     * se as duas se contradizem, é "misto". Efeito menor que o mínimo que interessa não vira ganho nem perda.
     */
    function somar(outcome, prova) {
      const { veredito, e, n, efeito } = ler(prova);
      const provado = { e: Math.round(e * 100) / 100, n, sessoes: prova.estado.fechadas.length + 1, herdados: prova.herdados, encerrada: DECIDIDOS.has(veredito) };
      const lado = { melhor: 1, pior: -1 }[veredito] || 0;
      const pct = finite(efeito) ? emPct(efeito) : 0;
      if (!lado || Math.abs(pct) < limits.minEffectPct) return { ...outcome, prova: provado };
      const contra = lado > 0 ? outcome.losses : outcome.gains;
      const aFavor = lado > 0 ? 'melhorou' : 'piorou';
      if (outcome.verdict === aFavor) return { ...outcome, prova: provado };
      if (contra.length) return { ...outcome, verdict: 'misto', prova: provado };
      return { ...outcome, verdict: aFavor, compositeDelta: pct, prova: { ...provado, decidiu: true } };
    }
    return { abrir, decidiu, esquecer, fechar, guardar, ler, par, somar };
  }

  /* ---------- O PC está estável? 10 s de leituras antes de gastar a primeira medição. ---------- */
  const JANELA = 10;        // uma leitura por segundo
  const TENDENCIA = 23;     // Mann-Kendall com 10 leituras: |S| >= 23 é subida ou descida de verdade (5%)
  const SUBIDA_MIN = 4;     // pontos de uso do processador entre o começo e o fim
  const ESPALHADO = 10;     // desvio-padrão: outro programa ligando e desligando
  const media = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  function estavel(leituras) {
    const v = leituras.filter(finite);
    if (v.length < JANELA * 0.8) return null;
    const m = media(v);
    if (Math.sqrt(media(v.map((x) => (x - m) ** 2))) > ESPALHADO) return false;
    let s = 0;
    for (let i = 0; i < v.length; i += 1) for (let j = i + 1; j < v.length; j += 1) s += Math.sign(v[j] - v[i]);
    const meio = Math.floor(v.length / 2);
    return !(Math.abs(s) >= TENDENCIA && Math.abs(media(v.slice(meio)) - media(v.slice(0, meio))) >= SUBIDA_MIN);
  }
  /** Até 3 janelas de 10 s. false = o PC não sossegou; null = este sistema não tem a leitura (nada a conferir). */
  async function esperarEstavel({ system, conferir }) {
    if (typeof system.load !== 'function') return null;
    for (let vez = 0; vez < 3; vez += 1) {
      const leituras = [];
      for (let i = 0; i < JANELA; i += 1) {
        conferir();
        await system.sleep(1000);
        leituras.push(await system.load());
      }
      const ok = estavel(leituras);
      if (ok !== false) return ok;
    }
    return false;
  }

  /** O que veio do disco: só provas inteiras, dos objetivos que existem. */
  function sanearProvas(ab) {
    const limpo = {};
    for (const goal of Object.keys(GOALS)) {
      const p = ab && typeof ab === 'object' ? ab[goal] : null;
      const st = p && Ab.sanear(p.st);
      if (st && finite(p.at) && typeof p.de === 'string') limpo[goal] = { st, de: p.de.slice(0, 200), env: typeof p.env === 'string' ? p.env.slice(0, 80) : null, at: p.at, cortado: p.cortado === true };
    }
    return Object.keys(limpo).length ? { ab: limpo } : {};
  }
  Object.assign(ctx, { continua, criarProvas, esperarEstavel, estavel, partida, sanearProvas });
});
