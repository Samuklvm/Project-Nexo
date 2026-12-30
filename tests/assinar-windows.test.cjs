/* Instaladores do Windows assinados em etapas (0.11.21, fatia 21.6): o que sai para assinar, o que é aceito na volta, o
 * latest.yml da atualização automática e a ligação com a release. Com programas de verdade, quem prova é o Windows do CI
 * (assinar-windows.yml). */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const a = require('../scripts/assinar-windows.cjs');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n');
const VERSAO = '9.9.9';

/** Um executável do Windows em miniatura: cabeçalhos de verdade (64 ou 32 bits) e o resto recheio. */
function programa({ recheio = 'nexo', tamanho = 1001, bits = 64 } = {}) {
  const b = Buffer.alloc(tamanho, recheio);
  b.fill(0, 0, 0x200);
  b.write('MZ', 0, 'latin1');
  b.writeUInt32LE(0x80, 0x3c);
  b.write('PE\0\0', 0x80, 'latin1');
  b.writeUInt16LE(bits === 64 ? 0x20b : 0x10b, 0x98);
  b.writeUInt32LE(0xabcdef, 0x98 + 64);
  return b;
}
/** O que quem assina faz: completa até 8, cola o certificado no fim, anota o endereço e refaz a soma. */
function assinar(original, { bits = 64, certificado = 512 } = {}) {
  const corpo = Buffer.concat([original, Buffer.alloc((8 - original.length % 8) % 8)]);
  const b = Buffer.concat([corpo, Buffer.alloc(certificado, 0x5a)]);
  const dados = 0x98 + (bits === 64 ? 112 : 96) + 32;
  b.writeUInt32LE(corpo.length, dados);
  b.writeUInt32LE(certificado, dados + 4);
  b.writeUInt32LE(0x123456, 0x98 + 64);
  return b;
}
function projeto(t) {
  const raiz = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-assinar-')));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const gravar = (em, conteudo) => { const alvo = path.join(raiz, em); fs.mkdirSync(path.dirname(alvo), { recursive: true }); fs.writeFileSync(alvo, conteudo); return alvo; };
  return { raiz, gravar, ler: (em) => fs.readFileSync(path.join(raiz, em)), opcoes: { raiz, versao: VERSAO } };
}

test('o assinado só é aceito se for o original mais a assinatura (32 e 64 bits)', () => {
  for (const bits of [32, 64]) {
    const original = programa({ bits });
    const pronto = assinar(original, { bits });
    assert.equal(a.assinado(original), false);
    assert.equal(a.assinado(pronto), true);
    assert.equal(a.mesmoPrograma(original, pronto), true, `${bits} bits`);
    const mexido = Buffer.from(pronto);
    mexido[700] ^= 1;
    assert.equal(a.mesmoPrograma(original, mexido), false, 'um bit trocado');
    assert.equal(a.mesmoPrograma(programa({ bits, recheio: 'outro' }), pronto), false);
    assert.throws(() => a.mesmoPrograma(original, Buffer.concat([pronto, Buffer.from('extra')])), /depois da assinatura/);
  }
  assert.equal(a.mesmoPrograma(programa(), assinar(Buffer.concat([programa(), Buffer.from('a')]))), false, 'o que completa o arquivo só pode ser zero');
  assert.throws(() => a.semAssinatura(Buffer.from('texto')), /executável do Windows/);
});

