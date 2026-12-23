/*
 * Criador Dinâmico de Métodos de Teste (0.11.17, item 29). Quando o catálogo fixo não isola a causa (a investigação
 * terminou com "falta separar estas explicações"), a IA projeta um protocolo DECLARATIVO de medição e o Nexo o executa.
 *
 * O protocolo é dado, nunca código: só quatro operações, todas de leitura, com limites duros.
 *   { op: 'bench',    bench: 'disk', rodadas: 3..7, rotulo: 'A' }        roda um teste do catálogo, guarda as rodadas
 *   { op: 'amostrar', sinal: 'tempC'|'cpuLoad', segundos: 5..120, a_cada: 1..10, rotulo: 'B' }   lê um sensor
 *   { op: 'esperar',  segundos: 1..300 }                                  deixa o PC assentar
 *   { op: 'comparar', a: 'A', b: 'B', espera: 'sobe'|'desce'|'igual' }    B contra A: efeito / ruído (item 27)
 * Nada de ajuste, comando, caminho ou rede: o que não é uma dessas quatro formas é recusado inteiro (validar).
 * O protocolo validado tem um hash BLAKE3 do JSON canônico: é a identidade dele na biblioteca local e na Global
 * (itens 30 e 31), igual em qualquer máquina que monte o mesmo método.
 */
'use strict';

const { blake3 } = require('@noble/hashes/blake3');
const { bytesToHex } = require('@noble/hashes/utils');
const Evidence = require('../../src/cortex/evidencia.cjs');
const Json = require('../../src/ia/json-tolerante.js');

const VERSAO = 1;
const SINAIS = ['tempC', 'cpuLoad'];
const ESPERAS = ['sobe', 'desce', 'igual'];
const ROTULO = /^[A-Z][A-Za-z0-9_]{0,15}$/;
const LIMITES = { passos: 12, rodadasMin: Evidence.MIN_ROUNDS, rodadasMax: 7, rodadasTotal: 30, amostrarMin: 5, amostrarMax: 120, aCadaMax: 10, esperarMax: 300, duracaoMax: 15 * 60 };
const SEG_POR_RODADA = 20; // estimativa de uma rodada de teste do catálogo, para o teto de duração
const TEXTO_MAX = 200;
/** O formato da resposta. Nada é obrigatório de propósito: um passo torto chega ao validar(), que recusa o método inteiro. */
const N = { type: 'integer' };
const T = { type: 'string' };
const RESPOSTA = { title: 'metodo', type: 'object', properties: {
  nome: T, objetivo: T, sintoma: T,
  passos: { type: 'array', items: { type: 'object', properties: {
    op: { type: 'string', enum: ['bench', 'amostrar', 'esperar', 'comparar'] }, bench: T, rodadas: N, rotulo: T,
    sinal: { type: 'string', enum: SINAIS }, segundos: N, a_cada: N, a: T, b: T, espera: { type: 'string', enum: ESPERAS }
  } } }
} };

