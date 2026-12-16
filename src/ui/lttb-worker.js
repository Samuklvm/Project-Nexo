/*
 * Worker do LTTB (v0.11.18, item 10): reduz séries de milhões de pontos fora da thread da tela.
 *
 * Mensagem: { id, xs: Float64Array, ys: Float64Array, limite } (os dois vetores vêm transferidos, sem cópia).
 * Resposta: { id, indices: Uint32Array } (transferido de volta) ou { id, erro }.
 *
 * O lado da tela é criarCliente(url) em src/ui/lttb-cliente.js: uma fila por id, com o próprio LTTB na thread da tela
 * quando o navegador não deixa abrir worker.
 */
/* global importScripts, NexoLttb */
importScripts('./lttb.js');

self.onmessage = (event) => {
  const { id, xs, ys, limite } = event.data || {};
  try {
    if (!(xs instanceof Float64Array) || !(ys instanceof Float64Array)) throw new TypeError('xs e ys precisam ser Float64Array');
    const indices = NexoLttb.lttbIndices(xs, ys, limite);
    self.postMessage({ id, indices }, [indices.buffer]);
  } catch (e) {
    self.postMessage({ id, erro: String((e && e.message) || e) });
  }
};
