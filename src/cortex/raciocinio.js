/*
 * Cortex → raciocínio sem chute (fase 3 do plano-mestre). Puro: sem DOM, sem disco, sem relógio.
 *
 *  - t-digest (Dunning, "merging digest", função de escala k1 = δ/2π·asin(2q−1)): p50/p90/p99/p99,9 de uma métrica em
 *    memória constante, que se junta e se guarda em JSON pequeno.
 *  - CUSUM de dois lados (Page, 1954) sobre o valor padronizado pela base aprendida: acusa quando a métrica MUDA DE
 *    PATAMAR (não um pico solto). Depois do alarme a base recomeça e aprende o patamar novo.
 *  - Surpresa bayesiana (Itti & Baldi): KL(posterior ‖ prior) em bits. Contagens (episódios por dia) num modelo
 *    Gamma-Poisson; médias num modelo normal. Um evento que já é rotina quase não surpreende; o que foge do costume,
 *    sim. O portão de interrupção usa isso para decidir o que merece atenção.
 *  - Brier com a decomposição de Murphy (1973): confiabilidade, resolução e incerteza das previsões do Cortex contra o
 *    que os testes mostraram. calibrar(p) devolve a confiança real (quando digo 70%, quanto eu acerto?).
 *  - previsao(hipóteses, crenças, passo): a probabilidade que o Cortex dava, antes do teste, ao resultado que a
 *    hipótese líder prevê. É o par (p, acertou) que entra no Brier.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoRaciocinio = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const LN2 = Math.LN2;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------------- t-digest ---------------- */
  function createDigest(delta = 100, saved = null) {
    const d = Math.max(20, Math.min(1000, Number(delta) || 100));
    let cs = []; // [mean, count] ordenados
    let buf = [];
    let n = 0; let min = Infinity; let max = -Infinity;
    if (saved && Array.isArray(saved.c)) {
      cs = saved.c.filter((c) => Array.isArray(c) && finite(c[0]) && finite(c[1]) && c[1] > 0).map((c) => [c[0], c[1]]).sort((a, b) => a[0] - b[0]);
      n = cs.reduce((s, c) => s + c[1], 0);
      if (finite(saved.min)) min = saved.min;
      if (finite(saved.max)) max = saved.max;
      if (!finite(saved.min) && cs.length) { min = cs[0][0]; max = cs[cs.length - 1][0]; }
    }
    const k = (q) => (d / (2 * Math.PI)) * Math.asin(2 * clamp(q, 0, 1) - 1);

    function compress() {
      if (!buf.length) return;
      const all = cs.concat(buf.map((x) => [x, 1])).sort((a, b) => a[0] - b[0]);
      buf = [];
      const total = all.reduce((s, c) => s + c[1], 0);
      const out = [];
      let cur = [all[0][0], all[0][1]];
      let before = 0; // peso antes do centróide atual
      let kLeft = k(0);
      for (let i = 1; i < all.length; i++) {
        const next = all[i];
        const kRight = k((before + cur[1] + next[1]) / total);
        if (kRight - kLeft <= 1) {
          const w = cur[1] + next[1];
          cur = [cur[0] + (next[0] - cur[0]) * (next[1] / w), w];
        } else {
          out.push(cur);
          before += cur[1];
          kLeft = k(before / total);
          cur = [next[0], next[1]];
        }
      }
      out.push(cur);
      cs = out;
    }

    function add(x, w = 1) {
      if (!finite(x) || !(w > 0)) return;
      for (let i = 0; i < Math.round(w); i++) buf.push(x);
      n += Math.round(w);
      if (x < min) min = x;
      if (x > max) max = x;
      if (buf.length >= 5 * d) compress();
    }

    function quantile(q) {
      compress();
      if (!cs.length) return null;
      q = clamp(Number(q), 0, 1);
      if (cs.length === 1) return cs[0][0];
      const target = q * n;
      // Cada centróide cobre seu peso centrado na média; as pontas vão até min/max.
      let cum = 0;
      for (let i = 0; i < cs.length; i++) {
        const [m, c] = cs[i];
        const mid = cum + c / 2;
        if (target < mid) {
          if (i === 0) return min + (m - min) * (c > 1 ? clamp(target / (c / 2), 0, 1) : 1);
          const [pm, pc] = cs[i - 1];
          const pmid = cum - pc / 2;
          return pm + (m - pm) * clamp((target - pmid) / (mid - pmid), 0, 1);
        }
        cum += c;
      }
      const [lm, lc] = cs[cs.length - 1];
      const lmid = n - lc / 2;
      return lm + (max - lm) * clamp((target - lmid) / (lc / 2 || 1), 0, 1);
    }

    function merge(other) {
      const o = other && typeof other.toJSON === 'function' ? other.toJSON() : other;
      if (!o || !Array.isArray(o.c)) return;
      for (const [m, c] of o.c) if (finite(m) && c > 0) { buf.push(...Array(Math.round(c)).fill(m)); n += Math.round(c); }
      if (finite(o.min) && o.min < min) min = o.min;
      if (finite(o.max) && o.max > max) max = o.max;
      compress();
    }

    function toJSON() {
      compress();
      const r = (v) => Math.round(v * 1000) / 1000;
      return { d, n, min: finite(min) ? r(min) : null, max: finite(max) ? r(max) : null, c: cs.map(([m, c]) => [r(m), c]) };
    }

    return { add, quantile, merge, toJSON, count: () => n, size: () => { compress(); return cs.length; } };
  }

  /* ---------------- CUSUM ---------------- */
  /**
   * k = folga (em desvios), h = limiar (em desvios). Padrão k 0,5 e h 8 (mais exigente que o h 5 dos livros, porque a
   * base sai de só `warmup` pontos): medido com ruído normal, ~7% de alarme falso em 140 pontos depois do aquecimento,
   * e um degrau de 1 desvio acusado em ~60 pontos (de 2 desvios, em ~17).
   */
  function createCusum({ k = 0.5, h = 8, warmup = 60, saved = null } = {}) {
    let s = { n: 0, mean: 0, m2: 0, hi: 0, lo: 0, ...(saved && typeof saved === 'object' ? saved : {}) };
    const sd = () => Math.max(Math.sqrt(s.n > 1 ? s.m2 / (s.n - 1) : 0), 1e-9);
    function learn(x) {
      s.n += 1;
      const d = x - s.mean;
      s.mean += d / s.n;
      s.m2 += d * (x - s.mean);
    }
    function push(x) {
      if (!finite(x)) return null;
      if (s.n < warmup) { learn(x); return null; }
      const z = (x - s.mean) / sd();
      s.hi = Math.max(0, s.hi + z - k);
      s.lo = Math.max(0, s.lo - z - k);
      if (s.hi > h || s.lo > h) {
        const alarm = { dir: s.hi > h ? 'sobe' : 'desce', antes: s.mean, desvio: sd(), valor: x };
        s = { n: 0, mean: 0, m2: 0, hi: 0, lo: 0 }; // o patamar novo vira a base
        return alarm;
      }
      return null; // a base fica congelada depois do aquecimento (CUSUM clássico): aprender aqui esconderia a deriva

    }
    return { push, state: () => ({ ...s }), base: () => (s.n >= warmup ? { media: s.mean, desvio: sd(), n: s.n } : null) };
  }

  /* ---------------- surpresa bayesiana ---------------- */
  function lgamma(x) {
    // Lanczos (g = 7), precisão de ~1e-13 para x > 0.
    const g = 7;
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    x -= 1;
    let a = c[0];
    const t = x + g + 0.5;
    for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  function digamma(x) {
    let r = 0;
    while (x < 6) { r -= 1 / x; x += 1; }
    const f = 1 / (x * x);
    return r + Math.log(x) - 0.5 / x - f * (1 / 12 - f * (1 / 120 - f * (1 / 252 - f * (1 / 240 - f / 132))));
  }
  /** KL(Gamma(a1, b1) ‖ Gamma(a0, b0)) em nats (forma/taxa). */
  function klGamma(a1, b1, a0, b0) {
    return (a1 - a0) * digamma(a1) - lgamma(a1) + lgamma(a0) + a0 * (Math.log(b1) - Math.log(b0)) + a1 * (b0 - b1) / b1;
  }
  /**
   * Quanto um dia com `hoje` ocorrências surpreende, dado o histórico de contagens diárias (o mais antigo primeiro).
   * Prior Gamma(1 + Σx, 1 + n): o costume do PC. Devolve bits (0 = nada de novo).
   */
  function surpresaContagem(historico, hoje) {
    const xs = (Array.isArray(historico) ? historico : []).filter((v) => finite(v) && v >= 0);
    const x = finite(hoje) && hoje >= 0 ? hoje : 0;
    const a0 = 1 + xs.reduce((s, v) => s + v, 0);
    const b0 = 1 + xs.length;
    return Math.max(0, klGamma(a0 + x, b0 + 1, a0, b0) / LN2);
  }
  /**
   * Surpresa de uma janela de valores contínuos contra a base { media, desvio, n } (prior sobre a média com a
   * incerteza de quem viu n pontos). Bits.
   */
  function surpresaMedia(base, valores) {
    const xs = (Array.isArray(valores) ? valores : [valores]).filter(finite);
    if (!base || !finite(base.media) || !(base.desvio > 0) || !xs.length) return 0;
    const sigma2 = base.desvio * base.desvio;
    const v0 = sigma2 / Math.max(1, base.n || 1) + sigma2 * 0.05; // um pouco de humildade: a base também muda
    const m = xs.reduce((s, v) => s + v, 0) / xs.length;
    const v1 = 1 / (1 / v0 + xs.length / sigma2);
    const m1 = v1 * (base.media / v0 + (xs.length * m) / sigma2);
    const kl = 0.5 * (Math.log(v0 / v1) + (v1 + (m1 - base.media) ** 2) / v0 - 1);
    return Math.max(0, kl / LN2);
  }

  /* ---------------- Brier + Murphy ---------------- */
  const BINS = 10;
  /** pares: [{ p, y }] (y 1 = aconteceu). Devolve a nota de Brier e a decomposição de Murphy em 10 faixas. */
  function brier(pares) {
    const xs = (Array.isArray(pares) ? pares : []).filter((r) => r && finite(r.p) && (r.y === 0 || r.y === 1 || r.y === true || r.y === false))
      .map((r) => ({ p: clamp(r.p, 0, 1), y: r.y === true || r.y === 1 ? 1 : 0 }));
    const n = xs.length;
    if (!n) return { n: 0, brier: null, confiabilidade: null, resolucao: null, incerteza: null, taxa: null, faixas: [] };
    const base = xs.reduce((s, r) => s + r.y, 0) / n;
    const bins = Array.from({ length: BINS }, () => ({ n: 0, p: 0, y: 0 }));
    let bs = 0;
    for (const r of xs) {
      bs += (r.p - r.y) ** 2;
      const b = bins[Math.min(BINS - 1, Math.floor(r.p * BINS))];
      b.n += 1; b.p += r.p; b.y += r.y;
    }
    let rel = 0; let res = 0;
    const faixas = [];
    bins.forEach((b, i) => {
      if (!b.n) return;
      const pm = b.p / b.n; const om = b.y / b.n;
      rel += b.n * (pm - om) ** 2;
      res += b.n * (om - base) ** 2;
      faixas.push({ de: i / BINS, ate: (i + 1) / BINS, n: b.n, previsto: pm, observado: om });
    });
    return { n, brier: bs / n, confiabilidade: rel / n, resolucao: res / n, incerteza: base * (1 - base), taxa: base, faixas };
  }
  /**
   * A confiança real para uma probabilidade dita, pela tabela de Brier: na faixa com pelo menos `minN` previsões, a
   * frequência observada puxa a dita (encolhimento com peso `m`). Sem histórico, a dita fica.
   */
  function calibrar(p, tabela, { minN = 8, m = 8 } = {}) {
    if (!finite(p)) return p;
    const faixa = (tabela && tabela.faixas || []).find((f) => p >= f.de && (p < f.ate || (f.ate >= 1 && p <= 1)));
    if (!faixa || faixa.n < minN) return p;
    return clamp((faixa.n * faixa.observado + m * p) / (faixa.n + m), 0, 1);
  }
  /** Palavra para uma probabilidade já calibrada (o tom da frase acompanha o quanto o Cortex acerta de verdade). */
  function confiancaTexto(p) {
    if (!finite(p)) return 'sem base para dizer';
    if (p >= 0.9) return 'quase certo';
    if (p >= 0.7) return 'bem provável';
    if (p >= 0.5) return 'mais provável que não';
    if (p >= 0.3) return 'possível';
    return 'pouco provável';
  }

  /* ---------------- previsão do Cortex antes de um teste ---------------- */
  const SAME = (p, s) => p.action === s.action && p.target === s.target;
  /**
   * step: { action, target }. Devolve { expect, p } (o que a hipótese líder prevê e a probabilidade que as crenças dão a
   * isso) ou null quando nenhuma hipótese prevê nada para este passo.
   */
  function previsao(hyps, beliefs, step) {
    const list = Array.isArray(hyps) ? hyps : [];
    const b = (h) => (beliefs && finite(beliefs[h.key]) ? beliefs[h.key] : finite(h.prior) ? h.prior : 0);
    const said = (h) => (h.predictions || []).filter((p) => SAME(p, step || {}));
    let lead = null;
    for (const h of list) {
      if (h.source === 'desconhecida' || !said(h).length) continue;
      if (!lead || b(h) > b(lead)) lead = h;
    }
    if (!lead) return null;
    const expect = said(lead)[0].expect;
    let p = 0; let total = 0;
    for (const h of list) {
      const w = b(h);
      total += w;
      const ps = said(h);
      p += w * (!ps.length ? 1 / 3 : ps.some((x) => x.expect === expect) ? 1 : 0);
    }
    return { expect, p: total > 0 ? clamp(p / total, 0, 1) : null, lider: lead.key };
  }

  return { createDigest, createCusum, lgamma, digamma, klGamma, surpresaContagem, surpresaMedia, brier, calibrar, confiancaTexto, previsao };
}));
