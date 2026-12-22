/*
 * Cortex — narrador. Transforma cada passo do raciocínio numa frase simples em português, na primeira pessoa
 * ("Notei…", "Suspeito de…", "Vou medir…"). A frase é guardada para sempre na memória e mostrada à pessoa.
 *
 * Puro: sem disco, sem relógio. Tom amigável e honesto: nada de "provavelmente", "talvez seja", "deve ser" ou
 * "com certeza" — o que é suspeita fica como suspeita e só um experimento vira afirmação.
 *
 * Vocabulários (os mesmos do forjador e das crenças):
 *   action    'lembrar' | 'esperar' | 'medir' | 'intervir'
 *   expect    'sobe' | 'desce' | 'igual' | 'presente' | 'ausente' | 'antes' | 'depois'
 *   observed  os de expect, mais 'interrompido' (teste cortado porque a pessoa voltou; não conta como evidência).
 *             e 'sem-referencia' (medir sem a medida de referência do teste: ela foi guardada agora e o teste é refeito).
 *             Qualquer outro valor é narrado como "não consegui classificar", sem afirmar nada.
 * Prediction = { action, target, expect }.
 * Outcome    = { action, target, observed, significant } (significant: false = diferença pequena, pesa pouco).
 * verdict    = { status, winner, refuted }: status 'apoiada' | 'correlacionada' | 'aberta' | 'nao-resolvido'
 *              ('nao-resolvido' vem do motor, não de beliefs.js); winner e refuted são chaves "causa>sintoma".
 *
 * Passos aceitos (step.type):
 *   notei        { signal, value?, symptom? }        (value: número; symptom: id de sinal)
 *   suspeito     { hypothesis, belief? }             (hypothesis do forjador; belief entre 0 e 1)
 *   plano        { prediction }
 *   resultado    { outcome, prediction? }
 *   conclusao    { verdict, missing? }               (missing: lista de ids de sinal que faltou medir)
 *   necessidade  { signal?, reason? }
 *   pedido       { text?, signal?, minutes? }        (text: o pedido no imperativo, com ou sem ponto final)
 *   ritmo        { state: 'leve' | 'profundo', reason? }
 *   interrompido { target?, reason? }                (teste cortado porque a pessoa voltou; com reason, adiado por um
 *                                                     bloqueio passageiro do PC; não conta como evidência)
 *   pausa        { reason? }                         (a investigação espera; o ritmo não mudou)
 * Um id de sinal que o mapa não conhece aparece como está, sem quebrar.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./relations.js'), require('../i18n.js'));
  else root.NexoNarrate = factory(root.NexoRelations, root.NexoI18n);
})(typeof self !== 'undefined' ? self : this, function (Relations, I18n) {
  const SIGNALS = (Relations && Relations.SIGNALS) || {};

  // Idioma (17.2): cada frase tem chave em locales/pt-BR/cortex.json (cortex.narrate.*). A memória guarda o português
  // (say sem opções); say(passo, { t, locale }) narra no idioma da tela, a partir do passo neutro.
  let T = (key, vars, reserva) => fill((I18n.MESSAGES['pt-BR'] || {})[key] ?? reserva ?? key, vars);
  let LOCALE = 'pt-BR';
  function fill(text, vars) { return vars ? String(text).replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : all)) : text; }
  const K = (key, vars) => T(`cortex.narrate.${key}`, vars);

  const comma = (value, digits = 1) => value.toFixed(digits).replace('.', ',');
  /** Número com vírgula decimal (no português); inteiros ficam sem casas. */
  const num = (v) => {
    if (LOCALE === 'pt-BR') return Number.isInteger(v) ? String(v) : comma(v);
    try { return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1, useGrouping: false }).format(v); } catch { return String(v); }
  };
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const str = (v) => (typeof v === 'string' ? v : '');
  // Tira a pontuação final ("Faça isso!!" -> "Faça isso") sem regex com retrocesso.
  const semPontoFinal = (t) => { let end = t.length; while (end > 0 && '.!?…'.includes(t[end - 1])) end -= 1; return t.slice(0, end); };

  /** Nome de gente de um sinal (traduzido quando há chave cortex.signal.<id>); id desconhecido volta como veio. */
  const name = (id) => {
    const raw = str(id);
    const s = SIGNALS[raw];
    return `“${T(`cortex.signal.${raw}`, null, s && s.label ? s.label : raw)}”`;
  };
  const unitOf = (id) => (SIGNALS[id] && SIGNALS[id].unit) || '';
  const withUnit = (id, value) => {
    const u = unitOf(id);
    return `${num(value)}${u ? (u === '%' ? '%' : ` ${u}`) : ''}`;
  };
  const VOCAB = ['sobe', 'desce', 'igual', 'presente', 'ausente', 'antes', 'depois'];
  const causeOf = (key) => str(key).split('>')[0];
  const ending = (s) => (/[.!?。！？]$/.test(s) ? s : `${s}.`);
  const percent = (b) => (finite(b) ? `${Math.round(b * 100)}%` : '');
  const list = (a) => {
    if (LOCALE !== 'pt-BR' && typeof Intl.ListFormat === 'function') { try { return new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(a); } catch { /* reserva abaixo */ } }
    return a.join(', ').replace(/, ([^,]*)$/, ' e $1');
  };

  /** O que se espera de um alvo, dito com naturalidade. */
  function expectation(action, target, expect) {
    const t = name(target);
    if (expect === 'sobe' && action === 'intervir') return K('expect.sobeIntervir', { t });
    if (VOCAB.includes(expect)) return K(`expect.${expect}`, { t });
    return K('expect.outro', { t });
  }

  const SAY = {
    notei(s) {
      const id = str(s.signal);
      if (!id) return K('notei.vazio');
      const v = { signal: name(id), value: finite(s.value) ? withUnit(id, s.value) : '', symptom: s.symptom ? name(s.symptom) : '' };
      if (v.value && v.symptom) return K('notei.valorSintoma', v);
      if (v.value) return K('notei.valor', v);
      if (v.symptom) return K('notei.sintoma', v);
      return K('notei.sinal', v);
    },

    suspeito(s) {
      const h = s.hypothesis;
      if (!h) return K('suspeito.vazio');
      const sure = percent(s.belief) ? K('suspeito.confianca', { pct: percent(s.belief) }) : '';
      if (h.source === 'desconhecida' || h.cause === 'desconhecida') return K('suspeito.desconhecida', { sure });
      if (h.source === 'rotina' || h.cause === 'rotina') return K('suspeito.rotina', { sure });
      if (h.symptom) return K('suspeito.causaSintoma', { cause: name(h.cause), symptom: name(h.symptom), sure });
      return K('suspeito.causa', { cause: name(h.cause), sure });
    },

    plano(s) {
      const p = s.prediction;
      if (!p) return K('plano.vazio');
      const v = { t: name(p.target), expect: expectation(p.action, p.target, p.expect) };
      switch (p.action) {
        case 'lembrar': return K('plano.lembrar', v);
        case 'esperar': return K('plano.esperar', v);
        case 'medir': return K('plano.medir', v);
        case 'intervir': return K('plano.intervir', v);
        default: return K('plano.outro', v);
      }
    },

    resultado(s) {
      const o = s.outcome;
      if (!o) return K('resultado.vazio');
      const t = name(o.target);
      if (o.observed === 'interrompido') return K('resultado.interrompido', { t });
      if (o.observed === 'sem-referencia') return K('resultado.semReferencia', { t });
      const p = s.prediction;
      const weak = o.significant === false ? K('resultado.fraco') : '';
      if (!VOCAB.includes(o.observed)) return K('resultado.semClasse', { t });
      const v = { seen: expectation(o.action, o.target, o.observed), weak };
      if (!p) return K('resultado.visto', v);
      return p.expect === o.observed ? K('resultado.bateu', v) : K('resultado.naoBateu', v);
    },

    conclusao(s) {
      const v = s.verdict || {};
      const refuted = (v.refuted || []).map((k) => name(causeOf(k)));
      const dropped = refuted.length ? K('conclusao.descartei', { list: list(refuted) }) : '';
      switch (v.status) {
        case 'apoiada':
          return K('conclusao.apoiada', { winner: v.winner ? name(causeOf(v.winner)) : K('conclusao.causaSuspeita'), dropped });
        case 'correlacionada':
          return K('conclusao.correlacionada', { winner: v.winner ? name(causeOf(v.winner)) : K('conclusao.umaCausa'), dropped });
        case 'nao-resolvido': {
          const missing = (s.missing || []).map(name);
          const gap = missing.length ? K('conclusao.faltou', { list: list(missing) }) : K('conclusao.faltouFora');
          const drop = refuted.length ? K('conclusao.descarteiInicio', { list: list(refuted) }) : K('conclusao.nenhumaDescartada');
          return K('conclusao.naoResolvido', { drop, gap });
        }
        default:
          return K('conclusao.aberta', { dropped });
      }
    },

    necessidade(s) {
      const why = s.reason ? `: ${str(s.reason)}` : '';
      if (s.signal) return ending(K('necessidade.sinal', { signal: name(s.signal), why }));
      return ending(K('necessidade.info', { why }));
    },

    pedido(s) {
      const v = { text: semPontoFinal((str(s.text) || K('pedido.padrao')).trim()), sig: s.signal ? K('pedido.olhar', { signal: name(s.signal) }) : '', mins: finite(s.minutes) ? K('pedido.minutos', { n: num(s.minutes) }) : '' };
      return K('pedido.frase', v);
    },

    ritmo(s) {
      const why = s.reason ? `: ${str(s.reason)}` : '';
      if (s.state === 'profundo') return ending(K('ritmo.profundo', { why }));
      return ending(K('ritmo.leve', { why }));
    },

    // Pausa que não é de ritmo (bateria ou espera de segurança): a investigação espera, o ritmo não mudou.
    pausa(s) {
      return ending(K('pausa', { why: s.reason ? `: ${str(s.reason)}` : '' }));
    },

    interrompido(s) {
      const t = s.target ? K('interrompido.de', { t: name(s.target) }) : '';
      if (s.reason) return K('interrompido.adiado', { t, reason: semPontoFinal(str(s.reason)) });
      return K('interrompido.voltou', { t });
    }
  };

  /** Uma frase para o passo (em português, ou no idioma de opts.t/opts.locale); nunca lança. */
  function say(step, opts) {
    const prevT = T; const prevL = LOCALE;
    if (opts && typeof opts.t === 'function') { const tf = opts.t; T = (key, vars, reserva) => tf(key, vars || {}, reserva); LOCALE = opts.locale || 'pt-BR'; }
    try {
      const fn = step && SAY[step.type];
      if (!fn) return K('desconhecido');
      return fn(step);
    } catch (_) {
      return K('desconhecido');
    } finally { T = prevT; LOCALE = prevL; }
  }

  return { say, kinds: Object.keys(SAY) };
});
