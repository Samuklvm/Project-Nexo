/*
 * Cortex · o manifesto da memória (v0.11.19, fatia 19.2, camadas 0 e 1): o índice que cabe numa conversa com a IA. A
 * memória inteira tem anos de minutos; o manifesto tem umas 90 linhas, e cada uma começa com um ponteiro:
 *
 *   [e:812]          um evento (travada, sessão, surpresa, mudança no PC)
 *   [r:93]           um registro (investigação, conclusão, lembrança)
 *   [m:2026-12-20]   os minutos daquele dia
 *
 * Nada se perde: eventos, registros e minutos só são acrescentados, então o ponteiro abre sempre o original inteiro
 * (rlm-repl.cjs). O que não coube é contado no fim de cada parte, com o jeito de achar.
 */
'use strict';

const Lembrancas = require('../lembrancas.js');
const { linhaDaSessao } = require('../curiosidades.cjs');
const { DAY, finite } = require('../ciclos/comum.cjs');

const MAX_CHARS = 10000; // ~3.000 tokens
const dois = (n) => String(n).padStart(2, '0');
const dia = (t) => { const d = new Date(t); return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`; };
const quando = (t) => { const d = new Date(t); return `${dia(t)} ${dois(d.getHours())}:${dois(d.getMinutes())}`; };
const curto = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const um = (v) => Math.round(v * 10) / 10;

/** A hora que a IA escreveu, no fuso do PC: "2026-12-20", "2026-12-20 21:14" ou "2026-12-20 21:14:30" -> ms, ou null. */
function lerQuando(texto) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?$/.exec(String(texto || '').trim());
  if (!m) return null;
  const [ano, mes, d, h, min, s] = m.slice(1).map((v) => Number(v || 0));
  const t = new Date(ano, mes - 1, d, h, min, s);
  return t.getMonth() === mes - 1 && t.getDate() === d ? t.getTime() : null;
}

/** "e:812" -> { tipo: 'evento', id }; "m:2026-12-20" -> { tipo: 'dia', de, ate }; o resto -> null. */
function lerPonteiro(ref) {
  const texto = String(ref || '').replace(/[[\]\s]/g, '');
  const id = /^([er]):(\d{1,15})$/.exec(texto);
  if (id) return { tipo: id[1] === 'e' ? 'evento' : 'registro', id: Number(id[2]) };
  const de = texto.startsWith('m:') ? lerQuando(texto.slice(2)) : null;
  if (de === null) return null;
  const fim = new Date(de);
  fim.setDate(fim.getDate() + 1); // o dia da troca de horário tem 23 ou 25 horas
  return { tipo: 'dia', de, ate: fim.getTime() - 1 };
}

const MEDIDAS = [['cpu', 'processador', '%'], ['mem', 'memória', '%'], ['cpuTemp', 'temperatura do processador', ' °C']];
/** As linhas dos dias: a média de cada medida, do resumo por hora (barato mesmo com anos de memória). */
function dias(memory, agora, quantos) {
  const inicio = new Date(agora);
  inicio.setHours(0, 0, 0, 0);
  inicio.setDate(inicio.getDate() - quantos + 1);
  const porDia = new Map();
  for (const b of memory.minuteBuckets({ from: inicio.getTime(), to: agora, bucketMs: 3600000 })) {
    const chave = dia(b.t);
    if (!porDia.has(chave)) porDia.set(chave, { n: {}, s: {} });
    const d = porDia.get(chave);
    for (const [c] of MEDIDAS) { d.n[c] = (d.n[c] || 0) + (b.n[c] || 0); d.s[c] = (d.s[c] || 0) + (b.s[c] || 0); }
  }
  return [...porDia].reverse().map(([chave, d]) => {
    const medias = MEDIDAS.filter(([c]) => d.n[c] > 0).map(([c, nome, un]) => `${nome} ${um(d.s[c] / d.n[c])}${un}`);
    return `[m:${chave}] ${Math.max(...MEDIDAS.map(([c]) => d.n[c] || 0))} min ligados; em média: ${medias.join(', ')}`;
  });
}

const sinais = (d) => (Array.isArray(d.sinais) ? d.sinais.map((s) => s?.id).filter(Boolean) : []);
/** Os eventos que valem uma linha: [tipo, título, a linha]. */
const EVENTOS = Object.freeze([
  ['incidente', 'Travadas guardadas pela Caixa-Preta', (e) => `${e.data.motivo || 'travada'}${e.data.jogo ? ' em jogo' : ''}, sinais: ${sinais(e.data).join(', ') || 'nenhum'}`],
  ['sessao', 'Sessões', (e) => (finite(e.data?.from) && finite(e.data?.to) ? linhaDaSessao(e).replace(/^\S+ /, '') : curto(e.data?.game, 60) || 'sessão')],
  ['surpresa', 'Saiu do costume', (e) => (Array.isArray(e.data.medidas) ? e.data.medidas : []).slice(0, 3).map((m) => `${m.campo} de ${m.antes} para ${m.agora}`).join(', ')],
  ['lentidao', 'Lentidões', (e) => `${curto(e.data.kind, 20)} ${finite(e.data.value) ? um(e.data.value) : ''} com ${curto(e.data.culprit, 60) || 'programa desconhecido'}`],
  ['whea', 'Erros de hardware avisados pelo Windows (WHEA)', (e) => `evento ${e.data.id ?? '?'}`],
  ['diario', 'O que mudou no PC', (e) => `${curto(e.data.title, 90)} (${curto(e.data.status, 20)})`],
  ['driver', 'Drivers trocados pelo Nexo', (e) => curto(e.data.versao, 40) || 'driver']
]);
const TEXTOS = Object.freeze([['conclusao', 'Conclusões'], ['receita', 'Provado neste PC'], ['replay', 'Erros de previsão'], ['reflexao', 'Reflexões'], ['lembranca', 'Lembranças']]);

function partes({ memory, agora, investigacoes, imunidade }) {
  const out = [];
  // O que já está avisado sobre as peças e o Windows: sem ponteiro, porque é a leitura de agora, não uma lembrança.
  if (imunidade.length) out.push({ titulo: 'Avisos da Imunidade agora', total: imunidade.length, linhas: imunidade.map((texto) => `- ${curto(texto, 220)}`) });
  if (investigacoes.length) out.push({ titulo: 'Investigações', total: investigacoes.length, linhas: investigacoes.map((i) => `[r:${i.inv}] ${quando(i.at)} ${curto(i.sintoma, 80)}: ${curto(i.status, 20)}`) });
  for (const [kind, titulo, linha] of EVENTOS) {
    const total = memory.countEvents(kind);
    if (total) out.push({ titulo, kind, total, linhas: memory.events({ kind, limit: 20, order: 'desc' }).map((e) => `[e:${e.id}] ${quando(e.at)} ${linha({ ...e, data: e.data || {} })}`) });
  }
  for (const [kind, titulo] of TEXTOS) {
    const linhas = memory.list(kind, { limit: 20 }).reverse().map((r) => [r, curto(Lembrancas.textoDe(kind, r.data), 180)]).filter(([, texto]) => texto).map(([r, texto]) => `[r:${r.id}] ${dia(r.at)} ${texto}`);
    if (linhas.length) out.push({ titulo, kind, total: linhas.length < 20 ? linhas.length : null, linhas });
  }
  const semana = dias(memory, agora, 14);
  if (semana.length) out.push({ titulo: 'Os últimos dias', total: semana.length, linhas: semana });
  return out;
}

/**
 * As linhas entram em rodadas (a mais nova de cada parte, depois a segunda…): com pouco espaço, toda parte aparece.
 * investigacoes: [{ inv, at, sintoma, status }], já com o rótulo da pessoa. imunidade: os avisos e a vida dos SSDs, em
 * frases prontas (resumoImunidade, electron/ipc/imunidade.cjs).
 */
function montar({ memory, agora = Date.now(), investigacoes = [], imunidade = [], maxChars = MAX_CHARS } = {}) {
  const todas = partes({ memory, agora, investigacoes, imunidade });
  const cabeca = `Agora são ${quando(agora)}. Índice da memória deste PC; cada linha abre pelo ponteiro.`;
  if (!todas.length) return `${cabeca}\nA memória ainda está vazia.`;
  let sobra = maxChars - cabeca.length - todas.reduce((n, p) => n + p.titulo.length + 60, 0);
  const cabem = todas.map(() => 0);
  for (let volta = 0; volta < 20 && sobra > 0; volta += 1) {
    for (const [i, p] of todas.entries()) {
      const linha = p.linhas[volta];
      if (!linha || linha.length + 1 > sobra) continue;
      if (cabem[i] !== volta) continue; // uma linha longa ficou de fora: a parte para ali, sem buraco no meio
      cabem[i] += 1;
      sobra -= linha.length + 1;
    }
  }
  const texto = todas.map((p, i) => {
    const fora = p.total === null ? 'há mais antigas' : p.total > cabem[i] ? `mais ${p.total - cabem[i]}` : '';
    const dica = fora ? ` (${fora}${p.kind ? `: grep_logs com tipo ${p.kind}` : ''})` : '';
    return `${p.titulo}${dica}:\n${p.linhas.slice(0, cabem[i]).join('\n')}`;
  });
  return [cabeca, ...texto].join('\n').replace(/\n{2,}/g, '\n');
}

module.exports = { DAY, MAX_CHARS, dia, lerPonteiro, lerQuando, montar, quando };
