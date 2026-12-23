/*
 * Cortex · limiares (v0.11.20, item 23): "só acima de 90% é que começa a travar" quase não aparece numa correlação, que
 * procura uma reta. Aqui a pergunta é outra: saber X diminui a dúvida sobre Y, de qualquer forma que seja, descontando
 * o que já se sabe? É a informação mútua condicional pelos vizinhos mais próximos (Frenzel e Pompe, 2007), procurada a
 * partir do passado dos dois lados, como no PC-PMIME.
 *
 * A chance de ser acaso vem de embaralhar X entre instantes parecidos (Runge, 2018): se embaralhado dá o mesmo, não há
 * nada ali. É a parte cara: só com mais de 2.000 instantes, em 800 deles, e a conta para assim que fica claro que é
 * acaso.
 *
 * Puro: roda num worker. O sorteio tem semente fixa: os mesmos minutos dão a mesma resposta.
 */
'use strict';

const PONTOS = 800;
const VIZINHOS = 40; // 5% dos pontos
const PARECIDOS = 8;
const SORTEIOS = 999;
const ALFA = 0.05;
const MINIMO = 0.02; // nats: abaixo disso é verdade, mas não muda nada

const PSI = [Number.NaN, -0.5772156649015329];
/** ψ(n) para n inteiro: −γ + 1 + 1/2 + … + 1/(n−1). */
function psi(n) {
  for (let i = PSI.length; i <= n; i += 1) PSI.push(PSI[i - 1] + 1 / (i - 1));
  return PSI[n];
}
function sorteador(semente) {
  let s = semente >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** O k-ésimo menor de `v` (Hoare): mexe na ordem de v, sem ordenar tudo. */
function kesimo(v, k) {
  let [de, ate] = [0, v.length - 1];
  while (de < ate) {
    const pivo = v[(de + ate) >> 1];
    let [i, j] = [de, ate];
    while (i <= j) {
      while (v[i] < pivo) i += 1;
      while (v[j] > pivo) j -= 1;
      if (i <= j) { const t = v[i]; v[i] = v[j]; v[j] = t; i += 1; j -= 1; }
    }
    if (k <= j) ate = j; else if (k >= i) de = i; else break;
  }
  return v[k];
}

/** I(x; y | z), em nats. x e y: Float64Array; z: lista de Float64Array (pode ser vazia). */
function cmi(x, y, z, k = VIZINHOS) {
  const n = x.length;
  const dz = new Float64Array(n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const todos = new Float64Array(n);
  let soma = 0;
  for (let i = 0; i < n; i += 1) {
    dz.fill(0);
    for (const c of z) { const ci = c[i]; for (let j = 0; j < n; j += 1) { const d = Math.abs(ci - c[j]); if (d > dz[j]) dz[j] = d; } }
    const xi = x[i];
    const yi = y[i];
    for (let j = 0; j < n; j += 1) {
      const a = Math.abs(xi - x[j]);
      const b = Math.abs(yi - y[j]);
      dx[j] = a > dz[j] ? a : dz[j];
      dy[j] = b > dz[j] ? b : dz[j];
      todos[j] = dx[j] > dy[j] ? dx[j] : dy[j];
    }
    const raio = kesimo(todos, k); // o menor de todos é o próprio ponto
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let j = 0; j < n; j += 1) {
      if (dz[j] < raio) nz += 1;
      if (dx[j] < raio) nx += 1;
      if (dy[j] < raio) ny += 1;
    }
    soma += psi(Math.max(1, nz)) - psi(Math.max(1, nx)) - psi(Math.max(1, ny));
  }
  return psi(k) + soma / n;
}

/** Para cada ponto, os que têm as mesmas condições (os mais próximos em z). Sem condição: qualquer um. */
function parecidos(z, n) {
  if (!z.length) return null;
  const d = new Float64Array(n);
  return Array.from({ length: n }, (_, i) => {
    for (let j = 0; j < n; j += 1) { d[j] = 0; for (const c of z) d[j] = Math.max(d[j], Math.abs(c[i] - c[j])); }
    return Array.from({ length: n }, (_x, j) => j).sort((a, b) => d[a] - d[b]).slice(0, PARECIDOS);
  });
}
/** x embaralhado: cada ponto recebe o x de um ponto parecido, sem repetir enquanto der. */
function embaralhar(x, perto, sorte) {
  const n = x.length;
  const ordem = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) { const j = Math.floor(sorte() * (i + 1)); [ordem[i], ordem[j]] = [ordem[j], ordem[i]]; }
  if (!perto) return Float64Array.from(ordem, (i) => x[i]);
  const usado = new Uint8Array(n);
  const out = new Float64Array(n);
  for (const i of ordem) {
    const gira = Math.floor(sorte() * PARECIDOS);
    let j = perto[i][gira % perto[i].length];
    for (let k = 1; k < perto[i].length && usado[j]; k += 1) j = perto[i][(gira + k) % perto[i].length];
    usado[j] = 1;
    out[i] = x[j];
  }
  return out;
}

