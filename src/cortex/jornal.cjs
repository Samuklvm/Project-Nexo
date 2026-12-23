/*
 * Cortex · o Jornal do Guardião (v0.11.19, fatia 19.1): o que aconteceu enquanto a pessoa esteve fora, para ler em 30
 * segundos. Puro.
 *
 *  - voltou(presenca, em): a pessoa acabou de voltar depois de horas longe? -> o período fora, ou null
 *  - montar(candidatos, extras): até quatro pontos, do que pesa mais para o que pesa menos, e o próximo passo. Sem nada
 *    para contar, uma linha de noite calma, e só se o Cortex observou o PC tempo bastante para afirmar isso.
 *
 * Nenhuma frase aqui vem de uma IA na hora: são fatos já gravados na memória, cortados para caber.
 */
'use strict';

const HORA = 3600000;
const FORA_MIN = 4 * HORA;
const DESCANSO = 8 * HORA; // um por ausência de verdade: levantar de madrugada não gasta o da manhã
const VALE = 24 * HORA;
const PONTOS_MAX = 4;
const TEXTO_MAX = 200;
const OBSERVOU_MIN = 60;

const finito = (v) => typeof v === 'number' && Number.isFinite(v);

/** Presenças em ms: a última conhecida e a de agora. ultimoEm: quando saiu o último jornal. */
function voltou({ antes, agora, ultimoEm = null }) {
  if (!finito(antes) || !finito(agora) || agora - antes < FORA_MIN) return null;
  if (finito(ultimoEm) && ultimoEm <= agora && agora - ultimoEm < DESCANSO) return null;
  return { desde: antes, ate: agora };
}

/** Corta no fim de uma frase, ou de uma palavra, sem passar do limite. */
function cortar(texto, max = TEXTO_MAX) {
  const s = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const janela = s.slice(0, max);
  const frase = janela.lastIndexOf('. ');
  if (frase >= max / 2) return janela.slice(0, frase + 1);
  const palavra = janela.slice(0, max - 1).lastIndexOf(' ');
  let fim = palavra > max / 2 ? palavra : max - 1;
  while (fim > 0 && ' ,;:'.includes(janela[fim - 1])) fim -= 1;
  return `${janela.slice(0, fim)}…`;
}

/**
 * candidatos: [{ tipo, peso, at, texto }]; extras: { passo, calma, observou } (textos prontos e minutos observados).
 * -> { pontos: [{ tipo, texto }], passo } ou null, quando não há o que dizer
 */
function montar(candidatos, { passo = null, calma = '', observou = 0 } = {}) {
  const vistos = new Set();
  const pontos = [];
  for (const c of [...candidatos].sort((a, b) => b.peso - a.peso || b.at - a.at)) {
    const texto = cortar(c.texto);
    if (!texto || vistos.has(texto)) continue;
    vistos.add(texto);
    pontos.push({ tipo: c.tipo, texto });
    if (pontos.length === PONTOS_MAX) break;
  }
  if (!pontos.length) {
    if (observou < OBSERVOU_MIN || !calma) return null;
    pontos.push({ tipo: 'calma', texto: cortar(calma) });
  }
  return { pontos, passo: passo ? cortar(passo) : null };
}

module.exports = { DESCANSO, FORA_MIN, OBSERVOU_MIN, PONTOS_MAX, TEXTO_MAX, VALE, cortar, montar, voltou };
