/*
 * Tarefas que rodam fora do processo principal (v0.11.18, itens 1 a 3 do Motor RAGE).
 *
 * Funções puras, sem Electron: o mesmo código roda no utilityProcess, num worker do pool ou, com a flag desligada (ou
 * o processo auxiliar fora do ar), no próprio processo principal. Assim o resultado nunca depende de onde rodou.
 *
 *   ping                        → { pong: true, pid }
 *   estatistica.resumo { valores }              → { n, media, p50, p95, p99, min, max }
 *   estatistica.cusum  { valores, warmup, k, h } → alarmes [{ i, dir, desvio, valor }] (o CUSUM do Cortex)
 *   serie.lttb         { xs, ys, limite }        → índices escolhidos (Uint32Array)
 *   causal.pcmci       { nomes, series, usar, limiar } → quem mexe em quem, e quanto depois (src/cortex/motores/pcmci.js)
 *
 * PESADAS: as que o utilityProcess manda para o pool de workers quando a entrada é grande (LIMIAR_PESADA valores).
 * LONGAS: as que vão sempre para o pool, com o prazo de cada uma: levam segundos ou minutos.
 */
'use strict';

const Lttb = require('../../src/ui/lttb.js');
const Raciocinio = require('../../src/cortex/raciocinio.js');
const Pcmci = require('../../src/cortex/motores/pcmci.js');

const LIMIAR_PESADA = 20000;
const MAX_VALORES = 5000000;

function numeros(valores) {
  if (!valores || typeof valores.length !== 'number' || valores.length > MAX_VALORES) throw new Error('valores inválidos');
  const out = new Float64Array(valores.length);
  let n = 0;
  for (let i = 0; i < valores.length; i += 1) {
    const bruto = valores[i];
    const v = bruto === null || bruto === undefined || bruto === '' ? Number.NaN : Number(bruto); // null não vira 0
    if (Number.isFinite(v)) { out[n] = v; n += 1; }
  }
  return out.subarray(0, n);
}

function quantil(ordenado, q) {
  if (!ordenado.length) return null;
  const pos = (ordenado.length - 1) * q;
  const base = Math.floor(pos);
  const resto = pos - base;
  const prox = ordenado[Math.min(base + 1, ordenado.length - 1)];
  return ordenado[base] + (prox - ordenado[base]) * resto;
}

function resumo({ valores } = {}) {
  const v = numeros(valores);
  if (!v.length) return { n: 0, media: null, p50: null, p95: null, p99: null, min: null, max: null };
  const ord = Float64Array.from(v).sort((a, b) => a - b);
  let soma = 0;
  for (const x of ord) soma += x;
  return { n: ord.length, media: soma / ord.length, p50: quantil(ord, 0.5), p95: quantil(ord, 0.95), p99: quantil(ord, 0.99), min: ord[0], max: ord[ord.length - 1] };
}

function cusum({ valores, warmup = 60, k = 0.5, h = 8 } = {}) {
  const v = numeros(valores);
  const detector = Raciocinio.createCusum({ warmup, k, h });
  const alarmes = [];
  for (let i = 0; i < v.length; i += 1) {
    const r = detector.push(v[i]);
    if (r) alarmes.push({ i, dir: r.dir, desvio: r.desvio, valor: r.valor });
  }
  return alarmes;
}

function lttb({ xs, ys, limite } = {}) {
  return Lttb.lttbIndices(numeros(xs), numeros(ys), limite);
}

const TAREFAS = {
  ping: () => ({ pong: true, pid: process.pid }),
  'estatistica.resumo': resumo,
  'estatistica.cusum': cusum,
  'serie.lttb': lttb,
  'causal.pcmci': (dados) => Pcmci.pcmci(dados)
};

const PESADAS = new Set(['estatistica.resumo', 'estatistica.cusum', 'serie.lttb']);

const LONGAS = Object.freeze({ 'causal.pcmci': 10 * 60000 });

function tamanhoEntrada(dados) {
  if (!dados) return 0;
  return Math.max(dados.valores?.length || 0, dados.xs?.length || 0);
}

/** Vai para o pool? Só tarefa pesada com entrada grande (abaixo disso, mandar para outra thread custa mais que fazer). */
function pesada(tarefa, dados) {
  if (Object.hasOwn(LONGAS, tarefa)) return true;
  return PESADAS.has(tarefa) && tamanhoEntrada(dados) >= LIMIAR_PESADA;
}

function rodar(tarefa, dados) {
  if (!Object.hasOwn(TAREFAS, tarefa)) throw new Error(`tarefa desconhecida: ${String(tarefa).slice(0, 60)}`);
  return TAREFAS[tarefa](dados);
}

module.exports = { LONGAS, TAREFAS, PESADAS, LIMIAR_PESADA, rodar, pesada, resumo, cusum, lttb, quantil };
