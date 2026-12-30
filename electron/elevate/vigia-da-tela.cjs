/*
 * O driver de vídeo novo deixou a tela preta? (v0.11.21, item 61). Pedaços do script que instala o driver, já como administrador
 * (electron/elevate/drivers-e-restauracao.cjs), só quando o cartão é de uma placa de vídeo e o driver de antes foi guardado:
 *  - antes: conta as telas ligadas e as placas que funcionam;
 *  - depois: olha por 45 s. Se a tela sumiu, se uma placa parou de funcionar ou se o Windows precisou religar o driver três
 *    vezes, reinicia as placas; se 15 s depois segue ruim, põe de volta o driver guardado, sem perguntar: com a tela preta não
 *    dá para clicar em nada. A cópia usada é a da pasta que só o administrador mexe.
 * Quando o driver pede para reiniciar o PC, não dá para julgar na hora: quem confere é electron/drivers/depois.cjs.
 */
'use strict';
const { COMPILAR, forcar } = require('../driver-backup.cjs');

const VERSOES = String.raw`((Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Sort-Object PNPDeviceID).DriverVersion -join ';')`;
// Códigos que não são defeito: funcionando, precisa reiniciar, desligado pela pessoa, ausente.
const antes = () => String.raw`
  $telas = -1; $placas = @(); $versoes = ${VERSOES}
  try {
    $placas = @(Get-PnpDevice -Class Display -PresentOnly -ErrorAction SilentlyContinue | Where-Object { [int]$_.Problem -eq 0 } | ForEach-Object InstanceId)
${COMPILAR}
    $telas = [Nexo.Volta]::Telas()
  } catch {}
  $mal = {
    if ($telas -gt 0 -and [Nexo.Volta]::Telas() -eq 0) { return $true }
    if (@($placas | Where-Object { $d = Get-PnpDevice -InstanceId $_ -ErrorAction SilentlyContinue; $d -and @(0, 14, 22, 24, 45) -notcontains [int]$d.Problem }).Count) { return $true }
    @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 4101; StartTime = $fim } -ErrorAction SilentlyContinue).Count -ge 3
  }`;

/** `passo`: de quanto em quanto tempo olhar, em ms (o teste num Windows de verdade não espera 45 s por caso). */
const depois = ({ passo = 3000 } = {}) => String.raw`
  $fim = Get-Date
  $r.trocou = ${VERSOES} -ne $versoes
  if ($r.ok -and $r.code -ne 3010 -and $placas.Count) {
    $ruins = 0
    for ($i = 0; $i -lt 15 -or ($ruins -and $i -lt 40); $i++) {
      Start-Sleep -Milliseconds ${Number(passo)}
      if (-not (& $mal)) { $ruins = 0; continue }
      $ruins++
      if ($ruins -eq 5) { foreach ($d in $placas) { $null = & pnputil.exe /restart-device $d } }
      if ($ruins -lt 10) { continue }
      $r.apagou = $true
${forcar("(Join-Path $work 'antes')")}
      $r.voltou = $r.ok; $r.ok = $false
      break
    }
  }`;

module.exports = { antes, depois, VERSOES };
