/*
 * Achados do SSD lido como um jogo lê (v0.11.20, item 66): quem impede o atalho do DirectStorage e se o SSD aguenta muitos
 * pedidos juntos. A medida vem de electron/deep-scan/ssd.cjs, em diskTest.caminho. Parte de src/deep-analysis.js.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/caminho-do-ssd'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, fmtList, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { F } = ctx;
  const GANHO_MIN = 3; // um SSD simples passa de 5 vezes; um HD fica perto de 1
  const PIOR_MAX_US = 20000;
  const COMO = { 'fvevol.sys': 'cortex.da.ssd.comoBitlocker', 'wof.sys': 'cortex.da.ssd.comoCompactacao' };

  const letras = (volumes) => fmtList(volumes.map((v) => `${v.letra}:`));

  /** Um achado por driver que impede o atalho; "ok" quando ele vale em todo SSD NVMe. Sem resposta do Windows, silêncio. */
  function atalho(volumes, add) {
    const nvme = volumes.filter((v) => v.nvme && v.livre !== null);
    const presos = nvme.filter((v) => !v.livre);
    for (const driver of new Set(presos.map((v) => v.driver))) {
      const dele = presos.filter((v) => v.driver === driver);
      add(F(`ssd-atalho-${driver || 'x'}`, 'disco', 'info', t('cortex.da.ssd.atalhoPreso', { letras: letras(dele) }), t('cortex.da.ssd.atalhoDetalhe'), {
        evidence: [driver ? t('cortex.da.ssd.driver', { driver }) : null, dele[0].motivo ? t('cortex.da.ssd.motivo', { motivo: dele[0].motivo }) : null],
        action: { how: t(COMO[String(driver).toLowerCase()] || 'cortex.da.ssd.comoDriver') }
      }));
    }
    if (nvme.length && !presos.length) add(F('ssd-atalho-ok', 'disco', 'ok', t('cortex.da.ssd.atalhoLivre', { letras: letras(nvme) }), null));
  }

  function juntas({ fila, jogo }, kind, add) {
    const uma = fila?.find((p) => p.juntas === 1);
    const muitas = fila?.at(-1);
    if (!uma || !(muitas.juntas >= 32) || (kind !== 'nvme' && kind !== 'ssd')) return;
    const ponto = (p, chave) => t(chave, { juntas: p.juntas, porSegundo: fmtNumber(p.porSegundo), us: fmtNumber(p.meio), pior: fmtNumber(p.pior) });
    const evidence = [ponto(uma, 'cortex.da.ssd.umaLeitura'), ponto(muitas, 'cortex.da.ssd.muitasLeituras'), jogo ? t('cortex.da.ssd.jogo', { mbs: fmtNumber(jogo.mbs) }) : null];
    const naoCresce = muitas.porSegundo < uma.porSegundo * GANHO_MIN;
    if (naoCresce || muitas.pior > PIOR_MAX_US) {
      add(F('ssd-fila', 'disco', 'baixa', t(naoCresce ? 'cortex.da.ssd.naoCresce' : 'cortex.da.ssd.engasga'), t('cortex.da.ssd.filaDetalhe'), { evidence, confidence: 'media', action: { how: t('cortex.da.ssd.filaComo') } }));
    } else add(F('ssd-fila-ok', 'disco', 'ok', t('cortex.da.ssd.filaBoa'), null, { evidence }));
  }

  /** Numa máquina virtual, o disco é de mentira: nada do que se mede aqui é do SSD. */
  function ssdFindings(caminho, profile, add) {
    if (!caminho || profile.virtual) return;
    atalho(caminho.volumes || [], add);
    const disk = (profile.disks || []).find((item) => item.system) || (profile.disks || [])[0];
    juntas(caminho, disk?.kind, add);
  }

  Object.assign(ctx, { ssdFindings });
});
