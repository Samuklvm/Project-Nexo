/* Suíte da v0.11.17 (fatia 17.6c, itens 56 e 72-74): release sem corrida, avisos ao site e ao winget só com segredo,
 * somas SHA-256, preparo do MSIX, política de assinatura e nenhuma instrução para desligar defesas do Windows. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(read('package.json'));

/** Bloco de um job do workflow (do "  nome:" até o próximo job). */
function job(yml, nome) {
  const inicio = yml.indexOf(`\n  ${nome}:\n`);
  assert.ok(inicio >= 0, `job ${nome}`);
  const resto = yml.slice(inicio + 1);
  const fim = resto.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
  return fim < 0 ? resto : resto.slice(0, fim + 1);
}

test('release.yml: uma publicação por tag, sem cortar a que está rodando, e uma release só', () => {
  const yml = read('.github/workflows/release.yml');
  assert.match(yml, /\nconcurrency:\n {2}group: release-\$\{\{ inputs\.tag \|\| github\.ref_name \}\}\n {2}cancel-in-progress: false\n/);
  assert.match(yml, /\npermissions:\n {2}contents: read\n/, 'nada de escrita no nível do workflow');
  const release = job(yml, 'release');
  assert.match(release, /releases\/tags\/\$env:RELEASE_TAG/, 'confere se a release já existe');
  assert.match(release, /if \(\$LASTEXITCODE -ne 0\) \{\s*gh release create/, 'só cria quando não existe');
  assert.match(release, /Verify tag matches package version/);
});

test('release.yml: SHA256SUMS, aviso ao site e winget depois das duas builds, cada um só com o segredo dele', () => {
  const yml = read('.github/workflows/release.yml');
  const announce = job(yml, 'announce');
  assert.match(announce, /needs: \[release, release-linux\]/);
  assert.match(announce, /sha256sum -- \*/);
  assert.match(announce, /gh release upload "\$RELEASE_TAG" \.\.\/SHA256SUMS\.txt/);
  assert.match(announce, /mkdir baixados && cd baixados\n/, 'sem -p: uma pasta que já existe levaria os arquivos dela para a lista');
  assert.match(announce, /if: env\.SITE_DISPATCH_TOKEN != ''\n/);
  assert.match(announce, /repos\/Samuklvm\/site-project-nexo\/dispatches/);
  assert.match(announce, /event_type=nexo_release_published/);
  assert.match(announce, /if: env\.WINGET_TOKEN != ''\n/);
  assert.match(announce, /uses: vedantmgoyal9\/winget-releaser@[0-9a-f]{40} #/, 'ação de terceiros presa por commit');
  assert.match(announce, /installers-regex: '\^Nexo-Setup-\[0-9\.\]\+\\\.exe\$'/, 'só o instalador oficial vai ao winget');
  for (const segredo of ['SITE_DISPATCH_TOKEN', 'WINGET_TOKEN']) {
    const usos = announce.split('\n').filter((linha) => linha.includes(`secrets.${segredo}`));
    assert.equal(usos.length, 1, `${segredo} só entra pelo env do job`);
  }
  for (const uses of yml.matchAll(/uses: ([^\s@]+)@(\S+)/g)) {
    if (!uses[1].startsWith('actions/')) assert.match(uses[2], /^[0-9a-f]{40}$/, `${uses[1]} presa por commit`);
  }
});

test('MSIX: configuração à parte, identidade obrigatória e nada de administrador', () => {
  const msix = require('../scripts/msix-config.cjs');
  assert.throws(() => msix.msixConfig({}), /MSIX_IDENTITY_NAME/);
  assert.throws(() => msix.msixConfig({ MSIX_IDENTITY_NAME: '12345Samuklvm.NexoDeviceCare', MSIX_PUBLISHER: 'Samuklvm' }), /MSIX_PUBLISHER/);
  const c = msix.msixConfig({ MSIX_IDENTITY_NAME: '12345Samuklvm.NexoDeviceCare', MSIX_PUBLISHER: 'CN=1A2B3C4D-0000-0000-0000-000000000000' });
  assert.deepEqual(c.win.target, [{ target: 'appx', arch: ['x64'] }]);
  assert.equal(c.win.artifactName, 'Nexo-$' + '{version}.$' + '{ext}');
  assert.equal(c.nsis, undefined);
  assert.equal(c.publish, null, 'o MSIX não publica na release do GitHub');
  assert.equal(c.appx.identityName, '12345Samuklvm.NexoDeviceCare');
  assert.equal(c.appx.languages.length, 10);
  assert.equal(pkg.build.win.target[0].target, 'nsis', 'a build normal continua NSIS');
  assert.match(pkg.scripts['dist:msix'], /--config scripts\/msix-config\.cjs --publish never/);
  const tudo = JSON.stringify(pkg) + read('scripts/msix-config.cjs');
  assert.doesNotMatch(tudo, /requireAdministrator/, 'sem requireAdministrator no manifesto');
});

test('assinatura: CODE_SIGNING em PT e EN, e nenhum texto manda desligar defesas do Windows', () => {
  const doc = read('.github/CODE_SIGNING.md');
  assert.match(doc, /## Português/);
  assert.match(doc, /## English/);
  assert.match(doc, /nunca vai pedir para você desligar o Controle Inteligente/);
  assert.match(doc, /will never ask you to turn off Smart App Control/);
  assert.match(doc, /SHA256SUMS\.txt/);
  const docs = [...fs.readdirSync(path.join(root, 'docs/releases')).map((f) => `docs/releases/${f}`), 'README.md', '.github/CODE_SIGNING.md'].filter((f) => fs.existsSync(path.join(root, f)));
  const PROIBIDO = /desligar o Controle Inteligente de Aplicativos\*\*|turn off Smart App Control\*\*|Smart App Control settings|Configurações do Controle Inteligente/;
  for (const file of docs) assert.doesNotMatch(read(file), PROIBIDO, `${file} ensina a desligar o Controle Inteligente`);
});

test('suíte: todo arquivo de teste está no npm test (nada fica de fora sem querer)', () => {
  const lista = pkg.scripts.test;
  const fora = fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.cjs') && !lista.includes(`tests/${f}`));
  assert.deepEqual(fora, []);
});
