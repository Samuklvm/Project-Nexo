/*
 * Espaço profundo atrás da constelação, desenhado como uma foto de céu de longa exposição:
 *  - fundo preto;
 *  - nebulosa com textura (turquesa de um lado, violeta e magenta do outro, com um núcleo quente), cortada por
 *    faixas escuras de poeira;
 *  - campo de estrelas com distribuição de brilho realista: milhares de pontos fracos, centenas pequenas, algumas
 *    com halo e poucas brilhantes com raios finos que se apagam nas pontas; mais densas ao longo da faixa da galáxia;
 *  - galáxias distantes (pequenas elipses), um gigante gasoso com faixas e anel, um planeta pequeno com atmosfera,
 *    cometas e um buraco negro com disco de acreção e o arco de luz curvada por cima.
 *
 * Desenhado UMA vez num <svg> próprio, atrás do da constelação (o que se mexe fica no da frente; assim o fundo, que
 * tem filtros de textura, não é redesenhado a cada quadro). Mesmo viewBox da constelação, para os astros ficarem
 * longe das estrelas e dos nomes. No modo Leve, sem as texturas (só degradês e estrelas).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory([require('./space/estrelas.js'), require('./space/astros.js')]);
  else root.NexoSpace = factory(['estrelas', 'astros'].map((nome) => root.NexoPartes[`space/${nome}`]));
})(typeof self !== 'undefined' ? self : this, function (partes) {
  const ctx = {};
  partes.forEach((instalar) => instalar(ctx)); // estrelas, astros
  const { LAYOUTS, VIDEO, mount, mountPage, playPage, rng, svg } = ctx;

  return { svg, mount, mountPage, playPage, LAYOUTS, VIDEO, rng };
});
