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

  // ---------- a cor e a festa da versão ----------

  const FONTE = '48px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  const linear = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  /** Os eixos de cor (a, b) do OKLab: o mesmo espaço do oklch() que o CSS usa. */
  function corDe(r8, g8, b8) {
    const [r, g, b] = [linear(r8), linear(g8), linear(b8)];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  /** O matiz que domina o desenho do emoji, em graus, ou null (cinza, ou sem fonte de emoji neste sistema). */
  function matizDe(emoji) {
    const tela = document.createElement('canvas');
    tela.width = 64; tela.height = 64;
    const c = tela.getContext('2d', { willReadFrequently: true });
    if (!c) return null;
    c.font = FONTE; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(emoji, 32, 34);
    const px = c.getImageData(0, 0, 64, 64).data;
    let x = 0; let y = 0; let pontos = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      const [a, b] = corDe(px[i], px[i + 1], px[i + 2]);
      x += a; y += b; pontos += 1;
    }
    return pontos > 100 && Math.hypot(x, y) / pontos > 0.02 ? (Math.atan2(y, x) * 180 / Math.PI + 360) % 360 : null;
  }
  const matizes = new Map();
  const matiz = (emoji) => { if (!matizes.has(emoji)) { try { matizes.set(emoji, matizDe(emoji)); } catch { matizes.set(emoji, null); } } return matizes.get(emoji); };
  /** A janela toda toma a cor do emoji da versão. Sem fonte de emoji (um Linux enxuto), voltam os desenhos do tom. */
  function vestir(card, nota) {
    card.classList.toggle('nv-sem-emoji', matiz('🌸') === null);
    const h = nota ? matiz(nota.emoji) : null;
    if (h === null) card.style.removeProperty('--nv-h'); else card.style.setProperty('--nv-h', h.toFixed(0));
  }
  const parado = () => Nexo.effectsLite || matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Os emojis da versão caem uma vez pela janela e somem. */
  function chover(card, emojis) {
    if (parado() || !emojis.length || card.classList.contains('nv-sem-emoji')) return;
    card.querySelector('.nv-chuva')?.remove();
    const chuva = document.createElement('div');
    chuva.className = 'nv-chuva';
    chuva.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 18; i += 1) {
      const gota = document.createElement('span');
      gota.textContent = emojis[i % emojis.length];
      for (const [k, v] of Object.entries({ x: `${(i * 37 + Math.random() * 12) % 100}%`, giro: `${Math.round(Math.random() * 240 - 120)}deg`, espera: `${Math.round(Math.random() * 600)}ms`, dura: `${1500 + Math.round(Math.random() * 900)}ms` })) gota.style.setProperty(`--${k}`, v);
      chuva.append(gota);
    }
    card.append(chuva);
    setTimeout(() => chuva.remove(), 3200);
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
        vestir(card, list[index]);
      } catch (error) {
        relatar(`a versão ${version} não montou (${error?.message || error})`, error);
        card.innerHTML = janela()?.reserva ? janela().reserva(version, { i18n: window.NexoI18n }) : '<div class="nv-main nv-reserva"><footer class="nv-foot"><button type="button" class="btn primary" data-nv="close">OK</button></footer></div>';
        card.classList.add('is-reserva');
        try { vestir(card, null); } catch { /* só a cor */ }
      }
      card.querySelector('.nv-body')?.scrollTo?.(0, 0);
      card.querySelector('.nv-rail [aria-current]')?.scrollIntoView?.({ block: 'nearest' });
      card.querySelector('.btn.primary')?.focus();
    };
    const ir = (novo) => { if (novo >= 0 && novo < list.length && novo !== index) { card.dataset.lado = novo > index ? 'antes' : 'depois'; index = novo; paint(); } };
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
      if (action === 'festa') chover(card, [list[index].emoji]);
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
      if (visivel(card) && !card.classList.contains('is-reserva')) chover(card, [list[index].emoji, ...janela().emojisDe(list[index])]);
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
