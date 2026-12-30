# Faz o papel da SignPath na prova do CI (0.11.21, fatia 21.6): assina uma etapa com um certificado criado na hora, que só
# esta máquina aceita. Nunca é usado numa release.
#   ./scripts/assinar-teste.ps1 -Etapa 1
param([Parameter(Mandatory)][ValidateSet('1', '2', '3')][string]$Etapa)
$ErrorActionPreference = 'Stop'
$nome = 'CN=Nexo Teste'
$cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $nome -and $_.HasPrivateKey } | Select-Object -First 1
if (-not $cert) {
  $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $nome -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddDays(2)
  $cer = Join-Path $env:RUNNER_TEMP 'nexo-teste.cer'
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
}
$volta = "assinar/$Etapa-assinado"
Copy-Item "assinar/$Etapa" $volta -Recurse
Get-ChildItem $volta -File | ForEach-Object { Set-AuthenticodeSignature -FilePath $_.FullName -Certificate $cert -HashAlgorithm SHA256 } | Format-Table Status, Path
