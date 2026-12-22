/*
 * Cortex · o ritmo do pensamento 24 horas (v0.11.19, fatia 19.1). Puro: recebe o estado e diz se é hora de fazer uma
 * pergunta à IA grátis, e por que não quando não é.
 *
 *  - PC parado (10 min sem mexer): um pensamento a cada 10 min, até 144 por dia. Com a pessoa usando: a cada 20 min.
 *  - Jogo na frente, ou sem dar para saber se é jogo: nenhum. Durante um teste do Cortex: nenhum (a rede é medida).
 *  - Logo depois de um jogo (até 4 por dia) e com uma surpresa de 1,5 bit ou mais (até 12 por dia): em 2 min.
 *  - Bateria com 25% ou mais: três vezes mais espaçado; abaixo disso, ou sem saber a carga: nenhum. Processador a 80 °C
 *    ou mais: nenhum.
 *  - A cota grátis que sobra é espalhada até ela renovar: com pouca, o intervalo estica (até 3 h) em vez de acabar cedo.
 */
'use strict';

const { HOT_C, MIN, finite } = require('./ciclos/comum.cjs');

const MAX_POR_DIA = 144;
const PARADO_S = 600;
const INTERVALO = Object.freeze({ parado: 10 * MIN, 'em-uso': 20 * MIN });
const URGENTE_MS = 2 * MIN; // depois de um jogo ou com uma surpresa
const ESTICA_MAX = 180 * MIN;
const BATERIA_MIN = 25; // %
const BATERIA_VEZES = 3;
const SURPRESA_BITS = 1.5;
const COTAS = Object.freeze({ 'pos-jogo': 4, surpresa: 12 }); // por dia, fora do ritmo normal

/** Por que não dá para pensar agora, seja qual for o intervalo. null = dá. */
function impedimento(e = {}) {
  if (e.pausado) return 'pausado';
  if (!e.iaConectada) return 'sem-ia';
  if (!finite(e.idleSec)) return 'sem-leitura';
  if (e.jogo !== false) return 'jogo';
  if (e.testando) return 'testando';
  if (e.bateria && !(finite(e.nivelBateria) && e.nivelBateria >= BATERIA_MIN)) return 'bateria';
  if (finite(e.tempC) && e.tempC >= HOT_C) return 'quente';
  return null;
}

/** O tempo entre dois pensamentos agora. folga: { ciclos, viraEm } do orçamento das IAs grátis (null = não sei). */
function intervalo(e = {}) {
  const normal = INTERVALO[e.idleSec >= PARADO_S ? 'parado' : 'em-uso'];
  const ritmo = e.urgente ? URGENTE_MS : normal;
  const f = e.folga;
  const espalhado = !e.urgente && f && finite(f.ciclos) && f.ciclos > 0 && f.viraEm > e.agora ? Math.min(ESTICA_MAX, (f.viraEm - e.agora) / f.ciclos) : 0;
  return Math.max(ritmo, espalhado) * (e.bateria ? BATERIA_VEZES : 1);
}

/**
 * estado: { pausado, iaConectada, idleSec, jogo, testando, bateria, nivelBateria, tempC, feitosHoje, ultimoEm, agora,
 * folga, urgente } -> { pode, motivo, em } (em: quando volta a dar, se for só esperar)
 */
function podePensar(e = {}) {
  const nao = (motivo, em = null) => ({ pode: false, motivo, em });
  const porque = impedimento(e);
  if (porque) return nao(porque);
  if ((Number(e.feitosHoje) || 0) >= MAX_POR_DIA) return nao('limite-do-dia');
  if (e.folga && !(e.folga.ciclos > 0)) return nao('cota', e.folga.viraEm || null);
  // Relógio que voltou (o último no futuro): não segura.
  const passou = finite(e.ultimoEm) && e.ultimoEm <= e.agora ? e.agora - e.ultimoEm : Infinity;
  const espera = intervalo(e);
  return passou < espera ? nao('intervalo', e.ultimoEm + espera) : { pode: true, motivo: null, em: null };
}

/** Um motivo urgente ainda cabe hoje? usadas: { 'pos-jogo': n, surpresa: n } */
const cabeUrgente = (tipo, usadas = {}) => (Number(usadas[tipo]) || 0) < (COTAS[tipo] || 0);

module.exports = { BATERIA_MIN, COTAS, ESTICA_MAX, INTERVALO, MAX_POR_DIA, SURPRESA_BITS, URGENTE_MS, cabeUrgente, impedimento, intervalo, podePensar };
