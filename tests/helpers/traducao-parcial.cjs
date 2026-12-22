/*
 * Tradução parcial liberada (0.11.18). O normal é paridade total: chave sem tradução num dos 10 idiomas reprova. O dono
 * do projeto liberou a 0.11.18 sair com partes por traduzir, desde que o app avise (src/i18n-parcial.js). A folga vale
 * só até essa versão: quando o package.json passar dela, os testes voltam a exigir tudo sozinhos.
 * O que NÃO afrouxa: órfã, ordem das chaves, tradução vazia ou com {placeholder} e tag diferentes.
 */
const ATE = '0.11.18';

const numeros = (versao) => String(versao).split('-')[0].split('.').map(Number);
function parcial(versao = require('../../package.json').version) {
  const [a, b] = [numeros(versao), numeros(ATE)];
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] < b[i];
  return true;
}
/** As chaves do pt-BR que este idioma tem de ter: todas ou, na folga, só as que ele já traduziu (na mesma ordem). */
const esperadas = (fonte, destino) => Object.keys(fonte).filter((chave) => !parcial() || Object.hasOwn(destino, chave));

module.exports = { ATE, parcial, esperadas };
