/*
 * Drivers e ponto de restauração: parte de electron/elevate.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
const { t } = require('../../src/i18n.js');

const Vigia = require('./vigia-da-tela.cjs');

const SID_PERF_LOG_USERS = 'S-1-5-32-559';
const USER_SID = /^S-1-(5-21|12-1)(-\d+){4}$/;
const psQuote = (value) => `'${String(value).replace(/['\u2018\u2019\u201A\u201B]/g, (q) => q + q)}'`;

/** Texto traduzido, já entre aspas, para o script. */
const nota = (key, vars) => psQuote(t(key, vars));

const WRITE_RESULT = '$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8';

/** Ponto de restauração. Contorna o limite de 1 por 24 h do jeito documentado pela Microsoft (frequência 0) e devolve o valor anterior. */
function restorePointCore(description) {
  return String.raw`
$r = @{ ok = $false; created = $false; note = '' }
$key = 'HKLM:\Software\Microsoft\Windows NT\CurrentVersion\SystemRestore'
$had = $null
try { $had = (Get-ItemProperty -LiteralPath $key -Name 'SystemRestorePointCreationFrequency' -ErrorAction Stop).SystemRestorePointCreationFrequency } catch {}
try {
  $before = @(Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Sort-Object SequenceNumber | Select-Object -Last 1)
  $seqBefore = if ($before.Count) { $before[0].SequenceNumber } else { -1 }
  New-ItemProperty -LiteralPath $key -Name 'SystemRestorePointCreationFrequency' -PropertyType DWord -Value 0 -Force | Out-Null
  Checkpoint-Computer -Description ${psQuote(description)} -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop -WarningAction SilentlyContinue
  $after = @(Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Sort-Object SequenceNumber | Select-Object -Last 1)
  if ($after.Count -and $after[0].SequenceNumber -ne $seqBefore) {
    $r.ok = $true; $r.created = $true; $r.sequence = [int]$after[0].SequenceNumber
    $r.at = ([Management.ManagementDateTimeConverter]::ToDateTime($after[0].CreationTime)).ToString('o')
  } else { $r.note = ${nota('system.elevado.pontoNaoCriado')} }
} catch {
  $m = $_.Exception.Message
  if ($m -match 'disabled|desativad|desabilitad|0x80042306') { $r.note = ${nota('system.elevado.protecaoDesligada')} } else { $r.note = $m }
} finally {
  if ($null -eq $had) { Remove-ItemProperty -LiteralPath $key -Name 'SystemRestorePointCreationFrequency' -ErrorAction SilentlyContinue }
  else { Set-ItemProperty -LiteralPath $key -Name 'SystemRestorePointCreationFrequency' -Value $had -ErrorAction SilentlyContinue }
}`;
}
function restorePointBody(description) {
  return `${restorePointCore(description)}\n${WRITE_RESULT}`;
}

/*
 * Drivers com um clique: numa janela de administrador só:
 *  1. confere a assinatura do arquivo baixado (para não criar ponto à toa);
 *  2. se a chave estiver ligada, cria o ponto de restauração (sem ponto, não instala);
 *  3. copia o instalador para uma pasta nova em %SystemRoot%\Temp que JÁ NASCE só de administrador e do SYSTEM
 *     (sem herdar a permissão de escrita dos usuários), confere de novo a assinatura DA CÓPIA e roda a cópia na hora:
 *     nenhum programa sem administrador consegue trocar o arquivo nem plantar DLL do lado dele entre a conferência e a
 *     execução (a pasta de downloads é gravável pelo usuário);
 *  4. espera só o processo do instalador (WaitForExit; Start-Process -Wait esperava a árvore toda, inclusive o app que
 *     o instalador abre no fim) e apaga a pasta.
 */
/*
 * Instala o que o motor baixou, sempre a partir de uma CÓPIA numa pasta só de administrador:
 *  - .exe/.msi: assinatura do original e da cópia, depois abre o instalador oficial (nada silencioso).
 *  - .zip/.cab (pacote do fabricante do PC): hash da cópia igual ao do download, abre o pacote e procura o instalador
 *    (setup.exe → AsusSetup.exe → install.exe, na raiz ou na única pasta de dentro) assinado por quem deve; sem
 *    instalador, instala o .inf pelo pnputil, só se todo .cat estiver assinado (o WHQL é assinado pela Microsoft).
 */
