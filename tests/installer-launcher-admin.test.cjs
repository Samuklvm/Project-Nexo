const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

test('instalador visual: o Nexo-Setup por máquina abre com o UAC (runas), nunca direto pelo spawn', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.build.nsis.perMachine, true, 'se o Setup deixar de ser por máquina, revise o instalador visual');
  const main = read('installer-launcher/main.cjs');
  assert.match(main, /-Verb RunAs/);
  assert.match(main, /\$env:NEXO_SETUP\b/, 'o caminho vai por variável de ambiente');
  assert.doesNotMatch(main, /spawn\(setup\b/, 'spawn direto num exe que pede administrador falha com o erro 740 (código -1)');
  assert.match(main, /\$p\.Handle/, 'sem ler o Handle o ExitCode do processo elevado volta vazio');
});

test('instalador visual: pasta padrão em Arquivos de Programas e o app achado na subpasta App', () => {
  const main = read('installer-launcher/main.cjs');
  assert.match(main, /DEFAULT_DIR = path\.join\(PROGRAM_FILES, PRODUCT\)/);
  assert.doesNotMatch(main, /'Programs', PRODUCT/);
  assert.match(main, /path\.join\(target, 'App', PRODUCT \+ '\.exe'\)/);
  assert.match(read('installer/installer.nsh'), /StrCpy \$INSTDIR "\$INSTDIR\\App"/);
});

test('instalador visual: "Não" no UAC vira um aviso claro, não um código', () => {
  assert.match(read('installer-launcher/main.cjs'), /code: 'uac'/);
  assert.match(read('installer-launcher/renderer.js'), /errCode === 'uac'/);
});
