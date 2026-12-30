# Prova o instalador assinado num Windows de verdade (0.11.21, fatia 21.6). Só para o CI: instala, confere a assinatura do
# que ficou no PC, abre o Nexo e lê o PC, desinstala, e abre o instalador visual.
param([Parameter(Mandatory)][string]$Quem)
$ErrorActionPreference = 'Stop'
$conferir = Join-Path $PSScriptRoot 'conferir-assinatura.ps1'
$setup = (Get-ChildItem release -Filter 'Nexo-Setup-*.exe' | Select-Object -First 1).FullName
$visual = (Get-ChildItem installer-launcher/dist -Filter 'Nexo-Instalador-*.exe' | Select-Object -First 1).FullName
& $conferir -Pasta $setup, $visual -Quem $Quem

$p = Start-Process -FilePath $setup -ArgumentList '/S' -PassThru
if (-not $p.WaitForExit(180000)) { $p.Kill(); throw 'A instalação travou (mais de 3 min).' }
if ($p.ExitCode -ne 0) { throw "A instalação saiu com $($p.ExitCode)." }
$dir = Join-Path $env:ProgramFiles 'Nexo Device Care\App'
$desinstalador = (Get-ChildItem $dir -Filter 'Uninstall*.exe' | Select-Object -First 1).FullName
$servico = Join-Path $env:ProgramFiles 'Nexo Device Care\Broker\Nexo.PrivilegeHost.exe'
& $conferir -Quem $Quem -Pasta (Join-Path $dir 'Nexo Device Care.exe'), $desinstalador, $servico, (Join-Path $dir 'resources\sensor-host\Nexo.SensorHost.exe'), (Join-Path $dir 'resources\shm\nexo_shm.node')

# Aberto a partir da pasta instalada: a assinatura não pode ter mexido nas travas do Electron nem no app.asar.
Start-Process -FilePath (Join-Path $dir 'Nexo Device Care.exe') -ArgumentList '--remote-debugging-port=9333'
$env:NODE_PATH = "$env:RUNNER_TEMP\pw\node_modules"
node scripts/conferir-leituras.cjs
$leu = $LASTEXITCODE -eq 0
Get-Process -Name 'Nexo Device Care' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
if (-not $leu) { throw 'O Nexo assinado não abriu ou não leu o PC.' }

$p = Start-Process -FilePath $desinstalador -ArgumentList '/S' -PassThru
if (-not $p.WaitForExit(180000)) { $p.Kill(); throw 'A desinstalação travou (mais de 3 min).' }
$prazo = (Get-Date).AddMinutes(2)
while ((Test-Path (Join-Path $dir 'Nexo Device Care.exe')) -and (Get-Date) -lt $prazo) { Start-Sleep -Seconds 2 }
if (Test-Path (Join-Path $dir 'Nexo Device Care.exe')) { throw 'O desinstalador assinado não tirou o Nexo.' }

# O instalador visual se abre numa pasta temporária: o programa de lá também tem de estar assinado.
$p = Start-Process -FilePath $visual -PassThru
$prazo = (Get-Date).AddSeconds(90); $dentro = $null
while (-not $dentro -and (Get-Date) -lt $prazo) {
  Start-Sleep -Seconds 1
  $dentro = Get-Process -Name 'Nexo Instalador' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 -ExpandProperty Path
}
if (-not $dentro) { throw 'O instalador visual não abriu.' }
$levado = Join-Path (Split-Path $dentro) 'resources\payload\Nexo-Setup.exe'
& $conferir -Pasta $dentro, $levado -Quem $Quem
if ((Get-FileHash $levado).Hash -ne (Get-FileHash $setup).Hash) { throw 'O instalador visual leva outro instalador.' }
Get-Process -Name 'Nexo Instalador' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
'Instalador assinado conferido: instala, abre, lê o PC, sai, e o visual leva o mesmo instalador.'
