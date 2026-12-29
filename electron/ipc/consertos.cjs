/*
 * Processo principal · consertos com um clique (0.11.21, A8 do roteiro). As regras e os textos que rodam com permissão
 * ficam em electron/heal/. Nada daqui começa sozinho: é sempre a pessoa que pede.
 */
const { createIntegridade } = require('../heal/os-integrity.cjs');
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
  Object.assign(nx, { integridade });
};
