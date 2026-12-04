/*
 * Monta o cenário vivo da página do Cortex ("A Biblioteca da Memória") a partir das peças de ambiente dos originais
 * (assets/artes/, que ficam no main, fora do instalador). A composição está descrita em
 * scripts/cenario-cortex.json (camada → fundo, brilhos, peças com posição, escala, espelho, tom, névoa, desfoque); este
 * script só obedece. Sai uma webp por camada (2400 × 1350), mais o globo e as luzes separados, e o
 * assets/arte/cortex/cenario/cena.json que vai no app: só id, arquivo, profundidade e recorte de cada camada (de onde
 * veio cada peça fica só aqui em scripts/, que não vai no instalador).
 *
 *   node scripts/cenario-cortex.cjs [pasta-dos-originais] [--sala <id>]
 *
 * Sem --sala: a biblioteca (sala Investigações), de scripts/cenario-cortex.json para assets/arte/cortex/cenario/.
 * Com --sala: a câmara daquela sala do Cortex, de scripts/cenarios/<id>.json para assets/arte/cortex/cenario/<id>/
 * (analise = observatório, sessoes = câmara de registros, laboratorio = alquimia, saude = santuário).
 *
 * A pasta padrão é assets/artes/. Num ramo sem ela, extraia do main antes (o caminho tem espaços: use aspas):
 *   git archive origin/main "assets/artes/Architecture & Environment-…/Architecture & Environment/Whispering Vaults" \
 *     "assets/artes/Menu-…" … | tar -x -C /tmp/arte && node scripts/cenario-cortex.cjs /tmp/arte/assets/artes
 *
 * Peças: "Região/arquivo.png" (de "Architecture & Environment/<Região>/") ou "Menu/arquivo.png" e
 * "Particles & Effects/arquivo.png" (das pastas de mesmo nome). Precisa do ImageMagick 6 (convert) com webp.
 * Determinístico: mesma cena e mesmos originais dão as mesmas camadas. Não roda no build nem no app.
 *
 * Campos de uma peça: peca, x (centro), y (topo; com "base": true, y é a base), escala, espelho, simetria (repete
 * espelhada do outro lado do centro), brilho e saturacao (% do -modulate), matiz (100 = igual), tinta [cor, %]
 * (puxa a cor para a da tinta), desfoque (px), opacidade (0–1), recorte [l, t, w, h] (antes de escalar), vinheta (bordas
 * esfumadas em elipse, para texturas quadradas).
 * Camada: fundo { gradiente [cima, baixo] } (camada opaca), brilhos [{ x, y, r, cor, forca, achatar }],
 * neblinas [{ y, altura, cor, forca }], pecas [...], pos { tinta [cor, %], desfoque, brilho }, qualidade.
 * Chão (camada.chao, opcional; desenhado antes das peças): { y (altura média do topo), ondas [[amplitude, período,
 * fase], …] (o topo ondula com a soma), cores [cima, baixo] (gradiente), borda { cor, largura } (o fio de luz no topo) }.
 * Toda sala precisa de chão: sem ele, as peças flutuam.
 * Sprites (opcional, cena.sprites): peças soltas que o app anima por cima das camadas (capim balançando, flores
 * piscando): { id, peca, escala, tinta, brilho, ... } → sprite-<id>.webp, listadas no cena.json com largura e altura.
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const argv = process.argv.slice(2);
const salaAt = argv.indexOf('--sala');
const sala = salaAt >= 0 ? argv.splice(salaAt, 2)[1] : null;
if (sala !== null && !/^[a-z]+$/.test(String(sala))) throw new Error(`sala inválida: ${sala}`);
const src = path.resolve(argv[0] || path.join(root, 'assets', 'artes'));
const out = sala ? path.join(root, 'assets', 'arte', 'cortex', 'cenario', sala) : path.join(root, 'assets', 'arte', 'cortex', 'cenario');
const cena = JSON.parse(fs.readFileSync(sala ? path.join(__dirname, 'cenarios', `${sala}.json`) : path.join(__dirname, 'cenario-cortex.json'), 'utf8'));
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cena-'));
const W = cena.largura;
const H = cena.altura;

const im = (...args) => execFileSync('convert', args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }); // NOSONAR: script de desenvolvimento (fora do instalador) que usa o ImageMagick do PATH de quem gera as artes
const size = (file) => execFileSync('identify', ['-format', '%w %h', file]).toString().trim().split(' ').map(Number); // NOSONAR: idem
const CATEGORY = new Set(['Menu', 'Particles & Effects']);
const dirOf = (prefix, sub) => {
  const name = fs.readdirSync(src).find((n) => n.startsWith(`${prefix}-`));
  if (!name) throw new Error(`não achei a pasta "${prefix}-…" em ${src}`);
  return path.join(src, name, sub);
};
/** Caminho do original de uma peça ("Região/arquivo.png"). */
function original(piece) {
  if (!piece.includes('/')) { // peça solta na raiz de "Architecture & Environment" (ex.: flower0000.png)
    const loose = path.join(dirOf('Architecture & Environment', 'Architecture & Environment'), piece);
    if (!fs.existsSync(loose)) throw new Error(`falta a peça ${piece}`);
    return loose;
  }
  const [region, file] = piece.split('/');
  const base = CATEGORY.has(region) ? dirOf(region, region) : path.join(dirOf('Architecture & Environment', 'Architecture & Environment'), region);
  const full = path.join(base, file);
  if (!fs.existsSync(full)) throw new Error(`falta a peça ${piece}`);
  return full;
}