function inteiro(v) {
  if (Number.isInteger(v)) return v;
  return Number.isFinite(v) ? Math.round(v) : Number.NaN;
}
// eslint-disable-next-line no-control-regex
const texto = (v, max = TEXTO_MAX) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Ordem por unidade de código UTF-16 (a mesma do sort() padrão), escrita por extenso para ser igual no servidor. */
function porCodigo(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** JSON canônico: chaves em ordem, sem espaços. O mesmo protocolo dá o mesmo texto (e o mesmo hash) em qualquer lugar. */
function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort(porCodigo).map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
/** Uma rodada de bench; falha vira NaN e a rodada é descartada. */
async function lerBench(io, bench) {
  try {
    return await io.bench(bench);
  } catch {
    return Number.NaN;
  }
}
const hashDe = (protocolo) => bytesToHex(blake3(new TextEncoder().encode(canonico(protocolo))));

/** Um passo do protocolo, normalizado; ou o motivo da recusa. Chaves fora do formato também recusam. */
function passo(p, i, ctx) {
  const erro = (m) => ({ erro: `passo ${i + 1}: ${m}` });
  if (!p || typeof p !== 'object' || Array.isArray(p)) return erro('não é um objeto');
  const so = (chaves) => Object.keys(p).every((k) => chaves.includes(k));
  if (p.op === 'bench') {
    if (!so(['op', 'bench', 'rodadas', 'rotulo'])) return erro('campo desconhecido');
    const rodadas = inteiro(p.rodadas);
    if (!ctx.benches.has(p.bench)) return erro('teste fora do catálogo desta máquina');
    if (!(rodadas >= LIMITES.rodadasMin && rodadas <= LIMITES.rodadasMax)) return erro('rodadas fora do limite');
    if (!ROTULO.test(p.rotulo || '') || ctx.rotulos.has(p.rotulo)) return erro('rótulo inválido ou repetido');
    ctx.rotulos.add(p.rotulo); ctx.rodadas += rodadas; ctx.segundos += rodadas * SEG_POR_RODADA;
    return { op: 'bench', bench: p.bench, rodadas, rotulo: p.rotulo };
  }
  if (p.op === 'amostrar') {
    if (!so(['op', 'sinal', 'segundos', 'a_cada', 'rotulo'])) return erro('campo desconhecido');
    const segundos = inteiro(p.segundos);
    const aCada = p.a_cada == null ? 2 : inteiro(p.a_cada);
    if (!SINAIS.includes(p.sinal)) return erro('sinal desconhecido');
    if (!(segundos >= LIMITES.amostrarMin && segundos <= LIMITES.amostrarMax)) return erro('duração fora do limite');
    if (!(aCada >= 1 && aCada <= LIMITES.aCadaMax && aCada <= segundos)) return erro('intervalo fora do limite');
    if (!ROTULO.test(p.rotulo || '') || ctx.rotulos.has(p.rotulo)) return erro('rótulo inválido ou repetido');
    ctx.rotulos.add(p.rotulo); ctx.segundos += segundos;
    return { op: 'amostrar', sinal: p.sinal, segundos, a_cada: aCada, rotulo: p.rotulo };
  }
  if (p.op === 'esperar') {
    if (!so(['op', 'segundos'])) return erro('campo desconhecido');
    const segundos = inteiro(p.segundos);
    if (!(segundos >= 1 && segundos <= LIMITES.esperarMax)) return erro('espera fora do limite');
    ctx.segundos += segundos;
    return { op: 'esperar', segundos };
  }
  if (p.op === 'comparar') {
    if (!so(['op', 'a', 'b', 'espera'])) return erro('campo desconhecido');
    if (!ctx.rotulos.has(p.a) || !ctx.rotulos.has(p.b) || p.a === p.b) return erro('compara rótulos que ainda não existem');
    if (!ESPERAS.includes(p.espera)) return erro('expectativa desconhecida');
    ctx.comparacoes += 1;
    return { op: 'comparar', a: p.a, b: p.b, espera: p.espera };
  }
  return erro('operação desconhecida');
}

/**
 * Valida e normaliza. -> { ok: true, protocolo, hash, segundos } | { ok: false, erros }
 * opts.benches: os testes do catálogo desta máquina (obrigatório: sem a lista, nenhum bench passa).
 */
function validar(bruto, { benches = [] } = {}) {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { ok: false, erros: ['protocolo não é um objeto'] };
  const nome = texto(bruto.nome, 80);
  const objetivo = texto(bruto.objetivo);
  const passos = Array.isArray(bruto.passos) ? bruto.passos : [];
  const erros = [];
  if (!nome) erros.push('sem nome');
  if (!passos.length || passos.length > LIMITES.passos) erros.push('número de passos fora do limite');
  const ctx = { benches: new Set(benches), rotulos: new Set(), rodadas: 0, segundos: 0, comparacoes: 0 };
  const norm = [];
  for (const [i, p] of passos.slice(0, LIMITES.passos).entries()) {
    const r = passo(p, i, ctx);
    if (r.erro) erros.push(r.erro); else norm.push(r);
  }
  if (!ctx.comparacoes) erros.push('nenhuma comparação: o método não decide nada');
  if (ctx.rodadas > LIMITES.rodadasTotal) erros.push('rodadas demais no total');
  if (ctx.segundos > LIMITES.duracaoMax) erros.push('o método demoraria demais');
  if (erros.length) return { ok: false, erros };
  const protocolo = { versao: VERSAO, nome, objetivo, sintoma: texto(bruto.sintoma, 40) || null, passos: norm };
  return { ok: true, protocolo, hash: hashDe(protocolo), segundos: ctx.segundos };
}

const media = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
function cv(xs) {
  if (xs.length < 2) return 0;
  const m = media(xs);
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1));
  return m ? (sd / Math.abs(m)) * 100 : 0;
}
/** B contra A (item 27): Δ% das médias contra o ruído (o maior coeficiente de variação dos dois lados). */
function comparar(a, b, espera) {
  if (a.length < Evidence.MIN_ROUNDS || b.length < Evidence.MIN_ROUNDS) return { observed: 'interrompido', motivo: 'medida-instavel', weight: 0, significant: false };
  const ma = media(a);
  const deltaPct = ma ? ((media(b) - ma) / Math.abs(ma)) * 100 : 0;
  const noisePct = Math.max(cv(a), cv(b), 0.5);
  const observed = Math.abs(deltaPct) > 2 * noisePct ? (deltaPct > 0 ? 'sobe' : 'desce') : 'igual';
  const weight = Evidence.ofBench(observed, deltaPct, noisePct);
  const r2 = (v) => Math.round(v * 100) / 100;
  return { observed, deltaPct: r2(deltaPct), noisePct: r2(noisePct), weight: r2(weight), significant: Evidence.significantBench(observed, weight), confirma: observed === espera };
}

