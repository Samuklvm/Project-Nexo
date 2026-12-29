/*
 * Processo principal · consertos com um clique (0.11.21, A8 do roteiro). As regras e os textos que rodam com permissão
 * ficam em electron/heal/. Nada daqui começa sozinho: é sempre a pessoa que pede.
 */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSomLinux, createSomWindows, lerEstadoDoWireplumber } = require('../heal/audio-heal.cjs');
const { createIntegridade } = require('../heal/os-integrity.cjs');
const { linuxTool } = require('../system-path.cjs');
const { t } = require('../../src/i18n.js');

const GUARDADO = 'consertos.windows';

module.exports = function instalar(nx) {
  const { registerIpcHandler } = nx;

  // ---- Os arquivos do próprio Windows (item 48: sair do círculo do Windows Update) ----
  const integridade = createIntegridade({
    elevate: nx.elevate,
    guardado: () => nx.abrirEstado().load(GUARDADO)?.value ?? null, guardar: (feito) => nx.abrirEstado().save(GUARDADO, feito)
  });
  registerIpcHandler('consertos:ver', async () => ({ windows: integridade.estado() }));
  registerIpcHandler('consertos:windows', async (_event, modo) => {
    if (process.platform !== 'win32') throw new Error(t('imunidade.update.soWindows'));
    if (nx.medindo()) throw new Error(t('imunidade.conserto.medindo'));
    await nx.yieldCortex();
    nx.healthState.running = true; // o Cortex não começa a manutenção dele em cima
    try {
      const feito = await integridade.consertar(modo);
      if (['reparou', 'sadio', 'sobrou', 'sem-certeza'].includes(feito.resultado)) nx.cortex.observeHealth({ skill: 'sfc', target: null, ok: true, code: 0, resumo: t('system.manutencao.concluida') }, 'pessoa');
      return feito;
    } finally { nx.healthState.running = false; }
  });

  // ---- O som que parou e o microfone do fone Bluetooth ----
  const estadoDoWireplumber = async () => {
    const pasta = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
    return lerEstadoDoWireplumber(await fs.readFile(path.join(pasta, 'wireplumber', 'default-nodes'), 'utf8').catch(() => ''));
  };
  const som = process.platform === 'win32'
    ? createSomWindows({ elevate: nx.elevate, coletor: async (args) => (await nx.runCode(nx.coletor, args, 15000)).stdout })
    : createSomLinux({ run: nx.runCode, ferramenta: linuxTool, estadoDoWireplumber });
  registerIpcHandler('som:ver', () => som.ler());
  registerIpcHandler('som:reiniciar', () => som.reiniciar());
  registerIpcHandler('som:microfone', (_event, id) => som.usarMicrofone(String(id)));
  Object.assign(nx, { integridade });
};
