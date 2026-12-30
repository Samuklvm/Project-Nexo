/*
 * A página de Drivers no Linux: parte de src/drivers.js (v0.11.21). Recebe o que electron/drivers/linux-engine.cjs leu e devolve o mesmo
 * modelo de build(): grupos, cartões e resumo. O Nexo não instala nada aqui: o cartão diz o que fazer e dá o comando para copiar.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/linux'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { GROUPS, card, sortItems } = ctx;
  const frase = (...partes) => partes.filter(Boolean).join(' ');

  const ICONE = { video: 'i-gpu', rede: 'i-net', audio: 'i-sound', disco: 'i-disk', usb: 'i-usb' };
  const PARA_QUE = { video: 'linuxPecaVideo', rede: 'linuxPecaRede', audio: 'linuxPecaAudio', disco: 'linuxPecaDisco', usb: 'linuxPecaUsb' };
  const doPadrao = (id) => { const g = GROUPS.find((x) => x.id === id); return { id, title: g.title, icon: g.icon }; };
  const GRUPOS = () => [
    { id: 'semdriver', title: t('system.drivers.linuxSemDriver'), icon: 'i-alert', hint: t('system.drivers.linuxSemDriverDica') },
    { ...doPadrao('video'), hint: t('system.drivers.linuxVideoDica') },
    { id: 'pacotes', title: t('system.drivers.linuxPacotes'), icon: 'i-box', hint: t('system.drivers.linuxPacotesDica') },
    { id: 'modulos', title: t('system.drivers.linuxModulos'), icon: 'i-chip', hint: t('system.drivers.linuxModulosDica') },
    { id: 'firmware', title: 'Firmware', icon: 'i-board', hint: t('system.drivers.linuxFirmwareDica') },
    ...['rede', 'audio', 'disco'].map((id) => ({ ...doPadrao(id), hint: t('system.drivers.linuxVemDoKernel') }))
  ];
  const COMANDOS = { apt: 'sudo apt update && sudo apt full-upgrade', dnf: 'sudo dnf upgrade', zypper: 'sudo zypper update', pacman: 'sudo pacman -Syu' };

  /** "Navi 32 [Radeon RX 7800 XT]" → "Radeon RX 7800 XT": na placa de vídeo, o nome que a pessoa conhece vem entre colchetes. */
  const nomeDa = (p) => (p.tipo === 'video' && /\[([^\]]+)\]\s*$/.exec(p.nome)?.[1]) || p.nome || p.ids;
  /** Os pacotes que trazem o driver de cada placa: aparecem no cartão dela, e não de novo no cartão dos pacotes. */
  const DA_NVIDIA = /^(lib|lib32-|akmod-|kmod-|xserver-xorg-video-|xorg-x11-drv-)?nvidia/;
  const DO_MESA = /^(lib32-)?mesa|^lib(gl1-mesa|gbm|egl-mesa|glx-mesa)|^(lib32-)?vulkan-(radeon|intel|nouveau)/;
  const doVideo = (p) => (p.driver === 'nvidia' ? DA_NVIDIA : DO_MESA);

  function cartaoDaPeca(p, dados) {
    const base = { id: `lin-${p.slot}`, icon: ICONE[p.tipo], name: nomeDa(p), maker: p.fabricante, source: { name: nomeDa(p), provider: p.fabricante, ids: p.ids }, purpose: t(`system.drivers.${PARA_QUE[p.tipo]}`) };
    if (!p.driver) {
      const conhecido = p.modulos[0];
      return ['semdriver', card({ ...base, state: 'missing', note: conhecido ? t('system.drivers.linuxDriverNaoLigou', { modulo: conhecido }) : t('system.drivers.linuxSemDriverNota', { codigo: p.ids }) })];
    }
    const item = card({ ...base, state: 'ok', installed: { version: p.driver } });
    if (p.tipo === 'video') video(item, p, dados);
    return [p.tipo, item];
  }
  function video(item, p, { nvidia, pacotes }) {
    const novos = pacotes?.novos ?? [];
    if (p.driver === 'nvidia' && nvidia) item.installed = { version: nvidia };
    if (p.driver === 'nouveau') { item.state = 'optional'; item.note = t('system.drivers.linuxNouveau'); return; }
    const meus = novos.filter((n) => doVideo(p).test(n.nome));
    if (!meus.length) return;
    item.state = 'update';
    item.latest = { version: meus[0].para };
    if (p.driver !== 'nvidia' && meus[0].de) item.installed = { version: meus[0].de };
    item.note = t('system.drivers.linuxVemNosPacotes', { pacote: meus[0].nome });
    item.comando = COMANDOS[pacotes.gerenciador];
  }

  function cartaoDosPacotes({ gerenciador, novos: todos }, placas) {
    const novos = todos.filter((n) => !placas.some((p) => p.driver !== 'nouveau' && doVideo(p).test(n.nome)));
    const base = { id: 'lin-pacotes', icon: 'i-box', name: t('system.drivers.linuxPacotesNome'), purpose: t('system.drivers.linuxPacotesPara'), plain: true };
    if (gerenciador === 'imagem') return card({ ...base, state: 'ok', note: t('system.drivers.linuxImagem') });
    if (!novos.length) return card({ ...base, state: 'ok', note: t(todos.length ? 'system.drivers.linuxOutrosEmDia' : 'system.drivers.linuxPacotesEmDia') });
    const item = card({ ...base, state: 'update', note: t('system.drivers.linuxPacotesNovos'), extra: novos.map((n) => (n.de ? `${n.nome}: ${n.de} → ${n.para}` : `${n.nome}: ${n.para}`)) });
    return Object.assign(item, { comando: COMANDOS[gerenciador] });
  }

  /** O módulo tem de existir para o kernel de agora e para o do próximo reinício; sem isso, a peça para de funcionar. */
  function cartaoDoModulo(m, { kernel, kernelNovo, trocado }) {
    const semEste = !m.neste && !trocado;
    const semNovo = m.noNovo === false;
    const item = card({ id: `lin-dkms-${m.nome}`, icon: 'i-chip', name: m.nome, source: { name: m.nome, provider: m.nome, ids: '' }, purpose: t('system.drivers.linuxModuloPara'), installed: { version: m.versao }, state: semEste || semNovo ? 'problem' : 'ok',
      note: semEste ? t('system.drivers.linuxModuloSemEste', { kernel }) : semNovo ? t('system.drivers.linuxModuloSemNovo', { kernel: kernelNovo }) : null });
    return Object.assign(item, semEste || semNovo ? { comando: `sudo dkms autoinstall -k ${semEste ? kernel : kernelNovo}` } : {});
  }
  const cartaoDoKernel = ({ kernel, kernelNovo }) => card({ id: 'lin-kernel', icon: 'i-chip', name: t('system.drivers.linuxKernel'), purpose: t('system.drivers.linuxKernelPara'), installed: { version: kernel }, latest: kernelNovo ? { version: kernelNovo } : null, state: 'ok', note: kernelNovo ? t('system.drivers.linuxKernelReinicie') : null });

  function cartoesDeFirmware({ estado, aparelhos }) {
    const fwupd = { id: 'lin-fwupd', icon: 'i-board', name: 'fwupd', purpose: t('system.drivers.linuxFwupdPara'), plain: true };
    if (estado === 'ausente') return [card({ ...fwupd, state: 'optional', note: t('system.drivers.linuxFwupdAusente') })];
    const cartoes = aparelhos.map((a) => {
      const item = card({ id: `lin-fw-${a.id}`, icon: a.placaMae ? 'i-board' : 'i-chip', name: a.nome, maker: a.fabricante, source: { name: a.nome, provider: a.fabricante, ids: '' }, purpose: t(a.placaMae ? 'system.drivers.linuxFirmwarePlaca' : 'system.drivers.linuxFirmwarePeca'),
        installed: { version: a.versao }, latest: a.nova ? { version: a.nova } : null, state: a.nova ? 'update' : estado === 'ok' ? 'ok' : 'check',
        note: frase(a.nova && a.placaMae ? t('system.drivers.linuxFirmwareCuidado') : null, a.falhou ? t('system.drivers.linuxFirmwareFalhou') : null) || null });
      return Object.assign(item, a.nova && /^[\w-]+$/.test(a.id) ? { comando: `fwupdmgr update ${a.id}` } : {});
    });
    return estado === 'falhou' ? [card({ ...fwupd, state: 'check', note: t('system.drivers.linuxFwupdFalhou') }), ...cartoes] : cartoes;
  }

  function doLinux(dados, now = Date.now()) {
    const placas = (dados.pecas ?? []).filter((p) => p.tipo === 'video' && p.driver);
    const items = { pacotes: dados.pacotes ? [cartaoDosPacotes(dados.pacotes, placas)] : [], modulos: [cartaoDoKernel(dados), ...(dados.modulos ?? []).map((m) => cartaoDoModulo(m, dados))], firmware: cartoesDeFirmware(dados.firmware) };
    const vistas = new Set(); // quatro controladores USB iguais são um cartão só
    (dados.pecas ?? []).forEach((p) => {
      const igual = [p.tipo, p.ids, p.driver].join('|');
      if (vistas.has(igual) || (p.tipo === 'usb' && p.driver)) return;
      vistas.add(igual);
      const [grupo, item] = cartaoDaPeca(p, dados);
      items[grupo] = [...(items[grupo] ?? []), item];
    });
    const groups = GRUPOS().map((g) => ({ ...g, items: sortItems(items[g.id] ?? []) })).filter((g) => g.items.length);
    const all = groups.flatMap((g) => g.items);
    const count = (...estados) => all.filter((item) => estados.includes(item.state)).length;
    return { linux: true, groups, summary: { total: all.length, update: count('update'), missing: count('missing', 'problem'), old: 0, generic: 0, ok: count('ok'), check: count('check'), oem: 0 },
      support: null, oem: null, anteriores: [], catalogPending: false, windowsUpdate: null, fabricantesPending: false, online: dados.firmware.estado === 'ok', at: dados.at || now };
  }
  Object.assign(ctx, { doLinux });
});
