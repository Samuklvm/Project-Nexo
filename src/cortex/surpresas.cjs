/*
 * Cortex · as surpresas do pulso (v0.11.19, fatia 19.1): quando uma medida foge do costume DESTE PC. Puro, sem IA.
 *
 *  - Um costume para cada uso: com jogo, em uso, parado e incerto (quando o sistema não diz se é jogo, como no
 *    Wayland). O calor de uma partida não é novidade; o mesmo calor com o PC parado é. Os 3 primeiros minutos depois de trocar de um para outro não contam (o PC ainda está esfriando).
 *  - A média de cada minuto entra numa base de longo prazo (média, desvio) e num t-digest (o que é raro), mas só 10 min
 *    depois: a novidade não pode ensinar a base com que está sendo comparada.
 *  - O CUSUM acusa quando ela muda de patamar, não um pico solto. Aí a surpresa bayesiana diz, em bits, quanto os
 *    últimos 10 minutos mudam o que ele achava. Só com 1,5 bit ou mais, e com a média desses minutos além do que o PC
 *    faz em 99,5% do tempo, vira assunto para pensar.
 *  - Contada a surpresa, a base passa a aprender depressa: o que ficou assim por algumas horas vira o costume novo.
 */
'use strict';

const { createCusum, createDigest, surpresaMedia } = require('./raciocinio.js');
const { MIN, finite } = require('./ciclos/comum.cjs');
const { SURPRESA_BITS } = require('./pensamento24h.cjs');

/**
 * O que ele vigia -> a menor variação que alguém notaria (um PC muito estável não pode fazer 0,1% parecer enorme).
 * `jogo: false`: muda de um jogo para outro, então com jogo (ou talvez com jogo) não diz nada. `alta`: só subir interessa.
 */
const VIGIADOS = Object.freeze({
  cpu: { piso: 4, jogo: false }, mem: { piso: 3, jogo: false }, gpu: { piso: 4, jogo: false },
  vramShr: { piso: 150, jogo: false, alta: true }, dpc: { piso: 0.3, alta: true }, intr: { piso: 0.3, alta: true },
  temp: { piso: 2 }, tempGpu: { piso: 2 }, cpuTemp: { piso: 2 }, clockRatio: { piso: 0.04 }, dwmCpu: { piso: 1, alta: true }, dwmGpu: { piso: 2, alta: true },
  nexoCpu: { piso: 0.5, alta: true }, nexoMem: { piso: 60, alta: true }
});
const CAMPOS = Object.keys(VIGIADOS);
const CONTEXTOS = Object.freeze(['jogo', 'uso', 'parado', 'incerto']);
const COM_JOGO = new Set(['jogo', 'incerto']);
const PROVA = 300; // minutos de costume antes de achar algo estranho
const REAPRENDE = 60; // depois de uma surpresa, o passado pesa só isto: a base chega ao patamar novo em algumas horas
const LEMBRA = 5000; // minutos: o peso máximo do passado (uns 10 dias de uso)
const JANELA = 10; // minutos que a surpresa compara com o costume
const JANELA_MIN = 5; // minutos seguidos no mesmo uso antes de acusar: um pico solto não é novidade
const RARO = 0.995; // e só conta se a média da janela passa do que é raro neste PC
const ASSENTA = 3; // minutos descartados depois de trocar de contexto
const LEITURAS_MIN = 6; // leituras que fazem um minuto valer (na bateria a leitura é a cada 5 s)
const BURACO_MS = 15000; // sem leitura por mais que isso, o PC dormiu
const DESCANSO = 6 * 60 * MIN; // a mesma medida, no mesmo contexto, não é novidade duas vezes seguidas

/** O CUSUM olha o valor já padronizado pela base longa: média 0 e desvio 1 desde o começo. */
const novoCusum = () => createCusum({ warmup: 2, saved: { n: 2, mean: 0, m2: 1, hi: 0, lo: 0 } });
const tres = (v) => Math.round(v * 1000) / 1000;

