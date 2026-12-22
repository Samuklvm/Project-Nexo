/*
 * Cortex · a memória crua em páginas (v0.11.19, fatia 19.3, item 27): as leituras por minuto e os eventos como estão
 * guardados, para o servidor interno de telemetria. Só leitura.
 *
 * O cursor é a hora da última linha entregue (nos eventos, hora e número): uma página nova nunca repete nem pula linha,
 * mesmo com o PC gravando no meio. A página fecha por quantidade ou por bytes, o que vier antes.
 */
'use strict';

const { CAMPOS } = require('./rlm-repl.cjs');
const { DAY, finite } = require('../ciclos/comum.cjs');

const TETO_BYTES = 5 * 1024 * 1024; // o teto do roteiro para uma página
const PADRAO_BYTES = 256 * 1024;
const LINHAS_MAX = 20000;
const TIPO = /^[a-z][a-z-]{0,39}$/;
const CURSOR = /^(\d{1,16})(?:\.(\d{1,16}))?$/;

const limitar = (v, min, max, padrao) => (finite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : padrao);

/** As linhas que cabem em `bytes`: sempre pelo menos uma, para a leitura nunca ficar parada no mesmo lugar. */
function encher(linhas, bytes) {
  const dentro = [];
  let soma = 2;
  for (const linha of linhas) {
    const peso = Buffer.byteLength(JSON.stringify(linha)) + 1;
    if (dentro.length && soma + peso > bytes) break;
    dentro.push(linha);
    soma += peso;
  }
  return dentro;
}

/**
 * o: 'minutos' | 'eventos'. -> { linhas, proximo, bytes } ou { erro }. proximo: o cursor da página seguinte, ou null.
 */
function pagina({ memory, agora = Date.now() }, { o = 'minutos', de, ate, campos, tipo, cursor, linhas = 2000, bytes = PADRAO_BYTES } = {}) {
  const inicio = finite(de) ? de : agora - DAY;
  const fim = finite(ate) ? ate : agora;
  if (inicio > fim) return { erro: 'O começo do período vem depois do fim.' };
  const lido = cursor ? CURSOR.exec(String(cursor)) : null;
  if (cursor && !lido) return { erro: 'Cursor inválido: use o "proximo" da página anterior.' };
  const n = limitar(linhas, 1, LINHAS_MAX, 2000);
  const teto = limitar(bytes, 256, TETO_BYTES, PADRAO_BYTES);
  const depoisDe = lido ? Number(lido[1]) : null;

  let candidatas;
  let marca;
  if (o === 'eventos') {
    if (tipo && !TIPO.test(tipo)) return { erro: 'Tipo inválido.' };
    const ultimoId = lido ? Number(lido[2] || 0) : 0;
    // Vários eventos podem cair no mesmo instante: relê esse instante e tira os já entregues.
    const vistos = depoisDe === null ? 0 : memory.events({ kind: tipo, from: depoisDe, to: depoisDe, limit: 5000 }).filter((e) => e.id <= ultimoId).length;
    candidatas = memory.events({ kind: tipo, from: depoisDe ?? inicio, to: fim, limit: n + 1 + vistos }).filter((e) => depoisDe === null || e.at > depoisDe || e.id > ultimoId);
    marca = (e) => `${e.at}.${e.id}`;
  } else if (o === 'minutos') {
    const quais = (Array.isArray(campos) && campos.length ? campos : CAMPOS).filter((c) => CAMPOS.includes(c));
    if (!quais.length) return { erro: `Campo desconhecido. Os que existem: ${CAMPOS.join(', ')}.` };
    candidatas = memory.minutes({ from: depoisDe === null ? inicio : depoisDe + 1, to: fim, limit: n + 1 })
      .map((r) => ({ t: r.t, ...Object.fromEntries(quais.map((c) => [c, finite(r[c]) ? r[c] : null])) })); // sem leitura é null, nunca 0
    marca = (r) => String(r.t);
  } else return { erro: 'Só há minutos e eventos.' };

  const dentro = encher(candidatas.slice(0, n), teto);
  return { linhas: dentro, proximo: dentro.length < candidatas.length ? marca(dentro.at(-1)) : null, bytes: Buffer.byteLength(JSON.stringify(dentro)) };
}

module.exports = { TETO_BYTES, pagina };
