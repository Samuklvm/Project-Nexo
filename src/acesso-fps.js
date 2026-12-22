/*
 * A medição de FPS que o serviço de ajustes liberou sozinho (electron/broker/sem-admin.cjs) também entra no Diário, com a
 * volta de sempre: quem desfizer continua com o Nexo do jeito antigo, aberto como administrador.
 */
(function () {
  const bridge = desktopBridge;
  async function anotar() {
    if (!bridge?.fpsServiceGrant || !(await bridge.fpsServiceGrant())) return;
    await NexoI18n.loadLocale(NexoI18n.locale); // os textos podem ainda estar chegando do disco
    Nexo.journal.record({
      actionId: 'perf-log-users', title: NexoI18n.t('system.fpsAccess.title'), risk: 'baixo', reversible: true, before: { member: false }, after: { member: true },
      authorization: NexoI18n.t('system.fpsAccess.authorization'), detail: NexoI18n.t('system.fpsAccess.detail')
    });
    Nexo.emit('journal');
    await bridge.fpsServiceGrant(true);
  }
  window.addEventListener('load', () => { anotar().catch(() => {}); }, { once: true });
})();
