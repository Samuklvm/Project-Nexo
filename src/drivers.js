/*
 * Página de Drivers: as regras (puras). Recebe o que o processo principal leu (drivers por dispositivo, componentes dos
 * jogos, placa/notebook e as versões mais recentes das fontes oficiais) e monta os grupos e os cartões da página:
 * nome, para que serve, versão instalada e a mais recente, o estado e o botão para o site oficial certo.
 *  - O que o Windows Update tem para a peça entra no cartão dela (drivers/resolver.js), com o arquivo do Catálogo da Microsoft.
 *  - O que a AMD e a Intel publicaram para a peça entra no cartão dela (drivers/fabricantes.js).
 *  - No Linux, o modelo inteiro vem de drivers/linux.js.
 *  - Pacote do fabricante do PC (Dell, HP, Lenovo, ASUS): cartão próprio no grupo da peça, com Baixar; a peça coberta
 *    aponta para ele. Vídeo fica sempre com NVIDIA/AMD/Intel; BIOS só vira aviso.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./vendors.js'), require('./oem.js'), [require('./drivers/versoes-e-sites.js'), require('./drivers/fabricantes.js'), require('./drivers/outros-dispositivos.js'), require('./drivers/download.js'), require('./drivers/resolver.js'), require('./drivers/anteriores.js'), require('./drivers/estados.js'), require('./drivers/ficha.js'), require('./drivers/grupos.js'), require('./drivers/linux.js')]);
  else root.NexoDrivers = factory(root.NexoVendors, root.NexoOem, ['versoes-e-sites', 'fabricantes', 'outros-dispositivos', 'download', 'resolver', 'anteriores', 'estados', 'ficha', 'grupos', 'linux'].map((nome) => root.NexoPartes[`drivers/${nome}`]));
})(typeof self !== 'undefined' ? self : this, function (Vendors, Oem, partes) {
  const ctx = { Oem, Vendors };
  partes.forEach((instalar) => instalar(ctx)); // versoes-e-sites, fabricantes, outros-dispositivos, download, resolver, anteriores, estados, ficha, grupos, linux
  const {
    GROUPS, OEM_NAME, PAGES, STATES, amdDoPC, amdLine, biosNewer, brands, build, bulkNames, chipMaker, compare, constellation,
    coversText, downloadFor, estadoFinal, gameReadyText, headline, historyText, impacto, installOutcome, keepsZone, lerNota, lista,
    monthText, navDot, needsAttention, pecasDe, nvidiaLine, nvidiaVersion, oemLine, phaseText, progressText, runBulk,
    silentFor, sortItems, supportPage, trackHistory, updatePlan, vendorOf, windowsUpdateLine
  } = ctx;
  return { build, pecasDe, silentFor, runBulk, bulkNames, constellation, sortItems, needsAttention, estadoFinal, lista, lerNota, impacto, navDot, gameReadyText, trackHistory, historyText, updatePlan, biosNewer, oemLine, windowsUpdateLine, coversText, OEM_NAME, downloadFor, keepsZone, installOutcome, progressText, phaseText, headline, brands, vendorOf, compare, nvidiaVersion, nvidiaLine, amdLine, amdDoPC, supportPage, chipMaker, monthText, GROUPS, STATES, PAGES };
});
