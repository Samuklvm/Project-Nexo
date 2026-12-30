/*
 * O painel de detalhes: parte de src/view-drivers.js (v0.11.21, itens 73 e 74). Com uma peça escolhida, mostra tudo sobre ela: a
 * resposta, as versões, o download inteiro, a volta, o que o Cortex mediu e os dados técnicos. Sem nenhuma, mostra "Seu PC": o céu dos
 * drivers, de onde vieram as respostas, as chaves da instalação e as cópias. Em janela estreita ele abre por cima da lista.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/inspetor'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const { D, bridge, downloads, downloadZone, ico, itemDe, porcento, tile } = ctx;
  const painel = () => document.getElementById('drivers-inspetor');
  const linha = (icone, texto, cls = '') => (texto ? `<p class="di-linha${cls ? ` ${cls}` : ''}">${ico(icone)}<span>${escapeHtml(texto)}</span></p>` : '');

  function versoes(item) {
    if (item.plain) return '';
    const celula = (rotulo, info, cls) => `<div class="${cls}"><dt>${escapeHtml(rotulo)}</dt><dd>${info?.version ? `${escapeHtml(info.label || info.version)}${info.month ? `<small>${escapeHtml(info.month)}</small>` : ''}` : escapeHtml(t('drivers.nenhumInstalado'))}</dd></div>`;
    return `<dl class="di-versoes">${celula(t('drivers.instalado'), item.installed, 'agora')}${item.latest?.version ? celula(t('drivers.maisRecente'), item.latest, 'nova') : ''}</dl>`;
  }
  /** Game Ready sai mais cedo, para os jogos novos; Studio é o mais testado para edição e 3D. A escolha vale para a lista inteira. */
  function studio(item) {
    if (item.maker !== 'NVIDIA' || !item.id.startsWith('video-') || item.state === 'ended' || Nexo.platform === 'linux') return '';
    const comStudio = document.getElementById('set-nvidia-studio')?.checked === true;
    const opcao = (id) => `<button type="button" data-driver-studio="${id}" aria-pressed="${comStudio === (id === 'studio')}"><strong>${escapeHtml(t(`drivers.nvidia.${id}`))}</strong><small>${escapeHtml(t(`drivers.nvidia.${id}Para`))}</small></button>`;
    return `<div class="di-escolha" role="group" aria-label="${escapeHtml(t('drivers.nvidia.qual'))}">${opcao('jogos')}${opcao('studio')}</div>`;
  }
  function medido(item) {
    const r = D.impacto(ctx.history[item.id], ctx.sessoes);
    if (!r) return '';
    return linha('i-game', tp('drivers.impacto', r.sessoes, { jogo: r.jogo, antes: r.antes, depois: r.depois }), 'is-medido');
  }
  const copiavel = (codigo) => `<li><code>${escapeHtml(codigo)}</code><button type="button" class="di-copiar" data-driver-copy="${escapeHtml(codigo)}" data-codigo aria-label="${escapeHtml(t('drivers.copiarCodigo', { codigo }))}">${escapeHtml(t('drivers.copiar'))}</button></li>`;
  function notaDe(peca) {
    const n = D.lerNota(peca.nota);
    if (!n) return '';
    const porque = [t(n.exato ? 'drivers.nota.exato' : 'drivers.nota.parecido'), t(n.confiavel ? 'drivers.nota.confiavel' : 'drivers.nota.semConfianca')].join(' ');
    return `<div><dt>${escapeHtml(t('drivers.nota.nome'))}</dt><dd><code>${n.hex}</code><span>${escapeHtml(porque)}</span></dd></div>`;
  }
  function tecnico(peca) {
    const dado = (rotulo, valor) => (valor ? `<div><dt>${escapeHtml(rotulo)}</dt><dd><code>${escapeHtml(valor)}</code></dd></div>` : '');
    const partes = peca.partes.length ? `<div><dt>${escapeHtml(t('drivers.partes'))}</dt><dd><ul class="di-arvore">${peca.partes.map((c) => `<li><code>${escapeHtml(c)}</code></li>`).join('')}</ul></dd></div>` : '';
    const codigos = peca.hwids.length ? `<div><dt>${escapeHtml(t('drivers.codigos'))}</dt><dd><ul class="di-codigos">${peca.hwids.map((codigo) => copiavel(codigo)).join('')}</ul></dd></div>` : '';
    return `<section class="di-peca"><h4>${escapeHtml(peca.nome)}</h4><dl>${dado(t('drivers.quemAssina'), peca.provedor)}${dado(t('drivers.versaoNoWindows'), peca.versao)}${dado(t('drivers.arquivoInf'), peca.inf)}${notaDe(peca)}${partes}${codigos}</dl></section>`;
  }
  function detalhes(item) {
    const pecas = item.pecas || [];
    const nomes = item.extra?.length && !pecas.length ? `<ul class="di-nomes">${item.extra.map((nome) => `<li>${escapeHtml(nome)}</li>`).join('')}</ul>` : '';
    if (!pecas.length && !nomes) return '';
    return `<details class="di-tecnico"${ctx.tecnicoAberto ? ' open' : ''}><summary>${escapeHtml(pecas.length ? t('drivers.detalhesTecnicos') : tp('drivers.nComponentes', item.extra.length))}</summary>${pecas.map((peca) => tecnico(peca)).join('')}${nomes}</details>`;
  }
  /** O que fazer com uma peça que nenhuma fonte resolveu. Nada aqui manda procurar driver em site nenhum. */
  function resgate(item) {
    if (item.final !== 'rescue_needed') return '';
    const passos = [ctx.backups?.length ? t('drivers.resgate.copia') : '', t('drivers.resgate.reiniciar'), t('drivers.resgate.repetir')].filter(Boolean);
    return `<div class="di-resgate"><strong>${escapeHtml(t('drivers.resgate.titulo'))}</strong><ol>${passos.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ol><button class="btn sm" type="button" data-driver-procurar="${escapeHtml(item.id)}"${ctx.backupBusy || ctx.bulk ? ' disabled' : ''}>${ico('i-refresh')}${escapeHtml(t(ctx.backupBusy === 'procurar' ? 'drivers.procurar.procurando' : 'drivers.procurar.botao'))}</button></div>`;
  }
  function daPeca(item) {
    const zona = downloadZone(item);
    const parado = ctx.backupBusy || ctx.bulk ? ' disabled' : '';
    const volta = item.anterior ? `<button class="btn sm ghost" type="button" data-driver-volta="${escapeHtml(item.id)}"${parado}>${escapeHtml(t('drivers.voltarPara', { versao: item.anterior.versao }))}</button>` : '';
    const comando = item.comando ? `<div class="driver-comando"><code>${escapeHtml(item.comando)}</code><button class="btn sm" type="button" data-driver-copy="${escapeHtml(item.comando)}" data-comando>${escapeHtml(t('drivers.copiarComando'))}</button></div>` : '';
    const site = item.action && item.final !== 'rescue_needed' ? `<button class="di-site" type="button" data-driver-url="${escapeHtml(item.action.url)}">${escapeHtml(t('drivers.siteOficial'))}</button>` : '';
    return `<header class="di-topo">${tile(item.brand, item.icon, 'driver-ico', item.brandAlt)}<div><h3 id="di-nome">${escapeHtml(item.name)}</h3><p>${escapeHtml(item.purpose || '')}</p></div></header>
      <p class="di-estado" data-final="${escapeHtml(item.final || 'optional')}"><span class="driver-state">${escapeHtml(ctx.dito(item))}</span>${item.fonte ? `<span class="dv-fonte">${escapeHtml(item.fonte)}</span>` : ''}</p>
      ${item.note ? `<p class="di-nota">${escapeHtml(item.note)}</p>` : ''}${versoes(item)}
      ${zona.side || volta ? `<div class="driver-actions">${zona.side}${volta}</div>` : ''}${zona.below}${comando}${resgate(item)}${studio(item)}
      ${linha('i-check', D.coversText(item.covers))}${linha('i-game', D.gameReadyText(item.gameReady), item.gameReady?.yours?.length ? 'is-yours' : '')}${linha('i-clock', D.historyText(ctx.history[item.id]))}${medido(item)}
      ${detalhes(item)}${site}`;
  }

  /* ---- "Seu PC", quando nenhuma peça está escolhida ---- */
  const TONS = porIdioma(() => [['update', t('drivers.ceuAtualizacao')], ['missing', t('drivers.ceuFalta')], ['warn', t('drivers.driverBasicoOuAntigo')], ['ok', t('drivers.emDia')], ['unknown', t('drivers.semConferir')]]);
  /** O céu: uma estrela por driver, na cor do que o Nexo sabe dele. Clicar abre a peça. */
  function ceu() {
    const sky = D.constellation(ctx.model, { width: 560, height: 190 });
    if (!sky.stars.length) return '';
    const conta = (tone) => sky.stars.filter((s) => s.tone === tone).length;
    const palavra = Object.fromEntries(TONS);
    const nome = (st) => escapeHtml(`${st.name}: ${st.covered ? t('drivers.atendidaPeloPacoteFabricante') : palavra[st.tone]}`);
    const linhas = sky.lines.map((l) => `<line class="ds-line" x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}"/>`).join('');
    const estrelas = sky.stars.map((st) => `<g class="ds-star" data-tone="${st.tone}" data-driver-abrir="${escapeHtml(st.id)}"><circle class="ds-halo" cx="${st.x}" cy="${st.y}" r="${Math.round(st.r * 32) / 10}"/><circle class="ds-core" cx="${st.x}" cy="${st.y}" r="${st.r}"/><title>${nome(st)}</title></g>`).join('');
    // Num céu estreito, o nome que encostaria no anterior não é escrito (a dica de cada estrela diz o que ela é).
    let fim = -Infinity;
    const cabem = sky.groups.filter((g) => { const meio = g.title.length * 3.4; if (g.x - meio < fim + 6) return false; fim = g.x + meio; return true; });
    const rotulos = cabem.map((g) => `<text class="ds-label" x="${g.x}" y="${g.y}" text-anchor="middle">${escapeHtml(g.title)}</text>`).join('');
    const legenda = TONS.filter(([tone]) => conta(tone)).map(([tone, texto]) => `<span data-tone="${tone}"><i></i>${escapeHtml(texto)} <b>${conta(tone)}</b></span>`).join('');
    const rotulo = t('drivers.constelacaoDriversDriversAtualizacao', { stars: sky.stars.length, count: conta('update'), count2: conta('missing'), count3: conta('ok') });
    return `<div class="drivers-sky"><svg class="ds-svg" viewBox="0 0 560 190" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeHtml(rotulo)}">${linhas}${estrelas}${rotulos}</svg><div class="ds-legend">${legenda}</div></div>`;
  }
  function seuPc() {
    const { model } = ctx;
    if (model.linux) return `<header class="di-topo"><div><h3 id="di-nome">${escapeHtml(t('drivers.seuPc'))}</h3><p>${escapeHtml(t('drivers.escolhaUmaPeca'))}</p></div></header>${ceu()}<p class="di-nota">${escapeHtml(`${t('drivers.linuxDriversVemSistema')}. ${t('drivers.atualizePeloGerenciadorPacotes')}`)}</p>`;
    const { support } = model;
    const oem = D.oemLine(model.oem, Date.now());
    const wu = D.windowsUpdateLine(model.windowsUpdate, Date.now());
    const fonte = (brand, icone, texto, ruim) => (texto ? `<p class="drivers-oem" data-tone="${ruim ? 'warn' : 'good'}">${tile(brand, icone, 'do-logo')}<span>${escapeHtml(texto)}</span></p>` : '');
    const nome = support ? [support.maker, support.model].filter(Boolean).join(' ') : t('drivers.seuPc');
    return `<header class="di-topo">${support?.brand ? tile(support.brand, 'i-board') : ''}<div><h3 id="di-nome">${escapeHtml(nome)}</h3><p>${escapeHtml(t('drivers.escolhaUmaPeca'))}</p></div></header>
      ${ceu()}<div class="di-fontes">${fonte(model.oem?.oem, 'i-board', oem, Boolean(model.oem?.error))}${fonte('microsoft', 'i-win', wu, Boolean(model.windowsUpdate?.erro))}</div>
      ${ctx.chaves()}${ctx.copias()}<p class="di-nota">${escapeHtml(t('drivers.deOndeVem'))}</p>`;
  }

  function renderInspetor() {
    const box = painel();
    if (!box || !ctx.model) return;
    const item = ctx.escolhido ? itemDe(ctx.escolhido) : null;
    if (ctx.escolhido && !item) ctx.escolhido = null;
    const dl = item && downloads.get(item.id);
    // A barra anda sem redesenhar o painel: o foco e a rolagem ficam onde estão.
    if (dl?.phase === 'downloading' && box.dataset.dl === `${item.id}:downloading`) {
      const barra = box.querySelector('.dl-bar');
      barra?.querySelector('i')?.style.setProperty('width', `${porcento(dl).toFixed(1)}%`);
      barra?.setAttribute('aria-valuenow', String(Math.round(porcento(dl))));
      const texto = box.querySelector('.dl-text');
      if (texto) texto.textContent = D.progressText(dl);
      return;
    }
    box.dataset.ficha = String(Boolean(item));
    box.dataset.dl = dl ? `${item.id}:${dl.phase}` : '';
    box.querySelector('.di-corpo').innerHTML = item ? daPeca(item) : seuPc();
  }
  const largo = matchMedia('(min-width: 1360px)');
  function mostrar(aberto) {
    const box = painel();
    if (box) box.dataset.aberto = String(aberto);
  }
  function escolher(id) {
    const antes = ctx.escolhido;
    ctx.escolhido = id;
    for (const li of ctx.groupsBox()?.querySelectorAll('.driver') || []) {
      if (li.dataset.id !== id && li.dataset.id !== antes) continue;
      li.toggleAttribute('data-aberto', li.dataset.id === id);
      li.querySelector('.driver-name')?.setAttribute('aria-expanded', String(li.dataset.id === id));
    }
    renderInspetor();
    painel()?.querySelector('.di-corpo')?.scrollTo({ top: 0 });
  }
  /** Abre uma peça (ou "Seu PC", sem id) no painel. */
  function abrir(id = null, { foco = false } = {}) {
    escolher(id);
    mostrar(true);
    if (foco && !largo.matches) painel()?.querySelector('.di-fechar')?.focus();
  }
  function fechar() {
    const id = ctx.escolhido;
    escolher(null);
    mostrar(false);
    if (id) ctx.groupsBox()?.querySelector(`.driver[data-id="${CSS.escape(id)}"] .driver-name`)?.focus();
  }
  /** As sessões gravadas, para dizer se o FPS mudou com o driver. Lidas uma vez por visita: a sala Sessões é que manda nelas. */
  async function lerSessoes() {
    try { ctx.sessoes = (await bridge.cortexSessionsPage?.({ limit: 50 }))?.items || []; } catch { ctx.sessoes = []; }
  }
  /** O que protege este PC (o topo mostra só o que deu para ler). */
  async function lerSelos() {
    try { ctx.selos = await bridge.driverSeals?.(); } catch { ctx.selos = null; }
    ctx.renderTopo();
  }
  Object.assign(ctx, { abrir, fechar, lerSelos, lerSessoes, painelLargo: () => largo.matches, renderInspetor });
};
