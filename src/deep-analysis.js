/*
 * Análise profunda: as regras. Recebe o perfil das peças (NexoHardware.identify), a saúde do sistema, a observação de
 * 30+ s do que roda por trás e o teste de carga, e devolve achados com evidência, confiança e o que fazer.
 *  - O próprio Nexo, o jogo aberto, os launchers (Steam, Epic…) e os anticheats NUNCA entram como culpados: "o jogo
 *    pesa" não é achado. O que interessa é o que atrapalha POR TRÁS dele.
 *  - O conselho depende do setup: uma B550 com Ryzen 5600G não recebe "placa de vídeo em PCIe 3.0" como defeito (é
 *    limite do processador); uma H410 não recebe "ligue o XMP" (a placa trava a memória).
 *  - Nunca sugere desligar proteção (antivírus, isolamento de núcleo, atualizações de segurança).
 * Funções puras; a coleta fica em electron/deep-scan.cjs e a orquestração em electron/deep-run.cjs.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./hardware-kb.js'), [require('./deep-analysis/etapas.js'), require('./deep-analysis/observacao.js'), require('./deep-analysis/achados.js'), require('./deep-analysis/memoria-e-falhas.js'), require('./deep-analysis/drivers-e-rede.js'), require('./deep-analysis/portas-usb.js'), require('./deep-analysis/programas-inchando.js'), require('./deep-analysis/caminho-do-ssd.js'), require('./deep-analysis/disputa-na-placa.js'), require('./deep-analysis/limites-da-placa.js'), require('./deep-analysis/perfil-e-nota.js')]);
  else root.NexoDeep = factory(root.NexoHardware, ['etapas', 'observacao', 'achados', 'memoria-e-falhas', 'drivers-e-rede', 'portas-usb', 'programas-inchando', 'caminho-do-ssd', 'disputa-na-placa', 'limites-da-placa', 'perfil-e-nota'].map((nome) => root.NexoPartes[`deep-analysis/${nome}`]));
})(typeof self !== 'undefined' ? self : this, function (Hardware, partes) {
  const ctx = { Hardware };
  partes.forEach((instalar) => instalar(ctx)); // etapas, observacao, achados, memoria-e-falhas, drivers-e-rede, perfil-e-nota
  const {
    BACKGROUND, BUGCHECKS, LAB_KNOBS, MIN_TOTAL_MS, NODES, SEVERITY_ORDER, STAGES, bugcheckOf, buildFindings,
    classifyProcess, compareRuns, cpuSensors, diagnose, fingerprintOf, gruposUsb, healthScore, impactOf,
    memoryOverclocked, narrative, needsMoreTime, plan, runRecord, summarizeDrivers, summarizeGpuStress, summarizeLoad,
    summarizeObservation, summarizePings, tjMaxOf
  } = ctx;

  return { NODES, STAGES, gruposUsb, MIN_TOTAL_MS, BUGCHECKS, bugcheckOf, summarizeGpuStress, summarizeDrivers, summarizePings, diagnose, memoryOverclocked, plan, narrative, LAB_KNOBS, classifyProcess, summarizeObservation, needsMoreTime, summarizeLoad, cpuSensors, buildFindings, compareRuns, runRecord, fingerprintOf, healthScore, BACKGROUND, SEVERITY_ORDER, impactOf, tjMaxOf };
});
