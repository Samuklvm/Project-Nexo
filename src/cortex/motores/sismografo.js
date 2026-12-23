/*
 * Cortex · o sismógrafo da sessão de jogo (v0.11.20, item 28): cada quadro passa por aqui uma vez e nada fica guardado
 * além de um resumo de tamanho fixo, dure a sessão dez minutos ou dez horas.
 *
 *  - t-digest: a distribuição inteira dos tempos de quadro (é dela que saem a nota de fluidez e as comparações).
 *  - ADWIN sobre o tempo médio de quadro de cada segundo: a hora em que o ritmo do jogo mudou de patamar e ficou.
 *  - CUSUM sobre o pior quadro de cada segundo, contra o comum dele: a hora em que os engasgos começaram.
 *
 *   quadro(ms) · resumo() → { dist, trocas: [{ s, antes, depois, durou }], engasgos: { s, antes, depois } | null }
 *   `s` é o segundo da sessão; `antes` e `depois` são ms por quadro (nas trocas) ou vezes o quadro comum (nos engasgos).
 */
'use strict';

const { createCusum, createDigest } = require('../raciocinio.js');
const { createAdwin } = require('./adwin.js');

const PATAMAR_S = 60; // um patamar dura pelo menos isso; menos é cena, menu ou carregamento
const TROCA = Math.log(1.15);
const ENGASGO = Math.log(1.3);
const TROCAS_MAX = 12;
const QUADRO_MAX = 60000;

function createSismografo() {
  const digest = createDigest(100);
  const adwin = createAdwin();
  const cusum = createCusum({ k: 1, h: 12, warmup: 300 });
  let segundo = 0;
  let resto = { ms: 0, n: 0, pior: 0 };
  let patamares = [];
  let inicio = 0;
  let espera = null; // o CUSUM acusou: confirma com o minuto seguinte antes de dizer
  let engasgos = null;

  function fecharSegundo() {
    const comum = resto.ms / resto.n;
    const corte = adwin.push(Math.log(comum));
    if (corte) {
      const quando = Math.max(0, segundo - corte.n + 1);
      // O patamar que não chegou a durar entra no seguinte.
      if (quando - inicio >= PATAMAR_S) { patamares.push({ de: inicio, ate: quando, m: corte.antes }); inicio = quando; }
      if (patamares.length > TROCAS_MAX) patamares = patamares.slice(-TROCAS_MAX);
    }
    const salto = Math.log(resto.pior / comum);
    if (espera) {
      espera.soma += salto; espera.n += 1;
      if (espera.n >= PATAMAR_S) {
        const depois = espera.soma / espera.n;
        if (depois - espera.antes >= ENGASGO) engasgos ||= { s: espera.s, antes: Math.exp(espera.antes), depois: Math.exp(depois) };
        espera = null;
      }
    } else if (!engasgos) {
      const alarme = cusum.push(salto);
      if (alarme && alarme.dir === 'sobe') espera = { s: segundo, antes: alarme.antes, soma: 0, n: 0 };
    }
    segundo += 1;
    resto = { ms: 0, n: 0, pior: 0 };
  }

  function quadro(ms) {
    if (!(ms > 0) || !(ms <= QUADRO_MAX)) return;
    digest.add(ms);
    resto.ms += ms; resto.n += 1; resto.pior = Math.max(resto.pior, ms);
    if (resto.ms >= 1000) fecharSegundo();
  }

  function resumo() {
    if (digest.count() < 10) return null;
    const brutos = [...patamares, ...(segundo - inicio >= PATAMAR_S && adwin.media() !== null ? [{ de: inicio, ate: segundo, m: adwin.media() }] : [])];
    // Dois pedaços seguidos quase iguais são o mesmo patamar: o corte foi só o jogo oscilando.
    const todos = [];
    for (const p of brutos) {
      const a = todos.at(-1);
      if (!a || Math.abs(p.m - a.m) >= TROCA) { todos.push({ ...p }); continue; }
      const [x, y] = [a.ate - a.de, p.ate - p.de];
      a.m = (a.m * x + p.m * y) / (x + y); a.ate = p.ate;
    }
    const trocas = [];
    for (let i = 1; i < todos.length; i += 1) {
      const [a, b] = [todos[i - 1], todos[i]];
      if (Math.abs(b.m - a.m) >= TROCA) trocas.push({ s: b.de, antes: Math.exp(a.m), depois: Math.exp(b.m), durou: b.ate - b.de });
    }
    return { dist: digest.toJSON(), trocas, engasgos };
  }
  return { quadro, resumo };
}

module.exports = { createSismografo };
