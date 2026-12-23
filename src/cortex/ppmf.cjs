/*
 * Cortex · de onde vem o que ele sabe (v0.11.20, fatia 20.3). Puro: sem disco nem relógio.
 *
 * Cada lembrança tem uma origem, e quem diz qual é o app, pelo tipo do registro e por quem o gravou. O texto nunca
 * decide a própria origem: uma página da internet que se diz "medido neste PC" continua sendo da internet.
 *
 *   o PC mediu (OS_KERNEL) e um teste provou (EMPIRICAL_TEST)  >  a pessoa confirmou  >  o uso da pessoa  >
 *   a IA deduziu  >  a internet disse
 *
 *  - Não amplificar: o que é tirado de outras lembranças vale, no máximo, o que vale a mais fraca delas.
 *  - Corroborar: uma ideia fraca só ganha força com outra fonte, independente e deste PC. A mesma fonte repetida é uma só.
 *  - Portão de risco: ajuste arriscado nunca parte só da IA ou da internet.
 *  - Prazo: dedução e dica da internet vencem; medição velha continua contando o passado, mas não autoriza nada.
 *  - Recibo: uma árvore de Merkle das fontes. Mostra que uma lembrança usou mesmo aquela conclusão (e por isso cai
 *    junto quando ela é corrigida) e que nenhuma fonte mudou depois.
 */
'use strict';

const { blake3 } = require('@noble/hashes/blake3');

const DIA = 86400000;
/** forca: quanto manda. vale: por quanto tempo serve de autorização (null = sempre). */
const CLASSES = Object.freeze({
  EMPIRICAL_TEST: { forca: 5, vale: 90 * DIA },
  OS_KERNEL: { forca: 5, vale: 60 * DIA },
  USER_CONFIRMED: { forca: 4, vale: 365 * DIA },
  USER_HISTORY: { forca: 3, vale: 180 * DIA },
  LLM_INFERENCE: { forca: 2, vale: 60 * DIA },
  EXTERNAL_WEB: { forca: 1, vale: 30 * DIA }
});
const DEDUZIDA = 'LLM_INFERENCE';
const forca = (classe) => (Object.hasOwn(CLASSES, classe) ? CLASSES[classe].forca : 0);

// ---------- a origem de um registro ----------

const POR_TIPO = {
  conclusao: (d) => {
    const v = d.verdict || {};
    if (v.status === 'apoiada' || v.refuted?.length) return 'EMPIRICAL_TEST';
    return d.via === 'ia' ? DEDUZIDA : 'OS_KERNEL';
  },
  relacao: (d) => {
    if (d.kind === 'sugestao') return DEDUZIDA;
    return String(d.kind).startsWith('experimento') ? 'EMPIRICAL_TEST' : 'OS_KERNEL';
  },
  pensamento: (d) => (d.step?.via === 'ia' || d.step?.type === 'coordenador' ? DEDUZIDA : 'OS_KERNEL'),
  lembranca: (d) => (d.tipo === 'consolidado' ? 'OS_KERNEL' : DEDUZIDA), // consolidado: contas do app sobre os minutos
  reflexao: (d) => (d.via === 'local' ? 'OS_KERNEL' : DEDUZIDA),
  colateral: (d) => (d.resposta ? 'USER_CONFIRMED' : 'EMPIRICAL_TEST'),
  pedido: (d) => (d.status === 'aprovado' || d.status === 'negado' ? 'USER_CONFIRMED' : DEDUZIDA),
  ajuste: () => 'USER_CONFIRMED',
  descoberta: () => 'EXTERNAL_WEB',
  investigacao: () => 'OS_KERNEL'
};
for (const kind of ['experimento', 'prova', 'trecho', 'laboratorio', 'rodada', 'proposta', 'receita', 'replay', 'retificacao', 'previsao']) POR_TIPO[kind] = () => 'EMPIRICAL_TEST';
const DO_USO = new Set(['sessao']);

