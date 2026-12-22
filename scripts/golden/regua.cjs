/*
 * A régua do golden-replay.cjs: nota contra o gabarito e a comparação caso a caso. Nenhuma IA julga outra aqui. Puro.
 *
 *  - notaDe(caso, saida)  1 certo, 0,5 a causa certa veio, mas não em primeiro, 0 errado
 *  - comparar(a, b)       só os casos que os dois braços responderam; o empate técnico é dito com todas as letras
 */
'use strict';

const { simples } = require('../../src/cortex/enxame/verificadores.cjs');

const casa = (expr, texto) => new RegExp(expr).test(texto);

/** saida: { causas: [ids] } ou { texto } ('' = não havia nada a dizer). */
function notaDe(caso, saida) {
  if (caso.tipo === 'causa') {
    if (!caso.aceita.length) return saida.causas.length ? 0 : 1;
    if (saida.causas.some((id) => caso.derrubadas.includes(id))) return 0;
    if (caso.aceita.includes(saida.causas[0])) return 1;
    return saida.causas.some((id) => caso.aceita.includes(id)) ? 0.5 : 0;
  }
  const texto = simples(saida.texto);
  if (caso.nada) return texto ? 0 : 1;
  const certo = caso.cita.every((e) => casa(e, texto)) && !(caso.erra || []).some((e) => casa(e, texto));
  return certo ? 1 : 0;
}

const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** A chance de uma diferença assim só por sorte (teste do sinal, dos dois lados). */
function chanceDoAcaso(vitorias, derrotas) {
  const n = vitorias + derrotas;
  let termo = 0.5 ** n;
  let soma = 0;
  for (let k = 0; k <= Math.min(vitorias, derrotas); k += 1) { soma += termo; termo *= (n - k) / (k + 1); }
  return Math.min(1, 2 * soma);
}

/** a e b: Map de id do caso -> nota. -> { casos, vitorias, derrotas, diferenca, acaso, veredito } */
function comparar(a, b) {
  const ids = [...a.keys()].filter((id) => b.has(id));
  const vitorias = ids.filter((id) => a.get(id) > b.get(id)).length;
  const derrotas = ids.filter((id) => a.get(id) < b.get(id)).length;
  const acaso = chanceDoAcaso(vitorias, derrotas);
  const melhor = vitorias > derrotas ? 'melhor' : 'pior';
  return { casos: ids.length, vitorias, derrotas, diferenca: media(ids.map((id) => a.get(id) - b.get(id))), acaso, veredito: acaso < 0.05 ? melhor : 'empate técnico' };
}

module.exports = { chanceDoAcaso, comparar, media, notaDe };
