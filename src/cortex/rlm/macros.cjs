/*
 * Cortex · macros de diagnóstico (v0.11.19, fatia 19.2): exames prontos sobre a memória. Uma IA pequena não precisa
 * montar a conta certa: pede o exame pelo nome e recebe os números já cruzados. Só leem; nenhum decide a causa.
 *
 *   audit_session_bottleneck    o que segurou uma sessão de jogo, e como ela ficou perto das anteriores do mesmo jogo
 *   correlate_thermal_and_whea  os erros de hardware acontecem com o PC mais quente do que o costume dele?
 *   diagnose_stutter_chain      o que saiu do normal nos segundos antes de uma travada, em ordem
 */
'use strict';

const Forense = require('./forense.cjs');
const { DAY, HOT_C, MIN, finite } = require('../ciclos/comum.cjs');

const um = (v) => Math.round(v * 10) / 10;
const pct = (parte, todo) => Math.round((parte / todo) * 100);
const media = (vs) => (vs.length ? um(vs.reduce((s, v) => s + v, 0) / vs.length) : null);

/** Os limites de cada gargalo, por minuto. */
const GARGALOS = Object.freeze([
  ['placa de vídeo no limite', 'gpu', (r) => r.gpu >= 95],
  ['processador cheio', 'cpu', (r) => r.cpu >= 90],
  ['memória cheia', 'mem', (r) => r.mem >= 90],
  ['disco cheio de trabalho', 'disk', (r) => r.disk >= 90],
  ['processador quente', 'cpuTemp', (r) => r.cpuTemp >= HOT_C],
  ['processador abaixo da velocidade com carga', 'clockRatio', (r) => r.clockRatio <= 0.85 && r.cpu >= 50]
]);

function auditarSessao({ memory, evento }) {
  const e = evento?.kind === 'sessao' ? evento : memory.events({ kind: 'sessao', limit: 1, order: 'desc' })[0];
  const d = e?.data;
  if (!d || !finite(d.from) || !finite(d.to)) return { erro: 'Não achei uma sessão com começo e fim guardados.' };
  const minutos = memory.minutes({ from: d.from, to: d.to, limit: 1440 });
  const gargalos = GARGALOS.map(([nome, campo, passou]) => {
    const com = minutos.filter((r) => finite(r[campo]));
    return com.length ? { gargalo: nome, porcentoDoTempo: pct(com.filter(passou).length, com.length), minutosMedidos: com.length } : null;
  }).filter((g) => g && g.porcentoDoTempo > 0).sort((a, b) => b.porcentoDoTempo - a.porcentoDoTempo);
  const antes = memory.events({ kind: 'sessao', to: e.at - 1, limit: 200, order: 'desc' }).filter((s) => s.data?.game && s.data.game === d.game && finite(s.data.fps?.avg)).slice(0, 8).map((s) => s.data.fps.avg);
  return {
    sessao: `e:${e.id}`, jogo: d.game || null, minutos: Math.round((d.to - d.from) / MIN), minutosGuardados: minutos.length,
    fps: finite(d.fps?.avg) ? { media: um(d.fps.avg), piores1porcento: finite(d.fps.p1Low) ? um(d.fps.p1Low) : null } : null,
    fpsDasAnteriores: antes.length ? { media: media(antes), sessoes: antes.length } : null,
    veredito: d.verdict || null, gargalos,
    travadas: memory.events({ kind: 'incidente', from: d.from, to: d.to, limit: 20 }).map((i) => ({ ref: `e:${i.id}`, motivo: i.data?.motivo }))
  };
}

/**
 * P(soma de n números ao acaso entre 0 e 1 ≥ soma): exata até 12 (Irwin-Hall), aproximada pela normal daí em diante.
 * É a chance de os casos caírem tão alto na escala de calor do PC sem o calor ter nada a ver.
 */
