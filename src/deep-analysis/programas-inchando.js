/*
 * Achados de programas que só acumulam (v0.11.20, item 65). A conta já vem feita de electron/memoria/vazamentos.cjs, em
 * health.inchando; aqui ela vira frase. Parte de src/deep-analysis.js.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/programas-inchando'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtBytes, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { F, finite } = ctx;
  const CHAVE = { memoria: 'cortex.da.incha.memoria', itens: 'cortex.da.incha.itens', desenho: 'cortex.da.incha.desenho', janelas: 'cortex.da.incha.janelas' };
  const MAX = 3;
  const LOGO_H = 6;

  function inchandoFindings(inchando, add) {
    for (const a of (Array.isArray(inchando) ? inchando : []).filter((x) => CHAVE[x?.tipo]).slice(0, MAX)) {
      const ler = a.tipo === 'memoria' ? fmtBytes : (n) => fmtNumber(Math.round(n));
      const logo = finite(a.restam) && a.restam <= LOGO_H;
      add(F(`incha-${a.nome}`, 'fundo', logo ? 'media' : 'baixa', t(a.tipo === 'memoria' ? 'cortex.da.incha.tituloMemoria' : 'cortex.da.incha.tituloItens', { nome: a.nome }), t('cortex.da.incha.detalhe'), {
        evidence: [
          tp('cortex.da.incha.tempo', Math.max(1, Math.round(a.horas))), t(CHAVE[a.tipo], { de: ler(a.de), agora: ler(a.agora) }),
          a.limite ? t('cortex.da.incha.limite', { limite: fmtNumber(a.limite) }) : null, logo ? tp('cortex.da.incha.restam', Math.max(1, Math.round(a.restam))) : null
        ], confidence: 'media', action: { how: t('cortex.da.incha.como', { nome: a.nome }) }
      }));
    }
  }

  Object.assign(ctx, { inchandoFindings });
});
