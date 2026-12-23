/*
 * O pulso do PC (v0.11.20, item 52): o coletor do Nexo tenta acordar cem vezes por segundo e anota o atraso de cada vez,
 * em memória compartilhada (sensor-host/Pulso.cs). Aqui as batidas viram a resposta de uma pergunta só: na hora da
 * travada, o PC inteiro parou ou foi só o jogo?
 *
 * As horas são as do contador do processador (QueryPerformanceCounter), o mesmo do PresentMon e do process.hrtime: nenhum
 * ajuste do relógio do Windows as tira do lugar. Só na saída elas viram a hora comum, a das marcas da Caixa-Preta.
 *
 * createPulso100({ eventos, carregar }) →
 *   .abrir() / .fechar()       liga e desliga a contagem no coletor
 *   .colher()                  copia as batidas novas e devolve as pausas do PC: [{ de, at, valor (ms) }]
 *   .perto(de, ate)            { batidas, piorMs, cobre (0 a 1) } de um trecho, na hora comum
 *   .buffer                    o SharedArrayBuffer das batidas (hora, atraso), para outra thread ler
 */
'use strict';

const { randomUUID } = require('node:crypto');

const MARCA = 0x3150584E; // "NXP1"
const FORMATO = 1;
const VAGAS = 2048; // 20 s no coletor
const TAMANHO = 64 + VAGAS * 16;
const GUARDADAS = 4096; // 40 s aqui
const PASSO_MS = 10;
const PAROU_MS = 25; // numa thread que passa na frente de quase tudo, isto já é o PC inteiro parado
const DORMIU_MS = 10000; // suspenso ou hibernando, não travado

const monotonico = () => Number(process.hrtime.bigint()) / 1e6;

/** O bloco vira { gravadas, ler(i) }; null se não é deste formato. */
function decodificar(bloco) {
  if (!bloco || bloco.byteLength !== TAMANHO) return null;
  const v = new DataView(bloco);
  if (v.getUint32(0, true) !== MARCA || v.getUint32(4, true) !== FORMATO || v.getUint32(12, true) !== VAGAS) return null;
  return { gravadas: v.getFloat64(16, true), ler: (n) => { const onde = 64 + (n % VAGAS) * 16; return [v.getFloat64(onde, true), v.getFloat64(onde + 8, true)]; } };
}

function createPulso100({ eventos = () => null, carregar, relogio = monotonico, now = Date.now }) {
  const buffer = new SharedArrayBuffer(GUARDADAS * 16);
  const horas = new Float64Array(buffer, 0, GUARDADAS);
  const atrasos = new Float64Array(buffer, GUARDADAS * 8, GUARDADAS);
  let nativo;
  let aberto = null; // { alca, fonte }
  let lidas = 0;
  let guardadas = 0;

  function fechar() {
    const antigo = aberto;
    aberto = null;
    if (antigo?.alca) nativo.fechar(antigo.alca);
    antigo?.fonte?.fechar();
  }
  function abrir() {
    const fonte = eventos();
    if (aberto || !fonte?.disponivel()) return;
    if (nativo === undefined) { try { nativo = carregar(); } catch { nativo = null; } }
    if (!nativo) return;
    const nome = `Local\\NexoAnel-${randomUUID()}`;
    const novo = { alca: null, fonte: null };
    aberto = novo;
    lidas = 0;
    guardadas = 0;
    novo.fonte = fonte.abrir({
      pulso: nome,
      aoLer: (lida) => { if (aberto === novo && !novo.alca && lida.nome === nome && lida.ok) novo.alca = nativo.abrir(nome, TAMANHO); },
      aoSair: () => { if (aberto === novo) fechar(); }
    });
  }

  function colher() {
    const lido = aberto?.alca ? decodificar(nativo.ler(aberto.alca)) : null;
    if (!lido) return [];
    const paraHora = now() - relogio();
    const pausas = [];
    for (let n = Math.max(lidas, lido.gravadas - VAGAS); n < lido.gravadas; n += 1) {
      const [hora, atraso] = lido.ler(n);
      horas[guardadas % GUARDADAS] = hora;
      atrasos[guardadas % GUARDADAS] = atraso;
      guardadas += 1;
      if (atraso >= PAROU_MS && atraso < DORMIU_MS) pausas.push({ de: hora + paraHora - atraso, at: hora + paraHora, valor: atraso });
    }
    lidas = lido.gravadas;
    return pausas;
  }
  function perto(de, ate) {
    const paraHora = now() - relogio();
    let batidas = 0;
    let piorMs = 0;
    for (let i = 0; i < Math.min(guardadas, GUARDADAS); i += 1) {
      const hora = horas[i] + paraHora;
      if (hora < de || hora - atrasos[i] > ate) continue;
      batidas += 1;
      if (atrasos[i] > piorMs) piorMs = atrasos[i];
    }
    return { batidas, piorMs, cobre: ate > de ? Math.min(1, (batidas * PASSO_MS) / (ate - de)) : 0 };
  }

  return { abrir, fechar, colher, perto, buffer, ligado: () => aberto !== null };
}

module.exports = { createPulso100, decodificar, monotonico, TAMANHO, VAGAS, PAROU_MS };
