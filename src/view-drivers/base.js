/*
 * Base da página, logos e downloads: parte de src/view-drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/base'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const D = NexoDrivers;
  ctx.model = null;
  ctx.loading = false;
  ctx.failed = false;
  ctx.focus = null;
  /** O cartão aberto no painel de detalhes (null = "Seu PC"). */
  ctx.escolhido = null;
  /** Ícones oficiais já buscados (chave do fabricante → data: URL), guardados enquanto o app está aberto. */
  const logos = {};
  /** Ícones tirados dos programas instalados no PC (Visual C++, .NET, PhysX, DirectX e o pacote de cada fabricante). */
  ctx.localLogos = {};
  ctx.asked = new Set();
  /* Drivers com um clique: o estado de cada download (vem do processo principal, por id do cartão), a chave do ponto de
   * restauração (vale para todos) e os avisos que ficam no cartão depois de instalar. */
  const downloads = new Map();
  const notes = new Map();
  const celebrate = new Set();
  const RESTORE_KEY = 'nexo-drivers-restore';
  const RESTORE_AT_KEY = 'nexo-drivers-restore-at';
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } } };
  ctx.restoreOn = store.get(RESTORE_KEY) !== '0';
  // Instalar sem janelas (ligado): perfis conhecidos rodam escondidos; a primeira vez pede o aceite da licença.
  const SILENT_KEY = 'nexo-drivers-silent';
  const SILENT_OK_KEY = 'nexo-drivers-silent-ok';
  ctx.silentOn = store.get(SILENT_KEY) !== '0';
  const itens = () => ctx.model?.groups.flatMap((g) => g.items) || [];
  const itemDe = (id) => itens().find((x) => x.id === id) || null;
  const nameOf = (id) => itemDe(id)?.name || 'driver';
  // A versão de cada peça na hora do pedido (o "antes" do "mudou mesmo?"; a lista pode ser relida no meio).
  const versionAtRequest = new Map();
  const versionNow = (id) => itemDe(id)?.installed?.version || null;
  const remember = (id) => { if (!versionAtRequest.has(id)) versionAtRequest.set(id, versionNow(id)); };
  ctx.restoreAt = store.get(RESTORE_AT_KEY);
  // "Atualizar tudo" (parte 4): { ids, index, current, done, failed, stop } enquanto roda.
  ctx.bulk = null;
  // Backups dos drivers: a lista vem do processo principal; busy enquanto faz ou restaura.
  ctx.backups = null;
  ctx.backupBusy = '';
  // Projeto 3: histórico das versões de cada driver (só neste PC) e os nomes dos jogos da biblioteca.
  const HISTORY_KEY = 'nexo-drivers-history';
  ctx.history = (() => { try { return JSON.parse(store.get(HISTORY_KEY) || '{}') || {}; } catch { return {}; } })();
  ctx.gameNames = null;
  const filter = { segmento: 'tudo', query: '' };
  const LIVE = new Set(['site', 'queued', 'waiting', 'downloading', 'verifying']);
  const TRABALHANDO = new Set([...LIVE, 'install-queued', 'installing']);
  // Componente: o ícone do próprio programa instalado é o certo; fabricante: o do site oficial, e o do PC na falta dele.
  const COMPONENTS = new Set(['vs', 'dotnet', 'physx', 'directx', 'vulkan']);
  const pick = (key) => (!key ? null : COMPONENTS.has(key) ? ctx.localLogos[key] || logos[key] : logos[key] || ctx.localLogos[key]) || null;

  const groupsBox = () => document.getElementById('drivers-groups');
  /** Botão da página ou da barra de instalação, que vive fora dela. */
  const daPagina = (el) => Boolean(el?.closest('.drivers-view, #drivers-doca'));
  const ico = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  /** O quadrado do ícone: o logotipo oficial do fabricante (quando já veio do site dele) com o ícone da categoria no canto. */
  const tile = (brand, icon, cls = 'driver-ico', alt = null) => {
    const logo = pick(brand) || pick(alt);
    return `<span class="${cls}${logo ? ' has-logo' : ''}"${brand ? ` data-brand="${escapeHtml(brand)}"` : ''}${alt ? ` data-brand-alt="${escapeHtml(alt)}"` : ''}>${logo ? `<img class="driver-logo" src="${escapeHtml(logo)}" alt="" decoding="async" draggable="false" />` : ''}<span class="driver-glyph">${ico(icon)}</span></span>`;
  };
  const timeText = (at) => window.NexoI18n.fmtDate(at, { hour: '2-digit', minute: '2-digit' });
  const suave = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

  const botao = (id, label, attr, cls = 'primary', icon = 'i-down') => `<button class="btn sm ${cls}" type="button" ${attr}="${escapeHtml(id)}">${ico(icon)}${escapeHtml(label)}</button>`;
  const NOME_DO_CANCELAR = { site: 'drivers.fecharSiteAmd', 'install-queued': 'drivers.cancelarInstalacao' };
  /** Conferindo a assinatura não dá para cancelar (é rapidinho): sem botão que não faz nada. */
  const cancelar = (id, phase, comNome = false) => {
    const nome = escapeHtml(t(NOME_DO_CANCELAR[phase] || 'drivers.cancelarDownload'));
    return phase === 'verifying' ? '' : `<button class="btn sm ghost${comNome ? '' : ' dl-cancel'}" type="button" data-driver-cancel="${escapeHtml(id)}" aria-label="${nome}">${ico('i-close')}${comNome ? nome : ''}</button>`;
  };
  const porcento = (dl) => (dl.total ? Math.min(100, (dl.received / dl.total) * 100) : 0);
  /** A barra e o texto de um download, na lista, no painel e na barra de instalação. */
  function barra(item, dl) {
    const pct = porcento(dl);
    const medida = dl.phase === 'downloading' || dl.phase === 'waiting';
    // Esperando o site da AMD: sem porcentagem (ainda não há download), só o brilho de "trabalhando".
    const papel = medida ? ` role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${escapeHtml(t('drivers.downloadDe', { nome: item.name }))}"` : '';
    return `<div class="dl" data-phase="${escapeHtml(dl.phase)}">${dl.phase === 'installed' || dl.phase === 'ready' ? '' : `<div class="dl-bar"${papel}><i data-css="width: ${medida ? pct.toFixed(1) : 100}%"></i></div>`}<span class="dl-text">${escapeHtml(D.phaseText(dl))}</span></div>`;
  }
  function aviso(id) {
    const note = notes.get(id);
    if (!note) return '';
    const deNovo = (rotulo, atributo) => ` <button class="btn sm ghost" type="button" data-driver-install="${escapeHtml(id)}" ${atributo}="1">${rotulo}</button>`;
    return `<p class="dl-note" data-tone="${escapeHtml(note.tone)}">${escapeHtml(note.text)}${note.retry ? deNovo(t('drivers.instalarSemPonto'), 'data-no-restore') : ''}${note.window ? deNovo(t('drivers.instalarComJanela'), 'data-window') : ''}</p>`;
  }
  /** O download guardado de um cartão, enquanto ele ainda diz algo (no Linux quem instala é o sistema). */
  const downloadDe = (item) => { const dl = Nexo.platform === 'linux' ? null : downloads.get(item.id) || null; return dl && D.keepsZone(item, dl, notes.has(item.id)) ? dl : null; };
  /** Botões e barra do download no painel de detalhes, conforme a fase. */
  function downloadZone(item) {
    const dl = downloadDe(item);
    const phase = dl?.phase || 'idle';
    if (phase === 'idle' || phase === 'canceled' || phase === 'error') {
      const erro = phase === 'error' ? `<p class="dl-note" data-tone="bad">${escapeHtml(D.phaseText(dl))}</p>` : aviso(item.id);
      if (!item.download || Nexo.platform === 'linux') return { side: '', below: erro };
      return { side: botao(item.id, phase === 'error' ? t('drivers.tentarNovo') : item.download.label, 'data-driver-download', item.download.primary === false && phase !== 'error' ? 'ghost' : 'primary'), below: erro };
    }
    if (LIVE.has(phase)) return { side: `${phase === 'waiting' ? botao(item.id, t('drivers.baixarMesmoAssim'), 'data-driver-continue', 'ghost') : ''}${cancelar(item.id, phase, true)}`, below: barra(item, dl) };
    if (phase === 'ready') return { side: `${botao(item.id, t('recursos.instalar'), 'data-driver-install', 'primary', 'i-check')}<button class="btn sm ghost" type="button" data-driver-folder="${escapeHtml(item.id)}">${t('settings.data.folder')}</button>`, below: `${barra(item, dl)}${aviso(item.id)}` };
    // Instalando ou já instalado: nada a fazer. Na fila para instalar, ainda dá para desistir.
    return { side: phase === 'install-queued' ? cancelar(item.id, phase, true) : '', below: `${barra(item, dl)}${aviso(item.id)}` };
  }

  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  /**
   * Primeira instalação sem janela: o Nexo diz com todas as letras o que faz no lugar da pessoa (aceitar a licença do
   * fabricante, recusar telemetria onde o instalador deixa). Com janela, o próprio instalador pergunta.
   */
  async function silentConsent() {
    if (!ctx.silentOn || store.get(SILENT_OK_KEY) === '1') return true;
    const ok = await Nexo.confirm({ title: t('drivers.instalarSemJanelas'), body: t('drivers.nexoBaixaSiteOficial'), confirmLabel: t('drivers.instalarSemJanelas2') });
    if (ok) store.set(SILENT_OK_KEY, '1');
    else showToast(t('drivers.semProblemaDesligueChave'));
    return ok;
  }
  /** Driver de disco, firmware ou chip de segurança com o BitLocker ligado: a pessoa confirma que tem a chave antes. Devolve se pode seguir. */
  async function comChave(ids) {
    let pedem = [];
    try { pedem = (await bridge.driversNeedKey(ids)) || []; } catch { /* o processo principal confere de novo na hora de instalar */ }
    if (!pedem.length) return true;
    const items = D.bulkNames(ctx.model, pedem, 8);
    return Nexo.confirm({ title: t('drivers.chaveTitulo'), body: t('drivers.chaveCorpo'), items, confirmLabel: t('drivers.chaveConfirma') });
  }

  Object.assign(ctx, {
    COMPONENTS, D, HISTORY_KEY, LIVE, RESTORE_AT_KEY, RESTORE_KEY, SILENT_KEY, TRABALHANDO, aviso, barra, bridge, botao, cancelar,
    celebrate, comChave, daPagina, downloadDe, downloads, downloadZone, filter, groupsBox, ico, itemDe, itens, logos, nameOf, notes, pick, porcento,
    remember, silentConsent, sleep, store, suave, tile, timeText, versionAtRequest, versionNow
  });
};
