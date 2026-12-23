/*
 * Cortex · ciclo da síntese (v0.11.19, fatia 19.1): as duas perguntas do pensamento 24 horas que mudam o que ele sabe,
 * e não só o que ele conta.
 *
 *  - hipótese: uma investigação terminou sem causa → a IA sugere outras (src/cortex/mind.js) e elas entram no mapa como
 *    ligações fracas, para as próximas investigações testarem. Sintoma que vale curiosidade é investigado de novo.
 *  - síntese: várias reflexões ficaram prontas → uma reflexão de um nível acima (src/cortex/arvore.cjs).
 * Quem pergunta, quando e com qual IA é o ciclo de pensamento.cjs. Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Arvore = require('../arvore.cjs');
const Mind = require('../mind.js');
const Relations = require('../relations.js');
const { t: txt } = require('../../i18n.js');
const { CURIOUS, DAY, MINE_DAYS } = require('./comum.cjs');

const FORA = new Set(['rotina', 'desconhecida']);
const MESMA_MEDIDA = new Set(['temp', 'temp_cpu']); // no Windows as duas leem o mesmo sensor

function instalarSintese(cerebro) {
  const { emit, enqueue, knobsHere, log, map, memory, now, rotulo, sentir } = cerebro;

  // ---------- hipóteses novas ----------

  const ligacoesDe = (sintoma) => map.edges().filter((e) => e.to === sintoma);
  /** A última investigação de cada sintoma que terminou sem causa e ainda aceita sugestões: a mais nova primeiro. */
  function semCausa() {
    const vistos = new Set();
    const out = [];
    for (const inv of memory.list('investigacao', { since: now() - MINE_DAYS * DAY, limit: 200 }).reverse()) {
      const sintoma = inv.data?.symptom;
      if (!sintoma || vistos.has(sintoma)) continue;
      vistos.add(sintoma);
      const fim = memory.latest('conclusao', { inv: inv.id });
      if (fim?.data?.verdict?.status !== 'nao-resolvido' || !memory.latest('experimento', { inv: inv.id })) continue;
      if (ligacoesDe(sintoma).filter((e) => e.origem === 'ia').length < Mind.MAX_POR_SINTOMA) out.push({ inv, sintoma });
    }
    return out;
  }
  function casoDe({ inv, sintoma }) {
    const suspeitas = memory.list('hipotese', { inv: inv.id, limit: 40 }).map((r) => r.data?.cause).filter(Boolean);
    const conhecidas = new Set([...ligacoesDe(sintoma).map((e) => e.from), ...suspeitas]);
    const cabe = (id) => id !== sintoma && !FORA.has(id) && !id.startsWith('bench:') && !conhecidas.has(id) && !(MESMA_MEDIDA.has(id) && MESMA_MEDIDA.has(sintoma));
    const ids = [...Object.keys(Relations.SIGNALS).filter((id) => !id.startsWith('ajuste:')), ...knobsHere.map((k) => `ajuste:${k}`)].filter(cabe);
    return {
      sintoma,
      nome: rotulo(sintoma),
      candidatas: ids.map((id) => ({ id, nome: Relations.SIGNALS[id]?.label || rotulo(id) })),
      descartadas: [...conhecidas].filter((id) => !FORA.has(id)).slice(0, 20).map((id) => rotulo(id)),
      fatos: memory.list('pensamento', { inv: inv.id, limit: 8 }).map((r) => r.data?.text).filter(Boolean)
    };
  }
  function perguntasDeHipotese() {
    return semCausa().slice(0, 2).map((x) => {
      const caso = casoDe(x);
      return { chave: `hipotese:${x.sintoma}`, tipo: 'hipotese', marca: String(x.inv.id), pergunta: txt('cortex.curiosidade.hipotese', { sintoma: caso.nome }), caso };
    }).filter((c) => c.caso.candidatas.length);
  }
  /** As sugestões entram no mapa; -> quantas. resposta: o texto de uma IA, ou { eleitas } do enxame, com a chance e os votos. */
  function guardarHipoteses(c, resposta, mensagens) {
    const { sintoma, nome } = c.caso;
    const minutos = memory.minutes({ from: now() - MINE_DAYS * DAY, limit: MINE_DAYS * 1440 });
    const sugeridas = Array.isArray(resposta?.eleitas) ? resposta.eleitas : Mind.lerHipoteses(resposta, c.caso, mensagens);
    const novas = sugeridas.filter((h) => {
      const correlacao = Relations.correlacaoEntre(minutos, h.causa, sintoma);
      const edge = Relations.makeEdge(h.causa, sintoma, 'causa', Mind.pesoDe(correlacao, h.votos ? h.p : null), 'ia', { motivo: h.motivo, inv: Number(c.marca), ...(correlacao || {}), ...(h.votos ? { p: h.p, votos: h.votos } : {}) });
      return memory.record('relacao', { data: { edgeId: edge.id, kind: 'sugestao', at: now(), edge } }) > 0;
    });
    if (!novas.length) return 0;
    cerebro.syncMap();
    const texto = txt('cortex.hipotese.novas', { sintoma: nome, lista: novas.map((h) => (h.motivo ? `${h.nome} (${h.motivo})` : h.nome)).join('; ') });
    if (!(memory.record('lembranca', { data: { tipo: 'hipotese', pergunta: c.pergunta, texto, importancia: 5, chave: c.chave } }) > 0)) log('hipotese', 'a lembrança das hipóteses não gravou', 'aviso');
    // Só o que vale curiosidade volta sozinho; o resto espera o sintoma aparecer de novo, já com as causas novas no mapa.
    if (Object.hasOwn(CURIOUS, sintoma)) enqueue({ kind: 'curiosidade', symptom: sintoma, at: now(), window: { from: now() - MINE_DAYS * DAY, to: now() }, data: { origem: 'ia', de: Number(c.marca) } });
    emit({ hipoteses: novas.length });
    return novas.length;
  }

  // ---------- a árvore das reflexões ----------

  function perguntasDeSintese() {
    const g = Arvore.galho(memory.list('reflexao', { limit: 400 }).filter((r) => !cerebro.caiu(r)));
    return g ? [{ chave: `sintese:${g.nivel}`, tipo: 'sintese', marca: String(g.filhas.at(-1).id), galho: g }] : [];
  }
  function guardarSintese(c, resposta) {
    const novas = Arvore.lerSintese(resposta, c.galho).filter((r) => memory.record('reflexao', { data: { ...r, via: 'ia' } }) > 0);
    if (novas.length) sentir('refletiu');
    return novas.length;
  }

  Object.assign(cerebro, { guardarHipoteses, guardarSintese, perguntasDeHipotese, perguntasDeSintese });
}

module.exports = { instalarSintese };
