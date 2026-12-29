/*
 * Internet com limite de dados num Windows de verdade (.github/workflows/sensor-host.yml):
 *   npm run build:sensors && node sensor-host/testes/medida-real.cjs
 * Marca a rede como limitada do jeito que a tela de Configurações marca, lê, desmarca e lê de novo.
 */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { lerMedidaDoWindows } = require('../../electron/net/bandwidth-guard.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const ps = (texto) => execFileSync(systemTool('powershell'), ['-NoProfile', '-Command', texto], { encoding: 'utf8' }).trim();
const coletor = async (args) => { const lido = execFileSync(path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe'), args, { encoding: 'utf8', windowsHide: true, timeout: 20000 }); console.log('custo:', lido.trim()); return lido; };
const PERFIL = String.raw`$g = (Get-NetAdapter -InterfaceIndex (Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1).ifIndex).InterfaceGuid
$k = [Microsoft.Win32.Registry]::LocalMachine.CreateSubKey("SOFTWARE\Microsoft\DusmSvc\Profiles\$g\*")`;
const marcar = (limitada) => ps(`${PERFIL}
${limitada ? "$k.SetValue('UserCost', 2, 'DWord')" : "$k.DeleteValue('UserCost', $false)"}
if ((Get-Service DusmSvc).StartType -eq 'Disabled') { Set-Service DusmSvc -StartupType Manual }; Restart-Service DusmSvc -Force; (Get-Service DusmSvc).Status`);
const esperar = async (quer) => { let lido; for (let i = 0; i < 20; i += 1) { lido = await lerMedidaDoWindows(coletor); if (lido === quer) break; await new Promise((r) => { setTimeout(r, 1000); }); } return lido; };

async function principal() {
  assert.notEqual(await lerMedidaDoWindows(coletor), true, 'a rede do GitHub não tem limite');
  // O Windows Server não traz quem conta os dados: ele diz que não sabe, e o Nexo não segura nada. O resto é no Windows 11.
  if (!ps('(Get-Service -Name DusmSv[c]).Name')) { assert.equal(process.argv[2], undefined, 'pediram um Windows de casa'); console.log('sem o serviço de uso de dados'); return; }
  try {
    console.log('serviço:', marcar(true));
    const lida = await esperar(true);
    if (lida !== true) console.log(ps(`[void][Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$p = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile(); $p.ProfileName; $p.GetConnectionCost() | Format-List | Out-String
Get-ChildItem HKLM:\\SOFTWARE\\Microsoft\\DusmSvc -Recurse | Out-String; Get-Service DusmSvc | Out-String`));
    assert.equal(lida, true);
  } finally { marcar(false); }
  assert.notEqual(await esperar(false), true);
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
