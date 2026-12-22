/*
 * Teste longo de memória (0.11.18, item 49): o cérebro do Nexo vivendo horas simuladas num processo só, com a memória
 * SQLite de verdade, para achar vazamento antes de a pessoa achar. O relógio é falso: 48 h passam em segundos.
 *
 *   node --expose-gc scripts/soak.cjs [--horas 48] [--json]
 *
 * A cada minuto simulado: um minuto do painel, o ritmo e um passo do Cortex, com a linha do tempo da Caixa de Vidro
 * ligada, eventos de vez em quando e a memória do próprio Nexo medida. A cada 10 minutos: uma pergunta à IA (falsa, com
 * recusas e quedas), que mexe em cota, saúde, disjuntores e teto. Depois do aquecimento (o primeiro terço), o heap do V8
 * tem de ficar plano: a reta das medidas não pode subir mais do que o limite por dia.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MIB = 1024 * 1024;
const MIN = 60000;
const LIMITES = Object.freeze({ heapMiBPorDia: 3, rssMiB: 60 });

/** Gerador com semente: a mesma corrida sempre. */
function semente(n) { let s = n; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

/** Inclinação da reta (mínimos quadrados) por unidade de x. */
function inclinacao(pontos) {
  const n = pontos.length;
  const mx = pontos.reduce((a, p) => a + p[0], 0) / n;
  const my = pontos.reduce((a, p) => a + p[1], 0) / n;
  const num = pontos.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
  const den = pontos.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  return den ? num / den : 0;
}

function criarCortex(clock, rnd, dir) {
  const { createMemory } = require('../src/cortex/memory.cjs');
  const { createRhythm } = require('../src/cortex/rhythm.js');
  const { createLiveStream } = require('../src/cortex/live-stream.js');
  const Cortex = require('../src/cortex/cortex.cjs');
  const vida = createLiveStream({ now: () => clock.t, agendar: () => 0, desagendar: () => {} });
  const { memory } = createMemory({ dir, now: () => clock.t });
  const cortex = Cortex.createCortex({
    memory, platform: 'win32', isGame: (n) => n === 'Jogo-Win64-Shipping', viver: vida,
    sample: async () => ({ tempC: 50, onBattery: false, cpuLoad: 5 }),
    restorePoint: async () => ({ ok: true, created: true }),
    rhythm: createRhythm(), now: () => clock.t,
    idleSec: () => (clock.hora() < 7 ? 3600 : 20), // de madrugada ninguém usa o PC
    gameInForeground: async () => clock.hora() >= 20, onBattery: () => false, busy: () => false,
    bench: async () => 100 + rnd(), quiet: async () => ({ ok: true }),
    labRun: async () => ({ status: 'completed', reason: null, arms: [], combos: [], combination: null, adopted: null }),
    labCancel: () => {}, emit: () => {}, log: () => {}
  });
  return { cortex, vida, memory };
}

function criarIaFalsa(clock, rnd) {
  const { createIa } = require('../electron/ia.cjs');
  const arquivos = new Map();
  const cab = (mapa) => ({ get: (n) => mapa[n.toLowerCase()] ?? null, keys: () => Object.keys(mapa) });
  const json = (status, corpo, mapa = {}) => ({ ok: status < 400, status, headers: cab({ 'content-type': 'application/json', ...mapa }), json: async () => corpo });
  const responder = (url) => {
    const { hostname, pathname } = new URL(url);
    if (hostname !== 'api.groq.com') throw new Error('ECONNREFUSED');
    if (pathname.endsWith('/models')) return json(200, { data: ['openai/gpt-oss-120b', 'qwen/qwen3-32b'].map((id) => ({ id, context_window: 131072 })) });
    const sorte = rnd();
    if (sorte < 0.1) return json(429, { error: { message: 'rate limit' } }, { 'retry-after': '30' });
    if (sorte < 0.2) return json(503, { error: { message: 'down' } });
    const cota = { 'x-ratelimit-limit-requests': '1000', 'x-ratelimit-remaining-requests': String(Math.round(rnd() * 1000)), 'x-ratelimit-reset-requests': '86s' };
    return json(200, { choices: [{ message: { content: `Resposta ${Math.round(rnd() * 1e6)}. ${'texto '.repeat(80)}` } }] }, cota);
  };
  const ia = createIa({
    fs: { readFile: async (p) => { if (!arquivos.has(p)) throw new Error('ENOENT'); return arquivos.get(p); }, writeFile: async (p, v) => { arquivos.set(p, v); }, rm: async (p) => { arquivos.delete(p); } },
    path, dir: '/soak', now: () => clock.t, fetch: async (url) => responder(url),
    safeStorage: { isEncryptionAvailable: () => false, isAsyncEncryptionAvailable: async () => false }
  });
  return { ia, tamanho: () => String(arquivos.get(path.join('/soak', 'ia.json')) || '').length };
}

async function correr({ horas = 48, gc = global.gc, avisar = () => {} } = {}) {
  if (typeof gc !== 'function') throw new Error('Rode com node --expose-gc.');
  const inicio = new Date(2026, 10, 24, 8, 0, 0).getTime();
  const clock = { t: inicio, hora: () => new Date(clock.t).getHours() };
  const rnd = semente(7);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-soak-'));
  const medidas = [];
  const { createAppMetrics } = require('../electron/runtime/app-metrics.cjs');
  try {
    const { cortex, vida, memory } = criarCortex(clock, rnd, dir);
    const { ia, tamanho } = criarIaFalsa(clock, rnd);
    await ia.setProviderKey('groq', ['gsk', 'soak'.repeat(8)].join('_'));
    const metricas = createAppMetrics({ now: () => clock.t });
    let perguntas = 0;
    let falhas = 0;
    const medir = () => { gc(); gc(); const m = process.memoryUsage(); medidas.push({ h: (clock.t - inicio) / 3600000, heap: m.heapUsed / MIB, rss: m.rss / MIB }); };
    for (let i = 0; i < horas * 60; i += 1) {
      clock.t += MIN;
      const jogando = clock.hora() >= 20;
      cortex.observeMinute({ t: clock.t, cpu: (jogando ? 70 : 10) + rnd() * 20, mem: 50 + rnd() * 10, disk: 60, gpu: jogando ? 95 : 5, temp: (jogando ? 82 : 45) + rnd() * 4, cpuTemp: 60, clock: 4000, clockRatio: 0.9, culprit: jogando ? 'Jogo-Win64-Shipping' : null });
      if (i % 90 === 0) cortex.observeEvent({ kind: 'lentidao', at: clock.t, data: { kind: 'cpu', start: clock.t - 10 * MIN, end: clock.t, peak: 97, minutes: 10, culprit: 'outro-app' } });
      vida.ver('MEDINDO_ARMS', { codigo: 'trabalho.medir', texto: `amostra ${i}` });
      vida.pensar(`t${i % 200}`, `pensamento ${i} `.repeat(8));
      metricas.amostra();
      await cortex.checkRhythm(); // eslint-disable-line no-await-in-loop -- um minuto por vez
      await cortex.tick(); // eslint-disable-line no-await-in-loop
      if (i % 10 === 0) {
        perguntas += 1;
        try { await ia.ask([{ role: 'user', content: `pergunta ${i}` }]); } catch { falhas += 1; } // eslint-disable-line no-await-in-loop
      }
      if (i % 60 === 59) { medir(); avisar(medidas.at(-1)); }
    }
    const saida = analisar(medidas);
    cortex.stop();
    memory.close?.();
    return { horas, perguntas, falhas, iaJsonBytes: tamanho(), ...saida, medidas };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Depois do aquecimento, a reta do heap (MiB por dia) e quanto o RSS subiu. */
function analisar(medidas, limites = LIMITES) {
  const firmes = medidas.slice(Math.ceil(medidas.length / 3));
  const heapMiBPorDia = inclinacao(firmes.map((m) => [m.h / 24, m.heap]));
  const rssMiB = Math.max(...firmes.map((m) => m.rss)) - firmes[0].rss;
  const r = (v) => Math.round(v * 100) / 100;
  return { heapMiBPorDia: r(heapMiBPorDia), rssMiB: r(rssMiB), heapFinal: r(firmes.at(-1).heap), plano: heapMiBPorDia <= limites.heapMiBPorDia && rssMiB <= limites.rssMiB };
}

module.exports = { LIMITES, analisar, correr, inclinacao };

if (require.main === module) {
  const i = process.argv.indexOf('--horas');
  const json = process.argv.includes('--json');
  process.on('warning', () => {}); // o node:sqlite avisa que é experimental
  correr({ horas: i > 0 ? Number(process.argv[i + 1]) || 48 : 48, avisar: json ? undefined : (m) => console.log(`${String(Math.round(m.h)).padStart(4)} h  heap ${m.heap.toFixed(1)} MiB  rss ${m.rss.toFixed(0)} MiB`) }).then((r) => {
    const { medidas, ...resumo } = r;
    console.log(json ? JSON.stringify(resumo) : resumo);
    process.exit(r.plano ? 0 : 1);
  }, (e) => { console.error(e); process.exit(2); });
}
