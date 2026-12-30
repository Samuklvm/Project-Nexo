/*
 * Drivers: cada driver do PC com o que ele faz, a versão instalada, a mais recente no site oficial e o botão para lá.
 * As regras ficam em src/drivers.js; a leitura (Windows + fontes oficiais) no processo principal (electron/drivers.cjs).
 * Lê ao abrir a tela pela primeira vez e quando a pessoa pede "Conferir de novo"; nada é instalado pelo Nexo.
 */
(function () {
  const ctx = {}; // as partes (src/view-drivers/) leem e escrevem aqui
  ['base', 'lista', 'copias', 'inspetor', 'doca', 'cartoes-e-backups', 'eventos'].map((nome) => window.NexoPartes[`view-drivers/${nome}`]).forEach((instalar) => instalar(ctx)); // na ordem em que uma parte usa a outra
})();
