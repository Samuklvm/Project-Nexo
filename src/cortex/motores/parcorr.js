/*
 * Cortex · correlação parcial entre medidas atrasadas (v0.11.20, item 21): "o que sobra entre X e Y depois de descontar
 * o que Z já explica dos dois?". É o teste do motor PCMCI+ (pcmci.js).
 *
 * As medidas chegam numa grade de tempo (um valor por minuto; faltou = NaN). Um instante só entra na conta se TODOS os
 * valores que ela pede existem: nada é repetido para tapar buraco, porque um valor repetido parece estabilidade que
 * ninguém mediu (item 22). Cada medida vira o quanto ela foi alta entre as dela mesma (posto normal), então um pico de
 * 100% não manda sozinho na conta.
 *
 * Puro e sem dependências: roda num worker.
 */
'use strict';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
/** ln Γ(x), x > 0. */
function lnGama(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGama(1 - x);
  const z = x - 1;
  let a = 0.99999999999980993;
  for (let i = 0; i < LANCZOS.length; i += 1) a += LANCZOS[i] / (z + i + 1);
  const t = z + LANCZOS.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

/** A fração contínua da beta incompleta (Lentz). */
function fracao(x, a, b) {
  const MIN = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < MIN ? MIN : d);
  let h = d;
  for (let m = 1; m <= 300; m += 1) {
    const m2 = 2 * m;
    for (const termo of [(m * (b - m) * x) / ((a + m2 - 1) * (a + m2)), (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1))]) {
      d = 1 + termo * d;
      d = 1 / (Math.abs(d) < MIN ? MIN : d);
      c = 1 + termo / c;
      if (Math.abs(c) < MIN) c = MIN;
      h *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-12) break;
  }
  return h;
}
/** Beta incompleta regularizada I_x(a, b). */
function betaInc(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const frente = Math.exp(lnGama(a + b) - lnGama(a) - lnGama(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (frente * fracao(x, a, b)) / a : 1 - (frente * fracao(1 - x, b, a)) / b;
}
/** A chance de um r assim (ou mais longe de zero) sair por acaso, com gl graus de liberdade. */
function pDeR(r, gl) {
  if (!(gl > 0)) return 1;
  const r2 = Math.min(1, r * r);
  return betaInc(1 - r2, gl / 2, 0.5); // P(|t| > t0) = I_{gl/(gl+t²)}(gl/2, 1/2), e gl/(gl+t²) = 1 − r²
}

/** Inversa da normal padrão (Acklam). */
function normalInversa(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const cauda = (q) => (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  if (p < 0.02425) return cauda(Math.sqrt(-2 * Math.log(p)));
  if (p > 1 - 0.02425) return -cauda(Math.sqrt(-2 * Math.log(1 - p)));
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Cada valor → sua posição entre os da série, em escala normal. Iguais dividem a posição; o que falta continua faltando. */
function postosNormais(serie) {
  const ordem = [];
  for (let i = 0; i < serie.length; i += 1) if (finite(serie[i])) ordem.push(i);
  ordem.sort((x, y) => serie[x] - serie[y]);
  const out = new Float64Array(serie.length).fill(Number.NaN);
  const n = ordem.length;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && serie[ordem[j + 1]] === serie[ordem[i]]) j += 1;
    const valor = normalInversa(((i + j) / 2 + 0.5) / n);
    for (let k = i; k <= j; k += 1) out[ordem[k]] = valor;
    i = j + 1;
  }
  return out;
}

/**
 * Correlação parcial de vars[0] com vars[1], descontando vars[2..]. vars: [{ s: série, lag }]; usar: Uint8Array com 1 nos
 * instantes em que Y vale (a máscara), ou null. Devolve { r, p, n }.
 */
function parCorr(vars, { inicio, usar = null, minN = 30 } = {}) {
  const d = vars.length;
  const T = vars[0].s.length;
  const soma = new Float64Array(d);
  const prod = new Float64Array(d * d);
  const v = new Float64Array(d);
  let n = 0;
  for (let t = inicio; t < T; t += 1) {
    if (usar && !usar[t]) continue;
    let inteiro = true;
    for (let i = 0; i < d; i += 1) {
      const x = vars[i].s[t - vars[i].lag];
      if (Number.isNaN(x)) { inteiro = false; break; }
      v[i] = x;
    }
    if (!inteiro) continue;
    n += 1;
    for (let i = 0; i < d; i += 1) {
      soma[i] += v[i];
      for (let j = i; j < d; j += 1) prod[i * d + j] += v[i] * v[j];
    }
  }
  const gl = n - d; // n − (d − 2) − 2
  if (n < minN || gl < 3) return { r: 0, p: 1, n };
  // A covariância, com X e Y no fim: ao eliminar as condições, o que sobra no canto é o que elas não explicam.
  const lugar = (i) => (i + 2) % d;
  const C = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_x, j) => {
    const [a, b] = [Math.min(lugar(i), lugar(j)), Math.max(lugar(i), lugar(j))];
    return prod[a * d + b] / n - (soma[a] / n) * (soma[b] / n);
  }));
  const antes = [C[d - 2][d - 2], C[d - 1][d - 1]];
  for (let k = 0; k < d - 2; k += 1) {
    const pivo = C[k][k];
    if (!(pivo > 1e-9)) continue; // condição constante ou repetida: não explica nada além das outras
    for (let i = k + 1; i < d; i += 1) {
      const f = C[i][k] / pivo;
      if (f === 0) continue;
      for (let j = k; j < d; j += 1) C[i][j] -= f * C[k][j];
    }
  }
  const vx = C[d - 2][d - 2];
  const vy = C[d - 1][d - 1];
  if (!(vx > 1e-6 * antes[0]) || !(vy > 1e-6 * antes[1])) return { r: 0, p: 1, n }; // nada sobrou para comparar
  const r = Math.max(-1, Math.min(1, C[d - 2][d - 1] / Math.sqrt(vx * vy)));
  return { r, p: pDeR(r, gl), n };
}

/** Correção de Benjamini-Hochberg: os p de `ps` como se fossem m testes. Devolve os q, na mesma ordem. */
function fdr(ps, m = ps.length) {
  const ordem = ps.map((_, i) => i).sort((a, b) => ps[a] - ps[b]);
  const out = new Array(ps.length);
  let menor = 1;
  for (let k = ordem.length - 1; k >= 0; k -= 1) {
    menor = Math.min(menor, (ps[ordem[k]] * m) / (k + 1));
    out[ordem[k]] = menor;
  }
  return out;
}

module.exports = { betaInc, fdr, lnGama, normalInversa, pDeR, parCorr, postosNormais };
