/*
 * O driver que estava antes, nos cartões: parte de src/drivers.js (v0.11.21, item 52).
 *  - `item.anterior` = { name, versao, at }: há uma cópia guardada de outra versão para a peça do cartão.
 *  - estado 'held': a pessoa voltou desta versão. O cartão deixa de chamar atenção até o fabricante publicar outra.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/anteriores'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { nvidiaVersion } = ctx;
  /** Os nomes das peças que o cartão atualiza. */
  const pecasDe = (item) => [item?.covers, item?.extra].find((nomes) => nomes?.length) || [item?.sourceName].filter(Boolean);

  function comAnterior(item, devices, guardados) {
    if (item.kind === 'oem') return; // a peça tem o próprio cartão, e é nele que fica a volta
    const pecas = pecasDe(item);
    const mudou = (guardado) => pecas.some((nome) => guardado.versoes[nome] && devices.some((d) => d.name === nome && d.version && d.version !== guardado.versoes[nome]));
    const guardado = guardados.find(mudou);
    if (!guardado) return;
    const versao = guardado.versoes[item.sourceName] || guardado.versoes[pecas.find((nome) => guardado.versoes[nome])];
    item.anterior = { name: guardado.name, at: guardado.at, versao: (item.maker === 'NVIDIA' && item.id.startsWith('video-') && nvidiaVersion(versao)) || versao };
  }
  function segurar(item, versao) {
    if (!versao || item.latest?.version !== versao || !['update', 'oem'].includes(item.state)) return;
    item.state = 'held';
    item.note = t('system.drivers.voceVoltouDestaVersao', { versao });
    if (item.download) item.download = { ...item.download, primary: false, label: t('system.drivers.instalarMesmoAssim') };
  }
  function anteriores(items, { devices, guardados, segurados }) {
    for (const lista of Object.values(items)) for (const item of lista) {
      if (Array.isArray(guardados) && guardados.length) comAnterior(item, devices, guardados);
      segurar(item, segurados?.[item.id]);
    }
  }
  Object.assign(ctx, { anteriores, pecasDe });
});
