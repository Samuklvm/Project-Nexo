/*
 * O driver que estava antes (v0.11.21, item 52): guardar na hora de instalar, voltar com um clique e segurar a versão que saiu.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const D = require('../src/drivers.js');
const { createAnteriores, pacotesDas } = require('../electron/drivers/anterior.cjs');
const Backup = require('../electron/driver-backup.cjs');
const { driverInstallBody } = require('../electron/elevate/drivers-e-restauracao.cjs');
const { TASKS } = require('../electron/elevate/servicos-e-ajustes.cjs');

const PLACA = 'NVIDIA GeForce RTX 4070';
const LISTA = [
  { nome: PLACA, classe: 'Display', inf: 'oem12.inf', versao: '32.0.15.6614', extensoes: ['oem7.inf:5f63:Ext:1.0', 'c_display.inf:1'], pai: 3 },
  { nome: 'Componente NVIDIA', classe: 'SoftwareComponent', inf: 'oem9.inf', versao: '1.0.0.0', extensoes: [], pai: 0 },
  { nome: 'Realtek(R) Audio', classe: 'MEDIA', inf: 'oem20.inf', versao: '6.0.1.1', extensoes: [], pai: 3 },
  { nome: 'PCI Express Root Port', classe: 'System', inf: 'pci.inf', versao: '10.0.1.1', extensoes: null, pai: null }
];
const RAIZ = 'C:\\Users\\a\\Documents\\Nexo\\Drivers anteriores';

test('guardar: leva o driver da peça, as extensões e os componentes dela; o que é do Windows fica', () => {
  assert.deepEqual(pacotesDas(LISTA, [PLACA]), ['oem12.inf', 'oem7.inf', 'oem9.inf']);
  assert.deepEqual(pacotesDas(LISTA, ['PCI Express Root Port']), []);
  assert.deepEqual(pacotesDas(LISTA, ['Realtek(R) Audio']), ['oem20.inf']);
});

async function bancada({ resposta = { result: { ok: true, restart: false } }, livre = 1e12 } = {}) {
  const pasta = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-anterior-')));
  const pedidos = [];
  let t = new Date(2026, 11, 29, 10, 0).getTime();
  let segurados = null;
  const item = { id: `video-${PLACA}`, sourceName: PLACA, latest: { version: '621.14' } };
  const anteriores = createAnteriores({
    fs: { ...fs, statfs: async () => ({ bavail: livre, bsize: 1 }) }, path, raiz: () => pasta, pnp: { ler: async () => LISTA }, cartao: (id) => (id === item.id ? item : null), pecasDe: D.pecasDe,
    ler: () => segurados, gravar: (valor) => { segurados = valor; }, elevate: async (tarefa, args) => { pedidos.push([tarefa, args]); return resposta; }, now: () => t
  });
  /** O que a janela de administrador faria: exportar os pacotes para a pasta pedida. */
  const exportar = async (antes) => { await fs.mkdir(path.join(antes.dest, 'oem12'), { recursive: true }); await fs.writeFile(path.join(antes.dest, 'oem12', 'nv.inf'), 'x'.repeat(100)); };
  return { anteriores, item, pasta, pedidos, exportar, segurados: () => segurados, passar: (ms) => { t += ms; }, fim: () => fs.rm(pasta, { recursive: true, force: true, maxRetries: 5 }) };
}

test('guardar: fica só o último de cada cartão; instalação que não deu certo não deixa cópia', async () => {
  const b = await bancada();
  const primeira = await b.anteriores.preparar(b.item.id);
  assert.deepEqual(primeira.infs, ['oem12.inf', 'oem7.inf', 'oem9.inf']);
  await b.exportar(primeira);
  await b.anteriores.terminar(primeira, { id: b.item.id, ok: true });
  b.passar(3600e3);
  const segunda = await b.anteriores.preparar(b.item.id);
  await b.exportar(segunda);
  await b.anteriores.terminar(segunda, { id: b.item.id, ok: true });
  const [guardado, ...outros] = await b.anteriores.listar();
  assert.deepEqual([guardado.name, guardado.versoes, guardado.nova, outros.length], ['2026-12-29 11h00', { [PLACA]: '32.0.15.6614' }, '621.14', 0]);
  assert.ok(guardado.bytes >= 100);
  b.passar(3600e3);
  const falhou = await b.anteriores.preparar(b.item.id);
  await b.exportar(falhou);
  await b.anteriores.terminar(falhou, { id: b.item.id, ok: false });
  assert.deepEqual((await b.anteriores.listar()).map((g) => g.name), ['2026-12-29 11h00']);
  assert.equal(await b.anteriores.preparar('vc-2015'), null, 'componente que não é de peça nenhuma');
  await b.fim();
});

test('guardar: com o disco cheio, instala sem a cópia', async () => {
  const b = await bancada({ livre: 1024 ** 3 });
  assert.equal(await b.anteriores.preparar(b.item.id), null);
  await b.fim();
});

