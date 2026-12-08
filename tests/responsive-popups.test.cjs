const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8').replace(/\r\n/g, '\n');
const themeCss = fs.readFileSync(path.join(__dirname, '..', 'theme.css'), 'utf8').replace(/\r\n/g, '\n');

test('dialogs and command palette stay within the viewport and scroll their content', () => {
  assert.match(css, /\.modal-backdrop \{[^}]*place-items: safe center;[^}]*overflow-y: auto;/);
  assert.match(css, /\.modal \{[^}]*max-height: calc\(100dvh/);
  assert.match(css, /\.modal-body, \.modal \.dialog-body \{[^}]*overflow-y: auto;/);
  assert.match(css, /\.palette \{[^}]*padding: clamp\([^)]+\) 8px; overflow-y: auto;/);
  assert.match(css, /\.palette-box \{[^}]*max-height: calc\(100dvh[^}]*overflow: hidden;/);
  assert.match(css, /#palette-list \{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(themeCss, /\.nv-backdrop \{[^}]*place-items: safe center;[^}]*overflow-y: auto;/);
  assert.match(themeCss, /\.nv-card \{[^}]*max-height: min\(calc\(100dvh/);
  assert.match(themeCss, /\.nv-card \{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(themeCss, /\.nv-card \{[^}]*grid-template-rows: auto minmax\(0, 1fr\) auto;/);
  assert.match(themeCss, /\.nv-body \{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(themeCss, /\.nv-card \{[^}]*min-width: 0;/);
  assert.match(themeCss, /\.nv-foot \{[^}]*min-width: 0;[^}]*max-width: 100%;/);
});
