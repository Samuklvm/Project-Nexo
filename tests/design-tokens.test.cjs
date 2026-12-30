/*
 * Base visual do Nexo (0.11.18): a noite índigo com o ciano da estrela, a tinta com ouro e seda do Cortex, a luz de vela dos Ajustes, e o texto sempre legível.
 * Estes testes seguram as regras do guia de interface: cor nova entra como token no base.css, não solta na tela.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const css = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '');
const FOLHAS = ['base.css', 'drivers.css', 'style.css', 'theme.css', 'cortex.css', 'cortex-organismo.css', 'ajustes.css', 'novidades.css', 'conversa-acoes.css', 'ia-raiox.css', 'rage.css', 'sync2.css', 'glassbox.css', 'jornal.css'];

/** Cor "oklch(L C H / a)" de um token do base.css. */
function token(name, from = read('base.css')) {
  const m = new RegExp(`${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)(?: / ([\\d.]+))?\\)`).exec(from);
  assert.ok(m, `${name} em oklch`);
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
const contrast = (one, two) => {
  const [x, y] = [luminance(one), luminance(two)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const ratio = (one, two) => contrast(token(one), token(two));

test('contraste: texto e cores de estado passam de 4,5:1 nos painéis e nas janelas', () => {
  for (const surface of ['--bg', '--s1', '--s2']) {
    for (const color of ['--ink', '--ink-2', '--ink-3', '--gold', '--good', '--warn', '--bad']) {
      assert.ok(ratio(color, surface) >= 4.5, `${color} sobre ${surface}: ${ratio(color, surface).toFixed(2)}`);
    }
  }
  assert.ok(ratio('--ink', '--s1') >= 7, 'texto principal bem acima do mínimo');
  assert.ok(token('--panel').a >= 0.78, 'o painel cobre o cenário o bastante para o texto');
});

/** Regra de um tom de página (theme.css), do seletor até a chave que fecha. */
const tom = (nome) => {
  const text = read('theme.css');
  const start = text.indexOf(`body[data-rail-theme="${nome}"]`);
  assert.ok(start >= 0, nome);
  return text.slice(start, text.indexOf('}', start));
};

test('cor de destaque: botão principal e destaque leem bem em toda cor que a pessoa escolhe', () => {
  const rules = read('theme.css').split('\n').filter((line) => /^body.*--neon:/.test(line));
  assert.equal(rules.length, 7, 'as sete cores de Ajustes > Aparência');
  for (const line of rules) {
    for (const name of ['--neon', '--neon-2']) assert.ok(contrast(token('--ink-on'), token(name, line)) >= 4.5, `texto do botão em ${name}: ${line.slice(0, 60)}`);
    assert.ok(contrast(token('--neon', line), token('--s2')) >= 4.5, `destaque no painel: ${line.slice(0, 60)}`);
  }
});

test('tons de página: no Cortex e nos Ajustes a tinta passa de 4,5:1, e o botão de cada um também', () => {
  for (const nome of ['cortex', 'santuario']) {
    const rule = tom(nome);
    assert.ok(token('--panel', rule).a >= 0.78, nome);
    for (const surface of ['--bg', '--s1', '--s2']) for (const ink of ['--ink', '--ink-2', '--ink-3', '--accent']) assert.ok(contrast(token(ink, rule), token(surface, rule)) >= 4.5, `${nome}: ${ink} sobre ${surface}`);
    const [, l1, c1, h1, l2, c2, h2] = /--cta: linear-gradient\(180deg, oklch\(([\d.]+) ([\d.]+) ([\d.]+)\), oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)\)/.exec(rule).map(Number);
    for (const [l, c, h] of [[l1, c1, h1], [l2, c2, h2]]) assert.ok(contrast(token('--cta-ink', rule), { l, c, h }) >= 4.5, `${nome}: letra do botão`);
  }
  assert.ok(contrast(token('--accent', tom('risco')), token('--s2', tom('cortex'))) >= 4.5, 'destaque do Laboratório');
});

test('barra lateral: transparente na noite, escurece papel de parede claro e não mexe no Cortex nem nos Ajustes', () => {
  const css = read('theme.css');
  const alfas = [...(/--rail-bg: linear-gradient\(([^;]+)\); --rail-vidro/.exec(css)?.[1] ?? '').matchAll(/\/ ([\d.]+)\)/g)].map((m) => Number(m[1]));
  assert.equal(alfas.length, 2);
  assert.ok(alfas.every((a) => a <= 0.6), `o cenário aparece atrás da barra: ${alfas}`);
  const claro = css.split('\n').find((linha) => linha.startsWith(':root[style*="--wallpaper-image"]') && linha.includes('--rail-vidro'));
  assert.ok(claro, 'com imagem da pessoa, a barra escurece o fundo');
  assert.ok(Number(/brightness\(([\d.]+)\)/.exec(claro)?.[1]) <= 0.5);
  for (const nome of ['cortex', 'risco', 'santuario']) assert.ok(claro.includes(`[data-rail-theme="${nome}"]`), `${nome} fica como está`);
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
