/*
 * Cortex · o cenário pintado das salas (camadas, globo, o sonho em canvas) e o passo dele no relógio único.
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { $id, Page, panel, still } = cx;
  const SCENE_BASE = `${window.__assetBase || ''}assets/arte/cortex/cenario/`;
  const SCENE = [
    { id: 'ceu', file: 'ceu.webp', depth: 0.04 },
    { id: 'fundo', file: 'fundo.webp', depth: 0.12 },
    { id: 'meio', file: 'meio.webp', depth: 0.3 },
    { id: 'luzes', file: 'luzes.webp', depth: 0.3 },
    { id: 'globo', file: 'globo.webp', depth: 0.32, box: [990, 270, 420, 400] },
    { id: 'perto', file: 'perto.webp', depth: 0.6 },
    { id: 'frente', file: 'frente.webp', depth: 1 }
  ];
  /*
   * Cada outra câmara tem o próprio cenário, com as mesmas camadas (sem o globo, que é o coração da biblioteca), em
   * assets/arte/cortex/cenario/<sala>/ (scripts/cenarios/<sala>.json): Análise = observatório, Sessões = câmara dos
   * registros, Laboratório = câmara de alquimia, Saúde = santuário. Carrega na primeira visita àquela sala; só o
   * cenário da sala aberta se mexe.
   */
  const ROOM_SCENE = [
    { id: 'ceu', file: 'ceu.webp', depth: 0.04 },
    { id: 'fundo', file: 'fundo.webp', depth: 0.12 },
    { id: 'meio', file: 'meio.webp', depth: 0.3 },
    { id: 'luzes', file: 'luzes.webp', depth: 0.3 },
    { id: 'perto', file: 'perto.webp', depth: 0.6 },
    { id: 'frente', file: 'frente.webp', depth: 1 }
  ];
  const ROOM_SCENES = ['analise', 'sessoes', 'laboratorio', 'saude', 'conversa'];
  const sceneHost = $id('cx-scene');
  const stageEl = $id('stage');
  const scene = { ready: null, on: false, layers: [], globe: null, glow: null, core: null, pointer: { x: 0, y: 0 }, target: null, lastMove: 0, flash: 0,
    groups: new Map(), room: 'investigacoes', loading: new Map() };
  /** Grupo de camadas de uma câmara (div dentro do cenário); a troca de sala troca o grupo visível. */
  function sceneGroup(sala) {
    let el = scene.groups.get(sala);
    if (!el) {
      el = document.createElement('div');
      el.className = 'cx-room-scene';
      el.dataset.sala = sala;
      el.hidden = true;
      sceneHost.append(el);
      scene.groups.set(sala, el);
    }
    return el;
  }
  /** Carrega as camadas de uma câmara; arquivo faltando = a câmara fica com o cenário que já estava. */
  function loadLayers(list, base) {
    return Promise.all(list.map((layer) => new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async'; img.alt = ''; img.draggable = false;
      img.onload = () => resolve({ layer, img });
      img.onerror = () => resolve(null);
      img.src = base + layer.file;
    })));
  }
  /*
   * A sala Conversa ("O Campo do Sonho"): a base pintada vem da fábrica como a das outras câmaras (peças do acervo,
   * assets/arte/cortex/cenario/conversa/); src/cortex/sonho.js encaixa por cima, entre as camadas, a parte viva (estrelas,
   * flores e capim do acervo balançando, vagalumes), com a mesma paralaxe e parada no modo Leve e com "menos movimento".
   */
  cx.dream = null;
  let dreamReady = null;
  function ensureDream() {
    if (dreamReady) return dreamReady;
    if (!window.NexoSonho || !sceneHost) return Promise.resolve(false);
    dreamReady = window.NexoSonho.create(sceneGroup('conversa'), { base: `${SCENE_BASE}conversa/`, still: still() }).then((d) => {
      cx.dream = d;
      for (const { el, depth } of d.layers) scene.layers.push({ el, depth, box: null, group: 'conversa' });
      return true;
    }).catch((error) => { console.error(error); return false; });
    return dreamReady;
  }
  addEventListener('resize', () => { if (cx.dream) { cx.dream.resize(); if (still() || cx.part !== 'conversa') cx.dream.still(); } });
  function ensureRoomScene(sala) {
    if (!ROOM_SCENES.includes(sala) || !sceneHost) return Promise.resolve(false);
    if (!scene.loading.has(sala)) {
      scene.loading.set(sala, loadLayers(ROOM_SCENE, `${SCENE_BASE}${sala}/`).then((loaded) => {
        if (loaded.some((entry) => !entry)) return false;
        const group = sceneGroup(sala);
        for (const { layer, img } of loaded) {
          const el = document.createElement('div');
          el.className = 'cx-layer';
          el.dataset.l = layer.id;
          el.append(img);
          group.append(el);
          scene.layers.push({ el, depth: layer.depth, box: null, group: sala });
        }
        return true;
      }));
    }
    return scene.loading.get(sala);
  }
  /** Mostra o cenário da sala (com uma passagem em degradê pelo CSS); sem o dela, fica o da biblioteca. */
  async function setSceneRoom(sala) {
    const target = ROOM_SCENES.includes(sala) && (await ensureRoomScene(sala)) ? sala : 'investigacoes';
    if (target === 'conversa') await ensureDream();
    if (cx.part !== sala && sala !== 'investigacoes') return; // a pessoa já trocou de sala enquanto carregava
    scene.room = target;
    sceneHost.dataset.sala = target;
    for (const [id, el] of scene.groups) {
      if (id === target) { el.hidden = false; requestAnimationFrame(() => el.classList.add('on')); } else { el.classList.remove('on'); setTimeout(() => { if (scene.room !== id) el.hidden = true; }, 700); }
    }
  }
  /** Carrega as camadas na primeira visita à página. Sem o céu (ou sem qualquer camada), fica o fundo de antes. */
  function ensureScene() {
    if (scene.ready || !sceneHost) return scene.ready || Promise.resolve();
    scene.ready = Promise.all(SCENE.map((layer) => new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.alt = '';
      img.draggable = false;
      img.onload = () => resolve({ layer, img });
      img.onerror = () => resolve(null);
      img.src = SCENE_BASE + layer.file;
    }))).then((loaded) => {
      if (loaded.some((entry) => !entry)) return; // cenário pela metade não monta: fica o fundo antigo
      const library = sceneGroup('investigacoes');
      library.hidden = false;
      library.classList.add('on');
      for (const { layer, img } of loaded) {
        const el = document.createElement('div');
        el.className = 'cx-layer';
        el.dataset.l = layer.id;
        if (layer.box) {
          // O globo mora no vão do coração (no fluxo da página: rola junto com o conteúdo, mesmo sem efeitos).
          const globe = document.createElement('div');
          globe.className = 'cx-globe';
          globe.innerHTML = '<i class="cx-globe-silk"></i><i class="cx-globe-glow"></i><i class="cx-globe-core"></i>';
          globe.prepend(img);
          $id('cx-heart')?.append(globe);
          scene.globe = globe; scene.glow = globe.querySelector('.cx-globe-glow'); scene.core = globe.querySelector('.cx-globe-core');
          scene.layers.push({ el: globe, depth: layer.depth, box: layer.box, inPage: true });
          continue;
        }
        el.append(img);
        library.append(el);
        scene.layers.push({ el, depth: layer.depth, box: null, group: 'investigacoes' });
      }
      scene.on = true;
      if (cx.part !== 'investigacoes') setSceneRoom(cx.part);
      sceneHost.classList.add('on');
      panel.classList.add('cx-scene-on');
      placeGlobe();
    });
    return scene.ready;
  }
  /** O globo pende num fio de seda no pé do vão do coração; o fio desce da borda do salão (Page.heartLayout). */
  function placeGlobe() {
    const entry = scene.layers.find((layer) => layer.box);
    const heart = $id('cx-heart');
    if (!entry || !scene.globe || !heart || !heart.offsetHeight) return;
    const [, , bw, bh] = entry.box;
    const layout = Page.heartLayout(innerHeight);
    const w = layout.globe * (bw / bh);
    Object.assign(scene.globe.style, { left: `calc(50% - ${(w / 2).toFixed(1)}px)`, top: `${layout.top}px`, width: `${w.toFixed(1)}px`, height: `${layout.globe}px` });
    const silk = scene.globe.querySelector('.cx-globe-silk');
    if (silk) silk.style.height = `${layout.thread}px`;
  }
  addEventListener('resize', () => { if (scene.on) placeGlobe(); });
  addEventListener('pointermove', (event) => {
    if (Nexo.state.view !== 'cortex') return;
    const box = stageEl?.getBoundingClientRect() || { left: 0, top: 0, width: innerWidth, height: innerHeight };
    scene.target = { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: ((event.clientY - box.top) / box.height) * 2 - 1 };
    scene.lastMove = performance.now();
  }, { passive: true });
  /** Um passo do cenário: segue o mouse com inércia (sem mouse há 4 s, respira devagar) e a rolagem; o globo pulsa. */
  function sceneStep(t, dt) {
    if (!scene.on) return;
    sceneHost.classList.add('moving');
    const idle = !scene.target || performance.now() - scene.lastMove > 4000;
    const goal = idle ? { x: Math.sin(t * 0.13) * 0.35, y: Math.cos(t * 0.09) * 0.22 } : scene.target;
    const k = 1 - Math.exp(-dt * (idle ? 0.8 : 3.2));
    scene.pointer.x += (goal.x - scene.pointer.x) * k;
    scene.pointer.y += (goal.y - scene.pointer.y) * k;
    const scroll = stageEl?.scrollTop || 0;
    if (cx.dream && scene.room === 'conversa') cx.dream.step(t, dt);
    for (const layer of scene.layers) {
      if (layer.group && layer.group !== scene.room) continue; // só o cenário da sala aberta se mexe
      // Camadas fixas sobem devagar com a rolagem. O globo (no fluxo da página) só balança com o ponteiro: atraso na
      // rolagem soltaria o fio da borda do salão.
      const { x, y } = Page.parallax({ depth: layer.depth, pointer: scene.pointer, scroll: layer.inPage ? 0 : scroll, max: 30, scrollMax: 120 });
      layer.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    // O coração: brilho calmo; pulso lento pensando; mais forte no profundo; clarão quando uma causa é provada.
    const deep = (cx.rhythm?.state || cx.stats?.ritmo) === 'profundo';
    const thinking = deep || Boolean(cx.stats?.testando || cx.rhythm?.testando);
    const pulse = thinking ? 0.5 + 0.5 * Math.sin(t * (deep ? 1.6 : 0.9)) : 0;
    scene.flash = Math.max(0, scene.flash - dt * 0.7);
    const glow = 0.55 + (deep ? 0.2 : 0) + pulse * (deep ? 0.3 : 0.18) + scene.flash * 0.6;
    if (scene.glow) { scene.glow.style.opacity = Math.min(1, glow).toFixed(3); scene.glow.style.transform = `scale(${(1 + pulse * 0.06 + scene.flash * 0.35).toFixed(3)})`; }
    $id('cx-vigilia')?.style.setProperty('--pulse', (thinking ? pulse : 0.4).toFixed(2)); // lanternas acesas respiram no relógio único
    if (scene.core) scene.core.style.opacity = Math.min(1, 0.32 + pulse * 0.3 + scene.flash * 0.7).toFixed(3);
    // Evento opcional: se falhar, encerra o evento e sorteia outro depois; o brilho, a paralaxe e a poeira seguem.
    try {
      cx.ambientStep(t, dt);
    } catch (error) {
      // Vai para o registro de erros (o console da tela é vigiado; o mesmo erro só conta uma vez) em vez de sumir.
      console.warn('[Cortex] evento de ambiente falhou:', error instanceof Error ? error : String(error));
      cx.endEvent();
      cx.amb.next = null;
    }
  }
  Object.assign(cx, { ensureScene, placeGlobe, scene, sceneHost, sceneStep, setSceneRoom });
})();
