const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8').replace(/\r\n/g, '\n');
const theme = fs.readFileSync(path.join(__dirname, '..', 'theme.css'), 'utf8').replace(/\r\n/g, '\n');
const nvCss = fs.readFileSync(path.join(__dirname, '..', 'novidades.css'), 'utf8').replace(/\r\n/g, '\n');

test('dialogs and command palette stay within the viewport and scroll their content', () => {
  assert.match(theme, /\.modal-backdrop \{[^}]*place-items: safe center;[^}]*overflow-y: auto;/);
  assert.match(css, /\.modal \{[^}]*max-height: calc\(100dvh/);
  assert.match(css, /\.modal-body, \.modal \.dialog-body \{[^}]*overflow-y: auto;/);
  assert.match(theme, /\.palette \{[^}]*padding: clamp\([^)]+\) 8px; overflow-y: auto;/);
  assert.match(css, /\.palette-box \{[^}]*max-height: calc\(100dvh[^}]*overflow: hidden;/);
  assert.match(css, /#palette-list \{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  // Janela de Novidades (repaginada depois da 0.11.17): estilo próprio em novidades.css.
  assert.match(nvCss, /\.nv-backdrop \{[^}]*place-items: safe center;[^}]*overflow-y: auto;/);
  assert.match(nvCss, /\.nv-card \{[^}]*height: min\(calc\(100dvh/);
  assert.match(nvCss, /\.nv-card \{[^}]*min-width: 0;/);
  assert.match(nvCss, /\.nv-card:not\(:has\(\.nv-rail\)\), \.nv-card\.is-reserva \{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(nvCss, /\.nv-main \{[^}]*grid-template-rows: auto minmax\(0, 1fr\) auto;[^}]*min-height: 0;/);
  assert.match(nvCss, /\.nv-body \{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(nvCss, /\.nv-foot \{[^}]*min-width: 0;[^}]*max-width: 100%;/);
});
