/*
 * Imunidade · o aparelho USB que o Windows parou (0.11.21, A8). Puro: sem DOM, sem disco, sem relógio. Quem lê é
 * electron/heal/usb-reset.cjs.
 *
 * usb([{ nome, pode }]) → { estado, itens, pode }, ou null quando não há nenhum travado. pode: há um que dá para reiniciar.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoImunidadeUsb = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const O = 'imunidade.usb';

  function usb(lista) {
    if (!lista?.length) return null;
    const itens = lista.map(({ nome, pode }) => ({ nivel: 'atencao', texto: t(`${O}.${pode ? 'travado' : 'tirar'}`, { aparelho: nome || t(`${O}.semNome`) }) }));
    return { estado: 'atencao', itens, pode: lista.some((x) => x.pode) };
  }

  return { usb };
}));
