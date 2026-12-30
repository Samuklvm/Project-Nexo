/*
 * O driver novo só vale depois de reiniciar? (v0.11.21, item 61). Na hora da instalação não dá para saber se ele funciona, então o
 * Nexo anota as peças e confere na primeira vez que abre depois do reinício. Peça que o Windows não conseguiu ligar (o evento 411
 * do Plug and Play é essa mesma falha) vira um aviso com o nome dela: a volta ao driver anterior está no cartão.
 *
 * createDepois({ ler, gravar, pnp, ligadoDesde, avisar, now })
 *   .anotar({ id, pecas }) → instalou e pediu para reiniciar (sem peças: só espera)
 *   .esperando() → os ids que ainda esperam o reinício            .conferir() → as peças com problema, já avisadas
 *   ligadoDesde(): quando este PC ligou, em ms
 */
'use strict';
const PRAZO = 14 * 24 * 3600 * 1000; // instalou e não reiniciou em duas semanas: outra coisa já mudou no PC
const NAO_E_DEFEITO = new Set([14, 22, 24, 45]); // pede para reiniciar, desligada pela pessoa, ausente

function createDepois({ ler, gravar, pnp, ligadoDesde, avisar, now = () => Date.now() }) {
  const anotados = () => { const lido = ler(); return Array.isArray(lido) ? lido.filter((a) => a && Array.isArray(a.pecas) && now() - a.at < PRAZO) : []; };

  function anotar({ id, pecas }) {
    gravar([...anotados().filter((a) => a.id !== id), { id, pecas, at: now() }]);
  }
  const esperando = () => anotados().filter((a) => a.at >= ligadoDesde()).map((a) => a.id);
  async function conferir() {
    const todos = anotados();
    const prontos = todos.filter((a) => a.at < ligadoDesde());
    if (!prontos.length) return [];
    const lista = await pnp.ler();
    if (!lista) return []; // sem leitura agora: fica para a próxima vez
    gravar(todos.filter((a) => !prontos.includes(a)));
    const ruins = prontos.flatMap(({ id, pecas }) => pecas.filter((nome) => lista.some((a) => a.nome === nome && a.problema > 0 && !NAO_E_DEFEITO.has(a.problema))).map((nome) => ({ id, nome })));
    for (const ruim of ruins) avisar(ruim);
    return ruins;
  }
  return { anotar, conferir, esperando };
}

module.exports = { createDepois };
