/*
 * Cortex → cenário da sala Conversa: "O Campo do Sonho". A base pintada (céu, cordilheira, ruínas, chão, canteiros e
 * caniços) sai da fábrica de cenários (scripts/cenarios/conversa.json → assets/arte/cortex/cenario/conversa/), toda com
 * peças do acervo. Este módulo põe a vida por cima, também com sprites do acervo, em camadas de canvas encaixadas entre
 * as camadas pintadas (cada uma com a profundidade dela na paralaxe do view-cortex):
 *   estrelas   piscam, duas constelações e estrela cadente de vez em quando        (logo depois do céu)
 *   longe      centenas de florzinhas-estrela (6 quadros de animação) com auréola e capim da tela de
 *              título, miúdos no horizonte                                            (depois do chão do meio)
 *   perto      flores maiores, rosas de Cradle com cabo e capim alto, balançando     (depois do chão de perto)
 *   vagalumes  luzinhas douradas subindo devagar                                      (antes dos caniços da frente)
 *   poeira     grãos de luz atravessando o campo da esquerda para a direita, subindo de leve, em três
 *              profundidades: longe (miúdos e lentos), meio e perto (manchas grandes e desfocadas, mais rápidas,
 *              na frente dos caniços)
 * Algumas flores "acendem": um brilho que cresce e apaga devagar, uma vez a cada CICLO segundos, cada uma no seu
 * momento (nunca todas juntas). O brilho fica atrás e em volta da flor, então o desenho das pétalas continua à vista.
 * Tudo em coordenadas da pintura (2400 × 1350) e levado para a tela com o mesmo "cover" das imagens (50% 30%).
 *
 * create(group, { base, still }) → Promise<{ layers: [{ el, depth }], step(t, dt), resize(), still() }>
 * As partes puras (sementes do campo, vento) ficam em NexoSonho.plan/wind, testáveis no Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoSonho = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const IW = 2400;
  const IH = 1350;
  const FLOR = 6; // quadros da florzinha-estrela
  const CAPIM = 8;
  const ROSAS = ['rosa-a', 'rosa-b', 'rosa-c', 'rosa-d'];
  const CICLO = 4; // segundos entre um acender e o próximo da mesma flor (a prévia aprovada)
  const POEIRA = { // em coordenadas da pintura: quantos, raio, velocidade (unidades/s), brilho máximo
    longe: { n: 46, r: [1.4, 2.6], v: [16, 28], a: 0.75, y: [760, 1010] },
    meio: { n: 30, r: [3.2, 5.5], v: [38, 60], a: 0.7, y: [780, 1200] },
    perto: { n: 8, r: [22, 40], v: [95, 140], a: 0.32, y: [700, 1300] }
  };

  /** Gerador pseudoaleatório com semente (mulberry32): o mesmo campo a cada abertura. */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * As sementes, em coordenadas da pintura: estrelas no céu; um mar de pontinhos de luz no horizonte (y 835–960); no
   * campo de longe (y 835–995) e no de perto (995–1270), flores e capim cada vez maiores para baixo (perspectiva); rosas só perto; vagalumes no campo.
   * Tudo ordenado de trás para a frente (y crescente), para o que está perto cobrir o que está longe.
   */
  function plan(seed = 11) {
    const r = rng(seed);
    const band = (y0, y1, curve) => y0 + Math.pow(r(), curve) * (y1 - y0);
    const stars = Array.from({ length: 460 }, () => ({ x: r() * IW, y: Math.pow(r(), 1.5) * 640, s: 0.5 + Math.pow(r(), 3) * 1.9, p: r() * 6.283, f: 0.6 + r() * 2.4, a: 0.35 + r() * 0.65 }));
    const dots = Array.from({ length: 900 }, () => { const y = band(835, 960, 1.6); return { x: r() * IW, y, s: 1 + ((y - 835) / 125) * 2.6 + r(), p: r() * 6.283, f: 0.5 + r() * 1.5 }; });
    const far = [];
    for (let i = 0; i < 560; i += 1) {
      const y = band(845, 995, 1.3); const k = (y - 845) / 150;
      far.push({ kind: r() < 0.62 ? 'flor' : 'capim', x: r() * IW, y, k: 0.1 + k * 0.22 + r() * 0.05, frame: Math.floor(r() * FLOR), capim: Math.floor(r() * CAPIM), p: r() * 6.283, flip: r() < 0.5 });
    }
    const near = [];
    for (let i = 0; i < 300; i += 1) {
      const y = band(995, 1270, 0.9); const k = (y - 995) / 275;
      const roll = r();
      let kind = 'rosa';
      if (roll < 0.42) kind = 'capim'; else if (roll < 0.9) kind = 'flor';
      near.push({ kind, x: r() * IW, y, k: kind === 'rosa' ? 0.45 + k * 0.7 : 0.3 + k * 0.85 + r() * 0.12, frame: Math.floor(r() * FLOR), capim: Math.floor(r() * CAPIM), rosa: Math.floor(r() * ROSAS.length), p: r() * 6.283, flip: r() < 0.5 });
    }
    const byY = (a, b) => a.y - b.y;
    far.sort(byY); near.sort(byY);
    const flies = Array.from({ length: 80 }, () => ({ x: r() * IW, y: 740 + r() * 560, vx: (r() - 0.5) * 14, vy: -(6 + r() * 16), s: 0.5 + r() * 0.9, p: r() * 6.283, f: 0.7 + r() * 1.8 }));
    // Brilho e poeira com outra semente: o campo (posições, tamanhos) continua o mesmo de antes.
    const q = rng(seed + 101);
    for (const it of far) if (it.kind === 'flor' && q() < 0.07) it.lit = q();
    for (const it of near) if (it.kind !== 'capim' && q() < 0.12) it.lit = q();
    const dust = {};
    for (const [id, d] of Object.entries(POEIRA)) {
      dust[id] = Array.from({ length: d.n }, () => {
        const v = d.v[0] + q() * (d.v[1] - d.v[0]);
        return { x: q() * IW, y: d.y[0] + q() * (d.y[1] - d.y[0]), r: d.r[0] + q() * (d.r[1] - d.r[0]), vx: v, vy: -v * (0.08 + q() * 0.14), p: q() * 6.283, gold: q() < 0.55 };
      });
    }
    return { stars, dots, far, near, flies, dust };
  }

  /** Quanto uma flor acesa brilha no instante t (0 a 1): sobe e desce suave na 1ª metade do ciclo, apagada na outra. */
  function swell(t, phase) {
    const u = (((t / CICLO + phase) % 1) + 1) % 1;
    return u < 0.5 ? Math.pow(Math.sin(Math.PI * u * 2), 2) : 0;
  }

  /** Vento: uma onda lenta que atravessa o campo da esquerda para a direita, com rajadas suaves. */
  function wind(t, x) { return Math.sin(t * 0.9 - x * 0.0035) * 0.55 + Math.sin(t * 0.37 - x * 0.0012) * 0.35 + Math.sin(t * 2.1 - x * 0.012) * 0.1; }

  /* ---------------- Daqui para baixo: só no navegador ---------------- */

  function loadImg(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function create(group, { base = '', still = false } = {}) {
    const names = [...Array.from({ length: FLOR }, (_, i) => `flor-${i}`), ...Array.from({ length: CAPIM }, (_, i) => `capim-${i}`), ...ROSAS, 'luz'];
    const loaded = await Promise.all(names.map((n) => loadImg(`${base}sprite-${n}.webp`)));
    const S = Object.fromEntries(names.map((n, i) => [n, loaded[i]]));
    const P = plan();

    // Auréola pronta (desenhar um gradiente por flor por quadro sairia caro).
    const glow = document.createElement('canvas');
    glow.width = 64; glow.height = 64;
    {
      const g = glow.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(170, 245, 255, 0.95)'); grad.addColorStop(0.3, 'rgba(110, 222, 248, 0.42)'); grad.addColorStop(1, 'rgba(110, 222, 248, 0)');
      g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    }

    // Grão de poeira pronto, dourado e ciano; o de perto é mais espalhado (parece fora de foco).
    function dot(rgb, soft) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      if (soft) { grad.addColorStop(0, `rgba(${rgb}, 0.55)`); grad.addColorStop(0.55, `rgba(${rgb}, 0.22)`); } else { grad.addColorStop(0, `rgba(${rgb}, 1)`); grad.addColorStop(0.35, `rgba(${rgb}, 0.45)`); }
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
      return c;
    }
    const GOLD = '255, 214, 140'; const CYAN = '150, 235, 255';
    const DOT = { gold: dot(GOLD), cyan: dot(CYAN), goldSoft: dot(GOLD, true), cyanSoft: dot(CYAN, true) };

    function layer(id, depth, after) {
      const el = document.createElement('div');
      el.className = `cx-layer cx-sonho-${id}`;
      el.dataset.l = `sonho-${id}`;
      const c = document.createElement('canvas');
      c.setAttribute('aria-hidden', 'true');
      el.append(c);
      const ref = group.querySelector(`[data-l="${after}"]`);
      if (ref) ref.after(el); else group.append(el);
      return { el, depth, c, g: c.getContext('2d') };
    }
    const L = { estrelas: layer('estrelas', 0.06, 'ceu') };
    L.longe = layer('longe', 0.3, 'luzes');
    L.perto = layer('perto', 0.6, 'perto');
    L.poeiraLonge = layer('poeira-longe', 0.3, 'sonho-longe');
    L.vagalumes = layer('vagalumes', 0.8, 'sonho-perto');
    L.poeiraMeio = layer('poeira-meio', 0.65, 'sonho-perto');
    L.poeiraPerto = layer('poeira-perto', 1.15, 'frente');

    let map = { s: 1, ox: 0, oy: 0, w: 0, h: 0 };
    function resize() {
      const w = innerWidth + 80; const h = innerHeight + 210; // o tamanho da .cx-layer (as camadas sobram para a paralaxe)
      const k = Math.min(1.5, window.devicePixelRatio || 1);
      const s = Math.max(w / IW, h / IH);
      map = { s, ox: (w - IW * s) / 2, oy: (h - IH * s) * 0.3, w, h, k };
      for (const l of Object.values(L)) {
        l.c.width = Math.round(w * k); l.c.height = Math.round(h * k);
        l.c.style.width = `${w}px`; l.c.style.height = `${h}px`;
        l.g.setTransform(k * s, 0, 0, k * s, k * map.ox, k * map.oy); // desenha em coordenadas da pintura
      }
    }
    const clear = (l) => { l.g.save(); l.g.setTransform(1, 0, 0, 1, 0, 0); l.g.clearRect(0, 0, l.c.width, l.c.height); l.g.restore(); };

    let shot = null; let nextShot = 5;
    function drawStars(t) {
      const g = L.estrelas.g;
      clear(L.estrelas);
      g.strokeStyle = 'rgba(200, 225, 255, 0.14)'; g.lineWidth = 1.2;
      const cons = [[[0.07, 0.09], [0.12, 0.055], [0.17, 0.1], [0.215, 0.07], [0.245, 0.14], [0.2, 0.2]], [[0.71, 0.06], [0.75, 0.115], [0.805, 0.085], [0.85, 0.14], [0.9, 0.12]]];
      for (const c of cons) {
        g.beginPath();
        c.forEach(([x, y], i) => { if (i) g.lineTo(x * IW, y * IH); else g.moveTo(x * IW, y * IH); });
        g.stroke();
        for (const [x, y] of c) { g.fillStyle = 'rgba(230, 242, 255, 0.95)'; g.beginPath(); g.arc(x * IW, y * IH, 2.4, 0, 6.283); g.fill(); }
      }
      g.fillStyle = '#eef6ff';
      for (const s of P.stars) {
        g.globalAlpha = s.a * (0.5 + 0.5 * Math.sin(t * s.f + s.p));
        g.beginPath(); g.arc(s.x, s.y, s.s, 0, 6.283); g.fill();
      }
      g.globalAlpha = 1;
      if (shot) {
        const k = shot.age / shot.life;
        const x = shot.x + shot.dx * k; const y = shot.y + shot.dy * k;
        const grad = g.createLinearGradient(x, y, x - shot.dx * 0.25, y - shot.dy * 0.25);
        grad.addColorStop(0, `rgba(240, 250, 255, ${(1 - k).toFixed(3)})`); grad.addColorStop(1, 'rgba(240, 250, 255, 0)');
        g.strokeStyle = grad; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x - shot.dx * 0.25, y - shot.dy * 0.25); g.stroke();
      }
    }

    /** Uma planta (sprite do jogo) presa pela base, inclinada pelo vento; flores com auréola e os 6 quadros. */
    function plant(g, it, t, fieldK) {
      let img; let halo = 0;
      if (it.kind === 'flor') { img = S[`flor-${(it.frame + Math.floor(t * 7 + it.p)) % FLOR}`]; halo = 1; } else if (it.kind === 'rosa') { img = S[ROSAS[it.rosa]]; halo = 0.7; } else img = S[`capim-${it.capim}`];
      if (!img) return;
      const w = img.width * it.k; const h = img.height * it.k;
      const sway = (wind(t, it.x) * (0.1 + fieldK * 0.12) + Math.sin(t * 1.6 + it.p) * 0.035) * (it.kind === 'capim' ? 1.4 : 1);
      const lit = it.lit === undefined ? 0 : swell(t, it.lit);
      const hy = it.y - h * (it.kind === 'rosa' ? 0.8 : 0.5);
      const hx = it.x + sway * h * 0.5;
      if (halo) {
        // Atrás da flor: o brilho de sempre, um pouco mais calmo, e nas acesas ele cresce e some devagar.
        const pulse = 0.75 + 0.25 * Math.sin(t * 1.3 + it.p);
        const r = Math.max(w, h) * (it.kind === 'rosa' ? 1.1 : 1.9) * pulse * (1 + 0.55 * lit);
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = Math.min(1, (0.7 + 0.45 * lit) * halo);
        g.drawImage(glow, hx - r, hy - r, r * 2, r * 2);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
      g.save();
      g.translate(it.x, it.y);
      g.rotate(sway);
      if (it.flip) g.scale(-1, 1);
      g.drawImage(img, -w / 2, -h, w, h);
      g.restore();
      if (lit > 0.02) {
        // Só um toque por cima, pequeno e fraco: a flor parece acesa por dentro sem as pétalas sumirem no branco.
        const r = Math.max(w, h) * 0.45;
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.22 * lit;
        g.drawImage(glow, hx - r, hy - r, r * 2, r * 2);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
    }
    function drawField(l, items, t, fieldK, dots) {
      clear(l);
      if (dots) {
        // O mar de florzinhas do horizonte: pontinhos de luz que respiram (como milhares de flores de longe).
        const g = l.g;
        g.globalCompositeOperation = 'lighter';
        for (const d of dots) {
          g.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * d.f + d.p));
          const r = d.s * 2.2;
          g.drawImage(glow, d.x - r, d.y - r, r * 2, r * 2);
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
      for (const it of items) plant(l.g, it, t, fieldK);
    }
    function drawFlies(t, dt) {
      const g = L.vagalumes.g;
      clear(L.vagalumes);
      const img = S.luz;
      for (const f of P.flies) {
        if (dt) {
          f.x += (f.vx + Math.sin(t * 0.7 + f.p) * 10) * dt;
          f.y += f.vy * dt;
          if (f.y < 620) { f.y = IH - 60; f.x = Math.random() * IW; }
          if (f.x < -20) f.x = IW + 20; else if (f.x > IW + 20) f.x = -20;
        }
        g.globalAlpha = 0.25 + 0.75 * Math.max(0, Math.sin(t * f.f + f.p));
        if (img) { const sz = img.width * f.s * 1.6; g.drawImage(img, f.x - sz / 2, f.y - sz / 2, sz, sz); } else { g.fillStyle = '#ffe7a6'; g.beginPath(); g.arc(f.x, f.y, 3 * f.s, 0, 6.283); g.fill(); }
      }
      g.globalAlpha = 1;
    }
    /** Poeira de uma profundidade: anda para a direita subindo de leve e cintila; quem sai de um lado volta do outro. */
    function drawDust(l, id, t, dt) {
      const g = l.g; const d = POEIRA[id]; const soft = id === 'perto';
      clear(l);
      g.globalCompositeOperation = 'lighter';
      for (const p of P.dust[id]) {
        if (dt) {
          p.x += p.vx * dt; p.y += (p.vy + Math.sin(t * 0.8 + p.p) * p.vx * 0.12) * dt;
          if (p.x > IW + p.r * 2 || p.y < d.y[0] - 120) { p.x = -p.r * 2; p.y = d.y[0] + Math.random() * (d.y[1] - d.y[0]); }
        }
        g.globalAlpha = d.a * (0.55 + 0.45 * Math.sin(t * 1.7 + p.p));
        const img = p.gold ? (soft ? DOT.goldSoft : DOT.gold) : (soft ? DOT.cyanSoft : DOT.cyan);
        g.drawImage(img, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    function step(t, dt) {
      if (!map.w) resize();
      const s = Math.min(0.1, dt || 0.033); // t e dt em segundos (o relógio do sceneStep)
      if (shot) { shot.age += s; if (shot.age >= shot.life) shot = null; } else if (t > nextShot) {
        shot = { x: IW * (0.25 + Math.random() * 0.55), y: IH * (0.04 + Math.random() * 0.16), dx: (Math.random() < 0.5 ? -1 : 1) * IW * 0.2, dy: IH * 0.13, age: 0, life: 0.95 };
        nextShot = t + 7 + Math.random() * 10;
      }
      drawStars(t);
      drawField(L.longe, P.far, t, 0.4, P.dots);
      drawField(L.perto, P.near, t, 1);
      drawFlies(t, s);
      drawDust(L.poeiraLonge, 'longe', t, s);
      drawDust(L.poeiraMeio, 'meio', t, s);
      drawDust(L.poeiraPerto, 'perto', t, s);
    }
    function paused() { if (!map.w) resize(); shot = null; step(3, 0); }
    resize();
    if (still) paused(); else step(0, 0);
    return { layers: Object.values(L).map(({ el, depth }) => ({ el, depth })), step, resize, still: paused };
  }

  return { IW, IH, CICLO, POEIRA, rng, plan, wind, swell, create };
}));
