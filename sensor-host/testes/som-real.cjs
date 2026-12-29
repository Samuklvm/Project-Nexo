/*
 * O som e os microfones num Windows de verdade (.github/workflows/sensor-host.yml): o coletor vê os mesmos serviços e a mesma
 * quantidade de microfones ligados que o Windows, e não troca o padrão por um nome que não existe.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { createSomWindows } = require('../../electron/heal/audio-heal.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
// Cada microfone é uma chave em Capture; DeviceState 1 = ligado.
const DO_WINDOWS = String.raw`
$ligados = @(Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Capture' -ErrorAction SilentlyContinue | Where-Object { (Get-ItemProperty $_.PSPath).DeviceState -eq 1 }).Count
$servicos = @(Get-Service AudioEndpointBuilder, Audiosrv | ForEach-Object { @{ nome = $_.Name; rodando = ($_.Status -eq 'Running'); desativado = ($_.StartType -eq 'Disabled') } })
@{ ligados = $ligados; servicos = $servicos } | ConvertTo-Json -Compress -Depth 4`;

async function principal() {
  const coletor = async (args) => { const { stdout } = await rodar(EXE, args, { windowsHide: true, timeout: 15000 }); console.log(args.join(' '), stdout.trim()); return stdout; };
  const { stdout } = await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', DO_WINDOWS], { windowsHide: true, timeout: 60000 });
  const certo = JSON.parse(stdout);
  console.log('windows', stdout.trim());
  const lido = JSON.parse(await coletor(['--mics']));
  const porNome = (servicos) => servicos.map(({ nome, rodando, desativado }) => `${nome} ${rodando} ${desativado}`.toLowerCase()).sort();
  assert.deepEqual(porNome(lido.servicos), porNome(certo.servicos));
  if (lido.agora) assert.equal(lido.agora.microfones.length, certo.ligados);
  else assert.equal(certo.servicos.every((s) => s.rodando), false, 'só fica sem resposta com o serviço parado');
  const som = createSomWindows({ coletor });
  console.log('som', JSON.stringify(await som.ler()));
  assert.equal(await som.usarMicrofone('{0.0.1.00000000}.{nao-existe}'), false);
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