const ARCHIVE_KINDS = new Set(['zip', 'cab']);
/*
 * Abre o instalador. Sem `silent`: a janela do fabricante, como sempre. Com `silent` (perfil da tabela fechada em
 * silent-install.cjs, ou `detect`, que lê o começo do .exe): roda escondido com os parâmetros do perfil e espera com
 * tempo-limite; se passar, marca `hung` e encerra a árvore do processo. Tipo desconhecido abre a janela (`windowed`).
 * Um código só para os dois jeitos: a linha de comando do administrador tem limite (32767 caracteres).
 */
// O instalador da AMD às vezes termina e não fecha: depois de 20 min, se o driver já trocou, ele é encerrado e conta como pronto.
const AMD_PARADO = String.raw`
    if (-not $p.WaitForExit(1200000) -and ${Vigia.VERSOES} -ne $versoes) { $pronto = $true; & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $p.Id /T /F *> $null }`;
function launchCore(pathExpr, dirExpr, silent = null, ext = 'exe') {
  const S = require('../silent-install.cjs');
  const pick = !silent ? String.raw`
  $nexoKind = $null` : ext === 'msi' ? String.raw`
  $nexoKind = 'msi'` : silent === 'detect' ? S.detectCore(pathExpr).replace(/\$profile\b/g, '$nexoKind') : String.raw`
  $nexoKind = ${psQuote(silent)}`;
  const names = !silent ? [] : ext === 'msi' ? ['msi'] : silent === 'detect' ? [...S.DETECTABLE] : [silent];
  const table = names.map((n) => `'${n}' { ${psQuote(S.profileFor(n).args.join(' '))} }`).join('; ');
  const waits = names.map((n) => `'${n}' { ${S.profileFor(n).minutes * 60000} }`).join('; ');
  const quiet = !silent ? '' : String.raw`
  if ($nexoKind) {
    $r.profile = $nexoKind
    $argText = switch ($nexoKind) { ${table} }
    $waitMs = switch ($nexoKind) { ${waits} }
    if ($nexoKind -eq 'msi') { $psi.FileName = (Join-Path $env:SystemRoot 'System32\msiexec.exe'); $psi.Arguments = '/i "' + ${pathExpr} + '" ' + $argText }
    else { $psi.Arguments = $argText }
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
  } else { $r.windowed = $true }`;
  const wait = !silent ? String.raw`
  $p.WaitForExit()` : String.raw`
  if ($nexoKind) {${silent === 'amd' ? AMD_PARADO : ''}
    if (-not $pronto -and -not $p.WaitForExit($waitMs)) {
      $r.hung = $true; $r.note = ${nota('system.elevado.instaladorParado')}
      try { & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $p.Id /T /F *> $null } catch {}
      ${WRITE_RESULT}; return
    }
  } else { $p.WaitForExit() }`;
  return String.raw`${pick}
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = ${pathExpr}
  $psi.WorkingDirectory = ${dirExpr}
  $psi.UseShellExecute = $true${quiet}
  $p = [System.Diagnostics.Process]::Start($psi)
  if (-not $p) { $r.note = ${nota('system.elevado.instaladorNaoAbriu')}; ${WRITE_RESULT}; return }${wait}
  $r.code = if ($pronto) { 0 } else { [int]$p.ExitCode }
  $r.ok = ($r.code -eq 0) -or ($r.code -eq 3010)
  if (-not $r.ok) { $r.note = ${nota('system.elevado.instaladorCodigo', { codigo: '{0}' })} -f $r.code }`;
}
/*
 * O instalador da AMD e os .msi dependem do Windows Installer. Com ele desativado, param no meio com o erro 1601. O Windows não deixa
 * nem o administrador religar esse serviço, então o Nexo avisa antes, sem criar ponto de restauração nem mexer em nada.
 */