let seq = 0;
/** Prepara uma peça (recorte, escala, espelho, tom, tinta, desfoque, opacidade) num png temporário. */
function prepare(p, mirrored) {
  const file = path.join(tmp, `p${(seq += 1)}.png`);
  const args = [original(p.peca)];
  if (p.recorte) args.push('-crop', `${p.recorte[2]}x${p.recorte[3]}+${p.recorte[0]}+${p.recorte[1]}`, '+repage');
  args.push('-filter', 'Lanczos', '-resize', `${((p.escala || 1) * 100).toFixed(2)}%`);
  if (Boolean(p.espelho) !== Boolean(mirrored)) args.push('-flop');
  if (p.brilho !== undefined || p.saturacao !== undefined || p.matiz !== undefined) args.push('-modulate', `${p.brilho ?? 100},${p.saturacao ?? 100},${p.matiz ?? 100}`);
  if (p.tinta) args.push('-fill', p.tinta[0], '-colorize', `${p.tinta[1]}%`);
  // Desfoque com borda transparente: sem a borda o desfoque cortaria reto na beira da peça.
  if (p.desfoque) args.push('-bordercolor', 'none', '-border', `${Math.ceil(p.desfoque * 3)}`, '-channel', 'RGBA', '-blur', `0x${p.desfoque}`, '+channel');
  if (p.opacidade !== undefined && p.opacidade < 1) args.push('-channel', 'A', '-evaluate', 'multiply', String(p.opacidade), '+channel');
  im(...args, file);
  if (p.vinheta) {
    // Bordas esfumadas em elipse: texturas quadradas (névoa, poeira de luz) viram nuvem, sem canto reto.
    const [vw, vh] = size(file);
    const mask = path.join(tmp, `v${seq}.png`);
    im('-size', `${vw}x${vh}`, 'radial-gradient:white-black', '-evaluate', 'pow', '1.4', mask);
    im(file, '(', '+clone', '-alpha', 'extract', mask, '-compose', 'Multiply', '-composite', ')', '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', file);
  }
  const pad = p.desfoque ? Math.ceil(p.desfoque * 3) : 0;
  return { file, pad };
}