test('etapa 1: leva só o que é do Nexo, devolve cada um ao lugar e não aceita volta pela metade', async (t) => {
  const p = projeto(t);
  const lista = a.etapas(VERSAO)[1];
  assert.deepEqual(lista.map((i) => i.nome), ['Nexo Device Care.exe', 'Nexo.SensorHost.exe', 'Nexo.PrivilegeHost.exe', 'nexo_shm.dll', 'Desinstalar-Nexo.exe', 'Nexo Instalador.exe']);
  assert.equal(new Set(lista.map((i) => i.nome)).size, lista.length, 'dois com o mesmo nome se apagariam no pedido');
  for (const { nome, em } of lista) p.gravar(em, programa({ recheio: nome }));
  p.gravar('release/win-unpacked/ffmpeg.dll', programa());
  a.separar(1, p.opcoes);
  assert.deepEqual(fs.readdirSync(path.join(p.raiz, 'assinar/1')).length, lista.length);

  for (const { nome } of lista) p.gravar(`assinar/1-assinado/${nome}`, assinar(p.ler(`assinar/1/${nome}`)));
  const falha = async (nome, conteudo, motivo) => {
    const certo = p.ler(`assinar/1-assinado/${nome}`);
    p.gravar(`assinar/1-assinado/${nome}`, conteudo);
    await assert.rejects(a.juntar(1, p.opcoes), motivo);
    p.gravar(`assinar/1-assinado/${nome}`, certo);
    assert.equal(a.assinado(p.ler(lista[0].em)), false, 'nada é trocado se um só não confere');
  };
  await falha('Nexo Instalador.exe', programa({ recheio: 'Nexo Instalador.exe' }), /voltou sem assinatura/);
  await falha('Nexo Instalador.exe', assinar(programa({ recheio: 'outro' })), /diferente do que foi enviado/);
  p.gravar('assinar/1-assinado/surpresa.exe', assinar(programa()));
  await assert.rejects(a.juntar(1, p.opcoes), /não foi pedido: surpresa\.exe/);
  fs.rmSync(path.join(p.raiz, 'assinar/1-assinado/surpresa.exe'));

  await a.juntar(1, p.opcoes);
  for (const { em } of lista) assert.equal(a.assinado(p.ler(em)), true, em);
  assert.equal(a.assinado(p.ler('release/win-unpacked/ffmpeg.dll')), false);
  assert.throws(() => a.separar(1, p.opcoes), /já está assinado/);
});

test('etapa 2: o latest.yml e o mapa de blocos passam a ser os do instalador assinado', async (t) => {
  const p = projeto(t);
  const nome = `Nexo-Setup-${VERSAO}.exe`;
  p.gravar(`release/${nome}`, programa({ tamanho: 90_001 }));
  const velho = `version: ${VERSAO}\nfiles:\n  - url: ${nome}\n    sha512: VELHO==\n    size: 90001\npath: ${nome}\nsha512: VELHO==\nreleaseDate: '2026-12-30T00:00:00.000Z'\n`;
  p.gravar('release/latest.yml', velho);
  a.separar(2, p.opcoes);
  const pronto = assinar(p.ler(`assinar/2/${nome}`));
  p.gravar(`assinar/2-assinado/${nome}`, pronto);
  await a.juntar(2, p.opcoes);
  const sha512 = crypto.createHash('sha512').update(pronto).digest('base64');
  assert.equal(p.ler('release/latest.yml').toString(), velho.replaceAll('VELHO==', sha512).replace('90001', String(pronto.length)));
  const mapa = JSON.parse(zlib.gunzipSync(p.ler(`release/${nome}.blockmap`)));
  assert.equal(mapa.files[0].sizes.reduce((s, n) => s + n, 0), pronto.length, 'o mapa cobre o arquivo inteiro');
  assert.throws(() => a.novoLatest('version: 1\n', { sha512, size: 1 }), /formato esperado/);
});

test('desinstalador: guardado na primeira volta, trocado pelo assinado na segunda, e nada além dele', (t) => {
  const p = projeto(t);
  const arquivo = p.gravar('release/Nexo-Setup-9.9.9.__uninstaller.exe', programa());
  const outro = p.gravar('release/win-unpacked/elevate.exe', programa());
  a.gancho({ path: outro }, { raiz: p.raiz, segunda: false });
  assert.equal(fs.existsSync(path.join(p.raiz, 'assinar')), false);
  a.gancho({ path: arquivo }, { raiz: p.raiz, segunda: false });
  assert.deepEqual(p.ler('assinar/Desinstalar-Nexo.exe'), programa());
  assert.throws(() => a.gancho({ path: arquivo }, { raiz: p.raiz, segunda: true }), /ainda não foi assinado/);
  p.gravar('assinar/Desinstalar-Nexo.exe', assinar(programa()));
  a.gancho({ path: arquivo }, { raiz: p.raiz, segunda: true });
  assert.equal(a.assinado(fs.readFileSync(arquivo)), true);
});

