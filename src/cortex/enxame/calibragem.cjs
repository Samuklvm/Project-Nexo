/*
 * Cortex · quanto vale o voto de cada IA (v0.11.19, fatia 19.2, item 20). Puro.
 *
 *  - Brier: quando uma IA sugere uma causa, ela diz a chance. Se um teste do Laboratório confirma ou derruba aquela
 *    ligação neste PC, vira um par (chance, acertou). Quem erra dizendo 90% perde mais que quem erra dizendo 40%.
 *  - Conferência: a fração das respostas dela que os verificadores cortaram. Vale desde o primeiro dia, porque um teste
 *    do Laboratório pode levar semanas.
 *  - Assunto (0.11.20): uma IA pode ser boa de memória e ruim de placa de vídeo. O Brier dela num assunto parte do Brier
 *    geral dela e se afasta com os pares daquele assunto.
 *  - Chance corrigida (0.11.20): com histórico, a chance que ela diz passa pelo que os testes mostraram (raciocinio.js).
 *    Corrigida, a que ficar baixa demais não vira suspeita: é o "não sei" do enxame.
 * As duas contas começam no meio (peso 1) e só se afastam com histórico. O voto nunca prova nada: ele só escolhe o que
 * vale testar primeiro.
 */
'use strict';

const Raciocinio = require('../raciocinio.js');

const ACASO = 0.25; // o Brier de quem responde sempre 50%
const FIRMEZA = 10; // pares de mentira no ACASO: um acerto de sorte não muda o voto
const CONFERIDAS = 6;
const PESO = Object.freeze({ min: 0.3, max: 2.5 });
const MAX_MODELOS = 40;
const ASSUNTOS = Object.freeze({
  temperatura: ['temp', 'temp_cpu', 'clock_queda'],
  video: ['gpu', 'quadros_ruins', 'vram_spill', 'pcie_replay', 'shader_novo', 'compositor', 'quadro_cpu'],
  memoria: ['mem', 'page_faults'],
  disco: ['disk', 'disco_espera', 'bench:disk'],
  processador: ['cpu', 'programa_pesado', 'dpc_latency', 'pausa_firmware']
});
const DE_QUEM = new Map(Object.entries(ASSUNTOS).flatMap(([assunto, ids]) => ids.map((id) => [id, assunto])));
const assuntoDe = (sintoma) => DE_QUEM.get(sintoma) || 'outros';
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** ligacoes: arestas do mapa com votos [{ m, p }]; estado(id) -> 'apoiada' | 'derrubada' | ... -> Map(modelo -> pares) */
function paresPorModelo(ligacoes, estado) {
  const pares = new Map();
  for (const e of ligacoes) {
    if (!Array.isArray(e.votos)) continue;
    const s = estado(e.id);
    if (s !== 'apoiada' && s !== 'derrubada') continue;
    for (const v of e.votos) {
      if (typeof v?.m !== 'string' || !finite(v.p)) continue;
      pares.set(v.m, [...(pares.get(v.m) || []), { p: v.p, y: s === 'apoiada' ? 1 : 0, assunto: assuntoDe(e.to) }]);
    }
  }
  return pares;
}

const encolher = (b, para) => ((b.brier || 0) * b.n + para * FIRMEZA) / (b.n + FIRMEZA);

/**
 * conferidas: { [modelo]: { n, cortadas } }; assunto: o do sintoma perguntado (assuntoDe), quando há.
 * -> (modelo) => { peso, brier, n, chance(p) } (chance: a que ela diz, corrigida pelo que os testes mostraram)
 */
function criarPesos(pares, conferidas = {}, assunto = null) {
  return (modelo) => {
    const meus = pares.get(modelo) || [];
    const b = Raciocinio.calibrador(meus);
    const geral = encolher(b, ACASO);
    const encolhido = assunto ? encolher(Raciocinio.brier(meus.filter((x) => x.assunto === assunto)), geral) : geral;
    const c = Object.hasOwn(conferidas, modelo) ? conferidas[modelo] : { n: 0, cortadas: 0 };
    const limpas = (c.n - c.cortadas + CONFERIDAS) / (c.n + CONFERIDAS);
    return { peso: Math.min(PESO.max, Math.max(PESO.min, (ACASO / encolhido) * limpas)), brier: b.brier, n: b.n, chance: (p) => Math.min(0.98, Math.max(0.02, Raciocinio.calibrar(p, b))) };
  };
}

/** Soma o resultado de uma rodada; guarda os modelos usados há menos tempo. resultados: [{ m, cortada }] */
function anotarConferencia(conferidas, resultados, agora) {
  const novo = { ...conferidas };
  for (const { m, cortada } of resultados) {
    const c = Object.hasOwn(novo, m) ? novo[m] : { n: 0, cortadas: 0 };
    novo[m] = { n: c.n + 1, cortadas: c.cortadas + (cortada ? 1 : 0), em: agora };
  }
  return Object.fromEntries(Object.entries(novo).sort((a, b) => (b[1].em || 0) - (a[1].em || 0)).slice(0, MAX_MODELOS));
}

module.exports = { PESO, anotarConferencia, assuntoDe, criarPesos, paresPorModelo };
