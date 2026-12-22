/*
 * Quando a IA deste PC pode trabalhar (v0.11.19, fatia 19.3, item 38). Puro: recebe o estado do PC e responde sim ou não,
 * com o motivo.
 *
 *  - Jogo na frente: a IA achada sozinha não responde nada, nem à pessoa. O endereço que a pessoa ligou à mão ainda
 *    responde ao que ela pergunta: foi escolha dela.
 *  - Trabalho de fundo (o Cortex pensando) só com tudo isto: sem jogo ("não sei" conta como jogo), na tomada, memória
 *    livre para o modelo, e o PC parado há 10 min; com a cota grátis da internet zerada, basta 1 min parado.
 *  - A IA achada sozinha só faz trabalho de fundo com modelo de bolso (até 9 bilhões de parâmetros, a faixa de 1B a 8B
 *    do plano). No endereço ligado à mão vale o modelo que a pessoa pôs lá.
 */
'use strict';

const BOLSO_MAX = 9; // bilhões de parâmetros, sem contar o próprio 9
const PARADO_S = 600;
const PARADO_SEM_COTA_S = 60;
const GB = 1073741824;
const GB_POR_BILHAO = 0.65; // um modelo em 4 bits, com o contexto
const GB_DE_FOLGA = 1;

const finito = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * pc: { jogo: true|false|null, ociosoS, bateria, livre } · auto: achada sozinha · fundo: trabalho de fundo
 * semCota: nenhuma IA grátis da internet aceita mais trabalho de fundo hoje -> { pode, motivo }
 */
function quando(pc, { auto = false, fundo = false, semCota = false } = {}) {
  const e = pc || {};
  const nao = (motivo) => ({ pode: false, motivo });
  if (!fundo) return auto && e.jogo === true ? nao('jogo') : { pode: true, motivo: null };
  if (e.jogo !== false) return nao('jogo');
  if (e.bateria !== false) return nao('bateria');
  if (!finito(e.ociosoS) || e.ociosoS < (semCota ? PARADO_SEM_COTA_S : PARADO_S)) return nao('em-uso');
  return { pode: true, motivo: null };
}

/** Este modelo cabe no trabalho de fundo agora? modelo: { b (bilhões, 0 = não sei), carregado } */
function cabe(modelo, pc, { auto = false } = {}) {
  const b = Number(modelo?.b) || 0;
  if (auto && !(b > 0 && b < BOLSO_MAX)) return false; // sem saber o tamanho, não arrisca encher a memória
  if (modelo?.carregado || !b) return true;
  return finito(pc?.livre) && pc.livre >= (b * GB_POR_BILHAO + GB_DE_FOLGA) * GB;
}

/** A ordem de uso: o que já está na memória, os de bolso do maior ao menor, os sem tamanho e por fim os grandes. */
function emOrdem(modelos) {
  const nota = (m) => {
    if (m.carregado) return 1000;
    if (!m.b) return 1;
    return m.b < BOLSO_MAX ? 100 + m.b : 1 / m.b;
  };
  return modelos.map((m, i) => ({ m, i })).sort((x, y) => nota(y.m) - nota(x.m) || x.i - y.i).map(({ m }) => m);
}

module.exports = { BOLSO_MAX, GB, PARADO_S, PARADO_SEM_COTA_S, cabe, emOrdem, quando };
