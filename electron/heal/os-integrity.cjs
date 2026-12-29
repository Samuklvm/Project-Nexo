/*
 * Consertos · os arquivos do próprio Windows (0.11.21, A8 e item 48 do roteiro). Sempre a pedido da pessoa, com uma
 * permissão do Windows só para tudo:
 *   1. confere o depósito de componentes: a marca que o Windows já deixou e, sem marca, a verificação completa;
 *   2. com defeito, baixa as peças certas da Microsoft (RestoreHealth);
 *   3. confere e troca os arquivos do sistema (sfc /scannow);
 *   4. com menos de 15% de espaço livre, joga fora as versões antigas dos componentes. Nunca com /ResetBase, que
 *      impediria desinstalar uma atualização.
 * O estado vem do objeto que o Windows devolve (Healthy, Repairable, NonRepairable) e do CBS.log, que é sempre em
 * inglês: nada depende do idioma. Do CBS.log só sai a quantidade de arquivos, contada a partir de onde ele estava antes
 * do sfc (se o Windows começou um arquivo novo no meio, ele é menor que o de antes: aí vale do começo).
 *
 * integridadeBody({ modo })             → o texto que roda com permissão. modo: 'reparar' | 'espaco' (só o passo 4)
 * ler(resposta do elevate)              → { resultado, reiniciar, sobraram, reparados, limpou, codigo }
 * createIntegridade({ elevate, now })   → { consertar(modo), estado() }
 */
'use strict';

const MODOS = ['reparar', 'espaco'];
const PASSOS = ['conferindo', 'verificando', 'baixando', 'arquivos', 'limpando'];
const POUCO_ESPACO = 0.15;

function integridadeBody({ modo } = {}) {
  if (!MODOS.includes(modo)) throw new Error('modo-desconhecido');
  return String.raw`
$ProgressPreference = 'SilentlyContinue'
$r = @{ ok = $false; antes = ''; depois = ''; erro = ''; sfc = $null; conferiu = $false; reparados = 0; sobraram = 0; reiniciar = $false; limpou = $false; pendente = $false }
function Passo($nome) { try { [IO.File]::WriteAllText("$NexoOut.passo", $nome) } catch { } }
function Codigo($erro) { '0x{0:x8}' -f [int]$erro.Exception.HResult }
function Rodar($programa, $argumentos) { (Start-Process -FilePath (Join-Path $env:SystemRoot "System32\$programa") -ArgumentList $argumentos -Wait -PassThru -WindowStyle Hidden).ExitCode }
$cbs = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing'
if (Test-Path "$cbs\RebootPending") {
  $r.pendente = $true
} else {
  try {
    if ('${modo}' -eq 'reparar') {
      Passo 'conferindo'
      $saude = [string](Repair-WindowsImage -Online -CheckHealth).ImageHealthState
      if ($saude -eq 'Healthy') { Passo 'verificando'; $saude = [string](Repair-WindowsImage -Online -ScanHealth).ImageHealthState }
      $r.antes = $saude; $r.depois = $saude
      if ($saude -ne 'Healthy') {
        Passo 'baixando'
        try {
          $feito = Repair-WindowsImage -Online -RestoreHealth -NoRestart
          $r.depois = [string]$feito.ImageHealthState
          if ($feito.RestartNeeded) { $r.reiniciar = $true }
        } catch { $r.erro = Codigo $_ }
      }
      Passo 'arquivos'
      $log = Join-Path $env:SystemRoot 'Logs\CBS\CBS.log'
      $inicio = if (Test-Path -LiteralPath $log) { (Get-Item -LiteralPath $log).Length } else { 0 }
      $r.sfc = Rodar 'sfc.exe' '/scannow'
      try {
        $arquivo = [IO.File]::Open($log, 'Open', 'Read', 'ReadWrite, Delete')
        if ($arquivo.Length -ge $inicio) { [void]$arquivo.Seek($inicio, 'Begin') }
        $leitor = New-Object IO.StreamReader($arquivo)
        $sobra = New-Object 'Collections.Generic.HashSet[string]'; $trocou = New-Object 'Collections.Generic.HashSet[string]'
        while ($null -ne ($linha = $leitor.ReadLine())) {
          if (-not $linha.Contains('[SR]')) { continue }
          if ($linha.Contains('[SR] Verify complete')) { $r.conferiu = $true }
          elseif ($linha -match '\[SR\] Cannot repair member file (.+)$') { [void]$sobra.Add($Matches[1]) }
          elseif ($linha -match '\[SR\] Repair(?:ing corrupted|ed) file (.+)$') { [void]$trocou.Add($Matches[1]) }
        }
        $leitor.Dispose()
        $r.sobraram = $sobra.Count; $r.reparados = $trocou.Count
      } catch { }
    }
    $disco = New-Object IO.DriveInfo($env:SystemDrive)
    if (('${modo}' -eq 'espaco') -or ($disco.AvailableFreeSpace / $disco.TotalSize -lt ${POUCO_ESPACO})) {
      Passo 'limpando'
      $codigo = Rodar 'Dism.exe' '/Online', '/Cleanup-Image', '/StartComponentCleanup', '/NoRestart', '/Quiet'
      $r.limpou = ($codigo -eq 0) -or ($codigo -eq 3010)
      if ($codigo -eq 3010) { $r.reiniciar = $true }
      if (-not $r.limpou -and '${modo}' -eq 'espaco') { $r.erro = '0x{0:x8}' -f $codigo }
    }
    $r.ok = $r.erro -eq ''
  } catch { $r.erro = Codigo $_ }
}
Remove-Item -LiteralPath "$NexoOut.passo" -Force -ErrorAction SilentlyContinue
$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`;
}

