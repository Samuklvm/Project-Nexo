/*
 * Erros no idioma da pessoa, registro em português. A mensagem de um erro nasce no idioma da tela, e o registro agrupa
 * os erros pelo texto: sem isto, o mesmo erro viraria dez grupos diferentes no painel. Aqui a frase pronta volta para o
 * português procurando o texto dela nas tabelas do idioma ativo (frases com {valor} voltam com os valores no lugar).
 * O que não é texto do app (erro do sistema, do Node, de uma biblioteca) passa como veio.
 */
'use strict';

const NexoI18n = require('../src/i18n.js');

const indices = new Map(); // idioma -> { exatas: Map(texto -> chave), modelos: [{ key, pedaco, nomes, re }] }
const escapar = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LACUNA = /\{(\w+)\}/;

function modelo(key, texto) {
  const partes = texto.split(/\{\w+\}/);
  const pedaco = partes.reduce((maior, parte) => (parte.length > maior.length ? parte : maior), '');
  if (pedaco.trim().length < 3) return null; // só pontuação entre os valores: casaria com qualquer coisa
  return { key, pedaco, nomes: [...texto.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), re: new RegExp(`^${partes.map(escapar).join('([\\s\\S]*?)')}$`) };
}

function indiceDe(idioma) {
  if (indices.has(idioma)) return indices.get(idioma);
  const exatas = new Map();
  const modelos = [];
  for (const [key, texto] of Object.entries(NexoI18n.MESSAGES[idioma] || {})) {
    if (typeof texto !== 'string' || !texto) continue;
    if (!LACUNA.test(texto)) { if (!exatas.has(texto)) exatas.set(texto, key); continue; }
    const m = modelo(key, texto);
    if (m) modelos.push(m);
  }
  modelos.sort((a, b) => b.pedaco.length - a.pedaco.length); // a frase mais específica primeiro
  const indice = { exatas, modelos };
  indices.set(idioma, indice);
  return indice;
}

function traduzirTrecho(trecho, { exatas, modelos }, pt) {
  const key = exatas.get(trecho);
  if (key && typeof pt[key] === 'string') return pt[key];
  for (const m of modelos) {
    if (!trecho.includes(m.pedaco) || typeof pt[m.key] !== 'string') continue;
    const achou = m.re.exec(trecho);
    if (!achou) continue;
    const valores = Object.fromEntries(m.nomes.map((nome, i) => [nome, achou[i + 1]]));
    return pt[m.key].replace(/\{(\w+)\}/g, (inteiro, nome) => valores[nome] ?? inteiro);
  }
  return null;
}

/** "Prefixo: frase no idioma da tela" -> o mesmo com a frase em português. Nunca lança. */
function emPortugues(mensagem, idioma = NexoI18n.locale) {
  const texto = String(mensagem);
  if (idioma === NexoI18n.DEFAULT) return texto;
  try {
    const indice = indiceDe(idioma);
    const pt = NexoI18n.MESSAGES[NexoI18n.DEFAULT] || {};
    let inicio = 0;
    for (let i = 0; i < 6 && inicio >= 0; i += 1) {
      const original = traduzirTrecho(texto.slice(inicio), indice, pt);
      if (original !== null) return texto.slice(0, inicio) + original;
      const proximo = texto.indexOf(': ', inicio);
      inicio = proximo < 0 ? -1 : proximo + 2;
    }
  } catch { /* o registro de erros nunca pode falhar por causa do idioma */ }
  return texto;
}

module.exports = { emPortugues };