const PRECISA_DO_MSI = String.raw`
if ([string](Get-Service -Name 'msiserver' -ErrorAction SilentlyContinue).StartType -eq 'Disabled') { $r.note = ${nota('system.elevado.windowsInstallerDesativado')}; ${WRITE_RESULT}; return }`;
const HASH = /^[0-9a-f]{64}$/i;
/** Os complementos da mesma peça (.cab da Microsoft): cada cópia é conferida pelo hash e aberta ao lado do driver, para uma instalação só. */
function abrirJuntos(juntos, { dir, archive, inner }) {
  if (!juntos.length) return '';
  const { insideDir } = require('../driver-signature.cjs');
  if (!archive || inner.length || juntos.length > 4 || !juntos.every((j) => insideDir(j.file, dir) && /\.cab$/i.test(j.file) && HASH.test(String(j.sha256)))) throw new Error(t('system.elevado.arquivoNaoPermitido'));
  const pares = juntos.map((j) => `@{ f = ${psQuote(j.file)}; h = '${j.sha256.toUpperCase()}' }`).join(', ');
  return String.raw`
  foreach ($j in @(${pares})) {
    $n++; $c = Join-Path $work ('c' + $n + '.cab'); $d = Join-Path $x ('nexo-c' + $n)
    [System.IO.File]::Copy($j.f, $c, $false)
    if ([string](Get-FileHash -LiteralPath $c -Algorithm SHA256).Hash -ne $j.h) { $r.changed = $true; $r.note = ${nota('system.elevado.arquivoMudou')}; ${WRITE_RESULT}; return }
    New-Item -ItemType Directory -Force -Path $d | Out-Null
    & expand.exe -F:* $c $d | Out-Null
    if ($LASTEXITCODE -ne 0) { $r.note = ${nota('system.elevado.pacoteNaoAbriu')}; ${WRITE_RESULT}; return }
  }`;
}
function driverInstallBody({ file, dir, signer, signers, kind, sha256 = null, juntos = [], restorePoint = false, silent = null, anterior = null, description = t('system.elevado.nexoAntesInstalarDriver') } = {}) {
  const Sig = require('../driver-signature.cjs');
  const list = Array.isArray(signers) ? signers : [signer];
  if (!Sig.insideDir(file, dir)) throw new Error(t('system.elevado.arquivoNaoPermitido'));
  if (!Sig.allowedSigner(list)) throw new Error(t('system.elevado.assinanteNaoPermitido'));
  const name = require('node:path').win32.basename(file);
  const ext = name.split('.').pop().toLowerCase();
  const type = kind === undefined ? ext : kind;
  if (type !== ext) throw new Error(t('system.elevado.tipoArquivoNaoConfere'));
  if (silent !== false && silent != null && !require('../silent-install.cjs').isName(silent)) throw new Error(t('system.elevado.modoSilenciosoDesconhecido'));
  if (silent === 'msi' && ext !== 'msi') throw new Error(t('system.elevado.modoSilenciosoNaoConfereArquivo'));
  const quiet = silent !== false && silent != null ? silent : null;
  // Pacote: o instalador de dentro é um .exe que o detect reconhece (ou abre a janela).
  const archive = ARCHIVE_KINDS.has(type);
  // O instalador de dentro do pacote precisa ser do fabricante do PC ou da peça: assinado só pela Microsoft não vale
  // (qualquer programa da Microsoft renomeado para setup.exe passaria). A Microsoft continua valendo no .cat (WHQL).
  const inner = list.filter((name) => !/^Microsoft /.test(name));
  // Só Microsoft (pacote do Catálogo da Microsoft): não roda instalador nenhum, só o .inf com .cat assinado.
  const hash = HASH.test(String(sha256 || '')) ? String(sha256).toUpperCase() : null;
  if (archive && !hash) throw new Error(t('system.elevado.pacoteSemHashConferir'));
  const vigiar = anterior?.vigiar === true;
  const usaMsi = ext === 'msi' || list.some((quem) => quem.startsWith('Advanced Micro Devices'));
  const restore = (restorePoint === true ? String.raw`
$r.restore = & { ${restorePointCore(String(description).slice(0, 64))}
$r }
if (-not $r.restore.ok) { $r.note = ${nota('system.elevado.semPonto')}; ${WRITE_RESULT}; return }` : '') + (anterior ? require('../driver-backup.cjs').guardarAnterior(anterior) : '') + (vigiar ? Vigia.antes() : '');
  const conferir = vigiar ? Vigia.depois() : '';
  const before = archive ? '' : String.raw`${usaMsi ? PRECISA_DO_MSI : ''}
${Sig.signatureCore(file, list)}
$r.signature = @{ valid = $sig.valid; signer = $sig.org; status = $sig.status }
if (-not $sig.valid) { $r.note = ${nota('system.elevado.assinaturaNaoConfere')}; ${WRITE_RESULT}; return }`;
  const hashCheck = hash ? String.raw`
  if ([string](Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash -ne '${hash}') { $r.changed = $true; $r.note = ${nota('system.elevado.arquivoMudou')}; ${WRITE_RESULT}; return }` : '';
  const open = type === 'zip' ? String.raw`
  Expand-Archive -LiteralPath $dst -DestinationPath $x -Force -ErrorAction Stop` : String.raw`
  New-Item -ItemType Directory -Force -Path $x | Out-Null
  & expand.exe -F:* $dst $x | Out-Null
  if ($LASTEXITCODE -ne 0) { $r.note = ${nota('system.elevado.pacoteNaoAbriu')}; ${WRITE_RESULT}; return }`;
  const findSetup = inner.length ? String.raw`foreach ($n in @('setup.exe', 'AsusSetup.exe', 'install.exe')) { $c = Join-Path $root $n; if (Test-Path -LiteralPath $c -PathType Leaf) { $setup = $c; break } }` : '';
  const run = !archive ? String.raw`
${Sig.signatureCoreFor('$dst', list)}
  $r.signature = @{ valid = $sig.valid; signer = $sig.org; status = $sig.status }
  if (-not $sig.valid) { $r.note = ${nota('system.elevado.assinaturaNaoConfere')}; ${WRITE_RESULT}; return }${restore}
${launchCore('$dst', '$work', quiet, ext)}${conferir}` : String.raw`
  $x = Join-Path $work 'x'${open}${abrirJuntos(juntos, { dir, archive, inner })}
  $root = $x
  $top = @(Get-ChildItem -LiteralPath $x -Force)
  if ($top.Count -eq 1 -and $top[0].PSIsContainer) { $root = $top[0].FullName }
  $setup = $null
  ${findSetup}
  # Uma conferência só no texto (com Microsoft, que vale no .cat); o instalador de dentro não pode ser da Microsoft.
  function NexoSig([string]$f) {
${Sig.signatureCoreFor('$f', [...new Set([...list, 'Microsoft Corporation'])]).split('\n').join('\n  ')}
    return $sig
  }
  if ($setup) {
    $sig = NexoSig $setup
    $r.signature = @{ valid = $sig.valid; signer = $sig.org; status = $sig.status }
    if (-not $sig.valid -or ([string]$sig.org) -like 'Microsoft *') { $r.inner = $true; $r.note = ${nota('system.elevado.instaladorSemAssinatura')}; ${WRITE_RESULT}; return }
    $r.method = 'setup'
  } else {
    if (@(Get-ChildItem -LiteralPath $root -Filter '*.inf' -File -Recurse).Count -eq 0) { $r.note = ${nota('system.elevado.pacoteVazio')}; ${WRITE_RESULT}; return }
    $cats = @(Get-ChildItem -LiteralPath $root -Filter '*.cat' -File -Recurse)
    if ($cats.Count -eq 0) { $r.note = ${nota('system.elevado.semCatalogo')}; ${WRITE_RESULT}; return }
    foreach ($cat in $cats) {
      $sig = NexoSig $cat.FullName
      $r.signature = @{ valid = $sig.valid; signer = $sig.org; status = $sig.status }
      if (-not $sig.valid) { $r.inner = $true; $r.note = ${nota('system.elevado.driverSemAssinatura')}; ${WRITE_RESULT}; return }
    }
    $r.method = 'inf'
  }${restore}
  if ($setup) {
${launchCore('$setup', '(Split-Path -LiteralPath $setup -Parent)', quiet ? 'detect' : null, 'exe')}
  } else {
    $null = & pnputil.exe /add-driver (Join-Path $root '*.inf') /subdirs /install
    $r.code = [int]$LASTEXITCODE
    $r.ok = @(0, 3010, 259) -contains $r.code
    if ($r.code -eq 259) { $r.nothing = $true; $r.note = ${nota('system.elevado.driverIgual')} }
    if (-not $r.ok) { $r.note = ${nota('system.elevado.driverRecusado', { codigo: '{0}' })} -f $r.code }
  }${conferir}`;
  return String.raw`
$r = @{ ok = $false; code = $null; signature = $null; restore = $null; note = ''; method = '${archive ? 'package' : 'installer'}' }
& {
${before}
$work = Join-Path (Join-Path $env:SystemRoot 'Temp') ('Nexo-driver-' + [guid]::NewGuid().ToString('N'))
try {
  $acl = New-Object System.Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($sidText in @('S-1-5-18', 'S-1-5-32-544')) {
    $sid = New-Object System.Security.Principal.SecurityIdentifier($sidText)
    $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
  }
  [System.IO.Directory]::CreateDirectory($work, $acl) | Out-Null
  $dst = Join-Path $work ${psQuote(name)}
  [System.IO.File]::Copy(${psQuote(file)}, $dst, $false)${hashCheck}${run}
} catch { $r.note = $_.Exception.Message } finally { if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue } }
${WRITE_RESULT}
}`;
}

