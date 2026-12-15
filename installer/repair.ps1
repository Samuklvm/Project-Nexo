# Reparo pelo instalador (pedido do Samuel, 09/12/2026): rodar o instalador de novo com o Nexo já instalado conserta o
# app. Os arquivos do app o próprio instalador grava de novo; este script cuida do que mora fora da pasta do app:
# o coletor do serviço de sensores (Arquivos de Programas\Nexo Device Care\SensorService\host).
#
# Só age se o serviço NexoSensors existir (quem nunca ligou os sensores continua sem serviço). Confere arquivo por
# arquivo (SHA-256) contra a cópia que vem no instalador e, se algum faltar ou estiver diferente, para o serviço, grava
# a cópia de novo, atualiza a versão no Registro e liga o serviço. Se estiver tudo igual, só liga o serviço se ele
# estiver parado. O PawnIO (driver) não é mexido.
#
# Chamado elevado pelo instalador (installer.nsh). A origem precisa estar em Arquivos de Programas (pasta em que só
# administrador grava), senão qualquer programa poderia pôr um coletor dele no serviço que roda como sistema.
# Sai com 0 quando deu certo (ou não havia o que reparar), 2 com a origem fora de Arquivos de Programas e 1 em erro.

param(
  [string]$Source = ''
)

$ErrorActionPreference = 'Stop'
$serviceName = 'NexoSensors'

try {
  $service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
  if (-not $service) { exit 0 }

  $full = [IO.Path]::GetFullPath($Source).TrimEnd('\')
  $roots = @($env:ProgramW6432, $env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ } | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\') + '\' }
  if (-not ($roots | Where-Object { ($full + '\').StartsWith($_, [StringComparison]::OrdinalIgnoreCase) })) { exit 2 }
  if (-not (Test-Path -LiteralPath (Join-Path $full 'Nexo.SensorHost.exe') -PathType Leaf)) { [Console]::Error.WriteLine("repair: collector not found in $full"); exit 1 }

  $dest = Join-Path $env:ProgramFiles 'Nexo Device Care\SensorService\host'
  $same = Test-Path -LiteralPath $dest
  if ($same) {
    foreach ($file in Get-ChildItem -LiteralPath $full -Recurse -File) {
      $target = Join-Path $dest $file.FullName.Substring($full.Length + 1)
      if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { $same = $false; break }
      if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash) { $same = $false; break }
    }
  }

  if (-not $same) {
    # try/finally: se a cópia falhar no meio, o coletor volta a rodar com os arquivos de antes (nunca fica parado).
    try {
      if ($service.Status -ne 'Stopped') {
        Stop-Service -Name $serviceName -Force -ErrorAction SilentlyContinue
        try { $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(15)) } catch { }
      }
      # Espera o processo do coletor sair de verdade: sem isso os arquivos ficam travados e a cópia falha.
      $hostExe = Join-Path $dest 'Nexo.SensorHost.exe'
      for ($i = 0; $i -lt 30; $i++) {
        $left = @(Get-Process -Name 'Nexo.SensorHost' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $hostExe })
        if (-not $left.Count) { break }
        if ($i -eq 20) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Milliseconds 250
      }
      New-Item -ItemType Directory -Force -Path $dest | Out-Null
      Copy-Item -Path (Join-Path $full '*') -Destination $dest -Recurse -Force
      $version = (& $hostExe --version) | Select-Object -First 1
      $regKey = 'HKLM:\SOFTWARE\NexoDeviceCare\SensorService'
      # Só cria se faltar: numa chave que já existe, o New-Item -Force a recria vazia e apagaria o PawnIOByNexo.
      if (-not (Test-Path -LiteralPath $regKey)) { New-Item -Path $regKey -Force | Out-Null }
      New-ItemProperty -LiteralPath $regKey -Name 'Version' -PropertyType String -Value ([string]$version) -Force | Out-Null
    } finally {
      if ((Get-Service -Name $serviceName -ErrorAction SilentlyContinue).Status -ne 'Running') { Start-Service -Name $serviceName -ErrorAction SilentlyContinue }
    }
  }

  if ((Get-Service -Name $serviceName).Status -ne 'Running') { Start-Service -Name $serviceName }
  exit 0
} catch {
  [Console]::Error.WriteLine("repair: $($_.Exception.Message)")
  exit 1
}
