/*
 * Cortex · o grafo dos incidentes (v0.11.20, item 20). A Caixa-Preta, o pulso e o Windows veem coisas que os minutos não
 * guardam: a memória de vídeo transbordou, um driver segurou o processador, dois programas esperaram um pelo outro.
 * Cada uma é um nó do mapa de relações (src/cortex/relations.js dá o nome), ligado ao que sentimos na tela.
 *
 * O nó só entra no mapa de um PC depois que ESTE PC mostrou aquilo (o mesmo que a análise profunda faz com
 * driver_antigo): sem isso, toda travada nasceria com quinze suspeitas que ninguém viu. Ver junto não prova nada: a
 * ligação entra como "observada" e só um experimento a promove.
 *
 * Puro: sem disco e sem relógio.
 */
'use strict';

const { makeEdge } = require('./relations.js');

/** O que cada sinal de um incidente (caixapreta.js, marcas.cjs) mostra. Fora daqui: sinais que não apontam causa. */
const NO_DO_SINAL = Object.freeze({
  vram: 'vram_spill', 'vram-saiu': 'vram_spill',
  audio: 'dpc_latency', irq: 'dpc_latency', 'driver-soma': 'dpc_latency', 'irq-nucleo': 'dpc_latency',
  'softirq-rede': 'dpc_latency', 'softirq-disco': 'dpc_latency', 'softirq-outro': 'dpc_latency',
  mouse8k: 'usb_8khz', 'usb-lento': 'usb_8khz',
  impasse: 'wct_deadlock', 'travado-por': 'wct_deadlock',
  pcie: 'pcie_replay', 'conexao-lenta': 'pcie_replay',
  shader: 'shader_novo', 'shader-novo': 'shader_novo',
  'disco-lento': 'disco_espera', 'espera-disco': 'disco_espera', 'psi-io': 'disco_espera',
  pagina: 'page_faults', 'espera-memoria': 'page_faults', 'psi-memory': 'page_faults',
  dwm: 'compositor', compositor: 'compositor', desvio: 'compositor',
  whea: 'whea_erro', 'pc-parou': 'pausa_firmware', ftpm: 'pausa_firmware', 'medidor-alheio': 'medidor_alheio',
  'quadro-jogo': 'quadro_cpu', 'quadro-gpu': 'gpu', 'espera-video': 'gpu', 'psi-cpu': 'cpu',
  freio: 'clock_queda', programa: 'programa_pesado', driver: 'driver_antigo'
});

/** Nó → o quanto ele costuma explicar uma travada, antes de qualquer prova. */
const PESO = Object.freeze({
  vram_spill: 0.7, wct_deadlock: 0.7, whea_erro: 0.6, dpc_latency: 0.6, disco_espera: 0.6, shader_novo: 0.6, pcie_replay: 0.5,
  pausa_firmware: 0.5, quadro_cpu: 0.5, compositor: 0.4, medidor_alheio: 0.4, usb_8khz: 0.3
});
/** O que costuma estar por trás de cada nó, e o teste do laboratório que cai junto com ele. */
const RAIZES = Object.freeze({
  vram_spill: [['gpu', 'vram_spill', 'causa', 0.4]],
  dpc_latency: [['driver_antigo', 'dpc_latency', 'causa', 0.6], ['usb_8khz', 'dpc_latency', 'causa', 0.3], ['dpc_latency', 'bench:latency', 'afeta', 0.5]],
  wct_deadlock: [['programa_pesado', 'wct_deadlock', 'causa', 0.4]],
  pcie_replay: [['ajuste:aspm', 'pcie_replay', 'afeta', 0.4]],
  disco_espera: [['programa_pesado', 'disco_espera', 'causa', 0.4], ['disk', 'disco_espera', 'causa', 0.4], ['disco_espera', 'bench:disk', 'afeta', 0.6]],
  compositor: [['programa_pesado', 'compositor', 'causa', 0.4]],
  whea_erro: [['pcie_replay', 'whea_erro', 'causa', 0.4]],
  quadro_cpu: [['cpu', 'quadro_cpu', 'causa', 0.6], ['clock_queda', 'quadro_cpu', 'causa', 0.5]],
  tela_azul: [['driver_antigo', 'tela_azul', 'causa', 0.6], ['whea_erro', 'tela_azul', 'causa', 0.6]]
});

