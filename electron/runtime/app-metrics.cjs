/*
 * Telemetria interna (v0.11.18, item 16 do Motor RAGE): quanto o próprio Nexo pesa.
 *
 * Junta, numa amostra só, o que estava espalhado em três lugares (Ajustes, sessão e o alarme de memória):
 *   - app.getAppMetrics(): processador e memória de cada processo do Nexo (principal, tela, GPU, utilitários);
 *   - process.memoryUsage() do principal: o heap do V8 (usado/total) e o RSS.
 *
 * CPU% é a soma dos processos dividida pelos núcleos (0 a 100 do PC inteiro), como o medidor de Ajustes sempre mostrou.
 * O uso é a diferença do tempo de processador acumulado (cumulativeCPUUsage, item 54) entre duas amostras daqui: o
 * percentCPUUsage conta desde a última leitura de qualquer um, e Ajustes, sessão e alarme de memória leem o mesmo app.
 * A primeira amostra não tem com o que comparar (null).
 * Guarda as últimas 120 amostras num anel de números (sem objeto por amostra) e devolve o resumo com p50/p95.
 */
'use strict';

const os = require('node:os');

const JANELA = 120;
const MB = 1024 * 1024;

function quantil(vals, q) {
  if (!vals.length) return null;
  const s = vals.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

/**
 * createAppMetrics({ app, proc, cores, now }) → { amostra(), resumo(), ultimas() }.
 * app e proc são o app do Electron e o process do Node (entram por parâmetro para os testes).
 */
function createAppMetrics({ app, proc = process, cores = () => os.cpus().length, now = Date.now } = {}) {
  const cpu = new Float64Array(JANELA);
  const rss = new Float64Array(JANELA);
  const heap = new Float64Array(JANELA);
  let n = 0;
  let antes = null;

  /** % de um núcleo gasto por todos os processos desde a amostra anterior; processo novo conta do zero dele. */
  function usoDesdeAntes(metrics, t) {
    const segundos = new Map(metrics.filter((m) => Number.isFinite(m.cpu?.cumulativeCPUUsage)).map((m) => [`${m.pid}:${m.creationTime}`, m.cpu.cumulativeCPUUsage]));
    const anterior = antes;
    antes = { t, segundos };
    if (!anterior || !segundos.size || t <= anterior.t) return null;
    let gasto = 0;
    for (const [id, valor] of segundos) gasto += Math.max(0, valor - (anterior.segundos.get(id) || 0));
    return (gasto * 1000 * 100) / (t - anterior.t);
  }

  const lerApp = () => {
    try { return typeof app?.getAppMetrics === 'function' ? app.getAppMetrics() || [] : []; } catch { return []; }
  };
  const lerHeap = () => {
    try { return proc.memoryUsage(); } catch { return { heapUsed: Number.NaN, heapTotal: Number.NaN, rss: Number.NaN }; }
  };

  /** Uma leitura agora (e guarda no anel). Nada aqui lança: leitura que falha vira null. */
  function amostra() {
    const metrics = lerApp();
    const nucleos = Math.max(1, Number(cores()) || 1);
    const soma = (f) => metrics.reduce((s, m) => s + (Number(f(m)) || 0), 0);
    const t = now();
    const uso = usoDesdeAntes(metrics, t);
    const cpuPct = uso === null ? null : uso / nucleos;
    const memMB = soma((m) => m.memory?.workingSetSize) / 1024; // workingSetSize vem em KB
    const mem = lerHeap();
    const out = {
      t,
      cpu: r1(cpuPct),
      memMB: r1(memMB),
      processos: metrics.length,
      porTipo: metrics.reduce((acc, m) => {
        const tipo = String(m.type || 'outro');
        acc[tipo] = r1((acc[tipo] || 0) + (Number(m.memory?.workingSetSize) || 0) / 1024);
        return acc;
      }, {}),
      principal: { rssMB: r1(mem.rss / MB), heapUsadoMB: r1(mem.heapUsed / MB), heapTotalMB: r1(mem.heapTotal / MB) }
    };
    const i = n % JANELA;
    cpu[i] = cpuPct ?? Number.NaN;
    rss[i] = memMB;
    heap[i] = mem.heapUsed / MB;
    n += 1;
    return out;
  }

  function ultimas(col) {
    const size = Math.min(n, JANELA);
    const out = [];
    for (let k = 0; k < size; k += 1) {
      const v = col[(n - size + k) % JANELA];
      if (Number.isFinite(v)) out.push(v);
    }
    return out;
  }

  /** Resumo das últimas amostras: p50/p95 do processador e da memória, e o crescimento do heap (RSS/heap planos?). */
  function resumo() {
    const c = ultimas(cpu);
    const m = ultimas(rss);
    const h = ultimas(heap);
    return {
      amostras: c.length,
      cpu: { p50: r1(quantil(c, 0.5)), p95: r1(quantil(c, 0.95)) },
      memMB: { p50: r1(quantil(m, 0.5)), max: r1(m.length ? Math.max(...m) : null) },
      heapMB: { primeiro: r1(h[0] ?? null), ultimo: r1(h.at(-1) ?? null) }
    };
  }

  return { amostra, resumo, ultimas: () => ({ cpu: ultimas(cpu), memMB: ultimas(rss), heapMB: ultimas(heap) }), JANELA };
}

module.exports = { createAppMetrics, JANELA };
