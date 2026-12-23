/*
 * Sinais de fora do motor (v0.11.18, item 70): a Caixa-Preta, a Imunidade e o CUSUM viram pistas do forjador.
 *
 * Até aqui o motor de investigação (src/cortex/engine.js) só abria hipóteses pelo mapa de relações. Agora, ao abrir
 * uma investigação, ele também recebe `correlations(anomalia)`: ligações causa → sintoma que estes três órgãos viram
 * acontecer neste PC. Correlação nunca prova nada (a regra de ouro do mapa continua: só experimento leva a "apoiada");
 * ela só muda o peso inicial das suspeitas, para o motor testar primeiro o que a máquina já mostrou.
 *
 *   Caixa-Preta  incidentes das últimas 24 h: cada sinal do incidente aponta uma causa do mapa
 *                (VRAM estourando → gpu; compositor → programa_pesado; DPC alto e cache de shader → driver_antigo;
 *                mouse em 8 kHz → cpu). Vale para travadas e quadros ruins.
 *   Imunidade    driver de vídeo trocado há menos de 7 dias e menos de 5 aberturas de jogo desde então → driver_antigo.
 *   CUSUM        a média por hora da temperatura do processador (7 dias) mudou de patamar para cima nas últimas 72 h
 *                (src/cortex/raciocinio.js createCusum) → temp_cpu, para os sintomas que o calor explica.
 *
 * Puro em relação ao mundo: memória, relógio e Imunidade entram por parâmetro. O CUSUM é recalculado no máximo a cada
 * 10 minutos (ler 7 dias de minutos agrupados por hora é uma consulta só, mas não precisa ser a cada investigação).
 */
'use strict';

const Raciocinio = require('../raciocinio.js');

const H = 3600000;
const DIA = 24 * H;
const SINTOMAS_INCIDENTE = new Set(['travadas', 'quadros_ruins']);
const SINTOMAS_CALOR = new Set(['temp_cpu', 'clock_queda', 'cpu', 'travadas', 'quadros_ruins']);
const CAUSA_DO_SINAL = {
  vram: 'gpu', dwm: 'programa_pesado', audio: 'driver_antigo', shader: 'driver_antigo', mouse8k: 'cpu',
  'espera-disco': 'disk', 'psi-io': 'disk', 'espera-memoria': 'mem', 'psi-memory': 'mem', 'espera-video': 'gpu', 'psi-cpu': 'cpu', som: 'cpu',
  irq: 'driver_antigo', 'softirq-rede': 'driver_antigo', 'softirq-disco': 'disk', 'softirq-outro': 'cpu', 'irq-nucleo': 'driver_antigo',
  'driver-soma': 'driver_antigo', pagina: 'mem', 'disco-lento': 'disk', 'vram-saiu': 'gpu', 'travado-por': 'programa_pesado', compositor: 'programa_pesado', programa: 'programa_pesado', freio: 'temp_cpu',
  'medidor-alheio': 'programa_pesado', 'quadro-gpu': 'gpu', 'conexao-lenta': 'gpu', 'usb-lento': 'cpu'
};
const CARENCIA_ABERTURAS = 5;
const CUSUM_CACHE_MS = 10 * 60000;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

const ligacao = (from, to, weight, origem) => ({ id: `${from}>${to}`, from, to, weight: Math.round(weight * 100) / 100, origem });

/** Sinais dos incidentes recentes → { causa: quantas vezes }. */
function contarIncidentes(eventos) {
  const conta = {};
  for (const e of eventos) {
    const sinais = e && e.data && Array.isArray(e.data.sinais) ? e.data.sinais : [];
    for (const s of sinais) {
      const causa = s && CAUSA_DO_SINAL[s.id];
      if (causa) conta[causa] = (conta[causa] || 0) + 1;
    }
  }
  return conta;
}

/** Médias por hora da temperatura do processador → o último alarme de subida do CUSUM (ou null). */
function deriva(baldes) {
  const cusum = Raciocinio.createCusum({ warmup: 24 });
  let ultimo = null;
  for (const b of baldes) {
    const n = b && b.n ? Number(b.n.cpuTemp) : 0;
    if (!(n >= 30)) continue; // hora com pouco dado não entra (o PC dormiu metade dela)
    const media = Number(b.s.cpuTemp) / n;
    const alarme = cusum.push(media);
    if (alarme && alarme.dir === 'sobe') ultimo = { at: b.t, antes: alarme.antes, depois: media };
  }
  return ultimo;
}

/**
 * createSinais({ memory, now, imunidade }) → correlations(anomalia) para o createEngine.
 * imunidade: () => { driverMudouEm, aberturasDesde } | null (o peek do electron/imunidade.cjs).
 */
function createSinais({ memory, now = Date.now, imunidade = () => null } = {}) {
  let cache = null;

  function calor(t) {
    if (cache && t - cache.at < CUSUM_CACHE_MS) return cache.valor;
    let valor = null;
    try { valor = deriva(memory.minuteBuckets({ from: t - 7 * DIA, to: t, bucketMs: H }) || []); } catch { valor = null; }
    cache = { at: t, valor };
    return valor;
  }

  function correlations(anomalia) {
    const sintoma = anomalia && anomalia.symptom;
    if (typeof sintoma !== 'string' || !sintoma) return [];
    const t = finite(anomalia.at) ? anomalia.at : now();
    const out = [];

    if (SINTOMAS_INCIDENTE.has(sintoma)) {
      let eventos = [];
      try { eventos = memory.events({ kind: 'incidente', from: t - DIA, to: t, limit: 50, order: 'desc' }) || []; } catch { eventos = []; }
      for (const [causa, vezes] of Object.entries(contarIncidentes(eventos))) {
        out.push(ligacao(causa, sintoma, Math.min(0.9, 0.3 + 0.15 * vezes), 'caixa-preta'));
      }
      let d = null;
      try { d = imunidade(); } catch { d = null; }
      const recente = d && finite(d.driverMudouEm) && t - d.driverMudouEm >= 0 && t - d.driverMudouEm < 7 * DIA;
      const poucas = !d || !finite(d.aberturasDesde) || d.aberturasDesde < CARENCIA_ABERTURAS;
      if (recente && poucas && !out.some((e) => e.from === 'driver_antigo')) out.push(ligacao('driver_antigo', sintoma, 0.4, 'imunidade'));
    }

    if (SINTOMAS_CALOR.has(sintoma) && sintoma !== 'temp_cpu') {
      if (patamar(t)) out.push(ligacao('temp_cpu', sintoma, 0.5, 'cusum'));
    }
    return out;
  }

  /** A temperatura do processador mudou de patamar para cima há menos de 3 dias? */
  const patamar = (t = now()) => { const subida = calor(t); return Boolean(subida) && t - subida.at <= 3 * DIA; };

  return { correlations, patamar, limparCache: () => { cache = null; } };
}

module.exports = { createSinais, contarIncidentes, deriva, CAUSA_DO_SINAL };
