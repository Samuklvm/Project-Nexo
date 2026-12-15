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
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./relations.js'));
  else root.NexoNarrate = factory(root.NexoRelations);
})(typeof self !== 'undefined' ? self : this, function (Relations) {
  const SIGNALS = (Relations && Relations.SIGNALS) || {};

  // Idioma (17.2): cada frase tem chave em locales/pt-BR/cortex.json (cortex.narrate.*); o texto em português daqui é
  // a reserva e é o que a memória guarda. say(passo, { t, locale }) narra no idioma da tela, a partir do passo neutro.
  let T = (key, vars, pt) => fill(pt, vars);
  let LOCALE = 'pt-BR';
  function fill(text, vars) { return vars ? String(text).replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : all)) : text; }
  const K = (key, vars, pt) => T(`cortex.narrate.${key}`, vars, pt);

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

  const EXPECT = {
    sobe: '{t} sobe', desce: '{t} cai', igual: '{t} fica como está', presente: '{t} aparece', ausente: '{t} não aparece',
    antes: '{t} começou a subir antes do sintoma', depois: '{t} só subiu depois do sintoma, ou junto com ele'
  };
  /** O que se espera de um alvo, dito com naturalidade. */
  function expectation(action, target, expect) {
    const t = name(target);
    if (expect === 'sobe' && action === 'intervir') return K('expect.sobeIntervir', { t }, '{t} aumenta');
    if (Object.hasOwn(EXPECT, expect)) return K(`expect.${expect}`, { t }, EXPECT[expect]);
    return K('expect.outro', { t }, '{t} muda de um jeito que eu consigo comparar');
  }

  const SAY = {
    notei(s) {
      const id = str(s.signal);
      if (!id) return K('notei.vazio', null, 'Notei algo diferente, mas ainda não sei dizer o quê.');
      const v = { signal: name(id), value: finite(s.value) ? withUnit(id, s.value) : '', symptom: s.symptom ? name(s.symptom) : '' };
      if (v.value && v.symptom) return K('notei.valorSintoma', v, 'Notei {signal} em {value}, junto com {symptom}.');
      if (v.value) return K('notei.valor', v, 'Notei {signal} em {value}.');
      if (v.symptom) return K('notei.sintoma', v, 'Notei {signal}, junto com {symptom}.');
      return K('notei.sinal', v, 'Notei {signal}.');
    },

    suspeito(s) {
      const h = s.hypothesis;
      if (!h) return K('suspeito.vazio', null, 'Tenho uma suspeita, mas ainda não consigo explicar qual.');
      const sure = percent(s.belief) ? K('suspeito.confianca', { pct: percent(s.belief) }, ' (confiança de {pct} por enquanto)') : '';
      if (h.source === 'desconhecida' || h.cause === 'desconhecida') return K('suspeito.desconhecida', { sure }, 'Também suspeito de algo que eu ainda não consigo medir{sure}.');
      if (h.source === 'rotina' || h.cause === 'rotina') return K('suspeito.rotina', { sure }, 'Suspeito que seja só a variação normal deste computador neste horário{sure}.');
      if (h.symptom) return K('suspeito.causaSintoma', { cause: name(h.cause), symptom: name(h.symptom), sure }, 'Suspeito de {cause} como causa de {symptom}{sure}.');
      return K('suspeito.causa', { cause: name(h.cause), sure }, 'Suspeito de {cause} como causa{sure}.');
    },

    plano(s) {
      const p = s.prediction;
      if (!p) return K('plano.vazio', null, 'Vou montar um jeito de testar isso.');
      const v = { t: name(p.target), expect: expectation(p.action, p.target, p.expect) };
      switch (p.action) {
        case 'lembrar': return K('plano.lembrar', v, 'Vou conferir no meu histórico se {expect}.');
        case 'esperar': return K('plano.esperar', v, 'Vou ficar de olho: se a suspeita estiver certa, {expect}.');
        case 'medir': return K('plano.medir', v, 'Vou medir {t}: se a suspeita estiver certa, {expect}.');
        case 'intervir': return K('plano.intervir', v, 'Vou mexer em {t} e ver o que acontece: se a suspeita estiver certa, {expect}.');
        default: return K('plano.outro', v, 'Vou verificar {t}.');
      }
    },

    resultado(s) {
      const o = s.outcome;
      if (!o) return K('resultado.vazio', null, 'Terminei um passo, mas não consegui registrar o que vi.');
      const t = name(o.target);
      if (o.observed === 'interrompido') return K('resultado.interrompido', { t }, 'Parei o teste de {t} porque você voltou; esse teste não conta como evidência e eu refaço depois.');
      if (o.observed === 'sem-referencia') return K('resultado.semReferencia', { t }, 'Ainda não tinha a medida de referência de {t}: esta medição virou a referência, e eu meço de novo depois para comparar.');
      const p = s.prediction;
      const weak = o.significant === false ? K('resultado.fraco', null, ' A diferença foi pequena, então pesa pouco.') : '';
      if (!VOCAB.includes(o.observed)) return K('resultado.semClasse', { t }, 'Fiz o passo em {t}, mas não consegui classificar o que vi, então não tiro conclusão disso.');
      const v = { seen: expectation(o.action, o.target, o.observed), weak };
      if (!p) return K('resultado.visto', v, 'Resultado: {seen}.{weak}');
      return p.expect === o.observed ? K('resultado.bateu', v, 'Bateu com o que eu esperava: {seen}.{weak}') : K('resultado.naoBateu', v, 'Não bateu com o que eu esperava: {seen}.{weak}');
    },

    conclusao(s) {
      const v = s.verdict || {};
      const refuted = (v.refuted || []).map((k) => name(causeOf(k)));
      const dropped = refuted.length ? K('conclusao.descartei', { list: list(refuted) }, ' Descartei {list}.') : '';
      switch (v.status) {
        case 'apoiada':
          return K('conclusao.apoiada', { winner: v.winner ? name(causeOf(v.winner)) : K('conclusao.causaSuspeita', null, 'a causa que eu suspeitava'), dropped }, 'Testei e confirmei: {winner} explica o que aconteceu.{dropped}');
        case 'correlacionada':
          return K('conclusao.correlacionada', { winner: v.winner ? name(causeOf(v.winner)) : K('conclusao.umaCausa', null, 'Uma causa'), dropped }, '{winner} aparece junto com o problema, mas só observei: ainda não fiz um teste que prove.{dropped}');
        case 'nao-resolvido': {
          const missing = (s.missing || []).map(name);
          const gap = missing.length ? K('conclusao.faltou', { list: list(missing) }, ' Faltou medir {list}.') : K('conclusao.faltouFora', null, ' Faltou medir o que está fora do meu alcance hoje.');
          const drop = refuted.length ? K('conclusao.descarteiInicio', { list: list(refuted) }, 'Descartei {list}.') : K('conclusao.nenhumaDescartada', null, 'Não consegui descartar nenhuma causa.');
          return K('conclusao.naoResolvido', { drop, gap }, 'Não consegui resolver este caso. {drop}{gap}');
        }
        default:
          return K('conclusao.aberta', { dropped }, 'Ainda não tenho uma resposta: continuo investigando.{dropped}');
      }
    },

    necessidade(s) {
      const why = s.reason ? `: ${str(s.reason)}` : '';
      if (s.signal) return ending(K('necessidade.sinal', { signal: name(s.signal), why }, 'Preciso de medir {signal}{why}'));
      return ending(K('necessidade.info', { why }, 'Preciso de mais informação{why}'));
    },

    pedido(s) {
      const v = { text: semPontoFinal((str(s.text) || K('pedido.padrao', null, 'me ajude com um teste')).trim()), sig: s.signal ? K('pedido.olhar', { signal: name(s.signal) }, ' para olhar {signal}') : '', mins: finite(s.minutes) ? K('pedido.minutos', { n: num(s.minutes) }, ' (uns {n} min)') : '' };
      return K('pedido.frase', v, 'Um pedido: {text}{sig}{mins}. Só assim consigo continuar.');
    },

    ritmo(s) {
      const why = s.reason ? `: ${str(s.reason)}` : '';
      if (s.state === 'profundo') return ending(K('ritmo.profundo', { why }, 'Passei ao ritmo profundo{why}'));
      return ending(K('ritmo.leve', { why }, 'Voltei ao ritmo leve{why}'));
    },

    // Pausa que não é de ritmo (bateria ou espera de segurança): a investigação espera, o ritmo não mudou.
    pausa(s) {
      return ending(K('pausa', { why: s.reason ? `: ${str(s.reason)}` : '' }, 'Pausei{why}'));
    },

    interrompido(s) {
      const t = s.target ? K('interrompido.de', { t: name(s.target) }, ' de {t}') : '';
      if (s.reason) return K('interrompido.adiado', { t, reason: semPontoFinal(str(s.reason)) }, 'Adiei o teste{t}: {reason}. Ele não conta como evidência e eu tento de novo depois.');
      return K('interrompido.voltou', { t }, 'Cortei o teste{t} porque você voltou. Ele não conta como evidência e eu refaço quando o computador estiver livre.');
    }
  };

  /** Uma frase para o passo (em português, ou no idioma de opts.t/opts.locale); nunca lança. */
  function say(step, opts) {
    const prevT = T; const prevL = LOCALE;
    if (opts && typeof opts.t === 'function') { const tf = opts.t; T = (key, vars, pt) => tf(key, vars || {}, pt); LOCALE = opts.locale || 'pt-BR'; }
    try {
      const fn = step && SAY[step.type];
      if (!fn) return K('desconhecido', null, 'Fiz um passo de raciocínio que ainda não sei contar direito.');
      return fn(step);
    } catch (_) {
      return K('desconhecido', null, 'Fiz um passo de raciocínio que ainda não sei contar direito.');
    } finally { T = prevT; LOCALE = prevL; }
  }

  return { say, kinds: Object.keys(SAY) };
});
