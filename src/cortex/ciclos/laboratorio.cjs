/*
 * Cortex · a memória do laboratório: as rodadas guardadas, o que cada uma provou, o recomeço depois de um corte e a
 * migração do histórico antigo do laboratório para a memória eterna.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Lab = require('../../lab.js');
const Receitas = require('../receitas.cjs');
const Salas = require('../salas.cjs');
const { finite } = require('./comum.cjs');

function instalarLaboratorio(cerebro) {
  const { emit, log, memory, noteLab, now, safe } = cerebro;

  /* ---------- Laboratório (sala do Cortex): a memória do lab na memória eterna ---------- */

  /*
   * A memória do laboratório (evidência por ajuste, valores recusados e rodadas) mora nos registros 'laboratorio' e
   * 'rodada', só de acréscimo. O motor do lab (o da pessoa e o do otimizador) lê labMemory() antes de rodar e
   * labRemember() grava o que a rodada mudou; o resultado concluído vira prova experimental no mapa (ajuste → teste,
   * com o valor e o efeito medido). Recomeçar do zero é um registro de recomeço: o motor esquece, nada é apagado.
   */
  /*
   * Antes da migração do 'nexo-lab-v1' dar certo (meta 'cortex.lab.migrado'), a memória eterna do lab NÃO vale: o
   * labMemory() responde ok:false (migrated:false) e o motor segue com a cópia local que a tela manda, como antes da
   * fusão; o labRemember não grava delta nem rodada (eles seriam calculados contra um estado vazio). O labForRun, no
   * começo de cada rodada, tenta migrar a cópia local primeiro.
   */
  const LAB_RUNS_SHOWN = 15;
  const labMigrated = () => !!safe('laboratorio', () => memory.getMeta('cortex.lab.migrado'), null);
  let labCache = null;
  function labMemory() {
    if (labCache) return labCache;
    const data = safe('laboratorio', () => {
      const migrated = labMigrated();
      const folded = Salas.labFold(memory.list('laboratorio', { limit: 100000 }));
      const clean = Lab.sanitizeMemory(folded.evidence, folded.tabu);
      const runs = memory.list('rodada', { limit: LAB_RUNS_SHOWN }).reverse().map((r) => ({ ...r.data, at: finite(r.data && r.data.at) ? r.data.at : r.at }));
      const marks = memory.list('laboratorio', { since: runs.length ? runs[runs.length - 1].at : 0, limit: 50 }).filter((r) => r.data && r.data.recomeco).map((r) => ({ at: r.at, recomeco: true }));
      const merged = [...runs, ...marks].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, LAB_RUNS_SHOWN);
      const totalRuns = memory.list('rodada', { limit: 100000 }).length;
      return migrated ? { ok: true, migrated: true, evidence: clean.evidence, tabu: clean.tabu, runs: merged, totalRuns }
        : { ok: false, migrated: false, evidence: {}, tabu: [], runs: merged, totalRuns };
    }, null);
    if (data && data.migrated) labCache = data;
    return data || { ok: false, migrated: false, evidence: {}, tabu: [], runs: [], totalRuns: 0 };
  }
  /** A memória para uma rodada: a eterna (migrando antes a cópia local, se preciso) ou, sem migração, a cópia local. */
  function labForRun(local) {
    const l = local && typeof local === 'object' ? local : {};
    if (!labMigrated()) migrateLab({ evidence: l.evidence, tabu: l.tabu, runs: l.runs });
    const stored = labMemory();
    if (stored.ok && stored.migrated) return { evidence: stored.evidence, tabu: stored.tabu, eternal: true };
    const clean = Lab.sanitizeMemory(l.evidence, l.tabu);
    return { evidence: clean.evidence, tabu: clean.tabu, eternal: false };
  }
  /** Grava o que uma rodada mudou (delta), a linha do histórico (só a do laboratório da pessoa) e a prova no mapa. */
  function labRemember(before, result, origem = 'pessoa') {
    return safe('laboratorio', () => {
      if (!result || typeof result !== 'object') return false;
      const clean = Lab.sanitizeMemory(result.evidence, result.tabu);
      const delta = Salas.labDelta(before, clean);
      const run = Salas.labRun(result, origem);
      if (labMigrated()) { // sem a migração, a cópia local (que a tela guarda) é a única memória do lab
        memory.batch(() => {
          if (delta && !(memory.record('laboratorio', { data: { origem, ...delta } }) > 0)) throw new Error('a memória do laboratório não gravou');
          if (origem === 'pessoa' && !(memory.record('rodada', { data: run }) > 0)) throw new Error('a rodada não gravou');
        });
      }
      labCache = null;
      if (result.status === 'completed') {
        const arms = (Array.isArray(result.arms) ? result.arms : []).slice(0, 64).map((arm) => ({ knob: arm && arm.knob, value: arm && arm.value, verdict: arm && arm.verdict, compositeDelta: arm && finite(arm.compositeDelta) ? arm.compositeDelta : null,
          results: Object.fromEntries(Object.entries((arm && arm.results) || {}).slice(0, 12).map(([b, r]) => [b, { verdict: r && r.verdict, confidence: r && r.confidence, deltaPct: r && finite(r.deltaPct) ? r.deltaPct : null }])) }));
        const combinacao = Receitas.daRodada(result); // o cientista noturno compila as receitas a partir daqui
        const data = { origem, status: result.status, arms, verdict: run.verdict, goal: run.goal, ...(combinacao ? { combinacao } : {}) };
        if (!(memory.addEvent({ kind: 'lab', at: now(), data }) > 0)) log('laboratorio', 'o evento do laboratório não gravou');
        noteLab(data); // prova experimental: ajuste → teste, com o valor e o efeito medido
      }
      emit({ laboratorio: { origem, verdict: run.verdict } });
      return true;
    }, false);
  }
  function labRestart() {
    return safe('laboratorio', () => {
      const ok = memory.record('laboratorio', { data: { recomeco: true } }) > 0;
      labCache = null;
      if (!ok) log('laboratorio', 'o recomeço do laboratório não gravou');
      return ok;
    }, false);
  }
  /*
   * Migração única do 'nexo-lab-v1' (evidência, bloqueios e até 15 rodadas), num lote atômico e idempotente. Junta,
   * nunca regride: registros já gravados e a cópia local se combinam no labFold (por ajuste, vence quem tem mais testes;
   * bloqueios em união). Um "Recomeçar do zero" feito antes da migração continua valendo: aí só as rodadas entram.
   */
  const MIGRATED_LAB = 'cortex.lab.migrado';
  function migrateLab(local) {
    try {
      if (memory.getMeta(MIGRATED_LAB)) return { ok: true, migrated: 0 };
      const l = local && typeof local === 'object' ? local : {};
      const restarted = memory.list('laboratorio', { limit: 100000 }).some((r) => r.data && r.data.recomeco);
      const clean = restarted ? { evidence: {}, tabu: [] } : Lab.sanitizeMemory(l.evidence, l.tabu);
      const runs = (Array.isArray(l.runs) ? l.runs : []).slice(0, LAB_RUNS_SHOWN).filter((r) => r && typeof r === 'object' && finite(r.at));
      memory.batch(() => {
        if ((Object.keys(clean.evidence).length || clean.tabu.length) && !(memory.record('laboratorio', { data: { origem: 'migrada', evidence: clean.evidence, tabu: clean.tabu } }) > 0)) throw new Error('a memória do laboratório não gravou');
        const known = new Set(memory.list('rodada', { limit: 100000 }).map((x) => x.data && x.data.at)); // já gravada pelo processo principal
        for (const r of runs.slice().reverse()) { // da mais antiga para a mais nova: a lista sai na ordem certa
          if (known.has(r.at)) continue;
          const data = { at: r.at, headline: String(r.headline || '').slice(0, 200), verdict: String(r.verdict || '').slice(0, 20), arms: finite(r.arms) ? r.arms : 0, combos: finite(r.combos) ? r.combos : 0,
            autonomy: r.autonomy === 'autonomo' ? 'autonomo' : 'assistido', adopted: r.adopted === true, origem: 'migrada' };
          if (!(memory.record('rodada', { data }) > 0)) throw new Error('a rodada migrada não gravou');
        }
        if (!memory.setMeta(MIGRATED_LAB, String(now()))) throw new Error('a marca da migração não gravou');
      });
      labCache = null;
      return { ok: true, migrated: runs.length };
    } catch (e) {
      labCache = null;
      log('laboratorio', `migração do laboratório: ${(e && e.message) || e}`);
      return { ok: false, migrated: 0 };
    }
  }
  Object.assign(cerebro, { labForRun, labMemory, labRemember, labRestart, migrateLab });
}

module.exports = { instalarLaboratorio };
