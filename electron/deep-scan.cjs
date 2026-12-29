/*
 * Coleta da Análise profunda (somente leitura, sem administrador):
 *  - inventário: processador, placa-mãe, BIOS, pentes de memória e slots, placas de vídeo (VRAM, driver, link PCIe
 *    real), monitores (nome pelo EDID, porta, modo atual e o maior que ele aceita), discos (tipo, barramento, saúde),
 *    controladores NVMe (link PCIe), rede (velocidade do link, Wi-Fi), bateria e Windows;
 *  - saúde: 30 dias de eventos (telas azuis, desligamentos inesperados, erros de hardware WHEA, driver de vídeo que
 *    travou, erros de disco, limite de firmware no processador, programas que fecharam sozinhos), reinício pendente,
 *    inicialização rápida, arquivo de paginação, plano de energia, dispositivos com problema;
 *  - observação: um PowerShell residente que mede, a cada ~3 s, CPU, disco e GPU de cada programa, DPC/interrupções,
 *    falhas de página e fila do disco;
 *  - carga: % do desempenho de cada núcleo e limites do firmware durante o teste.
 * O caminho dos executáveis só serve para reconhecer jogos e NUNCA sai do processo principal.
 * Parâmetros vão por variável de ambiente (números conferidos no script), nunca montando código a partir de texto.
 */
const {
  DRIVERS_SCRIPT, DURING_SCRIPT, lerLimites, outputOf, parseBar1, parseDrivers, parseDuring, parseHealth, parseInventory,
  parseLinks, parseLoadLine, parseObserveLine, parseWlan
} = require('./deep-scan/leitura.cjs');
const {
  HEALTH_SCRIPT, INVENTORY_SCRIPT, LINK_SCRIPT, LOAD_SCRIPT, OBSERVE_SCRIPT, PS_HEAD
} = require('./deep-scan/scripts-windows.cjs');
const { createLinuxCollector, linuxGen, parseEdid, streamScript } = require('./deep-scan/linux.cjs');

module.exports = {
  INVENTORY_SCRIPT, HEALTH_SCRIPT, OBSERVE_SCRIPT, LOAD_SCRIPT, LINK_SCRIPT, DRIVERS_SCRIPT, DURING_SCRIPT, PS_HEAD,
  parseInventory, parseHealth, parseObserveLine, parseLoadLine, parseLinks, parseBar1, lerLimites, parseWlan, parseEdid, parseDrivers, parseDuring, outputOf,
  createLinuxCollector, streamScript, linuxGen
};
