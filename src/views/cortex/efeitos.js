/*
 * Cortex · efeitos em canvas (poeira, névoa, vagalumes, carretel): andam no Nexo.clock só com a página aberta, a
 * janela visível e em foco; param no modo Leve e com "menos movimento".
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { $id, FRAMES, art, ensureScene, panel, placeGlobe, reduce, refresh, sceneSettle, sceneStep, still } = cx;

  /* ---------- Efeitos (relógio único) ---------- */
  const fx = { on: false, t: 0, canvas: $id('cx-fx'), ctx: null, w: 0, h: 0, dpr: 1, parts: [], shots: [], nextSpark: 3 };
  const canRun = () => Nexo.state.view === 'cortex' && !document.hidden && !Nexo.isIdle?.() && !still() && Boolean(Nexo.clock);
  const rnd = (a, b) => a + Math.random() * (b - a);
  function sizeCanvas() {
    const box = fx.canvas.getBoundingClientRect();
    fx.dpr = Math.min(1.5, devicePixelRatio || 1);
    fx.w = box.width; fx.h = box.height;
    fx.canvas.width = Math.round(box.width * fx.dpr); fx.canvas.height = Math.round(box.height * fx.dpr);
    fx.ctx = fx.canvas.getContext('2d');
  }
  /** Vagalumes, cinzas e plumas: no máximo 29 partículas, só no salão do topo. */
  function seedParticles() {
    fx.parts = [];
    for (let i = 0; i < 22; i += 1) fx.parts.push({ kind: 'fly', x: rnd(0, fx.w), y: rnd(0, fx.h), vx: rnd(-6, 6), vy: rnd(-12, -4), s: rnd(10, 22), ph: rnd(0, 6.3), sp: rnd(0.6, 1.6) });
    for (let i = 0; i < 4; i += 1) fx.parts.push({ kind: 'ash', x: rnd(0, fx.w), y: rnd(-fx.h, fx.h), vx: rnd(-4, 4), vy: rnd(8, 16), s: rnd(8, 14), ph: rnd(0, 6.3), sp: rnd(0.4, 1) });
    for (let i = 0; i < 3; i += 1) fx.parts.push({ kind: 'down', x: rnd(0, fx.w), y: rnd(-fx.h, fx.h), vx: rnd(-3, 3), vy: rnd(6, 11), s: rnd(14, 20), ph: rnd(0, 6.3), sp: rnd(0.3, 0.7), v: i % 3 });
  }
  let glow = null;
  function glowSprite() {
    if (glow) return glow;
    glow = document.createElement('canvas');
    glow.width = glow.height = 32;
    const g = glow.getContext('2d');
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,246,214,1)'); grad.addColorStop(0.25, 'rgba(240,212,142,0.7)'); grad.addColorStop(1, 'rgba(240,212,142,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    return glow;
  }
  function drawParticles(dt) {
    const { ctx } = fx;
    if (!ctx) return;
    ctx.setTransform(fx.dpr, 0, 0, fx.dpr, 0, 0);
    ctx.clearRect(0, 0, fx.w, fx.h);
    const fly = art.get('vagalume') || glowSprite();
    const ash = art.get('cinza');
    const down = art.get('pluma');
    for (const p of fx.parts) {
      p.ph += dt * p.sp;
      p.x += (p.vx + Math.sin(p.ph) * (p.kind === 'fly' ? 8 : 14)) * dt;
      p.y += p.vy * dt;
      if (p.kind === 'fly' && p.y < -20) { p.y = fx.h + 20; p.x = rnd(0, fx.w); }
      if (p.kind !== 'fly' && p.y > fx.h + 20) { p.y = -20; p.x = rnd(0, fx.w); }
      if (p.x < -30) p.x = fx.w + 30; else if (p.x > fx.w + 30) p.x = -30;
      if (p.kind === 'fly') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(p.ph * 2.3));
        ctx.drawImage(fly, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      } else if (p.kind === 'ash') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.5;
        if (ash) ctx.drawImage(ash, p.x, p.y, p.s, p.s * 0.65); else { ctx.fillStyle = 'rgba(120,110,120,0.6)'; ctx.fillRect(p.x, p.y, p.s * 0.4, p.s * 0.25); }
      } else if (down) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(p.ph) * 0.6);
        ctx.drawImage(down, p.v * 38, 0, 38, 38, -p.s / 2, -p.s / 2, p.s, p.s);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  /** Um efeito de uma vez só (faísca, clarão, anel, brilho). Sem arte, o CSS desenha um brilho simples. */
  function burst(host, kinds) {
    if (!host || still()) return;
    for (const [cls, role] of kinds) {
      const el = document.createElement('i');
      el.className = `cx-burst ${cls}`;
      el.setAttribute('aria-hidden', 'true');
      host.append(el);
      fx.shots.push({ el, role, t: 0, cls });
    }
    wake();
  }
  function sparkle() {
    const nums = [...panel.querySelectorAll('.cx-stat b')];
    if (!nums.length || !art.has('brilho')) return;
    const host = nums[Math.floor(Math.random() * nums.length)];
    const el = document.createElement('i');
    el.className = 'cx-spark';
    el.style.left = `${rnd(0, Math.max(10, host.offsetWidth - 20)).toFixed(0)}px`;
    el.style.top = `${rnd(-8, 12).toFixed(0)}px`;
    host.append(el);
    fx.shots.push({ el, role: 'brilho', t: 0, cls: 'spark-num' });
  }
  function stepShots(dt) {
    fx.shots = fx.shots.filter((shot) => {
      shot.t += dt;
      const [frames, fps] = FRAMES[shot.role] || [1, 12];
      const duration = shot.cls === 'ring' ? 0.9 : Math.max(0.5, frames / fps);
      const k = shot.t / duration;
      if (k >= 1) { shot.el.remove(); return false; }
      if (art.has(shot.role) && frames > 1) shot.el.style.backgroundPositionX = `${((Math.min(frames - 1, Math.floor(k * frames)) / (frames - 1)) * 100).toFixed(2)}%`;
      if (shot.cls === 'ring') { shot.el.style.transform = `scale(${(0.4 + k * 1.1).toFixed(3)})`; shot.el.style.opacity = String((1 - k).toFixed(3)); }
      else if (!art.has(shot.role)) { shot.el.style.opacity = String((1 - k).toFixed(3)); shot.el.style.transform = `scale(${(0.6 + k * 0.8).toFixed(3)})`; }
      return true;
    });
  }
  function step(now, elapsed) {
    if (!canRun()) { fx.on = false; settle(); return false; }
    const dt = Math.min(elapsed, 250) / 1000;
    fx.t += dt;
    const t = fx.t;
    const [near, far] = panel.querySelectorAll('.cx-dust');
    if (near) near.style.transform = `translate3d(${(-(t * 7) % 512).toFixed(1)}px, ${(-(t * 4) % 512).toFixed(1)}px, 0)`;
    if (far) far.style.transform = `translate3d(${((t * 4) % 384).toFixed(1)}px, ${(-(t * 2) % 384).toFixed(1)}px, 0)`;
    const mist = panel.querySelector('.cx-mist');
    if (mist) mist.style.transform = `translate3d(${((t * 10) % 512).toFixed(1)}px, 0, 0)`;
    const rhythmEl = panel.querySelector('.cx-rhythm');
    const deep = rhythmEl?.classList.contains('deep');
    const spool = panel.querySelector('.cx-spool > svg, .cx-spool > img');
    if (spool) spool.style.transform = deep ? `rotate(${((t * 45) % 360).toFixed(1)}deg)` : `rotate(${(Math.sin(t * 0.8) * 4).toFixed(2)}deg)`;
    const runner = panel.querySelector('.cx-runner');
    if (runner && deep && art.has('ritmo-profundo')) runner.style.backgroundPositionX = `${((Math.floor(t * 12) % 8) / 7 * 100).toFixed(2)}%`;
    const mandala = panel.querySelector('.cx-thought.thinking .cx-mandala');
    if (mandala) mandala.style.transform = `rotate(${((t * 9) % 360).toFixed(1)}deg)`;
    if (t > fx.nextSpark) { fx.nextSpark = t + rnd(2.5, 5); sparkle(); }
    sceneStep(t, dt);
    drawParticles(dt);
    stepShots(dt);
    return true;
  }
  /** Parado (Leve, menos movimento, janela oculta): tudo fica no lugar, sem resto de efeito pela metade. */
  function settle() {
    sceneSettle();
    for (const shot of fx.shots) shot.el.remove();
    fx.shots = [];
    fx.ctx?.clearRect(0, 0, fx.canvas.width, fx.canvas.height);
  }
  function wake() {
    if (fx.on || !canRun()) return;
    fx.on = true;
    sizeCanvas();
    if (!fx.parts.length) seedParticles();
    Nexo.clock.add(step);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (fx.on) { sizeCanvas(); seedParticles(); } }).observe($id('cx-hall'));

  Nexo.on('view', (view) => {
    if (view === 'cortex') { ensureScene().then(placeGlobe); refresh().then(() => setTimeout(wake, 80)); }
  });
  Nexo.on('idle', (idle) => { if (!idle) wake(); });
  Nexo.on('effects', () => { if (still()) settle(); wake(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  reduce.addEventListener?.('change', () => { if (still()) settle(); wake(); });
  Object.assign(cx, { burst, fx, rnd, wake });
})();
