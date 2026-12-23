/*
 * Passos: abrir, anexar, testar, retomar e responder: parte de src/cortex/engine.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por parte.
 */
module.exports = function instalar(parte) {
  const {
    Forge, Planner, SUSPECTS, VOCAB, WriteFailed, absorb, act, ask, correlations, ctx, fail, finite, giveUp, head,
    heads, idOf, lastCut, load, map, now, openFor, openRows, pause, predictionFor, put, running, settle,
    slimAction, slimHyp, think
  } = parte;
  async function run(s, a) {
    const streak = lastCut(s, a); // uma narração por sequência de bloqueios: nada de "vou testar" de novo a cada tentativa
    if (!streak) think(s.inv, { type: 'plano', prediction: predictionFor(s, a) });
    let o;
    try {
      o = await act({ type: a.type, target: a.target, cost: a.cost, risk: a.risk, inv: s.inv, symptom: s.symptom });
    } catch (e) {
      return fail(s, a, 'falhou', (e && e.message) || e);
    }
    if (o == null) {
      // Sem resultado ainda: a espera fica registrada e a próxima repetição da lentidão (attach) traz o resultado.
      if (a.type !== 'esperar') return fail(s, a, 'falhou', 'sem resultado');
      put('experimento', { inv: s.inv, data: { action: slimAction(a), status: 'esperando' } });
      return 'esperando-repetir';
    }
    if (o.observed === 'interrompido') {
      // A pessoa voltou no meio, ou um bloqueio passageiro: não é evidência, não muda crença e a ação continua por fazer.
      const motivo = typeof o.motivo === 'string' && o.motivo ? o.motivo.slice(0, 40) : null;
      if (motivo && streak === motivo) return 'continua'; // o mesmo bloqueio de novo: já está registrado e narrado
      put('experimento', { inv: s.inv, data: { action: slimAction(a), status: 'interrompido', ...(motivo ? { detail: motivo } : {}) } });
      think(s.inv, { type: 'interrompido', target: a.target, ...(motivo ? { reason: String(o.reason || motivo).slice(0, 200) } : {}) });
      if (motivo === 'ponto' && a.type === 'intervir') return ask(s, a);
      return 'continua';
    }
    if (!VOCAB.includes(o.observed)) return fail(s, a, 'invalido', o.observed);
    const outcome = { action: a.type, target: a.target, observed: o.observed, significant: !!o.significant };
    if (finite(o.weight)) outcome.weight = Math.round(Math.min(1, Math.max(0, o.weight)) * 1000) / 1000; // evidência contínua (item 27)
    if (o.evidenceId != null) outcome.evidenceId = o.evidenceId;
    if (typeof o.culprit === 'string' && o.culprit) outcome.culprit = o.culprit.slice(0, 80); // lembrar programa_pesado: quem era
    return absorb(s, a, outcome, null);
  }

  /**
   * Testes com relação causal com o sintoma (item 27): os que o mapa liga a ele em até CAUSAL_HOPS saltos (arestas
   * derrubadas não contam). Medir um teste fora disso não separa hipótese nenhuma deste sintoma: o planejador nem olha.
   * Mapa vazio: null (sem restrição; ainda não há o que comparar).
   */
  const CAUSAL_HOPS = 3;
  function causalBenches(symptom) {
    const edges = map && typeof map.edges === 'function' ? map.edges().filter((e) => !map.state || map.state(e.id) !== 'derrubada') : [];
    if (!edges.length) return null;
    const near = new Map();
    for (const e of edges) {
      if (!near.has(e.from)) near.set(e.from, []);
      if (!near.has(e.to)) near.set(e.to, []);
      near.get(e.from).push(e.to);
      near.get(e.to).push(e.from);
    }
    const seen = new Set([symptom]);
    let frontier = [symptom];
    for (let hop = 0; hop < CAUSAL_HOPS && frontier.length; hop++) {
      const next = [];
      for (const id of frontier) for (const other of near.get(id) || []) if (!seen.has(other)) { seen.add(other); next.push(other); }
      frontier = next;
    }
    return [...seen].filter((id) => String(id).startsWith('bench:')).map((id) => id.slice(6));
  }

  function planCtx(s, extra = {}) {
    const base = (typeof ctx === 'function' ? ctx() : ctx) || {};
    const causal = causalBenches(s.symptom);
    // 0.11.17 (item 28): a medição que o coordenador da IA escolheu para esta investigação (só um empurrão no placar).
    const prefer = base.prefer && typeof base.prefer === 'object' && typeof base.prefer[s.inv] === 'string' ? base.prefer[s.inv] : null;
    return { ...base, ...extra, prefer, ...(causal ? { causal } : {}), done: [...(base.done || []), ...s.done, ...s.denied, ...(extra.done || [])] };
  }

  /**
   * Em espera: só um teste ativo útil (a espera continua de pé e o resultado dela chega pelo attach). Sem teste
   * possível agora (leve, bateria, espera de segurança) ou que valha a pena, só espera, sem narrar pausa nem desistir.
   */
  async function testWhileWaiting(s) {
    const w = s.waiting.data.action;
    const choice = Planner.choose(s.hyps, s.beliefs, planCtx(s, { types: ['medir', 'intervir'], done: [idOf(w.type, w.target)] }));
    if (!choice.action) return 'esperando-repetir';
    const a = choice.action;
    if (choice.needsApproval && !s.approved.has(idOf(a.type, a.target))) return ask(s, a);
    return run(s, a);
  }

  async function stepOnce(inv) {
    const s = load(inv);
    if (!s) throw new Error(`investigação desconhecida: ${inv}`);
    if (s.concluded) return 'concluida';
    // Um pedido feito durante a espera (teste ativo que precisa de autorização) também segura a investigação.
    if (s.pending) return 'aguardando';
    if (s.waiting) return testWhileWaiting(s);
    // O app pode ter fechado entre a última crença e a conclusão.
    const settled = settle(s);
    if (settled) return settled;

    const c = planCtx(s);
    const choice = Planner.choose(s.hyps, s.beliefs, c);
    if (choice.need) return giveUp(s, choice.need);
    if (choice.stop) { pause(s, choice.stop); return 'pausada'; }
    const a = choice.action;
    if (choice.needsApproval && !s.approved.has(idOf(a.type, a.target))) return ask(s, a);
    return run(s, a);
  }

  async function doStep(inv) {
    try {
      return await stepOnce(inv);
    } catch (e) {
      if (e instanceof WriteFailed) return 'falha-gravacao';
      throw e;
    }
  }

  function forjar(anomaly) {
    const extra = typeof correlations === 'function' ? correlations(anomaly) : correlations;
    // O que este sistema tem (ctx.knobs / ctx.benches): o forjador não prevê ajuste nem teste que não existe aqui.
    const here = (typeof ctx === 'function' ? ctx() : ctx) || {};
    // here.mudados: ajustes que o Diário de alterações mostra mexidos ({ knob: quando }); pesam mais, sem podar nenhum.
    return Forge.forge(anomaly, map, { correlations: Array.isArray(extra) ? extra : [], knobs: here.knobs, benches: here.benches, mudados: here.mudados, now: now() });
  }

  function create(anomaly) {
    const inv = put('investigacao', { data: { anomaly, symptom: anomaly.symptom } });
    heads.set(inv, { id: inv, kind: 'investigacao', inv: null, data: { anomaly, symptom: anomaly.symptom } });
    const hyps = forjar(anomaly);
    for (const h of hyps) put('hipotese', { inv, data: h });
    put('crenca', { inv, data: { beliefs: Object.fromEntries(hyps.map((h) => [h.key, h.prior])) } });
    const value = anomaly.data && finite(anomaly.data.value) ? anomaly.data.value : undefined;
    think(inv, { type: 'notei', signal: anomaly.symptom, value });
    const shown = hyps.filter((h) => h.source !== 'desconhecida').slice(0, SUSPECTS).concat(hyps.filter((h) => h.source === 'desconhecida'));
    for (const h of shown) think(inv, { type: 'suspeito', hypothesis: slimHyp(h), belief: h.prior });
    return inv;
  }

  /**
   * A travada nova mostrou um sinal que ninguém aqui suspeitava (anomaly.data.nos, da Caixa-Preta): entra como suspeita,
   * com o peso que teria numa investigação nova, e as outras cedem na mesma proporção.
   */
  function desconfiar(s, anomaly) {
    const nos = Array.isArray(anomaly.data?.nos) ? anomaly.data.nos : [];
    const conhecidas = new Set(s.hyps.map((h) => h.cause));
    if (nos.every((no) => conhecidas.has(no))) return;
    const novas = forjar(anomaly).filter((h) => nos.includes(h.cause) && !conhecidas.has(h.cause));
    if (!novas.length) return;
    const resto = 1 - novas.reduce((soma, h) => soma + h.prior, 0);
    const beliefs = Object.fromEntries(s.hyps.map((h) => [h.key, (finite(s.beliefs[h.key]) ? s.beliefs[h.key] : h.prior) * resto]));
    for (const h of novas) { put('hipotese', { inv: s.inv, data: h }); beliefs[h.key] = h.prior; }
    s.crencaId = put('crenca', { inv: s.inv, prev: s.crencaId, data: { beliefs } });
    s.beliefs = beliefs;
    s.hyps.push(...novas);
    for (const h of novas) think(s.inv, { type: 'suspeito', hypothesis: slimHyp(h), belief: h.prior });
  }

  function attachOnce(anomaly) {
    const symptom = anomaly && anomaly.symptom;
    if (typeof symptom !== 'string' || !symptom) return null;
    const inv = openFor(symptom);
    if (inv == null) return null;
    const s = load(inv);
    if (!s) return null;
    desconfiar(s, anomaly);
    if (s.waiting) {
      const a = s.waiting.data.action;
      const given = anomaly.data && anomaly.data.outcome;
      const ok = given && VOCAB.includes(given.observed);
      // Sem resultado detalhado, a repetição conta como "o sintoma voltou", com peso pequeno.
      const outcome = { action: a.type, target: a.target, observed: ok ? given.observed : 'sobe', significant: ok ? !!given.significant : false };
      absorb(s, a, outcome, s.waiting.id, anomaly);
    } else {
      put('prova', { inv, data: { kind: 'repeticao', anomaly } });
      const value = anomaly.data && finite(anomaly.data.value) ? anomaly.data.value : undefined;
      think(inv, { type: 'notei', signal: symptom, value });
    }
    return inv;
  }

  /** A lentidão repetiu: vira prova da investigação aberta do mesmo sintoma (e o resultado da espera, se houver). */
  function attach(anomaly) {
    try {
      return attachOnce(anomaly);
    } catch (e) {
      if (e instanceof WriteFailed) return null; // não anexou: a leitura seguinte conserta o que ficou pela metade
      throw e;
    }
  }

  // ---------- interface ----------

  async function open(anomaly) {
    if (!anomaly || typeof anomaly.symptom !== 'string' || !anomaly.symptom) throw new TypeError('anomalia sem sintoma');
    const same = attach(anomaly);
    if (same != null) return same;
    try {
      return create(anomaly);
    } catch (e) {
      if (e instanceof WriteFailed) return -1; // abertura incompleta: sem a crença inicial ela é ignorada
      throw e;
    }
  }

  function step(inv) {
    if (running.has(inv)) return running.get(inv);
    const p = doStep(inv).finally(() => running.delete(inv));
    running.set(inv, p);
    return p;
  }

  async function resume() {
    const ids = openRows().map((r) => r.id);
    for (const id of ids) head(id);
    return ids;
  }

  function answer(inv, status) {
    try {
      const s = load(inv);
      if (!s || s.concluded || !s.pending) return false;
      put('pedido', { inv, ref: s.pending.id, data: { action: s.pending.data.action, status } });
      return true;
    } catch (e) {
      if (e instanceof WriteFailed) return false;
      throw e;
    }
  }
  Object.assign(parte, { answer, attach, open, resume, step });
};
