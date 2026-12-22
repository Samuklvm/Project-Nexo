/*
 * Tradução contínua (0.11.19). A cota grátis do robô de tradução é diária e uma versão pode ter mais texto novo do que
 * cabe num dia. O dono do projeto decidiu que a tradução não segura as releases: a chave que falta aparece em inglês ou
 * português, o app avisa quem usa o idioma (src/i18n-parcial.js) e o robô continua nos PRs seguintes.
 * O que NÃO afrouxa: órfã, ordem das chaves, tradução vazia ou com {placeholder} e tag diferentes, e o piso abaixo, que
 * pega arquivo de idioma apagado ou cortado por engano.
 */
const MINIMO = 0.4;

/** As chaves do pt-BR que este idioma já traduziu, na ordem do pt-BR: é o que o arquivo dele tem de ter. */
const esperadas = (fonte, destino) => Object.keys(fonte).filter((chave) => Object.hasOwn(destino, chave));

/** A parte do pt-BR (0 a 1) que o idioma tem, somando os namespaces. */
function cobertura(fontes, destinos) {
  let [total, prontas] = [0, 0];
  for (const [ns, fonte] of Object.entries(fontes)) {
    total += Object.keys(fonte).length;
    prontas += esperadas(fonte, destinos[ns] || {}).length;
  }
  return total ? prontas / total : 0;
}

module.exports = { MINIMO, esperadas, cobertura };
