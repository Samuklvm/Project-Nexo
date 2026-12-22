/*
 * Os três braços do golden-replay.cjs. Cada um devolve o que o Nexo guardaria daquela resposta: a leitura é a mesma do
 * app (mind.js e agenda.cjs), e a pilha roda o ciclo de verdade (src/cortex/ciclos/enxame.cjs), não uma cópia.
 *
 *  - simples  uma IA grátis, uma resposta
 *  - opus     a mesma pergunta para o Claude Opus 5.5, pela chave paga e dentro do teto
 *  - pilha    várias IAs grátis, os verificadores, o voto e a conferência
 */
'use strict';

const Agenda = require('../../src/cortex/agenda.cjs');
const Mind = require('../../src/cortex/mind.js');
const Relations = require('../../src/cortex/relations.js');
const { NIVEIS } = require('../../src/cortex/effort-controller.cjs');
const { instalarEnxame } = require('../../src/cortex/ciclos/enxame.cjs');

const OPUS = 'claude-opus-5-5';
const FORA = new Set(['rotina']); // o Cortex também não oferece
const AJUSTES = ['maxstate', 'boostmode', 'minstate', 'mincores', 'cooling', 'idledisable', 'idlestatemax', 'aspm', 'wifipower', 'diskidle'].map((k) => `ajuste:${k}`);
const nomeDe = (id) => Relations.SIGNALS[id]?.label || id;

/** A pergunta como o Cortex a faria. -> { c, mensagens } */
function perguntaDe(caso) {
  if (caso.tipo === 'achado') return { c: { tipo: 'surpresa', pergunta: caso.pergunta }, mensagens: Agenda.pedidoAchado(caso.pergunta, caso.dados) };
  const ids = [...Object.keys(Relations.SIGNALS).filter((id) => !id.includes(':')), ...AJUSTES];
  const candidatas = ids.filter((id) => id !== caso.sintoma && !FORA.has(id)).map((id) => ({ id, nome: nomeDe(id) }));
  const c = { tipo: 'hipotese', caso: { sintoma: caso.sintoma, nome: nomeDe(caso.sintoma), candidatas, descartadas: caso.descartadas, fatos: caso.fatos } };
  return { c, mensagens: Mind.pedidoHipoteses(c.caso) };
}

/** O que o app guardaria de um texto. */
function lerTexto(caso, c, mensagens, texto) {
  if (caso.tipo === 'causa') return { causas: Mind.lerHipoteses(texto, c.caso, mensagens).map((h) => h.causa) };
  const lido = Agenda.lerAchado(texto, mensagens);
  return { texto: lido.texto || '', ...(lido.motivo === 'numero' ? { inventou: true } : {}) };
}

/** Um cérebro só com o que o ciclo do enxame usa, com as causas que o caso diz que já caíram num teste. */
function cerebroDe(caso, pensarEmGrupo) {
  const metas = new Map();
  const ligacoes = (caso.derrubadas || []).map((id) => ({ id: `${id}>${caso.sintoma}`, from: id, to: caso.sintoma, type: 'causa' }));
  const cerebro = {
    deps: { pensarEmGrupo }, log: () => {}, now: Date.now, onBattery: () => false, rotulo: nomeDe, patamarSubiu: () => false, safe: (_nome, fn) => fn(),
    map: { edges: () => ligacoes, state: () => 'derrubada' },
    memory: { getMeta: (k) => metas.get(k) ?? null, setMeta: (k, v) => { metas.set(k, v); return true; }, minutes: () => [], list: () => [] },
    mente: { contar: () => {} }
  };
  instalarEnxame(cerebro);
  return cerebro;
}

/** ia: createIa (ou uma falsa com ask e enxame). -> { simples, opus, pilha }: async (caso) => { saida, chamadas, modelos } */
function criarBracos({ ia, nivel = 'alto' }) {
  const umaVoz = (opcoes) => async (caso) => {
    const { c, mensagens } = perguntaDe(caso);
    const r = await ia.ask(mensagens, { maxTokens: 500, origem: 'cortex', intencao: 'reflexao', ...opcoes });
    return { saida: lerTexto(caso, c, mensagens, r.text), chamadas: 1, modelos: [r.model] };
  };
  const pilha = async (caso) => {
    const { c, mensagens } = perguntaDe(caso);
    const modelos = new Set();
    const cerebro = cerebroDe(caso, async (msgs, { n, evitar }) => {
      const r = await ia.enxame(msgs, { n, evitar, maxTokens: 500 });
      r.respostas.forEach((x) => modelos.add(x.modelo));
      return r;
    });
    const r = await cerebro.responderJunto(c, mensagens, NIVEIS[nivel], { motivo: 'golden' });
    const saida = r.eleitas ? { causas: r.eleitas.map((h) => h.causa) } : lerTexto(caso, c, mensagens, r.texto || '[NADA]');
    return { saida, chamadas: r.chamadas, modelos: [...modelos] };
  };
  return { simples: umaVoz({ freeOnly: true }), opus: umaVoz({ soPago: true }), pilha };
}

module.exports = { OPUS, criarBracos, perguntaDe };
