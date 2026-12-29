/*
 * Consertos · o aparelho USB que o Windows parou com o código 43 (0.11.21, A8). Só a pedido, e só no Windows: no Linux, o
 * kernel já tenta de novo sozinho. Reinicia só o aparelho travado; teclado, mouse, disco e quem tem outro aparelho atrás
 * nunca entram (a lista é de sensor-host/UsbTravado.cs, lida outra vez por quem reinicia).
 *
 * createUsb({ coletor, elevate }) → {
 *   ler()        → [{ nome, pode }], ou null quando não deu para ler
 *   reiniciar()  → { ok, motivo?: 'recusou' | 'continua' | 'parte' | 'falhou' }
 * }
 */
'use strict';

const PRAZO_MS = 120000;

/** O mesmo do serviço, com a permissão do Windows: quem não tem o serviço de ajustes chega aqui. */
const reiniciarUsbBody = () => String.raw`
$r = @{ ok = $false; tentados = 0; voltaram = 0 }
try {
  $nunca = 'Keyboard', 'Mouse', 'HIDClass', 'DiskDrive', 'SCSIAdapter', 'CDROM', 'WPD', 'VolumeSnapshot'
  $servicos = 'USBSTOR', 'UASPStor', 'HidUsb'
  $travados = @(Get-CimInstance Win32_PnPEntity -Filter "ConfigManagerErrorCode = 43" | Where-Object {
    $_.PNPDeviceID -like 'USB\*' -and $_.PNPClass -notin $nunca -and $_.Service -notin $servicos -and
    -not (Get-PnpDeviceProperty -InstanceId $_.PNPDeviceID -KeyName 'DEVPKEY_Device_Children' -ErrorAction SilentlyContinue).Data
  } | ForEach-Object { $_.PNPDeviceID })
  $r.tentados = $travados.Count
  if ($travados.Count) {
    foreach ($id in $travados) { $null = & "$env:SystemRoot\System32\pnputil.exe" /restart-device $id }
    Start-Sleep -Seconds 3
    $ainda = @(Get-CimInstance Win32_PnPEntity -Filter "ConfigManagerErrorCode = 43" | ForEach-Object { $_.PNPDeviceID })
    $r.voltaram = @($travados | Where-Object { $_ -notin $ainda }).Count
  }
  $r.ok = $true
} catch { }
$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`;

function createUsb({ coletor, elevate }) {
  return {
    async ler() { try { return JSON.parse(await coletor(['--usb-stuck'])); } catch { return null; } },
    async reiniciar() {
      const { declined, result } = await elevate('usb-reset', {}, { timeout: PRAZO_MS });
      if (declined) return { ok: false, motivo: 'recusou' };
      if (result?.ok !== true) return { ok: false, motivo: 'falhou' };
      if (result.voltaram >= result.tentados) return { ok: true }; // nenhum tentado: já tinha voltado sozinho
      return { ok: false, motivo: result.voltaram ? 'parte' : 'continua' };
    }
  };
}

module.exports = { createUsb, reiniciarUsbBody };
