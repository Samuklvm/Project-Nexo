/*
 * Cortex · propostas: o plano do otimizador e o que foi aplicado, os ajustes de risco baixo que ainda dá para provar,
 * o instrumento que testa as propostas com o PC parado, a leitura delas para a tela e os efeitos colaterais perguntados.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Lab = require('../../lab.js');
const Replay = require('../replay.js');
const Skills = require('../skills.cjs');
const { t: txt, tp: txp, fmtNumber } = require('../../i18n.js');
const { DAY, LAB_PASSING_GUARDS, RISKS, finite } = require('./comum.cjs');

function instalarPropostas(cerebro) {
  const {
    askTool, busy, config, consumeTool, deep, deps, emit, heavyHeld, held, holdFor, isGame, knobsHere, labArm,
    log, memory, now, onBattery, readPoint, recordTest, safe, toolState
  } = cerebro;

  /* ---------- Propostas: o plano do otimizador com a evidência do Cortex ---------- */

  function observePlan(plan) {
    return safe('plano', () => {
      const data = Skills.planEvent(plan);
      if (!data.steps.length) return false;
      const last = memory.events({ kind: 'plano-otimizador', from: now() - DAY, limit: 1, order: 'desc' })[0];
      if (last && JSON.stringify(last.data) === JSON.stringify(data)) return false; // o mesmo plano de novo
      if (!(memory.addEvent({ kind: 'plano-otimizador', at: now(), data }) > 0)) { log('plano', 'o plano não gravou'); return false; }
      emit({ propostas: true });
      return true;
    }, false);
  }
  function observeOptimization(result, scope = 'aplicar') {
    return safe('otimizacao', () => {
      const r = result && typeof result === 'object' ? result : {};
      const status = typeof r.status === 'string' ? r.status.slice(0, 20) : null;
      if (scope === 'reinicio') {
        const comparison = {};
        for (const [k, v] of Object.entries(r.comparison && typeof r.comparison === 'object' ? r.comparison : {}).slice(0, 12)) {
          if (v && typeof v === 'object') comparison[k.slice(0, 30)] = { verdict: typeof v.verdict === 'string' ? v.verdict.slice(0, 20) : null, deltaPct: finite(v.deltaPct) ? Math.round(v.deltaPct * 10) / 10 : null };
        }
        return memory.addEvent({ kind: 'otimizacao-reinicio', at: now(), data: { status, comparison, desfeitos: Array.isArray(r.undone) ? r.undone.length : 0 } }) > 0;
      }
      const records = (Array.isArray(r.records) ? r.records : []).slice(0, 200).map((x) => ({ stepId: typeof x.stepId === 'string' ? x.stepId.slice(0, 80) : null, title: typeof x.title === 'string' ? x.title.slice(0, 140) : null, undone: !!x.undone })).filter((x) => x.stepId);
      const ok = memory.addEvent({ kind: 'otimizacao', at: now(), data: { status, records, id: typeof r.id === 'string' ? r.id.slice(0, 40) : null } }) > 0;
      if (ok) emit({ propostas: true });
      return ok;
    }, false);
  }

  const lastPlan = () => (memory.events({ kind: 'plano-otimizador', from: now() - 60 * DAY, limit: 1, order: 'desc' })[0] || null);
  /** Ajustes do lab de risco baixo, deste sistema, de um passo de laboratório do plano. */
  const lowKnobs = (step, maxRisk = 'baixo') => (step && step.method === 'medir' && Array.isArray(step.knobs) ? step.knobs : []).filter((k) => {
    const info = Lab.knob(k);
    return info && knobsHere.includes(k) && RISKS.indexOf(info.risk) <= RISKS.indexOf(maxRisk);
  });
  /** Rodada do modo extremo: até 6 ajustes de uma vez, com combinações entre os que ganharem (e tudo volta no fim). */
  const EXTREMO_ROUND = 6;
  const EXTREMO_COMBOS = 3;
  const PROPOSAL_AGAIN_MS = 30 * DAY;
  /*
   * O próximo ajuste a provar, sem teste do Cortex nos últimos 30 dias: primeiro os do último plano (risco baixo);
   * depois os que a IA achou na internet para este PC e que o Laboratório já sabe testar (descobertas), dentro do
   * risco liberado. Arriscado só com o ponto de restauração válido; ajuste que pede reinício nunca vem por aqui.
   */
  function nextProposalKnobs(max = 1, { admin = false } = {}) {
    const c = config();
    // Arriscado só com o extremo no "sozinho" (no "só quando eu apertar", o arriscado espera o "Testar agora").
    const extremo = c.extremo.on && c.extremo.modo === 'sozinho' && c.maxRisk !== 'baixo';
    const point = extremo ? readPoint() : null;
    // Retificação (ideia 4): ajuste que dependia de uma conclusão corrigida volta para a fila mesmo testado há pouco.
    const retestar = new Set(cerebro.readRetestar());
    const tested = new Set(memory.list('proposta', { since: now() - PROPOSAL_AGAIN_MS, limit: 2000 }).map((r) => r.data && r.data.knob).filter((k) => !retestar.has(k)));
    const out = [];
    const take = (entry) => { if (!tested.has(entry.knob) && !out.some((x) => x.knob === entry.knob)) out.push(entry); return out.length >= max; };
    const allowed = (knob, risk) => risk === 'baixo' || (extremo && point && !cerebro.CONFIRM_KNOBS.includes(knob) && RISKS.indexOf(risk) <= RISKS.indexOf(c.maxRisk));
    const plan = lastPlan();
    // O plano primeiro (no extremo, também os itens arriscados dele); depois o que a IA achou na internet.
    if (plan && plan.data) {
      for (const step of plan.data.steps || []) {
        for (const knob of lowKnobs(step, extremo ? c.maxRisk : 'baixo')) {
          const risk = (Lab.knob(knob) || {}).risk || 'baixo';
          if (allowed(knob, risk) && take({ step, knob, risk })) return out;
        }
      }
    }
    for (const idea of cerebro.readDiscoveries().ideas) {
      const knob = idea && idea.ajuste;
      const info = knob ? Lab.knob(knob) : null;
      if (!info || !knobsHere.includes(knob)) continue;
      if (!allowed(knob, info.risk) || !cerebro.ajusteLiberado(knob, info.risk, idea).pode) continue; // a internet sozinha não autoriza risco
      if (take({ step: { id: `descoberta:${idea.key}` }, knob, risk: info.risk, idea })) return out;
    }
    // Laboratório profundo (0.11.15), só no modo extremo: os ajustes do registro do Raio-X que valem na hora. Os de
    // administrador (HKLM) só com o Nexo aberto como administrador: com o PC parado ninguém clicaria no UAC.
    if (c.extremo.on) {
      for (const knob of knobsHere) {
        const info = Lab.knob(knob);
        if (!info || !info.deep || (info.admin && !admin)) continue;
        if (!allowed(knob, info.risk)) continue;
        if (take({ step: { id: `profundo:${info.tweak || knob}` }, knob, risk: info.risk, deep: true })) return out;
      }
    }
    return out;
  }
  const nextProposalKnob = () => nextProposalKnobs(1)[0] || null;
  /**
   * Testar itens do plano (e as descobertas) no lab: profundo, a permissão da pessoa. Normalmente um ajuste de risco
   * baixo por vez; no modo extremo com "sozinho", uma rodada de até 6 ajustes (os arriscados com o ponto de restauração)
   * com combinações entre os que ganharem. Sempre "assistido": no fim, tudo volta ao original.
   */
  async function proposalInstrument() {
    if (cerebro.active || !deep() || held() || await heavyHeld() || await busy()) return;
    const c = config();
    if (c.permission === 'observar') return;
    // Modo extremo no "sozinho": rodada de vários ajustes com combinações, e a combinação confirmada fica (com volta no Diário).
    const round = c.permission === 'sozinho' && c.extremo.on && c.extremo.modo === 'sozinho' && c.maxRisk !== 'baixo';
    const batch = nextProposalKnobs(round ? EXTREMO_ROUND : 1, { admin: await cerebro.canSilent() });
    const next = batch[0];
    if (!next) return;
    const action = { type: 'proposta', target: `ajuste:${next.knob}` };
    if (c.permission === 'pedir') {
      const st = toolState(action);
      const name = (Lab.knob(next.knob) || {}).label || next.knob;
      const ask = next.deep
        ? txt('cortex.ciclo.queroTestarAjusteRegistroWindows', { name })
        : next.idea
        ? txt('cortex.ciclo.acheiInternetDicaEstePc', { titulo: next.idea.titulo, name })
        : txt('cortex.ciclo.queroTestarItemSeuPlano', { name });
      if (st !== 'sim') { if (st === null) askTool({ ...action, step: next.step.id }, ask); return; }
    }
    if (onBattery()) { holdFor('bateria'); return; }
    // Risco acima do baixo (só com o modo extremo): o ponto de restauração criado com a pessoa presente (24 h).
    const needsPoint = batch.some((b) => b.risk !== 'baixo');
    const point = needsPoint ? readPoint() : null;
    if (needsPoint && !point) return;
    const knobs = batch.map((b) => b.knob);
    const tagOf = (b) => ({ proposta: b.step.id, ...(b.idea ? { descoberta: b.idea.key } : {}), ...(round ? { extremo: true } : {}) });
    const run = { type: 'proposta', interrupted: false };
    cerebro.active = run;
    cerebro.testRan = true;
    let result = null;
    try {
      const extra = batch.length > 1
        ? { combos: EXTREMO_COMBOS, rodada: Object.fromEntries(batch.map((b) => [b.knob, tagOf(b)])) }
        : tagOf(next);
      if (round) extra.autonomy = 'autonomo';
      result = await labArm(batch.length > 1 ? knobs : next.knob, needsPoint ? c.maxRisk : 'baixo', needsPoint, point, extra);
    } catch (e) { log('proposta', e, 'aviso'); cerebro.active = null; return; }
    try {
      const began = !!(result && result.baseline != null);
      const restoreFailed = !!(result && result.restoreFailed);
      const arms = result && Array.isArray(result.arms) ? result.arms : [];
      const dataOf = (b) => {
        const arm = arms.find((x) => x && x.knob === b.knob) || null;
        const benches = {};
        for (const [k, r] of Object.entries((arm && arm.results) || {}).slice(0, 12)) if (r) benches[k] = { verdict: r.verdict || null, deltaPct: finite(r.deltaPct) ? r.deltaPct : null, confidence: r.confidence || null };
        return { stepId: b.step.id, knob: b.knob, ...(b.idea ? { origem: 'descoberta', fonte: b.idea.fonte || null } : {}), ...(b.deep ? { origem: 'profundo' } : {}), ...(b.risk !== 'baixo' || b.idea ? { risco: b.risk } : {}), ...(round ? { extremo: true } : {}),
          status: result ? result.status : null, verdict: arm ? arm.verdict : null, compositeDelta: arm && finite(arm.compositeDelta) ? arm.compositeDelta : null, benches,
          guard: result && result.guard ? String(result.guard) : null, restoreFailed };
      };
      const save = () => {
        for (const b of batch) if (!(memory.record('proposta', { data: dataOf(b) }) > 0)) log('proposta', 'o resultado da proposta não gravou');
        const left = cerebro.readRetestar().filter((k) => !batch.some((b) => b.knob === k));
        if (left.length !== cerebro.readRetestar().length && !memory.setMeta(cerebro.RETESTAR_KEY, JSON.stringify(left))) log('retificar', 'a lista para retestar não gravou');
        emit({ propostas: true });
      };
      if (run.interrupted || (result && result.status === 'cancelled')) { // a pessoa voltou: não conta como teste concluído
        if (restoreFailed) save(); // a volta que falhou nunca se perde (e o ajuste não é testado de novo por 30 dias)
        return;
      }
      if (result && result.status === 'aborted' && !began) { // guarda antes de medir (quente, bateria, ocupado): passa sozinha
        if (LAB_PASSING_GUARDS.has(result.guard)) holdFor(result.guard);
        if (restoreFailed) save();
        return;
      }
      if (c.permission === 'pedir') consumeTool(action); // só um teste que terminou gasta a autorização
      if (began) recordTest();
      save();
    } finally { cerebro.active = null; }
  }

  const pct = (v) => `${fmtNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })}%`;
  const TESTADO = { melhorou: 'cortex.ciclo.testeMelhorou', piorou: 'cortex.ciclo.testePiorou', 'sem-diferenca': 'cortex.ciclo.testeIgual', misto: 'cortex.ciclo.testeMisto' };
  /** As propostas para a página: cada item do último plano com a evidência que o Cortex tem neste PC. */
  function proposals() {
    return safe('propostas', () => {
      const plan = lastPlan();
      if (!plan || !plan.data) return { at: null, items: [] };
      const t = now();
      const deepLast = memory.events({ kind: 'analise-profunda', from: t - 90 * DAY, limit: 1, order: 'desc' })[0];
      const signals = new Set((deepLast && deepLast.data && deepLast.data.signals) || []);
      const ledger = Skills.ledger(memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 2000, order: 'desc' }), isGame);
      const tests = memory.list('proposta', { limit: 2000 });
      const applied = memory.events({ kind: 'otimizacao', from: plan.at - DAY, limit: 50, order: 'desc' });
      const afterBoot = memory.events({ kind: 'otimizacao-reinicio', from: plan.at - DAY, limit: 1, order: 'desc' })[0];
      const c = config();
      let ctxUso = null;
      const items = (plan.data.steps || []).filter((s) => s.method !== 'manual').slice(0, 40).map((step) => {
        const evidence = [];
        if (step.why) evidence.push(step.why);
        if (step.category === 'inicio' && signals.has('inicio_pesado')) evidence.push(txt('cortex.ciclo.verificacaoCompletaAchouProgramasDemais'));
        if (step.category === 'energia' && (signals.has('clock_queda') || signals.has('temp_cpu'))) evidence.push(txt('cortex.ciclo.verificacaoCompletaViuProcessadorQuente'));
        const named = ledger.find((row) => step.title && step.title.toLowerCase().includes(row.name.toLowerCase().replace(/\.exe$/, '')));
        if (named) evidence.push(txp('cortex.ciclo.esteveEmLentidoes', named.events, { nome: named.name }));
        const knobs = lowKnobs(step);
        const mine = tests.filter((r) => r.data && r.data.stepId === step.id);
        const knobName = (k) => (Lab.knob(k) || {}).label || k;
        let status = 'proposta';
        for (const r of mine.slice(-6)) {
          const name = knobName(r.data.knob);
          const delta = finite(r.data.compositeDelta) && r.data.compositeDelta !== 0 ? ` (${pct(r.data.compositeDelta)})` : '';
          if (r.data.restoreFailed) evidence.push(txt('cortex.ciclo.testeiMasNaoConseguiVoltar', { name }));
          else evidence.push(TESTADO[r.data.verdict] ? txt(TESTADO[r.data.verdict], { name, delta }) : txt('cortex.ciclo.testeParou', { name }));
        }
        // O último teste de cada ajuste decide. Volta que falhou vence tudo; "provada" só sem nenhum ajuste testado piorando.
        const latest = new Map();
        for (const r of mine) latest.set(r.data.knob, r.data);
        const lastOf = [...latest.values()];
        const proved = lastOf.filter((d) => d.verdict === 'melhorou' && !d.restoreFailed).map((d) => knobName(d.knob));
        const worse = lastOf.some((d) => d.verdict === 'piorou');
        const restoreFailed = lastOf.some((d) => d.restoreFailed);
        if (restoreFailed) status = 'volta-falhou';
        else if (proved.length && !worse) status = 'provada';
        else if (proved.length) status = 'misto';
        else if (mine.length && knobs.every((k) => latest.has(k) && latest.get(k).verdict)) status = 'sem-ganho';
        // Ideia 6: o que o ajuste que ganhou piorou, pesado pelo uso da pessoa (e pelas respostas que ela já deu).
        let colateral = null;
        for (const d of lastOf) {
          if (!(d.verdict === 'melhorou' || d.verdict === 'misto') || d.restoreFailed || !d.benches) continue;
          const col = colateralDe(d.knob, d.benches, ctxUso || (ctxUso = contextosAgora()));
          for (const x of [...col.informar, ...col.usar]) evidence.push(x.texto);
          if (col.evitar) status = 'evitar';
          if (col.pergunta && !colateral) colateral = col.pergunta.texto;
        }
        const untested = (Array.isArray(step.knobs) ? step.knobs : []).filter((k) => !latest.has(k)).length;
        const done = applied.flatMap((e) => (e.data && e.data.records) || []).filter((r) => r.stepId === step.id);
        if (done.length) {
          status = done.every((r) => r.undone) ? 'desfeita' : 'aplicada';
          evidence.push(status === 'aplicada' ? txt('cortex.ciclo.voceAplicouPeloPlanoFica') : txt('cortex.ciclo.foiAplicadaDepoisDesfeita'));
          if (step.method === 'reiniciar' && afterBoot && afterBoot.data) evidence.push(afterBoot.data.status === 'completed' ? txt('cortex.ciclo.conferiDepoisReinicioContraMedicao') : txt('cortex.ciclo.conferenciaDepoisReinicioAindaNao'));
        }
        const testable = knobs.length > 0 && status !== 'aplicada' && status !== 'volta-falhou';
        const pendingKnobs = knobs.filter((k) => !mine.some((r) => r.data && r.data.knob === k && r.at >= t - PROPOSAL_AGAIN_MS));
        return { id: step.id, title: step.title, category: step.category, method: step.method, risk: step.risk, status, evidence: evidence.slice(0, 8),
          proved, untested, restoreFailed, testable, willTest: testable && pendingKnobs.length > 0 && c.permission !== 'observar', ...(colateral ? { colateral } : {}) };
      });
      return { at: plan.at, items, permission: c.permission };
    }, { at: null, items: [] });
  }

  /*
   * Ideia 6 (item 20): o ajuste ganhou no geral mas piorou algum teste. Contexto que a pessoa não usa só é informado;
   * resposta anterior vale (até a perda dobrar); o resto vira UMA pergunta por ajuste.
   */
  function contextosAgora() {
    const t = now();
    const ledger = safe('colateral', () => Skills.ledger(memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 2000, order: 'desc' }), isGame), []) || [];
    const jogos = memory.events({ kind: 'sessao', from: t - 30 * DAY, limit: 1000 }).filter((e) => e && e.data && (e.data.jogo === true || (typeof e.data.game === 'string' && e.data.game))).length;
    const programas = [...ledger.map((r) => r.name), ...(typeof deps.programas === 'function' ? safe('colateral', deps.programas, []) || [] : [])];
    return Replay.contextosDaPessoa({ programas, jogos });
  }
  function colateralDe(knob, benches, contextos = contextosAgora()) {
    const respostas = memory.list('colateral', { limit: 500 }).map((r) => r.data).filter((d) => d && d.knob === knob && d.resposta);
    return Replay.colateral({ knob, label: (Lab.knob(knob) || {}).label || knob, benches, contextos, respostas });
  }
  /** As perguntas de efeito colateral em aberto (no máximo uma por ajuste), para a Conversa. */
  function colateralPerguntas() {
    const latest = new Map();
    for (const r of memory.list('proposta', { limit: 2000 })) if (r.data && r.data.knob) latest.set(r.data.knob, r.data);
    const ctx = contextosAgora();
    const out = [];
    for (const [knob, d] of latest) {
      if (!(d.verdict === 'melhorou' || d.verdict === 'misto') || d.restoreFailed || !d.benches) continue;
      const c = colateralDe(knob, d.benches, ctx);
      if (c.pergunta) out.push(c.pergunta);
    }
    return out.slice(0, 3);
  }
  /** A resposta da pessoa ('tudo-bem' | 'importa') vale para cada contexto da pergunta, com a perda medida. */
  function responderColateral(knob, resposta) {
    return safe('colateral', () => {
      if (typeof knob !== 'string' || !['tudo-bem', 'importa'].includes(resposta)) return { ok: false };
      const q = colateralPerguntas().find((p) => p.knob === knob);
      if (!q) return { ok: false, reason: txt('cortex.ciclo.essaPerguntaJaFoiRespondida') };
      let ok = true;
      for (const c of q.contextos) {
        const vars = { contexto: Replay.nomeDoContexto(c.contexto), ajuste: (Lab.knob(knob) || {}).label || knob, perda: fmtNumber(c.perdaPct, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) };
        const texto = txt(resposta === 'importa' ? 'cortex.ciclo.disseQueImporta' : 'cortex.ciclo.aceitouPerder', vars);
        if (!(memory.record('colateral', { data: { knob, contexto: c.contexto, resposta, perdaPct: c.perdaPct, texto } }) > 0)) ok = false;
      }
      emit({ propostas: true, convites: true });
      return { ok };
    }, { ok: false });
  }
  Object.assign(cerebro, {
    colateralPerguntas, observeOptimization, observePlan, proposalInstrument, proposals, responderColateral
  });
}

module.exports = { instalarPropostas };
