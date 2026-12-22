/*
 * Processo principal · a Caixa de Vidro (v0.11.18, fatia 18.5d): liga electron/runtime/mente-viva.cjs ao app. As partes
 * seguintes (Cortex, IA, Conversa) contam o que fazem por nx.menteViva; a tela abre e fecha a porta por aqui.
 */
const { app, MessageChannelMain } = require('electron');
const { criarMenteViva } = require('../runtime/mente-viva.cjs');

module.exports = function instalar(nx) {
  const { registerIpcHandler } = nx;
  const viva = criarMenteViva({ MessageChannelMain, testando: () => nx.cortex?.rhythm?.()?.testando ?? null });

  registerIpcHandler('mente:abrir', async (event) => ({ ok: viva.abrir(event.sender) }));
  registerIpcHandler('mente:agora', async () => viva.agora());
  registerIpcHandler('mente:fechar', async () => ({ ok: viva.fechar() }));
  // Cancelar: a pergunta à IA que está no ar e o teste em andamento (que volta ao original, como sempre).
  registerIpcHandler('mente:cancelar', async () => {
    const perguntas = viva.cancelar();
    const teste = await nx.cortex.cancelActive();
    return { ok: perguntas > 0 || teste === true };
  });
  app.on('browser-window-created', (_event, win) => {
    win.on('hide', viva.saiu);
    win.on('minimize', viva.saiu);
    win.on('show', viva.voltou);
    win.on('restore', viva.voltou);
  });

  /** O que o Cortex conta, com a frase recontada no idioma da tela (idioma.cjs). */
  const viver = (evento) => viva.ver(nx.narrarEvento(evento));
  Object.assign(nx, { menteViva: viva, viver });
};