/**
 * Executa um protocolo já validado. io: { bench(id) → número, sample() → { tempC, cpuLoad }, wait(ms), guard() →
 * { ok, reason }, signal }. O guard vale antes de cada passo (jogo abriu, a pessoa voltou, o Cortex parou): para na hora.
 */
async function executar(protocolo, io) {
  const dados = {};
  const comparacoes = [];
  const pronto = () => (io.signal && io.signal.cancelled ? { ok: false, reason: 'cancelado' } : typeof io.guard === 'function' ? io.guard() || { ok: true } : { ok: true });
  const wait = typeof io.wait === 'function' ? io.wait : (ms) => new Promise((r) => { const h = setTimeout(r, ms); if (h.unref) h.unref(); });
  for (const p of protocolo.passos) {
    const g = await pronto();
    if (!g.ok) return { ok: false, interrompido: true, motivo: g.reason || 'interrompido', dados, comparacoes };
    if (p.op === 'bench') {
      dados[p.rotulo] = [];
      for (let i = 0; i < p.rodadas; i++) {
        const v = await lerBench(io, p.bench);
        if (Number.isFinite(v)) dados[p.rotulo].push(v);
        if (!(await pronto()).ok) return { ok: false, interrompido: true, motivo: 'interrompido', dados, comparacoes };
      }
    } else if (p.op === 'amostrar') {
      dados[p.rotulo] = [];
      for (let t = 0; t < p.segundos; t += p.a_cada) {
        const s = await Promise.resolve().then(io.sample).catch(() => null);
        if (s && Number.isFinite(s[p.sinal])) dados[p.rotulo].push(s[p.sinal]);
        await wait(p.a_cada * 1000);
      }
    } else if (p.op === 'esperar') await wait(p.segundos * 1000);
    else if (p.op === 'comparar') comparacoes.push({ a: p.a, b: p.b, espera: p.espera, ...comparar(dados[p.a] || [], dados[p.b] || [], p.espera) });
  }
  return { ok: true, dados, comparacoes };
}

/** O pedido para a IA projetar o método (texto interno). */
function pedido({ sintoma, entre = [], benches = [], tentados = [] }) {
  return [
    { role: 'system', content: 'Você projeta um método de medição para separar explicações que o catálogo fixo de testes não separou. '
      + 'Pense em poucas frases em como separar as explicações e depois escreva o método em texto comum: o nome, o objetivo e os passos em ordem, um por linha, '
      + 'cada um com a operação e todos os valores dela, assim: bench, bench disk, rodadas 5, rotulo A. Operações permitidas, nenhuma outra: '
      + '{"op":"bench","bench":ID,"rodadas":3-7,"rotulo":"A"}, {"op":"amostrar","sinal":"tempC"|"cpuLoad","segundos":5-120,"a_cada":1-10,"rotulo":"B"}, '
      + '{"op":"esperar","segundos":1-300}, {"op":"comparar","a":"A","b":"B","espera":"sobe"|"desce"|"igual"}. '
      + `No máximo ${LIMITES.passos} passos, ${LIMITES.rodadasTotal} rodadas e 15 minutos. Pelo menos uma comparação que separe as explicações.` },
    { role: 'user', content: JSON.stringify({ sintoma, explicacoes: entre.slice(0, 4), testes: benches, sinais: SINAIS, jaTentados: tentados.slice(0, 5) }).slice(0, 4000) }
  ];
}

/**
 * Fábrica: deps { pensar(messages, { esquema, inteiro }) → JSON em texto (IA grátis), benches: string[] }. projetar(ctx) aceita ctx.benches (os testes
 * desta máquina, que o Cortex conhece); sem eles, vale a lista da fábrica.
 */
function createTestComposer({ pensar, benches = [] } = {}) {
  async function projetar(ctx = {}) {
    if (typeof pensar !== 'function') return { ok: false, erros: ['sem IA'] };
    const aqui = Array.isArray(ctx.benches) ? ctx.benches : benches;
    const t = await Promise.resolve().then(() => pensar(pedido({ ...ctx, benches: aqui }), { esquema: RESPOSTA, inteiro: true })).catch(() => '');
    const bruto = Json.ler(t, { inteiro: true }); // um método cortado no meio nunca é executado
    return bruto ? validar(bruto, { benches: aqui }) : { ok: false, erros: ['a IA não devolveu um protocolo'] };
  }
  return { projetar, executar, validar: (p, opts = {}) => validar(p, { benches: Array.isArray(opts.benches) ? opts.benches : benches }), hash: hashDe };
}

module.exports = { LIMITES, RESPOSTA, SINAIS, VERSAO, canonico, comparar, createTestComposer, executar, hashDe, pedido, validar };
