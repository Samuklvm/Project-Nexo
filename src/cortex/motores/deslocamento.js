/*
 * Cortex · Shift Function (v0.11.20, item 26; Wilcox, Rousselet e outros, 2017): em vez de "a média mudou", diz ONDE
 * mudou. Compara os dois lados em cada décimo da distribuição e na cauda (p99 e p99,9, os engasgos).
 *
 * A unidade é a SESSÃO, não o quadro: os 500 mil quadros de uma noite são da mesma cena, do mesmo servidor e do mesmo
 * calor, e tratá-los como 500 mil provas faria qualquer coisa parecer certa. Cada sessão dá um valor por posição, a conta
 * é um teste t de Welch entre as sessões de cada lado, e o p passa pela correção de Hochberg (várias posições olhadas).
 *
 *   deslocamento(antes, depois)    → por posição: { p, delta, de, ate, valorP, certo }   (depois − antes)
 *   fatorial(a0, a1, b0, b1)       → o mesmo para a diferença das diferenças, (a1 − a0) − (b1 − b0): a mudança foi
 *                                    só no grupo A, ou o grupo B, que serve de controle, mudou igual?
 * Cada grupo é uma lista de sessões; cada sessão, a lista dos valores nas PONTOS.
 */
'use strict';

const { betaInc } = require('./parcorr.js');

const PONTOS = Object.freeze([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.99, 0.999]);
const MIN_SESSOES = 3; // por lado: com menos, dá a diferença, mas sem dizer se é sorte

/** A chance de um |t| assim ou maior por acaso. */
const pDeT = (t, gl) => betaInc(gl / (gl + t * t), gl / 2, 0.5);
/** O t que deixa `alfa` de fora (os dois lados), por bissecção. */
function tCritico(alfa, gl) {
  let [baixo, alto] = [0, 1];
  while (pDeT(alto, gl) > alfa && alto < 1e6) alto *= 2;
  for (let i = 0; i < 60; i += 1) { const m = (baixo + alto) / 2; if (pDeT(m, gl) > alfa) baixo = m; else alto = m; }
  return (baixo + alto) / 2;
}

/** Hochberg (1988): do maior p para o menor, multiplica por 1, 2, 3...; o ajustado nunca passa do seguinte. */
function hochberg(ps) {
  const ordem = ps.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
  const out = new Array(ps.length);
  let teto = 1;
  ordem.forEach(([p, i], k) => { teto = Math.min(teto, p * (k + 1)); out[i] = teto; });
  return out;
}

/** Σ peso·média de cada grupo, com o erro dele e os graus de liberdade de Welch e Satterthwaite. */
function contraste(grupos, pesos, coluna) {
  let delta = 0;
  let variancia = 0;
  let graus = 0;
  grupos.forEach((g, i) => {
    const v = g.map((sessao) => sessao[coluna]);
    const media = v.reduce((a, x) => a + x, 0) / v.length;
    delta += pesos[i] * media;
    if (v.length < 2) return;
    const parte = (pesos[i] ** 2 * v.reduce((a, x) => a + (x - media) ** 2, 0)) / (v.length - 1) / v.length;
    variancia += parte;
    graus += parte ** 2 / (v.length - 1);
  });
  return { delta, erro: Math.sqrt(variancia), gl: graus > 0 ? variancia ** 2 / graus : Infinity };
}

function comparar(grupos, pesos, { alfa = 0.05, pontos = PONTOS } = {}) {
  if (grupos.some((g) => !g.length)) return null;
  const testavel = grupos.every((g) => g.length >= MIN_SESSOES);
  const linhas = pontos.map((p, i) => ({ p, ...contraste(grupos, pesos, i) }));
  const ps = linhas.map((l) => {
    if (!testavel) return 1;
    if (!(l.erro > 1e-9)) return Math.abs(l.delta) > 1e-9 ? 0 : 1;
    return pDeT(l.delta / l.erro, l.gl);
  });
  const ajustados = hochberg(ps);
  return linhas.map((l, i) => {
    const meia = testavel && l.erro > 1e-9 ? tCritico(alfa, l.gl) * l.erro : 0;
    return { p: l.p, delta: l.delta, de: testavel ? l.delta - meia : null, ate: testavel ? l.delta + meia : null, valorP: testavel ? ajustados[i] : null, certo: testavel && ajustados[i] <= alfa };
  });
}

const deslocamento = (antes, depois, opcoes) => comparar([antes, depois], [-1, 1], opcoes);
const fatorial = (a0, a1, b0, b1, opcoes) => comparar([a0, a1, b0, b1], [-1, 1, 1, -1], opcoes);

module.exports = { MIN_SESSOES, PONTOS, deslocamento, fatorial, hochberg };
