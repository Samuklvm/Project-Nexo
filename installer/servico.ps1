# O serviço de ajustes do Nexo (NexoBroker, v0.11.18): com ele, a tela do Nexo pode rodar sem administrador e pedir só
# os poucos ajustes que o serviço conhece (privilege-host/).
#
#   -Action install   copia o serviço para Arquivos de Programas\Nexo Device Care\Broker, grava qual é o Nexo instalado e
#                     liga o serviço. Roda em toda instalação, atualização e reparo; nada muda se já estiver em dia.
#   -Action remove    para e apaga o serviço, a pasta dele, as cópias de chaves e o que ele guardou no Registro.
#
# O serviço mora fora da pasta do app (App): rodando de dentro dela, travaria a atualização. Origem e Nexo precisam estar
# em Arquivos de Programas, onde só administrador grava; senão qualquer programa poderia trocar um dos dois.
#
# Chamado elevado pelo instalador (installer.nsh). Sai com 0 quando deu certo, 2 fora de Arquivos de Programas e 1 em
# qualquer outro erro. Nenhuma falha trava a instalação: sem o serviço, o Nexo pede a permissão do Windows como antes.

param(
  [ValidateSet('install', 'remove')][string]$Action = 'install',
  [string]$Source = '',
  [string]$App = ''
)

$ErrorActionPreference = 'Stop'
$name = 'NexoBroker'
$file = 'Nexo.PrivilegeHost.exe'
$base = Join-Path $env:ProgramFiles 'Nexo Device Care'
$dest = Join-Path $base 'Broker'
$exe = Join-Path $dest $file
$root = 'HKLM:\SOFTWARE\NexoDeviceCare'
$key = "$root\Broker"

function Test-Protected([string]$path) {
  $full = [IO.Path]::GetFullPath($path)
  $roots = @($env:ProgramW6432, $env:ProgramFiles) | Where-Object { $_ } | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\') + '\' }
  return [bool]($roots | Where-Object { $full.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) })
}

# Para e espera o processo sair de verdade: sem isso o arquivo fica travado e a cópia falha.
function Stop-Broker {
  $service = Get-Service -Name $name -ErrorAction SilentlyContinue
  if ($service -and $service.Status -ne 'Stopped') {
    Stop-Service -Name $name -Force -ErrorAction SilentlyContinue
    try { $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(15)) } catch { }
  }
  for ($i = 0; $i -lt 40; $i++) {
    $left = @(Get-Process -Name 'Nexo.PrivilegeHost' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
    if (-not $left.Count) { break }
    if ($i -eq 30) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 250
  }
}

# A chave privada só o SYSTEM lê, e o Windows não apaga uma chave que quem pede não pode abrir: antes, libera.
function Unlock-Secret {
  try {
    $rights = [Security.AccessControl.RegistryRights]'ReadPermissions, ChangePermissions'
    $secret = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SOFTWARE\NexoDeviceCare\Broker\Segredo', [Microsoft.Win32.RegistryKeyPermissionCheck]::ReadWriteSubTree, $rights)
    if (-not $secret) { return }
    $rules = $secret.GetAccessControl([Security.AccessControl.AccessControlSections]::Access)
    $admins = New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-544'
    $rules.SetAccessRule((New-Object Security.AccessControl.RegistryAccessRule $admins, 'FullControl', 'Allow'))
    $secret.SetAccessControl($rules)
    $secret.Close()
  } catch { [Console]::Error.WriteLine("servico: $($_.Exception.Message)") }
}

try {
  if ($Action -eq 'remove') {
    Stop-Broker
    if (Get-Service -Name $name -ErrorAction SilentlyContinue) { & "$env:SystemRoot\System32\sc.exe" delete $name | Out-Null }
    foreach ($dir in @($dest, (Join-Path $base 'Copias'))) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
    if ((Test-Path -LiteralPath $base) -and -not (Get-ChildItem -LiteralPath $base -Force)) { Remove-Item -LiteralPath $base -Force -ErrorAction SilentlyContinue }
    Unlock-Secret
    # Só a parte do serviço: a chave ao lado é do serviço de sensores.
    Remove-Item -LiteralPath $key -Recurse -Force -ErrorAction SilentlyContinue
    if ((Test-Path -LiteralPath $root) -and -not (Get-ChildItem -LiteralPath $root)) { Remove-Item -LiteralPath $root -Force -ErrorAction SilentlyContinue }
    exit 0
  }

  $from = Join-Path ([IO.Path]::GetFullPath($Source)) $file
  $appExe = [IO.Path]::GetFullPath($App)
  foreach ($path in @($from, $appExe)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { [Console]::Error.WriteLine("servico: arquivo inexistente: $path"); exit 1 }
    if (-not (Test-Protected $path)) { exit 2 }
  }

  # try/finally: se a cópia falhar no meio, o serviço volta a rodar com o arquivo de antes (nunca fica parado).
  try {
    $same = (Test-Path -LiteralPath $exe -PathType Leaf) -and ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $from -Algorithm SHA256).Hash)
    # Sempre para: o serviço lê o caminho do Nexo só quando começa.
    Stop-Broker
    if (-not $same) {
      New-Item -ItemType Directory -Force -Path $dest | Out-Null
      Copy-Item -LiteralPath $from -Destination $exe -Force
    }
    # Só cria se faltar: numa chave que já existe, o New-Item -Force a recria vazia e apagaria a identidade do serviço.
    if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
    New-ItemProperty -LiteralPath $key -Name 'App' -PropertyType String -Value $appExe -Force | Out-Null
    if (-not (Get-Service -Name $name -ErrorAction SilentlyContinue)) {
      New-Service -Name $name -BinaryPathName ('"' + $exe + '" --service') -DisplayName 'Nexo Device Care: ajustes' -Description 'Faz os ajustes do Windows que o Nexo Device Care pede, de uma lista fechada, para a tela dele não precisar de administrador. Só atende o Nexo instalado neste PC.' -StartupType Automatic | Out-Null
      & "$env:SystemRoot\System32\sc.exe" failure $name reset= 86400 actions= restart/5000/restart/30000/restart/60000 | Out-Null
    }
  } finally {
    if (Get-Service -Name $name -ErrorAction SilentlyContinue) { Start-Service -Name $name -ErrorAction SilentlyContinue }
  }
  if ((Get-Service -Name $name).Status -ne 'Running') { [Console]::Error.WriteLine('servico: o serviço não começou'); exit 1 }
  exit 0
} catch {
  [Console]::Error.WriteLine("servico: $($_.Exception.Message)")
  exit 1
}
