/*
 * Cortex · a distância entre duas distribuições (v0.11.20, itens 25 e 47): quanto cada quadro de uma sessão teria de
 * mudar, em ms, para virar o quadro da mesma posição na outra (2-Wasserstein em uma dimensão). Duas sessões com a mesma
 * média de FPS podem estar longe: uma lisa, a outra com engasgos.
 *
 * W² = (μa − μb)² + (σa − σb)² + 2·σa·σb·(1 − ρ), a decomposição do waddR (Schefzik e outros, 2021):
 *   local       tudo ficou mais rápido ou mais lento por igual
 *   dispersao   os quadros variam mais ou menos em volta do comum
 *   forma       o resto: a cauda, os poucos quadros muito ruins
 * μ, σ e ρ saem dos mesmos K quantis que dão o W², então a soma das três partes é ele, sem sobra.
 */
'use strict';

const K = 1000;

/** Os K quantis do meio de cada fatia (0,05%, 0,15%... 99,95%). `ler(p)` devolve o valor na fração p. */
function quantis(ler, k = K) {
  const out = new Float64Array(k);
  for (let i = 0; i < k; i += 1) out[i] = ler((i + 0.5) / k);
  return out;
}

function mediaDesvio(q) {
  let media = 0;
  for (const v of q) media += v;
  media /= q.length;
  let soma = 0;
  for (const v of q) soma += (v - media) ** 2;
  return { media, desvio: Math.sqrt(soma / q.length) };
}

/** -> { w (na unidade da medida), total (W²), local, dispersao, forma } (as três somam `total`). */
function w2(a, b) {
  if (a.length !== b.length || !a.length) throw new RangeError('ETAMANHO');
  const A = mediaDesvio(a);
  const B = mediaDesvio(b);
  let total = 0;
  let cov = 0;
  for (let i = 0; i < a.length; i += 1) { total += (a[i] - b[i]) ** 2; cov += (a[i] - A.media) * (b[i] - B.media); }
  total /= a.length;
  cov /= a.length;
  return {
    w: Math.sqrt(total), total, local: (A.media - B.media) ** 2, dispersao: (A.desvio - B.desvio) ** 2,
    forma: Math.max(0, 2 * (A.desvio * B.desvio - cov)) // = 2·σa·σb·(1 − ρ), sem dividir por um desvio zero
  };
}

/** O meio do caminho entre várias distribuições (o baricentro de Wasserstein): a média, posição por posição. */
function meio(lista) {
  const out = new Float64Array(lista[0].length);
  for (const q of lista) for (let i = 0; i < out.length; i += 1) out[i] += q[i] / lista.length;
  return out;
}

/**
 * Índice de fluidez, de 0 a 100: 100 = todos os quadros iguais ao quadro comum da sessão; 80 = na conta, os quadros
 * fogem do comum em 20% dele. Mede só a regularidade: 60 FPS lisos ganham de 140 FPS com engasgos. Como os quantis vão
 * até 99,95%, uma tela de carregamento sozinha não derruba a nota.
 */
function fluidez(q) {
  const comum = (q[(q.length - 1) >> 1] + q[q.length >> 1]) / 2;
  if (!(comum > 0)) return null;
  return Math.round(100 * Math.max(0, 1 - w2(q, new Float64Array(q.length).fill(comum)).w / comum));
}

module.exports = { K, fluidez, meio, quantis, w2 };
