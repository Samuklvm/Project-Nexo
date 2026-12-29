/*
 * Imunidade · a tela presa em 60 Hz (0.11.21, A8). Puro: sem DOM, sem disco, sem relógio. Quem lê é electron/heal/display-guard.cjs.
 *
 * tela({ telas, servico, troca, naBateria }) → { estado, itens, presas: [{ id, nome, hz, hzMax }], troca }, ou null sem nada a dizer.
 * Só fala de quem está nos 60 Hz com que o Windows começa: 120 numa tela de 144 costuma ser escolha (cor de 10 bits, cabo).
 * A tela do notebook na bateria fica de fora: muita gente baixa para 60 Hz de propósito, para durar mais.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoImunidadeTela = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const O = 'imunidade.telas';
  const DE_FABRICA = 62; // 59, 60 ou 61, conforme o monitor
  const VALE = 15; // Hz a mais; menos que isso não se nota

  function tela(lido) {
    const presas = (lido?.telas || []).filter((x) => x.hz <= DE_FABRICA && x.hzMax - x.hz >= VALE && !(x.interna && lido.naBateria))
      .map(({ id, nome, interna, hz, hzMax }) => ({ id, nome: nome || t(`${O}.${interna ? 'doNotebook' : 'semNome'}`), hz, hzMax }));
    if (!presas.length) return null;
    const textos = presas.map(({ nome, hz, hzMax }) => t(`${O}.presa`, { tela: nome, hz, hzMax }));
    if (lido.servico === false) textos.push(t(`${O}.servicoParado`));
    else if (!lido.troca) textos.push(t(`${O}.onde`));
    return { estado: 'info', itens: textos.map((texto) => ({ nivel: 'info', texto })), presas, troca: lido.troca === true && lido.servico !== false };
  }

  return { tela };
}));
