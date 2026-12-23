/*
 * Biblioteca de jogos: destaque com a arte oficial, prateleiras ("Continue jogando", "Mais jogados"), grade completa
 * (instalados e da conta) e uma página por jogo com tempo de jogo e o desempenho medido neste PC.
 * Leveza: imagens já vêm reduzidas do processo principal, carregam sob demanda, e cartões fora da tela não são pintados.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const state = { games: [], filter: 'installed', sort: 'recent', query: '', loading: false, loaded: false, connections: null, art: null, open: null, tab: 'geral' };
  const { when, short, hours, percent, storeName, coverName } = window.NexoLibraryText;
  const initials = (name) => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  const dec = (value) => (Number.isFinite(value) ? Math.round(value).toString() : '--');
  const sessionsOf = (game) => Nexo.sessions?.forGame?.(game.id, game.name) || [];
  const byId = (id) => state.games.find((game) => game.id === id);
  /** Para a telemetria: quantos jogos por loja (instalados e da conta), nunca os nomes. */
  Nexo.libraryStats = () => {
    if (!state.loaded) return null;
    const out = { installed: 0, account: 0, apps: 0, stores: {} };
    for (const game of state.games) {
      if (game.kind === 'app') { out.apps += 1; continue; }
      if (game.installed) out.installed += 1; else out.account += 1;
      const store = /^[a-z]{2,12}$/.test(String(game.source)) ? game.source : 'outra';
      out.stores[store] = (out.stores[store] || 0) + 1;
    }
    return out;
  };

  /* ---------- Peças visuais ---------- */
  function art(game, kind = 'card') {
    if (game.cover) return `<img class="cover-img" src="${escapeHtml(game.cover)}" alt="" loading="lazy" decoding="async" />`;
    if (game.header) return `<div class="cover-header"><img src="${escapeHtml(game.header)}" alt="" loading="lazy" decoding="async" /><span>${escapeHtml(game.name)}</span></div>`;
    const icon = game.icon ? `<img class="cover-icon" src="${escapeHtml(game.icon)}" alt="" />` : '';
    const caption = kind === 'card' ? `<span>${escapeHtml(game.name)}</span>` : '';
    return `<div class="cover-gen" data-css="--hue:${Number(game.hue) || 220}">${icon}<b>${escapeHtml(initials(game.name))}</b>${caption}</div>`;
  }
  const wideArt = (game) => (game.hero ? `<img src="${escapeHtml(game.hero)}" alt="" loading="lazy" decoding="async" />` : game.header ? `<img src="${escapeHtml(game.header)}" alt="" loading="lazy" decoding="async" />` : game.cover ? `<img class="blur" src="${escapeHtml(game.cover)}" alt="" loading="lazy" decoding="async" />` : `<div class="cover-gen" data-css="--hue:${game.hue}"></div>`);
  const titleArt = (game, tag = 'h2') => (game.logo ? `<img class="game-logo" src="${escapeHtml(game.logo)}" alt="${escapeHtml(game.name)}" />` : `<${tag}>${escapeHtml(game.name)}</${tag}>`);

  function card(game, index) {
    const [session] = sessionsOf(game);
    const meta = !game.installed ? (game.fromAccount === 'xbox' ? t('library.historicoContaXbox') : t('library.contaNaoInstalado')) : game.lastPlayed ? t('library.jogado', { lastPlayed: short(game.lastPlayed) }) : game.sizeBytes ? formatBytes(game.sizeBytes) : storeName(game);
    const fpsBadge = session?.report?.fps ? `<span class="fps-badge">${dec(session.report.fps.avgFps)} FPS</span>` : '';
    const playtime = hours(game.playtimeMin) ? `<b>${hours(game.playtimeMin)}</b><span>${t('library.jogadas')}</span>` : `<span>${game.installed ? t('library.prontoJogar') : t('library.naoInstalado')}</span>`;
    return `<button class="game-card${game.installed ? '' : ' not-installed'}" type="button" data-game="${escapeHtml(game.id)}" data-css="--i:${Math.min(index, 24)}">
      <div class="cover">${art(game)}<span class="src-badge">${escapeHtml(storeName(game))}</span>${fpsBadge}
        <div class="cover-info">${playtime}</div></div>
      <div class="game-meta"><strong>${escapeHtml(game.name)}</strong><span>${escapeHtml(meta)}</span></div></button>`;
  }

  function tile(game) {
    const [session] = sessionsOf(game);
    const name = game.logo ? `<img class="tile-logo" src="${escapeHtml(game.logo)}" alt="${escapeHtml(game.name)}" />` : `<strong>${escapeHtml(game.name)}</strong>`;
    const fps = session?.report?.fps ? `${dec(session.report.fps.avgFps)} FPS` : null;
    const meta = [game.lastPlayed ? short(game.lastPlayed) : null, hours(game.playtimeMin), fps].filter(Boolean).map(escapeHtml).join(' · ');
    return `<button class="shelf-tile" type="button" data-game="${escapeHtml(game.id)}"><div class="tile-art">${wideArt(game)}</div><div class="tile-copy">${name}
      <span>${meta}</span></div></button>`;
  }

  /* ---------- Filtros ---------- */
  function visible() {
    const query = state.query.toLocaleLowerCase();
    const list = state.games.filter((game) => {
      const isApp = game.kind === 'app';
      if (state.filter === 'apps') return isApp && (!query || game.name.toLocaleLowerCase().includes(query));
      if (isApp) return false;
      if (state.filter === 'installed' && !game.installed) return false;
      if (state.filter === 'account' && game.installed) return false;
      if (!['installed', 'account', 'all'].includes(state.filter) && game.source !== state.filter) return false;
      return !query || game.name.toLocaleLowerCase().includes(query);
    });
    const sorters = { recent: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.name.localeCompare(b.name, window.NexoI18n.locale), name: (a, b) => a.name.localeCompare(b.name, window.NexoI18n.locale),
      size: (a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0), playtime: (a, b) => (b.playtimeMin || 0) - (a.playtimeMin || 0) || (b.lastPlayed || 0) - (a.lastPlayed || 0) };
    return list.sort(sorters[state.sort]);
  }

  /** Sem jogo instalado (só os da conta), a tela abre em "Tudo" em vez de abrir num filtro vazio. */
  function pickFilter() {
    if (state.filter !== 'installed' || state.games.some((game) => game.installed && game.kind !== 'app')) return;
    if (state.games.some((game) => game.kind !== 'app')) state.filter = 'all';
    else if (state.games.length) state.filter = 'apps';
  }

  function renderFilters() {
    pickFilter();
    document.getElementById('lib-toolbar').hidden = !state.games.length;
    document.getElementById('lib-sources').hidden = !state.games.length;
    const games = state.games.filter((game) => game.kind !== 'app');
    const apps = state.games.length - games.length;
    const installed = games.filter((game) => game.installed);
    const account = games.length - installed.length;
    const counts = installed.reduce((acc, game) => { acc[game.source] = (acc[game.source] || 0) + 1; return acc; }, {});
    const labels = Object.fromEntries(state.games.map((game) => [game.source, storeName(game)]));
    const entries = [...(installed.length ? [['installed', `${t('library.instalados')} · ${installed.length}`]] : []), ...(account ? [['account', `${t('library.naContaFiltro')} · ${account}`], ['all', `${t('library.tudo')} · ${games.length}`]] : []),
      ...Object.keys(counts).sort((a, b) => counts[b] - counts[a]).map((source) => [source, `${labels[source]} · ${counts[source]}`]), ...(apps ? [['apps', `${t('library.apps')} · ${apps}`]] : [])];
    document.getElementById('lib-sources').innerHTML = entries.map(([id, label]) => `<button type="button" data-lib-source="${escapeHtml(id)}" aria-pressed="${state.filter === id}">${escapeHtml(label)}</button>`).join('');
  }

  /* ---------- Destaque ---------- */
  function renderHero() {
    const installed = state.games.filter((game) => game.installed && game.kind !== 'app');
    document.getElementById('lib-hero').dataset.empty = String(!state.games.length);
    const hero = installed.filter((game) => game.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed)[0] || installed[0] || state.games[0];
    const artBox = document.getElementById('lib-hero-art');
    const actions = document.getElementById('lib-hero-actions');
    const stats = document.getElementById('lib-hero-stats');
    if (!hero) {
      artBox.replaceChildren(); stats.replaceChildren();
      setText('lib-hero-eyebrow', '');
      actions.innerHTML = state.loaded ? `<button class="btn primary" type="button" data-lib-do="add"><svg><use href="#i-plus"/></svg>${t('library.adicionarJogo')}</button><button class="btn" type="button" data-lib-do="rescan"><svg><use href="#i-refresh"/></svg>${t('library.procurarNovo')}</button>` : '';
      document.getElementById('lib-hero-title').innerHTML = `<h2>${state.loading ? t('library.procurandoSeusJogos') : state.loaded ? t('library.nenhumJogoEncontrado') : t('library.bibliotecaJogos')}</h2>`;
      setText('lib-hero-sub', state.loaded ? t('library.nexoProcuraSteamEpic') : t('library.steamEpicGogXbox'));
      return;
    }
    let background = `<div class="cover-gen hero-bg" data-css="--hue:${Number(hero.hue) || 220}"></div>`;
    if (hero.hero) background = `<img class="hero-wide" src="${escapeHtml(hero.hero)}" alt="" />`;
    else if (hero.cover) background = `<img class="hero-bg" src="${escapeHtml(hero.cover)}" alt="" />`;
    const heroCover = hero.hero ? '' : `<div class="hero-cover">${art(hero, 'big')}</div>`;
    artBox.innerHTML = `${background}${heroCover}`;
    if (hero.hero) Nexo.heroWake?.();
    const [session] = sessionsOf(hero);
    setText('lib-hero-eyebrow', hero.lastPlayed ? t('library.jogadoUltimo', { lastPlayed: when(hero.lastPlayed) }) : storeName(hero));
    document.getElementById('lib-hero-title').innerHTML = titleArt(hero);
    setText('lib-hero-sub', session ? session.report.conclusion : t('library.aindaSemSessaoGravada'));
    stats.innerHTML = [hours(hero.playtimeMin) && [t('library.tempoJogo'), hours(hero.playtimeMin)], session?.report?.fps && [t('library.fpsMedio'), dec(session.report.fps.avgFps)], session?.report?.fps && [t('library.umPorCentoBaixo'), dec(session.report.fps.p1LowFps)], [t('library.loja'), storeName(hero)]]
      .filter(Boolean).map(([label, value]) => `<div><b>${escapeHtml(value)}</b><span>${escapeHtml(label)}</span></div>`).join('');
    const launchButtons = hero.canLaunch ? `<button class="btn primary" type="button" data-play="${escapeHtml(hero.id)}"><svg><use href="#i-play"/></svg>${t('library.jogar')}</button><button class="btn" type="button" data-play-rec="${escapeHtml(hero.id)}"><svg><use href="#i-record"/></svg>${t('library.jogarGravar')}</button>` : '';
    actions.innerHTML = `${launchButtons}<button class="btn ghost" type="button" data-game="${escapeHtml(hero.id)}">${t('library.verJogo')}</button>`;
  }

  /* ---------- Contas e capas ---------- */
  function renderAccounts() {
    const box = document.getElementById('lib-accounts');
    const c = state.connections;
    const chips = [];
    const accountAvatar = (url) => (url ? `<img src="${escapeHtml(url)}" alt="" />` : '');
    if (c?.steam?.connected) chips.push(`<span class="acc-chip"><span class="avatar">${accountAvatar(c.steam.avatar)}</span><span><b>${escapeHtml(c.steam.personaName)}</b><small>Steam${c.steam.hasKey ? t('library.bibliotecaConta') : t('library.tempoJogo2')}</small></span></span>`);
    if (c?.xbox?.connected) chips.push(`<span class="acc-chip"><span class="avatar">${accountAvatar(c.xbox.avatar)}</span><span><b>${escapeHtml(c.xbox.gamertag)}</b><small>${t('library.titulos', { v: t('library.xbox'), titles: c.xbox.titles })}</small></span></span>`);
    if (c?.discord?.enabled) chips.push('<span class="acc-chip"><span class="avatar"></span><span><b>Discord</b><small>' + t('library.mostrandoVoceJoga') + '</small></span></span>');
    const suggest = c?.steam?.installed && !c.steam.connected && c.steam.detected?.length;
    const detected = suggest ? c.steam.detected[0] : null;
    const suggestButton = detected ? `<button class="acc-suggest" type="button" data-connect-steam="${escapeHtml(detected.steamId)}"><span class="avatar">${accountAvatar(detected.avatar)}</span><span><b>${t('library.conectarNome', { name: escapeHtml(detected.personaName) })}</b><small>${t('library.contaSteamDestePc')}</small></span></button>` : '';
    box.innerHTML = `${chips.join('')}${suggestButton}<button class="btn sm" type="button" id="lib-connect">${chips.length ? t('library.gerenciarContas') : t('library.conectarContas')}</button>`;
  }

  const ART_SEEN_KEY = 'nexo.art-banner-seen';
  const artSeen = () => { try { return Number(localStorage.getItem(ART_SEEN_KEY)) || 0; } catch { return 0; } };
  const markArtSeen = () => { try { localStorage.setItem(ART_SEEN_KEY, String(state.games.filter((game) => !game.cover && game.kind !== 'app').length)); } catch { /* sem armazenamento */ } };
  function renderArtBanner() {
    const banner = document.getElementById('art-banner');
    const missing = state.games.filter((game) => !game.cover && game.kind !== 'app').length;
    const running = Boolean(state.art);
    // Depois de uma busca, o aviso só volta se aparecerem jogos novos sem capa (antes ficava para sempre na tela).
    banner.hidden = !state.loaded || (!running && (!missing || missing <= artSeen()));
    if (banner.hidden) return;
    setText('art-banner-title', running ? t('library.buscandoCapasOficiais') : plural('library.jogosSemCapa', missing));
    setText('art-banner-text', running ? t('library.conferidosSteamMicrosoftStore', { done: state.art.done, total: state.art.total }) : t('library.nexoPodeBuscarCapa'));
    document.getElementById('art-progress-wrap').hidden = !running;
    if (running) document.getElementById('art-progress').style.width = `${state.art.total ? (state.art.done / state.art.total) * 100 : 0}%`;
    document.getElementById('art-fetch').hidden = running;
  }

  function renderShelves() {
    const recent = state.games.filter((game) => game.installed && game.lastPlayed && game.kind !== 'app').sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 8);
    const top = state.games.filter((game) => game.playtimeMin > 0 && game.kind !== 'app').sort((a, b) => b.playtimeMin - a.playtimeMin).slice(0, 10);
    document.getElementById('shelf-recent').hidden = recent.length < 2;
    document.getElementById('shelf-recent-row').innerHTML = recent.map(tile).join('');
    document.getElementById('shelf-top').hidden = top.length < 3;
    document.getElementById('shelf-top-row').innerHTML = top.map((game, index) => card(game, index)).join('');
  }

  function renderGrid() {
    const grid = document.getElementById('lib-grid');
    if (state.loading && !state.games.length) { grid.hidden = false; grid.innerHTML = Array.from({ length: 10 }, () => '<div class="game-card skeleton-card"><span class="skeleton"></span></div>').join(''); return; }
    const list = visible();
    // A quantidade já está em cada filtro; o título só diz o que está na grade.
    const fixed = { account: t('library.naConta'), installed: t('library.instalados'), apps: t('library.apps') }[state.filter];
    const fromStore = state.games.find((game) => game.source === state.filter);
    setText('lib-count', fixed || (fromStore ? storeName(fromStore) : t('library.todaBiblioteca')));
    grid.hidden = !state.games.length; // sem jogos, o convite fica só no topo
    grid.innerHTML = list.length ? list.map(card).join('') : `<div class="sheet empty-art"><span>${t('library.nadaEsseFiltro')}</span></div>`;
  }

  function render() { renderFilters(); renderHero(); renderAccounts(); renderArtBanner(); renderShelves(); renderGrid(); if (state.open) renderGame(state.open); }

  /* ---------- Página do jogo ---------- */
  /* ---------- Dados completos (loja, conquistas, novidades) ---------- */
  const details = new Map(); // id -> { loading, data, error }
  const TABS = porIdioma(() => [['geral', t('library.visaoGeral')], ['conquistas', t('library.abaConquistas')], ['novidades', t('library.abaNovidades')], ['desempenho', t('library.abaDesempenho')]]);
  const KIND = porIdioma(() => ({ atualizacao: [t('library.atualizacao'), 'risk-baixo'], anuncio: [t('library.anuncio'), ''], noticia: [t('library.noticia'), ''] }));
  const num = (value) => (Number.isFinite(value) ? NexoI18n.fmtNumber(value) : '—');

  async function loadDetails(game, force = false) {
    if (!bridge?.getGameDetails || (!force && details.get(game.id)?.data)) return;
    details.set(game.id, { loading: true });
    if (state.open === game.id) renderGame(game.id);
    try { details.set(game.id, { data: await bridge.getGameDetails(game.id) }); }
    catch (error) { details.set(game.id, { error: error.message || t('library.naoFoiPossivelCarregar') }); }
    if (state.open === game.id) renderGame(game.id);
  }

  function consentCard(game) {
    return `<section class="sheet gp-consent"><div><h3>${t('library.verTudoDesteJogo')}</h3><p class="muted">${t('library.ficaLigadoAjustesDesligar', { v: t('library.descricaoCapturasTelaGeneros'), source: game.source === 'steam' ? '' : ` ${t('library.outrasLojasNomeExato')}` })}</p></div><button class="btn primary" type="button" data-allow-online="${escapeHtml(game.id)}">${t('library.permitirCarregar')}</button></section>`;
  }

  /** Aba "Visão geral" da página do jogo: capturas, descrição, requisitos e ficha da loja. */
  function overviewTab(game, info) {
    const store = info?.store;
    if (!store) return info?.appid === null ? '<p class="muted gp-empty">' + t('library.jogoNaoTemPagina') + '</p>' : '<p class="muted gp-empty">' + t('library.lojaNaoDevolveuDados') + '</p>';
    const facts = [[t('library.desenvolvedora'), store.developers.join(', ')], [t('library.distribuidora'), store.publishers.join(', ')], [t('library.lancamento'), store.comingSoon ? t('library.breve', { release: store.release }) : store.release], [t('library.generos'), store.genres.join(', ')], [t('library.precoLoja'), store.price], [t('library.avaliacoes'), store.recommendations ? t('library.recomendacoes', { recommendations: num(store.recommendations) }) : null], [t('library.abaConquistas'), store.achievementsTotal ? String(store.achievementsTotal) : null], [t('library.controle'), store.controller === 'full' ? t('library.suporteCompleto') : store.controller === 'partial' ? t('library.suporteParcial') : null]].filter(([, value]) => value);
    const shotButton = (shot, index) => `<button type="button" class="shot" data-shot="${index}"><img src="${escapeHtml(shot.thumb)}" alt="${t('library.captura', { n: index + 1 })}" loading="lazy" decoding="async" /></button>`;
    const shots = store.screenshots.length ? `<div class="shots">${store.screenshots.map(shotButton).join('')}</div>` : '';
    const more = store.about && store.about !== store.description ? `<details class="gp-more"><summary>${t('library.lerMais')}</summary><p class="gp-about">${escapeHtml(store.about)}</p></details>` : '';
    const categoryChip = (item) => `<span class="chip">${escapeHtml(item)}</span>`;
    const categories = store.categories.length ? `<div class="chips-row">${store.categories.map(categoryChip).join('')}</div>` : '';
    const minimum = store.requirements.minimum ? `<pre>${escapeHtml(store.requirements.minimum)}</pre>` : '';
    const recommended = store.requirements.recommended ? `<pre>${escapeHtml(store.requirements.recommended)}</pre>` : '';
    const requirements = store.requirements.minimum || store.requirements.recommended ? `<section class="sheet"><h3>${t('library.requisitosSistema')}</h3><div class="reqs">${minimum}${recommended}</div><p class="muted">${t('library.comparePcHardwareNexo')}</p></section>` : '';
    const header = store.header ? `<img class="gp-header" src="${escapeHtml(store.header)}" alt="" loading="lazy" />` : '';
    let metaTone = 'bad';
    if (store.metacritic >= 75) metaTone = 'good';
    else if (store.metacritic >= 50) metaTone = 'warn';
    const metacritic = store.metacritic ? `<div class="meta-score" data-tone="${metaTone}"><b>${Number(store.metacritic) || 0}</b><span>Metacritic</span></div>` : '';
    const fact = ([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
    return `<div class="gp-overview">
      <div class="gp-main">
        ${shots}
        <section class="sheet"><h3>${t('library.sobreJogo')}</h3><p class="gp-desc">${escapeHtml(store.description)}</p>${more}
          ${categories}</section>
        ${requirements}
      </div>
      <aside class="gp-side">
        ${header}
        ${metacritic}
        <dl class="facts">${facts.map(fact).join('')}</dl>
        <button class="btn sm" type="button" data-store-url="https://store.steampowered.com/app/${escapeHtml(store.appid)}/">${t('library.paginaLojaSteam')}</button>
        ${info.matched ? '<p class="muted">' + t('library.dadosPaginaSteamMesmo') + '</p>' : ''}
      </aside></div>`;
  }

  /** Aba "Conquistas": progresso da conta Steam ou o aviso do que falta para ver. */
  function achievementsTab(game, info) {
    const ach = info?.achievements;
    const c = state.connections?.steam;
    const notice = (title, text, action = '') => `<section class="sheet gp-notice"><h3>${title}</h3><p class="muted">${text}</p>${action}</section>`;
    if (!ach || ach.state === 'error') return notice(t('library.conquistasIndisponiveisAgora'), t('library.steamNaoRespondeuTente'));
    if (ach.state === 'other-store') return notice(t('library.conquistasOutraLoja'), t('library.jogoConquistasDessaLoja', { sourceLabel: escapeHtml(storeName(game)) }));
    if (ach.state === 'needs-steam') return notice(t('library.conecteSteam'), t('library.conquistasSaoContaConecte'), `<button class="btn primary sm" type="button" data-open-connections>${t('library.conectar')}</button>`);
    const account = c?.personaName ? ` ${t('library.contaNome', { name: escapeHtml(c.personaName) })}` : '';
    if (ach.state === 'needs-key') return notice(t('library.entreSteamVerConquistas'), t('library.progressoConquistasVemConta', { account }), '<button class="btn primary sm" type="button" data-open-connections>' + t('library.entrarSteam') + '</button>');
    if (ach.state === 'none') return notice(t('library.semConquistas'), t('library.jogoNaoTemConquistas'));
    const pct = ach.total ? Math.round((ach.unlocked / ach.total) * 100) : 0;
    const privateNote = ach.state === 'private' ? '<p class="notes-line">' + t('library.perfilSteamDetalhesJogo') + '</p>' : '';
    const progressText = ach.unlocked === ach.total && ach.total ? t('library.platinou') : t('library.faltamPorcentagemCadaQuantos', { unlocked: ach.total - ach.unlocked });
    const achItem = (item) => {
      const icon = item.icon ? `<img src="${escapeHtml(item.icon)}" alt="" loading="lazy" decoding="async" />` : '<span class="ach-blank"></span>';
      const date = item.achieved && item.unlockedAt ? `<small>${when(item.unlockedAt)}</small>` : '';
      const rarity = (item.percent ?? null) !== null ? `<em class="${item.percent < 5 ? 'rare' : ''}">${percent(item.percent)}</em>` : '';
      return `<li class="${item.achieved ? 'got' : 'locked'}">${icon}
        <div><strong>${escapeHtml(item.name)}</strong><span>${item.description ? escapeHtml(item.description) : item.hidden ? t('library.conquistaOculta') : ''}</span></div>
        <div class="ach-meta">${date}${rarity}</div></li>`;
    };
    return `<section class="sheet ach-head"><div class="ach-ring" data-css="--p:${pct}"><b>${pct}%</b></div><div><h3>${t('library.conquistas', { unlocked: ach.unlocked, total: ach.total })}</h3><div class="progress-track"><span data-css="width:${pct}%"></span></div>
        <p class="muted">${progressText}</p>${privateNote}</div></section>
      <ul class="ach-list">${ach.list.map(achItem).join('')}</ul>`;
  }

  function newsTab(game, info) {
    const news = info?.news || [];
    if (!news.length) return '<p class="muted gp-empty">' + t('library.semNovidadesPublicadasSteam') + '</p>';
    const newsItem = (item) => {
      const [label, tone] = KIND[item.kind] || KIND.noticia;
      const link = item.url ? `<button class="link" type="button" data-store-url="${escapeHtml(item.url)}">${t('library.lerCompletoSteam')}</button>` : '';
      return `<li class="news-item" data-kind="${escapeHtml(item.kind)}"><div class="news-head"><span class="chip ${tone}">${label}</span><span class="muted">${item.date ? when(item.date) : ''} · ${escapeHtml(item.source)}</span></div>
      <h4>${escapeHtml(item.title)}</h4><p>${escapeHtml(item.summary)}</p>${link}</li>`;
    };
    return `<ol class="news">${news.map(newsItem).join('')}</ol>`;
  }

  function performanceTab(game, sessions) {
    const sessionItem = (session) => {
      const fps = session.report?.fps ? `${dec(session.report.fps.avgFps)} FPS · ${t('library.umPorCentoBaixo')} ${dec(session.report.fps.p1LowFps)}` : t('library.semFps');
      return `<li><button class="link" type="button" data-session="${escapeHtml(session.id)}">${when(session.startedAt)}</button><span>${fps}</span><small>${escapeHtml(session.report?.conclusion || '')}</small></li>`;
    };
    const sessionList = sessions.length ? `<ul class="game-sessions">${sessions.slice(0, 6).map(sessionItem).join('')}</ul>` : '';
    const playtime = (game.playtimeMin ?? null) !== null ? `<div><dt>${t('library.tempoJogo')}</dt><dd>${t('library.conta', { playtimeMin: escapeHtml(hours(game.playtimeMin)) })}</dd></div>` : '';
    return `<div class="split gp-body">
      <section class="sheet"><div class="sheet-head"><div><h3>${t('library.desempenhoNestePc')}</h3><p class="muted">${t('library.cadaBarraSessaoGravada')}</p></div></div>${window.NexoFpsChart(sessions)}
        ${sessionList}</section>
      <section class="sheet"><div class="sheet-head"><h3>${t('library.sobreCopia')}</h3></div><dl class="facts">
        <div><dt>${t('library.loja')}</dt><dd>${escapeHtml(storeName(game))}</dd></div><div><dt>${t('library.situacao')}</dt><dd>${game.installed ? t('library.instaladoNestePc') : game.fromAccount === 'xbox' ? t('library.historicoContaXbox') : t('library.contaNaoInstalado2')}</dd></div>
        <div><dt>${t('library.capa')}</dt><dd>${escapeHtml(coverName(game))}</dd></div>${playtime}</dl>
        <p class="muted">${t('library.nexoReconheceJogoPrimeiro')}</p></section></div><section class="sheet gp-perfil" id="gp-perfil" hidden></section>`;
  }

  /** Desenha a página do jogo (capa, botões, números e a aba aberta). */
  function renderGame(id) {
    const game = byId(id);
    const page = document.getElementById('game-page');
    if (!game) { closeGame(); return; }
    const sessions = sessionsOf(game);
    const last = sessions.find((session) => session.report?.fps)?.report.fps;
    const entry = details.get(game.id);
    const info = entry?.data;
    const ach = info?.achievements?.state === 'ok' || info?.achievements?.state === 'private' ? info.achievements : null;
    const stats = [[t('library.tempoJogo'), hours(game.playtimeMin) || '—'], [t('library.ultimaVez'), game.lastPlayed ? short(game.lastPlayed) : '—'], [t('library.abaConquistas'), ach?.state === 'ok' ? `${ach.unlocked}/${ach.total}` : info?.store?.achievementsTotal ? t('library.jogo2', { achievementsTotal: info.store.achievementsTotal }) : '—'], [t('library.tamanho'), game.sizeBytes ? formatBytes(game.sizeBytes) : '—'], [t('library.fpsMedio'), last ? dec(last.avgFps) : '—'], [t('library.umPorCentoBaixo'), last ? dec(last.p1LowFps) : '—']];
    const tab = state.tab || 'geral';
    let body = '';
    if (tab === 'desempenho') body = performanceTab(game, sessions);
    else if (entry?.loading) body = '<div class="gp-loading"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton short"></span><p class="muted">' + t('library.carregandoSteam') + '</p></div>';
    else if (entry?.error) body = `<p class="notes-line">${escapeHtml(entry.error)}</p>`;
    else if (!info || info.consent === false) body = consentCard(game);
    else body = tab === 'conquistas' ? achievementsTab(game, info) : tab === 'novidades' ? newsTab(game, info) : overviewTab(game, info);
    const updates = (info?.news || []).filter((item) => item.kind === 'atualizacao').length;
    const genres = info?.store?.genres?.length ? ` · ${escapeHtml(info.store.genres.slice(0, 3).join(' · '))}` : '';
    const tagline = info?.store?.description ? `<p class="gp-tagline">${escapeHtml(info.store.description)}</p>` : '';
    const recordButton = game.installed ? `<button class="btn" type="button" data-play-rec="${escapeHtml(game.id)}"><svg><use href="#i-record"/></svg>${t('library.jogarGravar')}</button>` : '';
    const playButtons = game.canLaunch ? `<button class="btn primary" type="button" data-play="${escapeHtml(game.id)}"><svg><use href="#i-play"/></svg>${game.installed ? t('library.jogar') : t('library.instalarPelaLoja')}</button>${recordButton}` : '';
    const revealButton = game.installed ? `<button class="btn ghost" type="button" data-reveal="${escapeHtml(game.id)}">${t('library.abrirPasta')}</button>` : '';
    const refreshButton = info?.appid ? `<button class="btn ghost" type="button" data-refresh-details="${escapeHtml(game.id)}">${t('library.atualizarDados')}</button>` : '';
    const removeButton = game.source === 'manual' ? `<button class="btn ghost" type="button" data-remove="${escapeHtml(game.id)}">${t('library.tirarBiblioteca')}</button>` : '';
    const statItem = ([label, value]) => `<div><b>${escapeHtml(value)}</b><span>${escapeHtml(label)}</span></div>`;
    const tabButton = ([key, label]) => {
      let extra = '';
      if (key === 'conquistas' && ach?.state === 'ok') extra = ` <small>${ach.unlocked}/${ach.total}</small>`;
      else if (key === 'novidades' && updates) extra = ` <small>${plural('library.nAtualizacoes', updates)}</small>`;
      return `<button type="button" role="tab" data-tab="${key}" aria-selected="${tab === key}">${label}${extra}</button>`;
    };
    page.innerHTML = `<div class="gp-backdrop" aria-hidden="true">${wideArt(game)}</div>
      <button class="btn ghost sm gp-back" type="button" data-close-game>${t('library.voltarBiblioteca')}</button>
      <header class="gp-head"><div class="cover gp-cover">${art(game, 'big')}</div><div class="gp-title">
        <span class="eyebrow">${escapeHtml(storeName(game))}${game.installed ? '' : t('library.naoInstalado2')}${genres}</span><span id="gp-forja"></span>${titleArt(game)}
        ${tagline}
        <div class="btn-row">${playButtons}${revealButton}<button class="btn ghost" type="button" data-cover="${escapeHtml(game.id)}">${t('library.trocarCapa')}</button>${refreshButton}${removeButton}</div>
      </div></header>
      <div class="gp-stats">${stats.map(statItem).join('')}</div>
      <nav class="gp-tabs" role="tablist">${TABS.map(tabButton).join('')}</nav>
      <div class="gp-tab-body">${body}</div>`;
    if (game.installed) void window.NexoForja.preencher(document.getElementById('gp-forja'), { id: game.id, nome: game.name });
    if (tab === 'desempenho' && game.installed) void window.NexoPerfilJogo.abrir(game, sessions);
    page.hidden = false;
    document.getElementById('lib-home').hidden = true;
  }
  function openGame(id) { state.open = id; state.tab = 'geral'; renderGame(id); document.getElementById('stage').scrollTo({ top: 0, behavior: 'smooth' }); const game = byId(id); if (game) void loadDetails(game); }
  function closeGame() { state.open = null; document.getElementById('game-page').hidden = true; document.getElementById('lib-home').hidden = false; }
  function showShot(index) {
    const shots = details.get(state.open)?.data?.store?.screenshots || [];
    let current = index;
    const html = () => `<img class="shot-full" src="${escapeHtml(shots[current].full)}" alt="${t('library.captura', { n: current + 1 })}" /><p class="muted">${t('library.capturaDe', { n: current + 1, total: shots.length })}</p>`;
    const dialog = Nexo.dialog({ title: byId(state.open)?.name || t('library.capturas'), wide: true, html: html(), actions: [
      { id: 'prev', label: t('library.anterior'), keepOpen: true, onClick: () => { current = (current - 1 + shots.length) % shots.length; dialog.setBody(html()); } },
      { id: 'next', label: t('library.proxima'), keepOpen: true, onClick: () => { current = (current + 1) % shots.length; dialog.setBody(html()); } },
      { id: 'close', label: t('window.close'), tone: 'primary' }] });
  }

  /* ---------- Ações ---------- */
  async function scan() {
    if (!bridge?.scanGames || state.loading) return;
    state.loading = true;
    render();
    const button = document.getElementById('lib-rescan');
    setButtonBusy(button, true, t('library.procurando'));
    try { [state.games, state.connections] = await Promise.all([bridge.scanGames(), bridge.getConnections?.().catch(() => null)]); state.loaded = true; }
    catch (error) { showToast(error.message || t('library.naoFoiPossivelLer')); }
    finally { state.loading = false; setButtonBusy(button, false); render(); }
  }

  async function fetchArt() {
    const ok = await Nexo.confirm({ title: t('library.buscarCapasOficiais'), body: t('library.cadaJogoSemCapa'), confirmLabel: t('library.buscarCapas') });
    if (!ok) return;
    state.art = { done: 0, total: state.games.filter((game) => !game.cover).length };
    renderArtBanner();
    try { const result = await bridge.fetchGameArt(); showToast(result.found ? plural('library.capasEncontradas', result.found) : t('library.nenhumaCapaNovaCorrespondencia')); }
    catch (error) { showToast(error.message || t('library.naoFoiPossivelBuscar')); }
    finally { state.art = null; markArtSeen(); renderArtBanner(); }
  }

  /** Abre o jogo pelo launcher dele e, se pedido, começa a gravar a sessão. */
  async function play(id, record) {
    const game = byId(id);
    if (!game) return;
    try {
      await bridge.launchGame(id);
      recordActivity(game.installed ? 'jogo-aberto' : 'instalacao-pedida', game.name);
      if (record && game.installed && !Nexo.sessions.isRecording()) {
        await Nexo.sessions.start({ name: game.name, gameId: game.id });
        showToast(t('library.gravandoSessaoPareSessoes', { name: game.name }), { label: t('library.ver'), run: () => Nexo.go('sessions') });
      } else showToast(game.installed ? t('library.abrindo', { name: game.name }) : t('library.abrindoLoja', { name: game.name }));
    } catch (error) { showToast(error.message || t('library.naoFoiPossivelAbrir')); }
  }

  async function syncAuto() {
    if (!bridge?.getSettings) return;
    try { document.getElementById('lib-auto').checked = (await bridge.getSettings()).autoSession; } catch { /* fora do desktop */ }
  }

  const view = document.querySelector('[data-view-panel="library"]');
  view.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-play],[data-play-rec],[data-game],[data-close-game],[data-reveal],[data-cover],[data-remove],[data-session],[data-connect-steam],[data-tab],[data-shot],[data-store-url],[data-allow-online],[data-refresh-details],[data-open-connections],#lib-connect,#art-fetch');
    if (!target) return;
    if (target.dataset.tab) { state.tab = target.dataset.tab; renderGame(state.open); return; }
    if (target.dataset.shot) { showShot(Number(target.dataset.shot)); return; }
    if (target.dataset.storeUrl) { bridge.openStoreUrl(target.dataset.storeUrl).catch((error) => showToast(error.message)); return; }
    if (target.dataset.allowOnline) { await bridge.setSettings({ onlineCovers: true }); const game = byId(target.dataset.allowOnline); if (game) { void loadDetails(game, true); } return; }
    if (target.dataset.refreshDetails) { const game = byId(target.dataset.refreshDetails); if (game) { void loadDetails(game, true); } return; }
    if ('openConnections' in target.dataset) { Nexo.openConnections?.(); return; }
    if (target.dataset.play) void play(target.dataset.play, false);
    else if (target.dataset.playRec) void play(target.dataset.playRec, true);
    else if (target.dataset.game && !target.closest('#game-page')) openGame(target.dataset.game);
    else if ('closeGame' in target.dataset) closeGame();
    else if (target.dataset.reveal) bridge.revealGame(target.dataset.reveal).catch((error) => showToast(error.message));
    else if (target.dataset.cover) { try { const result = await bridge.setGameCover(target.dataset.cover); if (result?.games) { state.games = result.games; render(); } } catch (error) { showToast(error.message || t('library.naoFoiPossivelUsar')); } }
    else if (target.dataset.remove) {
      const game = byId(target.dataset.remove);
      if (!await Nexo.confirm({ title: t('library.tirarBiblioteca2', { name: game?.name || t('library.jogo') }), body: t('library.soSaiListaNexo'), confirmLabel: t('library.tirarBiblioteca') })) return;
      try { const result = await bridge.removeManualGame(target.dataset.remove); state.games = result.games; closeGame(); render(); } catch (error) { showToast(error.message || t('library.naoFoiPossivelTirar')); }
    }
    else if (target.dataset.session) { Nexo.go('sessions'); Nexo.sessions.open(target.dataset.session); }
    else if (target.dataset.connectSteam) { try { state.connections = await bridge.connectSteam(target.dataset.connectSteam); showToast(t('library.steamConectadaAtualizandoBiblioteca')); void scan(); } catch (error) { showToast(error.message); } }
    else if (target.id === 'lib-connect') Nexo.openConnections?.();
    else if (target.id === 'art-fetch') void fetchArt();
  });
  document.getElementById('lib-sources').addEventListener('click', (event) => { const chip = event.target.closest('[data-lib-source]'); if (!chip) { return; } state.filter = chip.dataset.libSource; renderFilters(); renderGrid(); });
  document.querySelectorAll('[data-lib-sort]').forEach((button) => button.addEventListener('click', () => { state.sort = button.dataset.libSort; document.querySelectorAll('[data-lib-sort]').forEach((other) => other.setAttribute('aria-pressed', String(other === button))); renderGrid(); }));
  document.getElementById('lib-search').addEventListener('input', (event) => { state.query = event.target.value.trim(); if (state.query && state.filter === 'installed') { state.filter = 'all'; } renderFilters(); renderGrid(); });
  document.getElementById('lib-rescan').addEventListener('click', scan);
  // No topo vazio, os mesmos dois botões da barra (que some quando não há jogos).
  document.getElementById('lib-hero-actions').addEventListener('click', (event) => { const button = event.target.closest('[data-lib-do]'); if (button) document.getElementById(`lib-${button.dataset.libDo}`).click(); });
  document.getElementById('lib-add').addEventListener('click', async () => { try { const result = await bridge.addGame(); if (result?.games) { state.games = result.games; render(); showToast(t('library.jogoAdicionadoBiblioteca')); } } catch (error) { showToast(error.message || t('library.naoFoiPossivelAdicionar')); } });
  document.getElementById('lib-auto').addEventListener('change', async (event) => { try { await bridge.setSettings({ autoSession: event.target.checked }); showToast(event.target.checked ? t('library.nexoVaiGravarSozinho') : t('library.gravacaoAutomaticaDesligada')); } catch (error) { event.target.checked = !event.target.checked; showToast(error.message); } });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && state.open && Nexo.state.view === 'library' && !document.querySelector('.modal-backdrop')) closeGame(); });
  bridge?.onGamesUpdated?.((games) => { state.games = games; render(); });
  bridge?.onArtProgress?.((progress) => { state.art = progress; renderArtBanner(); });
  bridge?.onSettingsChanged?.((settings) => { document.getElementById('lib-auto').checked = settings.autoSession; });
  // Conta nova (ex.: "Entrar com a Steam"): a Biblioteca relê na hora se estiver aberta, ou na próxima vez que abrir.
  Nexo.on('connections', (connections) => { state.connections = connections; details.clear(); if (Nexo.state.view === 'library') void scan(); else state.stale = true; });
  Nexo.on('learned', () => { if (Nexo.state.view === 'library') render(); });
  Nexo.on('view', (name) => { if (name === 'library') { void syncAuto(); if (!state.loaded || state.stale) { state.stale = false; void scan(); } else render(); } });
  Nexo.commands.push({ get label() { return t('library.abrirBibliotecaJogos'); }, get hint() { return t('nav.games'); }, run: () => Nexo.go('library') }, { get label() { return t('library.procurarJogosInstaladosNovo'); }, get hint() { return t('nav.games'); }, run: () => { Nexo.go('library'); void scan(); } });
  render();
})();
