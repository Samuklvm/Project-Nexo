/*
 * Cortex · quanto esforço uma pergunta merece (v0.11.19, fatia 19.2, item 17). Puro. Quatro níveis:
 *
 *   baixo   1 pedido    uma IA responde
 *   medio   3 pedidos   três IAs respondem e os verificadores escolhem
 *   alto    6 pedidos   cinco respondem e uma sexta, de outra família, tenta derrubar a escolhida
 *   maximo  até 15      o mesmo com as quatro lentes (electron/ia/verify-adversarial.cjs) no lugar do conferente, uma
 *                       segunda rodada se der empate e o conselheiro pago (se ligado)
 *
 * O que sobe o nível: a pergunta decide o que o Laboratório vai testar; a surpresa foi grande; a temperatura mudou de
 * patamar (CUSUM); ou as previsões do próprio Cortex andam erradas (Brier). O que desce: pouca cota grátis. Uma pergunta
 * nunca leva mais que um décimo do que ainda cabe hoje, e na bateria o teto é o médio. No exame de uma travada
 * (rlm/investigador.cjs) o nível diz quantos passos ele pode dar.
 */
'use strict';

const { finite } = require('./ciclos/comum.cjs');

const NIVEIS = Object.freeze({
  baixo: Object.freeze({ nome: 'baixo', vozes: 1, conferentes: 0, rodadas: 1, conselheiro: false, pedidos: 1, passos: 4 }),
  medio: Object.freeze({ nome: 'medio', vozes: 3, conferentes: 0, rodadas: 1, conselheiro: false, pedidos: 3, passos: 5 }),
  alto: Object.freeze({ nome: 'alto', vozes: 5, conferentes: 1, rodadas: 1, conselheiro: false, pedidos: 6, passos: 6 }),
  maximo: Object.freeze({ nome: 'maximo', vozes: 5, conferentes: 4, rodadas: 2, conselheiro: true, pedidos: 15, passos: 8 })
});
const ORDEM = ['baixo', 'medio', 'alto', 'maximo'];
/** Só estas perguntas pagam por mais de uma voz. A nota de partida: uma causa errada custa horas de Laboratório. */
const PARTIDA = Object.freeze({ hipotese: 1, forense: 1, surpresa: 0, 'pos-jogo': 0 });
const PARTE_DA_FOLGA = 0.1;
/** Uma em cada quatro perguntas destas passa pelo conferente isolado mesmo no nível baixo ou médio (0.11.20). */
const AMOSTRA = new Set(['hipotese', 'surpresa', 'pos-jogo', 'investigacao', 'curiosidade']);
const BITS = Object.freeze({ grande: 3, enorme: 6 });
const BRIER_RUIM = 0.2;
const BRIER_MIN = 10; // com menos previsões que isso, a nota ainda não diz nada

/** nivel com um conferente a mais, se a pergunta foi sorteada (o sorteio é pela marca dela: a mesma dá sempre o mesmo). */
function comAmostra(nivel, { tipo, sorteio, folga }) {
  const pedidos = nivel.pedidos + 1;
  if (nivel.conferentes || !AMOSTRA.has(tipo) || sorteio % 4 !== 0 || !(folga?.ciclos * PARTE_DA_FOLGA >= pedidos)) return nivel;
  return { ...nivel, conferentes: 1, pedidos, porque: [...nivel.porque, 'amostra'] };
}

/** e: { tipo, bits, patamar, brier: { n, brier }, folga: { ciclos } | null, bateria } -> { ...nivel, porque: [motivos] } */
function nivelPara(e = {}) {
  if (!Object.hasOwn(PARTIDA, e.tipo)) return { ...NIVEIS.baixo, porque: [] };
  const porque = [];
  let pontos = PARTIDA[e.tipo];
  if (finite(e.bits) && e.bits >= BITS.grande) { pontos += e.bits >= BITS.enorme ? 2 : 1; porque.push('surpresa'); }
  if (e.patamar) { pontos += 1; porque.push('patamar'); }
  if (e.brier?.n >= BRIER_MIN && e.brier.brier > BRIER_RUIM) { pontos += 1; porque.push('errando'); }
  let i = Math.min(pontos, ORDEM.length - 1);
  if (e.bateria && i > 1) { i = 1; porque.push('bateria'); }
  const custo = (nome) => (e.tipo === 'forense' ? NIVEIS[nome].passos : NIVEIS[nome].pedidos);
  const cabe = (finite(e.folga?.ciclos) ? e.folga.ciclos : 0) * PARTE_DA_FOLGA; // sem saber a cota, uma voz só
  if (i > 0 && custo(ORDEM[i]) > cabe) {
    porque.push('cota');
    while (i > 0 && custo(ORDEM[i]) > cabe) i -= 1;
  }
  return { ...NIVEIS[ORDEM[i]], porque };
}

module.exports = { NIVEIS, ORDEM, comAmostra, nivelPara };
