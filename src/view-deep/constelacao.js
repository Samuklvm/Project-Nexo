/*
 * Constelação: parte de src/view-deep.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-deep/constelacao'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const { panel } = ctx;
  const intro = document.getElementById('deep-intro');
  const runBox = document.getElementById('deep-run');
  const reportBox = document.getElementById('deep-report');
  const sky = document.getElementById('deep-sky');
  const factsList = document.getElementById('deep-facts');
  // Dentro do Cortex o cenário da biblioteca já é o fundo: o espaço profundo animado da página não liga lá.
  const inCortex = Boolean(panel.closest('[data-view-panel="cortex"]'));
  const pageView = inCortex ? 'cortex' : 'analysis';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const NODES = NexoDeep.NODES;
  const STAGES = NexoDeep.STAGES;
  const POS = { cpu: [190, 70], memory: [420, 58], board: [310, 148], gpu: [522, 152], disk: [108, 178], windows: [236, 238], network: [452, 236] };
  // Carta celeste do relatório: a mesma constelação, mais larga, com o nome de cada peça embaixo da estrela.
  const CHART = { cpu: [250, 86], memory: [640, 72], board: [480, 160], gpu: [815, 150], disk: [130, 190], windows: [345, 238], network: [680, 236] };
  const TOP = new Set(['cpu', 'memory']);
  /** No Linux a estrela do sistema se chama "Sistema", não "Windows". */
  const labelOf = (item, platform = Nexo.platform) => (item.id === 'windows' && platform === 'linux' ? t('cortex.deep.sistema') : item.label);
  const EDGES = [['cpu', 'memory'], ['cpu', 'board'], ['memory', 'board'], ['board', 'gpu'], ['board', 'disk'], ['board', 'windows'], ['board', 'network'], ['windows', 'network'], ['gpu', 'network'], ['disk', 'windows'], ['memory', 'gpu']];
  const SEVERITY = { get alta() { return t('cortex.deep.gravidadeResolver'); }, get media() { return t('cortex.deep.valeAjustar'); }, get baixa() { return t('cortex.deep.sugestao'); }, get info() { return t('cortex.deep.saber'); }, get ok() { return t('cortex.deep.gravidadeCerto'); } };
  const CONFIDENCE = { get alta() { return t('cortex.deep.confiancaAlta'); }, get media() { return t('cortex.deep.confiancaMedia'); }, get baixa() { return t('cortex.deep.confiancaBaixa'); } };
  const AREA = { get memoria() { return t('cortex.deep.memoria'); }, get video() { return t('cortex.deep.videoTela'); }, get disco() { return t('cortex.deep.disco'); }, windows: 'Windows', get processador() { return t('cortex.deep.processador'); }, get rede() { return t('cortex.deep.rede'); }, get energia() { return t('cortex.deep.energia'); }, get fundo() { return t('cortex.deep.tras'); } };
  ctx.running = false;
  ctx.startedAt = 0;
  ctx.clock = null;
  ctx.lastReport = null;
  ctx.loadedLast = false;

  /* ---------------- Constelação ---------------- */
  /** Véu de nebulosa: um degradê radial de uma cor só, bem suave. */
  const veil = (id, color, opacity) => `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}" /><stop offset="1" stop-color="${color}" stop-opacity="0" /></radialGradient>`;
  /**
   * Estrela de quatro pontas com lados curvos (um brilho, como nas fotos), a vertical um pouco mais longa, uma
   * menor atravessada a 45° e o centro branco. O halo é um degradê na cor da própria estrela (definido aqui dentro
   * para herdar a cor): quase tudo no centro, e uma luz larga e fraquinha que some sem borda.
   */
  const sparkPath = (r) => {
    const h = r * 0.78;
    const c = r * 0.12;
    return `M0 ${-r}Q${c.toFixed(2)} ${(-c).toFixed(2)} ${h.toFixed(2)} 0Q${c.toFixed(2)} ${c.toFixed(2)} 0 ${r}Q${(-c).toFixed(2)} ${c.toFixed(2)} ${(-h).toFixed(2)} 0Q${(-c).toFixed(2)} ${(-c).toFixed(2)} 0 ${-r}Z`;
  };
  const starGlow = (prefix, id, glow) => `<radialGradient id="${prefix}-glow-${id}" class="deep-glowdef"><stop offset="0" class="g0" /><stop offset="0.07" class="g1" /><stop offset="0.2" class="g2" /><stop offset="0.48" class="g3" /><stop offset="1" class="g4" /></radialGradient>`
    + `<circle class="deep-glow" r="${glow}" fill="url(#${prefix}-glow-${id})" />`;
  const starSpark = (prefix, id, r) => `<radialGradient id="${prefix}-spark-${id}" class="deep-sparkdef" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${r}"><stop offset="0" class="s0" /><stop offset="0.14" class="s1" /><stop offset="0.48" class="s2" /><stop offset="1" class="s3" /></radialGradient>`
    + `<g class="deep-core"><path class="deep-spark minor" d="${sparkPath(r * 0.5)}" transform="rotate(45)" fill="url(#${prefix}-spark-${id})" filter="url(#${prefix}-soft)" /><path class="deep-spark" d="${sparkPath(r)}" fill="url(#${prefix}-spark-${id})" filter="url(#${prefix}-soft)" /><circle class="deep-heart" r="${(r * 0.12).toFixed(2)}" filter="url(#${prefix}-soft)" /></g>`;
  /** Borda macia do brilho (sem contorno duro): um desfoque mínimo, do tamanho de meio pixel. */
  const softDef = (prefix) => `<filter id="${prefix}-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="0.42" /></filter>`;
  /** O céu animado só toca com o espaço na tela: na Análise, fora da introdução e com a janela visível. */
  function spaceMotion() {
    const on = !inCortex && document.body.classList.contains('deep-space') && Nexo.state.view === pageView && !document.hidden;
    try { NexoSpace.playPage(document.getElementById('space-page'), on); } catch { /* sem vídeo: a imagem parada fica */ }
  }
  /** O céu da página inteira (src/space.js): desenhado na primeira vez que a verificação completa aparece. */
  function pageSpace() { try { NexoSpace.mountPage(document.getElementById('space-page'), { lite: Boolean(Nexo.effectsLite) }); spaceMotion(); } catch { /* sem o céu, a página continua */ } }
  /**
   * Atrás do tipo e do nome de cada peça, o espaço vira um borrão (vidro fosco entre o fundo e a constelação): as
   * estrelas e a nebulosa se dissolvem em volta das letras, que parecem feitas da mesma luz. Medido no próprio SVG e
   * posicionado em porcentagem, acompanha qualquer tamanho de tela. Só as estrelas já acesas ganham o véu.
   */
  function veilLabels(target) {
    const stage = target?.parentElement;
    if (!stage?.classList.contains('space-stage') || !target.isConnected || !target.getClientRects().length) return;
    const box = target.viewBox?.baseVal;
    if (!box?.width) return;
    const pads = [];
    for (const star of target.querySelectorAll('.deep-star')) {
      if ((star.dataset.state || 'done') === 'pending') continue;
      const texts = [...star.querySelectorAll('.deep-label, .deep-name')].filter((text) => text.textContent.trim());
      if (!texts.length) continue;
      const matrix = star.transform?.baseVal?.consolidate()?.matrix;
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const text of texts) {
        let rect = null;
        try { rect = text.getBBox(); } catch { rect = null; }
        if (!rect?.width) continue;
        x0 = Math.min(x0, rect.x); y0 = Math.min(y0, rect.y); x1 = Math.max(x1, rect.x + rect.width); y1 = Math.max(y1, rect.y + rect.height);
      }
      if (!Number.isFinite(x0)) continue;
      const cx = (matrix?.e || 0) + (x0 + x1) / 2;
      const cy = (matrix?.f || 0) + (y0 + y1) / 2;
      const w = x1 - x0 + 70;
      const h = y1 - y0 + 34;
      pads.push([((cx - box.x) / box.width) * 100, ((cy - box.y) / box.height) * 100, (w / box.width) * 100, (h / box.height) * 100, star.dataset.state || 'done']);
    }
    let layer = stage.querySelector(':scope > .space-veils');
    if (!layer) { layer = document.createElement('div'); layer.className = 'space-veils'; layer.setAttribute('aria-hidden', 'true'); stage.insertBefore(layer, target); }
    const key = pads.map((pad) => pad.map((value) => (typeof value === 'number' ? value.toFixed(1) : value)).join(',')).join('|');
    if (layer.dataset.key === key) return;
    layer.dataset.key = key;
    layer.replaceChildren(...pads.map(([left, top, width, height, state]) => {
      const veil = document.createElement('i');
      veil.className = 'space-veil';
      veil.dataset.state = state;
      Object.assign(veil.style, { left: `${left.toFixed(2)}%`, top: `${top.toFixed(2)}%`, width: `${width.toFixed(2)}%`, height: `${height.toFixed(2)}%` });
      return veil;
    }));
  }
  /** O espaço profundo atrás de uma constelação (src/space.js), sem a textura no modo Leve. */
  function space(target, kind) {
    try { NexoSpace.mount(target, kind, { lite: Boolean(Nexo.effectsLite) }); } catch { /* sem o fundo, a constelação continua */ }
    requestAnimationFrame(() => veilLabels(target));
  }
  /** Desenha a constelação (poeira, linhas, peças) num SVG; serve para a análise ao vivo, a apresentação e o relatório. */
  function buildSky(target) {
    if (!target || target.dataset.ready) return;
    const edges = EDGES.map(([a, b]) => `<line class="deep-edge" data-a="${a}" data-b="${b}" x1="${POS[a][0]}" y1="${POS[a][1]}" x2="${POS[b][0]}" y2="${POS[b][1]}" pathLength="1" />`).join('');
    // Nebulosa de cada peça: acende junto com a estrela (âmbar quando ela tem algo para ajustar).
    const prefix = target.id || 'sky';
    const defs = '<defs>' + veil(prefix + '-neb', '#ffe7b8', 0.06) + veil(prefix + '-neb-warn', '#ffc98a', 0.12) + softDef(prefix) + '</defs>';
    const stars = NODES.map((item) => {
      const [x, y] = POS[item.id];
      return `<g class="deep-star" data-node="${item.id}" data-state="pending" transform="translate(${x} ${y})">
        <circle class="deep-neb" r="84" fill="url(#${prefix}-neb)" /><circle class="deep-neb deep-neb-warn" r="96" fill="url(#${prefix}-neb-warn)" />${starGlow(prefix, item.id, 24)}<circle class="deep-ring" r="14" />${starSpark(prefix, item.id, 10)}
        <text class="deep-label" y="${TOP.has(item.id) ? -26 : 34}">${escapeHtml(labelOf(item))}</text><text class="deep-name" y="${TOP.has(item.id) ? -26 : 52}"></text></g>`;
    }).join('');
    const comet = (i) => '<circle class="deep-comet" cx="' + (310 + 118 * Math.cos(i * 2.1)).toFixed(1) + '" cy="' + (148 + 62 * Math.sin(i * 2.1)).toFixed(1) + '" r="2.4" />';
    const comets = `<g class="deep-orbit" aria-hidden="true">${[0, 1, 2].map(comet).join('')}</g>`;
    target.innerHTML = `${defs}<g class="deep-edges">${edges}</g>${comets}<g class="deep-stars">${stars}</g>`;
    target.dataset.ready = '1';
    space(target, target.id === 'deep-intro-sky' ? 'mini' : 'sky');
  }
  function drawSky() {
    buildSky(sky);
  }
  Nexo.mountSpace = space;
  const calm = () => reduce.matches || Nexo.effectsLite;

  /*
   * Movimento no relógio único do app (30 quadros): pulso e anel da peça que está sendo examinada, cometas na
   * observação e o ponto do "agora". Parado com movimento reduzido, no modo Leve, com o app fora de foco e durante o
   * teste de carga (a animação não pode pesar na própria medição).
   */
  let motion = null;
  function startMotion() {
    if (motion || !Nexo.clock) return;
    const orbit = () => sky.querySelector('.deep-orbit');
    const dot = panel.querySelector('.deep-dot');
    motion = (now) => {
      if (!ctx.running || runBox.hidden) { motion = null; if (dot) { dot.style.opacity = ''; } panel.querySelector('.deep-stages li[data-state="active"]')?.style.removeProperty('--pulse'); return false; }
      if (calm() || document.hidden || sky.dataset.stage === 'load') return true;
      const s = now / 1000;
      for (const star of sky.querySelectorAll('.deep-star[data-state="active"]')) {
        star.querySelector('.deep-glow')?.setAttribute('transform', `scale(${(1 + 0.12 * Math.sin(s * 3.2)).toFixed(3)})`);
        star.querySelector('.deep-ring')?.setAttribute('transform', `rotate(${Math.round((s * 60) % 360)})`);
      }
      if (sky.dataset.stage === 'behind') orbit()?.setAttribute('transform', `rotate(${Math.round((s * 40) % 360)} 310 148)`);
      if (dot) dot.style.opacity = (0.65 + 0.35 * Math.cos(s * 5.2)).toFixed(2);
      const step = panel.querySelector('.deep-stages li[data-state="active"]');
      if (step) step.style.setProperty('--pulse', (0.5 + 0.5 * Math.sin(s * 3.4)).toFixed(2));
      return true;
    };
    Nexo.clock.add(motion);
  }

  /** Pinta estados numa constelação qualquer (estrelas e linhas). */
  function paintStates(target, nodes) {
    for (const star of target.querySelectorAll('.deep-star')) {
      const state = nodes[star.dataset.node] || 'pending';
      if (star.dataset.state !== state) star.dataset.state = state;
    }
    const lit = (id) => ['done', 'warn', 'seen', 'active'].includes(nodes[id]);
    const done = (id) => ['done', 'warn'].includes(nodes[id]);
    for (const edge of target.querySelectorAll('.deep-edge')) {
      let edgeState = 'pending';
      if (done(edge.dataset.a) && done(edge.dataset.b)) edgeState = 'done';
      else if (lit(edge.dataset.a) && lit(edge.dataset.b)) edgeState = 'seen';
      edge.dataset.state = edgeState;
    }
  }

  /** Escreve o nome curto de cada peça embaixo da estrela assim que ela é identificada ("Ryzen 7 5700X3D"). */
  function paintNames(target, names, nodes) {
    for (const star of target.querySelectorAll('.deep-star')) {
      const id = star.dataset.node;
      const name = (nodes?.[id] || 'pending') !== 'pending' && names?.[id] ? String(names[id]) : '';
      const text = star.querySelector('.deep-name');
      if (!text || text.textContent === name) continue;
      text.textContent = name;
      if (TOP.has(id)) star.querySelector('.deep-label')?.setAttribute('y', name ? '-44' : '-26');
      star.classList.toggle('named', Boolean(name));
    }
    veilLabels(target);
  }

  // Cada etapa tem a cor e o ícone da peça que ela examina; a de "por trás" é lilás e a de carga, cor de brasa.
  const STAGE_LOOK = { parts: ['cpu', 'i-chip'], memory: ['memory', 'i-ram'], video: ['gpu', 'i-gpu'], disk: ['disk', 'i-disk'], drivers: ['board', 'i-chip'], windows: ['windows', 'i-win'], network: ['network', 'i-net'], behind: ['board', 'i-eye'], load: ['heat', 'i-bolt'], cross: ['memory', 'i-spark'] };
  /** Nome da etapa na plataforma: no Linux a do sistema não se chama "Windows". */
  const stageName = (stage) => (stage?.id === 'windows' && Nexo.platform === 'linux' ? t('cortex.deep.sistema') : stage?.label || '');

  function paintSky(progress) {
    drawSky();
    if (progress.status === 'running') startMotion();
    sky.classList.toggle('calm', calm());
    const stage = STAGES[progress.stageIndex]?.id || (progress.status === 'done' ? 'done' : '');
    sky.dataset.stage = progress.status === 'running' ? stage : progress.status;
    for (const star of sky.querySelectorAll('.deep-star')) {
      const state = progress.nodes?.[star.dataset.node] || 'pending';
      if (star.dataset.state !== state) {
        star.dataset.state = state;
        if (state !== 'active') { star.querySelector('.deep-glow')?.removeAttribute('transform'); star.querySelector('.deep-ring')?.removeAttribute('transform'); }
      }
      star.dataset.hot = stage === 'load' && progress.status === 'running' && (star.dataset.node === 'cpu' || star.dataset.node === 'gpu') && state === 'active' ? '1' : '';
    }
    veilLabels(sky);
    const lit = (id) => ['done', 'warn', 'seen', 'active'].includes(progress.nodes?.[id]);
    const done = (id) => ['done', 'warn'].includes(progress.nodes?.[id]);
    for (const edge of sky.querySelectorAll('.deep-edge')) {
      const a = edge.dataset.a;
      const b = edge.dataset.b;
      let edgeState = 'pending';
      if (done(a) && done(b)) edgeState = 'done';
      else if (lit(a) && lit(b)) edgeState = 'seen';
      edge.dataset.state = edgeState;
    }
  }
  Object.assign(ctx, {
    AREA, CHART, CONFIDENCE, EDGES, NODES, SEVERITY, STAGES, STAGE_LOOK, TOP, buildSky, calm, drawSky, factsList,
    inCortex, intro, labelOf, pageSpace, pageView, paintNames, paintSky, paintStates, reportBox, runBox, sky,
    softDef, space, spaceMotion, stageName, starGlow, starSpark, veil, veilLabels
  });
};
