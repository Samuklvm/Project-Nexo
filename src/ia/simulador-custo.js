/*
 * Simulador do custo de um mês com chave paga (0.11.18, item 38): dois perfis de uso e o preço de hoje. É conta de
 * padaria assumida: o tamanho de cada parte vem do que a Conversa manda de verdade (identidade e ferramentas, pacote do
 * PC, histórico), e a resposta tem um tamanho típico. Puro: quem chama passa a hora.
 *
 * simular(modelo, perfil, t) -> { perguntas, usd, semCache, alertas }
 *  alertas: 'virada' (o preço muda em breve), 'pensa' (o modelo pensa antes de responder, e pensar é cobrado),
 *           'sem-cache' (o preço do cache não é conhecido: a conta usa a entrada cheia).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./pricing-catalog.js'));
  else root.NexoIaSimulador = factory(root.NexoIaPrecos);
})(typeof self !== 'undefined' ? self : this, function (Precos) {
  'use strict';
  // Perguntas por dia, dias no mês e quantas perguntas seguidas numa conversa (o cache dura 5 minutos).
  const PERFIS = Object.freeze({
    jogador: Object.freeze({ dia: 4, dias: 20, seguidas: 2 }),
    entusiasta: Object.freeze({ dia: 30, dias: 30, seguidas: 6 })
  });
  const PEDIDO = Object.freeze({ fixo: 2600, pacote: 1200, historico: 900, resposta: 350, pensamento: 600 });

  function simular(qual, perfil, t) {
    const m = typeof qual === 'string' ? Precos.modelo(qual) : qual;
    const p = typeof perfil === 'string' ? PERFIS[perfil] : perfil;
    if (!m || !p) return null;
    const fator = m.tokens || 1;
    const fixo = PEDIDO.fixo * fator;
    const inTokens = fixo + (PEDIDO.pacote + PEDIDO.historico) * fator;
    const outTokens = PEDIDO.resposta * fator + (m.pensa ? PEDIDO.pensamento : 0);
    const perguntas = p.dia * p.dias;
    const conversas = Math.ceil(perguntas / Math.max(1, p.seguidas));
    const semCache = perguntas * Precos.custo(m, { inTokens, outTokens }, t);
    const primeira = Precos.custo(m, { inTokens, outTokens, escritos: m.gravaCache ? fixo : 0 }, t);
    const seguinte = Precos.custo(m, { inTokens, outTokens, lidos: fixo }, t);
    const comCache = conversas * primeira + (perguntas - conversas) * seguinte;
    const alertas = [];
    if (Precos.proximaVirada(m, t)) alertas.push('virada');
    if (m.pensa) alertas.push('pensa');
    if (!Number.isFinite(m.lido)) alertas.push('sem-cache');
    const c = (v) => Math.round(v * 100) / 100;
    return { perguntas, usd: c(comCache), semCache: c(semCache), alertas };
  }
  return { PERFIS, simular };
});
