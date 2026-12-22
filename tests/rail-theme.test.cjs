/*
 * Barra lateral: a noite do app nas páginas (src/rail-theme.js), a tinta com ouro no Cortex, o carmim do risco no Laboratório e a luz de vela nos Ajustes,
 * e a barra expandida por cima do conteúdo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Rail = require('../src/rail-theme.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const titles = () => {
  const m = read('src/ui-kit.js').match(/const TITLES = \{([^}]+)\}/);
  return [...m[1].matchAll(/(\w+):\s*'/g)].map((x) => x[1]);
};

test('tom da barra: as páginas usam o padrão; os Ajustes têm luz de vela e o Laboratório do Cortex, o carmim do risco', () => {
  const views = titles();
  assert.equal(views.length, 8, `páginas: ${views.length}`); // salas do Cortex e abas dos Ajustes não são páginas
  for (const view of [...views, 'pagina-que-nao-existe', undefined, 'constructor']) assert.equal(Rail.themeFor(view), view === 'settings' ? 'santuario' : 'padrao', String(view));
  assert.equal(Rail.themeFor('cortex', 'laboratorio'), 'risco');
  assert.equal(Rail.themeFor('cortex', 'constructor'), 'padrao', 'só chaves próprias');
  assert.equal(Rail.themeFor('home', 'laboratorio'), 'padrao', 'a sala só vale dentro do Cortex');
});

test('CSS do tom: cada sala tem regra própria, e o mapa carrega antes do ui-kit', () => {
  const css = read('theme.css');
  for (const theme of Rail.THEMES) assert.equal(css.includes(`body[data-rail-theme="${theme}"]`), theme !== 'padrao', theme);
  assert.match(read('src/ui-kit.js'), /document\.body\.dataset\.railTheme = /);
  const html = read('index.html');
  assert.ok(html.indexOf('src/rail-theme.js') > 0 && html.indexOf('src/rail-theme.js') < html.indexOf('src/ui-kit.js'));
});

test('barra expandida sobrepõe o conteúdo sem redimensionar a página', () => {
  const css = read('style.css');
  assert.match(css, /\.app \{[^}]*padding-left: var\(--rail-w\)/);
  assert.match(css, /\.rail:hover, \.rail:has\(:focus-visible\) \{ width: 232px;/);
  assert.doesNotMatch(css, /\.app:has\([^}]*rail/);
  const railZ = Number(read('base.css').match(/--z-rail:\s*(\d+)/)?.[1]);
  assert.match(read('theme.css'), /\.rail \{[^}]*z-index: var\(--z-rail\)/);
  const settingsNavZ = Number(read('ajustes.css').match(/\.aj-bar \{[^}]*z-index:\s*(\d+)/)?.[1]);
  assert.ok(railZ > settingsNavZ, 'a navegação fixa de Ajustes deve ficar atrás da barra lateral expandida');
});
