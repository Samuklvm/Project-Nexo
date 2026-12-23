/*
 * A conexão da placa de vídeo com a placa-mãe, ao longo do tempo (v0.11.20, item 35).
 *
 * A Análise profunda olha a conexão uma vez. Aqui o Nexo lembra a melhor que ESTA placa já mostrou trabalhando e percebe
 * quando ela passa a ficar abaixo disso: um SSD novo que dividiu as linhas, um cabo riser cansado, a BIOS que voltou ao
 * padrão. Placa em repouso baixa a conexão de propósito, então só conta leitura com ela ocupada e com o clock alto.
 *
 * createConexaoPlaca({ carregar, guardar, now })
 *   .anotar([{ modelo, gen, largura, uso, clock, clockMax }])
 *   .estado() → [{ modelo, melhor: { gen, largura }, agora: { gen, largura } | null }] (agora = pior que a melhor, confirmado)
 */
'use strict';

const OCUPADA = 50;
const CLOCK_ACORDADA = 0.5;
const LEITURAS = 20;
const TEMPO_MS = 10 * 60000;
/** Depois disso o novo valor é o normal da pessoa (trocou de encaixe de propósito): o aviso não fica para sempre. */
const ESQUECE_MS = 30 * 86400000;
const GUARDA_MS = 10 * 60000;
const MAX_PLACAS = 6;

const inteiro = (v, max) => (Number.isInteger(v) && v >= 1 && v <= max ? v : null);
/** Cada geração dobra a anterior; as linhas somam. */
const banda = ({ gen, largura }) => 2 ** gen * largura;
const igual = (a, b) => a.gen === b.gen && a.largura === b.largura;

function createConexaoPlaca({ carregar = () => null, guardar = () => {}, now = Date.now } = {}) {
  let placas = null;
  let guardadoEm = 0;
  const lidas = () => {
    if (!placas) { const g = carregar(); placas = g && typeof g === 'object' ? { ...g } : {}; }
    return placas;
  };
  const confirmada = (p) => Boolean(p.agora) && p.agora.vezes >= LEITURAS && p.agora.ultima - p.agora.desde >= TEMPO_MS;

  function uma(leitura) {
    const gen = inteiro(leitura.gen, 8);
    const largura = inteiro(leitura.largura, 16);
    if (!leitura.modelo || gen === null || largura === null || !(leitura.uso >= OCUPADA)) return false;
    if (leitura.clock && leitura.clockMax && leitura.clock < leitura.clockMax * CLOCK_ACORDADA) return false;
    const t = now();
    const todas = lidas();
    const p = todas[leitura.modelo];
    const lido = { gen, largura };
    if (!p || banda(lido) >= banda(p.melhor)) {
      const mudou = !p || !igual(lido, p.melhor) || Boolean(p.agora);
      todas[leitura.modelo] = { melhor: lido, vista: t, agora: null };
      return mudou;
    }
    if (!p.agora || !igual(p.agora, lido)) { p.agora = { ...lido, desde: t, ultima: t, vezes: 1 }; return true; }
    const antes = confirmada(p);
    p.agora.vezes += 1;
    p.agora.ultima = t;
    if (t - p.agora.desde >= ESQUECE_MS) { todas[leitura.modelo] = { melhor: lido, vista: t, agora: null }; return true; }
    return confirmada(p) !== antes;
  }

  return {
    anotar(leituras) {
      const mudou = (Array.isArray(leituras) ? leituras : []).map(uma).some(Boolean);
      if (!mudou && now() - guardadoEm < GUARDA_MS) return;
      const recentes = Object.entries(lidas()).toSorted(([, a], [, b]) => (b.agora?.ultima ?? b.vista) - (a.agora?.ultima ?? a.vista)).slice(0, MAX_PLACAS);
      placas = Object.fromEntries(recentes);
      guardadoEm = now();
      guardar(placas);
    },
    estado: () => Object.entries(lidas()).map(([modelo, p]) => ({
      modelo, melhor: { ...p.melhor }, agora: confirmada(p) ? { gen: p.agora.gen, largura: p.agora.largura } : null
    }))
  };
}

module.exports = { createConexaoPlaca };
