/*
 * Cortex · hipóteses novas da IA (v0.11.19, fatia 19.1). O mapa de relações nasce com 16 causas de bancada; quando uma
 * investigação termina sem achar a causa, a IA sugere outras, e elas entram no mapa como semente fraca. Uma sugestão não
 * prova nada: segue a mesma escada das outras ligações, e só um experimento a leva a "apoiada" ou a "derrubada".
 *
 *  - pedidoHipoteses(caso): a pergunta, com a lista fechada do que o Nexo sabe medir ou testar neste PC.
 *  - lerHipoteses(resposta, caso): só o que está na lista vira ligação; código inventado cai. O motivo com número que
 *    não estava na pergunta também cai (a ligação fica: ela vai a teste de qualquer jeito).
 *  - pesoDe(correlacao): se os minutos medidos já mostram os dois andando juntos, a sugestão nasce mais forte.
 *  - Cada sugestão vem com a chance que a IA dá a ela. Quando um teste confirma ou derruba a ligação, essa chance diz
 *    quanto vale o próximo voto daquela IA (enxame/calibragem.cjs).
 * caso: { sintoma, nome, candidatas: [{ id, nome }], descartadas: [nomes], fatos: [linhas] }. Puro.
 */
'use strict';

const { SISTEMA } = require('./lembrancas.js');
const { numerosConferem } = require('./agenda.cjs');

const MAX = 3; // sugestões por pergunta
const PESO_MAX = 0.45;
const MAX_POR_SINTOMA = 6; // causas da IA que um sintoma acumula; daí em diante, só com as que já tem
const PESO = Object.freeze({ junto: 0.45, solto: 0.3, separado: 0.15 }); // sempre abaixo das causas de bancada
const JUNTO = 0.4;
const SEPARADO = 0.1;
const LINHA = /^(?:[-*•]|\d+[.)])\s*`?([\w:]{2,40})`?\s*\|\s*(?:(\d{1,3})\s*%\s*\|\s*)?(\S.*)$/;
const CHANCE = Object.freeze({ min: 0.05, max: 0.95 }); // ninguém tem certeza antes do teste

function pedidoHipoteses({ nome, candidatas, descartadas = [], fatos = [] }, { pacote = '' } = {}) {
  const contexto = pacote ? `O que eu sei deste PC agora:\n${String(pacote).slice(0, 2000)}\n\n` : '';
  const bloco = (titulo, linhas) => (linhas.length ? `${titulo}\n${linhas.map((l) => `- ${String(l).slice(0, 240)}`).join('\n')}\n\n` : '');
  return [
    { role: 'system', content: SISTEMA },
    {
      role: 'user',
      content: `${contexto}Investiguei "${nome}" e terminei sem achar a causa.\n\n${bloco('O que vi na investigação:', fatos)}${bloco('Causas que já considerei (não repita):', descartadas)}`
        + `O que eu sei medir ou testar aqui, como código | nome:\n${candidatas.map((c) => `${c.id} | ${c.nome}`).join('\n')}\n\n`
        + `Quais dessas podem ser a causa de "${nome}" e valem um teste? Escolha até ${MAX}, da mais provável para a menos provável, uma por linha, assim:\n- codigo | chance de 5% a 95% | motivo em até 120 caracteres\nUse só códigos da lista e, no motivo, nenhum número que não esteja acima. Se nenhuma fizer sentido, responda exatamente [NADA].`
    }
  ];
}

/** -> [{ causa, nome, motivo, p }] (no máximo MAX, sem repetir). p: a chance dita, ou null. */
function lerHipoteses(resposta, { candidatas }, mensagens = []) {
  const nomes = new Map(candidatas.map((c) => [c.id, c.nome]));
  const fonte = mensagens.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  const vistas = new Map();
  for (const linha of String(resposta || '').replace(/\*\*/g, '').split('\n')) {
    const m = LINHA.exec(linha.trim());
    if (!m || !nomes.has(m[1]) || vistas.has(m[1]) || vistas.size >= MAX) continue;
    const p = m[2] ? Math.min(CHANCE.max, Math.max(CHANCE.min, Number(m[2]) / 100)) : null;
    const motivo = m[3].replace(/\s+/g, ' ').trim().slice(0, 160);
    vistas.set(m[1], { causa: m[1], nome: nomes.get(m[1]), motivo: numerosConferem(motivo, fonte) ? motivo : null, p });
  }
  return [...vistas.values()];
}

/** O peso com que a sugestão entra no mapa. correlacao: { r, n } dos minutos medidos, ou null quando não dá para medir.
 * p: a chance que o enxame deu, ou null. Por mais que as IAs concordem, a sugestão continua fraca até um teste. */
function pesoDe(correlacao, p = null) {
  let peso = PESO.solto;
  if (correlacao && correlacao.r >= JUNTO) peso = PESO.junto;
  else if (correlacao && correlacao.r < SEPARADO) peso = PESO.separado;
  return p === null ? peso : Math.round(Math.min(PESO_MAX, peso * (0.7 + 0.6 * p)) * 1000) / 1000;
}

module.exports = { MAX, MAX_POR_SINTOMA, PESO, lerHipoteses, pedidoHipoteses, pesoDe };
