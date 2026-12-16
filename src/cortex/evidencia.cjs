/*
 * Cortex · evidência contínua (0.11.17, item 27): quanto um resultado pesa, de 0 a 1, no lugar dos cortes binários
 * ("80% das lentidões" ou "confiança não baixa") que decidiam sozinhos se o passo era forte ou fraco.
 *
 *  - Lembrar (contagem): das N lentidões olhadas, k mostraram o sinal. O peso é a probabilidade, pela Beta(k+1, N−k+1)
 *    (prior uniforme), de a fração verdadeira passar de metade: 3 de 3 já pesa 0,94; 4 de 5, 0,89; 3 de 4, 0,81.
 *  - Medir (teste contra a referência): o peso cresce com a razão efeito/ruído (z = |Δ%| / ruído%): dentro do ruído
 *    (z ≤ 1) não pesa nada; z = 2 pesa 0,63; z = 3, 0,86. "Igual" pesa mais quanto menor o ruído da medição.
 *
 * `significant` continua existindo (as regras de veredito pedem um passo forte para "provado"), agora derivado do peso.
 * Puro: sem disco, sem relógio.
 */
'use strict';

const MIN_ROUNDS = 3; // rodadas válidas mínimas para comparar com a referência
const COUNT_STRONG = 0.85; // peso a partir do qual uma contagem vira passo forte
const COUNT_MIN_N = 3; // e só com pelo menos 3 lentidões olhadas
const BENCH_STRONG = 0.6; // ≈ a antiga confiança "média" (efeito ≥ 2× o ruído)
const SAME_NOISE_CAP = 5; // ruído (%) a partir do qual um "igual" não pesa nada

const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** P(Binomial(n, 1/2) ≤ k), exata (n pequeno: até algumas centenas de lentidões). */
function binomHalfCdf(k, n) {
  if (k < 0) return 0;
  if (k >= n) return 1;
  let term = 2 ** -n; // C(n, 0) / 2^n
  let sum = term;
  for (let i = 1; i <= k; i++) {
    term = (term * (n - i + 1)) / i;
    sum += term;
  }
  return Math.min(1, sum);
}

/** k de n viram o lado observado: P(fração verdadeira > 1/2) pela Beta(k+1, n−k+1) = P(Bin(n+1, 1/2) ≤ k). */
function ofCount(k, n) {
  const total = Math.max(0, Math.floor(Number(n) || 0));
  const hits = Math.min(total, Math.max(0, Math.floor(Number(k) || 0)));
  if (!total) return 0;
  return clamp01(binomHalfCdf(hits, total + 1));
}

const significantCount = (weight, n) => Number(n) >= COUNT_MIN_N && weight >= COUNT_STRONG;

/** Peso de uma medição: sobe/desce pela razão efeito/ruído; igual pelo ruído baixo. */
function ofBench(observed, deltaPct, noisePct) {
  const noise = Math.max(0.1, Math.abs(Number(noisePct)) || 0.1);
  if (observed === 'igual') return clamp01(1 - noise / SAME_NOISE_CAP);
  const z = Math.abs(Number(deltaPct) || 0) / noise;
  return clamp01(1 - Math.exp(-Math.max(0, z - 1)));
}

const significantBench = (observed, weight) => observed !== 'igual' && weight >= BENCH_STRONG;

module.exports = { BENCH_STRONG, COUNT_STRONG, MIN_ROUNDS, binomHalfCdf, ofBench, ofCount, significantBench, significantCount };
