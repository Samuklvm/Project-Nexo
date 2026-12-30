/*
 * Serviço de sensores, otimizador e rede: parte de electron/elevate.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
/* ---------- Rede (diagnóstico de rede: só o que o diagnóstico sugeriu, com dados validados aqui) ---------- */
const crypto = require('node:crypto');
const { isIP } = require('node:net');
const { t } = require('../../src/i18n.js');
const {
  WRITE_RESULT, driverInstallBody, perfLogUsersBody, psQuote, restorePointBody, restorePointCore, soloModeBody
} = require('./drivers-e-restauracao.cjs');

/* ---------- Serviço de sensores (temperatura do processador) ---------- */
/** PawnIO: driver assinado que o LibreHardwareMonitor usa para ler temperaturas. Versão e hash fixados e conferidos. */
const PAWNIO = Object.freeze({ version: '2.2.0', sha256: '1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032', url: 'https://github.com/namazso/PawnIO.Setup/releases/download/2.2.0/PawnIO_setup.exe' });
const SENSOR_SERVICE = 'NexoSensors';
const SAFE_WIN_PATH = /^[A-Za-z]:\\[^"'`$;|&<>\r\n]+$/;

/**
 * Instala (ou remove) o serviço de sensores. Tudo roda elevado, com caminhos validados:
 *  - copia o PawnIO_setup.exe baixado para a pasta protegida em Arquivos de Programas e confere o SHA-256 LÁ (depois da cópia);
 *  - instala o PawnIO só se ainda não existir, e marca quando foi o Nexo que instalou (para remover depois);
 *  - copia o coletor para Arquivos de Programas (só administradores escrevem ali) e cria o serviço "NexoSensors".
 */
function sensorServiceBody(args) {
  const action = args?.action;
  if (action !== 'install' && action !== 'uninstall') throw new Error(t('system.elevado.acaoInvalida'));
  const source = String(args?.hostDir || '');
  const pawnio = String(args?.pawnioSetup || '');
  if (action === 'install') {
    if (!SAFE_WIN_PATH.test(source) || !/\\sensor-host$/i.test(source)) throw new Error(t('system.elevado.pastaColetorInvalida'));
    if (!SAFE_WIN_PATH.test(pawnio) || !/\\PawnIO_setup\.exe$/i.test(pawnio)) throw new Error(t('system.elevado.arquivoPawnioInvalido'));
  }
  const common = String.raw`
$r = @{ ok = $false; action = '${action}'; pawnio = ''; service = ''; note = '' }
$dest = Join-Path $env:ProgramFiles 'Nexo Device Care\SensorService'
$regKey = 'HKLM:\SOFTWARE\NexoDeviceCare\SensorService'
function Remove-NexoService {
  $svc = Get-Service -Name '${SENSOR_SERVICE}' -ErrorAction SilentlyContinue
  if ($svc) {
    if ($svc.Status -ne 'Stopped') { Stop-Service -Name '${SENSOR_SERVICE}' -Force -ErrorAction SilentlyContinue; try { $svc.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(15)) } catch {} }
    & sc.exe delete '${SENSOR_SERVICE}' | Out-Null
  }
  # Espera o processo do serviço sair de verdade: sem isso a pasta do coletor fica travada e a reinstalação falha.
  $hostExe = Join-Path $dest 'host\Nexo.SensorHost.exe'
  for ($i = 0; $i -lt 30; $i++) {
    $left = @(Get-Process -Name 'Nexo.SensorHost' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $hostExe })
    if (-not $left.Count) { break }
    if ($i -eq 20) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 250
  }
  for ($i = 0; $i -lt 20 -and (Get-Service -Name '${SENSOR_SERVICE}' -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
}
function Find-PawnIO { Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -like 'PawnIO*' } | Select-Object -First 1 }`;
  if (action === 'uninstall') {
    return common + String.raw`
try {
  Remove-NexoService
  $byNexo = $false
  try { $byNexo = [int](Get-ItemProperty -LiteralPath $regKey -Name 'PawnIOByNexo' -ErrorAction Stop).PawnIOByNexo -eq 1 } catch {}
  if ($byNexo) {
    $p = Find-PawnIO
    $setup = Join-Path $dest 'PawnIO_setup.exe'
    if ($p -and (Test-Path -LiteralPath $setup)) { $x = Start-Process -FilePath $setup -ArgumentList @('-uninstall','-silent') -Wait -PassThru -WindowStyle Hidden; $r.pawnio = "removido ($($x.ExitCode))" } else { $r.pawnio = 'não encontrado' }
  } else { $r.pawnio = 'mantido (não foi instalado pelo Nexo)' }
  Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue
  $parent = Split-Path $dest -Parent
  if ((Test-Path -LiteralPath $parent) -and -not (Get-ChildItem -LiteralPath $parent -Force)) { Remove-Item -LiteralPath $parent -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $regKey -Recurse -Force -ErrorAction SilentlyContinue # só a dos sensores: ao lado fica a do serviço de ajustes
  $r.ok = $true; $r.service = 'removido'
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
  }
  return common + String.raw`
try {
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  # PawnIO: copia para a pasta protegida e só então confere o hash (ninguém troca o arquivo entre a conferência e a execução).
  $setup = Join-Path $dest 'PawnIO_setup.exe'
  Copy-Item -LiteralPath ${psQuote(pawnio)} -Destination $setup -Force
  $hash = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hash -ne '${PAWNIO.sha256}') { Remove-Item -LiteralPath $setup -Force; throw ${psQuote(t('sensores.pawnioHash'))} }
  $existing = Find-PawnIO
  if ($existing) { $r.pawnio = 'já instalado' } else {
    $x = Start-Process -FilePath $setup -ArgumentList @('-install','-silent') -Wait -PassThru -WindowStyle Hidden
    if (Find-PawnIO) { $r.pawnio = 'instalado'; if (-not (Test-Path -LiteralPath $regKey)) { New-Item -Path $regKey -Force | Out-Null }; New-ItemProperty -LiteralPath $regKey -Name 'PawnIOByNexo' -PropertyType DWord -Value 1 -Force | Out-Null }
    else { $r.pawnio = "falhou ($($x.ExitCode))" }
  }
  # Coletor: cópia protegida + serviço.
  Remove-NexoService
  $hostDest = Join-Path $dest 'host'
  if (Test-Path -LiteralPath $hostDest) { Remove-Item -LiteralPath $hostDest -Recurse -Force }
  Copy-Item -LiteralPath ${psQuote(source)} -Destination $hostDest -Recurse -Force
  $exe = Join-Path $hostDest 'Nexo.SensorHost.exe'
  if (-not (Test-Path -LiteralPath $exe)) { throw ${psQuote(t('sensores.coletorSumiu'))} }
  New-Service -Name '${SENSOR_SERVICE}' -BinaryPathName ('"' + $exe + '" --service') -DisplayName 'Nexo Device Care: sensores' -Description 'Lê temperaturas e sensores para o Nexo Device Care. Só responde leituras, pelo pipe local NexoSensors.' -StartupType Automatic | Out-Null
  & sc.exe failure '${SENSOR_SERVICE}' reset= 86400 actions= restart/5000/restart/30000/restart/60000 | Out-Null
  Start-Service -Name '${SENSOR_SERVICE}'
  # Só cria se faltar: numa chave que já existe, o New-Item -Force a recria vazia e apagaria o PawnIOByNexo gravado acima.
  if (-not (Test-Path -LiteralPath $regKey)) { New-Item -Path $regKey -Force | Out-Null }
  New-ItemProperty -LiteralPath $regKey -Name 'Version' -PropertyType String -Value ((& $exe --version) | Select-Object -First 1) -Force | Out-Null
  $r.service = [string](Get-Service -Name '${SENSOR_SERVICE}').Status
  $r.ok = $r.service -eq 'Running'
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

/** Raio-X: grava (ou volta) valores do registro em HKLM. Só chaves do catálogo fechado (electron/system-scan.cjs). */
function registryTweaksBody(args) {
  const { elevatedBody, MAX_CHANGES } = require('../system-scan.cjs');
  const { prelude, steps } = elevatedBody(Array.isArray(args?.changes) ? args.changes.slice(0, MAX_CHANGES) : []);
  if (!steps.length) throw new Error(t('system.elevado.nadaGravarSistema'));
  // Cada passo tem o próprio try/catch (um valor recusado não impede os outros); o que falhou volta em "failed".
  return String.raw`
$r = @{ ok = $false; note = ''; steps = 0; failed = @() }
try {
${prelude.map((line) => `  ${line}`).join('\n')}
${steps.map((step) => `  ${step}`).join('\n')}
  $r.ok = $true
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

/* ---------- Otimizar este PC: um lote só, com uma permissão do Windows ---------- */
// ~10,5 mil caracteres viram ~28 mil em -EncodedCommand (UTF-16 + base64); a linha de comando do Windows aceita 32 767.
const OPTIMIZER_LIMIT = 10500;
/**
 * Ponto de restauração (opcional), os valores do Raio-X que ficam em HKLM e as ações do otimizador que precisam de
 * administrador, tudo validado aqui de novo. Cada passo tem o próprio try/catch: o que falhou volta em "failed"
 * (o id da mudança ou, para o Raio-X, o id do ajuste) e o que deu certo, em "done".
 */
function optimizerBatchBody(args) {
  const Actions = require('../optimizer-actions.cjs');
  const { elevatedBody, MAX_CHANGES } = require('../system-scan.cjs');
  const changes = (Array.isArray(args?.changes) ? args.changes : []).slice(0, 120).map(Actions.validateChange);
  if (changes.some((change) => !Actions.needsElevation(change))) throw new Error(t('system.elevado.mudancaSemNecessidadeAdministradorLote'));
  const registry = elevatedBody(Array.isArray(args?.registry) ? args.registry.slice(0, MAX_CHANGES) : []);
  if (!changes.length && !registry.steps.length && args?.restorePoint !== true) throw new Error(t('system.elevado.nadaFazerAdministrador'));
  const restore = args?.restorePoint === true ? `$r.restore = & { ${restorePointCore(String(args?.description || t('system.elevado.nexoAntesOtimizar')).slice(0, 64))}\n$r }` : '';
  const body = String.raw`
$r = @{ ok = $false; note = ''; steps = 0; failed = @(); done = @(); restore = $null }
${restore}
try {
${[...registry.prelude, ...Actions.BATCH_PRELUDE].map((line) => `  ${line}`).join('\n')}
${[...registry.steps, ...changes.map(Actions.batchStep), ...Actions.BATCH_EPILOGUE].map((line) => `  ${line}`).join('\n')}
  $r.ok = $true
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
  if (body.length > OPTIMIZER_LIMIT + 2600) throw new Error(t('system.elevado.loteGrandeDemaisPermissaoSo'));
  return body;
}
const ifIndexOf = (value) => { const n = Number(value); if (!Number.isInteger(n) || n < 1 || n > 1000000) { throw new Error(t('system.elevado.placaRedeInvalida')); } return n; };

/** Troca os servidores de DNS de uma placa (ou volta para os da rede, com reset) e limpa o cache de DNS. */
function netDnsBody(args) {
  const index = ifIndexOf(args?.ifIndex);
  const reset = args?.reset === true;
  const servers = reset ? [] : (Array.isArray(args?.servers) ? args.servers : []).map(String);
  if (!reset && (!servers.length || servers.length > 6 || servers.some((ip) => !isIP(ip)))) throw new Error(t('system.elevado.servidoresDnsInvalidos'));
  const set = reset ? `Set-DnsClientServerAddress -InterfaceIndex ${index} -ResetServerAddresses -ErrorAction Stop` : `Set-DnsClientServerAddress -InterfaceIndex ${index} -ServerAddresses @(${servers.map(psQuote).join(', ')}) -ErrorAction Stop`;
  // Criptografado (DoH), com volta para o DNS comum: o que o serviço faz por função do Windows, aqui pelo Registro (5 = 1 | 4).
  const cripto = !reset && args?.doh === true ? servers : [];
  const mexe = reset || cripto.length > 0; // a criptografia que a pessoa escolheu para os servidores dela fica
  return String.raw`
$r = @{ ok = $false; note = ''; doh = $false }
try {
  $doh = "HKLM:\SYSTEM\CurrentControlSet\Services\Dnscache\InterfaceSpecificParameters\$((Get-NetAdapter -InterfaceIndex ${index} -ErrorAction Stop).InterfaceGuid)\DohInterfaceSettings"
  if (${mexe ? '$true' : '$false'} -and [Environment]::OSVersion.Version.Build -ge 19645) {
    Remove-Item -LiteralPath $doh -Recurse -Force -ErrorAction SilentlyContinue
    foreach ($ip in @(${cripto.map(psQuote).join(', ')})) {
      $onde = "$doh\$(if ($ip.Contains(':')) { 'Doh6' } else { 'Doh' })\$ip"
      New-Item -Path $onde -Force -ErrorAction Stop | Out-Null
      New-ItemProperty -LiteralPath $onde -Name DohFlags -PropertyType QWord -Value 5 -Force | Out-Null
      $r.doh = $true
    }
  }
  ${set}
  Clear-DnsClientCache -ErrorAction SilentlyContinue
  $r.ok = $true
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

/** O tamanho máximo de pacote (MTU) do IPv4 numa placa. O Windows guarda e usa na hora. */
function netMtuBody(args) {
  const index = ifIndexOf(args?.ifIndex);
  const mtu = Number(args?.mtu);
  if (!Number.isInteger(mtu) || mtu < 1280 || mtu > 9216) throw new Error(t('system.elevado.valorInvalido'));
  return String.raw`
$r = @{ ok = $false; note = '' }
try {
  Set-NetIPInterface -InterfaceIndex ${index} -AddressFamily IPv4 -NlMtuBytes ${mtu} -ErrorAction Stop
  $r.ok = [int](Get-NetIPInterface -InterfaceIndex ${index} -AddressFamily IPv4 -ErrorAction Stop).NlMtu -eq ${mtu}
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

/** Preferência de IPv4 sobre IPv6 (DisabledComponents, documentado pela Microsoft). null tira o valor (padrão). */
function netIpv6Body(args) {
  const value = args?.value === null ? null : Number(args?.value);
  if (value !== null && (!Number.isInteger(value) || value < 0 || value > 255)) throw new Error(t('system.elevado.valorInvalido'));
  const key = String.raw`HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip6\Parameters`;
  const write = value === null ? `Remove-ItemProperty -LiteralPath '${key}' -Name 'DisabledComponents' -ErrorAction SilentlyContinue` : `New-ItemProperty -LiteralPath '${key}' -Name 'DisabledComponents' -PropertyType DWord -Value ${value} -Force | Out-Null`;
  return String.raw`
$r = @{ ok = $false; note = '' }
try {
  ${write}
  $r.ok = $true
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

/** Reparo profundo: Winsock e TCP/IP voltam ao padrão do Windows e o cache de DNS é limpo (vale depois de reiniciar). */
function netResetBody() {
  return String.raw`
$r = @{ ok = $false; note = ''; steps = @() }
try {
  $w = & netsh.exe winsock reset 2>&1; $r.steps += @{ step = 'winsock'; code = $LASTEXITCODE }
  $i = & netsh.exe int ip reset 2>&1; $r.steps += @{ step = 'ip'; code = $LASTEXITCODE }
  $d = & ipconfig.exe /flushdns 2>&1; $r.steps += @{ step = 'dns'; code = $LASTEXITCODE }
  $r.ok = ($r.steps | Where-Object { $_.code -ne 0 }).Count -eq 0
  if (-not $r.ok) { $r.note = ${psQuote(t('system.elevado.passoFalhou'))} }
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

/** Só limpa o cache de DNS (quando o ipconfig sem administrador não conseguiu). */
function netFlushBody() {
  return String.raw`
$r = @{ ok = $false; note = '' }
try { Clear-DnsClientCache -ErrorAction Stop; $r.ok = $true } catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`;
}

const TASKS = {
  'net-dns': (args) => netDnsBody(args),
  'net-ipv6': (args) => netIpv6Body(args),
  'net-mtu': (args) => netMtuBody(args),
  'net-reset': () => netResetBody(),
  'net-flush': () => netFlushBody(),
  'restore-point': (args) => restorePointBody(String(args?.description || 'Nexo').slice(0, 64)),
  'perf-log-users': (args) => perfLogUsersBody(args?.action, args?.sid),
  'solo-mode': (args) => soloModeBody(args?.sid),
  'sensor-service': (args) => sensorServiceBody(args),
  'registry-tweaks': (args) => registryTweaksBody(args),
  'optimizer-batch': (args) => optimizerBatchBody(args),
  'driver-install': (args) => driverInstallBody(args),
  'driver-backup': (args) => require('../driver-backup.cjs').driverBackupBody(args),
  'driver-restore': (args) => require('../driver-backup.cjs').driverRestoreBody({ ...args, forcar: false }),
  'driver-rollback': (args) => require('../driver-backup.cjs').driverRestoreBody({ ...args, forcar: true }),
  'driver-scan': () => require('../drivers/procurar.cjs').procurarBody(),
  'os-integrity': (args) => require('../heal/os-integrity.cjs').integridadeBody(args),
  'audio-restart': () => require('../heal/audio-heal.cjs').reiniciarSomBody(),
  'usb-reset': () => require('../heal/usb-reset.cjs').reiniciarUsbBody(),
  // Guarda do Vanguard (A10): zera DevOverrideEnable só se estiver ligado; quem reinicia é a pessoa.
  'vanguard-dev-override': () => require('../detect/launchers.cjs').vanguardFixBody(),
  // Reiniciar direto na tela da BIOS/UEFI (shutdown /fw só funciona como administrador e em PCs com UEFI). Prazo zero:
  // com prazo, o Windows fecharia os programas à força (electron/system/reiniciar.cjs).
  'restart-firmware': () => String.raw`
$r = @{ ok = $false; note = '' }
try {
  $p = Start-Process -FilePath "$env:SystemRoot\System32\shutdown.exe" -ArgumentList '/r', '/fw', '/t', '0' -Wait -PassThru -WindowStyle Hidden
  if ($p.ExitCode -eq 0) { $r.ok = $true } else { $r.note = "codigo $($p.ExitCode)" }
} catch { $r.note = $_.Exception.Message }
${WRITE_RESULT}`
};

/** Ferramentas nativas do Windows chamadas com elevação (sem PowerShell no meio do caminho elevado). */
const TOOLS = {
  defrag: (letter) => {
    if (!/^[A-Z]$/.test(String(letter))) throw new Error(t('system.elevado.unidadeInvalida'));
    return ['defrag.exe', [`${letter}:`, '/O', '/U', '/V']];
  },
  sfc: () => ['sfc.exe', ['/scannow']]
};
function toolLauncher(name, arg) {
  const build = TOOLS[name];
  if (!build) throw new Error(t('system.elevado.ferramentaNaoPermitida'));
  const [file, args] = build(arg);
  // Recusar o UAC faz o Start-Process lançar: vira o código 1223 (ERROR_CANCELLED), igual ao resto do Nexo.
  // Caminho completo em System32 (nunca o PATH), montado pelo próprio PowerShell a partir do Windows instalado.
  return `try { $process = Start-Process -FilePath (Join-Path $env:SystemRoot ${psQuote(`System32\\${file}`)}) -ArgumentList @(${args.map(psQuote).join(', ')}) -Verb RunAs -Wait -PassThru } catch { exit 1223 }; exit $process.ExitCode`;
}

/** Linux: pkexec (polkit) mostra a janela de senha do próprio sistema. Só comandos fixos. */
const LINUX_TOOLS = {
  fstrim: (mount) => {
    if (typeof mount !== 'string' || !/^\/[\w\-./ @+]*$/.test(mount) || mount.includes('..')) throw new Error(t('system.elevado.pontoMontagemInvalido'));
    return ['pkexec', ['fstrim', '-v', mount]];
  },
  'remove-deb': () => ['pkexec', ['dpkg', '-r', 'nexo-device-care']]
};
function linuxPrivileged(name, arg) {
  const build = LINUX_TOOLS[name];
  if (!build) throw new Error(t('system.elevado.ferramentaNaoPermitida'));
  return build(arg);
}

/** Tarefas que podem demorar mais que o padrão de 4 minutos (o instalador da NVIDIA leva vários). */
const TIMEOUTS = { 'driver-install': 3 * 60 * 60 * 1000, 'driver-backup': 20 * 60 * 1000, 'driver-restore': 60 * 60 * 1000, 'driver-rollback': 60 * 60 * 1000, 'os-integrity': 3 * 60 * 60 * 1000 };
const ENTRE_PASSOS_MS = 2000;

const encode = (script) => Buffer.from(script, 'utf16le').toString('base64');
const LIMITE_DO_COMANDO = 28000; // a linha de comando inteira cabe em 32 767

/** O que o PowerShell de administrador roda no lugar de um script comprido: lê o arquivo uma vez só e só segue se for o mesmo. */
const lerConferido = (arquivo, sha256) => String.raw`
$b = [IO.File]::ReadAllBytes(${psQuote(arquivo)})
if ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)).Replace('-', '') -ne '${sha256}') { throw 'sha256' }
& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b)))`;

function createElevator({ runPowerShell, fs, path, dir, now = Date.now }) {
  /** Uma tarefa longa conta em que passo está num arquivo ao lado da resposta; ler nunca atrasa nem derruba a tarefa. */
  function acompanhar(file, aoPasso) {
    const timer = setInterval(() => { fs.readFile(file, 'utf8').then((passo) => aoPasso(passo.trim())).catch(() => {}); }, ENTRE_PASSOS_MS);
    return () => { clearInterval(timer); return fs.rm(file, { force: true }).catch(() => {}); };
  }
  return async function elevate(task, args = {}, { timeout, aoPasso } = {}) {
    const build = TASKS[task];
    if (!build) throw new Error(t('system.elevado.tarefaElevacaoNaoPermitida'));
    await fs.mkdir(dir, { recursive: true });
    const outPath = path.join(dir, `${task}-${now()}.json`);
    const body = `$ErrorActionPreference = 'Stop'\n$NexoOut = ${psQuote(outPath)}\n${build(args)}`;
    const direto = encode(body);
    const longo = direto.length > LIMITE_DO_COMANDO ? `${outPath}.roteiro` : null;
    if (longo) await fs.writeFile(longo, body);
    const comando = longo ? encode(lerConferido(longo, crypto.createHash('sha256').update(body).digest('hex'))) : direto;
    const launcher = `try { $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${comando}'); exit $p.ExitCode } catch { exit 1223 }`;
    const parar = aoPasso ? acompanhar(`${outPath}.passo`, aoPasso) : null;
    const response = await runPowerShell(launcher, Number.isFinite(timeout) && timeout > 0 ? timeout : TIMEOUTS[task] || 240000);
    await parar?.();
    if (longo) await fs.rm(longo, { force: true }).catch(() => {});
    let result = null;
    try { result = JSON.parse(String(await fs.readFile(outPath, 'utf8')).replace(/^﻿/, '')); } catch { /* sem resposta */ }
    await fs.rm(outPath, { force: true }).catch(() => {});
    return { declined: !result && response.code === 1223, code: response.code, result };
  };
}

module.exports = {
  LINUX_TOOLS, OPTIMIZER_LIMIT, PAWNIO, SENSOR_SERVICE, TASKS, TIMEOUTS, TOOLS, createElevator, encode,
  linuxPrivileged, netDnsBody, netIpv6Body, netMtuBody, netResetBody, optimizerBatchBody, sensorServiceBody, toolLauncher
};