test('voltar: pede a instalação forçada, segura a versão que saiu, e instalar de novo solta', async () => {
  const b = await bancada();
  const antes = await b.anteriores.preparar(b.item.id);
  await b.exportar(antes);
  await b.anteriores.terminar(antes, { id: b.item.id, ok: true });
  assert.deepEqual(await b.anteriores.voltar(antes.nome), { ok: true, restart: false, cartao: b.item.id, note: '' });
  assert.deepEqual(b.pedidos, [['driver-rollback', { dir: antes.dest, root: b.pasta }]]);
  assert.deepEqual(b.segurados(), { [b.item.id]: '621.14' });
  await assert.rejects(b.anteriores.voltar('..\\..\\Windows'));
  await b.anteriores.terminar(null, { id: b.item.id, ok: true });
  assert.deepEqual(b.segurados(), {});
  assert.ok((await b.anteriores.limpar()).bytes >= 100);
  assert.deepEqual(await b.anteriores.listar(), []);
  await b.fim();
});

test('voltar: recusa ou erro não segura versão nenhuma', async () => {
  for (const resposta of [{ declined: true, result: null }, { result: { ok: false, note: 'código 5' } }]) {
    const b = await bancada({ resposta });
    const antes = await b.anteriores.preparar(b.item.id);
    await b.exportar(antes);
    await b.anteriores.terminar(antes, { id: b.item.id, ok: true });
    assert.equal((await b.anteriores.voltar(antes.nome)).ok, false);
    assert.equal(b.segurados(), null);
    await b.fim();
  }
});

test('scripts: a cópia entra depois da conferência da assinatura e antes do instalador; a volta força, a restauração não', () => {
  const pasta = 'C:\\Users\\a\\AppData\\Local\\Nexo\\driver-downloads';
  const anterior = { dest: `${RAIZ}\\2026-12-29 10h00`, root: RAIZ, infs: ['oem12.inf', 'oem7.inf'] };
  const script = driverInstallBody({ file: `${pasta}\\a.exe`, dir: pasta, signers: ['NVIDIA Corporation'], restorePoint: true, silent: 'nvidia', anterior });
  const posicoes = ['if (-not $sig.valid)', 'Checkpoint-Computer', '/export-driver $i', 'ProcessStartInfo'].map((trecho) => script.indexOf(trecho));
  assert.ok(posicoes.every((p, i) => p > 0 && (i === 0 || p > posicoes[i - 1])), posicoes.join());
  assert.ok(Buffer.from(script, 'utf16le').toString('base64').length < 30000, 'a linha de comando do administrador tem limite');
  assert.ok(!driverInstallBody({ file: `${pasta}\\a.exe`, dir: pasta, signers: ['NVIDIA Corporation'] }).includes('export-driver'));
  assert.throws(() => Backup.guardarAnterior({ ...anterior, infs: ["oem1.inf'; calc"] }));
  assert.throws(() => Backup.guardarAnterior({ ...anterior, dest: 'C:\\Windows\\2026-12-29 10h00' }));
  const args = { dir: anterior.dest, root: RAIZ };
  assert.match(TASKS['driver-rollback'](args), /DiInstallDriverW\(\[IntPtr\]::Zero, \$inf\.FullName, 2,/);
  assert.match(TASKS['driver-rollback'](args), /Get-AuthenticodeSignature[\s\S]*DiInstallDriverW\(\[IntPtr\]/, 'só entra pacote assinado');
  assert.doesNotMatch(TASKS['driver-restore']({ ...args, forcar: true }), /DiInstallDriverW/);
});

const NOW = Date.parse('2026-12-29T12:00:00Z');
const leitura = (extra = {}) => ({
  platform: 'win32', at: NOW, others: [], genericDevices: [], generic: 0, runtimes: { os: { build: 26200 }, board: {}, missing: [] },
  devices: [{ name: PLACA, cls: 'DISPLAY', provider: 'NVIDIA', version: '32.0.15.6614', date: '2025-10-30', ids: '10DE:2786' }],
  latest: { nvidia: { modern: { version: '621.14', date: '2026-11-04', download: 'https://us.download.nvidia.com/Windows/621.14/621.14-desktop-win10-win11-64bit-international-dch-whql.exe', details: 'https://www.nvidia.com/en-us/drivers/details/1/' } } }, ...extra
});
const placaDe = (dados) => { const modelo = D.build(dados, NOW); return { modelo, placa: modelo.groups.flatMap((g) => g.items).find((i) => i.id === `video-${PLACA}`) }; };

test('cartão: oferece a volta só quando a cópia é de outra versão, com o número que a NVIDIA usa', () => {
  const guardado = (versao) => [{ name: '2026-12-01 10h00', at: NOW - 864e5, cartao: 'x', nova: '566.14', versoes: { [PLACA]: versao }, bytes: 1 }];
  assert.equal(placaDe(leitura({ anteriores: guardado('32.0.15.6109') })).placa.anterior.versao, '561.09');
  assert.equal(placaDe(leitura({ anteriores: guardado('32.0.15.6614') })).placa.anterior, undefined);
  assert.equal(placaDe(leitura()).placa.anterior, undefined);
});

test('cartão: a versão de que a pessoa voltou não é mais atualização; uma mais nova volta a ser', () => {
  assert.equal(placaDe(leitura()).placa.state, 'update');
  const { modelo, placa } = placaDe(leitura({ segurados: { [`video-${PLACA}`]: '621.14' } }));
  assert.deepEqual([placa.state, placa.download.primary, modelo.summary.update, D.needsAttention(placa), D.updatePlan(modelo).includes(placa.id)], ['held', false, 0, false, false]);
  assert.match(placa.note, /Você voltou da versão 621\.14/);
  assert.equal(placaDe(leitura({ segurados: { [`video-${PLACA}`]: '610.00' } })).placa.state, 'update');
});
