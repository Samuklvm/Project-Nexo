/*
 * O driver de vídeo novo que não funciona (v0.11.21, item 61): a volta automática quando a tela apaga, a conferência depois do
 * reinício, o código 1 da NVIDIA e o script comprido demais para a linha de comando. Os scripts rodam de verdade em
 * sensor-host/testes/tela-real.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Silent = require('../electron/silent-install.cjs');
const { createAnteriores } = require('../electron/drivers/anterior.cjs');
const { createDepois } = require('../electron/drivers/depois.cjs');
const { createElevator, encode } = require('../electron/elevate/servicos-e-ajustes.cjs');
const { driverInstallBody } = require('../electron/elevate/drivers-e-restauracao.cjs');

const PASTA = 'C:\\Users\\alguem de nome comprido\\AppData\\Local\\Nexo\\driver-downloads';
const RAIZ = 'C:\\Users\\alguem de nome comprido\\Documents\\Nexo\\Drivers anteriores';
const anterior = { dest: `${RAIZ}\\2026-12-29 10h00`, root: RAIZ, infs: ['oem12.inf', 'oem7.inf'], vigiar: true };
const daNvidia = { file: `${PASTA}\\621.14.exe`, dir: PASTA, signers: ['NVIDIA Corporation'], silent: 'nvidia', restorePoint: true };
const GB = 1024 ** 3;

test('script: guarda na pasta do administrador, instala, vigia e só então volta', () => {
  const script = driverInstallBody({ ...daNvidia, anterior });
  const ordem = ["(Join-Path $work 'antes') $i.Replace", '$telas = [Nexo.Volta]::Telas()', 'ProcessStartInfo', '& $mal', '/restart-device', '$r.apagou = $true', 'DiInstallDriverW([IntPtr]::Zero'];
  const onde = ordem.map((trecho) => script.indexOf(trecho));
  assert.ok(onde.every((p, i) => p > 0 && (i === 0 || p > onde[i - 1])), onde.join());
  const comum = driverInstallBody({ ...daNvidia, anterior: { ...anterior, vigiar: false } });
  assert.doesNotMatch(comum, /Telas|restart-device|DiInstallDriverW/, 'peça que não é de vídeo');
  assert.ok(encode(comum).length < 28000, 'o script de sempre segue na linha de comando');
  assert.match(driverInstallBody({ ...daNvidia, signers: ['Advanced Micro Devices, Inc.'], silent: 'amd', anterior }), /WaitForExit\(1200000\) -and .*DriverVersion/);
});

test('elevação: script comprido vai num arquivo, conferido pelo SHA-256, e some depois', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-longo-'));
  let visto = null;
  const elevate = createElevator({ fs, path, dir, now: () => 7, runPowerShell: async (launcher) => {
    assert.ok(launcher.length < 32000);
    const comando = Buffer.from(/-EncodedCommand','([^']+)'/.exec(launcher)[1], 'base64').toString('utf16le');
    const [, arquivo] = /ReadAllBytes\('([^']+)'\)/.exec(comando);
    const roteiro = await fs.readFile(arquivo);
    visto = { arquivo, confere: comando.includes(`-ne '${crypto.createHash('sha256').update(roteiro).digest('hex')}'`), roteiro: String(roteiro) };
    await fs.writeFile(path.join(dir, 'driver-install-7.json'), '{"ok":true}');
    return { code: 0 };
  } });
  assert.deepEqual(await elevate('driver-install', { ...daNvidia, anterior }), { declined: false, code: 0, result: { ok: true } });
  assert.ok(visto.confere);
  assert.ok(visto.roteiro.startsWith("$ErrorActionPreference = 'Stop'\n$NexoOut = ") && visto.roteiro.includes('/restart-device'));
  assert.deepEqual(await fs.readdir(dir), []);
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('AMD e .msi: com o Windows Installer desativado, avisa antes de mexer em qualquer coisa', () => {
  const corpo = (extra) => driverInstallBody({ dir: 'C:\\d', file: 'C:\\d\\a.exe', signers: ['Advanced Micro Devices, Inc.'], silent: 'amd', restorePoint: true, ...extra });
  const amd = corpo();
  const [conferir, ponto, abrir] = ["-eq 'Disabled'", 'Checkpoint-Computer', '::Start($psi)'].map((trecho) => amd.indexOf(trecho));
  assert.ok(conferir > 0 && conferir < ponto && ponto < abrir);
  assert.match(corpo({ file: 'C:\\d\\a.msi', signers: ['Intel Corporation'], silent: 'msi' }), /msiserver/);
  assert.doesNotMatch(corpo({ signers: ['NVIDIA Corporation'], silent: 'nvidia' }), /msiserver/);
});

test('NVIDIA: o código 1 só é "reinicie o PC" quando o driver mudou mesmo', () => {
  assert.deepEqual(Silent.outcome('nvidia', 1, { trocou: true }), { ok: true, restart: true });
  assert.deepEqual(Silent.outcome('nvidia', 1), { ok: false });
  assert.deepEqual(Silent.outcome('dell', 1, { trocou: true }), { ok: false });
});

async function cartaoDeVideo({ classe = 'Display', livre = 50 * GB } = {}) {
  const pasta = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-tela-')));
  let segurados = null;
  const anteriores = createAnteriores({
    fs: { ...fs, statfs: async () => ({ bavail: livre, bsize: 1 }) }, path, raiz: () => pasta, pnp: { ler: async () => [{ nome: 'Placa', classe, inf: 'oem1.inf', versao: '1.0' }] },
    cartao: () => ({ id: 'video-Placa', latest: { version: '2.0' } }), pecasDe: () => ['Placa'], ler: () => segurados, gravar: (valor) => { segurados = valor; }, elevate: async () => ({})
  });
  const antes = await anteriores.preparar('video-Placa');
  await fs.mkdir(antes.dest);
  await fs.writeFile(path.join(antes.dest, 'a.inf'), 'x');
  return { anteriores, antes, segurados: () => segurados, fim: () => fs.rm(pasta, { recursive: true, force: true, maxRetries: 5 }) };
}

test('vigiar: só placa de vídeo, e com espaço para a segunda cópia', async () => {
  for (const [opcoes, esperado] of [[{}, true], [{ classe: 'Net' }, false], [{ livre: 8 * GB }, false]]) {
    const c = await cartaoDeVideo(opcoes);
    assert.equal(c.antes.vigiar, esperado);
    await c.fim();
  }
});

test('depois da volta automática, a versão que apagou a tela fica segurada; se ela falhou, a cópia continua lá', async () => {
  const c = await cartaoDeVideo();
  await c.anteriores.terminar(c.antes, { id: 'video-Placa', ok: false, voltou: true });
  assert.deepEqual([c.segurados(), await c.anteriores.listar()], [{ 'video-Placa': '2.0' }, []]);
  await c.fim();
  const outra = await cartaoDeVideo();
  await outra.anteriores.terminar(outra.antes, { id: 'video-Placa', ok: false, voltou: false });
  assert.deepEqual([outra.segurados(), (await outra.anteriores.listar()).length], [null, 1]);
  await outra.fim();
});

function reinicio({ lista }) {
  const pc = { agora: 1000, ligou: 0, lista, guardado: null, avisos: [] };
  const depois = createDepois({ ler: () => pc.guardado, gravar: (v) => { pc.guardado = v; }, pnp: { ler: async () => pc.lista }, ligadoDesde: () => pc.ligou, avisar: (a) => pc.avisos.push(a.nome), now: () => pc.agora });
  return { pc, depois };
}

test('depois do reinício: avisa uma vez a peça que o Windows não ligou, e só ela', async () => {
  const { pc, depois } = reinicio({ lista: [{ nome: 'Placa', problema: 43 }, { nome: 'Som', problema: 0 }, { nome: 'Rede', problema: 22 }] });
  depois.anotar({ id: 'video-Placa', pecas: ['Placa'] });
  depois.anotar({ id: 'som', pecas: ['Som', 'Rede'] });
  depois.anotar({ id: 'backup', pecas: [] });
  assert.deepEqual(await depois.conferir(), [], 'o PC ainda não reiniciou');
  assert.deepEqual(depois.esperando(), ['video-Placa', 'som', 'backup'], 'a tela sabe quem espera, mesmo depois de fechar o Nexo');
  Object.assign(pc, { agora: 5000, ligou: 4000 });
  pc.lista = null;
  assert.deepEqual([await depois.conferir(), pc.guardado.length], [[], 3], 'sem leitura, fica para a próxima vez');
  assert.deepEqual(depois.esperando(), [], 'já reiniciou');
  pc.lista = [{ nome: 'Placa', problema: 43 }, { nome: 'Som', problema: 0 }, { nome: 'Rede', problema: 22 }];
  await depois.conferir();
  await depois.conferir();
  assert.deepEqual([pc.avisos, pc.guardado], [['Placa'], []]);
});
