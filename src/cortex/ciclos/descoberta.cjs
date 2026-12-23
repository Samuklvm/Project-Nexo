/*
 * Cortex · ciclo de descoberta: uma vez por dia a IA procura ideias na internet (a marca da tentativa é gravada antes),
 * e cada ideia vira teste no laboratório quando é segura.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Descoberta = require('../descoberta.js');
const Lab = require('../../lab.js');
const { DAY, RISKS, finite } = require('./comum.cjs');

/** Por que o portão de origem segurou a ideia (../ppmf.cjs) → o que a página mostra. */
const ESPERA = { 'so-palpite': 'so-internet', vencida: 'vencida' };

function instalarDescoberta(cerebro) {
  const { busy, config, deep, deps, emit, held, iaReady, knobsHere, log, memory, now, safe } = cerebro;

  /* ---------- Descobertas na internet (rodada 0.11.14; src/cortex/descoberta.js) ---------- */
  const DESCOBERTA_EVERY = DAY;
  function readDiscoveries() {
    try {
      const v = JSON.parse(memory.getMeta('cortex.descobertas') || 'null');
      return v && Array.isArray(v.ideas) ? v : { at: 0, tried: 0, ideas: [] };
    } catch (_) { return { at: 0, tried: 0, ideas: [] }; }
  }
  let discovering = false;
  /** Com a IA conectada e o PC parado, no máximo uma vez por dia: busca, a IA lê e as ideias ficam guardadas. */
  async function discoveryInstrument() {
    if (discovering || cerebro.active || typeof deps.discover !== 'function' || !iaReady() || !deep() || held() || await busy()) return;
    const cur = readDiscoveries();
    const tried = Number(cur.tried) || 0;
    // Relógio que voltou (tried no futuro) não trava a descoberta para sempre: vale como nunca tentada.
    if (tried <= now() && now() - tried < DESCOBERTA_EVERY) return;
    // Uma tentativa por dia, mesmo se falhar. Sem conseguir gravar a marca, nem tenta: senão buscaria a cada ciclo.
    if (!memory.setMeta('cortex.descobertas', JSON.stringify({ ...cur, tried: now() }))) { log('descoberta', 'a marca da tentativa não gravou', 'aviso'); return; }
    discovering = true;
    try {
      const knobs = knobsHere.map((id) => { const k = Lab.knob(id) || {}; return { id, label: k.label || id, risk: k.risk || 'baixo' }; });
      const out = await deps.discover({ knobs });
      if (!out || !out.ok) { log('descoberta', (out && out.reason) || 'sem resultado', 'aviso'); return; }
      const fresh = Array.isArray(out.ideas) ? out.ideas : [];
      const ideas = Descoberta.merge(cur.ideas, fresh);
      if (!memory.setMeta('cortex.descobertas', JSON.stringify({ at: now(), tried: now(), ideas }))) { log('descoberta', 'as descobertas não gravaram'); return; }
      if (fresh.length) memory.record('descoberta', { data: { ideias: fresh.map((i) => ({ titulo: i.titulo, ajuste: i.ajuste, fonte: i.fonte })), via: out.via || null } });
      emit({ descobertas: true });
    } catch (e) { log('descoberta', e, 'aviso'); } finally { discovering = false; }
  }
  /** As descobertas para a página: cada ideia com o que o Cortex fez com ela. */
  function discoveries() {
    return safe('descobertas', () => {
      const d = readDiscoveries();
      const c = config();
      const tests = memory.list('proposta', { limit: 2000 });
      const items = d.ideas.map((i) => {
        const info = i.ajuste ? Lab.knob(i.ajuste) : null;
        let status = 'ideia';
        let verdict = null;
        let delta = null;
        if (info && knobsHere.includes(i.ajuste)) {
          const t = tests.filter((r) => r.data && r.data.knob === i.ajuste).pop();
          if (t) { status = 'testado'; verdict = t.data.verdict || null; delta = finite(t.data.compositeDelta) ? t.data.compositeDelta : null; }
          else if (RISKS.indexOf(info.risk) > RISKS.indexOf(c.maxRisk)) status = 'acima-do-risco';
          else if (c.permission === 'observar') status = 'observando';
          else status = ESPERA[cerebro.ajusteLiberado(i.ajuste, info.risk, i).porque] || 'na-fila';
        }
        return { key: i.key, titulo: i.titulo, porque: i.porque, como: i.como, fonte: i.fonte, at: i.at, ajuste: info ? i.ajuste : null, label: info ? info.label || i.ajuste : null, risco: info ? info.risk : null, status, verdict, delta };
      });
      return { at: d.at || null, tried: d.tried || null, ativo: iaReady() && typeof deps.discover === 'function', items };
    }, { at: null, tried: null, ativo: false, items: [] });
  }
  Object.assign(cerebro, { discoveries, discoveryInstrument, readDiscoveries });
}

module.exports = { instalarDescoberta };