function criarCostume(salvo, { piso, alta = false }) {
  const s = salvo && finite(salvo.n) && finite(salvo.media) && finite(salvo.var) ? salvo : { n: 0, media: 0, var: 0, em: 0 };
  let { n, media, var: variancia } = s;
  let em = finite(s.em) ? s.em : 0;
  const digest = createDigest(50, s.digest);
  let cusum = novoCusum();
  const ultimos = [];
  const desvio = () => Math.max(Math.sqrt(variancia), piso);

  function aprender(x) {
    n = Math.min(n + 1, LEMBRA);
    const d = x - media;
    media += d / n;
    variancia = (1 - 1 / n) * (variancia + (d * d) / n);
    digest.add(x);
  }
  /** A mudança de patamar é mesmo uma surpresa? -> os números dela ou null */
  function medir() {
    const agora = ultimos.reduce((a, v) => a + v, 0) / ultimos.length;
    const subiu = agora > media;
    const bits = surpresaMedia({ media, desvio: desvio(), n }, ultimos);
    if (bits < SURPRESA_BITS || (alta && !subiu)) return null;
    const raro = digest.quantile(subiu ? RARO : 1 - RARO);
    return (subiu ? agora > raro : agora < raro) ? { antes: tres(media), agora: tres(agora), raro: tres(raro), bits: tres(bits) } : null;
  }
  /** A média de um minuto. -> a surpresa ou null */
  function minuto(x, t) {
    ultimos.push(x);
    if (ultimos.length > JANELA) aprender(ultimos.shift());
    let achado = null;
    if (n >= PROVA && cusum.push((x - media) / desvio())) {
      cusum = novoCusum();
      if (ultimos.length >= JANELA_MIN && (em > t || t - em >= DESCANSO)) achado = medir();
      if (achado) { em = t; n = REAPRENDE; }
    }
    return achado;
  }
  /** O uso mudou: a janela não continua no próximo. */
  function encerrar() { ultimos.splice(0).forEach(aprender); cusum = novoCusum(); }
  return { minuto, encerrar, estado: () => ({ n, media: tres(media), var: tres(variancia), em, digest: digest.toJSON() }) };
}

/**
 * onde: { campo: posição na linha } do anel. salvo: o estado() de outra abertura.
 * amostra(linha, contexto, t) -> null, ou { at, contexto, medidas: [{ campo, antes, agora, raro, bits }] } no fim de um
 * minuto que surpreendeu.
 */
function criarSurpresas({ onde, salvo = null }) {
  const costumes = new Map();
  for (const ctx of CONTEXTOS) {
    for (const campo of CAMPOS) if (COM_JOGO.has(ctx) ? VIGIADOS[campo].jogo !== false : true) costumes.set(`${ctx}:${campo}`, criarCostume(salvo?.[`${ctx}:${campo}`], VIGIADOS[campo]));
  }
  const soma = new Float64Array(CAMPOS.length);
  const quantas = new Uint16Array(CAMPOS.length);
  let ctxAtual = null;
  let comecou = 0;
  let ultima = 0;
  let assentar = ASSENTA;

  function recomecar(t) { soma.fill(0); quantas.fill(0); comecou = t; }
  function fechar(t) {
    const medidas = [];
    for (let i = 0; i < CAMPOS.length; i += 1) {
      const costume = quantas[i] >= LEITURAS_MIN ? costumes.get(`${ctxAtual}:${CAMPOS[i]}`) : null;
      const achado = costume?.minuto(soma[i] / quantas[i], t);
      if (achado) medidas.push({ campo: CAMPOS[i], ...achado });
    }
    return medidas.length ? { at: t, contexto: ctxAtual, medidas: medidas.sort((a, b) => b.bits - a.bits) } : null;
  }

  function amostra(linha, contexto, t) {
    const buraco = ultima && (t - ultima > BURACO_MS || t < ultima);
    ultima = t;
    if (buraco || contexto !== ctxAtual) {
      if (ctxAtual) for (const campo of CAMPOS) costumes.get(`${ctxAtual}:${campo}`)?.encerrar();
      ctxAtual = contexto;
      assentar = ASSENTA;
      recomecar(t);
    }
    let out = null;
    if (t - comecou >= MIN) {
      if (assentar > 0) assentar -= 1;
      else out = fechar(t);
      recomecar(t);
    }
    for (let i = 0; i < CAMPOS.length; i += 1) {
      const v = linha[onde[CAMPOS[i]]];
      if (!Number.isNaN(v)) { soma[i] += v; quantas[i] += 1; }
    }
    return out;
  }
  const estado = () => Object.fromEntries([...costumes].map(([k, c]) => [k, c.estado()]).filter(([, s]) => s.n > 0));
  return { amostra, estado };
}

module.exports = { CAMPOS, CONTEXTOS, PROVA, VIGIADOS, criarSurpresas };
