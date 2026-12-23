/*
 * As fontes numa resposta da Conversa (v0.11.20, fatia 20.3). No pacote, cada lembrança vai com o endereço dela
 * ([ev:mem:12], src/cortex/ancoras.cjs) e a origem, e a IA copia o endereço no fim da frase que usou a lembrança.
 *
 *  - criarFiltro(onDelta): tira os endereços da resposta que chega ao vivo. A pessoa nunca os vê.
 *  - separar(texto, conhecidos): a resposta sem os endereços; a frase que só aponta para lembrança que não existe sai.
 *  - enderecosEm(...): os endereços que o Nexo mandou mesmo (no pedido e no resultado das ferramentas).
 * Puro.
 */
'use strict';

const { SEM, frasesDe, semMarcas } = require('../../src/cortex/ancoras.cjs');

const ENDERECO = /\bev:(?:sensor|mem|etw|pc):\d{1,12}\b/g;
const temMarca = (s) => /\bev:(?:sensor|mem|etw|pc):\d/.test(s) || s.includes(SEM);
const CORTADO = /\[ev:[^\]\n]{0,200}$/; // a resposta acabou no meio de um endereço
const DENTRO_MAX = 200; // um colchete mais comprido que isso não é endereço

const enderecosEm = (...textos) => new Set(textos.flatMap((x) => (typeof x === 'string' ? x : JSON.stringify(x ?? '')).match(ENDERECO) || []));

/** Segura o texto a partir de um "[" até saber se é endereço. O espaço de antes vai junto, para não sobrar. */
function criarFiltro(onDelta) {
  if (typeof onDelta !== 'function') return { feed: null, flush: () => {} };
  let preso = '';
  const soltar = (s) => { if (s) onDelta(s); };
  function andar(fim) {
    for (;;) {
      const abre = preso.indexOf('[');
      if (abre < 0) {
        const corte = fim ? preso.length : preso.trimEnd().length;
        soltar(preso.slice(0, corte));
        preso = preso.slice(corte);
        return;
      }
      const fecha = preso.indexOf(']', abre);
      if (fecha < 0 && !fim && preso.length - abre <= DENTRO_MAX) {
        const antes = preso.slice(0, abre).trimEnd().length;
        soltar(preso.slice(0, antes));
        preso = preso.slice(antes);
        return;
      }
      if (fecha < 0 && CORTADO.test(preso)) { preso = preso.replace(CORTADO, '').trimEnd(); continue; }
      const marca = fecha > 0 && temMarca(preso.slice(abre, fecha));
      if (marca) soltar(preso.slice(0, abre).trimEnd()); else soltar(preso.slice(0, abre + 1));
      preso = preso.slice(marca ? fecha + 1 : abre + 1);
    }
  }
  return { feed: (pedaco) => { preso += String(pedaco || ''); andar(false); }, flush: () => andar(true) };
}

/** Uma linha com endereços. O começo dela (recuo, "- ") fica como estava. */
function limparLinha(linha, conhecidos, saida) {
  const recuo = /^\s*/.exec(linha)[0];
  const ficam = [];
  for (const frase of frasesDe(linha)) {
    const citados = frase.match(ENDERECO) || [];
    const reais = conhecidos ? citados.filter((id) => conhecidos.has(id)) : citados;
    const limpa = semMarcas(frase);
    if (citados.length && !reais.length) { saida.cortes.push({ texto: limpa.replace(/^[-*•]\s/, '').slice(0, 200), motivo: 'fonte' }); continue; }
    if (reais.length) saida.comFonte.add(limpa);
    if (limpa) ficam.push(limpa);
  }
  return ficam.length ? recuo + ficam.join(' ') : null;
}

/** -> { texto, comFonte: Set(frases com lembrança de verdade por trás), cortes: [{ texto, motivo: 'fonte' }] }. Sem conhecidos, só tira os endereços. */
function separar(texto, conhecidos = null) {
  const saida = { comFonte: new Set(), cortes: [] };
  const linhas = [];
  for (const linha of String(texto || '').replace(CORTADO, '').split('\n')) {
    const nova = temMarca(linha) ? limparLinha(linha, conhecidos, saida) : linha;
    if (nova !== null) linhas.push(nova);
  }
  return { texto: linhas.join('\n').trim(), ...saida };
}

module.exports = { criarFiltro, enderecosEm, separar };