/** Brilho radial (luz de vela, janela, globo): cor com alfa caindo devagar do centro. */
function glow(g) {
  const r = Math.round(g.r);
  const flat = g.achatar || 1; // < 1 deixa a luz mais larga que alta
  const file = path.join(tmp, `g${(seq += 1)}.png`);
  const mask = path.join(tmp, `m${seq}.png`);
  im('-size', `${r * 2}x${r * 2}`, 'radial-gradient:white-black', '-evaluate', 'pow', '1.8', '-evaluate', 'multiply', String(g.forca), mask);
  im('-size', `${r * 2}x${r * 2}`, `xc:${g.cor}`, mask, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', '-resize', `${r * 2}x${Math.round(r * 2 * flat)}!`, file);
  return { file, x: Math.round(g.x - r), y: Math.round(g.y - r * flat) };
}

/** Chão: um terreno com o topo ondulado (soma de senos), gradiente de cima para baixo e um fio de luz na borda. */
function ground(c) {
  const file = path.join(tmp, `c${(seq += 1)}.png`);
  const mask = path.join(tmp, `cm${seq}.png`);
  const top = (x) => (c.ondas || []).reduce((y, [amp, period, phase = 0]) => y + amp * Math.sin((x / period) * 2 * Math.PI + phase), c.y);
  const pts = [];
  for (let x = 0; x <= W; x += 12) pts.push(`${x},${top(x).toFixed(1)}`);
  const poly = `polygon ${pts.join(' ')} ${W},${H} 0,${H}`;
  im('-size', `${W}x${H}`, 'xc:black', '-fill', 'white', '-draw', poly, '-blur', '0x1.2', mask);
  const [a, b] = c.cores || ['#0b1a26', '#03080d'];
  im('-size', `${W}x${H}`, `gradient:${a}-${b}`, mask, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', file);
  if (c.borda) {
    const rim = path.join(tmp, `cr${seq}.png`);
    im('-size', `${W}x${H}`, 'xc:none', '-fill', 'none', '-stroke', c.borda.cor, '-strokewidth', String(c.borda.largura || 3), '-draw', `polyline ${pts.join(' ')}`, '-channel', 'RGBA', '-blur', '0x2', '+channel', rim);
    im(file, rim, '-compose', 'Over', '-composite', file);
  }
  return file;
}

/** Faixa de névoa: transparente → cor → transparente, na altura pedida. */
function fogBand(n) {
  const file = path.join(tmp, `n${(seq += 1)}.png`);
  const h = Math.round(n.altura);
  const mask = path.join(tmp, `nm${seq}.png`);
  im('-size', `1x${h}`, 'gradient:black-white', '(', '+clone', '-flip', ')', '-compose', 'Darken', '-composite', '-evaluate', 'multiply', String(2 * n.forca), '-resize', `${W}x${h}!`, mask);
  im('-size', `${W}x${h}`, `xc:${n.cor}`, mask, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', file);
  return { file, y: Math.round(n.y - h / 2) };
}

function buildLayer(layer) {
  const canvas = path.join(tmp, `${layer.id}.png`);
  if (layer.fundo && layer.fundo.gradiente) im('-size', `${W}x${H}`, `gradient:${layer.fundo.gradiente[0]}-${layer.fundo.gradiente[1]}`, canvas);
  else im('-size', `${W}x${H}`, 'xc:none', canvas);
  const over = (file, x, y, compose = 'Over') => im(canvas, file, '-geometry', `${x >= 0 ? '+' : ''}${x}${y >= 0 ? '+' : ''}${y}`, '-compose', compose, '-composite', canvas);
  for (const g of layer.brilhos || []) { const glowed = glow(g); over(glowed.file, glowed.x, glowed.y, layer.fundo ? 'Screen' : 'Over'); }
  if (layer.chao) over(ground(layer.chao), 0, 0);
  for (const p of layer.pecas || []) {
    for (const mirrored of p.simetria ? [false, true] : [false]) {
      const prepared = prepare(p, mirrored);
      const [w, h] = size(prepared.file);
      const cx = mirrored ? W - p.x : p.x;
      const x = Math.round(cx - w / 2);
      const y = Math.round(p.base ? p.y - h + prepared.pad : p.y - prepared.pad);
      over(prepared.file, x, y);
    }
  }
  for (const n of layer.neblinas || []) { const band = fogBand(n); over(band.file, 0, band.y); }
  const post = layer.pos || {};
  const args = [canvas];
  if (post.brilho !== undefined) args.push('-modulate', `${post.brilho},100,100`);
  if (post.tinta) args.push('-fill', post.tinta[0], '-colorize', `${post.tinta[1]}%`);
  if (post.desfoque) args.push('-channel', 'RGBA', '-blur', `0x${post.desfoque}`, '+channel');
  if (layer.recorte) args.push('-crop', `${layer.recorte[2]}x${layer.recorte[3]}+${layer.recorte[0]}+${layer.recorte[1]}`, '+repage');
  const quality = String(layer.qualidade || 90);
  args.push('-quality', quality, '-define', 'webp:alpha-quality=95', '-define', 'webp:method=6');
  if (layer.fundo) args.push('-alpha', 'off');
  im(...args, path.join(out, layer.arquivo));
}

function main() {
  if (!fs.existsSync(src)) throw new Error(`pasta dos originais não existe: ${src}`);
  const only = process.env.CAMADA ? new Set(process.env.CAMADA.split(',')) : null; // CAMADA=meio,globo para testar uma só
  const sprites = Array.isArray(cena.sprites) ? cena.sprites : [];
  const keep = new Set(['cena.json', ...cena.camadas.map((l) => l.arquivo), ...sprites.map((sp) => `sprite-${sp.id}.webp`)]);
  if (!only) for (const name of fs.readdirSync(out)) if (!keep.has(name) && fs.statSync(path.join(out, name)).isFile()) fs.rmSync(path.join(out, name));
  for (const layer of cena.camadas) {
    if (only && !only.has(layer.id)) continue;
    const t = Date.now();
    buildLayer(layer);
    const bytes = fs.statSync(path.join(out, layer.arquivo)).size;
    console.log(`${layer.id.padEnd(7)} ${String(Math.round(bytes / 1024)).padStart(5)} KB  ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  const spriteList = [];
  for (const sp of sprites) {
    if (!/^[a-z0-9-]+$/.test(String(sp.id))) throw new Error(`sprite com id inválido: ${sp.id}`);
    const prepared = prepare(sp, false);
    const file = `sprite-${sp.id}.webp`;
    im(prepared.file, '-quality', '92', '-define', 'webp:alpha-quality=95', '-define', 'webp:method=6', path.join(out, file));
    const [w, h] = size(path.join(out, file));
    spriteList.push({ id: sp.id, arquivo: file, largura: w, altura: h });
  }
  const slim = { versao: cena.versao, nome: cena.nome, largura: W, altura: H, gerado_por: 'scripts/cenario-cortex.cjs',
    camadas: cena.camadas.map((l) => ({ id: l.id, arquivo: l.arquivo, profundidade: l.profundidade, ...(l.recorte ? { recorte: l.recorte } : {}) })),
    ...(spriteList.length ? { sprites: spriteList } : {}) };
  fs.writeFileSync(path.join(out, 'cena.json'), `${JSON.stringify(slim, null, 2)}\n`);
  const total = fs.readdirSync(out).filter((name) => fs.statSync(path.join(out, name)).isFile()).reduce((sum, name) => sum + fs.statSync(path.join(out, name)).size, 0);
  console.log(`cenário: ${(total / 1048576).toFixed(2)} MB`);
  if (total > 10 * 1024 * 1024) throw new Error('passou do teto de 10 MB do cenário');
}

try { main(); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