test('a build assinada é a do package.json mais o gancho; a normal continua sem ele', () => {
  const { build } = require('../package.json');
  const { win, ...resto } = require('../scripts/assinar-config.cjs')();
  const { win: normal, ...restoNormal } = build;
  const { signtoolOptions, ...winSem } = win;
  assert.deepEqual(resto, restoNormal);
  assert.deepEqual(winSem, normal);
  assert.equal(normal.signtoolOptions, undefined);
  assert.deepEqual(signtoolOptions.signingHashAlgorithms, ['sha256']);
  assert.equal(typeof signtoolOptions.sign, 'function');
});

test('workflow: três etapas, ação presa por commit, certificado de teste só no teste, e nada publicado ali', () => {
  const yml = read('.github/workflows/assinar-windows.yml');
  assert.equal(yml.match(/uses: signpath\/github-action-submit-signing-request@[0-9a-f]{40} # v/g).length, 3);
  assert.equal(yml.match(/if: \$\{\{ !inputs\.teste \}\}\n {8}uses: signpath/g).length, 3);
  assert.equal(yml.match(/if: \$\{\{ inputs\.teste \}\}\n {8}shell: pwsh\n {8}run: \.\/scripts\/assinar-teste\.ps1/g).length, 3);
  assert.equal(yml.match(/-Quem \$env:QUEM -Carimbo/g).length, 3);
  assert.match(yml, /inputs\.teste && 'Nexo Teste' \|\| 'SignPath Foundation'/);
  assert.doesNotMatch(yml, /contents: write|gh release|publish always/);
  assert.match(yml, /name: Entregar os instaladores assinados\n {8}if: \$\{\{ !inputs\.teste \}\}/, 'o de teste nunca vira arquivo para baixar');
});

test('release: sem a variável tudo sai como sempre; com ela, nada é publicado sem assinatura', () => {
  const yml = read('.github/workflows/release.yml');
  assert.match(yml, /\n {2}assinar:\n {4}if: \$\{\{ vars\.SIGNPATH_ORGANIZATION_ID != '' && !inputs\.apenas_linux \}\}\n {4}uses: \.\/\.github\/workflows\/assinar-windows\.yml\n/);
  assert.match(yml, /\n {2}release:\n {4}needs: assinar\n {4}if: \$\{\{ !cancelled\(\) && !inputs\.apenas_linux && \(needs\.assinar\.result == 'success' \|\| needs\.assinar\.result == 'skipped'\) \}\}\n/);
  // apenas_linux refaz só o AppImage, o .deb e as somas: os dois jobs do Windows não rodam, então nada dele é trocado.
  // Sem !cancelled() o GitHub pularia o Linux, as somas e a Store sempre que o job da SignPath fosse pulado.
  assert.match(yml, /\n {2}release-linux:\n {4}needs: release\n {4}if: \$\{\{ !cancelled\(\) && \(needs\.release\.result == 'success' \|\| inputs\.apenas_linux\) \}\}\n/);
  assert.match(yml, /needs: \[release, release-linux\]\n {4}if: \$\{\{ !cancelled\(\) && \(needs\.release\.result == 'success' \|\| inputs\.apenas_linux\) && needs\.release-linux\.result == 'success' \}\}\n/);
  for (const passo of ['Build and publish installer', 'Build visual installer', 'Upload visual installer to the release']) {
    assert.match(yml, new RegExp(`- name: ${passo}\\n {8}if: needs\\.assinar\\.result == 'skipped'\\n`), passo);
  }
  const publicar = yml.slice(yml.indexOf('- name: Publish the signed installers'), yml.indexOf('- name: Build and publish installer'));
  assert.match(publicar, /if: needs\.assinar\.result == 'success'\n/);
  assert.match(publicar, /'Nexo-Setup-\*\.blockmap', 'Nexo-Setup-\*\.exe', 'latest\.yml'\)/, 'o latest.yml por último');
});