/** Adiciona ou remove o usuário (por SID, nunca por nome localizado) do grupo "Performance Log Users". */
function perfLogUsersBody(action, sid) {
  if (!USER_SID.test(String(sid))) throw new Error(t('system.elevado.identificadorUsuarioInvalido'));
  if (action !== 'add' && action !== 'remove') throw new Error(t('system.elevado.acaoInvalida'));
  const command = action === 'add' ? 'Add-LocalGroupMember' : 'Remove-LocalGroupMember';
  return String.raw`
$r = @{ ok = $false; changed = $false; note = '' }
try {
  ${command} -SID '${SID_PERF_LOG_USERS}' -Member ${psQuote(sid)} -ErrorAction Stop
  $r.ok = $true; $r.changed = $true
} catch {
  $id = [string]$_.FullyQualifiedErrorId
  if ($id -like '*MemberExists*' -or $id -like '*MemberNotFound*' -or $id -like '*PrincipalNotFound*') { $r.ok = $true; $r.note = ${nota('system.elevado.jaEstavaAssim')} } else { $r.note = $_.Exception.Message }
}
${WRITE_RESULT}`;
}

/** A permissão do "Testar sozinho" (electron/broker/modo-sozinho.cjs): só esta janela do Windows grava; o serviço confere. */
function soloModeBody(sid) {
  if (!USER_SID.test(String(sid))) throw new Error(t('system.elevado.identificadorUsuarioInvalido'));
  return String.raw`
$r = @{ ok = $false; note = '' }
try {
  $k = 'HKLM:\SOFTWARE\NexoDeviceCare\Broker\Sozinho'
  if (-not (Test-Path -LiteralPath $k)) { New-Item -Path $k -Force -ErrorAction Stop | Out-Null }
  New-ItemProperty -LiteralPath $k -Name ${psQuote(sid)} -Value 1 -PropertyType DWord -Force -ErrorAction Stop | Out-Null
  $r.ok = $true
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

module.exports = {
  PRECISA_DO_MSI, SID_PERF_LOG_USERS, USER_SID, WRITE_RESULT, driverInstallBody, perfLogUsersBody, psQuote, restorePointBody,
  restorePointCore, soloModeBody
};
