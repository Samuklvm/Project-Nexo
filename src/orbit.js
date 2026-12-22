/* Mapa do sistema: cada componente é um planeta. Mais carga = maior e mais rápido; calor = avermelhado.
   O mapa mostra só o nome: o número de cada componente aparece uma vez, na lista ao lado (src/view-home.js). */
(function () {
  const canvas = document.getElementById('orbit-canvas');
  if (!canvas) return;
  const context = canvas.getContext('2d');
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const t = (key) => globalThis.NexoI18n?.t(key) || key;

  // A chave é a mesma do botão da lista (data-metric), que abre o histórico do componente.
  const PLANETS = [
    { key: 'cpu', nameKey: 'home.cpu', orbit: 0.3, speed: 0.9, color: 'cpu' },
    { key: 'memory', nameKey: 'home.memory', orbit: 0.46, speed: 0.7, color: 'mem' },
    { key: 'disk', nameKey: 'home.storage', orbit: 0.62, speed: 0.12, color: 'disk', slow: true },
    { key: 'gpu', nameKey: 'home.video', orbit: 0.78, speed: 0.55, color: 'gpu' },
    { key: 'temperature', nameKey: 'home.temperature', orbit: 0.94, speed: 0.4, color: 'temp', hot: true }
  ].map((planet, index) => ({ ...planet, angle: (index / 5) * Math.PI * 2 + 0.6, value: null, shown: 0, trail: [] }));
  let chosen = 'cpu'; // o componente aberto no histórico ganha a órbita acesa

  let width = 0;
  let height = 0;
  function resize() {
    const ratio = Math.min(devicePixelRatio || 1, 1.5); // nitidez de sobra sem multiplicar o tamanho do canvas em telas 4K
    const box = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(box.width));
    height = Math.max(1, Math.round(box.height));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function blend(hex, toward, amount) {
    const read = (value) => [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16));
    const a = read(hex);
    const b = read(toward);
    return `rgb(${a.map((channel, i) => Math.round(channel + (b[i] - channel) * amount)).join(',')})`;
  }

  /** Lê os números de agora (CPU, memória, disco, GPU) que definem o tamanho e o brilho de cada planeta. */
  function readValues() {
    const { snapshot } = Nexo.state;
    if (!snapshot) return;
    const sample = Nexo.store.live().slice(-1)[0] || {};
    const hot = Nexo.store.hottest(sample);
    const values = {
      cpu: snapshot.cpuUsage, memory: snapshot.memoryPercent, disk: snapshot.primaryDrive?.usedPercent,
      gpu: sample.gpu, temperature: Number.isFinite(hot) ? clamp(((hot - 30) / 70) * 100, 0, 100) : null
    };
    for (const planet of PLANETS) planet.value = Number.isFinite(values[planet.key]) ? values[planet.key] : null;
  }

  /* Cor de destaque lida uma vez por mudança de tom ou de cor (ler o estilo a cada quadro forçava recálculo). */
  let toneCache = null;
  const accent = () => {
    toneCache ||= Nexo.charts.hex(getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#5ad7ff');
    return toneCache;
  };
  new MutationObserver(() => { toneCache = null; }).observe(document.body, { attributes: true, attributeFilter: ['data-tone', 'style', 'class'] });
  const ring = document.querySelector('.ring-orbit');

  /** Desenha um quadro do mapa do sistema (órbitas e planetas) no canvas. */
  function draw(time, delta) {
    context.clearRect(0, 0, width, height);
    const palette = Nexo.charts.palette();
    const cx = width / 2;
    const cy = height / 2;
    const rx = width / 2 - (width > 420 ? 84 : 34); // sobra lugar para o nome do planeta de fora
    const ry = height / 2 - 18;
    // Canvas ainda sem tamanho (tela escondida ou recém-trocada): o raio sairia negativo e o canvas lança erro.
    if (rx < 24 || ry < 24) return false;
    const tone = accent();

    context.lineWidth = 1;
    context.setLineDash([3, 7]);
    for (const planet of PLANETS) {
      const lit = planet.key === chosen;
      context.strokeStyle = lit ? (palette[planet.color] || tone) : 'rgba(150, 175, 255, 0.22)';
      context.globalAlpha = lit ? 0.6 : 1;
      context.beginPath(); context.ellipse(cx, cy, rx * planet.orbit, ry * planet.orbit, 0, 0, Math.PI * 2); context.stroke();
    }
    context.globalAlpha = 1;
    context.setLineDash([]);

    const placed = PLANETS.map((planet) => {
      const load = Number.isFinite(planet.value) ? planet.value : 0;
      planet.shown = delta ? planet.shown + (load - planet.shown) * 0.08 : load; // parado (modo leve), já nasce no tamanho certo
      const speed = planet.slow ? planet.speed : planet.speed * (0.3 + (planet.shown / 100) * 1.5);
      planet.angle += speed * (delta / 1000);
      const x = cx + Math.cos(planet.angle) * rx * planet.orbit;
      const y = cy + Math.sin(planet.angle) * ry * planet.orbit;
      const depth = 0.8 + 0.3 * ((Math.sin(planet.angle) + 1) / 2);
      planet.at = [x, y];
      planet.trail.push([x, y]);
      if (planet.trail.length > 26) planet.trail.shift();
      return { planet, x, y, depth, front: Math.sin(planet.angle) >= 0 };
    });

    /** Pinta um planeta na posição calculada, mais apagado quando está atrás da órbita. */
    const paint = ({ planet, x, y, depth, front }) => {
      const dim = planet.value === null ? 0.35 : 1;
      const base = palette[planet.color] || '#5ad7ff';
      const heat = planet.hot ? clamp((planet.shown - 55) / 45, 0, 1) : clamp((planet.shown - 80) / 20, 0, 1) * 0.8;
      const color = blend(base, '#e08683', heat);
      const radius = (7.5 + (planet.shown / 100) * 11) * depth;
      context.save();
      context.globalAlpha = dim * (front ? 1 : 0.65);
      for (let i = 1; i < planet.trail.length; i += 1) {
        context.strokeStyle = color; context.globalAlpha = dim * (i / planet.trail.length) * 0.35 * (front ? 1 : 0.6);
        context.lineWidth = Math.max(1, radius * 0.5 * (i / planet.trail.length));
        context.lineCap = 'round'; context.beginPath(); context.moveTo(planet.trail[i - 1][0], planet.trail[i - 1][1]); context.lineTo(planet.trail[i][0], planet.trail[i][1]); context.stroke();
      }
      context.globalAlpha = dim * (front ? 1 : 0.7);
      const body = context.createRadialGradient(x - radius * 0.35, y - radius * 0.35, radius * 0.1, x, y, radius);
      body.addColorStop(0, '#e4eaff'); body.addColorStop(0.35, color); body.addColorStop(1, color);
      context.fillStyle = body; context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
      context.globalAlpha = dim * (front || planet.key === chosen ? 0.95 : 0.6);
      context.font = '550 13px "Plex Nexo", system-ui, sans-serif'; context.fillStyle = '#e4eaff'; context.textBaseline = 'middle';
      context.shadowColor = 'rgba(4,7,22,0.9)'; context.shadowBlur = 6;
      // O nome fica do lado de fora da órbita (longe da estrela), mas nunca passa da borda do mapa.
      const text = t(planet.nameKey);
      const size = context.measureText(text)?.width || 0;
      const outside = x < cx ? x - radius - 9 - size : x + radius + 9;
      context.fillText(text, clamp(outside, 6, Math.max(6, width - 6 - size)), clamp(y - radius - 2, 10, height - 10));
      context.restore();
    };

    placed.filter((item) => !item.front).forEach(paint);
    const pulse = 1 + Math.sin(time / 900) * 0.06;
    context.save(); context.translate(cx, cy); context.rotate(time / 9000); context.fillStyle = tone;
    const spike = 21 * pulse;
    context.beginPath(); [[0, -spike], [spike * 0.2, -spike * 0.2], [spike, 0], [spike * 0.2, spike * 0.2], [0, spike], [-spike * 0.2, spike * 0.2], [-spike, 0], [-spike * 0.2, -spike * 0.2]].forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y))); context.closePath(); context.fill(); context.restore();
    placed.filter((item) => item.front).forEach(paint);
  }

  let running = false;
  // Janela sem foco (outro app na frente, um jogo no outro monitor) também para o mapa: antes ele seguia girando.
  const visible = () => Nexo.state.view === 'home' && !document.hidden && !Nexo.isIdle?.();
  const quiet = () => Nexo.effectsLite || matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* Anda no relógio único (fx.js), no mesmo quadro do céu: 30 por segundo no máximo. O anel da nota gira junto. */
  function frame(now, elapsed) {
    if (!visible() || quiet()) { running = false; return false; }
    if (draw(now, Math.min(elapsed, 100)) === false) resize(); // a tela ganhou tamanho depois: o próximo quadro já usa
    if (ring) ring.style.transform = `rotate(${((now / 120000) * 360 % 360).toFixed(2)}deg)`;
    return true;
  }
  function start() {
    resize();
    if (quiet()) { draw(performance.now(), 0); return; }
    if (!running && visible()) { running = true; Nexo.clock.add(frame); }
  }

  Nexo.on('snapshot', () => { readValues(); if (!running && visible()) start(); });
  Nexo.on('view', (view) => { if (view === 'home') start(); });
  Nexo.on('metric', (key) => { chosen = key; if (visible()) start(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  Nexo.on('idle', (idle) => { if (!idle) start(); });
  Nexo.on('effects', () => { if (Nexo.state.view === 'home') start(); });
  document.addEventListener('nexo:language-changed', () => { if (visible()) start(); });

  /** O planeta debaixo do ponteiro (com folga: ele se mexe). */
  function planetAt(event) {
    const area = canvas.getBoundingClientRect();
    const near = PLANETS.filter((planet) => planet.at)
      .map((planet) => ({ planet, distance: Math.hypot(planet.at[0] - (event.clientX - area.left), planet.at[1] - (event.clientY - area.top)) }))
      .reduce((best, item) => (!best || item.distance < best.distance ? item : best), null);
    return near && near.distance <= 26 ? near.planet : null;
  }
  // O atalho do mouse; pelo teclado, a lista ao lado faz o mesmo.
  canvas.addEventListener('pointermove', (event) => { canvas.style.cursor = planetAt(event) ? 'pointer' : ''; });
  canvas.addEventListener('click', (event) => {
    const planet = planetAt(event);
    if (planet) document.querySelector(`.metric[data-metric="${planet.key}"]`)?.click();
  });
  addEventListener('resize', () => { if (visible()) start(); });
})();
