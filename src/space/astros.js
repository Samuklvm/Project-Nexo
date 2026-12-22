/*
 * Astros: parte de src/space.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['space/astros'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { LAYOUTS, aurora, f1, nebula, realDefs, realSky, ringNebula, rng, spiral, starField } = ctx;
  /* ---------------- Astros ---------------- */
  /** Gigante gasoso com faixas (textura esticada na horizontal), sombra do lado sem sol e anel inclinado. */
  function giant(p, [x, y, s], lite) {
    const r = 52 * s;
    // Atributos direto no SVG: ele vira imagem, e imagem não lê o CSS da página.
    const ring = (part) => `<g opacity="${part === 'back' ? 0.55 : 1}"><ellipse rx="${f1(r * 1.72)}" ry="${f1(r * 0.34)}" fill="none" stroke="#ecd6ce" stroke-opacity="0.34" stroke-width="2.6" clip-path="url(#${p}-ring-${part})" /><ellipse rx="${f1(r * 1.45)}" ry="${f1(r * 0.28)}" fill="none" stroke="#ecd6ce" stroke-opacity="0.16" stroke-width="1.4" clip-path="url(#${p}-ring-${part})" /></g>`;
    const bands = lite ? '' : `<rect x="${f1(-r)}" y="${f1(-r)}" width="${f1(r * 2)}" height="${f1(r * 2)}" filter="url(#${p}-bands)" opacity="0.55" />`;
    return `<g class="space-giant" opacity="0.9" transform="translate(${f1(x)} ${f1(y)}) rotate(-16)">
      <circle r="${f1(r * 1.6)}" fill="url(#${p}-giant-glow)" />${ring('back')}
      <g clip-path="url(#${p}-giant-clip)"><circle r="${f1(r)}" fill="url(#${p}-giant)" />${bands}<circle r="${f1(r)}" fill="url(#${p}-giant-shade)" /></g>
      <circle r="${f1(r)}" fill="none" stroke="url(#${p}-giant-rim)" stroke-width="${f1(Math.max(0.8, r * 0.04))}" />${ring('front')}</g>`;
  }
  function giantDefs(p, s) {
    const r = 52 * s;
    return `<radialGradient id="${p}-giant" cx="0.66" cy="0.3" r="0.95"><stop offset="0" stop-color="#f3d9c8" /><stop offset="0.3" stop-color="#c79aa0" /><stop offset="0.62" stop-color="#6c4a86" /><stop offset="1" stop-color="#1a1230" /></radialGradient>
      <radialGradient id="${p}-giant-shade" cx="0.78" cy="0.22" r="1.05"><stop offset="0.42" stop-color="#000" stop-opacity="0" /><stop offset="0.8" stop-color="#000" stop-opacity="0.72" /><stop offset="1" stop-color="#000" stop-opacity="0.92" /></radialGradient>
      <linearGradient id="${p}-giant-rim" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe6d2" stop-opacity="0.55" /><stop offset="0.45" stop-color="#ffe6d2" stop-opacity="0" /></linearGradient>
      <radialGradient id="${p}-giant-glow"><stop offset="0.58" stop-color="#c7a4ff" stop-opacity="0.08" /><stop offset="1" stop-color="#c7a4ff" stop-opacity="0" /></radialGradient>
      <filter id="${p}-bands" x="${f1(-r)}" y="${f1(-r)}" width="${f1(r * 2)}" height="${f1(r * 2)}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="${(0.6 / r).toFixed(4)} ${(6 / r).toFixed(4)}" numOctaves="4" seed="5" /><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 0.86  0 0 0 0 0.8  1.6 0 0 0 -0.62" /></filter>
      <clipPath id="${p}-giant-clip"><circle r="${f1(r)}" /></clipPath>
      <clipPath id="${p}-ring-back"><rect x="${f1(-r * 2)}" y="${f1(-r)}" width="${f1(r * 4)}" height="${f1(r)}" /></clipPath>
      <clipPath id="${p}-ring-front"><rect x="${f1(-r * 2)}" y="0" width="${f1(r * 4)}" height="${f1(r)}" /></clipPath>`;
  }

  /** Buraco negro: disco de acreção inclinado, a sombra, o anel de fótons e o arco do disco de trás curvado por cima. */
  function hole(p, [x, y, s]) {
    const r = 11 * s;
    return `<g class="space-hole" transform="translate(${f1(x)} ${f1(y)}) rotate(-14)">
      <circle r="${f1(r * 3.4)}" fill="url(#${p}-hole-glow)" />
      <ellipse rx="${f1(r * 4.6)}" ry="${f1(r * 0.95)}" fill="url(#${p}-disk)" clip-path="url(#${p}-hole-top)" />
      <ellipse rx="${f1(r * 1.75)}" ry="${f1(r * 1.55)}" fill="none" stroke="url(#${p}-lens)" stroke-width="${f1(r * 0.5)}" clip-path="url(#${p}-hole-top)" />
      <circle r="${f1(r * 1.16)}" fill="none" stroke="#ffe8c7" stroke-opacity="0.6" stroke-width="${f1(Math.max(0.5, r * 0.07))}" />
      <circle r="${f1(r)}" fill="#000" />
      <ellipse rx="${f1(r * 4.6)}" ry="${f1(r * 0.95)}" fill="url(#${p}-disk)" clip-path="url(#${p}-hole-bottom)" /></g>`;
  }
  function holeDefs(p, s) {
    const r = 11 * s;
    return `<radialGradient id="${p}-disk"><stop offset="0.24" stop-color="#fff4dc" stop-opacity="0.9" /><stop offset="0.42" stop-color="#ffc77a" stop-opacity="0.75" /><stop offset="0.7" stop-color="#ff7b4a" stop-opacity="0.28" /><stop offset="1" stop-color="#ff5a3c" stop-opacity="0" /></radialGradient>
      <linearGradient id="${p}-lens" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd59a" stop-opacity="0.65" /><stop offset="1" stop-color="#ff9a5c" stop-opacity="0.08" /></linearGradient>
      <radialGradient id="${p}-hole-glow"><stop offset="0.15" stop-color="#ffb978" stop-opacity="0.12" /><stop offset="1" stop-color="#ff8a5c" stop-opacity="0" /></radialGradient>
      <clipPath id="${p}-hole-top"><rect x="${f1(-r * 6)}" y="${f1(-r * 6)}" width="${f1(r * 12)}" height="${f1(r * 6)}" /></clipPath>
      <clipPath id="${p}-hole-bottom"><rect x="${f1(-r * 6)}" y="0" width="${f1(r * 12)}" height="${f1(r * 6)}" /></clipPath>`;
  }
  /** Planeta pequeno com atmosfera: lado iluminado azul-esverdeado, sombra e a borda de luz fina. */
  const ice = (p, [x, y, s]) => `<g class="space-ice" transform="translate(${f1(x)} ${f1(y)})"><circle r="${f1(13 * s)}" fill="url(#${p}-ice-glow)" /><circle r="${f1(7 * s)}" fill="url(#${p}-ice)" /><circle r="${f1(7 * s)}" fill="url(#${p}-ice-shade)" /><circle r="${f1(7 * s)}" fill="none" stroke="url(#${p}-ice-rim)" stroke-width="0.7" /></g>`;
  const iceDefs = (p) => `<radialGradient id="${p}-ice" cx="0.32" cy="0.3" r="0.9"><stop offset="0" stop-color="#e8fbff" /><stop offset="0.4" stop-color="#6cc4dc" /><stop offset="0.8" stop-color="#1d4a68" /><stop offset="1" stop-color="#0a1b2c" /></radialGradient>
    <radialGradient id="${p}-ice-shade" cx="0.3" cy="0.28" r="1"><stop offset="0.5" stop-color="#000" stop-opacity="0" /><stop offset="1" stop-color="#000" stop-opacity="0.85" /></radialGradient>
    <linearGradient id="${p}-ice-rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bff3ff" stop-opacity="0.8" /><stop offset="0.5" stop-color="#bff3ff" stop-opacity="0" /></linearGradient>
    <radialGradient id="${p}-ice-glow"><stop offset="0.5" stop-color="#7fd8ff" stop-opacity="0.16" /><stop offset="1" stop-color="#7fd8ff" stop-opacity="0" /></radialGradient>`;
  function comet(p, [[hx, hy], [tx, ty]], n) {
    return `<g class="space-comet"><line x1="${f1(tx)}" y1="${f1(ty)}" x2="${f1(hx)}" y2="${f1(hy)}" stroke="url(#${p}-tail-${n})" stroke-width="1.2" stroke-linecap="round" /><circle cx="${f1(hx)}" cy="${f1(hy)}" r="4" fill="url(#${p}-halo)" /><circle cx="${f1(hx)}" cy="${f1(hy)}" r="1.1" fill="#f4fbff" /></g>`;
  }
  const tailDef = (p, [[hx, hy], [tx, ty]], n) => `<linearGradient id="${p}-tail-${n}" gradientUnits="userSpaceOnUse" x1="${f1(tx)}" y1="${f1(ty)}" x2="${f1(hx)}" y2="${f1(hy)}"><stop offset="0" stop-color="#9fdcff" stop-opacity="0" /><stop offset="1" stop-color="#e8f7ff" stop-opacity="0.65" /></linearGradient>`;

  /**
   * O <svg> do fundo, inteiro. `kind`: chart | sky | mini. `lite`: sem as texturas (filtros).
   */
  /**
   * `layer` (só na página): 'all' (padrão), 'sky' (fundo, nebulosa, galáxias e linhas, sem estrelas e sem aurora),
   * 'stars' (só as estrelas, fundo transparente) ou 'aurora' (só a aurora). As camadas separadas servem para gerar o
   * vídeo do fundo (dev/space-video): o sorteio é sempre o mesmo, então as estrelas ficam no mesmo lugar da imagem.
   */
  function svg(kind, { prefix = 'space', lite = false, layer = 'all' } = {}) {
    const L = LAYOUTS[kind] || LAYOUTS.chart;
    const rand = rng(L.seed);
    const p = `${prefix}-${kind}`;
    const neb = nebula(L, p, lite);
    const defs = `<defs>
      <radialGradient id="${p}-bg" cx="0.5" cy="0.5" r="0.7"><stop offset="0" stop-color="#03040a" /><stop offset="1" stop-color="#000000" /></radialGradient>
      <radialGradient id="${p}-fade" cx="0.5" cy="0.5" r="0.5"><stop offset="0.7" stop-color="#fff" /><stop offset="1" stop-color="#000" /></radialGradient>
      <mask id="${p}-mask" maskContentUnits="userSpaceOnUse"><rect x="${L.x}" y="${L.y}" width="${L.w}" height="${L.h}" fill="url(#${p}-fade)" /></mask>
      <radialGradient id="${p}-halo"><stop offset="0" stop-color="#ffffff" stop-opacity="0.42" /><stop offset="0.08" stop-color="#f4f7ff" stop-opacity="0.22" /><stop offset="0.22" stop-color="#e2ebff" stop-opacity="0.08" /><stop offset="0.5" stop-color="#d6e4ff" stop-opacity="0.02" /><stop offset="1" stop-color="#d6e4ff" stop-opacity="0" /></radialGradient>
      <linearGradient id="${p}-spike-h"><stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset="0.35" stop-color="#fff" stop-opacity="0.08" /><stop offset="0.5" stop-color="#fff" stop-opacity="0.45" /><stop offset="0.65" stop-color="#fff" stop-opacity="0.08" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></linearGradient>
      <linearGradient id="${p}-spike-v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset="0.35" stop-color="#fff" stop-opacity="0.08" /><stop offset="0.5" stop-color="#fff" stop-opacity="0.45" /><stop offset="0.65" stop-color="#fff" stop-opacity="0.08" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></linearGradient>
      <filter id="${p}-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="0.35" /></filter>
      <radialGradient id="${p}-galaxy"><stop offset="0" stop-color="#fff1dc" stop-opacity="0.85" /><stop offset="0.4" stop-color="#d8c9ff" stop-opacity="0.35" /><stop offset="1" stop-color="#9fb2ff" stop-opacity="0" /></radialGradient>
      ${neb.defs}${L.page ? realDefs(p, L) : giantDefs(p, L.giant[2]) + holeDefs(p, L.hole[2]) + iceDefs(p) + tailDef(p, L.comet, 1) + (L.comet2 ? tailDef(p, L.comet2, 2) : '')}
    </defs>`;
    /* Página: fundo preto e céu inteiro, sem borda. Constelação: sem fundo próprio (fica direto no céu da página); a
       nebulosa e as estrelas de perto se esvaem nas bordas, sem moldura, e os astros ficam por cima, inteiros. */
    let body;
    if (L.page) {
      const bg = `<rect x="${L.x}" y="${L.y}" width="${L.w}" height="${L.h}" fill="url(#${p}-bg)" />`;
      const glow = aurora(L, p, lite, rand);
      const field = starField(L, rand, p);
      const real = realSky(L, p);
      const extras = `${spiral(p, L.spiral, lite)}${ringNebula(p, L.ringNeb)}`;
      if (layer === 'sky') body = `${bg}${neb.body}${field.galaxies}${extras}${real.decor}`;
      else if (layer === 'stars') body = `${field.stars}${real.stars}`;
      else if (layer === 'aurora') body = glow;
      else body = `${bg}${glow}${neb.body}${field}${extras}${real.decor}${real.stars}`;
    } else {
      body = `<g mask="url(#${p}-mask)">${neb.body}${starField(L, rand, p)}</g>${comet(p, L.comet, 1)}${L.comet2 ? comet(p, L.comet2, 2) : ''}${ice(p, L.ice)}${hole(p, L.hole)}${giant(p, L.giant, lite)}`;
    }
    return `<svg class="space-art${L.page ? ' page' : ''}" viewBox="${L.x} ${L.y} ${L.w} ${L.h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${defs}${body}</svg>`;
  }

  /**
   * Desenha o céu numa imagem (canvas) do tamanho exato da caixa, uma vez: o SVG com as texturas vira bitmap e a tela
   * só compõe a imagem pronta (nada de refazer filtros ao rolar ou quando algo se mexe por cima). Refaz só quando o
   * tamanho muda de verdade. Densidade de pixels limitada a 2 (estrelas nítidas sem gastar memória à toa).
   */
  async function paint(canvas, kind, { prefix, lite }) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    const key = `${w}x${h}:${lite}`;
    if (canvas.dataset.key === key) return true;
    canvas.dataset.key = key;
    const markup = svg(kind, { prefix, lite }).replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" `);
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    try {
      const image = new Image();
      image.decoding = 'async';
      image.src = url;
      await image.decode();
      if (canvas.dataset.key !== key) return false;
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(image, 0, 0, w, h);
      canvas.dataset.ready = '1';
      return true;
    } catch {
      canvas.dataset.key = '';
      return false;
    } finally { URL.revokeObjectURL(url); }
  }
  /** Acompanha o tamanho da caixa (janela redimensionada, painel que aparece) e redesenha quando muda. */
  function watch(canvas, kind, options) {
    let timer = null;
    const redo = () => { clearTimeout(timer); timer = setTimeout(() => { void paint(canvas, kind, canvas.settings || options); }, 140); };
    if (typeof ResizeObserver === 'function') new ResizeObserver(redo).observe(canvas);
    void paint(canvas, kind, options);
    return redo;
  }

  /**
   * Põe o fundo atrás de um <svg> de constelação: embrulha os dois numa moldura (sem borda: o céu de perto se esvai e
   * a constelação flutua no céu da página). Chamar de novo só troca o fundo (por exemplo, ao entrar no modo Leve).
   */
  function mount(target, kind, options = {}) {
    if (!target || typeof document === 'undefined') return;
    let stage = target.parentElement;
    if (!stage?.classList.contains('space-stage')) {
      stage = document.createElement('div');
      stage.className = `space-stage space-${kind}`;
      target.parentElement.insertBefore(stage, target);
      stage.appendChild(target);
    }
    const lite = Boolean(options.lite);
    let art = stage.querySelector(':scope > .space-art');
    if (art && art.dataset.lite === String(lite)) return;
    if (!art) {
      art = document.createElement('canvas');
      art.className = 'space-art';
      art.setAttribute('aria-hidden', 'true');
      stage.insertBefore(art, stage.firstChild);
    }
    art.dataset.lite = String(lite);
    art.dataset.key = '';
    const settings = { prefix: options.prefix || target.id || 'space', lite };
    if (art.redo) { art.settings = settings; void paint(art, kind, settings); return; }
    art.settings = settings;
    art.redo = watch(art, kind, settings);
  }

  /*
   * O céu da página animado (dev/space-video): um vídeo em loop de 30 s a 30 quadros, em Full HD e em 4K, feito com as mesmas
   * camadas deste desenho. Quem toca é o decodificador de vídeo da placa (quase nada de processamento). O quadro mostra
   * a região central da página (1561 × 878 das 1600 × 1000 unidades), então o vídeo é posicionado para as estrelas
   * caírem no mesmo lugar da imagem parada que fica embaixo (a troca entre os dois não "pula").
   * Sem vídeo no modo Leve, com "reduzir movimento" do sistema ou se não der para tocar: fica a imagem parada.
   */
  const BASE = (typeof window !== 'undefined' && window.__assetBase) || '';
  const VIDEO = { src: `${BASE}assets/space/espaco.mp4`, src4k: `${BASE}assets/space/espaco-4k.mp4`, units: [1920 / (1968 / 1600), 1080 / (1968 / 1600)] };
  const motionReduced = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  function fitVideo(video, holder) {
    const W = holder.clientWidth;
    const H = holder.clientHeight;
    if (!W || !H) return;
    const [uw, uh] = VIDEO.units;
    const scale = Math.max(W / 1600, H / 1000, W / uw, H / uh);
    video.style.width = `${Math.ceil(uw * scale)}px`;
    video.style.height = `${Math.ceil(uh * scale)}px`;
    video.style.left = `${Math.floor((W - uw * scale) / 2)}px`;
    video.style.top = `${Math.floor((H - uh * scale) / 2)}px`;
  }
  /*
   * Full HD ou 4K: o 4K só entra quando a área na tela passa do Full HD (tela 1440p/4K ou escala alta) E a placa de
   * vídeo decodifica 4K no próprio hardware (decodingInfo.powerEfficient). Senão, Full HD: PC fraco nunca paga o 4K.
   */
  let can4k = null;
  async function hardware4k() {
    if (can4k !== null) return can4k;
    try {
      const info = await navigator.mediaCapabilities?.decodingInfo?.({ type: 'file', video: { contentType: 'video/mp4; codecs="avc1.640033"', width: 3840, height: 2160, bitrate: 20000000, framerate: 30 } });
      can4k = Boolean(info?.supported && info.powerEfficient);
    } catch { can4k = false; }
    return can4k;
  }
  const needs4k = (holder) => { const dpr = window.devicePixelRatio || 1; return Math.max((holder.clientWidth * dpr) / 1920, (holder.clientHeight * dpr) / 1080) > 1.15; };
  async function chooseSource(video, holder) {
    const want = needs4k(holder) && (await hardware4k()) && holder.dataset.video4k !== 'off' ? VIDEO.src4k : VIDEO.src;
    if (!video.isConnected || video.dataset.src === want) return;
    const at = video.currentTime || 0;
    video.dataset.src = want;
    video.src = want;
    if (at) video.addEventListener('loadedmetadata', () => { try { video.currentTime = at % (video.duration || 30); } catch { /* sem pular */ } }, { once: true });
    if (holder.dataset.play === '1' && !document.hidden) { const attempt = video.play(); if (attempt?.catch) attempt.catch(() => {}); }
  }
  function pageVideo(holder, lite) {
    let video = holder.querySelector('video.space-video');
    if (lite || motionReduced() || holder.dataset.video === 'off') {
      if (video) { video.pause(); video.remove(); }
      if (holder.dataset.video !== 'off') delete holder.dataset.video;
      return null;
    }
    if (video) return video;
    video = document.createElement('video');
    video.className = 'space-video';
    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;
    video.setAttribute('aria-hidden', 'true');
    video.tabIndex = -1;
    video.addEventListener('playing', () => { holder.dataset.video = 'on'; });
    // Sem o 4K (arquivo ou decodificador): volta para o Full HD. Sem o Full HD: fica a imagem parada nesta sessão.
    video.addEventListener('error', () => {
      if (video.dataset.src === VIDEO.src4k) { holder.dataset.video4k = 'off'; video.dataset.src = ''; void chooseSource(video, holder); return; }
      holder.dataset.video = 'off';
      video.remove();
    });
    holder.appendChild(video);
    fitVideo(video, holder);
    void chooseSource(video, holder);
    let timer = 0;
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        fitVideo(video, holder);
        // Janela cresceu (maximizou numa tela grande): troca para o 4K quando valer, sem voltar ao Full HD depois.
        clearTimeout(timer);
        timer = setTimeout(() => { if (video.dataset.src !== VIDEO.src4k) void chooseSource(video, holder); }, 600);
      }).observe(holder);
    }
    return video;
  }
  /** Toca ou pausa o céu animado (pausa fora da página, com a janela escondida ou minimizada). */
  function playPage(holder, on) {
    if (holder) holder.dataset.play = on ? '1' : '';
    const video = holder?.querySelector('video.space-video');
    if (!video || !video.dataset.src) return;
    if (on && !document.hidden) { const attempt = video.play(); if (attempt?.catch) attempt.catch(() => {}); } else video.pause();
  }

  /** O céu da página inteira (atrás de tudo, parado enquanto o conteúdo rola), com o vídeo por cima quando dá. */
  function mountPage(holder, options = {}) {
    if (!holder || typeof document === 'undefined') return;
    const lite = Boolean(options.lite);
    pageVideo(holder, lite);
    let art = holder.querySelector('canvas');
    if (art && art.dataset.lite === String(lite)) return;
    if (!art) { art = document.createElement('canvas'); art.className = 'space-art page'; holder.insertBefore(art, holder.firstChild); }
    art.dataset.lite = String(lite);
    art.dataset.key = '';
    const settings = { prefix: 'page', lite };
    art.settings = settings;
    if (art.redo) { void paint(art, 'page', settings); return; }
    art.redo = watch(art, 'page', settings);
  }
  Object.assign(ctx, { VIDEO, mount, mountPage, playPage, svg });
});
