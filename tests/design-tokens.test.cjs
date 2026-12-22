/*
 * Base visual do Nexo (0.11.18): uma paleta só (carvão, osso e ouro), uma letra só e o texto sempre legível.
 * Estes testes seguram as regras do guia de interface: cor nova entra como token no base.css, não solta na tela.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const css = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '');
const FOLHAS = ['base.css', 'style.css', 'theme.css', 'cortex.css', 'cortex-organismo.css', 'ajustes.css', 'novidades.css', 'conversa-acoes.css', 'ia-raiox.css', 'rage.css', 'sync2.css'];

/** Cor "oklch(L C H / a)" de um token do base.css. */
function token(name) {
  const m = new RegExp(`${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)(?: / ([\\d.]+))?\\)`).exec(read('base.css'));
  assert.ok(m, `${name} em oklch no base.css`);
  return { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}
/** Luminância relativa (WCAG) de uma cor oklch. */
function luminance({ l, c, h }) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const [L, M, S] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
  const rgb = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
  const [r, g, bl] = rgb.map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}
const ratio = (one, two) => {
  const [x, y] = [luminance(token(one)), luminance(token(two))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

test('contraste: texto e cores de estado passam de 4,5:1 nos painéis e nas janelas', () => {
  for (const surface of ['--bg', '--s1', '--s2']) {
    for (const color of ['--ink', '--ink-2', '--ink-3', '--gold', '--good', '--warn', '--bad']) {
      assert.ok(ratio(color, surface) >= 4.5, `${color} sobre ${surface}: ${ratio(color, surface).toFixed(2)}`);
    }
  }
  assert.ok(ratio('--ink', '--s1') >= 7, 'texto principal bem acima do mínimo');
  assert.ok(ratio('--ink-on', '--bone-btn') >= 7, 'texto do botão principal');
  assert.ok(token('--panel').a >= 0.78, 'o painel cobre o cenário o bastante para o texto');
});

test('escada de superfícies: cada degrau sobe 0,03 de luz, sem preto nem branco puros', () => {
  const steps = ['--bg', '--s1', '--s2', '--s3', '--s4'].map((name) => token(name).l);
  for (let i = 1; i < steps.length; i += 1) assert.ok(Math.abs(steps[i] - steps[i - 1] - 0.03) < 0.001, steps.join(', '));
  for (const file of FOLHAS) assert.doesNotMatch(css(file), /#(?:000|fff)(?:000|fff)?\b/i, file);
});

test('cores: tudo em oklch, sem hexadecimal nem rgb soltos nas folhas do app', () => {
  for (const file of FOLHAS) {
    const text = css(file).replace(/url\([^)]*\)/g, '');
    const loose = text.match(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])|\brgba?\((?!var\()/gi) || [];
    assert.deepEqual(loose, [], `${file}: use um token do base.css`);
  }
});

test('letras: só as três famílias do app, e nenhum arquivo de fonte de fora', () => {
  for (const file of FOLHAS) {
    const text = css(file);
    assert.doesNotMatch(text, /\b(?:Inter|Roboto|Arial|Space Grotesk|Cormorant)\b/, file);
    assert.doesNotMatch(text, /@import|https?:\/\/(?!www\.w3\.org)/, `${file}: nada carregado da internet`);
  }
  for (const [, file] of read('base.css').matchAll(/url\("(assets\/fonts\/[^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(root, file)), file);
});

test('movimento: nada de "transition: all" nem curva com quique', () => {
  for (const file of FOLHAS) {
    const text = css(file);
    assert.doesNotMatch(text, /transition:\s*all\b/, file);
    for (const [all, y1, y2] of text.matchAll(/cubic-bezier\([^,]+,\s*([-\d.]+),[^,]+,\s*([-\d.]+)\)/g)) assert.ok(Number(y1) <= 1 && Number(y1) >= 0 && Number(y2) <= 1 && Number(y2) >= 0, `${file}: ${all}`);
  }
});
