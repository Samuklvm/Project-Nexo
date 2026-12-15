/*
 * Estrelas e nebulosas: parte de src/space.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['space/estrelas'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const f1 = (value) => Number(value).toFixed(1);
  const f2 = (value) => Number(value).toFixed(2);
  /** Gerador determinístico: o mesmo céu toda vez (nada de estrelas pulando entre uma tela e outra). */
  function rng(seed) {
    let state = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
    return () => { state = (state * 16807) % 2147483647; return (state - 1) / 2147483646; };
  }
  /** Normal padrão (Box–Muller), para as estrelas se concentrarem na faixa da galáxia. */
  const gauss = (rand) => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());

  /*
   * Onde fica cada astro em cada constelação (longe das peças e dos nomes). x, y no viewBox; s = escala.
   *  chart: carta do relatório e da otimização (1000 × 320); sky: análise ao vivo (640 × 306, começa em y −6);
   *  mini: apresentação (640 × 280).  band: faixa da galáxia (ângulo em graus, largura relativa).
   */
  // As peças da constelação (as mesmas posições de src/view-deep.js): estrela de fundo brilhante não nasce colada nelas.
  const CHART_NODES = [[250, 86], [640, 72], [480, 160], [815, 150], [130, 190], [345, 238], [680, 236]];
  const SKY_NODES = [[190, 70], [420, 58], [310, 148], [522, 152], [108, 178], [236, 238], [452, 236]];
  const LAYOUTS = {
    chart: { x: 0, y: 0, w: 1000, h: 320, hole: [924, 78, 1.15], giant: [70, 278, 0.52], ice: [92, 46, 1], galaxies: 7, comet: [[476, 26], [384, 8]], comet2: [[978, 252], [930, 226]], band: [-11, 0.2], seed: 41, avoid: CHART_NODES, gap: 62 },
    sky: { x: 0, y: -6, w: 640, h: 306, hole: [586, 50, 0.8], giant: [46, 262, 0.4], ice: [56, 30, 0.8], galaxies: 4, comet: [[330, 8], [262, -4]], comet2: null, band: [-14, 0.24], seed: 17, avoid: SKY_NODES, gap: 40 },
    // A página inteira da Análise: só céu (estrelas, nebulosa e galáxias distantes); os astros ficam perto da constelação.
    page: { x: 0, y: 0, w: 1600, h: 1000, page: true, density: 0.95, galaxies: 22, band: [-24, 0.16], seed: 59, avoid: [], gap: 0, spiral: [250, 862, 0.8], ringNeb: [1500, 540, 1] },
    mini: { x: 0, y: 0, w: 640, h: 280, hole: [592, 44, 0.85], giant: [48, 248, 0.45], ice: [56, 34, 0.85], galaxies: 4, comet: [[330, 12], [258, 0]], comet2: null, band: [-14, 0.24], seed: 23, avoid: SKY_NODES, gap: 40 }
  };

  /* ---------------- Estrelas ---------------- */
  const WHITE = ['#ffffff', '#ffffff', '#ffffff', '#f4f7ff', '#e8f0ff'];
  const TINTS = ['#ffffff', '#ffffff', '#eef4ff', '#d6e4ff', '#c4d6ff', '#fff3e2', '#ffe2c4', '#ffd2b0'];
  function starField(L, rand, p) {
    const area = ((L.w * L.h) / 320000) * (L.density || 1);
    const [angle, width] = L.band;
    const cx = L.x + L.w / 2;
    const cy = L.y + L.h / 2;
    const rad = (angle * Math.PI) / 180;
    /** Metade das estrelas fracas se concentra na faixa da galáxia (como na Via Láctea); o resto, espalhado. */
    const place = (inBand) => {
      if (!inBand) return [L.x + rand() * L.w, L.y + rand() * L.h];
      const along = (rand() - 0.5) * L.w * 1.2;
      const across = gauss(rand) * L.h * width;
      return [cx + along * Math.cos(rad) - across * Math.sin(rad), cy + along * Math.sin(rad) + across * Math.cos(rad)];
    };
    const inside = ([x, y]) => x >= L.x && x <= L.x + L.w && y >= L.y && y <= L.y + L.h;
    /** Para as estrelas que chamam atenção: longe das peças (tenta de novo algumas vezes). */
    const clear = () => {
      let point = place(false);
      for (let tries = 0; tries < 12 && (L.avoid || []).some(([ax, ay]) => Math.hypot(point[0] - ax, point[1] - ay) < L.gap); tries += 1) point = place(false);
      return point;
    };

    // Muitas e fracas: o "pó" do céu (sem cor, opacidade baixa; algumas quase invisíveis dão profundidade).
    const dust = [];
    for (let i = 0; i < Math.round(1900 * area); i += 1) {
      const point = place(rand() < 0.55);
      if (!inside(point)) continue;
      const bright = rand();
      dust.push(`<circle cx="${f1(point[0])}" cy="${f1(point[1])}" r="${f2(0.22 + bright * bright * 0.42)}" opacity="${f2(0.16 + bright * 0.62)}" />`);
    }
    // Pequenas: já se vê a cor (estrelas quentes e frias).
    const small = [];
    for (let i = 0; i < Math.round(260 * area); i += 1) {
      const point = place(rand() < 0.35);
      if (!inside(point)) continue;
      small.push(`<circle cx="${f1(point[0])}" cy="${f1(point[1])}" r="${f2(0.55 + rand() * 0.5)}" fill="${TINTS[Math.floor(rand() * TINTS.length)]}" opacity="${f2(0.55 + rand() * 0.4)}" />`);
    }
    // Com halo: um brilho que se apaga devagar (degradê), não uma bola com borda.
    const halo = [];
    for (let i = 0; i < Math.round(26 * area); i += 1) {
      const [x, y] = clear();
      const r = 0.8 + rand() * 0.55;
      const tint = TINTS[Math.floor(rand() * TINTS.length)];
      halo.push(`<g transform="translate(${f1(x)} ${f1(y)})"><circle r="${f1(r * 6)}" fill="url(#${p}-halo)" opacity="${f2(0.4 + rand() * 0.35)}" /><circle r="${f2(r * 0.85)}" fill="${tint}" opacity="0.9" filter="url(#${p}-soft)" /></g>`);
    }
    // Poucas brilhantes: halo largo e quatro raios finíssimos que somem nas pontas (difração, como na foto).
    const bright = [];
    for (let i = 0; i < Math.max(3, Math.round(6 * area)); i += 1) {
      const [x, y] = clear();
      const r = 1.1 + rand() * 0.6;
      const s = 7 + rand() * 9;
      const tilt = rand() < 0.5 ? 0 : 45;
      bright.push(`<g transform="translate(${f1(x)} ${f1(y)}) rotate(${tilt})"><circle r="${f1(r * 10)}" fill="url(#${p}-halo)" opacity="0.6" /><rect x="${f1(-s)}" y="-0.3" width="${f1(s * 2)}" height="0.6" fill="url(#${p}-spike-h)" /><rect x="-0.3" y="${f1(-s)}" width="0.6" height="${f1(s * 2)}" fill="url(#${p}-spike-v)" /><circle r="${f2(r * 0.9)}" fill="${WHITE[Math.floor(rand() * WHITE.length)]}" filter="url(#${p}-soft)" /></g>`);
    }
    // Galáxias distantes: elipses minúsculas e inclinadas, um pouco mais quentes no centro.
    const galaxies = [];
    for (let i = 0; i < L.galaxies; i += 1) {
      const [x, y] = place(false);
      galaxies.push(`<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(1.4 + rand() * 2.4)}" ry="${f1(0.5 + rand() * 0.7)}" transform="rotate(${Math.round(rand() * 180)} ${f1(x)} ${f1(y)})" fill="url(#${p}-galaxy)" />`);
    }
    const parts = { galaxies: `<g class="space-galaxies">${galaxies.join('')}</g>`, stars: `<g class="space-stars dust" fill="#e9efff">${dust.join('')}</g><g class="space-stars small">${small.join('')}</g><g class="space-stars halo">${halo.join('')}</g><g class="space-stars bright">${bright.join('')}</g>` };
    parts.toString = () => `<g class="space-stars dust" fill="#e9efff">${dust.join('')}</g>${parts.galaxies}<g class="space-stars small">${small.join('')}</g><g class="space-stars halo">${halo.join('')}</g><g class="space-stars bright">${bright.join('')}</g>`;
    return parts;
  }

  /* ---------------- Nebulosa (textura) ---------------- */
  /** Uma camada de nuvem: ruído fractal → só a parte mais densa vira cor, com borda macia. */
  const cloudFilter = (id, L, freq, seed, [r, g, b], gain = 2.3, cut = 1.08, blur = 1.4) => `<filter id="${id}" x="${L.x}" y="${L.y}" width="${L.w}" height="${L.h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="${(freq[0] / L.w).toFixed(4)} ${(freq[1] / L.h).toFixed(4)}" numOctaves="5" seed="${seed}" />
      <feColorMatrix type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 ${gain} -${cut}" />
      <feGaussianBlur stdDeviation="${blur}" /></filter>`;
  /** Região onde a nuvem aparece (máscara com borda que some aos poucos). */
  const region = (id, cx, cy, rx, ry, angle, strength = 1) => `<radialGradient id="${id}-g"><stop offset="0" stop-color="#fff" stop-opacity="${strength}" /><stop offset="0.55" stop-color="#fff" stop-opacity="${f2(strength * 0.55)}" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></radialGradient>
      <mask id="${id}" maskContentUnits="userSpaceOnUse"><ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" transform="rotate(${angle} ${f1(cx)} ${f1(cy)})" fill="url(#${id}-g)" /></mask>`;

  function nebula(L, p, lite) {
    const at = (fx, fy) => [L.x + L.w * fx, L.y + L.h * fy];
    const [tx, ty] = at(0.27, 0.3);
    const [vx, vy] = at(0.72, 0.6);
    const [hx, hy] = at(0.66, 0.5);
    const [dx, dy] = at(0.5, 0.48);
    const rect = (filter) => `<rect x="${L.x}" y="${L.y}" width="${L.w}" height="${L.h}" filter="url(#${filter})" />`;
    const defs = [
      region(`${p}-m-teal`, tx, ty, L.w * 0.42, L.h * 0.5, -12, 0.95),
      region(`${p}-m-violet`, vx, vy, L.w * 0.4, L.h * 0.55, 8, 1),
      region(`${p}-m-hot`, hx, hy, L.w * 0.12, L.h * 0.22, 20, 0.9),
      region(`${p}-m-dust`, dx, dy, L.w * 0.6, L.h * 0.34, -11, 1),
      `<radialGradient id="${p}-soft-teal"><stop offset="0" stop-color="#2fd5c4" stop-opacity="0.13" /><stop offset="1" stop-color="#2fd5c4" stop-opacity="0" /></radialGradient>`,
      `<radialGradient id="${p}-soft-violet"><stop offset="0" stop-color="#8b4dff" stop-opacity="0.14" /><stop offset="1" stop-color="#8b4dff" stop-opacity="0" /></radialGradient>`,
      `<radialGradient id="${p}-soft-hot"><stop offset="0" stop-color="#ff7a59" stop-opacity="0.09" /><stop offset="1" stop-color="#ff7a59" stop-opacity="0" /></radialGradient>`
    ];
    // Base suave (também no modo Leve): manchas de cor bem fracas onde as nuvens ficam.
    const base = `<ellipse cx="${f1(tx)}" cy="${f1(ty)}" rx="${f1(L.w * 0.36)}" ry="${f1(L.h * 0.42)}" fill="url(#${p}-soft-teal)" />`
      + `<ellipse cx="${f1(vx)}" cy="${f1(vy)}" rx="${f1(L.w * 0.34)}" ry="${f1(L.h * 0.46)}" fill="url(#${p}-soft-violet)" />`
      + `<ellipse cx="${f1(hx)}" cy="${f1(hy)}" rx="${f1(L.w * 0.12)}" ry="${f1(L.h * 0.2)}" fill="url(#${p}-soft-hot)" />`;
    if (lite) return { defs: defs.join(''), body: `<g class="space-nebula">${base}</g>` };
    defs.push(
      cloudFilter(`${p}-c-teal`, L, [3.4, 2.4], L.seed, [0.24, 0.86, 0.78]),
      cloudFilter(`${p}-c-blue`, L, [5.2, 3.6], L.seed + 3, [0.2, 0.46, 1], 2.1, 1.02, 1.1),
      cloudFilter(`${p}-c-violet`, L, [3.8, 2.6], L.seed + 7, [0.56, 0.3, 1]),
      cloudFilter(`${p}-c-magenta`, L, [6.2, 4.4], L.seed + 11, [0.95, 0.3, 0.78], 2.2, 1.06, 1),
      cloudFilter(`${p}-c-hot`, L, [7, 5], L.seed + 13, [1, 0.55, 0.32], 2.4, 1.12, 0.8),
      cloudFilter(`${p}-c-dust`, L, [9, 6], L.seed + 19, [0, 0, 0.01], 2.6, 1.18, 0.9),
      cloudFilter(`${p}-c-wisp`, L, [14, 9], L.seed + 23, [0.82, 0.9, 1], 2.8, 1.5, 0.5)
    );
    const body = `<g class="space-nebula">${base}
      <g mask="url(#${p}-m-teal)"><g opacity="0.5">${rect(`${p}-c-teal`)}</g><g opacity="0.35">${rect(`${p}-c-blue`)}</g><g opacity="0.22">${rect(`${p}-c-wisp`)}</g></g>
      <g mask="url(#${p}-m-violet)"><g opacity="0.48">${rect(`${p}-c-violet`)}</g><g opacity="0.32">${rect(`${p}-c-magenta`)}</g><g opacity="0.2">${rect(`${p}-c-wisp`)}</g></g>
      <g mask="url(#${p}-m-hot)" opacity="0.42">${rect(`${p}-c-hot`)}</g>
      <g mask="url(#${p}-m-dust)" opacity="0.75">${rect(`${p}-c-dust`)}</g></g>`;
    return { defs: defs.join(''), body };
  }

  /* ---------------- Céu real (só na página inteira) ---------------- */
  /*
   * Constelações com as posições de verdade (ascensão reta em horas, declinação em graus, magnitude): projetadas num
   * plano pequeno em volta do centro de cada uma (o leste fica à esquerda, como olhando para o céu). Brilho pela
   * magnitude; cor pelo tipo da estrela (Betelgeuse e Antares avermelhadas, Rigel e as Plêiades azuladas).
   */
  const CONSTELLATIONS = [
    { id: 'orion', name: 'Órion', at: [1250, 300], scale: 10.5, stars: {
      betelgeuse: [5.919, 7.41, 0.5, '#ffc9a0'], rigel: [5.242, -8.2, 0.13, '#cfe0ff'], bellatrix: [5.418, 6.35, 1.6, '#dce8ff'], saiph: [5.796, -9.67, 2.1, '#d6e4ff'],
      alnitak: [5.679, -1.94, 1.8, '#d6e4ff'], alnilam: [5.604, -1.2, 1.7, '#d6e4ff'], mintaka: [5.533, -0.3, 2.2, '#d6e4ff'], meissa: [5.585, 9.93, 3.4, '#e6eeff'] },
      lines: [['meissa', 'betelgeuse'], ['meissa', 'bellatrix'], ['betelgeuse', 'alnitak'], ['bellatrix', 'mintaka'], ['mintaka', 'alnilam'], ['alnilam', 'alnitak'], ['alnitak', 'saiph'], ['mintaka', 'rigel']],
      nebula: [5.588, -5.39] },
    { id: 'crux', name: 'Cruzeiro do Sul', at: [1390, 790], scale: 13, stars: {
      acrux: [12.443, -63.1, 0.8, '#d6e4ff'], mimosa: [12.795, -59.69, 1.25, '#d0deff'], gacrux: [12.519, -57.11, 1.6, '#ffcfa6'], delta: [12.252, -58.75, 2.8, '#dce8ff'], intrometida: [12.356, -60.4, 3.6, '#ffe2c0'] },
      lines: [['gacrux', 'acrux'], ['mimosa', 'delta']] },
    { id: 'scorpius', name: 'Escorpião', at: [330, 560], scale: 6.6, stars: {
      graffias: [16.09, -19.8, 2.6, '#dce8ff'], dschubba: [16.005, -22.62, 2.3, '#dce8ff'], pi: [15.98, -26.11, 2.9, '#dce8ff'], sigma: [16.353, -25.59, 2.9, '#dce8ff'],
      antares: [16.49, -26.43, 1.0, '#ffb08a'], tau: [16.598, -28.22, 2.8, '#dce8ff'], epsilon: [16.836, -34.29, 2.3, '#ffe2c0'], mu: [16.864, -38.05, 3.0, '#dce8ff'],
      zeta: [16.91, -42.36, 3.6, '#ffd7b0'], eta: [17.203, -43.24, 3.3, '#eef3ff'], sargas: [17.622, -43.0, 1.9, '#fff1d8'], iota: [17.793, -40.13, 3.0, '#fff1d8'],
      kappa: [17.708, -39.03, 2.4, '#dce8ff'], shaula: [17.56, -37.1, 1.6, '#dce8ff'], upsilon: [17.513, -37.3, 2.7, '#dce8ff'] },
      lines: [['graffias', 'dschubba'], ['dschubba', 'pi'], ['dschubba', 'sigma'], ['sigma', 'antares'], ['antares', 'tau'], ['tau', 'epsilon'], ['epsilon', 'mu'], ['mu', 'zeta'], ['zeta', 'eta'], ['eta', 'sargas'], ['sargas', 'iota'], ['iota', 'kappa'], ['kappa', 'shaula'], ['shaula', 'upsilon']] }
  ];
  const PLEIADES = { at: [430, 168], scale: 46, stars: [[3.791, 24.105, 2.9], [3.82, 24.053, 3.6], [3.749, 24.113, 3.7], [3.763, 24.367, 3.9], [3.772, 23.948, 4.2], [3.753, 24.467, 4.3], [3.819, 24.137, 5.0], [3.748, 24.289, 5.4]] };
  /** RA/Dec → plano: em volta do centro médio da constelação. */
  function project(stars, [cx, cy], scale) {
    const list = Object.values(stars);
    const ra0 = list.reduce((sum, star) => sum + star[0], 0) / list.length;
    const dec0 = list.reduce((sum, star) => sum + star[1], 0) / list.length;
    const cos = Math.cos((dec0 * Math.PI) / 180);
    return (ra, dec) => [cx - (ra - ra0) * 15 * cos * scale, cy - (dec - dec0) * scale];
  }
  const magSize = (mag) => Math.max(0.6, 2.9 - mag * 0.5);
  function realSky(L, p) {
    const out = [];
    for (const item of CONSTELLATIONS) {
      const to = project(item.stars, item.at, item.scale);
      const pos = Object.fromEntries(Object.entries(item.stars).map(([key, [ra, dec]]) => [key, to(ra, dec)]));
      const lines = item.lines.map(([a, b]) => `<line x1="${f1(pos[a][0])}" y1="${f1(pos[a][1])}" x2="${f1(pos[b][0])}" y2="${f1(pos[b][1])}" />`).join('');
      const stars = Object.entries(item.stars).map(([key, [, , mag, color]]) => {
        const r = magSize(mag);
        const [x, y] = pos[key];
        return `<g transform="translate(${f1(x)} ${f1(y)})"><circle r="${f1(r * 7)}" fill="url(#${p}-halo)" opacity="${f2(Math.min(0.85, 0.3 + r * 0.22))}" /><circle r="${f2(r * 0.62)}" fill="${color}" filter="url(#${p}-soft)" /></g>`;
      }).join('');
      let nebula = '';
      if (item.nebula) { const [nx, ny] = to(item.nebula[0], item.nebula[1]); nebula = `<ellipse cx="${f1(nx)}" cy="${f1(ny)}" rx="12" ry="9" fill="url(#${p}-m42)" /><circle cx="${f1(nx)}" cy="${f1(ny)}" r="1" fill="#fff4f8" opacity="0.8" />`; }
      out.push({ decor: `<g class="space-constellation"><g stroke="#c4d4ff" stroke-opacity="0.22" stroke-width="0.8" stroke-linecap="round">${lines}</g>${nebula}</g>`, stars: `<g class="space-constellation-stars">${stars}</g>` });
    }
    // Plêiades: aglomerado azulado com a névoa de reflexão em volta.
    const to = project(PLEIADES.stars, PLEIADES.at, PLEIADES.scale);
    const pleiades = PLEIADES.stars.map(([ra, dec, mag]) => { const [x, y] = to(ra, dec); const r = magSize(mag) * 0.9; return `<g transform="translate(${f1(x)} ${f1(y)})"><circle r="${f1(r * 7)}" fill="url(#${p}-blue-halo)" /><circle r="${f2(r * 0.6)}" fill="#e4edff" filter="url(#${p}-soft)" /></g>`; }).join('');
    out.push({ decor: `<g class="space-pleiades"><ellipse cx="${PLEIADES.at[0]}" cy="${PLEIADES.at[1]}" rx="46" ry="32" fill="url(#${p}-reflection)" /></g>`, stars: `<g class="space-pleiades-stars">${pleiades}</g>` });
    // Linhas e nebulosas ficam no céu; as estrelas, na camada de estrelas (no vídeo, cada uma cintila no seu ritmo).
    return { decor: out.map((item) => item.decor).join(''), stars: out.map((item) => item.stars).join('') };
  }
  /** Galáxia espiral de lado (como Andrômeda): núcleo quente, braços azulados com poeira e duas satélites. */
  function spiral(p, [x, y, s], lite) {
    const arms = lite ? '' : `<ellipse rx="${f1(120 * s)}" ry="${f1(34 * s)}" filter="url(#${p}-arms)" opacity="0.6" />`;
    return `<g class="space-spiral" transform="translate(${f1(x)} ${f1(y)}) rotate(-32)">
      <ellipse rx="${f1(150 * s)}" ry="${f1(44 * s)}" fill="url(#${p}-disk-blue)" />${arms}
      <ellipse rx="${f1(92 * s)}" ry="${f1(22 * s)}" fill="url(#${p}-disk-warm)" />
      <ellipse rx="${f1(110 * s)}" ry="${f1(12 * s)}" cy="${f1(-5 * s)}" fill="#000" opacity="0.32" filter="url(#${p}-soft2)" />
      <ellipse rx="${f1(22 * s)}" ry="${f1(10 * s)}" fill="url(#${p}-core)" />
      <ellipse cx="${f1(60 * s)}" cy="${f1(-46 * s)}" rx="${f1(9 * s)}" ry="${f1(6 * s)}" fill="url(#${p}-core)" opacity="0.55" />
      <ellipse cx="${f1(-40 * s)}" cy="${f1(40 * s)}" rx="${f1(14 * s)}" ry="${f1(5 * s)}" fill="url(#${p}-core)" opacity="0.4" transform="rotate(20)" /></g>`;
  }
  /** Nebulosa planetária em anel (como a do Anel do Sul): dentro azul-esverdeado, borda laranja, a estrela no meio. */
  const ringNebula = (p, [x, y, s]) => `<g class="space-ring-nebula" transform="translate(${f1(x)} ${f1(y)}) rotate(28)"><ellipse rx="${f1(16 * s)}" ry="${f1(12 * s)}" fill="url(#${p}-ring-in)" /><ellipse rx="${f1(16 * s)}" ry="${f1(12 * s)}" fill="none" stroke="url(#${p}-ring-rim)" stroke-width="${f1(4 * s)}" filter="url(#${p}-soft2)" /><circle r="0.9" fill="#f2fbff" /></g>`;
  /**
   * Aurora no alto da página: centenas de raios verticais finos (como os da aurora de verdade), com a base seguindo
   * uma onda, verdes embaixo e violeta em cima, ondulados e desfocados; bem fracos, para o conteúdo ficar por cima.
   */
  function aurora(L, p, lite, rand) {
    if (lite) return `<rect x="${L.x}" y="${L.y}" width="${L.w}" height="${f1(L.h * 0.3)}" fill="url(#${p}-aurora-soft)" />`;
    const rays = [];
    const step = 6;
    for (let x = L.x + L.w * 0.08; x < L.x + L.w * 0.96; x += step) {
      const t = (x - L.x) / L.w;
      const base = L.y + L.h * (0.2 + 0.07 * Math.sin(t * 7.1) + 0.04 * Math.sin(t * 17.3 + 1.3));
      const height = L.h * (0.09 + 0.06 * (0.5 + 0.5 * Math.sin(t * 11.7 + 0.4)) + rand() * 0.05);
      const strength = Math.max(0, 0.35 + 0.65 * Math.sin(t * 5.3 + 0.8) * Math.sin(t * 2.1 + 0.2)) * (0.55 + rand() * 0.45);
      if (strength < 0.06) continue;
      rays.push(`<rect x="${f1(x)}" y="${f1(base - height)}" width="${f1(step * 0.9)}" height="${f1(height)}" fill="url(#${p}-ray)" opacity="${f2(strength)}" />`);
    }
    return `<g filter="url(#${p}-wave)" opacity="0.85">${rays.join('')}</g>`;
  }
  function realDefs(p, L) {
    return `<radialGradient id="${p}-m42" cx="0.5" cy="0.45"><stop offset="0" stop-color="#ffd2e6" stop-opacity="0.55" /><stop offset="0.35" stop-color="#ff7fb0" stop-opacity="0.28" /><stop offset="0.7" stop-color="#7f8cff" stop-opacity="0.1" /><stop offset="1" stop-color="#7f8cff" stop-opacity="0" /></radialGradient>
      <radialGradient id="${p}-blue-halo"><stop offset="0" stop-color="#dfe9ff" stop-opacity="0.5" /><stop offset="0.12" stop-color="#9fbcff" stop-opacity="0.22" /><stop offset="0.4" stop-color="#7fa2ff" stop-opacity="0.05" /><stop offset="1" stop-color="#7fa2ff" stop-opacity="0" /></radialGradient>
      <radialGradient id="${p}-reflection"><stop offset="0" stop-color="#7fa6ff" stop-opacity="0.16" /><stop offset="1" stop-color="#7fa6ff" stop-opacity="0" /></radialGradient>
      <radialGradient id="${p}-disk-blue"><stop offset="0" stop-color="#cfd9ff" stop-opacity="0.2" /><stop offset="0.6" stop-color="#7d8fff" stop-opacity="0.08" /><stop offset="1" stop-color="#7d8fff" stop-opacity="0" /></radialGradient>
      <radialGradient id="${p}-disk-warm"><stop offset="0" stop-color="#fff0d8" stop-opacity="0.45" /><stop offset="0.5" stop-color="#ffd9a8" stop-opacity="0.14" /><stop offset="1" stop-color="#ffd9a8" stop-opacity="0" /></radialGradient>
      <radialGradient id="${p}-core"><stop offset="0" stop-color="#fffaf0" stop-opacity="0.95" /><stop offset="0.4" stop-color="#ffe6c0" stop-opacity="0.5" /><stop offset="1" stop-color="#ffe6c0" stop-opacity="0" /></radialGradient>
      <radialGradient id="${p}-ring-in"><stop offset="0" stop-color="#9ff3ff" stop-opacity="0.35" /><stop offset="0.7" stop-color="#4fb8ff" stop-opacity="0.18" /><stop offset="1" stop-color="#4fb8ff" stop-opacity="0" /></radialGradient>
      <linearGradient id="${p}-ring-rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb27a" stop-opacity="0.55" /><stop offset="1" stop-color="#ff7a5c" stop-opacity="0.3" /></linearGradient>
      <linearGradient id="${p}-ray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b48cff" stop-opacity="0" /><stop offset="0.35" stop-color="#8f86ff" stop-opacity="0.12" /><stop offset="0.75" stop-color="#3dffb0" stop-opacity="0.32" /><stop offset="0.93" stop-color="#7dffd0" stop-opacity="0.45" /><stop offset="1" stop-color="#7dffd0" stop-opacity="0" /></linearGradient>
      <linearGradient id="${p}-aurora-soft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3dffb0" stop-opacity="0.06" /><stop offset="1" stop-color="#3dffb0" stop-opacity="0" /></linearGradient>
      <filter id="${p}-wave" x="${L.x}" y="${L.y}" width="${L.w}" height="${L.h}" filterUnits="userSpaceOnUse"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.002" numOctaves="2" seed="4" result="t" /><feDisplacementMap in="SourceGraphic" in2="t" scale="70" xChannelSelector="R" yChannelSelector="G" /><feGaussianBlur stdDeviation="2.2 5" /></filter>
      <filter id="${p}-arms" x="-20%" y="-40%" width="140%" height="180%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.05 0.12" numOctaves="3" seed="8" /><feColorMatrix type="matrix" values="0 0 0 0 0.75  0 0 0 0 0.82  0 0 0 0 1  0 0 0 1.8 -0.8" /><feComposite in2="SourceGraphic" operator="in" /><feGaussianBlur stdDeviation="0.8" /></filter>
      <filter id="${p}-soft2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4" /></filter>`;
  }
  Object.assign(ctx, { LAYOUTS, aurora, f1, nebula, realDefs, realSky, ringNebula, rng, spiral, starField });
});
