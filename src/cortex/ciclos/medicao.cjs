/*
 * Cortex · medir e agir: referência de desempenho por modo, rodadas de medição, a espera crescente depois de bloqueios,
 * o ponto de restauração do "Pode testar", o braço do laboratório (labArm) e a ação pedida pelo motor (act).
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Experiment = require('../../experiment.js');
const Lab = require('../../lab.js');
const Receitas = require('../receitas.cjs');
const Evidence = require('../evidencia.cjs');
const { t: txt } = require('../../i18n.js');
const {
  BENCH_ROUNDS, HOLD_MAX_MS, HOLD_MS, HOT_C, LAB_PASSING_GUARDS, MIN, NO_BACKGROUND_REF, POINT_MAX_AGE,
  REF_MAX_AGE, RISKS, RUN_SCOPED, finite, labOutcome, noCost
} = require('./comum.cjs');

function instalarMedicao(cerebro) {
  const {
    anomalyOf, bench, benchesHere, busy, config, deep, deps, emit, heavyHeld, knobsHere, labRun, log, map, memory,
    now, onBattery, opening, recordTest, remember, safe, today
  } = cerebro;

  const readRef = (mode) => { try { const r = JSON.parse(memory.getMeta(`cortex.ref.${mode}`) || 'null'); return r && Array.isArray(r.values) && finite(r.at) ? r : null; } catch (_) { return null; } };
  const freshRef = (ref, mode) => !!ref && now() - ref.at <= REF_MAX_AGE && (!RUN_SCOPED.has(mode) || ref.abertura === opening);
  function writeRef(mode, values) {
    const sorted = values.slice().sort((a, b) => a - b);
    const ref = { values, median: sorted[Math.floor(sorted.length / 2)], at: now() };
    if (RUN_SCOPED.has(mode)) ref.abertura = opening;
    if (!memory.setMeta(`cortex.ref.${mode}`, JSON.stringify(ref))) { log('referencia', `a referência de ${mode} não gravou`); return false; }
    return true;
  }
  /**
   * Antes de medir: na tomada e com o processador abaixo do limite quente do lab. Nada mediu ainda, então a falha não
   * conta como teste concluído (e a referência só espera, sem marcar o dia como falho).
   */
  async function guardMeasure() {
    if (onBattery()) throw noCost(txt('cortex.ciclo.bateriaCortexNaoMedeEspero'), 'bateria');
    if (typeof deps.sample !== 'function') return;
    const s = await Promise.resolve().then(deps.sample).catch(() => null);
    if (s && s.onBattery) throw noCost(txt('cortex.ciclo.bateriaCortexNaoMedeEspero'), 'bateria');
    if (s && finite(s.tempC) && s.tempC >= HOT_C) throw noCost(txt('cortex.ciclo.processadorEstaCEsperoEsfriar', { tempC: Math.round(s.tempC), HOTC: HOT_C }), 'quente');
  }

  /** Rodadas do teste; null se cortadas (a pessoa voltou, o lab/benchmark/análise dela começou, ficou ocupado ou foi para a bateria). */
  async function rounds(mode) {
    const quiet = typeof deps.quiet === 'function' ? deps.quiet : async () => ({ ok: true });
    const calm = await quiet();
    if (calm && calm.ok === false) throw noCost(calm.motivo === 'disco' ? txt('cortex.ciclo.discoEstavaOcupadoAtualizacaoAntivirus') : txt('cortex.ciclo.outroProgramaEstavaUsandoProcessador'), 'ocupado');
    const out = [];
    const cut = async () => cerebro.active.interrupted || !deep() || onBattery() || !!(await busy());
    for (let i = 0; i < BENCH_ROUNDS; i++) {
      if (await cut()) return null;
      out.push(Number(await bench(mode)));
      if (await cut()) return null;
    }
    return out;
  }

  /**
   * Medir = 5 rodadas agora contra a referência guardada deste teste (NexoExperiment, mesma regra de ruído). Sem
   * referência, ou com mais de 30 dias: as rodadas viram a referência e o passo fica por fazer ('interrompido' com o
   * motivo 'sem-referencia', 0.11.17): a próxima medição compara. Rodada sem número (worker que caiu) não entra; com
   * poucas rodadas válidas, ou comparação inconclusiva, o passo também fica por fazer. Nunca devolve um resultado fora
   * do vocabulário do motor (antes virava 'invalido').
   * Evidência contínua (item 27): `weight` (0 a 1) diz quanto o resultado pesa, pela razão efeito/ruído (Evidence.ofBench).
   */
  async function measure(target) {
    const mode = String(target).replace(/^bench:/, '');
    if (!Lab.BENCHES.includes(mode)) throw noCost(`teste desconhecido: ${mode}`);
    if (!benchesHere.includes(mode)) throw noCost(txt('cortex.ciclo.testeNaoExisteNesteSistema', { mode }));
    await guardMeasure();
    const ref = readRef(mode);
    const raw = await rounds(mode);
    if (!raw) return { observed: 'interrompido' };
    const values = raw.filter(finite);
    if (values.length < Evidence.MIN_ROUNDS) return { observed: 'interrompido', motivo: 'medida-instavel', reason: txt('cortex.ciclo.algumasRodadasTesteNaoDeram') };
    if (!freshRef(ref, mode)) {
      if (!writeRef(mode, values)) throw new Error(txt('cortex.ciclo.referenciaNaoPodeSerGuardada', { mode })); // senão mediria de novo para sempre
      return { observed: 'interrompido', motivo: 'sem-referencia', reason: txt('cortex.ciclo.guardeiEstaMedidaComoReferencia') };
    }
    const r = Experiment.compare(ref.values, values);
    const observed = r.verdict === 'melhorou' ? 'sobe' : r.verdict === 'piorou' ? 'desce' : r.verdict === 'sem-diferenca' ? 'igual' : null;
    if (!observed) return { observed: 'interrompido', motivo: 'medida-instavel', reason: txt('cortex.ciclo.comparacaoReferenciaNaoFechouMeco') };
    const evidenceId = memory.record('trecho', { data: { bench: mode, referencia: ref.values, referenciaEm: ref.at, agora: values, verdict: r.verdict, deltaPct: r.deltaPct, noisePct: r.noisePct } });
    const weight = Evidence.ofBench(observed, r.deltaPct, r.noisePct);
    const out = { observed, weight, significant: Evidence.significantBench(observed, weight) };
    if (evidenceId > 0) out.evidenceId = evidenceId;
    return out;
  }

  /**
   * Testes que um medir pode pedir: todo teste do mapa (causa → teste e ajuste → teste: o forjador prevê medir também o
   * teste ligado a um ajuste), que existe aqui e vale 30 dias. Antes só entravam os de causa → teste, e burst, latency e
   * timer nunca ganhavam referência.
   */
  const measurable = () => [...new Set(map.edges().flatMap((e) => [e.from, e.to]).filter((id) => String(id).startsWith('bench:')).map((id) => id.slice(6)))]
    .filter((b) => Lab.BENCHES.includes(b) && benchesHere.includes(b) && !RUN_SCOPED.has(b) && !NO_BACKGROUND_REF.has(b))
    .sort((a, b) => Lab.BENCHES.indexOf(a) - Lab.BENCHES.indexOf(b));
  /** Referência recusada: o porquê vai para o registro, no máximo 1 vez por dia por motivo (mesmo reabrindo o app). */
  function refusedRef(e, fallback = 'falhou') {
    const motivo = (e && e.motivo) || fallback;
    const key = `cortex.ref-recusa.${motivo}`;
    const day = today();
    if (memory.getMeta(key) === day) return;
    memory.setMeta(key, day);
    log('referencia', `referência não feita: ${(e && e.message) || e}`, 'aviso');
  }
  /**
   * No profundo, uma referência por tique: a que falta ou está velha. Também a de um teste que uma investigação aberta
   * vai medir: qualquer referência feita depois da anomalia vale o mesmo que a primeira medição dela (que viraria a
   * referência), e esperar por ela prendia a referência para sempre quando a investigação só esperava.
   */
  async function buildReference() {
    if (cerebro.active || !deep() || held() || await heavyHeld() || await busy()) return;
    const day = today();
    const mode = measurable().find((b) => !freshRef(readRef(b), b) && memory.getMeta(`cortex.ref-falhou.${b}`) !== day);
    if (!mode) return;
    try { await guardMeasure(); } catch (e) { refusedRef(e); holdFor(e.motivo); return; } // na bateria ou quente: espera, sem marcar o dia
    cerebro.active = { type: 'referencia', alvo: `bench:${mode}`, interrupted: false };
    cerebro.testRan = true;
    try {
      const values = await rounds(mode);
      if (values && !writeRef(mode, values)) memory.setMeta(`cortex.ref-falhou.${mode}`, day);
    } catch (e) {
      if (!e.semCusto) memory.setMeta(`cortex.ref-falhou.${mode}`, day); // o teste falhou de verdade: tenta de novo amanhã
      refusedRef(e, e && e.motivo ? null : `falhou.${mode}`);
      holdFor(e && e.motivo);
    } finally { cerebro.active = null; }
  }

  /** Bloqueio passageiro em vigor (motivo) ou null. */
  let hold = null;
  const held = () => (hold && now() < hold.until ? hold.motivo : null);
  /**
   * Cada bloqueio seguido do mesmo motivo espera o dobro (10 min, 20, 40... até 2 h). Um teste que roda de verdade
   * zera a sequência.
   */
  const holdStreak = new Map();
  function holdFor(motivo) {
    if (!motivo || motivo === 'ponto') return;
    const n = holdStreak.get(motivo) || 0;
    holdStreak.set(motivo, n + 1);
    hold = { motivo, until: now() + Math.min(HOLD_MS * 2 ** n, HOLD_MAX_MS) };
  }

  /** O ponto de restauração criado no "Pode testar" (meta 'cortex.ponto' = { at, note }), se ainda vale (24 h). */
  function readPoint() {
    try {
      const p = JSON.parse(memory.getMeta('cortex.ponto') || 'null');
      return p && finite(p.at) && p.at <= now() + MIN && now() - p.at <= POINT_MAX_AGE ? p : null;
    } catch (_) { return null; }
  }

  /**
   * Um braço do lab só com o ajuste pedido (sem combinações e sem adotar: no fim, volta ao original). A permissão
   * (sozinho, ou o pedido aprovado) é o consentimento: o lab confere a frase de novo. Grava o evento 'lab', avisa a tela
   * (Diário de alterações e volta que falhou) e alimenta o mapa.
   */
  async function labArm(knob, allowRisk, needsPoint, point, extra = {}) {
    const knobs = Array.isArray(knob) ? knob : [knob];
    const { combos = 0, autonomy = 'assistido', ...tag } = extra;
    let result;
    try {
      // Pessoa presente (o "Testar agora"): o registro de administrador pode pedir o UAC a ela.
      result = await labRun({ onlyKnobs: knobs, maxArms: knobs.length, combos, autonomy, allowRisk, presente: cerebro.forcing !== null,
        consent: { acknowledged: true, phrase: Lab.CONSENT_PHRASE }, requireRestorePoint: needsPoint,
        restorePoint: point ? { ok: true, created: false, note: txt('cortex.ciclo.criadoQuandoVoceAutorizouTeste') } : null });
    } catch (e) { if (e && typeof e === 'object') e.semCusto = true; throw e; } // o lab nem começou (ex.: já estava rodando)
    safe('lab-mapa', () => {
      for (const k of knobs) {
        const arm = (result && Array.isArray(result.arms) ? result.arms : []).find((x) => x && x.knob === k) || null;
        const info = Lab.knob(k) || {};
        const slim = { origem: 'cortex', knob: k, ...(info.deep ? { label: info.label, risk: info.risk, profundo: true } : {}), status: result && result.status, verdict: arm ? arm.verdict : null, compositeDelta: arm ? arm.compositeDelta ?? null : null,
          restoreFailed: !!(result && result.restoreFailed), comecou: !!(result && result.baseline != null), ...(tag.rodada ? tag.rodada[k] || {} : tag) };
        memory.addEvent({ kind: 'lab', at: now(), data: slim });
        emit({ lab: slim }); // a tela (em qualquer página) registra no Diário de alterações e avisa se a volta falhou
      }
      const combinacao = Receitas.daRodada(result);
      if (combinacao) memory.addEvent({ kind: 'lab', at: now(), data: { origem: 'cortex', status: 'completed', combinacao } });
      // O modo extremo manteve a combinação confirmada: a tela põe no Diário de alterações, com volta em um clique.
      if (result && result.adopted) {
        // Ajustes do registro mantidos (laboratório profundo): cada um com o valor de antes, para o Diário reverter.
        const registry = (Array.isArray(result.adopted.registry) ? result.adopted.registry : []).slice(0, 16);
        const adotado = { origem: 'cortex', adotado: { name: String(result.adopted.name || 'Nexo — Ajustado').slice(0, 80), guid: result.adopted.guid || null, before: result.adopted.before || null, registry },
          knobs: (result.combination && Array.isArray(result.combination.knobs) ? result.combination.knobs : []).slice(0, 8), compositeDelta: result.combination && finite(result.combination.compositeDelta) ? result.combination.compositeDelta : null };
        memory.addEvent({ kind: 'lab', at: now(), data: { origem: 'cortex', adotado: adotado.adotado.name, knobs: adotado.knobs, compositeDelta: adotado.compositeDelta } });
        emit({ lab: adotado });
      }
      cerebro.noteLab(result);
    }, null);
    return result;
  }

  async function intervene(action) {
    const c = config();
    if (c.permission !== 'pedir' && c.permission !== 'sozinho') throw noCost(txt('cortex.ciclo.permissaoAtualNaoDeixaMexer'));
    const knob = String(action.target).replace(/^ajuste:/, '');
    const info = Lab.knob(knob);
    if (!info) throw noCost(txt('cortex.ciclo.ajusteForaEspacoLaboratorio', { knob }));
    if (!knobsHere.includes(knob)) throw noCost(txt('cortex.ciclo.ajusteNaoExisteNesteSistema', { label: info.label || knob }));
    const allowRisk = c.maxRisk; // baixo, ou alto com o modo extremo ligado
    if (RISKS.indexOf(info.risk) > RISKS.indexOf(allowRisk)) throw noCost(txt('cortex.ciclo.ajusteAcimaRiscoLiberadoModo'));
    if (onBattery()) throw noCost(txt('cortex.ciclo.bateriaCortexNaoMexeAjustes'), 'bateria');
    // Acima do risco baixo: só com o ponto de restauração criado quando a pessoa autorizou (ela estava presente; o
    // Cortex nunca abre o UAC com o PC desacompanhado). No risco baixo, nenhum ponto é criado.
    const needsPoint = info.risk !== 'baixo';
    const point = needsPoint ? readPoint() : null;
    if (needsPoint && !point) throw noCost(txt('cortex.ciclo.semPontoRestauracaoRecenteEle'), 'ponto');
    const result = await labArm(knob, allowRisk, needsPoint, point);
    if (cerebro.active.interrupted) return { observed: 'interrompido' };
    try { return labOutcome(result, knob); } catch (e) {
      // Guarda da pré-checagem (quente, bateria, ocupado...): o lab parou antes de mexer e de medir.
      if (result && result.status === 'aborted' && result.baseline == null) {
        e.semCusto = true;
        if (LAB_PASSING_GUARDS.has(result.guard)) e.motivo = result.guard; // passa sozinha: tenta de novo depois
      }
      throw e;
    }
  }

  /**
   * A ação que o motor pede. null só para esperar (o resultado chega com a próxima lentidão igual).
   * O motor manda tudo num objeto só ({ type, target, cost, risk, inv, symptom }); `info` é opcional (testes).
   */
  cerebro.testRan = false; // um teste pesado (ou referência) rodou neste tique: no máximo um por tique
  async function act(action, info = {}) {
    const a = action || {};
    const inv = info.inv ?? a.inv;
    const symptom = info.symptom ?? a.symptom;
    if (a.type === 'lembrar') return remember(a.target, symptom, info.anomaly || anomalyOf(inv));
    if (a.type === 'esperar') return null;
    if (a.type !== 'medir' && a.type !== 'intervir') throw new Error(txt('cortex.ciclo.acaoDesconhecida', { type: a.type }));
    if (a.type === 'intervir' && config().permission === 'observar') throw new Error(txt('cortex.ciclo.soObservarCortexNaoMexe2'));
    // Teste pesado só no profundo (Review Focus 4), menos o "Testar agora" da pessoa naquela investigação.
    if (!deep() && !(cerebro.forcing != null && cerebro.forcing === inv)) return { observed: 'interrompido' };
    if (await heavyHeld()) return { observed: 'interrompido', motivo: 'ocupado', reason: txt('cortex.ciclo.windowsAindaEstaTerminandoManutencao') };
    if (cerebro.active) throw new Error(txt('cortex.ciclo.jaHaTesteCortexRodando'));
    cerebro.active = { type: a.type, alvo: a.target, inv, risk: a.type === 'intervir' ? (Lab.knob(String(a.target).replace(/^ajuste:/, '')) || {}).risk || a.risk : null, interrupted: false };
    cerebro.testRan = true;
    try {
      const o = a.type === 'medir' ? await measure(a.target) : await intervene(a);
      // Interrompido não mediu; 'sem-referencia' virou a referência do teste (referências não contam no orçamento).
      if (o && o.observed !== 'interrompido' && o.observed !== 'sem-referencia') { recordTest(); holdStreak.clear(); }
      return o;
    } catch (e) {
      if (!cerebro.active.interrupted && !(e && e.semCusto)) recordTest(); // falhou depois de começar: o teste foi executado
      log(a.type, e, 'aviso'); // o motor registra 'falhou' (ou 'interrompido', se passageiro); aqui fica o porquê
      // Bloqueio passageiro: não é falha, a ação continua na investigação (e testes esperam HOLD_MS).
      if (e && e.semCusto && e.motivo && !cerebro.active.interrupted) {
        holdFor(e.motivo);
        return { observed: 'interrompido', motivo: e.motivo, reason: String(e.message || e.motivo).slice(0, 200) };
      }
      throw e;
    } finally { cerebro.active = null; }
  }
  Object.assign(cerebro, { act, buildReference, guardMeasure, held, holdFor, labArm, readPoint });
}

module.exports = { instalarMedicao };
