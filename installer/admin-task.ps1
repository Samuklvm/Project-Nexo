# Tarefas do Agendador que abrem o Nexo como administrador SEM a tela do UAC (decisão do Samuel, 09/12/2026).
#
# Por que é seguro: só existe com o Nexo instalado em Arquivos de Programas, pasta em que só administrador grava. A
# tarefa roda um caminho fixo, com argumentos fixos; quem não é admin pode pedir para ela rodar (schtasks /Run), mas não
# pode trocar o programa nem os argumentos. Com a instalação por usuário (pasta gravável), qualquer programa poderia
# trocar o Nexo.exe e virar administrador: por isso o script se recusa fora de Arquivos de Programas.
#
# Duas tarefas por pessoa (o nome leva o SID da conta, para cada conta do PC ter as suas):
#   \NexoDeviceCare\Abrir-<SID>    abre o Nexo como admin (com a janela)
#   \NexoDeviceCare\Bandeja-<SID>  abre o Nexo como admin escondido na bandeja (início com o Windows)
# O início com o Windows continua sendo a entrada NexoDeviceCare em HKCU\...\Run (a pessoa liga e desliga em Ajustes
# sem precisar de admin): ela abre o Nexo sem admin, que só dispara a tarefa da bandeja e fecha.
#
# Chamado elevado pelo instalador (installer.nsh) e pelo próprio Nexo quando já é admin e a tarefa da conta falta.
# Sai com 0 quando deu certo, 2 fora de Arquivos de Programas e 1 em qualquer outro erro.

param(
  [ValidateSet('register', 'remove', 'remove-all')][string]$Action = 'register',
  [string]$Exe = ''
)

$ErrorActionPreference = 'Stop'
$folder = '\NexoDeviceCare\'

try {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $sid = $identity.User.Value

  if ($Action -eq 'remove-all') {
    Get-ScheduledTask -TaskPath $folder -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
    $service = New-Object -ComObject Schedule.Service
    $service.Connect()
    try { $service.GetFolder('\').DeleteFolder('NexoDeviceCare', 0) } catch { }
    exit 0
  }
  if ($Action -eq 'remove') {
    Get-ScheduledTask -TaskPath $folder -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like "*-$sid" } | Unregister-ScheduledTask -Confirm:$false
    exit 0
  }

  # Só em Arquivos de Programas (o 64 bits e o de 32, caso o Windows aponte para lá).
  $full = [IO.Path]::GetFullPath($Exe)
  if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { [Console]::Error.WriteLine("admin-task: arquivo inexistente: $full"); exit 1 }
  $roots = @($env:ProgramW6432, $env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ } | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\') + '\' }
  if (-not ($roots | Where-Object { $full.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) })) { exit 2 }

  $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Highest
  # Sem prazo (o padrão de 72 h fecharia o Nexo), na bateria também, prioridade normal (o padrão 7 deixaria o Nexo e o
  # que ele mede abaixo do normal) e várias aberturas ao mesmo tempo (cada clique é um pedido novo).
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances Parallel -Priority 4
  $dir = Split-Path -Parent $full
  $tasks = @(
    @{ Name = "Abrir-$sid"; Args = '--admin-relaunch' },
    @{ Name = "Bandeja-$sid"; Args = '--hidden --admin-relaunch' }
  )
  foreach ($task in $tasks) {
    $taskAction = New-ScheduledTaskAction -Execute $full -Argument $task.Args -WorkingDirectory $dir
    Register-ScheduledTask -TaskPath $folder -TaskName $task.Name -Action $taskAction -Principal $principal -Settings $settings -Description 'Abre o Nexo Device Care como administrador, sem a tela do UAC. Criada pelo instalador do Nexo; sai junto com ele.' -Force | Out-Null
  }
  exit 0
} catch {
  # O motivo vai para a saída de erro (o instalador roda escondido; o teste do instalador mostra).
  [Console]::Error.WriteLine("admin-task: $($_.Exception.Message)")
  exit 1
}
