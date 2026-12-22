/*
 * Cortex · ciclo do Jornal do Guardião (v0.11.19, fatia 19.1). Anota quando a pessoa esteve no PC e, na volta depois de
 * quatro horas ou mais, junta o que a memória ganhou nesse tempo (src/cortex/jornal.cjs escolhe os pontos).
 * O jornal espera quieto no Início e na Conversa: nenhuma notificação, nenhuma janela.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Jornal = require('../jornal.cjs');
const { t: txt, tp: txp } = require('../../i18n.js');
const { DAY, MIN, finite } = require('./comum.cjs');

const PRESENCA = 'cortex.presenca';
const ULTIMO = 'cortex.jornal'; // { at, desde, ate, pontos, passo, lido }
const GRAVA_A_CADA = 5 * MIN;
const JUNTA = 3 * DAY; // jornal que ninguém leu entra no seguinte
const PESO = Object.freeze({ incidente: 100, receita: 95, causa: 90, retificacao: 85, consolidado: 80, colateral: 70, lentidao: 60, replay: 50, reflexao: 45, testes: 30 });

function instalarJornal(cerebro) {
  const { emit, isGame, log, memory, now, rotulo, safe } = cerebro;

  let presente = null; // a última vez que a pessoa mexeu no PC
  let gravada = -Infinity;
  function lerPresenca() { const n = Number(memory.getMeta(PRESENCA)); return n > 0 && n <= now() + MIN ? n : null; }
  function ler() { try { const j = JSON.parse(memory.getMeta(ULTIMO) || 'null'); return j && Array.isArray(j.pontos) && finite(j.at) && j.at <= now() + MIN ? j : null; } catch (_) { return null; } }

  /** Tudo que a memória ganhou no período, com o peso de cada coisa. */
  function candidatos(desde, ate) {
    const novos = (kind, limit = 200) => memory.list(kind, { since: desde, limit }).filter((r) => r.at <= ate);
    const ponto = (tipo, r, texto) => ({ tipo, peso: PESO[tipo], at: r.at, texto });
    const comTexto = (tipo, rows) => rows.filter((r) => r.data?.texto).map((r) => ponto(tipo, r, r.data.texto));
    const abertas = new Map(cerebro.list({ limit: 500 }).map((i) => [i.inv, i.symptom]));
    const sintoma = (inv) => abertas.get(inv);
    const causas = novos('conclusao').filter((r) => r.data?.verdict?.status === 'apoiada').map(cerebro.comTexto).filter((r) => r.data.texto && sintoma(r.inv));
    const incidentes = memory.events({ kind: 'incidente', from: desde, to: ate, limit: 20, order: 'desc' }).filter((e) => e.data?.sinais?.[0]?.texto);
    const lentas = memory.events({ kind: 'lentidao', from: desde, to: ate, limit: 500 });
    const testes = novos('experimento', 500).filter((r) => r.data?.status === 'feito' && r.data.action?.type !== 'lembrar');
    return [
      ...incidentes.map((e) => ponto('incidente', e, e.data.sinais[0].texto)),
      ...comTexto('receita', novos('receita')),
      ...causas.map((r) => ponto('causa', r, txt('cortex.jornal.causa', { sintoma: rotulo(sintoma(r.inv)), texto: r.data.texto }))),
      ...comTexto('retificacao', novos('retificacao')),
      ...comTexto('consolidado', novos('lembranca').filter((r) => r.data?.tipo === 'consolidado')),
      ...comTexto('colateral', novos('colateral')),
      ...(lentas.length ? [ponto('lentidao', lentas.at(-1), txp('cortex.jornal.lentidoes', lentas.length))] : []),
      ...comTexto('replay', novos('replay')).slice(-1),
      ...comTexto('reflexao', novos('reflexao')).slice(-1),
      ...(testes.length ? [ponto('testes', testes.at(-1), txp('cortex.jornal.testes', testes.length))] : [])
    ];
  }

  function escrever({ desde, ate }) {
    const anterior = ler();
    const inicio = anterior && !anterior.lido && now() - anterior.at < JUNTA ? Math.min(anterior.desde, desde) : desde;
    const observou = memory.minutes({ from: desde, to: ate, limit: 5000 }).length;
    const feito = Jornal.montar(safe('jornal', () => candidatos(inicio, ate), []), { passo: cerebro.textoDoPasso(cerebro.proximoPasso()), calma: txt('cortex.jornal.calma'), observou });
    if (!feito) return null;
    const jornal = { at: now(), desde: inicio, ate, ...feito, lido: false };
    if (!memory.setMeta(ULTIMO, JSON.stringify(jornal))) { log('jornal', 'o jornal não gravou', 'aviso'); return null; }
    emit({ repouso: true, jornal: true }); // a Conversa relê o que pensou; o Início, o jornal
    return jornal;
  }

  /**
   * Jogar com controle não conta como mexer no PC. O que prova que a pessoa estava ali: a sessão de jogo gravada, ou o
   * jogo como o programa mais pesado do minuto (vale até com a sessão ainda aberta).
   */
  function ultimoJogo(desde, ate) {
    const sessao = memory.events({ kind: 'sessao', from: desde, to: ate, limit: 1, order: 'desc' })[0]?.at ?? desde;
    return memory.minutes({ from: sessao, to: ate, limit: 5000 }).reduce((ultimo, m) => (isGame(m.culprit) ? Math.max(ultimo, m.t) : ultimo), sessao);
  }

  /** ociosoSeg: há quantos segundos ninguém mexe no PC (null: sem leitura). Chamado a cada leitura do ritmo. */
  function presenca(ociosoSeg) {
    if (!finite(ociosoSeg)) return null;
    const em = now() - ociosoSeg * 1000;
    const antes = presente ?? lerPresenca();
    if (finite(antes) && em <= antes && antes <= now()) return null; // ninguém mexeu desde a última leitura
    presente = em;
    const ultimoEm = ler()?.at;
    let fora = Jornal.voltou({ antes, agora: em, ultimoEm });
    if (fora) fora = Jornal.voltou({ antes: ultimoJogo(antes, em), agora: em, ultimoEm });
    if (fora || em - gravada >= GRAVA_A_CADA) { gravada = em; if (!memory.setMeta(PRESENCA, String(Math.round(em)))) log('jornal', 'a presença não gravou', 'aviso'); }
    return fora ? escrever(fora) : null;
  }

  /** O jornal de hoje, para o Início e a Conversa; null quando não há ou já passou da hora. */
  const jornal = () => safe('jornal', () => { const j = ler(); return j && now() - j.at < Jornal.VALE ? j : null; }, null);
  const jornalLido = () => safe('jornal', () => { const j = ler(); return Boolean(j) && (j.lido || memory.setMeta(ULTIMO, JSON.stringify({ ...j, lido: true })) !== false); }, false);

  Object.assign(cerebro, { jornal, jornalLido, presenca });
}

module.exports = { PESO, instalarJornal };
