/*
 * O modo de energia do Windows durante o jogo (v0.11.20, item 62): sobe para "Melhor desempenho" e volta sozinho no fim.
 * Só na tomada, com o plano Equilibrado (o único em que o modo existe) e com a economia de energia desligada: ligá-la é
 * uma escolha da pessoa, e o Nexo não passa por cima. Quem troca e devolve é o coletor (sensor-host/ModoDeEnergia.cs).
 */
const MELHOR_DESEMPENHO = 'ded574b5-45a0-4f42-8737-46345c09c238';

/** O modo que menos esquenta ("Melhor eficiência"), nas horas de silêncio (electron/perf/silencio.cjs). */
const MELHOR_EFICIENCIA = '961cc777-2547-4f9d-8174-7d86181b8a7a';

/** null: pode trocar. Senão, por que o modo fica como está. */
function porqueNao(energia, alvo = MELHOR_DESEMPENHO) {
  if (!energia?.modo) return 'sem-leitura';
  if (!energia.tomada) return 'bateria';
  if (energia.economia) return 'economia';
  if (!energia.equilibrado) return 'plano';
  return energia.modo === alvo ? 'ja' : null;
}

module.exports = { MELHOR_DESEMPENHO, MELHOR_EFICIENCIA, porqueNao };
