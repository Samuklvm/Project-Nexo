/*
 * Trabalho de medição do laboratório no Linux (aperto, v0.11.21, item 18): usa mais memória do que o grupo dele pode ter,
 * então uma parte vai para a memória comprimida e volta quando é tocada. Mede quantas idas à memória cabem num tempo.
 * Roda num processo só dele, que electron/linux/aperto.cjs põe num grupo com teto: o resto do PC não aperta.
 *
 *   recebe { ms, total }, depois de já estar no grupo → devolve { porMs, toques }
 */
'use strict';

const PAGINA = 4096;
const QUENTE = 0.2; // um quinto dos dados recebe 80% das visitas, como num jogo ou navegador
const PARTE_QUENTE = 0.8;
const EM_FILA = 0.3; // o resto das visitas lê 8 páginas seguidas
const FILA = 8;
const LOTE = 64;

function sorteio(semente) {
  let x = semente;
  return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; };
}

/** Páginas que comprimem perto de 3 para 1, o comum em programas: um pedaço sorteado e o resto repetido. */
function encher(dados, acaso) {
  for (let p = 0; p < dados.length; p += PAGINA) {
    for (let i = 0; i < PAGINA / 4; i += 1) dados[p + i] = Math.floor(acaso() * 256);
    dados.fill(p / PAGINA % 251, p + PAGINA / 4, p + PAGINA);
  }
}

function medir({ ms, total }) {
  const dados = Buffer.allocUnsafeSlow(total);
  const acaso = sorteio(12345);
  encher(dados, acaso);
  const paginas = total / PAGINA;
  const quentes = Math.floor(paginas * QUENTE);
  const pagina = () => (acaso() < PARTE_QUENTE ? Math.floor(acaso() * quentes) : quentes + Math.floor(acaso() * (paginas - quentes)));
  const visitar = () => {
    const uma = pagina();
    const quantas = acaso() < EM_FILA ? FILA : 1;
    for (let k = 0; k < quantas; k += 1) dados[((uma + k) % paginas) * PAGINA + 64] ^= 1;
    return quantas;
  };
  // A primeira volta só assenta quem fica e quem sai; ela não conta.
  const assentar = performance.now() + ms / 2;
  while (performance.now() < assentar) visitar();
  let toques = 0;
  const comeco = performance.now();
  while (performance.now() < comeco + ms) for (let i = 0; i < LOTE; i += 1) toques += visitar();
  return { porMs: toques / (performance.now() - comeco), toques };
}

const porta = process.parentPort;
porta.once('message', ({ data }) => { porta.postMessage(medir(data)); });
