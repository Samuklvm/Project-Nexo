/*
 * Achados das portas USB (v0.11.20, item 8): só para mouse ou teclado que fala com o PC 2.000 vezes por segundo ou mais.
 * Parte de src/deep-analysis.js. O mapa vem de electron/usb-dissector.cjs, em profile.usb.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/portas-usb'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, fmtList, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { F } = ctx;
  const RAPIDO_HZ = 2000;
  const PESADOS = new Set(['camera', 'disco', 'audio', 'rede']);
  const rapido = (a) => a.hz >= RAPIDO_HZ && a.tipos.some((tipo) => tipo === 'mouse' || tipo === 'teclado');
  const nomeDe = (a) => a.nome || t('cortex.da.usb.semNome');
  const nomes = (lista) => fmtList([...new Set(lista.map(nomeDe))].slice(0, 4));

  function usbFindings(usb, add) {
    const aparelhos = Array.isArray(usb?.aparelhos) ? usb.aparelhos : [];
    const [mouse] = aparelhos.filter(rapido).toSorted((a, b) => b.hz - a.hz);
    if (!mouse) return;
    const outros = aparelhos.filter((a) => a !== mouse && !a.hub);
    const vars = { nome: nomeDe(mouse), hz: fmtNumber(mouse.hz) };
    const ficha = t('cortex.da.usb.ritmo', vars);

    const noHub = mouse.pai === null ? [] : outros.filter((a) => a.pai === mouse.pai);
    if (mouse.pai !== null) {
      add(F('usb-mouse-hub', 'windows', noHub.length ? 'media' : 'baixa', t('cortex.da.usb.atrasDeHub', vars), t('cortex.da.usb.atrasDeHubDetalhe'), {
        evidence: [ficha, noHub.length ? t('cortex.da.usb.noMesmoHub', { nomes: nomes(noHub) }) : null], confidence: 'media', action: { how: t('cortex.da.usb.diretoNoPc') }
      }));
      return;
    }
    const pesa = (a) => rapido(a) || a.tipos.some((tipo) => PESADOS.has(tipo));
    const vizinhos = outros.filter((a) => a.controlador === mouse.controlador && pesa(a));
    // Só vale mudar de porta se existe um controlador sem nada pesado; quem já está nele mostra onde ele fica.
    const calmos = Array.from({ length: usb.controladores }, (_, i) => i).filter((i) => i !== mouse.controlador && !outros.some((a) => a.controlador === i && pesa(a)));
    if (vizinhos.length && calmos.length) {
      const guia = outros.find((a) => calmos.includes(a.controlador) && a.nome);
      add(F('usb-mouse-dividido', 'windows', 'baixa', t('cortex.da.usb.dividido', vars), t('cortex.da.usb.divididoDetalhe'), {
        evidence: [ficha, t('cortex.da.usb.noMesmoControlador', { nomes: nomes(vizinhos) })], confidence: 'media',
        action: { how: guia ? t('cortex.da.usb.outraPortaPertoDe', { nome: nomeDe(guia) }) : t('cortex.da.usb.outraPorta') }
      }));
      return;
    }
    add(F('usb-mouse-ok', 'windows', 'ok', t('cortex.da.usb.boaPorta', vars), null));
  }

  /**
   * O mapa para a tela (item 36): [{ n, estado, itens: [{ nome, porta, tipos, hz, hub, rapido, filhos }] }], um por
   * controlador. estado só existe com um mouse ou teclado rápido no PC: onde ele está ('mouse'), onde caberia melhor
   * ('livre') e onde não convém ('pesado').
   */
  function gruposUsb(usb) {
    const aparelhos = Array.isArray(usb?.aparelhos) ? usb.aparelhos : [];
    const temRapido = aparelhos.some(rapido);
    const pesado = (a) => a.tipos.some((tipo) => PESADOS.has(tipo));
    const ramo = (lista, pai, fundo = 0) => lista.filter((a) => a.pai === pai).toSorted((a, b) => (a.porta ?? 0) - (b.porta ?? 0))
      .map((a) => ({ nome: a.nome, porta: a.porta, tipos: a.tipos, hz: a.hz, hub: a.hub, rapido: rapido(a), filhos: a.hub && fundo < 6 ? ramo(lista, a.id, fundo + 1) : [] }));
    return Array.from({ length: usb?.controladores || 0 }, (_, i) => {
      const daqui = aparelhos.filter((a) => a.controlador === i);
      const livre = daqui.some(pesado) ? 'pesado' : 'livre';
      const estado = daqui.some(rapido) ? 'mouse' : livre;
      return { n: i + 1, estado: temRapido ? estado : null, itens: ramo(daqui, null) };
    });
  }

  Object.assign(ctx, { gruposUsb, usbFindings });
});
