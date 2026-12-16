/*
 * IA na nuvem (fatia 2: a sala Conversa) — a parte pura. Sem disco, sem rede e sem relógio próprio: quem chama entrega
 * o que o Cortex sabe agora, o histórico e a pergunta.
 *
 *  - IDENTITY: quem a IA é dentro do Nexo (a voz do Cortex). A identidade e a memória ficam FORA do modelo: a cada
 *    pergunta, o Nexo manda a identidade + um pacote curto do que o Cortex sabe deste PC. Trocar de modelo (o rodízio
 *    dos grátis) não muda quem responde nem o que ele sabe.
 *  - packText(ctx): o pacote, em texto, com teto de tamanho. Leva só o que a memória do Cortex já guarda de forma
 *    resumida (investigações e veredito, causas provadas, programas que pesaram, propostas, as peças). Nunca leva o
 *    nome do PC, e o redator do ia.cjs ainda esconde usuário, pasta pessoal, e-mails, IPs, MACs e chaves.
 *  - buildMessages: identidade + pacote como mensagem de sistema, as últimas falas (sem as linhas de erro) e a pergunta.
 *  - cleanHistory: o que volta do disco é conferido (papel, texto, tamanho); cleanAcoes confere os cartões das ações
 *    (0.11.17: as ferramentas da IA, electron/ia-tools/).
 *  - toHtml: a resposta vira HTML seguro (escapa TUDO primeiro; depois só negrito, código, listas e parágrafos).
 *  - modelName: "nvidia/nemotron-3-ultra-550b-a55b:free" → "Nemotron 3 Ultra 550B A55B".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory([require('./conversa/mensagens.js'), require('./conversa/pacote.js')]);
  else root.NexoIaConversa = factory(['mensagens', 'pacote'].map((nome) => root.NexoPartes[`conversa/${nome}`]));
}(typeof self !== 'undefined' ? self : this, function (partes) {
  'use strict';

  const comum = {};
  partes.forEach((instalar) => instalar(comum)); // mensagens, pacote
  const {
    IDENTITY, LIMITS, SUGESTOES, buildMessages, cleanAcoes, cleanHistory, modelName, packText, placesIn, toHtml,
    toMarkdown
  } = comum;

  return { LIMITS, IDENTITY, SUGESTOES, packText, cleanAcoes, cleanHistory, buildMessages, modelName, toHtml, placesIn, toMarkdown };
}));
