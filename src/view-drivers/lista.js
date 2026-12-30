/*
 * A faixa de comando, o aviso de firmware e a lista de peças: parte de src/view-drivers.js (v0.11.21, itens 73 e 74).
 * Uma linha por peça, com a versão de agora e a nova, de onde veio a resposta e só a ação que resolve; o resto fica no painel de
 * detalhes (view-drivers/inspetor.js). As seções seguem os seis estados finais (src/drivers/estados.js).
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/lista'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const { D, LIVE, TRABALHANDO, botao, cancelar, celebrate, downloadDe, downloads, filter, groupsBox, ico, itemDe, notes, porcento, tile, timeText } = ctx;

  /* ---- O topo: o resumo, os selos, os filtros e o botão principal ---- */
  function resumo() {
    if (!ctx.model && ctx.loading) return t('drivers.nexoPerguntaWindowsInstalado');
    if (!ctx.model) return t(ctx.failed ? 'drivers.windowsNaoRespondeuTempo' : 'drivers.driverCadaPecaPc');
    let online = ctx.model.online ? '' : t('drivers.semAcessoAosSites');
    if (ctx.model.linux) online = t(ctx.model.online ? 'drivers.firmwareConferido' : 'drivers.firmwareSemConferir');
    return t('drivers.conferido', { at: timeText(ctx.model.at), online }).trim();
  }
  const SELOS = { hvci: 'i-shield', bitlocker: 'i-disk', malha: 'i-user' };
  /** O que já protege este PC: a integridade da memória, o BitLocker e o aviso de outros PCs. Só o que o Nexo leu de verdade. */
  const selos = () => Object.entries(ctx.selos || {}).filter(([id, ligado]) => SELOS[id] && typeof ligado === 'boolean')
    .map(([id, ligado]) => `<span class="dv-selo" data-on="${ligado}" title="${escapeHtml(t(`drivers.selo.${id}.${ligado ? 'sim' : 'nao'}`))}">${ico(SELOS[id])}${escapeHtml(t(`drivers.selo.${id}.nome`))}</span>`).join('');
  function renderTopo() {
    const titulo = document.getElementById('drivers-resumo');
    if (titulo) titulo.textContent = ctx.model ? `${D.headline(ctx.model, { reiniciar: ctx.esperando() })}. ${resumo()}` : resumo();
    const caixa = document.getElementById('drivers-selos');
    if (caixa) caixa.innerHTML = selos();
    const dot = document.getElementById('drivers-nav-indicator');
    if (dot) dot.hidden = !D.navDot(ctx.model);
  }
  const SEGMENTOS = ['tudo', 'atualizar', 'atencao', 'acompanhando', 'em-dia', 'windows'];
  function renderFaixa(contas) {
    const faixa = document.getElementById('drivers-bar');
    if (!faixa) return;
    faixa.hidden = !ctx.model;
    if (!ctx.model) return;
    if (filter.segmento !== 'tudo' && !contas[filter.segmento]) filter.segmento = 'tudo';
    document.getElementById('drivers-segmentos').innerHTML = SEGMENTOS.filter((id) => id === 'tudo' || contas[id])
      .map((id) => `<button type="button" data-driver-segmento="${id}" aria-pressed="${filter.segmento === id}">${escapeHtml(t(`drivers.segmento.${id}`))}<b>${contas[id]}</b></button>`).join('');
    const quantos = D.updatePlan(ctx.model).length;
    const tudo = document.getElementById('drivers-tudo');
    tudo.hidden = ctx.model.linux === true || !quantos;
    tudo.disabled = Boolean(ctx.bulk);
    tudo.innerHTML = `${ico('i-down')}${escapeHtml(ctx.bulk ? t('drivers.atualizando') : t('drivers.atualizarTudo'))}<span class="dt-count">${quantos}</span>`;
  }
  /** BIOS nova é aviso, nunca linha da lista: ela não entra em "Atualizar tudo". */
  function renderFirmware() {
    const box = document.getElementById('drivers-firmware');
    const bios = ctx.model?.oem?.bios;
    if (!box) return;
    box.hidden = !bios?.newer;
    if (!bios?.newer) { box.innerHTML = ''; return; }
    const support = ctx.model.support;
    const texto = [bios.installed ? t('drivers.biosVoceTem', { installed: bios.installed }) : '', t(support?.kind === 'notebook' ? 'drivers.biosNaoEntraNotebook' : 'drivers.biosNaoEntra')].filter(Boolean).join(' ');
    box.innerHTML = `${ico('i-chip')}<div><strong>${escapeHtml(t('drivers.biosDisponivel', { version: bios.version }))}</strong><span>${escapeHtml(texto)}</span></div>${support ? `<button class="btn sm ghost" type="button" data-driver-url="${escapeHtml(support.url)}">${escapeHtml(t('drivers.paginaSuporteDe', { marca: support.maker }))}</button>` : ''}`;
  }

  /* ---- As linhas ---- */
  function versoes(item) {
    if (item.plain) return '';
    const de = item.installed?.label || item.installed?.version;
    const para = item.latest?.version;
    const muda = para && para !== de && ['update_ready', 'held_regression', 'watching'].includes(item.final);
    let antes = muda ? '' : `<span class="none">${escapeHtml(t('drivers.nenhumInstalado'))}</span>`;
    if (de) antes = `<span>${escapeHtml(de)}</span>`;
    return `${antes}${muda ? `<b><svg class="dv-seta" aria-hidden="true"><use href="#i-play"/></svg><span class="sr-only">${escapeHtml(t('drivers.maisRecente'))}: </span>${escapeHtml(para)}</b>` : ''}`;
  }
  /** Só a ação que resolve a peça: o que é opcional ou alternativo fica no painel de detalhes. */
  function acao(item) {
    const dl = downloadDe(item);
    const phase = dl?.phase;
    if (phase === 'waiting') return `${botao(item.id, t('drivers.baixarMesmoAssim'), 'data-driver-continue', 'ghost')}${cancelar(item.id, phase)}`;
    if (LIVE.has(phase) || phase === 'install-queued') return cancelar(item.id, phase);
    if (phase === 'ready') return botao(item.id, t('recursos.instalar'), 'data-driver-install', 'primary', 'i-check');
    if (TRABALHANDO.has(phase)) return '';
    if (item.comando) return `<button class="btn sm" type="button" data-driver-copy="${escapeHtml(item.comando)}" data-comando>${escapeHtml(t('drivers.copiarComando'))}</button>`;
    if (phase === 'error') return botao(item.id, t('drivers.tentarNovo'), 'data-driver-download');
    if (item.final === 'update_ready' && item.download && item.download.primary !== false) return botao(item.id, t(item.state === 'missing' ? 'recursos.instalar' : 'drivers.atualizar'), 'data-driver-download', '');
    if (item.final === 'rescue_needed') return `<button class="btn sm" type="button" data-driver-abrir="${escapeHtml(item.id)}">${escapeHtml(t('drivers.verComoResolver'))}</button>`;
    return `<span class="driver-state">${escapeHtml(ctx.dito(item))}</span>`;
  }
  function segundaLinha(item) {
    const dl = downloadDe(item);
    if (dl && dl.phase !== 'canceled') return `<span class="dl-text">${escapeHtml(D.phaseText(dl))}</span>`;
    const nota = notes.get(item.id);
    if (nota) return `<span class="driver-note" data-tone="${escapeHtml(nota.tone)}">${escapeHtml(nota.text)}</span>`;
    const fonte = item.fonte ? `<span class="dv-fonte">${escapeHtml(item.fonte)}</span>` : '';
    return `${fonte}<span class="driver-note">${escapeHtml(item.note || item.purpose || '')}</span>`;
  }
  const SEM_MEDIDA = { queued: 0, site: 0, verifying: 100, 'install-queued': 100, installing: 100 };
  function andando(item) {
    const dl = downloadDe(item);
    return dl && TRABALHANDO.has(dl.phase) ? `<i class="dv-anda" data-css="--pct: ${(SEM_MEDIDA[dl.phase] ?? porcento(dl)).toFixed(1)}%"></i>` : '';
  }
  function row(item) {
    const dl = downloadDe(item);
    return `<li class="driver${celebrate.has(item.id) ? ' celebrate' : ''}" data-id="${escapeHtml(item.id)}" data-state="${escapeHtml(item.state)}" data-final="${escapeHtml(item.final || 'optional')}" data-group="${escapeHtml(item.grupo.id)}"${dl ? ` data-dl="${escapeHtml(dl.phase)}"` : ''}${ctx.escolhido === item.id ? ' data-aberto' : ''}>
      ${tile(item.brand, item.icon, 'driver-ico', item.brandAlt)}
      <div class="driver-main"><button class="driver-name" type="button" data-driver-abrir="${escapeHtml(item.id)}" aria-expanded="${ctx.escolhido === item.id}" aria-controls="drivers-inspetor" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</button><div class="driver-sub">${segundaLinha(item)}</div></div>
      <div class="driver-ver">${versoes(item)}</div>
      <div class="driver-side">${acao(item)}</div>${andando(item)}
    </li>`;
  }
  const abertas = new Set();
  /** As seções em que nada pede a pessoa já vêm fechadas. */
  const RECOLHIDAS = new Set(['inbox_managed', 'optional']);
  function secao({ id, items }) {
    const titulo = `<h3>${escapeHtml(t(`drivers.final.${id}`))}</h3><b>${items.length}</b>`;
    const linhas = `<ul class="driver-list">${items.map((item) => row(item)).join('')}</ul>`;
    if (!RECOLHIDAS.has(id) || filter.query || filter.segmento !== 'tudo') return `<section class="dv-secao" data-final="${id}"><header>${titulo}</header>${linhas}</section>`;
    return `<details class="dv-secao" data-final="${id}"${abertas.has(id) ? ' open' : ''}><summary>${titulo}</summary>${linhas}</details>`;
  }
  // A seção aberta pela pessoa continua aberta quando a lista é redesenhada.
  groupsBox()?.addEventListener('toggle', (event) => { const id = event.target.dataset?.final; if (!id) return; if (event.target.open) abertas.add(id); else abertas.delete(id); }, true);

  function renderLista() {
    renderTopo();
    const box = groupsBox();
    if (!box) return;
    box.closest('.dv-corpo').dataset.carregando = String(!ctx.model);
    if (!ctx.model) {
      renderFaixa({});
      box.innerHTML = ctx.loading ? `<div class="dv-secao" aria-hidden="true">${'<div class="driver skeleton-row"><span class="skeleton"></span><span class="skeleton short"></span></div>'.repeat(6)}</div>` : `<div class="drivers-empty"><strong>${escapeHtml(t('drivers.naoConseguiLerDrivers'))}</strong><span>${escapeHtml(t('drivers.windowsNaoRespondeuTempo'))}</span></div>`;
      return;
    }
    const contas = D.lista(ctx.model, { reiniciar: ctx.esperando() }).contas;
    renderFaixa(contas);
    renderFirmware();
    const { secoes } = D.lista(ctx.model, { ...filter, reiniciar: ctx.esperando() });
    box.innerHTML = secoes.length ? secoes.map((s) => secao(s)).join('') : `<div class="drivers-empty"><strong>${escapeHtml(t('drivers.nadaEsseNome'))}</strong><span>${escapeHtml(t('drivers.tenteOutroNome'))}</span></div>`;
  }
  /** Atualiza só a linha do download (a barra anda sem redesenhar a lista inteira). */
  function updateRow(id) {
    const li = groupsBox()?.querySelector(`.driver[data-id="${CSS.escape(id)}"]`);
    const item = itemDe(id);
    if (!li || !item?.grupo) return;
    const dl = downloads.get(id);
    if (dl?.phase === 'downloading' && li.dataset.dl === 'downloading') {
      li.querySelector('.dv-anda')?.style.setProperty('--pct', `${porcento(dl).toFixed(1)}%`);
      const texto = li.querySelector('.dl-text');
      if (texto) texto.textContent = D.progressText(dl);
      return;
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = row(item).trim();
    li.replaceWith(tpl.content.firstElementChild);
  }
  /** Uma peça mudou: a linha, o painel (se for a dela) e a barra de instalação. */
  function updateCard(id) {
    updateRow(id);
    if (ctx.escolhido === id) ctx.renderInspetor();
    ctx.renderDoca();
  }
  /** Os ids que já foram instalados e só valem depois de reiniciar. */
  /** Os que só valem depois de reiniciar: os que o Nexo anotou (continuam aqui se ele fechar e abrir) e os que acabaram agora. */
  ctx.esperando = () => new Set([...(ctx.model?.esperando || []), ...[...notes].filter(([, nota]) => nota.restart).map(([id]) => id)]);
  ctx.dito = (item) => (ctx.esperando().has(item.id) ? t('drivers.faltaReiniciar') : D.STATES[item.state] || '');
  Object.assign(ctx, { renderLista, renderTopo, tp, updateCard });
};
