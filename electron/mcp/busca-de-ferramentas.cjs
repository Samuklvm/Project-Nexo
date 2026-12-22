/*
 * RAG-MCP (v0.11.19, fatia 19.3, itens 31 e 32): escolher as poucas ferramentas que servem ao pedido, em vez de mandar o
 * catálogo inteiro à IA. A busca é por palavras (BM25), na hora e sem modelo nenhum.
 *
 * O k (quantas voltam) se adapta: uma ferramenta que ganha com folga volta sozinha; um pedido vago ou com vários assuntos
 * traz mais. Puro.
 */
'use strict';

const K_MAX = 6;
const PERTO = 0.45; // fração da melhor nota que ainda conta como "também serve"
const FOLGA = 2.2; // a melhor vale mais que isto vezes a segunda: não há dúvida
const VAZIAS = new Set('a o as os um uma de do da dos das em no na nos nas por para com sem e ou que se me meu minha the of to in on for and is my este esta esse essa isso qual quais como quando pc'.split(' '));

/** Palavras sem acento, sem as vazias e sem o plural simples: "temperaturas" acha "temperatura". */
function palavrasDe(texto) {
  return (String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter((p) => p.length > 1 && !VAZIAS.has(p)).map((p) => (p.length > 4 && p.endsWith('s') ? p.slice(0, -1) : p));
}

/** itens: [{ id, texto }]. -> [{ id, nota }] do melhor para o pior, só os que têm alguma palavra do pedido. */
function pontuar(pedido, itens) {
  const docs = itens.map((i) => ({ id: i.id, palavras: palavrasDe(i.texto) }));
  const media = docs.reduce((s, d) => s + d.palavras.length, 0) / (docs.length || 1) || 1;
  const termos = [...new Set(palavrasDe(pedido))];
  const combina = (p, termo) => p === termo || (termo.length > 4 && p.startsWith(termo.slice(0, -1))) || (p.length > 4 && termo.startsWith(p.slice(0, -1)));
  const notas = docs.map((d) => ({ id: d.id, nota: 0 }));
  for (const termo of termos) {
    const vezes = docs.map((d) => d.palavras.filter((p) => combina(p, termo)).length);
    const tem = vezes.filter(Boolean).length;
    if (!tem) continue;
    const raridade = Math.log(1 + (docs.length - tem + 0.5) / (tem + 0.5));
    docs.forEach((d, i) => { notas[i].nota += raridade * (vezes[i] * 2.2) / (vezes[i] + 1.2 * (0.25 + 0.75 * d.palavras.length / media)); });
  }
  return notas.filter((n) => n.nota > 0).sort((a, b) => b.nota - a.nota || a.id.localeCompare(b.id));
}

/** Quantas ferramentas devolver para estas notas (já em ordem). 0 quando nada combinou. */
function escolherK(notas) {
  if (!notas.length) return 0;
  const melhor = notas[0].nota;
  if (notas.length === 1 || melhor >= notas[1].nota * FOLGA) return 1;
  return Math.min(K_MAX, notas.filter((n) => n.nota >= melhor * PERTO).length);
}

module.exports = { K_MAX, escolherK, palavrasDe, pontuar };
