/*
 * Janela de novidades: abre uma vez depois de cada atualização e também por Atualizações.
 * Numa instalação nova não abre (a pessoa já tem a escolha de perfil e a pergunta da telemetria).
 * Espera outras janelas fecharem; Esc, o X ou o botão fecham. Setas (ou o trilho de versões) trocam de versão.
 * O HTML vem de src/novidades-janela.js. Aqui fica só o fluxo, blindado depois da 0.11.17 (a janela nem apareceu):
 *  - nota quebrada não derruba a janela: cai num cartão simples com o link do GitHub;
 *  - a versão só conta como vista quando a pessoa fecha a janela, e só se ela apareceu de verdade;
 *  - se a janela não ficar visível, o Nexo registra o aviso e tenta de novo no próximo início.
 */
(function () {
  const SEEN_KEY = 'nexo-novidades-seen';
  const VERSIONS_KEY = 'nexo-versions-seen';
  const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* só nesta sessão */ } };
  const janela = () => window.NexoNovidadesJanela;
  const relatar = (message, error) => {
    try { desktopBridge?.reportError?.({ level: 'aviso', message: `Novidades: ${message}`.slice(0, 300), stack: String(error?.stack || ''), context: { tela: 'novidades', vigia: 'novidades' } }); } catch { /* nunca derruba a tela */ }
  };

  /** As notas já normalizadas; nota quebrada fica de fora em vez de quebrar a lista. */
  function notas() {
    try { return (window.NexoNovidades?.versions || []).map((entry) => janela().normalizar(entry)).filter(Boolean); } catch (error) { relatar('notas ilegíveis', error); return []; }
  }

  /** Guarda a versão vista nesta máquina e devolve quantas já conhecia antes dela. */
  function remember(version) {
    let list = [];
    try { list = JSON.parse(read(VERSIONS_KEY) || '[]'); } catch { list = []; }
    if (!Array.isArray(list)) list = [];
    const antes = list.length;
    if (list[list.length - 1]?.version !== version) { list.push({ version, at: Date.now() }); write(VERSIONS_KEY, JSON.stringify(list.slice(-30))); }
    return antes;
  }

  const focaveis = (card) => [...card.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')];
  const visivel = (card) => {
    if (!card.isConnected) return false;
    const box = card.getBoundingClientRect();
    const estilo = getComputedStyle(card);
    return box.width > 40 && box.height > 40 && estilo.visibility !== 'hidden' && estilo.display !== 'none';
  };

  let open = null;
  /** Abre a janela na versão pedida, com navegação para as anteriores. onShown só roda se ela ficou visível. */
  function show(version, { onClosed = null, onShown = null } = {}) {
    const list = notas();
    let index = Math.max(0, list.findIndex((entry) => entry.version === version));
    const root = document.getElementById('modal-root') || document.body;
    const backdrop = document.createElement('div');
    backdrop.className = 'nv-backdrop';
    backdrop.innerHTML = '<div class="nv-card" role="dialog" aria-modal="true" aria-labelledby="nv-title"></div>';
    const card = backdrop.firstElementChild;
    const paint = () => {
      try {
        if (!list.length) throw new Error('nenhuma nota legível');
        card.innerHTML = janela().montar(list, index, { i18n: window.NexoI18n });
        card.classList.remove('is-reserva');
      } catch (error) {
        relatar(`a versão ${version} não montou (${error?.message || error})`, error);
        card.innerHTML = janela()?.reserva ? janela().reserva(version, { i18n: window.NexoI18n }) : '<div class="nv-main nv-reserva"><footer class="nv-foot"><button type="button" class="btn primary" data-nv="close">OK</button></footer></div>';
        card.classList.add('is-reserva');
      }
      card.querySelector('.nv-body')?.scrollTo?.(0, 0);
      card.querySelector('.nv-rail [aria-current]')?.scrollIntoView?.({ block: 'nearest' });
      card.querySelector('.btn.primary')?.focus();
    };
    const ir = (novo) => { if (novo >= 0 && novo < list.length && novo !== index) { index = novo; paint(); } };
    const close = () => { onClosed?.(); backdrop.classList.add('out'); setTimeout(() => backdrop.remove(), 200); document.removeEventListener('keydown', onKey, true); open = null; };
    const onKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); }
      if (event.key === 'ArrowLeft') ir(index + 1);
      if (event.key === 'ArrowRight') ir(index - 1);
      if (event.key === 'Tab') { // o foco não escapa para a tela de trás
        const itens = focaveis(card);
        if (!itens.length) return;
        const [primeiro, ultimo] = [itens[0], itens[itens.length - 1]];
        if (event.shiftKey && document.activeElement === primeiro) { event.preventDefault(); ultimo.focus(); }
        else if (!event.shiftKey && document.activeElement === ultimo) { event.preventDefault(); primeiro.focus(); }
      }
    };
    backdrop.addEventListener('click', (event) => {
      const alvo = event.target.closest('[data-nv], [data-nv-ir]');
      const action = alvo?.dataset.nv;
      if (event.target === backdrop || action === 'close') close();
      if (action === 'older') ir(index + 1);
      if (action === 'newer') ir(index - 1);
      if (action === 'github') desktopBridge?.openLink?.('releases')?.catch?.(() => {});
      if (alvo?.dataset.nvIr) ir(Number(alvo.dataset.nvIr));
    });
    document.addEventListener('keydown', onKey, true);
    root.append(backdrop);
    paint();
    open = close;
    // Confere dois quadros depois: se a janela não apareceu, registra e tenta a versão simples sem animação.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (open !== close) return;
      if (!visivel(card)) {
        relatar(`a janela da ${version} não ficou visível`);
        backdrop.classList.add('nv-plain');
        if (!card.classList.contains('is-reserva')) { card.innerHTML = janela()?.reserva?.(version, { i18n: window.NexoI18n }) || card.innerHTML; card.classList.add('is-reserva'); }
      }
      if (visivel(card)) onShown?.();
      else { relatar(`a janela da ${version} continua invisível; fica para o próximo início`); close(); }
    }));
    if (!Nexo.effectsLite) setTimeout(() => Nexo.sky?.shower?.(true), 350);
  }

  /** Abre as novidades. Sem `force`, só se a versão mudou desde a última vez. */
  Nexo.showNovidades = async function showNovidades({ force = false, tries = 0 } = {}) {
    let version = Nexo.state.snapshot?.version;
    if (!version) { try { version = (await desktopBridge?.getAppInfo?.())?.version; } catch { version = null; } }
    if (!version) return;
    if (!janela()) { relatar('src/novidades-janela.js não carregou'); return; }
    if (force) { open?.(); show(version); Nexo.emit('telemetry-ui', 'novidades'); return; }
    const conhecidas = remember(version);
    const seen = read(SEEN_KEY);
    if (seen === version) return;
    // Instalação nova: nada de histórico, perfil nem versão anterior. Marca como visto e não empilha mais uma janela.
    const fresh = !seen && !conhecidas && !read(Nexo.keys.history) && !read(Nexo.keys.profile);
    const temNota = notas().some((entry) => entry.version === version);
    if (!fresh && !temNota) relatar(`a versão ${version} saiu sem notas em src/novidades.js`);
    if (fresh || !temNota) { write(SEEN_KEY, version); return; }
    if (document.getElementById('modal-root')?.childElementCount || document.hidden) { setTimeout(() => Nexo.showNovidades({ tries: tries + 1 }), tries < 40 ? 4000 : 60000); return; } // nunca desiste: depois de 40 tentativas, espera mais entre elas
    // Vista só quando a pessoa fecha a janela que ela VIU (correção da 0.11.17): no Windows a primeira cópia do app pode
    // fechar logo depois de abrir para virar administrador, e a cópia nova não mostrava mais (a janela "piscava e sumia").
    let apareceu = false;
    show(version, { onShown: () => { apareceu = true; }, onClosed: () => { if (apareceu) write(SEEN_KEY, version); } });
    Nexo.emit('telemetry-ui', 'novidades-sozinha');
  };

  setTimeout(() => Nexo.showNovidades(), 2500);
})();
