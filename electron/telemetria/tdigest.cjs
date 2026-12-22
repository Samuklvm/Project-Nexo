/*
 * t-digest: a distribuição de uma medida ao longo do dia em até 32 pontos [média, peso], com mais precisão nas pontas
 * (é onde mora o p99 de uma temperatura). O servidor junta os de todos os PCs (server/src/sketch.js usa este arquivo) e
 * tira a mediana e o p99 de verdade, sem receber a hora de nenhuma leitura.
 */
'use strict';

const POINTS = 32;
const BUFFER = 128;
const scale = (q) => (POINTS / (2 * Math.PI)) * Math.asin(2 * q - 1);

/** Junta pontos [média, peso] em ordem até o limite que a escala k1 permite em cada trecho. */
function compress(points) {
  const sorted = points.map(([mean, weight]) => [mean, weight]).sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((sum, point) => sum + point[1], 0);
  const out = [];
  let done = 0;
  let floor = scale(0);
  for (const [mean, weight] of sorted) {
    const last = out[out.length - 1];
    if (last && scale(Math.min(1, (done + last[1] + weight) / total)) - floor <= 1) {
      last[0] += ((mean - last[0]) * weight) / (last[1] + weight);
      last[1] += weight;
    } else {
      if (last) { done += last[1]; floor = scale(Math.min(1, done / total)); }
      out.push([mean, weight]);
    }
  }
  return out;
}

const round = (value) => Math.round(value * 100) / 100;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** Um digest vivo. `saved` continua o que `toJSON` devolveu antes (o app fechou no meio do dia). */
function createDigest(saved = null) {
  let points = [];
  let min = Infinity;
  let max = -Infinity;
  if (saved && finite(saved.min) && finite(saved.max) && Array.isArray(saved.c)) {
    points = saved.c.filter((point) => Array.isArray(point) && finite(point[0]) && finite(point[1]) && point[1] > 0).map(([mean, weight]) => [mean, weight]);
    if (points.length) ({ min, max } = saved);
  }
  let loose = 0;
  return {
    add(value) {
      if (!finite(value)) return;
      points.push([value, 1]);
      loose += 1;
      min = Math.min(min, value);
      max = Math.max(max, value);
      if (loose >= BUFFER) { points = compress(points); loose = 0; }
    },
    get empty() { return !points.length; },
    /** Pronto para guardar ou mandar; null se não entrou nada. As médias ficam sempre entre o mínimo e o máximo. */
    toJSON() {
      if (!points.length) return null;
      points = compress(points);
      loose = 0;
      const low = round(min);
      const high = round(max);
      return { min: low, max: high, c: points.map(([mean, weight]) => [Math.min(high, Math.max(low, round(mean))), weight]) };
    }
  };
}

module.exports = { createDigest, compress, POINTS };