function chanceDaSoma(soma, n) {
  const x = n - soma; // a distribuição é simétrica: a cauda de cima de `soma` é a de baixo de `x`
  if (x <= 0) return 0;
  if (n > 12) {
    const z = (x - n / 2) / Math.sqrt(n / 12);
    const k = 1 / (1 + 0.2316419 * Math.abs(z));
    const cauda = (Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI)) * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
    return z < 0 ? cauda : 1 - cauda;
  }
  let total = 0;
  let combina = 1;
  let fatorial = 1;
  for (let i = 1; i <= n; i += 1) fatorial *= i;
  for (let k = 0; k <= Math.floor(x); k += 1) {
    total += (k % 2 ? -1 : 1) * combina * (x - k) ** n;
    combina = (combina * (n - k)) / (k + 1);
  }
  return Math.min(1, Math.max(0, total / fatorial));
}
/** Que parte da escala fica abaixo de v (empate conta metade). `ordenados` do menor ao maior. */
function posicao(ordenados, v) {
  const antesDe = (passa) => { let [a, b] = [0, ordenados.length]; while (a < b) { const m = (a + b) >> 1; if (passa(ordenados[m])) a = m + 1; else b = m; } return a; };
  return (antesDe((x) => x < v) + antesDe((x) => x <= v)) / 2 / ordenados.length;
}

const RAJADA = 10 * MIN; // um defeito costuma gerar vários avisos seguidos: contam como um só
const WHEA_MIN = 3;
function calorEWhea({ memory, agora, dias = 30 }) {
  const desde = agora - Math.min(90, Math.max(1, dias)) * DAY;
  const avisos = memory.events({ kind: 'whea', from: desde, to: agora, limit: 2000 });
  if (!avisos.length) return { avisos: 0, leitura: 'Nenhum erro de hardware avisado pelo Windows no período.' };
  const casos = avisos.filter((e, i) => i === 0 || e.at - avisos[i - 1].at > RAJADA);
  const temps = memory.minutes({ from: desde, to: agora, limit: 90 * 1440 }).map((r) => r.cpuTemp).filter(finite);
  const comTemp = casos.map((e) => {
    const perto = memory.minutes({ from: e.at - 5 * MIN, to: e.at, limit: 6 }).map((r) => r.cpuTemp).filter(finite);
    return { ref: `e:${e.id}`, temp: perto.length ? um(Math.max(...perto)) : null };
  }).filter((c) => c.temp !== null);
  const base = { avisos: avisos.length, casos: casos.length, casosComTemperatura: comTemp.length };
  if (comTemp.length < WHEA_MIN || temps.length < 600) return { ...base, leitura: 'Poucos casos com temperatura para dizer se o calor tem a ver.', exemplos: comTemp.slice(-5) };
  // O caso pega o maior de 5 minutos, então a escala também: senão todo caso pareceria mais quente do que é.
  const escala = temps.slice(4).map((v, i) => Math.max(v, temps[i], temps[i + 1], temps[i + 2], temps[i + 3])).sort((a, b) => a - b);
  const posicoes = comTemp.map((c) => posicao(escala, c.temp));
  const soma = posicoes.reduce((s, v) => s + v, 0);
  const chance = chanceDaSoma(soma, posicoes.length);
  return {
    ...base, maisQuenteQuePorcentoDoTempo: pct(soma, posicoes.length), chanceDeSerAcaso: Math.round(chance * 1000) / 1000, exemplos: comTemp.slice(-5),
    leitura: chance <= 0.05 ? 'Os erros vêm mais nas horas quentes do que o acaso explica.' : 'Os erros não se concentram nas horas quentes.'
  };
}

function cadeiaDaTravada({ memory, evento }) {
  const e = evento?.kind === 'incidente' ? evento : memory.events({ kind: 'incidente', limit: 1, order: 'desc' })[0];
  if (!e) return { erro: 'Nenhuma travada guardada.' };
  const amostras = memory.camera.get(`incidente:${e.id}`, { limit: 1200 });
  const base = { travada: `e:${e.id}`, motivo: e.data?.motivo, emJogo: e.data?.jogo === true, placaNaHora: e.data?.placa || null };
  if (!amostras.length) return { ...base, erro: 'As amostras desta travada já saíram da memória curta; sobraram os sinais.', sinais: (e.data?.sinais || []).map((s) => s?.id) };
  const passos = Forense.cadeia(amostras, e.at);
  return { ...base, antes: passos.map((p) => ({ segundos: p.s, medida: p.campo, normal: p.normal, chegou: p.chegou })), ultimosSegundos: Forense.juntar(amostras, e.at, { janelaMs: 6000 }), aviso: 'A ordem é pista, não prova de causa.' };
}

const MACROS = Object.freeze({ audit_session_bottleneck: auditarSessao, correlate_thermal_and_whea: calorEWhea, diagnose_stutter_chain: cadeiaDaTravada });

module.exports = { MACROS, chanceDaSoma };