/** A chance de um valor desses sair por acaso. Para no segundo sorteio que passa do medido: já não é raro. */
function chance(valor, x, y, z, sorte) {
  const perto = parecidos(z, x.length);
  let passou = 0;
  for (let b = 1; b <= SORTEIOS; b += 1) {
    if (cmi(embaralhar(x, perto, sorte), y, z) >= valor) passou += 1;
    if (passou >= 2) return (passou + 1) / (b + 1);
  }
  return (passou + 1) / (SORTEIOS + 1);
}

/** Informação mútua por caixas (rápida, sem condição): só para escolher o atraso que vale a conta cara. */
function porCaixas(x, y, usar, inicio, lag) {
  const B = 8;
  const caixa = (v) => Math.max(0, Math.min(B - 1, Math.floor((v + 2.4) / 0.6)));
  const conta = new Float64Array(B * B);
  const [mx, my] = [new Float64Array(B), new Float64Array(B)];
  let n = 0;
  for (let t = inicio; t < y.length; t += 1) {
    if ((usar && !usar[t]) || Number.isNaN(x[t - lag]) || Number.isNaN(y[t])) continue;
    const [a, b] = [caixa(x[t - lag]), caixa(y[t])];
    conta[a * B + b] += 1; mx[a] += 1; my[b] += 1; n += 1;
  }
  let info = 0;
  for (let a = 0; a < B; a += 1) for (let b = 0; b < B; b += 1) if (conta[a * B + b]) info += (conta[a * B + b] / n) * Math.log((conta[a * B + b] * n) / (mx[a] * my[b]));
  return n ? info : 0;
}

/**
 * limiares({ z, usar, inicio, tauMax, pais, jaTem }) → [{ x, y, lag, r, p, q, n }]: as ligações que a conta linear não
 * viu. z: as séries em escala normal; pais[v]: [[variável, atraso]] do mais forte ao mais fraco.
 */
function limiares({ z, usar, inicio, tauMax, pais, jaTem }) {
  const T = z[0].length;
  const sorte = sorteador(T);
  const achadas = [];
  let testes = 0;
  for (let y = 0; y < z.length; y += 1) {
    for (let x = 0; x < z.length; x += 1) {
      if (x === y || jaTem(x, y)) continue;
      let lag = 1;
      let melhor = -1;
      for (let l = 1; l <= tauMax; l += 1) { const v = porCaixas(z[x], z[y], usar, inicio, l); if (v > melhor) { melhor = v; lag = l; } }
      const cond = [[y, 1], [x, lag + 1], ...pais[y].filter(([v, l]) => !(v === x && l === lag) && !(v === y && l === 1)).slice(0, 2)];
      const vars = [[x, lag], [y, 0], ...cond];
      const inteiros = [];
      for (let t = inicio; t < T; t += 1) if ((!usar || usar[t]) && vars.every(([v, l]) => !Number.isNaN(z[v][t - l]))) inteiros.push(t);
      if (inteiros.length < PONTOS) continue;
      testes += 1;
      const passo = inteiros.length / PONTOS;
      const ts = Array.from({ length: PONTOS }, (_, i) => inteiros[Math.floor((i + 0.5) * passo)]);
      const [a, b, ...c] = vars.map(([v, l]) => Float64Array.from(ts, (t) => z[v][t - l] + (sorte() - 0.5) * 1e-6)); // desempata valores iguais
      const valor = cmi(a, b, c);
      if (valor < MINIMO) continue;
      achadas.push({ x, y, lag, r: Math.sqrt(1 - Math.exp(-2 * valor)), p: chance(valor, a, b, c, sorte), n: inteiros.length });
    }
  }
  return comFdr(achadas, testes).filter((l) => l.q <= ALFA);
}
function comFdr(achadas, testes) {
  const qs = require('./parcorr.js').fdr(achadas.map((l) => l.p), testes);
  return achadas.map((l, i) => ({ ...l, q: qs[i] }));
}

module.exports = { cmi, limiares, porCaixas, psi };