const inteiro = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
const codigoDe = (v) => (/^0x[0-9a-f]{8}$/.test(String(v)) ? String(v) : null);

function resultadoDe(modo, r) {
  if (r.pendente === true) return 'reiniciar-antes';
  if (modo === 'espaco') return r.limpou === true ? 'limpou' : 'falhou';
  if (codigoDe(r.erro) || r.depois === 'NonRepairable') return 'falhou';
  if (inteiro(r.sobraram)) return 'sobrou';
  if (r.conferiu !== true) return 'sem-certeza'; // o sfc não disse no registro que terminou
  return r.antes !== 'Healthy' || inteiro(r.reparados) ? 'reparou' : 'sadio';
}

function ler(modo, answer) {
  if (answer?.declined) return { resultado: 'recusou' };
  const r = answer?.result;
  if (!r || typeof r !== 'object') return { resultado: 'falhou', codigo: null };
  return { resultado: resultadoDe(modo, r), reiniciar: r.reiniciar === true, sobraram: inteiro(r.sobraram), reparados: inteiro(r.reparados), limpou: r.limpou === true, codigo: codigoDe(r.erro) };
}

function createIntegridade({ elevate, guardado = () => null, guardar = () => {}, now = Date.now }) {
  let rodando = null;
  const estado = () => ({ rodando: rodando && { ...rodando }, ultimo: guardado() });

  async function consertar(modo) {
    if (!MODOS.includes(modo)) throw new Error('modo-desconhecido');
    if (rodando) return { resultado: 'ja-esta' };
    rodando = { modo, desde: now(), passo: null };
    try {
      const lido = ler(modo, await elevate('os-integrity', { modo }, { aoPasso: (passo) => { if (PASSOS.includes(passo)) rodando.passo = passo; } }));
      const feito = { ...lido, modo, at: now() };
      if (!['recusou', 'reiniciar-antes'].includes(feito.resultado)) guardar(feito);
      return feito;
    } finally { rodando = null; }
  }
  return { consertar, estado };
}

module.exports = { MODOS, PASSOS, createIntegridade, integridadeBody, ler };
