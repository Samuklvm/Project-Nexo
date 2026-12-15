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
    if (o.evidenceId != null) outcome.evidenceId = o.evidenceId;
    if (typeof o.culprit === 'string' && o.culprit) outcome.culprit = o.culprit.slice(0, 80); // lembrar programa_pesado: quem era
    return absorb(s, a, outcome, null);
  }

  function planCtx(s, extra = {}) {
    const base = (typeof ctx === 'function' ? ctx() : ctx) || {};
    return { ...base, ...extra, done: [...(base.done || []), ...s.done, ...s.denied, ...(extra.done || [])] };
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

  function create(anomaly) {
    const inv = put('investigacao', { data: { anomaly, symptom: anomaly.symptom } });
    heads.set(inv, { id: inv, kind: 'investigacao', inv: null, data: { anomaly, symptom: anomaly.symptom } });
    const extra = typeof correlations === 'function' ? correlations(anomaly) : correlations;
    // O que este sistema tem (ctx.knobs / ctx.benches): o forjador não prevê ajuste nem teste que não existe aqui.
    const here = (typeof ctx === 'function' ? ctx() : ctx) || {};
    // here.mudados: ajustes que o Diário de alterações mostra mexidos ({ knob: quando }); pesam mais, sem podar nenhum.
    const hyps = Forge.forge(anomaly, map, { correlations: Array.isArray(extra) ? extra : [], knobs: here.knobs, benches: here.benches, mudados: here.mudados, now: now() });
    for (const h of hyps) put('hipotese', { inv, data: h });
    put('crenca', { inv, data: { beliefs: Object.fromEntries(hyps.map((h) => [h.key, h.prior])) } });
    const value = anomaly.data && finite(anomaly.data.value) ? anomaly.data.value : undefined;
    think(inv, { type: 'notei', signal: anomaly.symptom, value });
    const shown = hyps.filter((h) => h.source !== 'desconhecida').slice(0, SUSPECTS).concat(hyps.filter((h) => h.source === 'desconhecida'));
    for (const h of shown) think(inv, { type: 'suspeito', hypothesis: slimHyp(h), belief: h.prior });
    return inv;
  }

  function attachOnce(anomaly) {
    const symptom = anomaly && anomaly.symptom;
    if (typeof symptom !== 'string' || !symptom) return null;
    const inv = openFor(symptom);
    if (inv == null) return null;
    const s = load(inv);
    if (!s) return null;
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
