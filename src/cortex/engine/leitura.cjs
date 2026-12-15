/*
 * Leitura do mapa e das hipóteses: parte de src/cortex/engine.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por parte.
 */
module.exports = function instalar(parte) {
  const {
    ALL, Beliefs, Narrate, OUTSIDE, PAUSE, Raciocinio, SCAN, WriteFailed, counted, finite, idOf, isTest, lower,
    now, onThought, relation, slimAction, store
  } = parte;
  if (!store || typeof store.record !== 'function') throw new TypeError('motor sem loja');
  const heads = new Map(); // inv → registro da investigação (só cache de leitura: a loja é a verdade)
  const running = new Map(); // inv → passo em andamento (dois passos da mesma investigação nunca correm juntos)

  // ---------- leitura ----------

  function head(inv) {
    if (heads.has(inv)) return heads.get(inv);
    const row = store.list('investigacao', { limit: SCAN }).find((r) => r.id === inv) || null;
    if (row) heads.set(inv, row);
    return row;
  }

  /** Investigações abertas (sem conclusão), da mais antiga para a mais nova. */
  function openRows() {
    const closed = new Set(store.list('conclusao', { limit: SCAN }).map((r) => r.inv));
    return store.list('investigacao', { limit: SCAN })
      .filter((r) => !closed.has(r.id) && !store.latest('conclusao', { inv: r.id }) && store.latest('crenca', { inv: r.id }));
  }

  function openFor(symptom) {
    const rows = openRows().filter((r) => r.data && r.data.symptom === symptom);
    return rows.length ? rows[rows.length - 1].id : null;
  }

  const belief = (s, h) => (finite(s.beliefs[h.key]) ? s.beliefs[h.key] : h.prior);
  const ranked = (s) => s.hyps.slice().sort((a, b) => belief(s, b) - belief(s, a) || a.key.localeCompare(b.key));

  /** A previsão que o narrador usa: a da hipótese mais forte que fala deste alvo (a que bate, se houver resultado). */
  function predictionFor(s, a, observed) {
    for (const h of ranked(s)) {
      const ps = (h.predictions || []).filter((p) => p.action === a.type && p.target === a.target);
      if (ps.length) return ps.find((p) => p.expect === observed) || ps[0];
    }
    return null;
  }

  /** Algum teste forte (medir/intervir) contradiz uma previsão da hipótese? */
  function contradicted(s, key) {
    const h = s.hyps.find((x) => x.key === key);
    return s.outcomes.some((o) => o.significant && isTest(o.action) && relation(h, o) === 'erra');
  }

  // ---------- escrita ----------

  function put(kind, opts) {
    let id;
    try { id = store.record(kind, opts); } catch (e) { throw new WriteFailed(String((e && e.message) || e)); }
    if (!(id > 0)) throw new WriteFailed(`${kind} não gravou`);
    return id;
  }

  function think(inv, step, extra = {}) {
    const text = Narrate.say(step);
    put('pensamento', { inv, data: { step, text, ...extra } });
    if (typeof onThought === 'function') {
      try { onThought(text, { inv, type: step.type }); } catch (_) { /* quem escuta não derruba o motor */ }
    }
    return text;
  }

  /** Conserta, só acrescentando, o que um passo interrompido deixou pela metade (ver cabeçalho). */
  function repair(inv, hyps, crenca, exps) {
    const proved = new Set(store.list('prova', { inv, limit: ALL }).map((r) => r.ref).filter((r) => r != null));
    const believed = new Set(store.list('crenca', { inv, limit: ALL }).map((r) => r.ref).filter((r) => r != null));
    let beliefs = crenca.data.beliefs;
    let crencaId = crenca.id;
    for (const e of exps) {
      if (e.data.status !== 'feito') continue;
      const outcome = e.data.outcome;
      if (!proved.has(e.id)) put('prova', { inv, ref: e.id, data: { outcome } });
      if (believed.has(e.id)) continue;
      beliefs = Beliefs.update(hyps, beliefs, outcome);
      crencaId = put('crenca', { inv, prev: crencaId, ref: e.id, data: { beliefs } });
      think(inv, { type: 'resultado', outcome });
    }
    const end = store.latest('conclusao', { inv });
    const events = (end && end.data && end.data.events) || [];
    const have = store.list('relacao', { inv, limit: ALL }).length;
    for (const ev of events.slice(have)) put('relacao', { inv, data: ev });
    return { beliefs, crencaId };
  }

  /** Reconstrói a investigação inteira a partir dos registros. */
  function load(inv) {
    const top = head(inv);
    if (!top) return null;
    const rows = (kind) => store.list(kind, { inv, limit: ALL });
    const hyps = rows('hipotese').map((r) => r.data);
    const crenca = store.latest('crenca', { inv });
    if (!crenca) return null; // a abertura não terminou
    const exps = rows('experimento');
    const repaired = repair(inv, hyps, crenca, exps);
    const resolved = new Set(exps.filter((r) => r.prev != null).map((r) => r.prev));
    const asks = rows('pedido');
    const answers = asks.filter((r) => r.ref != null);
    const answered = new Set(answers.map((r) => r.ref));
    const approved = new Set();
    const denied = new Set();
    for (const r of answers) (r.data.status === 'aprovado' ? approved : denied).add(idOf(r.data.action.type, r.data.action.target));
    return {
      inv,
      anomaly: top.data.anomaly,
      symptom: top.data.symptom,
      hyps,
      beliefs: repaired.beliefs,
      crencaId: repaired.crencaId,
      outcomes: exps.filter((r) => r.data.status === 'feito').map((r) => r.data.outcome),
      done: exps.filter((r) => counted(r.data)).map((r) => idOf(r.data.action.type, r.data.action.target)),
      waiting: exps.filter((r) => r.data.status === 'esperando' && !resolved.has(r.id)).pop() || null,
      pending: asks.filter((r) => r.ref == null && !answered.has(r.id)).pop() || null,
      approved,
      denied,
      concluded: !!store.latest('conclusao', { inv })
    };
  }

  /** Eventos do mapa da conclusão: a favor (só apoiada), contra (só derrubada por teste forte), visto/correlação. */
  function mapEventsFor(s, verdict) {
    const at = now();
    const out = [];
    const used = new Set();
    const push = (edgeId, kind) => {
      if (!edgeId || used.has(edgeId)) return;
      used.add(edgeId);
      out.push({ edgeId, kind, at, inv: s.inv });
    };
    const byKey = new Map(s.hyps.map((h) => [h.key, h]));
    if (verdict.status === 'apoiada' && byKey.has(verdict.winner)) for (const e of byKey.get(verdict.winner).via || []) push(e, 'experimento-a-favor');
    for (const key of verdict.refuted || []) {
      const h = byKey.get(key);
      if (h && contradicted(s, key)) push((h.via || [])[0], 'experimento-contra');
    }
    // A causa apareceu na memória junto com o sintoma: vista; antes dele e com força: correlacionada.
    for (const h of s.hyps) {
      if (!(h.via || []).length || h.source === 'rotina') continue;
      const o = s.outcomes.find((x) => x.action === 'lembrar' && x.target === h.cause && ['presente', 'antes', 'depois'].includes(x.observed));
      if (o) push(h.via[0], h.source === 'correlacao' || (o.observed === 'antes' && o.significant) ? 'correlacao' : 'visto');
    }
    return out;
  }

  function conclude(s, verdict, extra = {}) {
    const lead = ranked(s).find((h) => h.source !== 'desconhecida');
    const data = {
      verdict: { status: verdict.status, winner: verdict.winner || null, refuted: verdict.refuted || [] },
      missing: extra.missing || [],
      leading: lead ? { key: lead.key, belief: belief(s, lead) } : null
    };
    data.events = mapEventsFor(s, data.verdict);
    put('conclusao', { inv: s.inv, data });
    for (const ev of data.events) put('relacao', { inv: s.inv, data: ev });
    think(s.inv, { type: 'conclusao', verdict: data.verdict, missing: data.missing });
    s.concluded = true;
    return 'concluida';
  }

  /** Se as crenças já sustentam uma conclusão apoiada (e nenhum teste forte a contradiz), conclui. */
  function settle(s) {
    const v = Beliefs.verdict(s.hyps, s.beliefs, s.outcomes);
    if (v.status === 'apoiada' && !contradicted(s, v.winner)) return conclude(s, v);
    return null;
  }

  /**
   * Calibração (fase 3): antes de as crenças mudarem, o quanto o Cortex apostava no que a hipótese líder previa para
   * este teste; com o resultado, vira um par (p, acertou) para a nota de Brier. Só medir/intervir. Falhar ao gravar
   * não para a investigação (é estatística, não evidência).
   */
  function forecast(s, a, outcome, exp) {
    if (!Raciocinio || (a.type !== 'medir' && a.type !== 'intervir')) return;
    const f = Raciocinio.previsao(s.hyps, s.beliefs, { action: a.type, target: a.target });
    if (!f || !Number.isFinite(f.p)) return;
    try {
      store.record('previsao', { inv: s.inv, ref: exp, data: { p: Math.round(f.p * 1000) / 1000, y: outcome.observed === f.expect ? 1 : 0, expect: f.expect, lider: f.lider, action: a.type, target: a.target } });
    } catch { /* sem a previsão: a nota de Brier só fica com um par a menos */ }
  }

  /** Guarda um resultado válido: experimento, prova, crença nova e o pensamento. Síncrono (attach também usa). */
  function absorb(s, a, outcome, prev, anomaly) {
    const inv = s.inv;
    const exp = put('experimento', { inv, prev, data: { action: slimAction(a), status: 'feito', outcome } });
    put('prova', { inv, ref: exp, data: anomaly ? { outcome, anomaly } : { outcome } });
    forecast(s, a, outcome, exp);
    const beliefs = Beliefs.update(s.hyps, s.beliefs, outcome);
    s.crencaId = put('crenca', { inv, prev: s.crencaId, ref: exp, data: { beliefs } });
    think(inv, { type: 'resultado', outcome, prediction: predictionFor(s, a, outcome.observed) });
    s.beliefs = beliefs;
    s.outcomes.push(outcome);
    s.done.push(idOf(a.type, a.target));
    return settle(s) || 'continua';
  }

  function fail(s, a, status, detail) {
    put('experimento', { inv: s.inv, data: { action: slimAction(a), status, detail: String(detail) } });
    think(s.inv, { type: 'resultado', outcome: { action: a.type, target: a.target, observed: String(detail), significant: false } });
    return 'continua';
  }

  /** O último experimento desta ação já foi um bloqueio passageiro (interrompido com motivo)? Então é a mesma sequência. */
  function lastCut(s, a) {
    const last = store.list('experimento', { inv: s.inv, limit: ALL }).filter((r) => r.data.action && r.data.action.type === a.type && r.data.action.target === a.target).pop();
    return last && last.data.status === 'interrompido' && last.data.detail ? last.data.detail : null;
  }

  /**
   * Acabaram os passos. Com vencedora correlacionada: conclui correlacionada e registra a prova que faltou (goal
   * 'apoiada'). Sem vencedora: não resolvido, e a necessidade diz só o que ainda não foi olhado; se tudo o que as
   * causas conhecidas previam já foi olhado (ou a desconhecida está entre as empatadas), o que falta está fora do
   * que o Nexo mede (outside).
   */
  function giveUp(s, need) {
    const v = Beliefs.verdict(s.hyps, s.beliefs, s.outcomes);
    const seen = new Set(s.outcomes.map((o) => idOf(o.action, o.target)));
    const unseen = (p) => !seen.has(idOf(p.action, p.target));
    const byKey = new Map(s.hyps.map((h) => [h.key, h]));
    const unique = (xs) => [...new Set(xs)];
    let data;
    if (v.status === 'correlacionada' && v.winner) {
      const tests = unique((byKey.get(v.winner).predictions || []).filter((p) => isTest(p.action) && unseen(p)).map((p) => p.target));
      const reason = tests.length
        ? 'falta um teste do laboratório que eu ainda não posso fazer (é preciso liberar a medição ou o ajuste) para provar esta causa'
        : 'não tenho um teste no laboratório que prove esta causa; por enquanto só observei';
      data = { goal: 'apoiada', between: [v.winner], reason, missing: tests, outside: false };
    } else {
      const between = need.between || [];
      const hs = between.map((k) => byKey.get(k)).filter(Boolean);
      const known = hs.filter((h) => h.source !== 'rotina' && h.source !== 'desconhecida');
      const missing = unique(known.filter((h) => (h.predictions || []).some(unseen)).map((h) => h.cause));
      const outside = !missing.length || hs.some((h) => h.source === 'desconhecida');
      const reason = !missing.length
        ? `já olhei tudo o que as causas que eu conheço previam, e ${OUTSIDE}`
        : outside ? `${lower(need.reason)} Também pode ser que ${OUTSIDE}` : lower(need.reason);
      data = { goal: 'separar', between, reason, missing, outside };
    }
    // Um passo anterior pode ter gravado a necessidade e falhado na conclusão: não grava de novo.
    if (!store.latest('necessidade', { inv: s.inv })) {
      put('necessidade', { inv: s.inv, data });
      think(s.inv, { type: 'necessidade', signal: data.missing[0], reason: data.reason });
    }
    if (data.goal === 'apoiada') return conclude(s, v, { missing: data.missing });
    return conclude(s, { status: 'nao-resolvido', winner: null, refuted: v.refuted }, { missing: data.missing });
  }

  function pause(s, why) {
    const last = store.latest('pensamento', { inv: s.inv });
    if (last && last.data && last.data.pause === why) return;
    // Toda pausa do planejador é "Pausei: …": a do ritmo vem com o PC já no leve (o ritmo não mudou agora; quem narra a
    // mudança de ritmo é o cortex.cjs), e bateria/espera também não mudam o ritmo.
    const step = { type: 'pausa', reason: PAUSE[why] || why };
    think(s.inv, step, { pause: why });
  }

  function ask(s, a) {
    put('pedido', { inv: s.inv, data: { action: slimAction(a), status: 'pendente' } });
    think(s.inv, { type: 'pedido', text: 'autorize um teste rápido (eu desfaço tudo no fim)', signal: a.target });
    return 'aguardando';
  }
  Object.assign(parte, {
    absorb, ask, fail, giveUp, head, heads, lastCut, load, openFor, openRows, pause, predictionFor, put, running,
    settle, think
  });
};
