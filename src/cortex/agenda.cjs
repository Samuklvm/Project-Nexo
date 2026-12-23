/*
 * Cortex · a agenda do pensamento 24 horas (v0.11.19, fatia 19.1): a fila de perguntas que ele faz a si mesmo. Puro.
 *
 *  - escolher(candidatas, historico, agora): a mais importante que tem algo novo a responder. Cada pergunta tem um
 *    descanso, e uma com os mesmos números da última vez não volta (pensar de novo no mesmo dado só gasta cota).
 *    Quem espera há mais tempo sobe na fila, para nenhuma ficar esquecida.
 *  - pedidoAchado / lerAchado: a pergunta à IA com os números na mão, cada um com o endereço dele (ancoras.cjs, 0.11.20).
 *    Da resposta só fica a frase que aponta para um dado que existe e que diz o mesmo; [NADA] quer dizer que não havia
 *    nada a dizer, e nada é guardado.
 */
'use strict';

const Ancoras = require('./ancoras.cjs');
const { SISTEMA } = require('./lembrancas.js');

const HORA = 3600000;
const MIN = 60000;
/** tipo -> a importância na fila, o descanso da mesma pergunta e se ela passa na frente do intervalo normal. */
const TIPOS = Object.freeze({
  'pos-jogo': { peso: 100, descanso: 0, urgente: true },
  surpresa: { peso: 95, descanso: 30 * MIN, urgente: true },
  forense: { peso: 85, descanso: 0 },
  reflexao: { peso: 80, descanso: HORA },
  contexto: { peso: 75, descanso: 12 * HORA },
  sintese: { peso: 70, descanso: 6 * HORA },
  hipotese: { peso: 65, descanso: 6 * HORA },
  investigacao: { peso: 60, descanso: 3 * HORA },
  preparar: { peso: 50, descanso: 4 * HORA },
  curiosidade: { peso: 30, descanso: 4 * HORA }
});
const DESCANSO = Object.freeze({ 'curiosidade:ultimaHora': HORA }); // perguntas com um passo só delas
const SOBE_POR_HORA = 1;
const SOBE_MAX = 40;
const GUARDA = 80; // perguntas lembradas no histórico
const PROVAS_MAX = 6; // dados guardados junto de um achado
const MENOR = 12; // letras: menos que isso não diz nada

/** Uma marca curta do que foi perguntado (FNV-1a): igual à da última vez = nada de novo. */
function marca(texto) {
  let h = 0x811c9dc5;
  for (const c of String(texto)) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
  return (h >>> 0).toString(36);
}
const descansoDe = (c) => DESCANSO[c.chave] ?? TIPOS[c.tipo].descanso;

function disponivel(c, antes, agora) {
  if (!TIPOS[c.tipo]) return false;
  if (!antes || antes.em > agora) return true; // nunca perguntada, ou o relógio voltou
  return antes.marca !== c.marca && agora - antes.em >= descansoDe(c);
}
function nota(c, antes, agora) {
  const espera = antes && antes.em <= agora ? (agora - antes.em) / HORA : 24;
  return TIPOS[c.tipo].peso + Math.min(SOBE_MAX, espera * SOBE_POR_HORA);
}
/** candidatas: [{ chave, tipo, marca, ... }]; historico: { chave: { em, marca } } -> a escolhida ou null. */
function escolher(candidatas, historico = {}, agora = Date.now()) {
  let melhor = null;
  for (const c of candidatas) {
    const antes = Object.prototype.hasOwnProperty.call(historico, c.chave) ? historico[c.chave] : null;
    if (!disponivel(c, antes, agora)) continue;
    const n = nota(c, antes, agora);
    if (!melhor || n > melhor.n) melhor = { c, n };
  }
  return melhor ? melhor.c : null;
}
/** O histórico com esta pergunta marcada; as mais antigas saem. */
function anotar(historico, c, agora) {
  const todas = Object.entries({ ...historico, [c.chave]: { em: agora, marca: c.marca } });
  return Object.fromEntries(todas.sort((a, b) => b[1].em - a[1].em).slice(0, GUARDA));
}

/** dados: linhas de texto, ou { ev: 'mem:1820', t: linha } quando ela vem de um registro da memória. */
function pedidoAchado(pergunta, dados, { pacote = '' } = {}) {
  const doPC = Ancoras.ancorar(String(pacote).slice(0, 2000).split('\n').filter((l) => l.trim()), 'pc');
  const contexto = doPC.length ? `O que eu sei deste PC agora:\n${doPC.join('\n')}\n\n` : '';
  return [
    { role: 'system', content: SISTEMA },
    { role: 'user', content: `${contexto}Números que medi:\n${Ancoras.ancorar(dados).map((l) => `- ${l}`).join('\n').slice(0, 3600)}\n\nPergunta: ${pergunta}\n\nResponda em até 3 frases curtas, só com números que estão acima, sem calcular números novos. ${Ancoras.PEDIDO} Se os números não mostram nada que valha a pena contar, responda exatamente [NADA].` }
  ];
}

/**
 * -> { texto, provas: [{ ev, linha }], cortes: [{ texto, motivo }] } quando vale guardar;
 *    { motivo: 'nada' | 'vazia' | 'numero' | 'fonte', cortes? } quando não. 'fonte': nenhuma frase saiu dos dados.
 * Um pedido sem endereços (o exame de uma travada tem os dele) só confere os números.
 */
function lerAchado(resposta, mensagens) {
  const texto = String(resposta || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  if (/\[NADA\]/i.test(texto) || /^nada[.!]?$/i.test(texto)) return { motivo: 'nada' };
  if (Ancoras.semMarcas(texto).length < MENOR) return { motivo: 'vazia' };
  const fonte = mensagens.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  const ancoras = Ancoras.lerAncoras(mensagens);
  if (!ancoras.size) return Ancoras.numerosConferem(texto, fonte) ? { texto: texto.slice(0, 600) } : { motivo: 'numero' };
  const r = Ancoras.conferir(texto, ancoras, { resto: /^Pergunta: (.*)$/m.exec(fonte)?.[1] || '' });
  if (r.texto.length < MENOR) return { motivo: 'numero', cortes: r.cortes };
  if (r.semEvidencia) return { motivo: 'fonte', cortes: [...r.cortes, { texto: r.texto.slice(0, 200), motivo: 'fonte' }] };
  return { texto: r.texto.slice(0, 600), provas: r.fontes.slice(0, PROVAS_MAX).map((ev) => ({ ev, linha: ancoras.get(ev).slice(0, 200) })), cortes: r.cortes };
}

module.exports = { TIPOS, anotar, escolher, lerAchado, marca, numerosConferem: Ancoras.numerosConferem, pedidoAchado };
