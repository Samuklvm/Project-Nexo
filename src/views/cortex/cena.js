/*
 * Cortex · o cenário pintado das salas e o passo dele no relógio único.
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
    { id: 'globo', file: 'globo.webp', depth: 0.32, off: true }, // fora da tela desde a 0.11.18: empurrava o conteúdo para baixo
    { id: 'perto', file: 'perto.webp', depth: 0.6 },
    { id: 'frente', file: 'frente.webp', depth: 1 }
  ];
  /*
   * Cada outra câmara tem o próprio cenário, com as mesmas camadas (sem o globo, que é o coração da biblioteca), em
   * assets/arte/cortex/cenario/<sala>/ (scripts/cenarios/<sala>.json): Análise = observatório, Sessões = câmara dos
   * registros, Laboratório = câmara de alquimia, Saúde = santuário. A Conversa não
   * tem cenário próprio: atrás dela fica sempre o papel de parede padrão, vivo (src/sky-cena.js). Carrega na primeira visita àquela sala; só o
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
  const ROOM_SCENES = ['analise', 'sessoes', 'laboratorio', 'saude'];
  const sceneHost = $id('cx-scene');
  const stageEl = $id('stage');
  const scene = { ready: null, on: false, layers: [], pointer: { x: 0, y: 0 }, target: null, lastMove: 0,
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
          scene.layers.push({ el, depth: layer.depth, group: sala });
        }
        return true;
      }));
    }
    return scene.loading.get(sala);
  }
  /** Mostra o cenário da sala (com uma passagem em degradê pelo CSS); sem o dela, fica o da biblioteca. */
  async function setSceneRoom(sala) {
    if (sala === 'conversa') return; // o cenário some pelo CSS e o papel de parede aparece
    const target = ROOM_SCENES.includes(sala) && (await ensureRoomScene(sala)) ? sala : 'investigacoes';
    if (cx.part !== sala && sala !== 'investigacoes') return; // a pessoa já trocou de sala enquanto carregava
    scene.room = target;
    sceneHost.dataset.sala = target;
    for (const [id, el] of scene.groups) {
      if (id === target) { el.hidden = false; requestAnimationFrame(() => el.classList.add('on')); } else { el.classList.remove('on'); setTimeout(() => { if (scene.room !== id) el.hidden = true; }, 700); }
    }
  }
  /** Carrega as camadas na primeira visita à página. Sem o céu (ou sem qualquer camada), fica o fundo de antes. */
  function ensureScene() {
    if (scene.ready || !sceneHost || cx.part === 'conversa') return scene.ready || Promise.resolve();
    scene.ready = Promise.all(SCENE.filter((layer) => !layer.off).map((layer) => new Promise((resolve) => {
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
        el.append(img);
        library.append(el);
        scene.layers.push({ el, depth: layer.depth, group: 'investigacoes' });
      }
      scene.on = true;
      if (cx.part !== 'investigacoes') void setSceneRoom(cx.part);
      sceneHost.classList.add('on');
      panel.classList.add('cx-scene-on');
    });
    return scene.ready;
  }
  addEventListener('pointermove', (event) => {
    if (Nexo.state.view !== 'cortex') return;
    const box = stageEl?.getBoundingClientRect() || { left: 0, top: 0, width: innerWidth, height: innerHeight };
    scene.target = { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: ((event.clientY - box.top) / box.height) * 2 - 1 };
    scene.lastMove = performance.now();
  }, { passive: true });
  /** Um passo do cenário: segue o mouse com inércia (sem mouse há 4 s, respira devagar) e a rolagem. */
  function sceneStep(t, dt) {
    if (!scene.on || cx.part === 'conversa') return;
    sceneHost.classList.add('moving');
    const idle = !scene.target || performance.now() - scene.lastMove > 4000;
    const goal = idle ? { x: Math.sin(t * 0.13) * 0.35, y: Math.cos(t * 0.09) * 0.22 } : scene.target;
    const k = 1 - Math.exp(-dt * (idle ? 0.8 : 3.2));
    scene.pointer.x += (goal.x - scene.pointer.x) * k;
    scene.pointer.y += (goal.y - scene.pointer.y) * k;
    const scroll = stageEl?.scrollTop || 0;
    for (const layer of scene.layers) {
      if (layer.group && layer.group !== scene.room) continue; // só o cenário da sala aberta se mexe
      const { x, y } = Page.parallax({ depth: layer.depth, pointer: scene.pointer, scroll, max: 30, scrollMax: 120 });
      layer.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    // Evento opcional: se falhar, encerra o evento e sorteia outro depois; a paralaxe e os vagalumes seguem.
    try {
      cx.ambientStep(t, dt);
    } catch (error) {
      // Vai para o registro de erros (o console da tela é vigiado; o mesmo erro só conta uma vez) em vez de sumir.
      console.warn('[Cortex] evento de ambiente falhou:', error instanceof Error ? error : String(error));
      cx.endEvent();
      cx.amb.next = null;
    }
  }
  Object.assign(cx, { ensureScene, scene, sceneHost, sceneStep, setSceneRoom });
})();
