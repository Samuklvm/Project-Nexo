/* Atlas de opções: selo de evidência em tudo, nenhum mito recomendado, e o que ele confere nos SSDs e nas sobreposições (0.11.21). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Atlas = require('../src/atlas.js');
const { TWEAKS } = require('../electron/system-scan/ajustes.cjs');

const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const conferir = (fatos) => Object.fromEntries(Object.entries(Atlas.evaluateFacts({ platform: 'win32', ...fatos })).map(([id, achado]) => [id, achado]));

test('toda opção tem um selo, e mito é sempre mito nos dois lados', () => {
  for (const item of Atlas.ITEMS) {
    assert.ok(Object.hasOwn(Atlas.SELO, item.selo), `${item.id}: ${item.selo}`);
    if (item.status === 'mito') assert.equal(item.selo, 'mito', item.id);
    if (item.selo === 'mito') assert.ok(['mito', 'bloqueado'].includes(item.status), `${item.id}: boato não vira recomendação`);
    if (item.status === 'laboratorio') assert.equal(item.selo, 'testar', `${item.id}: o que o laboratório mede não tem resposta pronta`);
  }
});

test('o Raio-X nunca recomenda um mito, nem oferece valor que o Windows ignora', () => {
  for (const ajuste of TWEAKS) if (ajuste.evidence === 'mito') assert.ok(!ajuste.options.some((o) => o.kind === 'recomendado'), ajuste.id);
  assert.deepEqual(TWEAKS.find((a) => a.id === 'sysresp').options.map((o) => o.values[0]), [10, 20]);
});

test('nada no catálogo do serviço nem no Raio-X alcança VBS, Integridade de memória, Secure Boot ou o antivírus', () => {
  const proibido = /DeviceGuard|HypervisorEnforced|SecureBoot|Windows Defender|WinDefend|SecurityHealth|FeatureSettingsOverride/i;
  assert.doesNotMatch(JSON.stringify(JSON.parse(ler('privilege-host/catalogo.json')).valores), proibido);
  assert.doesNotMatch(JSON.stringify(TWEAKS), proibido);
});

test('sobreposições: ligado é o normal, e desligado no Windows novo pede atenção', () => {
  assert.equal(conferir({ build: 26200 }).mpo.state, 'ok');
  assert.equal(conferir({ build: 22631, mpo: 5 }).mpo.state, 'info');
  assert.equal(conferir({ build: 26100, mpo: 5 }).mpo.state, 'atencao');
  assert.equal(conferir({ build: 26200, overlays: 1 }).mpo.state, 'atencao');
  assert.equal(conferir({}).mpo, undefined, 'sem leitura, não afirma nada');
});

test('SSD: TRIM, alinhamento e o limite de 80%', () => {
  assert.equal(conferir({ build: 26100, semTrim: 0 }).trim.state, 'ok');
  assert.equal(conferir({ build: 26100, semTrim: 1 }).trim.state, 'atencao');
  const boa = { letra: 'C', inicio: 1048576, tamanho: 1000, livre: 300 };
  const bom = conferir({ build: 26100, ssds: [boa, { letra: '', inicio: 17408 * 4096, tamanho: 0, livre: 0 }] });
  assert.deepEqual([bom.alinhamento.state, bom.espaco.state], ['ok', 'ok']);
  const ruim = conferir({ build: 26100, ssds: [boa, { letra: 'D', inicio: 32256, tamanho: 1000, livre: 90 }] }); // 63 setores: disco clonado do XP
  assert.match(ruim.alinhamento.text, /D:/);
  assert.match(ruim.espaco.text, /D: \(91\s?%\)/);
  assert.doesNotMatch(ruim.espaco.text, /C:/);
  assert.equal(conferir({ build: 26100, ssds: { ...boa } }).espaco.state, 'ok', 'com uma partição só, o PowerShell manda um objeto, não uma lista');
  assert.deepEqual([conferir({ build: 26100, ssds: [] }).espaco, conferir({ build: 26100 }).alinhamento], [undefined, undefined]);
});

test('a tela filtra pelo selo e explica cada um', () => {
  const tela = ler('src/view-atlas.js');
  assert.match(tela, /atlas-selos/);
  assert.match(ler('index.html'), /id="atlas-selos"/);
  const textos = JSON.parse(ler('locales/pt-BR/common.json'));
  for (const selo of Object.keys(Atlas.SELO)) assert.ok(textos[`atlas.selo.${selo}`] && textos[`atlas.seloExplica.${selo}`], selo);
});
