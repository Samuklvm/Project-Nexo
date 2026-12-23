/*
 * Cortex · ciclo de replay: a cada 30 min revê uma conclusão antiga e, se uma investigação reabre, retifica o que tinha
 * concluído (e pede para testar de novo).
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Raciocinio = require('../raciocinio.js');
const Replay = require('../replay.js');
const { MIN, finite } = require('./comum.cjs');

function instalarReplay(cerebro) {
  const { anomalyOf, changed, emit, enqueue, log, memory, now, rotulo, safe, sentir } = cerebro;

  /*
   * Ideia 2 (item 18): uma previsão confiante que saiu errada é reinvestigada por replay, no máximo uma a cada 30 min.
   * Quando a conclusão se apoiou nela, a investigação reabre e mede de novo (a anomalia leva { replay }).
   */
  const REPLAY_EVERY = 30 * MIN;
  let replayAt = -Infinity;
  /** jaAgora: o cientista noturno refaz alguns seguidos, sem o intervalo entre um e outro. */
  function replayInstrument({ jaAgora = false } = {}) {
    if (!jaAgora && now() - replayAt < REPLAY_EVERY) return null;
    replayAt = now();
    const feitos = new Set(memory.list('replay', { limit: 2000 }).map((r) => r.ref));
    const previsoes = memory.list('previsao', { limit: 5000 });
    const erro = Replay.errosParaReplay(previsoes, feitos).find((p) => memory.latest('conclusao', { inv: p.inv })); // aberta: o motor ainda corrige sozinho
    if (!erro) return null;
    const regs = ['hipotese', 'crenca', 'experimento', 'conclusao'].flatMap((kind) => memory.list(kind, { inv: erro.inv, limit: 500 }));
    const caso = Replay.montarCaso(erro, regs);
    const b = Raciocinio.calibrador(previsoes.map((r) => r.data).filter((x) => x && finite(x.p)));
    const r = Replay.reavaliar(caso, { calibrar: (p) => (b.n >= 5 ? Raciocinio.calibrar(p, b) : p) });
    const id = memory.record('replay', { inv: erro.inv, ref: erro.id, data: { texto: r.texto, conclusao: r.conclusao, remedir: r.remedir, pAntes: r.pAntes, pAgora: r.pAgora, proxima: r.proxima, de: caso.desfecho.conclusao ? caso.desfecho.conclusao.id : null } });
    if (!(id > 0)) { log('replay', 'a reinvestigação não gravou'); return null; }
    sentir('errou');
    if (r.remedir) {
      const anomaly = anomalyOf(erro.inv);
      if (anomaly) enqueue({ ...anomaly, at: now(), data: { ...(anomaly.data || {}), replay: { previsao: erro.id, de: erro.inv, replay: id } } });
    }
    changed.add(erro.inv);
    return r;
  }

  /*
   * Ideia 4 (item 19): uma investigação reaberta (replay ou experimento contra) concluiu diferente da original. A
   * original fica como era; a retificação diz o que mudou e marca para retestar o que dependia dela.
   */
  const RETESTAR_KEY = 'cortex.retestar';
  function readRetestar() { try { const r = JSON.parse(memory.getMeta(RETESTAR_KEY) || '[]'); return Array.isArray(r) ? r.filter((k) => typeof k === 'string') : []; } catch (_) { return []; } }
  function retificarSeReaberta(inv) {
    return safe('retificar', () => {
      const head = memory.list('investigacao', { limit: 1000 }).find((r) => r.id === inv);
      const an = head && head.data && head.data.anomaly;
      const origem = an && an.data && (an.data.replay || an.data.reaberta);
      if (!origem) return null;
      const deInv = origem.de != null ? origem.de : origem.inv;
      const original = memory.latest('conclusao', { inv: deInv });
      const nova = memory.latest('conclusao', { inv });
      if (!original || !nova || original.id === nova.id || memory.latest('retificacao', { ref: original.id })) return null;
      const dependentes = [
        ...memory.list('proposta', { limit: 500 }).filter((r) => r.data && r.data.knob).map((r) => ({ id: r.id, kind: 'proposta', knob: r.data.knob })),
        ...memory.list('ajuste', { limit: 500 }).filter((r) => r.data && r.data.knob).map((r) => ({ id: r.id, kind: 'ajuste', knob: r.data.knob }))
      ];
      const ret = Replay.retificar({ id: original.id, inv: deInv, verdict: original.data.verdict }, { id: nova.id, inv, verdict: nova.data.verdict }, dependentes, rotulo);
      if (!ret) return null;
      const queda = cerebro.derrubarDerivadas(original); // o que ele tinha aprendido com a conclusão errada cai junto
      if (!(memory.record('retificacao', { inv, ref: original.id, data: { texto: ret.texto, de: ret.de, para: ret.para, acoes: ret.acoes.slice(0, 20), ...(queda.caidas.length ? queda : {}) } }) > 0)) { log('retificar', 'a retificação não gravou'); return null; }
      const knobs = [...new Set(ret.acoes.filter((a) => a.acao === 'retestar' && a.knob).map((a) => a.knob))];
      if (knobs.length && !memory.setMeta(RETESTAR_KEY, JSON.stringify([...new Set([...readRetestar(), ...knobs])].slice(-40)))) log('retificar', 'a lista para retestar não gravou');
      emit({ inv });
      return ret;
    }, null);
  }
  Object.assign(cerebro, { RETESTAR_KEY, readRetestar, replayInstrument, retificarSeReaberta });
}

module.exports = { instalarReplay };
