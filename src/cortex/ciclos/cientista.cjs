/*
 * Cortex · ciclo do cientista noturno (v0.11.19, fatia 19.1). Uma vez por noite, no ritmo profundo e na tomada:
 *  1. refaz com a cabeça fria as previsões que saíram erradas (o replay, sem esperar os 30 min entre um e outro);
 *  2. compila as receitas: combinação confirmada no laboratório vira fato na memória, e a que deixou de valer cai;
 *  3. relê 14 dias (src/cortex/cientista.cjs): o que mudou de patamar e o que se repete;
 *  4. refaz o retrato do que é normal neste PC (src/cortex/consolidador.cjs), só com contas;
 *  5. escolhe o próximo passo e deixa a síntese para a IA grátis fazer (a agenda do pensamento pega).
 * Tudo aqui é leitura da memória e conta: nenhum teste, nenhuma mudança no PC.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Cientista = require('../cientista.cjs');
const Consolidador = require('../consolidador.cjs');
const Receitas = require('../receitas.cjs');
const { t: txt, tp: txp, fmtList, fmtNumber } = require('../../i18n.js');
const { DAY, MIN, MINE_DAYS } = require('./comum.cjs');

const NOITE = 'cortex.cientista'; // { em, passo }
const DIAS = 'cortex.dias'; // a mediana de cada dia, por medida
const RETRATO = 'cortex.retrato';
const RETRATO_VALE = 14 * DAY;
const REPLAYS = 3;
const JA_CONTEI = 7 * DAY;
const SINTESE_VALE = 36 * 60 * MIN;
const LEITURA_VALE = 5 * MIN;

function instalarCientista(cerebro) {
  const { emit, list, log, map, memory, now, onBattery, rotulo, safe } = cerebro;

  const lembrancas = (tipo, desde = 0) => memory.list('lembranca', { since: desde, limit: 5000 }).filter((r) => r.data?.tipo === tipo);
  const lembrar = (data) => { const id = memory.record('lembranca', { data }); if (!(id > 0)) log('cientista', `a lembrança (${data.tipo}) não gravou`, 'aviso'); return id > 0; };
  function noite() { try { const n = JSON.parse(memory.getMeta(NOITE) || 'null'); return n && typeof n === 'object' ? n : {}; } catch (_) { return {}; } }

  // ---------- receitas ----------

  const receitasGravadas = () => memory.list('receita', { limit: 5000 }).map((r) => r.data);
  /** O registro ainda é o último da combinação dele e ela continua provada? (a que caiu não volta à Conversa) */
  const receitaVale = (r) => r.data?.vale === true && Receitas.vigentes(receitasGravadas()).get(r.data.chave)?.em === r.data.em;
  function gravarReceita(r, vale) {
    const texto = txt(vale ? 'cortex.receita.provada' : 'cortex.receita.caiu', { ajustes: fmtList(Receitas.nomes(r)), delta: fmtNumber(r.delta), baixo: r.baixo === null ? '' : fmtNumber(r.baixo), pares: r.pares });
    const ok = memory.record('receita', { data: { chave: r.chave, ajustes: r.ajustes, delta: r.delta, baixo: r.baixo, pares: r.pares, em: r.at, vale, texto } }) > 0;
    if (!ok) log('cientista', 'a receita não gravou', 'aviso');
    return ok;
  }
  function compilarReceitas() {
    const rodadas = memory.events({ kind: 'lab', limit: 5000, order: 'desc' }).reverse().filter((e) => e.data?.combinacao).map((e) => ({ at: e.at, combinacao: e.data.combinacao }));
    const { novas, cairam } = Receitas.novidades(Receitas.compilar(rodadas), receitasGravadas());
    return novas.filter((r) => gravarReceita(r, true)).length + cairam.filter((r) => gravarReceita(r, false)).length;
  }

  // ---------- a releitura de 14 dias ----------

  function consolidar() {
    const desde = now() - MINE_DAYS * DAY;
    const mudou = Cientista.oQueMudou(memory.minutes({ from: desde, limit: MINE_DAYS * 1440 }), now());
    const repete = Cientista.oQueRepete(memory.events({ kind: 'lentidao', from: desde, limit: 2000 }).filter((e) => !cerebro.isGame(e.data?.culprit)));
    const contado = new Set(lembrancas('consolidado', now() - JA_CONTEI).map((r) => r.data.assinatura));
    const achados = [
      ...mudou.map((m) => ({
        assinatura: Cientista.assinatura.mudou(m),
        texto: txt(m.agora > m.antes ? 'cortex.cientista.subiu' : 'cortex.cientista.desceu', { medida: txt(`cortex.cientista.medida.${m.id}`), antes: `${fmtNumber(m.antes)} ${m.un}`, agora: `${fmtNumber(m.agora)} ${m.un}` })
      })),
      ...repete.map((r) => ({
        assinatura: Cientista.assinatura.repete(r),
        texto: txp(r.programa ? 'cortex.cientista.repeteCom' : 'cortex.cientista.repete', r.dias, { sintoma: rotulo(r.sintoma), programa: r.programa })
      }))
    ];
    return achados.filter((a) => !contado.has(a.assinatura)).filter((a) => lembrar({ tipo: 'consolidado', assinatura: a.assinatura, texto: a.texto, importancia: 6 })).length;
  }

  // ---------- o retrato do que é normal (sem IA) ----------

  function retratar() {
    const agora = now();
    const guardados = Consolidador.lerDias(memory.getMeta(DIAS));
    const desde = Consolidador.relerDesde(guardados, agora);
    const minutos = memory.minutes({ from: desde, to: agora, limit: 32 * 1440 });
    const dias = Consolidador.juntarDias(guardados, minutos, agora);
    if (!memory.setMeta(DIAS, JSON.stringify(dias))) log('cientista', 'as medianas dos dias não gravaram', 'aviso');
    const retrato = {
      em: agora,
      medidas: Consolidador.normais(minutos.filter((r) => r.t >= agora - MINE_DAYS * DAY)),
      viradas: Consolidador.viradas(dias, agora),
      ligacoes: Consolidador.ligacoes(map.edges().filter((e) => map.state(e.id) !== 'derrubada'))
    };
    if (!memory.setMeta(RETRATO, JSON.stringify(retrato))) log('cientista', 'o retrato da noite não gravou', 'aviso');
    cerebro.notarViradas(retrato.viradas);
    return retrato.medidas.length;
  }
  /** O retrato da última noite, com a nota das previsões de agora. null: ainda não fez, ou é velho demais. */
  function retrato() {
    return safe('cientista', () => {
      const r = JSON.parse(memory.getMeta(RETRATO) || 'null');
      if (!r || !(now() - r.em < RETRATO_VALE)) return null;
      const { n, taxa, brier } = cerebro.calibration();
      return { ...r, ligacoes: r.ligacoes.map((l) => ({ ...l, de: rotulo(l.de), para: rotulo(l.para) })), acerto: n >= 5 ? { n, taxa, brier } : null };
    }, null);
  }

  // ---------- o próximo passo ----------

  /** O que ele vai fazer em seguida, na ordem em que o tique trabalha. null: nada na fila. */
  function proximoPasso() {
    const todas = list({ limit: 50 });
    const aberta = todas.find((i) => i.status === 'aberta');
    if (aberta) return { tipo: 'investigar', alvo: rotulo(aberta.symptom) };
    const [retestar] = cerebro.readRetestar();
    if (retestar) return { tipo: 'retestar', alvo: rotulo(`ajuste:${retestar}`) };
    const esperando = todas.find((i) => i.status === 'esperando');
    return esperando ? { tipo: 'esperar', alvo: rotulo(esperando.symptom) } : null;
  }
  const textoDoPasso = (p) => (p ? txt(`cortex.cientista.passo.${p.tipo}`, { alvo: p.alvo }) : null);

  /** Uma vez por noite. O tique chama no profundo (PC parado há 10 min, sem jogo e sem teste em andamento). */
  function cientistaInstrument() {
    const l = cerebro.leitura && now() - cerebro.leitura.t < LEITURA_VALE ? cerebro.leitura : {};
    if (Cientista.impedimento({ agora: now(), ultimaEm: noite().em, idleSec: cerebro.lastIdle.sec, bateria: onBattery(), tempC: l.cpuTemp })) return null;
    // Marca antes: uma etapa que falhe vai para o registro e tenta de novo amanhã, não a cada tique.
    if (!memory.setMeta(NOITE, JSON.stringify({ em: now() }))) { log('cientista', 'a marca da noite não gravou'); return null; }
    let refeitas = 0;
    while (refeitas < REPLAYS && safe('cientista', () => cerebro.replayInstrument({ jaAgora: true }), null)) refeitas += 1;
    const receitas = safe('cientista', compilarReceitas, 0);
    const achados = safe('cientista', consolidar, 0);
    const medidas = safe('cientista', retratar, 0);
    const passo = safe('cientista', proximoPasso, null);
    memory.setMeta(NOITE, JSON.stringify({ em: now(), passo }));
    emit({ repouso: true });
    return { refeitas, receitas, achados, medidas, passo };
  }

  // ---------- a síntese feita com o PC parado ----------

  /** A pergunta da síntese: uma por noite de trabalho, até ser feita. */
  function perguntasDeContexto() {
    const { em } = noite();
    if (!em || now() - em > DAY) return [];
    return [{ chave: 'contexto', tipo: 'contexto', marca: String(em), pergunta: txt('cortex.curiosidade.contexto'), achados: [...lembrancas('consolidado', now() - JA_CONTEI), ...memory.list('receita', { limit: 20 }).filter(receitaVale)].map((r) => r.data.texto) }];
  }
  function guardarContexto(c, resposta, mensagens) {
    const linhas = Cientista.lerSintese(resposta, mensagens);
    return linhas.length && lembrar({ tipo: 'contexto', linhas, texto: linhas.join(' '), importancia: 5, chave: c.chave }) ? 1 : 0;
  }
  /** A síntese da última noite, para o pacote da Conversa: { at, linhas } ou null quando já passou da hora. */
  const sintesePronta = () => safe('cientista', () => { const r = lembrancas('contexto', now() - SINTESE_VALE).at(-1); return r ? { at: r.at, linhas: r.data.linhas } : null; }, null);

  Object.assign(cerebro, { cientistaInstrument, guardarContexto, perguntasDeContexto, proximoPasso, receitaVale, retrato, sintesePronta, textoDoPasso });
}

module.exports = { instalarCientista };
