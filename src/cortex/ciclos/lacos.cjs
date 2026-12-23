/*
 * Cortex · os laços fechados (v0.11.20, itens 17 a 19): o que os outros órgãos percebem vira investigação sozinho.
 *
 *  - Caixa-Preta: a travada guardada abre (ou alimenta) uma investigação na hora, sem esperar o próximo tique. Abrir é só
 *    escrever na memória: nenhum teste roda com o jogo aberto.
 *  - Pulso: a medida que mudou de patamar neste PC (surpresa) e a mudança lenta, de dias, que só as medianas mostram.
 *  - Imunidade: a tela azul que o Windows guardou.
 *
 * Um jogo ruim trava muitas vezes seguidas: a mesma história (mesmo sintoma, nenhum sinal novo) entra uma vez a cada 10
 * minutos numa investigação aberta e não reabre a que terminou nas últimas 12 horas. O botão "Travou agora!" sempre entra.
 *
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Grafo = require('../grafo-incidentes.cjs');
const { DAY, MIN, finite } = require('./comum.cjs');

const MESMA_ABERTA = 10 * MIN;
const MESMA_TERMINADA = 12 * 60 * MIN;
const JANELA_ANTES = 2 * MIN; // o que a Caixa-Preta guarda de uma travada
const VALE = { incidente: DAY, surpresa: DAY, 'tela-azul': 7 * DAY }; // relido depois de reiniciar: mais velho que isso já passou
const CASOS_MAX = 40;
const PATAMAR_MIN = 7 * DAY; // o mesmo degrau de temperatura não vira pergunta de novo antes disso
const VIRADAS_KEY = 'cortex.viradas.vistas';
/** Medida do retrato da noite → sintoma. Só a subida é problema. */
const SINTOMA_DA_VIRADA = { calorLeve: 'temp_cpu', calorCarga: 'temp_cpu', memoria: 'mem', processador: 'cpu', placa: 'gpu' };

