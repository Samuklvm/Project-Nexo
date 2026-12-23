/*
 * Cortex · ADWIN (v0.11.20, item 28; Bifet e Gavaldà, 2007): uma janela que cresce enquanto a medida é a mesma e se corta
 * sozinha quando ela muda. Não pede limiar nem tamanho de janela, só a chance de alarme falso (`delta`).
 *
 * A janela inteira vive em somas de blocos que dobram de tamanho (5 por tamanho). Com LINHAS tamanhos, a memória é fixa,
 * não importa se a sessão durou dez minutos ou dez horas: acima de ~160 mil valores, os mais velhos saem.
 *
 *   push(x) → null, ou { antes, depois, n } quando a janela se cortou (a média de cada lado, e quantos valores ficaram)
 */
'use strict';

const POR_LINHA = 5;
const LINHAS = 16;
const MIN_LADO = 5;

function createAdwin({ delta = 0.002, cadaQuantos = 4 } = {}) {
  let linhas = [[]]; // linhas[i]: blocos { n: 2^i, soma, var } (var = Σ(x − média)² do bloco), do mais novo para o mais velho
  let n = 0;
  let soma = 0;
  let vista = 0;

  const juntar = (a, b) => ({ n: a.n + b.n, soma: a.soma + b.soma, var: a.var + b.var + ((a.n * b.n) / (a.n + b.n)) * (a.soma / a.n - b.soma / b.n) ** 2 });
  function entrar(x) {
    linhas[0].unshift({ n: 1, soma: x, var: 0 });
    n += 1; soma += x;
    for (let i = 0; i < linhas.length && linhas[i].length > POR_LINHA; i += 1) {
      const velho = linhas[i].pop();
      const outro = linhas[i].pop();
      if (i + 1 >= LINHAS) { n -= velho.n + outro.n; soma -= velho.soma + outro.soma; break; }
      if (!linhas[i + 1]) linhas.push([]);
      linhas[i + 1].unshift(juntar(outro, velho));
    }
  }
  /** Do bloco mais velho para o mais novo. */
  function* blocos() { for (let i = linhas.length - 1; i >= 0; i -= 1) for (let j = linhas[i].length - 1; j >= 0; j -= 1) yield linhas[i][j]; }

  /** O primeiro corte em que os dois lados não cabem na mesma média (o limite de Bernstein do artigo). */
  function achar() {
    let tudo = null;
    for (const b of blocos()) tudo = tudo ? juntar(tudo, b) : { ...b };
    const variancia = tudo.var / n;
    const ln = Math.log((2 * Math.log(n)) / delta);
    let velho = null;
    for (const b of blocos()) {
      velho = velho ? juntar(velho, b) : { ...b };
      const resto = n - velho.n;
      if (resto < MIN_LADO) return null;
      if (velho.n < MIN_LADO) continue;
      const m = 1 / (1 / velho.n + 1 / resto);
      const limite = Math.sqrt((2 / m) * variancia * ln) + (2 / (3 * m)) * ln;
      const [antes, depois] = [velho.soma / velho.n, (soma - velho.soma) / resto];
      if (Math.abs(antes - depois) > limite) return { antes, depois, n: resto, velhos: velho.n };
    }
    return null;
  }
  function tirarVelhos(quantos) {
    let falta = quantos;
    for (let i = linhas.length - 1; i >= 0 && falta > 0; i -= 1) while (linhas[i].length && falta >= linhas[i].at(-1).n) { const b = linhas[i].pop(); falta -= b.n; n -= b.n; soma -= b.soma; }
    while (linhas.length > 1 && !linhas.at(-1).length) linhas.pop();
  }

  function push(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) return null;
    entrar(x);
    vista += 1;
    if (n < 2 * MIN_LADO || vista % cadaQuantos) return null;
    const corte = achar();
    if (!corte) return null;
    tirarVelhos(corte.velhos);
    return { antes: corte.antes, depois: corte.depois, n: corte.n };
  }
  return { push, media: () => (n ? soma / n : null), tamanho: () => n, blocos: () => linhas.reduce((a, l) => a + l.length, 0) };
}

module.exports = { createAdwin };
