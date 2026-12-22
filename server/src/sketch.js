/*
 * Resumos que se somam sem guardar os dados de ninguém:
 *  - t-digest: a distribuição de uma medida (ex.: temperatura da placa minuto a minuto) em poucos pontos [média, peso],
 *    com mais precisão nas pontas (p99). O app faz o do dia dele; aqui eles são juntados. O mesmo cálculo mora no app
 *    (electron/telemetria/tdigest.cjs) e os testes comparam os dois.
 *  - HyperLogLog: quantos PCs diferentes apareceram, em 1 KB por dia, com erro de uns 3%. Dias diferentes se unem sem
 *    contar o mesmo PC duas vezes, e do resumo não dá para voltar a nenhum PC.
 */
import { blake3Hex } from './blake3.js';

export const DIGEST_POINTS = 32;
const HLL_BITS = 10;
const HLL_SIZE = 1 << HLL_BITS;

/* ---------- t-digest ---------- */

const scale = (q) => (DIGEST_POINTS / (2 * Math.PI)) * Math.asin(2 * q - 1);

/** Junta pontos [média, peso] em ordem até o limite que a escala k1 permite em cada trecho. */
function compress(points) {
  const sorted = points.filter(([, weight]) => weight > 0).sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((sum, [, weight]) => sum + weight, 0);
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

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** Um digest que chegou de fora, conferido: { min, max, c }. null se não presta. */
export function readDigest(value) {
  if (!value || !finite(value.min) || !finite(value.max) || value.min > value.max || !Array.isArray(value.c)) return null;
  const c = value.c.filter((point) => Array.isArray(point) && finite(point[0]) && finite(point[1]) && point[1] > 0 && point[0] >= value.min && point[0] <= value.max).map(([mean, weight]) => [mean, weight]);
  return c.length ? { min: value.min, max: value.max, c } : null;
}

/** Une vários digests num só (null se nenhum presta). */
export function mergeDigests(list) {
  const good = list.map(readDigest).filter(Boolean);
  if (!good.length) return null;
  return { min: Math.min(...good.map((d) => d.min)), max: Math.max(...good.map((d) => d.max)), c: compress(good.flatMap((d) => d.c)) };
}

export const digestWeight = (digest) => digest.c.reduce((sum, [, weight]) => sum + weight, 0);

/** Valor na posição q (0 a 1), com reta entre os pontos vizinhos. */
export function quantile(digest, q) {
  const target = q * digestWeight(digest);
  let done = 0;
  let before = [digest.min, 0];
  for (const [mean, weight] of digest.c) {
    const middle = done + weight / 2;
    if (target <= middle) {
      const span = middle - before[1];
      return span > 0 ? before[0] + ((mean - before[0]) * (target - before[1])) / span : mean;
    }
    before = [mean, middle];
    done += weight;
  }
  const span = done - before[1];
  return span > 0 ? before[0] + ((digest.max - before[0]) * (target - before[1])) / span : digest.max;
}

/* ---------- HyperLogLog ---------- */

export const createHll = () => new Uint8Array(HLL_SIZE);

/** Marca um código no resumo (o código em si não fica guardado). */
export function hllAdd(registers, code) {
  const hash = blake3Hex(code);
  const slot = Number.parseInt(hash.slice(0, 8), 16) >>> (32 - HLL_BITS);
  const rank = Math.clz32(Number.parseInt(hash.slice(8, 16), 16)) + 1;
  if (rank > registers[slot]) registers[slot] = rank;
}

/** Une resumos: em cada posição fica o maior. */
export function hllMerge(list) {
  const out = createHll();
  for (const registers of list) for (let i = 0; i < HLL_SIZE; i += 1) if (registers[i] > out[i]) out[i] = registers[i];
  return out;
}

/** Quantos códigos diferentes, aproximado (com a correção para poucos, que é o caso de quem está começando). */
export function hllCount(registers) {
  let sum = 0;
  let zeros = 0;
  for (const rank of registers) { sum += 2 ** -rank; if (!rank) zeros += 1; }
  const raw = ((0.7213 / (1 + 1.079 / HLL_SIZE)) * HLL_SIZE * HLL_SIZE) / sum;
  return Math.round(raw <= 2.5 * HLL_SIZE && zeros ? HLL_SIZE * Math.log(HLL_SIZE / zeros) : raw);
}

export const hllToText = (registers) => btoa(String.fromCharCode(...registers));
/** Lê o texto guardado; tamanho errado ou base64 estragado vira resumo vazio. */
export function hllFromText(text) {
  try {
    const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
    return bytes.length === HLL_SIZE ? bytes : createHll();
  } catch { return createHll(); }
}
