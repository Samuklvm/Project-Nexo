/*
 * Base da página, logos e downloads: parte de src/view-drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/base'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const bridge = desktopBridge;
  const D = NexoDrivers;
  ctx.model = null;
  ctx.loading = false;
  ctx.failed = false;
  ctx.focus = null;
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
  // A versão de cada peça na hora do pedido (o "antes" do "mudou mesmo?"; a lista pode ser relida no meio).
  const versionAtRequest = new Map();
  const versionNow = (id) => ctx.model?.groups.flatMap((g) => g.items).find((x) => x.id === id)?.installed?.version || null;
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
  // Projeto 4: filtro "só o que precisa de atenção" (lembrado) e a busca.
  const ATTENTION_KEY = 'nexo-drivers-attention';
  const filter = { attention: store.get(ATTENTION_KEY) === '1', query: '' };
  const LIVE = new Set(['site', 'queued', 'waiting', 'downloading', 'verifying']);
  // Componente: o ícone do próprio programa instalado é o certo; fabricante: o do site oficial, e o do PC na falta dele.
  const COMPONENTS = new Set(['vs', 'dotnet', 'physx', 'directx', 'vulkan']);
  const pick = (key) => (!key ? null : COMPONENTS.has(key) ? ctx.localLogos[key] || logos[key] : logos[key] || ctx.localLogos[key]) || null;

  const groupsBox = () => document.getElementById('drivers-groups');
  const heroBox = () => document.getElementById('drivers-hero');
  const ico = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  /** O quadrado do ícone: o logotipo oficial do fabricante (quando já veio do site dele) com o ícone da categoria no canto. */
  const tile = (brand, icon, cls = 'driver-ico', alt = null) => {
    const logo = pick(brand) || pick(alt);
    return `<span class="${cls}${logo ? ' has-logo' : ''}"${brand ? ` data-brand="${escapeHtml(brand)}"` : ''}${alt ? ` data-brand-alt="${escapeHtml(alt)}"` : ''}>${logo ? `<img class="driver-logo" src="${escapeHtml(logo)}" alt="" decoding="async" draggable="false" />` : ''}<span class="driver-glyph">${ico(icon)}</span></span>`;
  };
  const timeText = (at) => window.NexoI18n.fmtDate(at, { hour: '2-digit', minute: '2-digit' });

  function versionCell(label, info, cls = '') {
    if (!info?.version) return `<div class="${cls}"><dt>${label}</dt><dd class="none">${cls === 'latest' ? t('drivers.semConsulta') : t('drivers.nenhumInstalado')}</dd></div>`;
    return `<div class="${cls}"><dt>${label}</dt><dd>${escapeHtml(info.label || info.version)}${info.month ? ` <small>${escapeHtml(info.month)}</small>` : ''}</dd></div>`;
  }
  /** "Game Ready para X e Y, que você tem instalados" (vídeo NVIDIA). */
  function gameLine(item) {
    const text = D.gameReadyText(item.gameReady);
    if (!text) return '';
    return `<span class="driver-games${item.gameReady.yours?.length ? ' is-yours' : ''}">${ico('i-game')}<span>${escapeHtml(text)}</span></span>`;
  }
  /** "Antes: 566.14 (02/11)": a versão que o driver tinha antes desta. */
  function historyLine(item) {
    const text = D.historyText(ctx.history[item.id]);
    return text ? `<span class="driver-history">${ico('i-clock')}<span>${escapeHtml(text)}</span></span>` : '';
  }
  const oemName = () => D.OEM_NAME[ctx.model?.oem?.oem] || t('drivers.fabricante');
  /** O selo do pacote do fabricante do PC (de onde ele vem). */
  function oemSeal(item) {
    if (item.kind !== 'oem') return '';
    return `<span class="driver-seal">${ico('i-shield')}${escapeHtml(t('drivers.pacoteOficialDe', { marca: oemName() }))}</span>`;
  }
  /** A peça que o pacote do fabricante atualiza: aponta para ele no lugar do botão do site. */
  function covered(item) {
    if (!item.coveredBy) return '';
    return `<span class="driver-covered">${ico('i-check')}<span>${escapeHtml(t('drivers.atualizadoPeloPacoteDe', { marca: oemName() }))}</span><button class="driver-jump" type="button" data-driver-jump="${escapeHtml(item.coveredBy)}">${t('drivers.verPacote')}</button></span>`;
  }
  /** Botões e barra do download direto de um cartão, conforme a fase. */
  function downloadZone(item, dl) {
    const id = escapeHtml(item.id);
    const phase = dl?.phase || 'idle';
    const note = notes.get(item.id);
    const noteHtml = note ? `<p class="dl-note" data-tone="${escapeHtml(note.tone)}">${escapeHtml(note.text)}${note.retry ? ` <button class="btn sm ghost" type="button" data-driver-install="${id}" data-no-restore="1">${t('drivers.instalarSemPonto')}</button>` : ''}${note.window ? ` <button class="btn sm ghost" type="button" data-driver-install="${id}" data-window="1">${t('drivers.instalarComJanela')}</button>` : ''}</p>` : '';
    const button = (label, attr, cls = 'primary', icon = 'i-down') => `<button class="btn sm ${cls}" type="button" ${attr}="${id}">${ico(icon)}${escapeHtml(label)}</button>`;
    if (phase === 'idle' || phase === 'canceled' || phase === 'error') {
      const error = phase === 'error' ? `<p class="dl-note" data-tone="bad">${escapeHtml(D.phaseText(dl))}</p>` : '';
      if (!item.download) return { side: '', below: error || noteHtml };
      return { side: button(phase === 'error' ? t('drivers.tentarNovo') : item.download.label, 'data-driver-download', item.download.primary === false && phase !== 'error' ? 'ghost' : 'primary'), below: error || noteHtml };
    }
    if (LIVE.has(phase)) {
      const pct = dl.total ? Math.min(100, (dl.received / dl.total) * 100) : 0;
      const text = phase === 'downloading' ? D.progressText(dl) : D.phaseText(dl);
      // Esperando o site da AMD: sem barra de porcentagem (ainda não há download), só o brilho de "trabalhando".
      return {
        // Conferindo a assinatura não dá para cancelar (é rapidinho): sem botão que não faz nada.
        side: phase === 'verifying' ? '' : `${phase === 'waiting' ? button(t('drivers.baixarMesmoAssim'), 'data-driver-continue', 'ghost') : ''}<button class="btn sm ghost dl-cancel" type="button" data-driver-cancel="${id}" aria-label="${phase === 'site' ? t('drivers.fecharSiteAmd') : t('drivers.cancelarDownload')}">${ico('i-close')}</button>`,
        below: phase === 'site' ? `<div class="dl" data-phase="site"><div class="dl-bar dl-wait"><i data-css="width: 100%"></i></div><span class="dl-text">${escapeHtml(text)}</span></div>` : `<div class="dl" data-phase="${escapeHtml(phase)}"><div class="dl-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${escapeHtml(t('drivers.downloadDe', { nome: item.name }))}"><i data-css="width: ${phase === 'downloading' || phase === 'waiting' ? pct.toFixed(1) : 100}%"></i></div><span class="dl-text">${escapeHtml(text)}</span></div>`
      };
    }
    if (phase === 'ready') {
      return {
        side: `${button(t('recursos.instalar'), 'data-driver-install', 'primary', 'i-check')}<button class="btn sm ghost" type="button" data-driver-folder="${id}">${t('settings.data.folder')}</button>`,
        below: `<div class="dl" data-phase="ready"><span class="dl-seal">${escapeHtml(D.phaseText(dl))}</span></div>${noteHtml}`
      };
    }
    // Instalando, esperando a vez ou já instalado.
    return { side: '', below: `<div class="dl" data-phase="${escapeHtml(phase)}">${phase === 'installed' ? '' : '<div class="dl-bar"><i data-css="width: 100%"></i></div>'}<span class="dl-text">${escapeHtml(D.phaseText(dl))}</span></div>${noteHtml}` };
  }
  /** O driver que estava antes desta atualização, guardado pelo Nexo na hora de instalar. */
  const parado = () => (ctx.backupBusy || ctx.bulk ? ' disabled' : '');
  const volta = (item) => (item.anterior ? `<button class="btn sm ghost" type="button" data-driver-volta="${escapeHtml(item.id)}"${parado()}>${escapeHtml(t('drivers.voltarPara', { versao: item.anterior.versao }))}</button>` : '');
  /** No Linux quem atualiza é o sistema: o cartão mostra o comando, pronto para copiar. */
  const comando = (item) => (item.comando ? `<span class="driver-comando"><code>${escapeHtml(item.comando)}</code><button class="btn sm ghost" type="button" data-driver-copy="${escapeHtml(item.comando)}" data-comando>${t('drivers.copiarComando')}</button></span>` : '');
  function row(item) {
    const latest = item.latest ? versionCell(t('drivers.maisRecente'), item.latest, 'latest') : '';
    const extra = item.extra?.length ? `<details class="driver-parts"><summary>${item.extra.length === 1 ? t('drivers.verComponente') : t('drivers.verComponentes', { extra: item.extra.length })}</summary><ul>${item.extra.map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul></details>` : '';
    const direct = Boolean(item.download) && Nexo.platform !== 'linux';
    const action = item.action ? `<button class="btn sm${direct ? ' ghost' : item.state === 'update' || item.state === 'missing' ? ' primary' : ''}" type="button" data-driver-url="${escapeHtml(item.action.url)}">${escapeHtml(direct ? t('drivers.siteOficial') : item.action.label)}</button>` : '';
    const dl = Nexo.platform !== 'linux' ? downloads.get(item.id) || null : null;
    // A área do download fica mesmo se o cartão perder o download direto (ex.: virou "Em dia" e precisa reiniciar).
    const zone = Nexo.platform !== 'linux' && D.keepsZone(item, dl, notes.has(item.id)) ? downloadZone(item, dl) : { side: '', below: '' };
    return `<li class="driver${zone.below ? ' has-dl' : ''}${item.kind === 'oem' ? ' is-oem' : ''}${item.coveredBy ? ' is-covered' : ''}${celebrate.has(item.id) ? ' celebrate' : ''}" data-state="${escapeHtml(item.state)}" data-id="${escapeHtml(item.id)}"${dl ? ` data-dl="${escapeHtml(dl.phase)}"` : ''}>
      ${tile(item.brand, item.icon, 'driver-ico', item.brandAlt)}
      <div class="driver-main">${oemSeal(item)}<strong class="driver-name">${escapeHtml(item.name)}</strong><span class="driver-purpose">${escapeHtml(item.purpose)}</span>${item.covers?.length ? `<span class="driver-covers">${escapeHtml(D.coversText(item.covers))}</span>` : ''}${item.note ? `<span class="driver-note">${escapeHtml(item.note)}</span>` : ''}${gameLine(item)}${historyLine(item)}${covered(item)}${extra}${comando(item)}</div>
      ${item.plain ? '<span class="driver-ver"></span>' : `<dl class="driver-ver">${versionCell(t('drivers.instalado'), item.installed)}${latest}</dl>`}
      <div class="driver-side"><span class="driver-state">${escapeHtml(D.STATES[item.state] || '')}</span><div class="driver-actions">${zone.side}${volta(item)}${action}</div></div>${zone.below}
    </li>`;
  }
  /** Atualiza só o cartão do download (a barra anda sem redesenhar a lista inteira). */
  function updateCard(id) {
    const box = groupsBox();
    if (!box || !ctx.model) return;
    const li = box.querySelector(`.driver[data-id="${CSS.escape(id)}"]`);
    const item = ctx.model.groups.flatMap((g) => g.items).find((x) => x.id === id);
    if (!li || !item) return;
    const dl = downloads.get(id);
    if (dl?.phase === 'downloading' && li.dataset.dl === 'downloading') {
      const pct = dl.total ? Math.min(100, (dl.received / dl.total) * 100) : 0;
      const bar = li.querySelector('.dl-bar');
      bar?.querySelector('i')?.style.setProperty('width', `${pct.toFixed(1)}%`);
      bar?.setAttribute('aria-valuenow', String(Math.round(pct)));
      const text = li.querySelector('.dl-text');
      if (text) text.textContent = D.progressText(dl);
      return;
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = row(item).trim();
    li.replaceWith(tpl.content.firstElementChild);
  }
  /** Grupo comprido mostra o que pede atenção e completa até 4 linhas; o resto fica atrás de "Ver mais". */
  const SHOWN = 4;
  const opened = new Set();
  function rowsOf(entry) {
    if (filter.query || entry.items.length <= SHOWN + 1) return `<ul class="driver-list">${entry.items.map(row).join('')}</ul>`;
    const urgent = entry.items.filter(D.needsAttention);
    const calm = entry.items.filter((item) => !D.needsAttention(item));
    const free = Math.max(0, SHOWN - urgent.length);
    const rest = calm.slice(free);
    const more = rest.length ? `<details class="driver-more" data-more="${escapeHtml(entry.id)}"${opened.has(entry.id) ? ' open' : ''}><summary>${escapeHtml(NexoI18n.tp('drivers.verMais', rest.length))}</summary><ul class="driver-list">${rest.map(row).join('')}</ul></details>` : '';
    return `<ul class="driver-list">${[...urgent, ...calm.slice(0, free)].map(row).join('')}</ul>${more}`;
  }
  // O "Ver mais" continua aberto quando a lista é redesenhada.
  groupsBox()?.addEventListener('toggle', (event) => { const id = event.target.dataset?.more; if (!id) return; if (event.target.open) opened.add(id); else opened.delete(id); }, true);
  function group(entry) {
    return `<section class="drivers-group" data-group="${escapeHtml(entry.id)}" aria-labelledby="dg-${escapeHtml(entry.id)}">
      <header><div><h3 id="dg-${escapeHtml(entry.id)}">${escapeHtml(entry.title)}</h3><p>${escapeHtml(entry.hint)}</p></div></header>
      ${rowsOf(entry)}
    </section>`;
  }
  /** Chips dos grupos (com a contagem do que pede atenção), a busca e o filtro. */
  /** Projeto 5: o céu do topo, uma estrela por driver (clicar leva ao cartão). */
  const SKY_TONES = porIdioma(() => [['update', t('drivers.ceuAtualizacao')], ['missing', t('drivers.ceuFalta')], ['warn', t('drivers.driverBasicoOuAntigo')], ['ok', t('drivers.emDia')], ['unknown', t('drivers.semConferir')]]);
  const STATE_WORD = { get update() { return t('drivers.atualizacaoDisponivel'); }, get missing() { return t('drivers.ceuFalta'); }, get warn() { return t('drivers.pedeAtencao'); }, get ok() { return t('drivers.emDia'); }, get unknown() { return t('drivers.semConferir'); } };
  let skyFor = null;
  function renderSky() {
    const box = document.getElementById('drivers-sky');
    if (!box) return;
    // Busca e filtro não mexem no céu: só redesenha quando chega leitura nova (sem piscar).
    if (skyFor === ctx.model && box.innerHTML) return;
    skyFor = ctx.model;
    const sky = ctx.model ? D.constellation(ctx.model, { width: 1000, height: 150 }) : null;
    box.hidden = !sky?.stars.length;
    if (!sky?.stars.length) { box.innerHTML = ''; return; }
    const count = (tone) => sky.stars.filter((s) => s.tone === tone).length;
    const label = t('drivers.constelacaoDriversDriversAtualizacao', { stars: sky.stars.length, count: count('update'), count2: count('missing'), count3: count('ok') });
    const lines = sky.lines.map((l) => `<line class="ds-line" x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}"/>`).join('');
    const stars = sky.stars.map((st) => `<g class="ds-star" data-tone="${st.tone}" data-driver-jump="${escapeHtml(st.id)}" tabindex="-1" aria-label="${escapeHtml(`${st.name}: ${st.covered ? t('drivers.atendidaPeloPacoteFabricante') : STATE_WORD[st.tone]}`)}"><circle class="ds-halo" cx="${st.x}" cy="${st.y}" r="${Math.round(st.r * 3.2 * 10) / 10}"/><circle class="ds-core" cx="${st.x}" cy="${st.y}" r="${st.r}"/><title>${escapeHtml(`${st.name} · ${st.covered ? t('drivers.atendidaPeloPacoteFabricante') : STATE_WORD[st.tone]}`)}</title></g>`).join('');
    const labels = sky.groups.map((g) => `<text class="ds-label" x="${g.x}" y="${g.y}" text-anchor="middle">${escapeHtml(g.title)}</text>`).join('');
    const legend = SKY_TONES.filter(([tone]) => count(tone)).map(([tone, text]) => `<span data-tone="${tone}"><i></i>${escapeHtml(text)} <b>${count(tone)}</b></span>`).join('');
    box.innerHTML = `<svg class="ds-svg" viewBox="0 0 1000 150" preserveAspectRatio="xMidYMid meet" role="group" aria-label="${escapeHtml(label)}">${lines}${stars}${labels}</svg><div class="ds-legend">${legend}</div>`;
  }
  function renderBar() {
    const bar = document.getElementById('drivers-bar');
    if (!bar) return;
    bar.hidden = !ctx.model;
    const dot = document.getElementById('drivers-nav-indicator');
    if (dot) dot.hidden = !D.navDot(ctx.model);
    if (!ctx.model) return;
    const chips = document.getElementById('drivers-chips');
    if (chips) chips.innerHTML = D.chips(D.filterModel(ctx.model, filter)).map((c) => `<button class="db-chip" type="button" data-driver-chip="${escapeHtml(c.id)}">${ico(c.icon)}<span>${escapeHtml(c.title)}</span>${c.attention ? `<b class="db-chip-alert">${c.attention}</b>` : `<b>${c.count}</b>`}</button>`).join('');
    const att = document.getElementById('drivers-attention');
    if (att) { att.checked = filter.attention; att.closest('.switch')?.classList.toggle('on', filter.attention); }
  }
  const nameOf = (id) => ctx.model?.groups.flatMap((g) => g.items).find((i) => i.id === id)?.name || 'driver';
  /** Atualizar tudo + backup: a faixa de ferramentas do topo. */
  function toolsRow() {
    const plan = D.updatePlan(ctx.model);
    let update = '';
    if (ctx.bulk) {
      const total = ctx.bulk.ids.length;
      const step = Math.min(ctx.bulk.index + 1, total);
      const what = ctx.bulk.current ? t(ctx.bulk.phase === 'install' ? 'drivers.instalandoNome' : 'drivers.baixandoNome', { nome: nameOf(ctx.bulk.current) }) : t('drivers.terminando');
      update = `<div class="dt-bulk" role="status"><span class="dt-bulk-ico">${ico('i-refresh')}</span><div><strong>${t('drivers.atualizandoTudoPasso', { step, total })}</strong><span>${escapeHtml(what)}${ctx.bulk.failed.length ? ` · ${tp('drivers.naoForam', ctx.bulk.failed.length)}` : ''}</span><i class="dt-bar"><b data-css="width:${Math.round((ctx.bulk.done.length / Math.max(1, total)) * 100)}%"></b></i></div><button class="btn sm ghost" type="button" data-driver-bulk-stop${ctx.bulk.stop ? ' disabled' : ''}>${ctx.bulk.stop ? t('drivers.parando') : t('drivers.pararDepoisDeste')}</button></div>`;
    } else if (plan.length) {
      update = `<button class="btn primary dt-all" type="button" data-driver-bulk>${ico('i-down')}${t('drivers.atualizarTudo')} <span class="dt-count">${plan.length}</span></button>`;
    }
    const last = ctx.backups?.[0];
    const when = (b) => window.NexoI18n.fmtDate(b.at, { dateStyle: 'short', timeStyle: 'short' });
    const countText = (b) => (Number.isInteger(b.count) ? tp('drivers.nDrivers', b.count) : '');
    const lastLine = ctx.backupBusy === 'backup' ? t('drivers.fazendoBackupWindowsCopia') : ctx.backupBusy === 'restore' ? t('drivers.restaurando') : last ? [t('drivers.ultimoBackupEm', { quando: when(last) }), countText(last)].filter(Boolean).join(' · ') : t('drivers.nenhumBackupAinda');
    const backup = `<div class="dt-backup"><span class="dt-backup-ico">${ico('i-box')}</span><div class="dt-backup-text"><strong>${t('drivers.backupDrivers')}</strong><small>${escapeHtml(lastLine)}</small></div><div class="dt-backup-actions"><button class="btn sm" type="button" data-driver-backup${ctx.backupBusy || ctx.bulk ? ' disabled' : ''}>${t('drivers.fazerBackup')}</button>${last ? `<button class="btn sm ghost" type="button" data-driver-backup-open="${escapeHtml(last.name)}">${t('recursos.abrir')}</button><button class="btn sm ghost" type="button" data-driver-backup-restore="${escapeHtml(last.name)}"${ctx.backupBusy || ctx.bulk ? ' disabled' : ''}>${t('recursos.restaurar')}</button>` : ''}</div></div>`;
    // Todos os backups (não só o último): cada um com abrir e restaurar.
    const off = ctx.backupBusy || ctx.bulk ? ' disabled' : '';
    const all = (ctx.backups || []).length > 1 ? `<details class="dt-list"><summary>${t('drivers.todosBackups')} <span class="dt-count">${ctx.backups.length}</span></summary><ul>${ctx.backups.map((b) => `<li><span class="dt-list-when">${escapeHtml(when(b))}</span><span class="dt-list-count">${countText(b)}</span><button class="btn sm ghost" type="button" data-driver-backup-open="${escapeHtml(b.name)}">${t('recursos.abrir')}</button><button class="btn sm ghost" type="button" data-driver-backup-restore="${escapeHtml(b.name)}"${off}>${t('recursos.restaurar')}</button></li>`).join('')}</ul></details>` : '';
    const antigos = ctx.model?.anteriores || [];
    const espaco = antigos.reduce((soma, g) => soma + (g.bytes || 0), 0);
    const guardados = antigos.length ? `<div class="dt-backup"><span class="dt-backup-ico">${ico('i-clock')}</span><div class="dt-backup-text"><strong>${t('drivers.driversAnteriores')}</strong><small>${escapeHtml([tp('drivers.nGuardados', antigos.length), window.NexoI18n.fmtBytes(espaco)].join(' · '))}</small></div><div class="dt-backup-actions"><button class="btn sm ghost" type="button" data-driver-esquecer${off}>${t('drivers.apagarAnteriores')}</button></div></div>` : '';
    return `<div class="drivers-tools">${update}${backup}${all}${guardados}</div>`;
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

  function restoreLine() {
    if (!ctx.restoreOn) return t('drivers.instalaDiretoSemPonto');
    const at = Date.parse(ctx.restoreAt || '');
    if (!Number.isFinite(at)) return t('drivers.nenhumPontoCriadoPelo');
    if (new Date(at).toDateString() === new Date().toDateString()) return t('drivers.ultimoPontoHoje', { at: timeText(at) });
    return t('drivers.ultimoPonto', { day: window.NexoI18n.fmtDate(at, { day: '2-digit', month: '2-digit' }), at: timeText(at) });
  }
  function silentSwitch() {
    return `<label class="switch compact drivers-restore drivers-silent${ctx.silentOn ? ' on' : ''}"><span class="dr-shield">${ico('i-bolt')}</span><span class="dr-text"><strong>${t('drivers.instalarSemJanelas2')}</strong><small>${escapeHtml(ctx.silentOn ? t('drivers.aceitaLicencaFabricanteRecusa') : t('drivers.cadaInstaladorAbreJanela'))}</small></span><input id="drivers-silent" type="checkbox"${ctx.silentOn ? ' checked' : ''} /><i></i></label>`;
  }
  function restoreSwitch() {
    return `<label class="switch compact drivers-restore${ctx.restoreOn ? ' on' : ''}"><span class="dr-shield">${ico('i-shield')}</span><span class="dr-text"><strong>${t('drivers.pontoRestauracaoAntesInstalar')}</strong><small id="drivers-restore-line">${escapeHtml(restoreLine())}</small></span><input id="drivers-restore" type="checkbox"${ctx.restoreOn ? ' checked' : ''} /><i></i></label>`;
  }
  Object.assign(ctx, {
    ATTENTION_KEY, COMPONENTS, D, HISTORY_KEY, RESTORE_AT_KEY, RESTORE_KEY, SILENT_KEY, bridge, celebrate,
    downloads, filter, group, groupsBox, heroBox, ico, logos, notes, pick, remember, renderBar, renderSky,
    comChave, restoreLine, restoreSwitch, silentConsent, silentSwitch, sleep, store, tile, timeText, toolsRow, updateCard,
    versionAtRequest, versionNow
  });
};
