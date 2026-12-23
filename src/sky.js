/*
 * Céu vivo: estrelas que piscam, vagalumes que vagam (e chegam perto do mouse), estrelas cadentes e, às vezes,
 * uma chuva de meteoros. Um único canvas, no máximo 30 quadros por segundo (o relógio único de fx.js), com brilhos pré-desenhados.
 * Para sozinho com o app fora de foco, no modo Leve, com "menos movimento" do sistema e quando os efeitos
 * do céu são desligados em Ajustes. Se um quadro custar caro, o céu se ajusta e desenha menos coisas.
 */
(function () {
  const canvas = document.getElementById('ambient');
  if (!canvas) return;
  const context = canvas.getContext('2d', { alpha: true });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const PREFS_KEY = 'nexo-sky';
  const DEFAULTS = { fireflies: true, twinkle: true, meteors: true, showers: true, cursor: true, density: 'normal' };
  const DENSITY = { pouco: 0.55, normal: 1, muito: 1.6 };

  const prefs = (() => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return { ...DEFAULTS }; } })();
  Nexo.sky = {
    prefs: () => ({ ...prefs }),
    defaults: () => ({ ...DEFAULTS }),
    set(patch) {
      Object.assign(prefs, patch);
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* só nesta sessão */ }
      build();
      wake();
      Nexo.emit('sky', { ...prefs });
    },
    /** Chuva de meteoros agora (atalho e recurso de Ajustes). */
    shower: (auto = false) => { if (!still()) { shower(6); wake(); if (auto !== true) Nexo.emit('telemetry-ui', 'meteoros'); } },
    stats: () => ({ stars: stars.length, fireflies: flies.length, fps: Math.round(fps), budget: Math.round(scale * 100), animating: running })
  };

  let width = 0;
  let height = 0;
  let ratio = 1;
  let stars = [];
  let flies = [];
  let meteors = [];
  let scale = 1; // corte automático quando o quadro fica caro
  let running = false;
  let fps = 0;
  let costAvg = 0;
  let meteorTimer = null;
  let pointer = null;

  const still = () => reduce.matches || Nexo.effectsLite || document.hidden || document.body.classList.contains('idle');
  const rand = (a, b) => a + Math.random() * (b - a);
  // No fundo padrão a serra começa perto de um terço da tela: estrela mais baixa que isso piscaria em cima do campo.
  const ceuAte = () => (document.documentElement.style.getPropertyValue('--wallpaper-image') && document.body.dataset.fundo !== 'flores' ? 0.8 : 0.26);

  /* Brilhos pré-desenhados: desenhar um gradiente por partícula a cada quadro sairia caro. */
  function sprite(color, size = 48) {
    // OffscreenCanvas (0.11.18, item 8): o brilho é pintado fora do DOM, uma vez só.
    const off = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(size, size) : document.createElement('canvas');
    off.width = off.height = size;
    const c = off.getContext('2d');
    const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.12, color.replace('A', '0.95'));
    g.addColorStop(0.35, color.replace('A', '0.35'));
    g.addColorStop(1, color.replace('A', '0'));
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return off;
  }
  const FLY_SPRITES = [sprite('rgba(220,255,140,A)'), sprite('rgba(255,226,130,A)'), sprite('rgba(150,240,255,A)')];
  const STAR_SPRITE = sprite('rgba(200,225,255,A)', 24);

  // Reduzido pelo governador de quadros (0.11.18): densidade 1,0 até a folga voltar.
  const densidade = () => Math.min(devicePixelRatio || 1, Nexo.rage ? Nexo.rage.dpr() : 1.25);
  function resize() {
    ratio = densidade();
    width = Math.round(innerWidth * ratio);
    height = Math.round(innerHeight * ratio);
    vestir();
    build();
  }

  /**
   * O canvas só ocupa memória quando tem o que mostrar: no modo Leve ele fica sempre vazio, e escondido ninguém vê.
   * As estrelas e os vagalumes continuam nos mesmos lugares (width e height não mudam).
   */
  function vestir() {
    const vazio = Nexo.effectsLite || document.hidden;
    const w = vazio ? 1 : width;
    const h = vazio ? 1 : height;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function build() {
    const area = (width * height) / (ratio * ratio);
    const k = (DENSITY[prefs.density] || 1) * scale;
    const starCount = prefs.twinkle ? Math.round(Math.min(150, Math.max(50, area / 12000)) * k) : 0;
    stars = Array.from({ length: starCount }, () => ({
      x: Math.random() * width, y: Math.random() ** 1.4 * height * ceuAte(),
      r: rand(0.5, 1.5) * ratio, base: rand(0.25, 0.75), speed: rand(0.5, 1.7), phase: Math.random() * Math.PI * 2, bright: Math.random() < 0.08
    }));
    const flyCount = prefs.fireflies ? Math.round(Math.min(34, Math.max(12, area / 55000)) * k) : 0;
    flies = Array.from({ length: flyCount }, (_, i) => newFly(i));
  }
  function newFly(i) {
    return {
      x: Math.random() * width, y: height * rand(0.38, 0.98), seed: Math.random() * 1000 + i,
      vx: 0, vy: 0, size: rand(9, 18) * ratio, sprite: FLY_SPRITES[Math.random() < 0.55 ? 0 : Math.random() < 0.7 ? 1 : 2],
      glow: Math.random(), cycle: rand(2.6, 5.5), offset: Math.random() * 6
    };
  }

  // Estrelas cadentes reaproveitadas (ObjectPool, 0.11.18 item 6): uma chuva não cria objeto novo a cada vez.
  const meteorPool = window.NexoObjectPool ? NexoObjectPool.createPool({ create: () => ({}), max: 24 }) : null;
  function meteorOf(x, progress, speed, length, tilt) {
    const m = meteorPool ? meteorPool.acquire() : {};
    m.x = x; m.y = -30 * ratio; m.progress = progress; m.speed = speed; m.length = length; m.tilt = tilt;
    return m;
  }
  function spawnMeteor(delay = 0) {
    meteors.push(meteorOf(width * rand(0.35, 1.05), -delay, rand(0.55, 0.85), width * rand(0.08, 0.14), rand(0.75, 0.9)));
  }
  function shower(count) { for (let i = 0; i < count; i += 1) spawnMeteor(i * rand(0.18, 0.4)); }
  function scheduleMeteor() {
    clearTimeout(meteorTimer);
    meteorTimer = setTimeout(() => {
      if (prefs.meteors && !still()) {
        if (prefs.showers && Math.random() < 0.12) shower(Math.round(rand(3, 7))); else spawnMeteor();
        wake();
      }
      scheduleMeteor();
    }, rand(5500, 12500));
  }

  /** Desenha um quadro do céu vivo (estrelas, vagalumes, estrelas cadentes). */
  function draw(time, dt) {
    context.clearRect(0, 0, width, height);
    const t = time / 1000;

    if (stars.length) {
      for (const star of stars) {
        const onda = 0.5 + 0.5 * Math.sin(t * star.speed * 1.6 + star.phase);
        const twinkle = 0.12 + 1.1 * onda * onda;
        const alpha = Math.min(1, star.base * twinkle);
        if (star.bright) {
          const s = star.r * 9;
          context.globalAlpha = alpha * 0.9;
          context.drawImage(STAR_SPRITE, star.x - s / 2, star.y - s / 2, s, s);
        } else {
          context.globalAlpha = alpha;
          context.fillStyle = '#eee8dc';
          context.fillRect(star.x, star.y, star.r, star.r);
        }
      }
    }

    if (flies.length) {
      context.globalCompositeOperation = 'lighter';
      for (const fly of flies) {
        // Passeio suave (sem ruído caro): soma de senos com fase própria de cada vagalume.
        const wx = Math.sin(t * 0.31 + fly.seed) + Math.sin(t * 0.17 + fly.seed * 1.7) * 0.6;
        const wy = Math.cos(t * 0.27 + fly.seed * 0.9) + Math.sin(t * 0.13 + fly.seed * 2.3) * 0.5;
        fly.vx += (wx * 0.018 - fly.vx * 0.02) * dt;
        fly.vy += (wy * 0.014 - fly.vy * 0.02) * dt;
        if (pointer && prefs.cursor) {
          const dx = pointer.x - fly.x;
          const dy = pointer.y - fly.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 180 * ratio && dist > 20 * ratio) { fly.vx += (dx / dist) * 0.006 * dt; fly.vy += (dy / dist) * 0.006 * dt; }
        }
        fly.x += fly.vx * dt * ratio;
        fly.y += fly.vy * dt * ratio;
        if (fly.x < -40) fly.x = width + 30; else if (fly.x > width + 40) fly.x = -30;
        if (fly.y < height * 0.25) fly.vy += 0.01 * dt; else if (fly.y > height + 20) fly.y = height * 0.5;
        const phase = ((t + fly.offset) % fly.cycle) / fly.cycle;
        const glow = Math.max(0, Math.sin(phase * Math.PI)) ** 2.2;
        context.globalAlpha = 0.12 + glow * 0.88;
        const s = fly.size * (0.8 + glow * 0.5);
        context.drawImage(fly.sprite, fly.x - s / 2, fly.y - s / 2, s, s);
      }
      context.globalCompositeOperation = 'source-over';
    }

    if (meteors.length) {
      for (const meteor of meteors) {
        meteor.progress += (dt / 1000) * meteor.speed;
        const k = meteor.progress;
        if (k <= 0 || k >= 1) continue;
        const headX = meteor.x - k * width * 0.42;
        const headY = -30 * ratio + k * height * meteor.tilt;
        const alpha = Math.sin(k * Math.PI) * 0.8;
        const tailX = headX + meteor.length * 0.55;
        const tailY = headY - meteor.length * 0.83;
        const gradient = context.createLinearGradient(headX, headY, tailX, tailY);
        gradient.addColorStop(0, `rgba(240, 233, 220, ${alpha})`);
        gradient.addColorStop(1, 'rgba(200, 180, 140, 0)');
        context.globalAlpha = 1;
        context.strokeStyle = gradient;
        context.lineWidth = Math.max(1.2, width / 1300);
        context.lineCap = 'round';
        context.beginPath(); context.moveTo(headX, headY); context.lineTo(tailX, tailY); context.stroke();
        context.globalAlpha = alpha;
        context.drawImage(STAR_SPRITE, headX - 6 * ratio, headY - 6 * ratio, 12 * ratio, 12 * ratio);
      }
      let keep = 0;
      for (const meteor of meteors) {
        if (meteor.progress < 1) { meteors[keep] = meteor; keep += 1; } else if (meteorPool) meteorPool.release(meteor);
      }
      meteors.length = keep;
    }
    context.globalAlpha = 1;
  }

  /*
   * O pontinho de "Monitoramento ativo" anda junto com o céu, no mesmo quadro. Antes era uma animação de CSS na taxa
   * do monitor (veja Nexo.clock em fx.js).
   */
  const pulseDot = document.querySelector('.status-pill .pulse');
  function ambient(time) {
    if (pulseDot) pulseDot.style.setProperty('--pulse', (((time % 2400) / 2400) ** 0.8).toFixed(3));
  }

  /** Um quadro do céu: para quando não precisa animar e reduz a carga se o quadro passar do orçamento. */
  function frame(time, elapsed) {
    if (still()) { running = false; drawStill(); return false; }
    const dt = Math.min(elapsed, 100) / 16.7;
    const start = performance.now();
    draw(time, dt);
    ambient(time);
    const cost = performance.now() - start;
    costAvg = costAvg * 0.95 + cost * 0.05;
    fps = fps * 0.9 + (1000 / Math.max(elapsed, 1)) * 0.1;
    // Quadro caro (PC fraco ou janela enorme): desenha menos, sem travar o resto do app.
    if (costAvg > 5 && scale > 0.4) { scale = Math.max(0.4, scale - 0.15); costAvg = 0; build(); }
    const busy = stars.length || flies.length || meteors.length;
    if (!busy) { running = false; return false; }
    return true;
  }
  /** Quadro parado (sem animação): só as estrelas, para o céu não ficar vazio no modo Leve ou com menos movimento. */
  function drawStill() {
    context.clearRect(0, 0, width, height);
    if (Nexo.effectsLite || !prefs.twinkle) return;
    for (const star of stars) { context.globalAlpha = star.base * 0.7; context.fillStyle = '#eee8dc'; context.fillRect(star.x, star.y, star.r, star.r); }
    context.globalAlpha = 1;
  }
  function wake() {
    vestir();
    if (running) return;
    if (still()) { drawStill(); return; }
    running = true;
    Nexo.clock.add(frame);
  }

  addEventListener('resize', () => { resize(); wake(); });
  // Só parou ou voltou (janela escondida, jogo): a densidade é a mesma e cada estrela continua onde estava.
  Nexo.on('rage', () => { if (densidade() !== ratio) resize(); wake(); });
  addEventListener('pointermove', (event) => { pointer = { x: event.clientX * ratio, y: event.clientY * ratio }; }, { passive: true });
  document.addEventListener('pointerleave', () => { pointer = null; });
  document.addEventListener('visibilitychange', wake);
  for (const event of ['wallpaper', 'fundo']) Nexo.on(event, () => { build(); wake(); });
  Nexo.on('idle', wake);
  reduce.addEventListener?.('change', wake);
  // Modo Leve liga/desliga pela classe do body.
  new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // Clique duplo no céu vazio (fora dos painéis) solta uma estrela cadente: um segredo pequeno.
  document.addEventListener('dblclick', (event) => {
    if (still() || !prefs.meteors || event.target.closest('.sheet, button, input, a, .rail, .titlebar, .modal')) return;
    meteors.push(meteorOf(event.clientX * ratio + width * 0.12, 0, 0.8, width * 0.12, 0.82));
    wake();
  });

  resize();
  scheduleMeteor();
  wake();
})();
