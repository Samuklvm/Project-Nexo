/*
 * Imunidade, na sala Saúde · o cartão do aparelho USB travado (0.11.21, A8), com o botão que o reinicia. Quais aparelhos podem
 * ser reiniciados é de sensor-host/UsbTravado.cs; o que dizer, de src/cortex/imunidade-usb.js.
 *
 * window.NexoUsbDoPc = { ler(), botao(usb), clicou(aoMudar) }
 */
(function () {
  const bridge = typeof desktopBridge !== 'undefined' ? desktopBridge : window.nexoDesktop;
  const { t } = window.NexoI18n;
  const O = 'imunidade.usb';
  let ocupado = false;

  async function ler() {
    if (!bridge?.usbVer) return null;
    try { return await bridge.usbVer(); } catch { return null; }
  }

  const botao = (usb) => (usb.pode ? `<button type="button" class="btn sm" data-usb${ocupado ? ' disabled' : ''}>${t(`${O}.${ocupado ? 'reiniciando' : 'reiniciar'}`)}</button>` : '');

  /** aoMudar: lê de novo e redesenha o cartão. */
  async function clicou(aoMudar) {
    if (ocupado) return;
    ocupado = true;
    void aoMudar();
    try {
      const { motivo } = await bridge.usbReiniciar();
      const texto = t(`${O}.resultado.${motivo || 'voltou'}`);
      if (motivo !== 'recusou') recordActivity('usb-reiniciado', texto);
      showToast(texto);
    } catch (error) { showToast(error.message); } finally {
      ocupado = false;
      await aoMudar();
    }
  }

  window.NexoUsbDoPc = { botao, clicou, ler };
})();
