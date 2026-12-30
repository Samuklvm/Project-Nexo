# Confere, com o próprio Windows, os programas que voltaram assinados (0.11.21, fatia 21.6): assinatura válida, de quem se
# espera e, na release, com carimbo de tempo (sem ele a assinatura venceria junto com o certificado).
#   ./scripts/conferir-assinatura.ps1 -Pasta assinar/1-assinado -Quem 'SignPath Foundation' -Carimbo
param([Parameter(Mandatory)][string[]]$Pasta, [Parameter(Mandatory)][string]$Quem, [switch]$Carimbo)
$ErrorActionPreference = 'Stop'
$arquivos = @(Get-ChildItem $Pasta -File)
if (-not $arquivos.Count) { throw "Nada para conferir em $Pasta." }
foreach ($arquivo in $arquivos) {
  $a = Get-AuthenticodeSignature -LiteralPath $arquivo.FullName
  if ($a.Status -ne 'Valid') { throw "$($arquivo.Name): assinatura $($a.Status). $($a.StatusMessage)" }
  $dono = $a.SignerCertificate.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
  if ($dono -ne $Quem) { throw "$($arquivo.Name): assinado por $dono, não por $Quem." }
  if ($Carimbo -and -not $a.TimeStamperCertificate) { throw "$($arquivo.Name): sem carimbo de tempo." }
  "$($arquivo.Name): assinado por $dono."
}
