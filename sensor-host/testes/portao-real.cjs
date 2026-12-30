/*
 * Antes de instalar um driver, num Windows de verdade (.github/workflows/sensor-host.yml): as impressões digitais que o coletor lê
 * têm de ser as mesmas que o próprio Windows calcula, e um driver escondido num .zip ou num .cab tem de ser achado. A lista de
 * drivers perigosos aqui é de mentira (aponta para um driver do próprio Windows): nenhum driver ruim entra na máquina.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { createPerigosos } = require('../../electron/drivers/perigosos.cjs');
const { createPortao } = require('../../electron/drivers/portao.cjs');
const BootGuard = require('../../electron/boot-guard.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const MAIOR = { windowsHide: true, timeout: 180000, maxBuffer: 64 * 1024 * 1024 };
// O PowerShell 7 do workflow deixa o caminho de módulos dele no ambiente, e o PowerShell 5.1 do app não acharia os próprios.
const { PSModulePath: _doPwsh, ...ambiente } = process.env;
const powershell = async (script) => {
  const { stdout } = await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { ...MAIOR, env: ambiente });
  return { stdout };
};
const coletor = async (args) => (await rodar(EXE, args, MAIOR)).stdout;
const DRIVERS = path.join(process.env.SystemRoot, 'System32', 'drivers');

async function principal() {
  const inicio = Date.now();
  const emUso = JSON.parse(await coletor(['--sys']));
  console.log(`${emUso.length} drivers em uso lidos em ${Date.now() - inicio} ms; sem Authentihash: ${emUso.filter((d) => !d.authentihash).length}`);
  assert.ok(emUso.length > 50);
  assert.ok(emUso.every((d) => /^[0-9a-f]{64}$/i.test(d.sha256)));

  for (const nome of ['afd.sys', 'ntfs.sys', 'tcpip.sys']) {
    const nosso = emUso.find((d) => d.nome.toLowerCase() === nome);
    const { stdout } = await powershell(`$f = '${path.join(DRIVERS, nome)}'; (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash; ((Get-AppLockerFileInformation -Path $f).Hash | Select-Object -First 1).HashDataString`);
    const [arquivo, assinado] = stdout.trim().split(/\r?\n/).map((linha) => linha.trim().replace(/^0x/i, '').toLowerCase());
    console.log(nome, arquivo, assinado);
    assert.equal(nosso.sha256.toLowerCase(), arquivo, `${nome}: SHA-256 do arquivo`);
    assert.equal(nosso.authentihash.toLowerCase(), assinado, `${nome}: Authentihash`);
  }

  const casa = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'nexo-portao-'));
  const alvo = emUso.find((d) => d.nome.toLowerCase() === 'afd.sys');
  const perigosos = createPerigosos({
    baixar: async () => ({ status: 200, bytes: null, etag: null }), resumir: async () => ({ drivers: [['de-mentira.sys', false]], impressoes: { [alvo.authentihash.toLowerCase()]: 0 } }),
    coletor, fs, path, pasta: () => casa
  });
  const portao = createPortao({
    fs, path, pasta: () => path.join(casa, 'abrir'), perigosos, ferramenta: systemTool, cartao: () => null, pecasDe: () => [], pnp: { ler: async () => [] }, bitlocker: async () => 'desligado',
    rodar: async (programa, args) => { const { stdout } = await rodar(programa, args, MAIOR).catch((erro) => erro); return { stdout }; }
  });
  // Um pacote como os de verdade: o driver em subpastas, com o mesmo nome em duas, e um arquivo que não é driver no meio.
  const pacote = path.join(casa, 'pacote');
  for (const [pasta, origem] of [['x86', 'null.sys'], [path.join('x64', 'Win 11'), 'afd.sys']]) {
    await fs.mkdir(path.join(pacote, pasta), { recursive: true });
    await fs.copyFile(path.join(DRIVERS, origem), path.join(pacote, pasta, 'Coisa.SYS'));
  }
  await fs.writeFile(path.join(pacote, 'leia.txt'), 'nada');
  const limpo = path.join(casa, 'limpo');
  await fs.mkdir(limpo);
  await fs.writeFile(path.join(limpo, 'leia.txt'), 'nada');
  const zip = async (pasta, nome) => { await rodar(systemTool('tar'), ['-a', '-cf', path.join(casa, nome), '-C', pasta, '.'], MAIOR); return path.join(casa, nome); };
  const achadoNoZip = await portao.pacote(await zip(pacote, 'com.zip'), 'zip');
  console.log('zip:', JSON.stringify(achadoNoZip));
  assert.equal(achadoNoZip?.driver, 'de-mentira.sys');
  assert.equal(await portao.pacote(await zip(limpo, 'sem.zip'), 'zip'), null);

  await fs.writeFile(path.join(casa, 'c.ddf'), ['.OPTION EXPLICIT', '.Set CabinetNameTemplate=com.cab', `.Set DiskDirectoryTemplate="${casa}"`, '.Set Cabinet=on', '.Set Compress=on', '.Set MaxDiskSize=0',
    '.Set DestinationDir=x86', `"${path.join(pacote, 'x86', 'Coisa.SYS')}"`, '.Set DestinationDir="x64\\Win 11"', `"${path.join(pacote, 'x64', 'Win 11', 'Coisa.SYS')}"`].join('\r\n'));
  await rodar(path.join(process.env.SystemRoot, 'System32', 'makecab.exe'), ['/F', path.join(casa, 'c.ddf')], { ...MAIOR, cwd: casa });
  const achadoNoCab = await portao.pacote(path.join(casa, 'com.cab'), 'cab');
  console.log('cab:', JSON.stringify(achadoNoCab));
  assert.equal(achadoNoCab?.driver, 'de-mentira.sys');
  assert.deepEqual(await fs.readdir(path.join(casa, 'abrir')), [], 'nenhum arquivo do pacote fica para trás');
  assert.deepEqual((await perigosos.emUso()).map((d) => d.nome.toLowerCase()), ['afd.sys']);

  const boot = await BootGuard.check({ runPowerShell: powershell });
  console.log('BitLocker:', JSON.stringify(boot));
  const cadeado = await powershell("$ErrorActionPreference='Stop'; [string](New-Object -ComObject Shell.Application).NameSpace($env:SystemDrive).Self.ExtendedProperty('System.Volume.BitLockerProtection')");
  console.log('cadeado do Explorador:', JSON.stringify(cadeado.stdout.trim()));
  await fs.rm(casa, { recursive: true, force: true, maxRetries: 5 });
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
