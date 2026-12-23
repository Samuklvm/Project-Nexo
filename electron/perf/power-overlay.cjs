/*
 * O modo de energia do Windows durante o jogo (v0.11.20, item 62): sobe para "Melhor desempenho" e volta sozinho no fim.
 * Só na tomada, com o plano Equilibrado (o único em que o modo existe) e com a economia de energia desligada: ligá-la é
 * uma escolha da pessoa, e o Nexo não passa por cima. Quem troca e devolve é o coletor (sensor-host/ModoDeEnergia.cs).
 */
const MELHOR_DESEMPENHO = 'ded574b5-45a0-4f42-8737-46345c09c238';

/** null: pode subir. Senão, por que o modo fica como está. */
function porqueNao(energia) {
  if (!energia?.modo) return 'sem-leitura';
  if (!energia.tomada) return 'bateria';
  if (energia.economia) return 'economia';
  if (!energia.equilibrado) return 'plano';
  return energia.modo === MELHOR_DESEMPENHO ? 'ja' : null;
}

module.exports = { MELHOR_DESEMPENHO, porqueNao };
