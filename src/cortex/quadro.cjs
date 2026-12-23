/*
 * Cortex · o que o próprio quadro ruim conta (v0.11.20, itens 9, 52 e 63). As marcas (marcas.cjs) dizem o que o PC fez em
 * volta da travada; aqui saem as que vêm do quadro, do pulso do PC e da placa, no mesmo formato delas.
 *
 *   doQuadro(inc)              a placa demorou a desenhar ou o jogo demorou a montar (PresentMon: GPU Busy e CPU Busy)
 *   desvio(inc)                o quadro ruim foi o que saiu do caminho direto até a tela (PresentMon: PresentMode)
 *   soDoJogo(inc, pulso)       o PC seguiu batendo no ritmo enquanto o jogo parou
 *   medidorAlheio(amostra, n)  outro PresentMon gastando processador (o do NVIDIA App já fez isso); n = o pid do nosso
 *   conexao(placa)             a placa está trabalhando com a conexão da placa-mãe abaixo do que ela aguenta
 */
'use strict';

const { janela } = require('./marcas.cjs');

const QUASE_TODO = 0.8; // desta parte do quadro para cima, foi quem o segurou
const PULSO_COBRE = 0.8;
const PULSO_NORMAL_MS = 15;
const MEDIDOR_CPU = 3; // % do processador inteiro: o normal dele fica abaixo de 1
const PLACA_TRABALHANDO = 50; // % de uso: parada, ela baixa a conexão de propósito, para economizar
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const marca = (tipo, valor, quem = null) => ({ tipo, vezes: 1, valor, quem, antesMs: 0, comum: false, exata: true });

function doQuadro(inc) {
  const { quadroMs, quadro } = inc || {};
  if (!finite(quadroMs) || !quadro) return null;
  if (finite(quadro.gpu) && quadro.gpu >= QUASE_TODO * quadroMs) return marca('quadro-gpu', quadro.gpu);
  if (finite(quadro.cpu) && quadro.cpu >= QUASE_TODO * quadroMs) return marca('quadro-jogo', quadro.cpu);
  return null;
}

const desvio = (inc) => (inc?.quadro?.desviou === true ? marca('desvio', null) : null);

/** Só com a hora exata do quadro: sem ela, a janela tem segundos de folga e "nada aconteceu" não quer dizer nada. */
function soDoJogo(inc, pulso) {
  const w = janela(inc);
  if (!w.exata || !pulso) return null;
  const { cobre, piorMs } = pulso.perto(w.de, w.ate);
  return cobre >= PULSO_COBRE && piorMs < PULSO_NORMAL_MS ? marca('so-do-jogo', null) : null;
}

function medidorAlheio(amostra, nosso = null) {
  const deles = (Array.isArray(amostra?.cpu) ? amostra.cpu : []).filter((p) => /presentmon/i.test(String(p?.name)) && p.pid !== nosso && finite(p.cpu));
  const soma = deles.reduce((n, p) => n + p.cpu, 0);
  return soma >= MEDIDOR_CPU ? marca('medidor-alheio', soma, String(deles[0].name)) : null;
}

function conexao(placa) {
  const { usagePercent: uso, pcieGen: agora, pcieGenMax: max } = placa || {};
  if (!finite(uso) || uso < PLACA_TRABALHANDO || !(agora >= 1) || !(max > agora)) return null;
  return marca('conexao-lenta', agora, String(max));
}

/** Tudo junto, só com o que se sabe. perto: as marcas da hora; se alguma explica a travada, "só do jogo" não acrescenta nada. */
function doIncidente(inc, { perto = [], pulso = null, amostra = null, nosso = null, placa = null } = {}) {
  const explica = perto.some((m) => m.comum !== true && m.tipo !== 'usb-lento'); // meio milissegundo não para um jogo
  return [doQuadro(inc), desvio(inc), medidorAlheio(amostra, nosso), conexao(placa), explica ? null : soDoJogo(inc, pulso)].filter(Boolean);
}

module.exports = { conexao, desvio, doIncidente, doQuadro, medidorAlheio, soDoJogo };
