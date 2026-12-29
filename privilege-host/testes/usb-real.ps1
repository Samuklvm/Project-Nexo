# O reinício de um aparelho só (UsbReset.cs), num Windows de verdade. A máquina do CI não tem USB: o código é o mesmo do
# serviço, compilado aqui e usado num aparelho que ninguém usa nela, o mouse da máquina virtual.
$ErrorActionPreference = 'Stop'
$usos = Join-Path ([IO.Path]::GetTempPath()) 'UsosDoTeste.cs'
'global using System; global using System.Collections.Generic; global using System.Linq; global using System.Threading;' | Set-Content $usos
Add-Type -Path $usos, 'sensor-host/UsbTravado.cs', 'privilege-host/UsbReset.cs' -CompilerOptions '/nullable:enable' -IgnoreWarnings
$interno = [Reflection.BindingFlags]'Static, NonPublic, Public'
$reset = [AppDomain]::CurrentDomain.GetAssemblies() | ForEach-Object { $_.GetType('Nexo.PrivilegeHost.UsbReset') } | Where-Object { $_ }
$um = $reset.GetMethod('Um', $interno)

$alvo = Get-PnpDevice -PresentOnly -Status OK | Where-Object { $_.Class -in 'Mouse', 'Keyboard' } | Select-Object -First 1
if (-not $alvo) { 'sem um aparelho para testar'; Get-PnpDevice -PresentOnly | Format-Table Class, FriendlyName; exit 0 }
"alvo: $($alvo.FriendlyName)"
$antes = Get-Date
if (-not $um.Invoke($null, @([string]$alvo.InstanceId))) { throw 'O Windows recusou o reinício do aparelho.' }
Start-Sleep -Seconds 3
$depois = Get-PnpDevice -InstanceId $alvo.InstanceId
if ($depois.Status -ne 'OK') { throw "O aparelho não voltou: $($depois.Status)" }
# 410: "Device ... was started", com o aparelho no texto.
$inicios = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Kernel-PnP/Configuration'; Id = 410; StartTime = $antes } -ErrorAction SilentlyContinue | Where-Object { $_.Message -like "*$($alvo.InstanceId)*" })
"reinícios anotados pelo Windows: $($inicios.Count)"
if (-not $inicios.Count) { throw 'O Windows não anotou o reinício.' }
if ($um.Invoke($null, @('USB\NAO_EXISTE\0'))) { throw 'Um aparelho que não existe não pode dar certo.' }
$todos = $reset.GetMethod('Todos', $interno).Invoke($null, @()).ToJsonString()
"todos: $todos"
if ($todos -ne '{"ok":true,"tentados":0,"voltaram":0}') { throw 'Sem USB travado, nada deveria ser tentado.' }
