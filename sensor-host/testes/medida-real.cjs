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
Restart-Service DusmSvc -Force; (Get-Service DusmSvc).Status`);
const esperar = async (quer) => { let lido; for (let i = 0; i < 20; i += 1) { lido = await lerMedidaDoWindows(coletor); if (lido === quer) break; await new Promise((r) => { setTimeout(r, 1000); }); } return lido; };

async function principal() {
  assert.equal(await lerMedidaDoWindows(coletor), false, 'a rede do GitHub não tem limite');
  try {
    console.log('serviço:', marcar(true));
    assert.equal(await esperar(true), true);
  } finally { marcar(false); }
  assert.equal(await esperar(false), false);
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
