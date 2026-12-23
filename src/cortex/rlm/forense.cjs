/*
 * Cortex · forense da Caixa-Preta (v0.11.19, fatia 19.2): os últimos 2 minutos de uma travada, com três fontes que
 * medem em ritmos diferentes postas na mesma linha do tempo. Puro.
 *
 *   sonda       a cada 4 s: processador, placa, Windows (DWM), interrupções e memória da placa
 *   PresentMon  a cada 1 s: quadros por segundo e o pior quadro
 *   nvidia-smi  uma leitura na hora da travada (temperatura, clock, energia e o que está segurando a placa)
 *
 * O anel repete o último valor de cada fonte até o próximo chegar. Aqui cada valor volta a ter dono e idade: o que ficou
 * velho demais vira ausente, nunca um número repetido fingindo ser novo.
 *
 *  - juntar(amostras, em)  -> uma linha por segundo, do mais antigo à travada
 *  - cadeia(amostras, em)  -> o que saiu do normal antes dela, na ordem em que aconteceu. Ordem não é causa: é pista.
 */
'use strict';

const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const SONDA = Object.freeze(['cpu', 'gpu', 'dwmCpu', 'dwmGpu', 'dpc', 'intr', 'intrSeg', 'vramDed', 'vramShr']);
const QUADROS = Object.freeze(['fps', 'worstMs']);
/** Quanto tempo uma leitura ainda vale: duas voltas da fonte e uma folga. */
const VALE = Object.freeze({ sonda: 9000, quadros: 2500 });
/** O menor desvio que conta, na unidade do campo; abaixo disso é o balanço de sempre. */
const MINIMO = Object.freeze({ cpu: 15, gpu: 15, dwmCpu: 3, dwmGpu: 8, dpc: 1, intr: 1, intrSeg: 5000, vramDed: 500, vramShr: 300, fps: 8, worstMs: 25 });
const DESVIOS = 4;
const REFERENCIA_MS = 40000; // antes disso é "como estava"; daí em diante é "o que veio antes da travada"
const REFERENCIA_MIN = 5;

const mediana = (vs) => { const o = [...vs].sort((a, b) => a - b); const m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
const curto = (v) => (Math.abs(v) < 10 ? Math.round(v * 100) / 100 : Math.round(v));

/** As leituras de verdade de cada fonte: uma amostra é da sonda quando algum campo dela mudou; senão, é dos quadros. */
function porFonte(amostras) {
  const fontes = { sonda: [], quadros: [] };
  let antes = null;
  for (const a of [...amostras].filter((x) => x && finito(x.t)).sort((x, y) => x.t - y.t)) {
    const mudou = (campos) => campos.some((c) => finito(a[c]) && (!antes || a[c] !== antes[c]));
    const temQuadros = QUADROS.some((c) => finito(a[c]));
    const daSonda = mudou(SONDA) || !temQuadros; // sem quadros no anel, só a sonda grava
    if (daSonda) fontes.sonda.push(a);
    if (temQuadros && (!daSonda || mudou(QUADROS))) fontes.quadros.push(a);
    antes = a;
  }
  return fontes;
}

/** A última leitura até `t`, se ainda vale. O índice só anda para a frente: as duas listas estão em ordem. */
function cursor(leituras, vale) {
  let i = -1;
  return (t) => {
    while (i + 1 < leituras.length && leituras[i + 1].t <= t) i += 1;
    return i >= 0 && t - leituras[i].t <= vale ? leituras[i] : null;
  };
}

function juntar(amostras, em, { janelaMs = 120000 } = {}) {
  const f = porFonte(Array.isArray(amostras) ? amostras : []);
  const sonda = cursor(f.sonda, VALE.sonda);
  const quadros = cursor(f.quadros, VALE.quadros);
  const linhas = [];
  for (let s = -Math.floor(janelaMs / 1000); s <= 0; s += 1) {
    const t = em + s * 1000;
    const a = sonda(t);
    const q = quadros(t);
    if (!a && !q) continue;
    const linha = { s };
    for (const c of QUADROS) if (q && finito(q[c])) linha[c] = curto(q[c]);
    for (const c of SONDA) if (a && finito(a[c])) linha[c] = curto(a[c]);
    if (a) linha.idadeSonda = Math.round((t - a.t) / 100) / 10;
    linhas.push(linha);
  }
  return linhas;
}

/** O primeiro desvio de um campo que se mantém na leitura seguinte (ou que é a última antes da travada). */
function primeiroDesvio(leituras, campo, em) {
  const base = leituras.filter((a) => a.t < em - REFERENCIA_MS && finito(a[campo])).map((a) => a[campo]);
  if (base.length < REFERENCIA_MIN) return null;
  const normal = mediana(base);
  const espalha = mediana(base.map((v) => Math.abs(v - normal))) * 1.4826;
  const limite = Math.max(MINIMO[campo], DESVIOS * espalha);
  const perto = leituras.filter((a) => a.t >= em - REFERENCIA_MS && a.t <= em && finito(a[campo]));
  const fora = (a) => Boolean(a) && Math.abs(a[campo] - normal) > limite;
  const i = perto.findIndex((a, k) => fora(a) && (k === perto.length - 1 || fora(perto[k + 1])));
  if (i < 0) return null;
  const lado = perto[i][campo] > normal ? 1 : -1;
  const pico = perto.slice(i).reduce((p, a) => ((a[campo] - p) * lado > 0 ? a[campo] : p), perto[i][campo]);
  return { campo, s: Math.round((perto[i].t - em) / 1000), normal: curto(normal), chegou: curto(pico) };
}

function cadeia(amostras, em) {
  const f = porFonte(Array.isArray(amostras) ? amostras : []);
  const passos = [...SONDA.map((c) => primeiroDesvio(f.sonda, c, em)), ...QUADROS.map((c) => primeiroDesvio(f.quadros, c, em))].filter(Boolean);
  return passos.sort((a, b) => a.s - b.s);
}

const SEGURANDO = Object.freeze({ power: 'limite de energia', thermal: 'calor', hardware: 'proteção da placa' });
/** A leitura do nvidia-smi que veio com a travada, com o atraso dela. Mais de 5 s depois já é outra situação: não entra. */
function placaNaHora(placa, em) {
  if (!placa || !finito(placa.at) || placa.at < em || placa.at - em > 5000) return null;
  const out = { atrasoMs: Math.round(placa.at - em) };
  for (const [de, para] of [['temperatureCelsius', 'temp'], ['usagePercent', 'uso'], ['clockMhz', 'clock'], ['clockMaxMhz', 'clockMax'], ['powerW', 'watts'], ['powerLimitW', 'wattsMax'], ['memoryUsedMb', 'memoriaMb'], ['memoryTotalMb', 'memoriaMax'], ['pcieGen', 'pcie'], ['pcieGenMax', 'pcieMax']]) {
    if (finito(placa[de])) out[para] = Math.round(placa[de]);
  }
  out.segurando = placa.limits ? Object.keys(SEGURANDO).filter((k) => placa.limits[k]).map((k) => SEGURANDO[k]) : null;
  return out;
}

module.exports = { MINIMO, QUADROS, SONDA, VALE, cadeia, juntar, mediana, placaNaHora, porFonte };
