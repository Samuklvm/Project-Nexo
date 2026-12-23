# Mede a memória do Nexo num Windows de verdade: aberto, minimizado e de volta. Conta o app inteiro (as telas, o vídeo,
# os coletores e o que mais ele abrir) de dois jeitos:
#   so dele: memória privada na RAM, a que o Gerenciador de Tarefas mostra;
#   bruta:   a soma que o próprio Nexo mostra, em que as partes do Chromium divididas entre os processos contam várias vezes.
# Uso: pwsh scripts/medir-memoria.ps1 -Exe "release\win-unpacked\Nexo Device Care.exe" -Nome "esta versão"
param([Parameter(Mandatory)] [string] $Exe, [string] $Nome = 'Nexo')
$ErrorActionPreference = 'Stop'
Add-Type -Name Janela -Namespace Nexo -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int modo);'

function Get-Principal {
  Get-Process -Name 'Nexo Device Care' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
}

function Write-Memoria([int] $Raiz, [string] $Quando) {
  $todos = Get-CimInstance Win32_Process
  $ids = [System.Collections.Generic.HashSet[int]]::new()
  [void] $ids.Add($Raiz)
  do {
    $antes = $ids.Count
    foreach ($p in $todos) { if ($ids.Contains([int] $p.ParentProcessId)) { [void] $ids.Add([int] $p.ProcessId) } }
  } while ($ids.Count -gt $antes)
  $partes = Get-CimInstance Win32_PerfRawData_PerfProc_Process | Where-Object { $ids.Contains([int] $_.IDProcess) }
  $dele = [math]::Round(($partes | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB)
  $bruta = [math]::Round(($partes | Measure-Object WorkingSet -Sum).Sum / 1MB)
  $lista = ($partes | Sort-Object WorkingSetPrivate -Descending | ForEach-Object {
    $id = [int] $_.IDProcess
    $linha = ($todos | Where-Object ProcessId -EQ $id | Select-Object -First 1).CommandLine
    $tipo = if ($linha -match '--type=([\w-]+)') { $Matches[1] } elseif ($id -eq $Raiz) { 'principal' } else { $_.Name }
    '{0} {1}' -f $tipo, [math]::Round($_.WorkingSetPrivate / 1MB)
  }) -join ', '
  Write-Host ('{0} | {1}: so dele {2} MB, bruta {3} MB ({4})' -f $Nome, $Quando, $dele, $bruta, $lista)
}

Start-Process -FilePath $Exe
try {
  $prazo = (Get-Date).AddSeconds(90)
  while (-not ($app = Get-Principal) -and (Get-Date) -lt $prazo) { Start-Sleep -Seconds 2 }
  if (-not $app) { throw 'O Nexo não abriu nenhuma janela em 90 s.' }
  Start-Sleep -Seconds 60
  $app = Get-Principal
  $janela = $app.MainWindowHandle
  Write-Memoria $app.Id 'aberto'
  [void] [Nexo.Janela]::ShowWindow($janela, 6) # minimiza
  Start-Sleep -Seconds 25
  Write-Memoria $app.Id 'minimizado'
  [void] [Nexo.Janela]::ShowWindow($janela, 9) # volta
  Start-Sleep -Seconds 15
  Write-Memoria $app.Id 'de volta'
} finally {
  Get-Process -Name 'Nexo Device Care' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 3
}
