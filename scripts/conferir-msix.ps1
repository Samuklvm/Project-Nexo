# Prova o pacote da Microsoft Store num Windows de verdade (0.11.21, fatia 21.6). Só para o CI: assina com um certificado
# criado na hora, instala, abre o Nexo pelo pacote, confere as leituras e desinstala. A Store assina com o certificado
# dela; este só existe nesta máquina.
#   ./scripts/conferir-msix.ps1 -Pacote release\Nexo-0.11.21.appx -Editor 'CN=Nexo Teste' -Identidade 'NexoTeste.NexoDeviceCare'
param([Parameter(Mandatory)][string]$Pacote, [Parameter(Mandatory)][string]$Editor, [Parameter(Mandatory)][string]$Identidade)
$ErrorActionPreference = 'Stop'
$Pacote = (Resolve-Path $Pacote).Path
$sensor = 'Nexo.SensorHost'

function Instalado { Get-AppxPackage -Name $Identidade }
function Recusado([string]$arquivo, [string]$porque) {
  try { Add-AppxPackage -Path $arquivo -ErrorAction Stop } catch { "Recusado, como devia ($porque): $($_.Exception.HResult.ToString('x8'))"; return }
  throw "O Windows instalou um pacote que não devia ($porque)."
}

# 1. Sem assinatura não entra.
Recusado $Pacote 'sem assinatura'

# 2. Assinado e confiado só nesta máquina: entra.
$cert = New-SelfSignedCertificate -Type Custom -Subject $Editor -KeyUsage DigitalSignature -FriendlyName 'Nexo CI' -CertStoreLocation 'Cert:\CurrentUser\My' `
  -NotAfter (Get-Date).AddDays(2) -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
$cer = Join-Path $env:RUNNER_TEMP 'nexo-ci.cer'
Export-Certificate -Cert $cert -FilePath $cer | Out-Null
Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\signtool.exe" | Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1
if (-not $signtool) { throw 'Sem signtool nesta máquina.' }
& $signtool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint $Pacote
if ($LASTEXITCODE -ne 0) { throw 'O signtool recusou o pacote.' }

# 3. Um byte trocado depois da assinatura: não entra.
$mexido = Join-Path $env:RUNNER_TEMP 'mexido.appx'
Copy-Item $Pacote $mexido
$fluxo = [IO.File]::Open($mexido, 'Open', 'ReadWrite')
try { $fluxo.Position = 5MB; $b = $fluxo.ReadByte(); $fluxo.Position = 5MB; $fluxo.WriteByte($b -bxor 0xFF) } finally { $fluxo.Dispose() }
Recusado $mexido 'mexido depois de assinado'

Add-AppxPackage -Path $Pacote
$app = Instalado
if (-not $app) { throw 'O pacote não ficou instalado.' }
"Instalado: $($app.PackageFullName)"

# 4. Abre pelo pacote (como o menu Iniciar faz), com a porta que deixa olhar a tela.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IApplicationActivationManager { int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string id, [MarshalAs(UnmanagedType.LPWStr)] string args, int options, out uint pid); }
[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] class ApplicationActivationManager { }
public static class Abrir { public static uint App(string id, string args) { uint pid; Marshal.ThrowExceptionForHR(((IApplicationActivationManager)new ApplicationActivationManager()).ActivateApplication(id, args, 0, out pid)); return pid; } }
'@
$chave = 'HKCU:\Software\NexoDeviceCare\Privacy'
Remove-Item -LiteralPath $chave -Recurse -Force -ErrorAction SilentlyContinue
$dados = Join-Path $env:APPDATA 'nexo-device-care\nexo-settings.json'
Remove-Item -LiteralPath $dados -Force -ErrorAction SilentlyContinue
try {
  $processo = [Abrir]::App("$($app.PackageFamilyName)!NexoDeviceCare", '--remote-debugging-port=9333')
  "Processo $processo"
  $env:NODE_PATH = "$env:RUNNER_TEMP\pw\node_modules"
  $env:NEXO_CONFERIR_LOJA = '1'
  node scripts/conferir-leituras.cjs
  if ($LASTEXITCODE -ne 0) { throw 'As leituras ou as telas do Nexo falharam no pacote (detalhe acima).' }

  # 5. O que o Nexo grava aparece fora do pacote: sem isso, nenhum ajuste dele valeria para o Windows.
  $valor = (Get-ItemProperty -LiteralPath $chave -ErrorAction SilentlyContinue).DeveloperTelemetryOptIn
  if ($null -eq $valor) { throw 'O que o Nexo gravou no Registro ficou preso dentro do pacote.' }
  if (-not (Test-Path -LiteralPath $dados)) { throw 'O que o Nexo gravou em AppData ficou preso dentro do pacote.' }
  "Registro (DeveloperTelemetryOptIn = $valor) e AppData visíveis fora do pacote."

  # 6. Nada de administrador: nem serviço, nem tarefa do Agendador, nem início com o Windows ligado por conta própria.
  if (Get-Service -Name 'NexoBroker', 'NexoSensors' -ErrorAction SilentlyContinue) { throw 'A versão da Store criou um serviço.' }
  if (Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object TaskName -like '*Nexo*') { throw 'A versão da Store criou uma tarefa do Agendador.' }
  if ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).NexoDeviceCare) { throw 'A versão da Store entrou na inicialização sozinha.' }
} finally {
  Get-ChildItem (Join-Path $env:APPDATA 'nexo-device-care\logs') -Filter '*.log' -ErrorAction SilentlyContinue | ForEach-Object { "--- $($_.Name)"; Get-Content $_.FullName -Tail 40 }
  Get-Process -Name 'Nexo Device Care', $sensor -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

# 7. Sai inteiro.
Remove-AppxPackage -Package $app.PackageFullName
if (Instalado) { throw 'O pacote continuou instalado.' }
'Pacote da Store conferido: instala, abre, lê o PC, grava no lugar certo e sai.'
