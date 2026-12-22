/*
 * Cortex · os anéis do pulso (v0.11.19, fatia 19.1): as últimas leituras do PC num bloco de memória reservado uma vez
 * só. Gravar não cria objeto nenhum, então dá para medir o dia inteiro sem o app juntar lixo na memória.
 *
 *  - PRINCIPAL: 28 campos por segundo durante 30 min (Float64Array de 28 × 1800 = 393,8 KB).
 *  - RAJADA: 12 campos, 10 vezes por segundo durante 2 min (Float32Array de 12 × 1200 = 56,2 KB). Só liga quando algo
 *    fugiu do costume. O `t` dela conta em ms desde o começo da rajada: um horário inteiro não cabe em 32 bits.
 *
 * Quem grava escreve em `linha` (a linha de rascunho do anel) e chama grava(). NaN = não sei.
 */
'use strict';

const PRINCIPAL = Object.freeze([
  't', 'cpu', 'nucleo', 'mem', 'gpu', 'gpu3d', 'dpc', 'intr', 'intrSeg', 'vramDed', 'vramShr', 'temp', 'tempGpu', 'cpuTemp',
  'clockGpu', 'wattsGpu', 'clockRatio', 'disk', 'fps', 'worstMs', 'dwmCpu', 'dwmGpu', 'jogo', 'ocioso', 'telaCheia',
  'bateria', 'nexoCpu', 'nexoMem'
]);
const RAJADA = Object.freeze(['t', 'cpu', 'nucleo', 'mem', 'atraso', 'gpu', 'gpu3d', 'dpc', 'intr', 'intrSeg', 'vramShr', 'nexoCpu']);
const TAMANHO = Object.freeze({ principal: 1800, rajada: 1200 });

function criarAnel(campos, capacidade, Tipo = Float64Array) {
  const largura = campos.length;
  const dados = new Tipo(largura * capacidade);
  const linha = new Float64Array(largura).fill(Number.NaN);
  const onde = Object.freeze(Object.fromEntries(campos.map((c, i) => [c, i])));
  let proxima = 0;
  let cheias = 0;

  /** Guarda a linha de rascunho. Ela fica como está: quem não mudou um campo repete o último valor. */
  function grava() {
    dados.set(linha, proxima * largura);
    proxima = (proxima + 1) % capacidade;
    if (cheias < capacidade) cheias += 1;
  }
  const inicio = (k) => ((proxima - cheias + k + capacidade) % capacidade) * largura;
  /** Os valores que existem de um campo, do mais antigo ao mais novo (só na hora de resumir). */
  function coluna(campo) {
    const out = [];
    for (let k = 0; k < cheias; k += 1) {
      const v = dados[inicio(k) + onde[campo]];
      if (!Number.isNaN(v)) out.push(v);
    }
    return out;
  }
  /** As linhas em objetos desde um horário; o que não se sabe fica de fora. */
  function copia({ desde = -Infinity } = {}) {
    const out = [];
    for (let k = 0; k < cheias; k += 1) {
      const i = inicio(k);
      if (dados[i] < desde) continue;
      out.push(Object.fromEntries(campos.map((c, j) => [c, dados[i + j]]).filter(([, v]) => !Number.isNaN(v)).map(([c, v]) => [c, Math.round(v * 100) / 100])));
    }
    return out;
  }
  function limpar() { proxima = 0; cheias = 0; linha.fill(Number.NaN); }
  return { linha, onde, grava, coluna, copia, limpar, bytes: dados.byteLength, tamanho: () => cheias };
}

module.exports = {
  PRINCIPAL, RAJADA, TAMANHO, criarAnel,
  criarPrincipal: () => criarAnel(PRINCIPAL, TAMANHO.principal),
  criarRajada: () => criarAnel(RAJADA, TAMANHO.rajada, Float32Array)
};
