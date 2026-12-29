/*
 * Os outros dispositivos: parte de src/drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/outros-dispositivos'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, porIdioma, fmtList } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const {
    Oem, PAGES, VIRTUAL_GPU, card, chipMaker, compare, installedOf, monthText, noLatest, nvidiaLine, vendorOf
  } = ctx;
  /* ---------------- Todos os outros dispositivos ---------------- */
  const CLASS_INFO = porIdioma(() => ({
    MOUSE: ['i-driver', t('system.drivers.mouseOuTouchpad')], KEYBOARD: ['i-driver', t('system.drivers.teclado')], HIDCLASS: ['i-game', t('system.drivers.dispositivoEntradaControleMesaDigitalizadora')],
    USB: ['i-driver', t('system.drivers.controladorOuDispositivoUsb')], CAMERA: ['i-eye', t('system.drivers.camera')], IMAGE: ['i-eye', t('system.drivers.cameraOuScanner')], PRINTER: ['i-driver', t('system.drivers.impressora')],
    BIOMETRIC: ['i-user', t('system.drivers.leitorDigitalOuReconhecimentoRosto')], SENSOR: ['i-spark', t('system.drivers.sensoresLuzMovimentoOrientacaoTela')], MONITOR: ['i-win', t('system.drivers.monitorCoresTaxasAtualizacao')],
    SECURITYDEVICES: ['i-chip', t('system.drivers.chipSegurancaTpm')], SMARTCARDREADER: ['i-driver', t('system.drivers.leitorCartao')], PORTS: ['i-driver', t('system.drivers.portaSerialOuAdaptador')],
    FIRMWARE: ['i-chip', t('system.drivers.firmwarePecaAtualizaPelaFerramenta')], DISKDRIVE: ['i-disk', t('system.drivers.disco')], CDROM: ['i-disk', t('system.drivers.leitorCdDvd')],
    WPD: ['i-driver', t('system.drivers.celularCameraOuPlayerConectado')], AUDIOPROCESSINGOBJECT: ['i-sound', t('system.drivers.efeitosAudioEqualizadorSom3d')], XNACOMPOSITE: ['i-game', t('system.drivers.controleVideogame')],
    XBOXCOMPOSITE: ['i-game', t('system.drivers.controleVideogame')], BATTERY: ['i-bolt', t('system.drivers.bateria')], NET: ['i-net', t('system.drivers.redeAdaptadorVirtualVpnOu')],
    MEDIA: ['i-sound', t('system.drivers.audioVideoOuPlacaCaptura')], DISPLAY: ['i-gpu', t('system.drivers.videoTelaVirtualOuTransmissao')], SYSTEM: ['i-chip', t('system.drivers.componentePlaca')],
    HDC: ['i-disk', t('system.drivers.controladorDisco')], SCSIADAPTER: ['i-disk', t('system.drivers.controladorDisco')], BLUETOOTH: ['i-bt', 'Bluetooth.']
  }));
  function otherCards(others, generic, now, support) {
    const seen = new Set();
    const out = [];
    for (const item of others || []) {
      const key = `${String(item.name).toLowerCase()}|${item.version}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const vendor = vendorOf(item);
      const [icon, purpose] = CLASS_INFO[item.cls] || ['i-driver', t('system.drivers.dispositivoPc')];
      const page = vendor?.drivers || (vendor && support?.maker === vendor.name ? support.url : null) || (vendor ? `https://${vendor.host || `www.${vendor.domain}`}/` : null);
      const by = vendor ? t('system.drivers.driver', { name: vendor.name }) : item.provider ? t('system.drivers.driver2', { provider: item.provider }) : '';
      out.push(card({ id: `outro-${item.name}-${item.version}`, icon, source: item, name: item.name, maker: vendor?.name || item.provider || null, purpose: `${purpose} ${by}`.trim(), installed: installedOf(item), ...noLatest(), action: page ? { label: vendor ? t('system.drivers.site', { name: vendor.name }) : t('system.drivers.siteFabricante'), url: page } : null }));
      if (out.length >= 60) break;
    }
    if (Number.isInteger(generic) && generic > 0) out.push(card({ id: 'outros-windows', icon: 'i-win', brand: 'microsoft', plain: true, name: tp('system.drivers.dispositivosUsamDriverProprioWindows', generic), purpose: t('system.drivers.portasUsbMonitorTecladoMouse'), state: 'ok' }));
    return out;
  }

  /* ---------------- Pacotes do fabricante do PC ---------------- */
  const INBOX = /^microsoft\b/i;
  const OEM_TYPE = { dell: 'dell-catalog', hp: 'hpia-ref', lenovo: 'lenovo-catalog', asus: 'asus-api' };
  const OEM_NAME = { dell: 'Dell', hp: 'HP', lenovo: 'Lenovo', asus: 'ASUS', msi: 'MSI', gigabyte: 'GIGABYTE', asrock: 'ASRock', acer: 'Acer' };
  const GROUP_OF = { MEDIA: 'audio', NET: 'rede', BLUETOOTH: 'bluetooth', HDC: 'disco', SCSIADAPTER: 'disco', SYSTEM: 'placa' };
  const GROUP_ICON = { audio: 'i-sound', rede: 'i-net', bluetooth: 'i-bt', disco: 'i-disk', placa: 'i-board', semdriver: 'i-alert', outros: 'i-driver' };
  /** O maior entre os drivers instalados das peças (as que estão sem driver não têm versão). */
  function newestInstalled(devices) {
    let best = null;
    for (const item of devices) if (item.version && (!best || (Oem.compareVersions(item.version, best.version) ?? -1) > 0)) best = item;
    return best;
  }

  /* ---------------- Download direto (o arquivo oficial certo para este PC) ---------------- */
  const MS_DOMAINS = ['aka.ms', 'microsoft.com', 'visualstudio.microsoft.com'];
  // Visual C++ antigos (32 bits), dos links oficiais da Microsoft (Download Center).
  const VC_OLD = {
    2005: 'https://download.microsoft.com/download/8/B/4/8B42259F-5D70-43F4-AC2E-4B208FD8D66A/vcredist_x86.EXE',
    2008: 'https://download.microsoft.com/download/d/d/9/dd9a82d0-52ef-40db-8dab-795376989c03/vcredist_x86.exe',
    2010: 'https://download.microsoft.com/download/1/6/5/165255E7-1014-4D0A-B094-B6A430A6BFFC/vcredist_x86.exe',
    2012: 'https://download.microsoft.com/download/1/6/B/16B06F60-3B20-4FF2-B699-5E9B7962F9AE/VSU_4/vcredist_x86.exe',
    2013: 'https://download.microsoft.com/download/C/C/2/CC2DF5F8-4454-44B4-802D-5EA68D086676/vcredist_x86.exe'
  };
  const CATALOG_HOSTS = ['catalog.sf.dl.delivery.mp.microsoft.com', 'catalog.s.download.windowsupdate.com', 'download.windowsupdate.com'];
  const VC_DLL = { 2005: '80', 2008: '90', 2010: '100', 2012: '110', 2013: '120' };

  function runtimeCards(runtimes, latest, devices) {
    if (!runtimes) return [];
    const out = [];
    const vcState = (v) => (!v ? 'missing' : compare(v.replace(/^v/i, ''), '14.40') < 0 ? 'old' : 'ok');
    for (const [arch, label, url] of [['x64', t('system.drivers.bits64'), PAGES.vc64], ['x86', t('system.drivers.bits32'), PAGES.vc86]]) {
      const v = runtimes.vc?.[arch];
      const state = vcState(v);
      out.push(card({ id: `vc-${arch}`, icon: 'i-box', brand: 'vs', brandAlt: 'microsoft', name: t('system.drivers.visualC', { label }), maker: 'Microsoft', purpose: (arch === 'x86' ? t('system.drivers.quaseTodoJogoMaisAntigo') : t('system.drivers.quaseTodoJogoPrecisaSem')), installed: v ? { version: v.replace(/^v/i, '') } : null, state, note: state === 'old' ? t('system.drivers.versaoAntigaAtualCorrigeFalhas') : null, action: { label: state === 'ok' ? t('system.drivers.baixarMicrosoft') : t('system.drivers.instalarMicrosoft'), url } }));
    }
    const years = new Set((runtimes.uninstall || []).map((item) => (/Visual C\+\+ (\d{4})/i.exec(item.name) || [])[1]).filter(Boolean));
    const old = ['2005', '2008', '2010', '2012', '2013'];
    const have = old.filter((year) => years.has(year));
    // Os que faltam, um cartão cada, com o arquivo oficial da Microsoft (32 bits: é o que os jogos antigos usam).
    for (const year of old.filter((y) => !years.has(y))) {
      out.push(card({ id: `vc-${year}`, icon: 'i-box', brand: 'vs', brandAlt: 'microsoft', name: t('system.drivers.visualC32Bits', { year }), maker: 'Microsoft', purpose: t('system.drivers.soInstaleJogoAntigoPedir', { dll: VC_DLL[year] }), state: 'optional', action: { label: t('system.drivers.paginaMicrosoft'), url: PAGES.vcOld } }));
    }
    out.push(card({ id: 'vc-antigos', icon: 'i-box', brand: 'vs', brandAlt: 'microsoft', name: t('system.drivers.visualCAntigos20052013'), maker: 'Microsoft', purpose: have.length < old.length ? t('system.drivers.jogosAntigosAindaPedemEstas') : t('system.drivers.jogosAntigosAindaPedemEstas2'), installed: have.length ? { version: have.join(', ') } : null, state: have.length === old.length ? 'ok' : 'optional', note: null, action: { label: t('system.drivers.paginaMicrosoft'), url: PAGES.vcOld } }));
    const dx = runtimes.dx || {};
    const dxOk = dx.d3dx9 && dx.xinput13;
    const falta = [!dx.d3dx9 && 'd3dx9_43.dll', !dx.xinput13 && 'xinput1_3.dll'].filter(Boolean);
    out.push(card({ id: 'directx9', icon: 'i-game', brand: 'directx', brandAlt: 'microsoft', name: t('system.drivers.directx9ComponentesAntigos'), maker: 'Microsoft', purpose: t('system.drivers.windowsJaTrazDirectx12'), installed: dxOk ? { version: 'instalado', get label() { return t('system.drivers.instalado'); } } : null, state: dxOk ? 'ok' : 'missing', note: dxOk ? null : tp('system.drivers.faltamArquivos', falta.length, { files: fmtList(falta) }), action: { label: dxOk ? t('system.drivers.instaladorMicrosoft') : t('system.drivers.instalarMicrosoft'), url: PAGES.directx } }));
    // .NET (para programas, launchers e mods): o mais alto de cada versão instalada contra o índice oficial.
    const byChannel = {};
    for (const v of runtimes.desktop || []) { const channel = v.split('.').slice(0, 2).join('.'); if (!byChannel[channel] || compare(v, byChannel[channel]) > 0) byChannel[channel] = v; }
    for (const [channel, v] of Object.entries(byChannel).sort((a, b) => compare(b[0], a[0])).slice(0, 3)) {
      const info = latest?.dotnet?.[channel];
      const newer = info && compare(info.latest, v) > 0;
      const eol = info?.phase === 'eol';
      out.push(card({ id: `dotnet-${channel}`, icon: 'i-box', brand: 'dotnet', brandAlt: 'microsoft', name: `.NET ${channel} Desktop Runtime`, maker: 'Microsoft', purpose: t('system.drivers.programasLaunchersFerramentasModsFeitos'), installed: { version: v }, latest: info ? { version: info.latest } : null, state: newer ? 'update' : info ? 'ok' : 'check', note: eol ? (info.eol ? t('system.drivers.microsoftEncerrouSuporteNetData', { channel, date: monthText(info.eol) }) : t('system.drivers.microsoftEncerrouSuporteNet', { channel })) : null, action: { label: newer ? t('system.drivers.baixarMicrosoft') : t('system.drivers.paginaMicrosoft'), url: PAGES.dotnet(channel) } }));
    }
    if (runtimes.netfx) {
      const v = runtimes.netfx >= 533320 ? '4.8.1' : runtimes.netfx >= 528040 ? '4.8' : runtimes.netfx >= 461808 ? '4.7.2' : '4.7 ou anterior'; // código guardado no histórico; o texto da tela é o `label`
      out.push(card({ id: 'netfx', icon: 'i-box', brand: 'dotnet', brandAlt: 'microsoft', name: '.NET Framework', maker: 'Microsoft', purpose: t('system.drivers.programasMaisAntigosWindowsAlguns'), installed: { version: v, label: runtimes.netfx >= 461808 ? null : t('system.drivers.net47OuAnterior') }, state: runtimes.netfx >= 528040 ? 'ok' : 'old', action: { label: t('system.drivers.paginaMicrosoft'), url: PAGES.netfx } }));
    }
    const hasGpuDriver = devices.some((item) => item.cls === 'DISPLAY' && !VIRTUAL_GPU.test(item.name));
    out.push(card({ id: 'vulkan', icon: 'i-gpu', brand: 'vulkan', brandAlt: 'khronos', name: 'Vulkan', maker: 'Khronos', purpose: t('system.drivers.usadoVariosJogosEmuladoresVem'), installed: runtimes.vulkan ? { version: runtimes.vulkan } : null, state: runtimes.vulkan ? 'ok' : hasGpuDriver ? 'optional' : 'missing', note: runtimes.vulkan ? null : t('system.drivers.reinstalarDriverVideoFabricanteTraz') }));
    if (devices.some((item) => item.cls === 'DISPLAY' && chipMaker(item) === 'NVIDIA')) {
      const physx = (runtimes.uninstall || []).find((item) => /physx/i.test(item.name));
      out.push(card({ id: 'physx', icon: 'i-spark', brand: 'physx', brandAlt: 'nvidia', name: 'PhysX', maker: 'NVIDIA', purpose: t('system.drivers.fisicaAlgunsJogosPrincipalmenteMais'), installed: physx?.version ? { version: physx.version } : null, state: physx ? 'ok' : 'optional', note: physx ? null : t('system.drivers.naoEncontradoInstaleDriverNvidia'), action: { label: t('system.drivers.siteNvidia'), url: PAGES.nvidia } }));
    }
    return out;
  }
  /*
   * Periféricos gamer: o programa oficial de cada marca (botões, DPI, iluminação e firmware). Eles se atualizam
   * sozinhos, então instalado = em dia. Baixar direto só onde o link oficial é fixo; os outros abrem o site.
   */
  const PERIPHERALS = [
    { key: 'logitech', vid: '046D', name: 'Logitech G HUB', maker: 'Logitech', app: /logitech g hub/i, page: 'https://www.logitechg.com/innovation/g-hub.html',
      file: { url: 'https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe', domains: ['download01.logi.com'], fileName: 'lghub_installer.exe', signers: ['Logitech Inc', 'Logitech Inc.', 'Logitech'] } },
    { key: 'steelseries', vid: '1038', name: 'SteelSeries GG', maker: 'SteelSeries', app: /steelseries gg/i, page: 'https://steelseries.com/gg',
      file: { url: 'https://steelseries.com/gg/downloads/gg/latest/windows', domains: ['steelseries.com', 'steelseriescdn.com'], fileName: 'SteelSeriesGG-Setup.exe', signers: ['SteelSeries ApS'] } },
    { key: 'razer', vid: '1532', name: 'Razer Synapse', maker: 'Razer', app: /razer synapse/i, page: 'https://www.razer.com/synapse-4' },
    { key: 'corsair', vid: '1B1C', name: 'CORSAIR iCUE', maker: 'Corsair', app: /\bicue\b/i, page: 'https://www.corsair.com/us/en/s/downloads' }
  ];
  // Só peça USB/HID (mouse, teclado, fone): um código PCI com o mesmo número não é periférico.
  const PERIPHERAL_CLASS = new Set(['MOUSE', 'KEYBOARD', 'HIDCLASS', 'USB', 'USBDEVICE', 'AUDIOENDPOINT']);
  const vidOf = (item) => {
    for (const h of Array.isArray(item?.hwids) ? item.hwids : []) { const m = /^(?:USB|HID)\\VID_([0-9A-F]{4})/i.exec(String(h)); if (m) return m[1].toUpperCase(); }
    const ids = String(item?.ids || '');
    return /^[0-9A-F]{4}:/.test(ids) && PERIPHERAL_CLASS.has(String(item?.cls || '').toUpperCase()) ? ids.slice(0, 4) : null;
  };
  function peripheralCards(devices, runtimes) {
    const vids = new Set(devices.map(vidOf).filter(Boolean));
    return PERIPHERALS.filter((p) => vids.has(p.vid)).map((p) => {
      const installed = (Array.isArray(runtimes?.uninstall) ? runtimes.uninstall : []).find((item) => p.app.test(String(item?.name || '')));
      return card({
        id: `perif-${p.key}`, icon: 'i-spark', brand: p.key, name: p.name, maker: p.maker,
        purpose: t('system.drivers.programaOficialSeuPerifericoBotoes', { maker: p.maker }),
        installed: installed ? { version: installed.version || null } : null, state: installed ? 'ok' : 'optional',
        note: installed ? t('system.drivers.atualizaSozinhoAtualizaFirmwarePeriferico', { name: p.name }) : t('system.drivers.voceTemPerifericoNaoEsta', { maker: p.maker, name: p.name }),
        action: { label: t('system.drivers.site', { name: p.maker }), url: p.page }
      });
    });
  }
  // O assistente oficial da Intel: detecta e instala os drivers Intel certos para este PC.
  const INTEL_DSA = { url: 'https://dsadata.intel.com/installer', domains: ['dsadata.intel.com', 'downloadmirror.intel.com'], fileName: 'Intel-Driver-and-Support-Assistant-Installer.exe' };
  const hasApp = (runtimes, re) => (Array.isArray(runtimes?.uninstall) ? runtimes.uninstall : []).some((item) => re.test(String(item?.name || '')));
  const INTEL_CARD = /^(rede|bt|video|disco)-|^placa-chipset$/;
  const SIGNER = { nvidia: 'NVIDIA Corporation', microsoft: 'Microsoft Corporation' };
  /** Só https e só o domínio do fabricante (o que vem da internet não é confiável, mesmo já filtrado no processo principal). */
  function official(value, domains) {
    try {
      const url = new URL(String(value || ''));
      const host = url.hostname.toLowerCase();
      return url.protocol === 'https:' && !url.username && !url.password && !url.port && domains.some((d) => host === d || host.endsWith(`.${d}`)) ? url.href : null;
    } catch { return null; }
  }
  const dl = (url, domains, fileName, signer, extra = {}) => {
    const safe = official(url, domains);
    if (!safe) return null;
    const size = extra.size || null;
    // Já em dia: dá para reinstalar, mas o botão fica discreto (não convida a baixar 1 GB à toa).
    const verb = extra.reinstall ? t('system.drivers.reinstalar') : t('system.drivers.baixarInstalar');
    return { url: safe, domains, fileName, signer, ...(extra.sha512 ? { sha512: extra.sha512 } : {}), ...(size ? { size } : {}), primary: !extra.reinstall, label: size ? `${verb} · ${size}` : verb };
  };
  function downloadOf(item, latest, runtimes) {
    // AMD: o servidor dela só libera download que começa no amd.com. A página da AMD abre dentro do Nexo, a pessoa clica
    // no Download dela (o aceite da licença) e o Nexo confere a assinatura e instala.
    if (item.maker === 'AMD' && (item.id.startsWith('video-') || (item.id === 'placa-chipset' && runtimes?.board?.mobile !== true))) {
      const video = item.id.startsWith('video-');
      // Vídeo: um clique (o instalador oficial de detecção da AMD). Chipset: a página abre para escolher a placa-mãe.
      // "Atualizar tudo": só o vídeo que precisa de driver (o em dia não é reinstalado toda vez); chipset nunca (pede escolha).
      const need = item.state === 'missing' || item.state === 'generic';
      return { via: 'amd-site', url: PAGES.amd, domains: ['amd.com'], signers: ['Advanced Micro Devices, Inc.'], kind: 'exe', primary: video || need, bulk: video && need, label: video ? t('system.drivers.instalarMaisNovoAmd') : t('system.drivers.escolherInstalarPelaAmd'), silent: video ? 'amd' : 'detect' };
    }
    if (item.id.startsWith('video-') && item.maker === 'NVIDIA' && (item.state === 'update' || item.state === 'ok')) {
      const line = nvidiaLine(item.name);
      if (line !== 'modern' && line !== 'legacy') return null;
      // Notebook: só o pacote de notebook. Sem ele, nada (o de desktop não serve).
      const top = runtimes?.board?.mobile === true ? latest?.nvidiaNotebook?.[line] : latest?.nvidia?.[line];
      if (!top?.download || !/^\d{3}\.\d{2}$/.test(String(top.version || ''))) return null;
      return dl(top.download, ['nvidia.com'], `nvidia-${top.version}.exe`, SIGNER.nvidia, { size: top.size, reinstall: item.state === 'ok' });
    }
    if ((item.id === 'vc-x64' || item.id === 'vc-x86') && (item.state === 'missing' || item.state === 'old')) {
      const arch = item.id.slice(3);
      return dl(arch === 'x64' ? PAGES.vc64File : PAGES.vc86File, MS_DOMAINS, `vc_redist.${arch}.exe`, SIGNER.microsoft);
    }
    // Peça sem driver e sem fabricante conhecido: o .cab do Catálogo da Microsoft (último recurso).
    const fromCatalog = item.id.startsWith('pnp-') && item.state === 'missing' ? latest?.catalog?.items?.[item.id.slice(4)] : null;
    if (fromCatalog) {
      const ids = /([0-9A-F]{4}):([0-9A-F]{4})$/i.exec(item.id);
      const tag = ids ? `${ids[1]}-${ids[2]}`.toLowerCase() : String(item.name || 'driver').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'driver';
      const base = dl(fromCatalog.url, CATALOG_HOSTS, `catalogo-${tag}.cab`, null);
      if (!base) return null;
      const { signer, ...rest } = base;
      return { ...rest, signers: ['Microsoft Corporation'], kind: 'cab', label: t('system.drivers.instalarCatalogoMicrosoft') };
    }
    const perif = /^perif-(\w+)$/.exec(item.id);
    if (perif) {
      const p = PERIPHERALS.find((x) => x.key === perif[1]);
      if (!p?.file || item.state === 'ok') return null;
      const base = dl(p.file.url, p.file.domains, p.file.fileName, null, { reinstall: true });
      if (!base) return null;
      const { signer, ...rest } = base;
      return { ...rest, signers: [...p.file.signers], label: t('system.drivers.instalar', { name: p.name }) };
    }
    const vcOld = /^vc-(2005|2008|2010|2012|2013)$/.exec(item.id);
    if (vcOld) { const plan = dl(VC_OLD[vcOld[1]], ['download.microsoft.com'], `vcredist-${vcOld[1]}-x86.exe`, SIGNER.microsoft, { reinstall: true }); return plan && { ...plan, label: t('system.drivers.instalarMicrosoft') }; }
    // Peça Intel sem pacote do fabricante do PC: o assistente oficial da Intel (vídeo de notebook fica com o fabricante).
    if (item.maker === 'Intel' && INTEL_CARD.test(item.id) && !(item.id.startsWith('video-') && runtimes?.board?.mobile === true) && !hasApp(runtimes, /Driver & Support Assistant/i)) {
      const known = item.state === 'generic' || item.state === 'missing';
      const plan = dl(INTEL_DSA.url, INTEL_DSA.domains, INTEL_DSA.fileName, 'Intel Corporation', { reinstall: !known });
      return plan && { ...plan, label: t('system.drivers.instalarAssistenteIntel') };
    }
    if (item.id === 'directx9' && item.state === 'missing') return dl(PAGES.directxFile, MS_DOMAINS, 'dxwebsetup.exe', SIGNER.microsoft);
    const net = /^dotnet-(\d+\.\d+)$/.exec(item.id);
    if (net && item.state === 'update') {
      const file = latest?.dotnetFiles?.[net[1]];
      if (!file?.sha512 || !/^[0-9a-f]{128}$/i.test(file.sha512)) return null;
      return dl(file.url, ['microsoft.com', 'dot.net'], `windowsdesktop-runtime-${file.version}-win-x64.exe`, SIGNER.microsoft, { sha512: file.sha512 });
    }
    return null;
  }
  /*
   * O perfil de instalação sem janela de cada plano (nome da tabela de electron/silent-install.cjs; o processo principal
   * confere de novo). null = não roda instalador (pacote só com .inf, como o do Catálogo).
   */
  function silentFor(plan) {
    if (!plan) return null;
    if (plan.silent !== undefined) return plan.silent;
    const name = String(plan.fileName || '');
    const kind = plan.kind || name.split('.').pop().toLowerCase();
    if (kind === 'cab' && Array.isArray(plan.signers) && plan.signers.every((s) => /^Microsoft /.test(s))) return null;
    if (kind === 'msi') return 'msi';
    if (kind === 'zip' || kind === 'cab') return 'detect';
    if (plan.source === 'dell') return 'dell';
    if (plan.source === 'hp') return 'hp';
    if (plan.source === 'lenovo') return 'inno';
    if (/^nvidia-\d/.test(name)) return 'nvidia';
    if (/^vc_redist\./.test(name) || /^windowsdesktop-runtime-/.test(name)) return 'burn';
    const vc = /^vcredist-(\d{4})-x86\.exe$/.exec(name);
    if (vc) return Number(vc[1]) >= 2012 ? 'burn' : `vc${vc[1]}`;
    if (name === 'lghub_installer.exe') return 'lghub';
    if (name === 'dxwebsetup.exe') return 'dxweb';
    return 'detect';
  }
  Object.assign(ctx, {
    CATALOG_HOSTS, GROUP_ICON, GROUP_OF, INBOX, INTEL_CARD, OEM_NAME, OEM_TYPE, dl, downloadOf, hasApp, newestInstalled,
    otherCards, peripheralCards, runtimeCards, silentFor
  });
});
