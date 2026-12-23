/*
 * A sonda se segura sozinha (v0.11.20, item 40): se olhar o PC custa mais que 0,5% do processador, ela olha menos vezes.
 * A mesma regra vive em três lugares, porque cada fonte mede o próprio gasto: aqui (Linux), sensor-host/Ritmo.cs (o
 * coletor) e o PowerShell de electron/probe.cjs. tests/quadro-na-tela.test.cjs confere que os números são os mesmos.
 *
 *   createRitmo() → { anotar(custo) → segundos até a próxima leitura, segundos() }
 */
'use strict';

const TETO = 0.5; // % do processador inteiro
const FOLGA = 0.2; // abaixo disto dá para voltar a olhar mais vezes
const PESO = 0.3; // da leitura nova na média: um pico sozinho não muda o ritmo
// No máximo 10 s: a Caixa-Preta entende 20 s de silêncio como "o PC congelou".
const PASSOS = Object.freeze([4, 6, 10]);

function createRitmo() {
  let media = 0;
  let passo = 0;
  return {
    segundos: () => PASSOS[passo],
    anotar(custo) {
      if (typeof custo !== 'number' || !Number.isFinite(custo) || custo < 0) return PASSOS[passo];
      media += PESO * (custo - media);
      if (media > TETO && passo < PASSOS.length - 1) { passo += 1; media = TETO / 2; } else if (media < FOLGA && passo > 0) { passo -= 1; media = TETO / 2; }
      return PASSOS[passo];
    }
  };
}

module.exports = { FOLGA, PASSOS, PESO, TETO, createRitmo };