/** registro: { kind, data } da memória; evento: true para as linhas de eventos (o que o PC viu acontecer). */
function classeDe({ kind, data } = {}, { evento = false } = {}) {
  if (evento) return DO_USO.has(kind) ? 'USER_HISTORY' : 'OS_KERNEL';
  const d = data && typeof data === 'object' ? data : {};
  if (d.proc && Object.hasOwn(CLASSES, d.proc.classe)) return d.proc.classe; // carimbado ao gravar
  return Object.hasOwn(POR_TIPO, kind) ? POR_TIPO[kind](d) : DEDUZIDA; // na dúvida, só um palpite
}

/** Não amplificar: a mais fraca entre quem escreveu e as fontes. */
const maisFraca = (classes) => classes.reduce((a, b) => (forca(b) < forca(a) ? b : a));
const derivar = (propria, fontes = []) => maisFraca([propria, ...fontes]);

// ---------- o que uma origem autoriza ----------

const valendo = (f, agora) => {
  const { vale } = CLASSES[f.classe] || { vale: 0 };
  return Number.isFinite(f.at) && f.at <= agora + 5 * 60000 && agora - f.at <= vale;
};
const independentes = (fontes) => [...new Map(fontes.map((f) => [f.raiz, f])).values()];

/**
 * fontes: [{ classe, at, raiz }] (raiz: de onde veio de verdade; duas com a mesma raiz contam uma vez).
 * risco: 'baixo' | 'moderado' | 'alto'. -> { pode, porque: null | 'sem-fonte' | 'vencida' | 'so-palpite' }
 */
function autoriza({ risco = 'alto', fontes = [], agora }) {
  const conhecidas = fontes.filter((f) => forca(f?.classe) > 0);
  if (!conhecidas.length) return { pode: false, porque: 'sem-fonte' };
  const vivas = independentes(conhecidas.filter((f) => valendo(f, agora)));
  if (!vivas.length) return { pode: false, porque: 'vencida' };
  if (risco === 'baixo') return { pode: true, porque: null }; // testado e devolvido: é o teste que dá a prova
  const forte = Math.max(...vivas.map((f) => forca(f.classe)));
  const corroborada = vivas.length > 1 && forte >= CLASSES.USER_HISTORY.forca;
  const pode = forte >= CLASSES.USER_CONFIRMED.forca || (risco === 'moderado' && corroborada);
  return { pode, porque: pode ? null : 'so-palpite' };
}

// ---------- o recibo das fontes ----------

const texto = new TextEncoder();
const hash = (s) => Buffer.from(blake3(texto.encode(s))).toString('hex');
/** JSON com as chaves em ordem: a mesma linha da memória dá sempre a mesma folha. */
function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort((a, b) => (a < b ? -1 : 1)).filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
// 0 na frente da folha e 1 na frente do galho: um galho nunca passa por folha.
const folha = (fonte, linha) => hash(`0${fonte}${canonico({ at: linha.at, kind: linha.kind, data: linha.data })}`);
const galho = (a, b) => hash(`1${a}${b}`);
function subir(nivel) {
  const cima = [];
  for (let i = 0; i < nivel.length; i += 2) cima.push(i + 1 < nivel.length ? galho(nivel[i], nivel[i + 1]) : nivel[i]);
  return cima;
}
function raizDe(folhas) {
  let nivel = folhas;
  while (nivel.length > 1) nivel = subir(nivel);
  return nivel[0] || null;
}
/** O recibo de uma fonte: a folha dela e os vizinhos até a raiz. */
function recibo(folhas, i) {
  const caminho = [];
  let nivel = folhas;
  for (let k = i; nivel.length > 1; k = Math.floor(k / 2)) {
    const vizinho = k % 2 ? k - 1 : k + 1;
    if (vizinho < nivel.length) caminho.push([k % 2 ? 'e' : 'd', nivel[vizinho]]);
    nivel = subir(nivel);
  }
  return { folha: folhas[i], caminho, raiz: raizDe(folhas) };
}
const confereRecibo = (r) => r.caminho.reduce((h, [lado, v]) => (lado === 'e' ? galho(v, h) : galho(h, v)), r.folha) === r.raiz;

module.exports = { CLASSES, autoriza, classeDe, confereRecibo, derivar, folha, forca, hash, raizDe, recibo, valendo };
