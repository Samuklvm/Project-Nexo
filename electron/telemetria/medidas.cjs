/*
 * As medidas do dia em t-digest: a leitura de 1 por minuto que o painel já faz vira a distribuição do dia (até 32 pontos
 * por medida), sem guardar nem mandar a hora de nada. Só junta com a telemetria ligada; desligar apaga o que juntou.
 * Vai no resumo do dia em `sketches`, e só com pelo menos 60 minutos medidos (com menos, quase todo ponto seria uma leitura).
 */
'use strict';
const { createDigest } = require('./tdigest.cjs');

const NOMES = ['cpu', 'mem', 'disk', 'gpu', 'temp', 'cpuTemp', 'clock'];
const MINIMO = 60;
const GRAVA_A_CADA = 10;
const GUARDA_MS = 7 * 24 * 3600 * 1000;
const diaDe = (ms) => new Date(ms).toISOString().slice(0, 10);
const quantos = (digest) => digest.c.reduce((sum, point) => sum + point[1], 0);

function createMedidas({ outbox }) {
  let ligado = false;
  let dia = null;
  let vivos = {};
  let soltos = 0;

  const prontas = () => Object.fromEntries(Object.entries(vivos).filter(([, digest]) => !digest.empty).map(([nome, digest]) => [nome, digest.toJSON()]));
  function gravar() {
    if (!dia || !soltos) return;
    outbox.guardarMedidas(dia, prontas(), diaDe(Date.parse(`${dia}T00:00:00Z`) - GUARDA_MS));
    soltos = 0;
  }
  function abrir(novo) {
    gravar();
    dia = novo;
    const salvas = outbox.medidas(novo);
    vivos = Object.fromEntries(NOMES.map((nome) => [nome, createDigest(salvas[nome])]));
  }
  return {
    ligar(value) {
      if (ligado && !value) { dia = null; vivos = {}; soltos = 0; }
      if (!value) outbox.limparMedidas();
      ligado = value === true;
    },
    /** Um minuto do painel: { t, cpu, mem, ... }. O que não foi medido vem null e não entra. */
    observar(minuto) {
      if (!ligado || !Number.isFinite(minuto?.t)) return;
      const hoje = diaDe(minuto.t);
      if (hoje !== dia) abrir(hoje);
      for (const nome of NOMES) vivos[nome].add(minuto[nome]);
      soltos += 1;
      if (soltos >= GRAVA_A_CADA) gravar();
    },
    /** O `sketches` de um dia; undefined se não há medida suficiente. */
    doDia(pedido) {
      if (!ligado) return undefined;
      const todas = pedido === dia ? prontas() : outbox.medidas(pedido);
      const boas = Object.entries(todas).filter(([, digest]) => quantos(digest) >= MINIMO);
      return boas.length ? Object.fromEntries(boas) : undefined;
    },
    gravar
  };
}

module.exports = { createMedidas, NOMES, MINIMO };