function instalarLacos(cerebro) {
  const { emit, engine, enqueue, call, changed, log, map, markDone, memory, now, pending, queued, safe, syncMap } = cerebro;

  // ---------- do evento à anomalia ----------

  const ultimas = new Map(); // sintoma → { at, nos } da última que entrou
  const contem = (tudo, nos) => nos.every((no) => tudo.has(no));
  /** A mesma história de novo? (o mesmo sintoma, sem nenhum sinal que a investigação ainda não tenha) */
  function repetida(symptom, nos, at) {
    const u = ultimas.get(symptom);
    if (u && at >= u.at && at - u.at < MESMA_ABERTA && contem(u.nos, nos)) return true;
    const inv = memory.list('investigacao', { since: now() - 3 * DAY, limit: 200 }).filter((r) => r.data?.symptom === symptom).pop();
    const fim = inv && memory.latest('conclusao', { inv: inv.id });
    if (!fim || at - fim.at >= MESMA_TERMINADA) return false;
    return contem(new Set(memory.list('hipotese', { inv: inv.id, limit: 100 }).map((h) => h.data?.cause)), nos);
  }
  function umaVez(anomalia, nos) {
    if (anomalia.data.motivo !== 'manual' && repetida(anomalia.symptom, nos, anomalia.at)) return [];
    ultimas.set(anomalia.symptom, { at: anomalia.at, nos: new Set(nos) });
    return [anomalia];
  }
  const DE = {
    incidente(at, data, eventId) {
      const symptom = Grafo.SINTOMA_DO_MOTIVO[data.motivo];
      if (!symptom) return [];
      const nos = Grafo.nosDe(data.sinais);
      const de = at - JANELA_ANTES - (finite(data.silencioMs) ? data.silencioMs : 0);
      return umaVez({ kind: 'incidente', symptom, at, window: { from: de, to: at }, data: { eventId, motivo: data.motivo, jogo: data.jogo === true, nos } }, nos);
    },
    surpresa(at, data, eventId) {
      const s = Grafo.sintomaDaSurpresa(data.medidas);
      if (!s) return [];
      return umaVez({ kind: 'surpresa', symptom: s.symptom, at, window: { from: at - 10 * MIN, to: at }, data: { eventId, contexto: data.contexto || null, campo: s.medida.campo, antes: s.medida.antes, agora: s.medida.agora } }, []);
    },
    'tela-azul'(at, data, eventId) {
      const nos = Grafo.nosDe(data.sinais);
      return umaVez({ kind: 'tela-azul', symptom: 'tela_azul', at, window: { from: at - 10 * MIN, to: at }, data: { eventId, nos } }, nos);
    }
  };
  /** As anomalias de um evento destes órgãos. Tipo que não é daqui: null. */
  function anomaliasDosLacos(kind, at, data, id) {
    if (!Object.hasOwn(DE, kind)) return null;
    return now() - at > VALE[kind] ? [] : DE[kind](at, data, id);
  }

  // ---------- do evento ao mapa ----------

  /** Põe no mapa deste PC os nós que o evento mostrou. */
  function notarNoMapa(kind, at, data) {
    const conhecidas = new Set(map.edges().map((e) => e.id));
    let novas = [];
    if (kind === 'surpresa') {
      const s = Grafo.sintomaDaSurpresa(data.medidas);
      if (s) novas = Grafo.relacoesDe([], s.symptom, { conhecidas, at });
    } else {
      const sintoma = kind === 'tela-azul' ? 'tela_azul' : Grafo.SINTOMA_DO_MOTIVO[data.motivo];
      if (sintoma) novas = [...Grafo.relacoesDe(Grafo.nosDe(data.sinais), sintoma, { conhecidas, at }), ...Grafo.somCom(data.sinais, { conhecidas, at })];
    }
    for (const rel of novas) if (!(memory.record('relacao', { data: rel }) > 0)) log('lacos', 'a relação do incidente não gravou');
    if (novas.length) syncMap();
  }

  // ---------- a fila abre na hora ----------

  let abrindo = null;
  async function esvaziar() {
    while (pending.length) {
      const { anomaly: an, eventId } = pending[0];
      const inv = await call('abrir', () => engine.open(an), -1);
      pending.shift();
      if (eventId != null) { queued.delete(eventId); markDone(eventId, an.at || now()); }
      if (inv > 0) changed.add(inv);
      else log('abrir', `investigação de ${an.symptom} não abriu`);
    }
  }
  /** Abre tudo o que está na fila. Uma vez por vez: o tique e a travada de agora podem pedir juntos. */
  function abrirFila() {
    abrindo ??= esvaziar().finally(() => { abrindo = null; });
    return abrindo;
  }
  /** A travada acabou de acontecer: a investigação já existe quando a pessoa olhar. Pausado ou ainda abrindo: fica na fila. */
  function abrirJa() {
    if (!cerebro.filaLida || cerebro.pausa.on || !pending.length) return;
    abrirFila().then(() => {
      if (cerebro.ticking) return; // o tique avisa a tela no fim dele
      for (const inv of changed) emit({ inv });
      changed.clear();
    }).catch((e) => log('abrir', e));
  }

  // ---------- mudanças lentas ----------

  const investigouHaPouco = (symptom, dentroDe) => memory.list('investigacao', { since: now() - dentroDe, limit: 500 }).some((r) => r.data?.symptom === symptom);
  function perguntarDoPatamar(symptom, desde, data) {
    if (investigouHaPouco(symptom, PATAMAR_MIN)) return false;
    enqueue({ kind: 'patamar', symptom, at: now(), window: { from: desde, to: now() }, data });
    return true;
  }
  /** Uma vez por dia: a temperatura do processador mudou de degrau nos últimos 3 dias? */
  const notarPatamar = () => safe('lacos', () => cerebro.patamarSubiu() && perguntarDoPatamar('temp_cpu', now() - 3 * DAY, { origem: 'cusum' }), false);
  /** As viradas do retrato da noite (medianas de dias): cada uma vira pergunta uma vez. */
  function notarViradas(viradas) {
    return safe('lacos', () => {
      let vistas = {};
      try { vistas = JSON.parse(memory.getMeta(VIRADAS_KEY) || '{}') || {}; } catch { /* estragado: recomeça */ }
      let abertas = 0;
      for (const v of viradas) {
        const symptom = SINTOMA_DA_VIRADA[v.id];
        if (!symptom || !(v.depois > v.antes) || vistas[v.id] === v.desde) continue;
        vistas[v.id] = v.desde;
        if (perguntarDoPatamar(symptom, v.desde, { origem: 'dias', antes: v.antes, agora: v.depois })) abertas += 1;
      }
      memory.setMeta(VIRADAS_KEY, JSON.stringify(vistas));
      return abertas;
    }, 0);
  }

  // ---------- lembrar dos incidentes ----------

  const sinaisDe = (e) => (Array.isArray(e.data?.sinais) ? e.data.sinais : []);
  /** Os casos guardados de um sintoma, do mais novo ao mais antigo: { at, nos, marcas }. */
  function casosDe(symptom) {
    const t = now();
    const kind = symptom === 'tela_azul' ? 'tela-azul' : 'incidente';
    return memory.events({ kind, from: t - 30 * DAY, to: t, limit: 200, order: 'desc' })
      .map((e) => ({ at: e.at, motivo: e.data?.motivo, nos: Grafo.nosDe(sinaisDe(e)), marcas: Array.isArray(e.data?.marcas) ? e.data.marcas : [] }))
      .filter((c) => symptom === 'tela_azul' || (Grafo.SINTOMAS.has(symptom) ? Grafo.SINTOMA_DO_MOTIVO[c.motivo] === symptom : c.nos.includes(symptom)))
      .slice(0, CASOS_MAX);
  }
  /** Este sinal só os incidentes sabem dizer? */
  const lembraPorIncidente = (target, symptom) => Grafo.DOS_INCIDENTES.has(target) || (symptom === 'tela_azul' && target === 'driver_antigo');
  /** Em cada caso guardado: o sinal estava lá? Veio antes do quadro ruim? (null = o incidente não diz a ordem) */
  function olharCasos(target, symptom) {
    return casosDe(symptom).map((c) => {
      if (!c.nos.includes(target)) return { present: false };
      const marcas = c.marcas.filter((m) => Grafo.NO_DO_SINAL[m?.tipo] === target && m.comum !== true && finite(m.antesMs));
      return { present: true, before: marcas.length ? marcas.some((m) => m.antesMs > 0) : null };
    });
  }
  /** As travadas guardadas também são episódios: dizem como estava o resto do PC na hora. */
  const janelasDosCasos = (symptom) => (Grafo.SINTOMAS.has(symptom) ? casosDe(symptom).map((c) => ({ from: c.at - JANELA_ANTES, to: c.at, culprit: null })) : []);

  Object.assign(cerebro, { abrirFila, abrirJa, anomaliasDosLacos, janelasDosCasos, lembraPorIncidente, notarNoMapa, notarPatamar, notarViradas, olharCasos });
}

module.exports = { instalarLacos };
