/*
 * Processo principal · download grande na hora certa (v0.11.21, A11; regras em electron/net/bandwidth-guard.cjs). Quem baixa
 * (drivers, modelo da busca por sentido, atualização do Nexo) pergunta aqui.
 */
const { createGuarda, lerMedidaDoLinux, lerMedidaDoWindows } = require('../net/bandwidth-guard.cjs');
const { linuxTool } = require('../system-path.cjs');

module.exports = function instalar(nx) {
  const { runCode } = nx;
  nx.guarda = createGuarda({
    lerMedida: () => (process.platform === 'win32' ? lerMedidaDoWindows(async (args) => (await runCode(nx.coletor, args, 8000)).stdout) : lerMedidaDoLinux(runCode, linuxTool)),
    jogoAberto: () => Boolean(nx.watcher?.current())
  });
};
