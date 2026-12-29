/*
 * Como as placas chamam o processador e o relógio do Windows, num Windows de verdade (.github/workflows/sensor-host.yml):
 *   npm run build:sensors && node sensor-host/testes/irq-real.cjs
 * O que o Nexo leu é comparado com o que o Gerenciador de Dispositivos sabe das mesmas placas.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const Irq = require('../../electron/windows/irq-msix.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const POWERSHELL = systemTool('powershell');
const rodar = async (arquivo, args) => (await promisify(execFile)(arquivo, args, { windowsHide: true, timeout: 60000 })).stdout;
const NO_WINDOWS = `
$placas = Get-PnpDevice -PresentOnly -Class Display, Net -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'PCI\\*' }
ConvertTo-Json -Compress @($placas | ForEach-Object {
  $id = $_.InstanceId
  $suporte = (Get-PnpDeviceProperty -InstanceId $id -KeyName '{3ab22e31-8264-4b4e-9af5-a8d2d8e33e62} 14' -ErrorAction SilentlyContinue).Data
  $numeros = @(Get-CimInstance Win32_PnPAllocatedResource | Where-Object { $_.Dependent.DeviceID -eq $id -and $_.Antecedent.CimClass.CimClassName -eq 'Win32_IRQResource' -or ($_.Dependent.DeviceID -eq $id -and $_.Antecedent.IRQNumber -ne $null) } | ForEach-Object { [uint32]$_.Antecedent.IRQNumber })
  @{ id = $id; classe = $_.Class; suporte = $suporte; mensagens = @($numeros | Where-Object { $_ -gt 0x7fffffff }).Count; linhas = @($numeros | Where-Object { $_ -le 0x7fffffff }).Count }
})`;

async function principal() {
  const inicio = Date.now();
  const cru = await rodar(EXE, ['--irq']);
  console.log(`placas em ${Date.now() - inicio} ms:`, cru.trim());
  const { aparelhos, nucleos } = Irq.doColetor(cru);
  const lidos = JSON.parse(cru);
  assert.equal(aparelhos.length, lidos.aparelhos.length, 'o app aceita tudo o que o coletor mandou');
  const windows = JSON.parse(await rodar(POWERSHELL, ['-NoProfile', '-Command', NO_WINDOWS]) || '[]');
  console.log('pelo Windows:', JSON.stringify(windows));
  const deVideoOuRede = aparelhos.filter((a) => a.tipo !== 'som');
  assert.deepEqual(deVideoOuRede.map((a) => a.id.toUpperCase()).sort(), windows.map((w) => w.id.toUpperCase()).sort(), 'as mesmas placas do Gerenciador de Dispositivos');
  for (const w of windows) {
    const nosso = lidos.aparelhos.find((a) => a.id.toUpperCase() === w.id.toUpperCase());
    assert.equal(nosso.tipo, w.classe === 'Display' ? 'video' : 'rede');
    assert.equal(nosso.aceitaMensagem, Boolean((w.suporte || 0) & 6), w.id);
    if (w.mensagens) assert.equal(nosso.porMensagem, true, `${w.id} chama por mensagem`);
    else if (w.linhas) assert.equal(nosso.porMensagem, false, `${w.id} chama pela linha`);
  }
  console.log('núcleos para a placa:', nucleos, '; daria para oferecer:', JSON.stringify(Irq.sugestoes({ aparelhos, nucleos })));

  const relogio = JSON.parse(await rodar(EXE, ['--timer']));
  console.log('relógio:', relogio);
  assert.ok(relogio.pediu >= 1 && relogio.pediu < 4, 'quem pediu 1 ms acorda logo');
  // Um cochilo de 1 ms dura entre um e dois tiques, conforme a hora em que começa: um lado pode dar 2 e o outro 1,5 no mesmo relógio.
  assert.ok(relogio.naoPediu >= 1 && relogio.naoPediu < 40, 'quem não pediu nada também foi medido');
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