const SINTOMA_DO_MOTIVO = Object.freeze({ fps: 'quadros_ruins', travadinha: 'travadas', congelou: 'travadas', manual: 'travadas' });
/** Sintomas que só os incidentes guardam (os minutos não têm coluna para eles). */
const SINTOMAS = new Set(['travadas', 'quadros_ruins', 'tela_azul']);
const DOS_INCIDENTES = new Set([...Object.keys(PESO), 'page_faults']);

/** Medida do pulso que mudou de patamar → sintoma. `sobe: false` = o problema é cair. */
const SINTOMA_DA_MEDIDA = Object.freeze({
  temp: 'temp', cpuTemp: 'temp_cpu', clockRatio: 'clock_queda', cpu: 'cpu', mem: 'mem', gpu: 'gpu',
  dpc: 'dpc_latency', intr: 'dpc_latency', vramShr: 'vram_spill', dwmCpu: 'compositor', dwmGpu: 'compositor'
});
const CAI = new Set(['clockRatio']);

/** Os nós que um incidente mostra, sem repetir. sinais: [{ id }]. */
const nosDe = (sinais) => [...new Set((Array.isArray(sinais) ? sinais : []).map((s) => s && Object.hasOwn(NO_DO_SINAL, s.id) && NO_DO_SINAL[s.id]).filter(Boolean))];

/** A primeira medida da surpresa que é um problema (temperatura caindo não é): { symptom, medida } ou null. */
function sintomaDaSurpresa(medidas) {
  for (const m of Array.isArray(medidas) ? medidas : []) {
    if (!m || !Object.hasOwn(SINTOMA_DA_MEDIDA, m.campo)) continue;
    if (CAI.has(m.campo) ? m.agora < m.antes : m.agora > m.antes) return { symptom: SINTOMA_DA_MEDIDA[m.campo], medida: m };
  }
  return null;
}

/**
 * Registros 'relacao' que um incidente traz para o mapa: "visto" em nó → sintoma, e as raízes de cada nó novo como
 * semente (ninguém as viu ainda). conhecidas: Set com os ids das arestas do mapa.
 */
function relacoesDe(nos, sintoma, { conhecidas = new Set(), at }) {
  const out = [];
  const tem = new Set(conhecidas);
  const por = (from, to, type, weight, kind) => {
    const edge = makeEdge(from, to, type, weight, kind === 'visto' ? 'caixa-preta' : 'semente');
    const nova = !tem.has(edge.id);
    if (!nova && kind !== 'visto') return;
    tem.add(edge.id);
    out.push({ edgeId: edge.id, kind, at, ...(nova ? { edge } : {}) });
  };
  const daqui = nos.filter((no) => no !== sintoma);
  for (const no of daqui) por(no, sintoma, 'causa', PESO[no] ?? 0.5, 'visto');
  for (const no of [...daqui, sintoma]) for (const [from, to, type, weight] of RAIZES[no] || []) por(from, to, type, weight, 'semente');
  return out;
}
/** O som falhou junto com um driver segurando o processador: vale anotar, mesmo não sendo causa da travada. */
function somCom(sinais, { conhecidas = new Set(), at }) {
  if (!(sinais || []).some((s) => s?.id === 'som') || !nosDe(sinais).includes('dpc_latency')) return [];
  const edge = makeEdge('dpc_latency', 'som_falhou', 'causa', 0.6, 'caixa-preta');
  return [{ edgeId: edge.id, kind: 'visto', at, ...(conhecidas.has(edge.id) ? {} : { edge }) }];
}

module.exports = { DOS_INCIDENTES, NO_DO_SINAL, PESO, RAIZES, SINTOMAS, SINTOMA_DO_MOTIVO, nosDe, relacoesDe, sintomaDaSurpresa, somCom };
