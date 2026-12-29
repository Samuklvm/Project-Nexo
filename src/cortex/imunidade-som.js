/*
 * Imunidade · o som e o microfone (0.11.21, A8). Puro: sem DOM, sem disco, sem relógio. Quem lê é electron/heal/audio-heal.cjs.
 *
 * som({ servico, microfone }) → { estado, itens, servico, microfone }, ou null quando este PC não disse nada.
 * O microfone do fone Bluetooth como padrão é só um aviso ("vale saber"): muita gente quer mesmo falar por ele.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./imunidade-pecas.js'));
  else root.NexoImunidadeSom = factory(root.NexoImunidadePecas);
}(typeof self !== 'undefined' ? self : this, (Pecas) => {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const O = 'imunidade.som';
  const NIVEL = { ok: 'ok', parado: 'atencao', desativado: 'info' };

  function som(lido) {
    if (!lido?.servico && !lido?.microfone?.atual) return null;
    const { servico, microfone } = lido;
    const itens = [];
    if (NIVEL[servico]) itens.push({ nivel: NIVEL[servico], texto: t(`${O}.servico.${servico}`) });
    if (microfone?.preso) {
      const { atual, para } = microfone;
      itens.push({ nivel: 'info', texto: `${t(`${O}.fone.preso`, { fone: atual.nome })} ${para ? t(`${O}.fone.outro`, { microfone: para.nome }) : t(`${O}.fone.semOutro`)}` });
    }
    return { estado: Pecas.pior(itens), itens, servico, microfone };
  }

  return { som };
}));
