/*
 * Drivers, parte 4: backup dos drivers instalados e restauração.
 *  - Backup: pnputil /export-driver * (a ferramenta do próprio Windows), numa pasta datada dentro de
 *    Documentos\Nexo\Backup de drivers. Pede administrador uma vez; nada é apagado nem trocado.
 *  - Restaurar: pnputil /add-driver <pasta>\*.inf /subdirs /install (o Windows só instala o que casar com as peças).
 *  - Só pastas com nome do próprio Nexo ("AAAA-MM-DD HHhMM"), sempre dentro da pasta de backups.
 */
'use strict';
const { psQuote } = require('./driver-signature.cjs');
const { t } = require('../src/i18n.js');

const WRITE = '$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8';
const META = 'nexo-backup.json';
const NAME = /^\d{4}-\d{2}-\d{2} \d{2}h\d{2}( \(\d{1,2}\))?$/;
const win = require('node:path').win32;

const two = (n) => String(n).padStart(2, '0');
const stampName = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}h${two(date.getMinutes())}`;
const validName = (name) => typeof name === 'string' && NAME.test(name);
/** Pasta de backup = raiz + um nome do Nexo (nada de "..", outra unidade ou rede). */
function insideRoot(dir, root) {
  if (typeof dir !== 'string' || typeof root !== 'string' || !root || dir.includes('..') || dir.startsWith('\\\\')) return false;
  const rel = win.relative(win.resolve(root), win.resolve(dir));
  return Boolean(rel) && !rel.includes('\\') && validName(rel);
}

/** A raiz dos backups: Documentos\Nexo\..., menos quando Documentos está no OneDrive ou na rede (aí, a pasta do usuário). */
function backupRootFor({ documents, home } = {}) {
  const docs = String(documents || '');
  const synced = !docs || docs.startsWith('\\\\') || /\\onedrive( - [^\\]+)?(\\|$)/i.test(docs);
  return win.join(synced ? String(home || '') : docs, 'Nexo', 'Backup de drivers');
}
// Recusa atalho de pasta (junção/link) na raiz, na pasta do Nexo e na do backup: o administrador não segue um caminho trocado.
const noReparse = (dirs) => String.raw`
  foreach ($p in @(${dirs.map(psQuote).join(', ')})) {
    if ((Test-Path -LiteralPath $p) -and (((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { $r.note = ${psQuote(t('system.drivers.backupAtalho'))}; ${WRITE}; return }
  }`;
const chain = (dir, root) => [win.dirname(win.resolve(root)), win.resolve(root), win.resolve(dir)];

function driverBackupBody({ dest, root } = {}) {
  if (!insideRoot(dest, root)) throw new Error(t('system.drivers.backupForaPastaBackupsNexo'));
  return String.raw`
$r = @{ ok = $false; code = $null; count = 0; partial = $false; note = '' }
& {
try {${noReparse(chain(dest, root))}
  New-Item -ItemType Directory -Force -Path ${psQuote(dest)} | Out-Null
  $null = & pnputil.exe /export-driver * ${psQuote(dest)}
  $r.code = [int]$LASTEXITCODE
  $r.count = @(Get-ChildItem -LiteralPath ${psQuote(dest)} -Filter '*.inf' -File -Recurse -ErrorAction SilentlyContinue).Count
  # Código diferente de 0 com drivers na pasta: o Windows exportou quase tudo (algum driver protegido ficou de fora).
  $r.ok = ($r.count -gt 0)
  $r.partial = $r.ok -and ($r.code -ne 0)
  if (-not $r.ok) { $r.note = ${psQuote(t('system.drivers.backupNaoExportou', { codigo: '{0}' }))} -f $r.code }
} catch { $r.note = $_.Exception.Message }
${WRITE}
}`;
}
// O pedaço de C# que fala com o Windows. A pasta temporária vira, só enquanto ele compila, a do administrador: é nela que o
// compilador grava. Ele tenta de novo: num Windows 11 de verdade, a pasta do compilador sumiu no meio uma vez (e não nas 25 seguintes).
const COMPILAR = String.raw`
  $temp = $env:TEMP; $tmp = $env:TMP; $env:TEMP = $work; $env:TMP = $work
  try {
    foreach ($vez in 1..3) { if (-not ('Nexo.Volta' -as [type])) { try { Add-Type -Namespace Nexo -Name Volta -MemberDefinition '[DllImport("newdev.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool DiInstallDriverW(IntPtr j, string inf, uint modo, out bool reiniciar);
[DllImport("setupapi.dll")] public static extern bool SetupSetNonInteractiveMode(bool q);
[DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint f, out uint c, out uint m);
[DllImport("user32.dll")] static extern int QueryDisplayConfig(uint f, ref uint c, byte[] a, ref uint m, byte[] b, IntPtr z);
public static int Telas() { uint c, m; if (GetDisplayConfigBufferSizes(2, out c, out m) != 0) return -1; return c == 0 ? 0 : QueryDisplayConfig(2, ref c, new byte[c * 72], ref m, new byte[m * 64 + 64], IntPtr.Zero) == 0 ? (int)c : -1; }' } catch { if ($vez -eq 3) { throw }; Start-Sleep -Milliseconds 500 } } }
  } finally { $env:TEMP = $temp; $env:TMP = $tmp }`;
// O Windows recusa um driver mais antigo que o atual; à força, vale o da pasta (DiInstallDriverW, da própria Microsoft).
// Os pacotes entram todos antes, e só o driver principal é instalado à força: extensões e componentes vêm atrás dele.
const forcar = (pasta) => String.raw`${COMPILAR}
  $null = [Nexo.Volta]::SetupSetNonInteractiveMode($true)
  $de = ${pasta}
  $null = & pnputil.exe /add-driver (Join-Path $de '*.inf') /subdirs
  $feitos = 0
  foreach ($inf in @(Get-ChildItem -LiteralPath $de -Filter '*.inf' -File -Recurse)) {
    if ((Get-Content -LiteralPath $inf.FullName -Raw) -match '(?im)^\s*Class\s*=\s*"?(Extension|SoftwareComponent)\b') { continue }
    $reiniciar = $false
    if ([Nexo.Volta]::DiInstallDriverW([IntPtr]::Zero, $inf.FullName, 2, [ref]$reiniciar)) { $feitos += 1; if ($reiniciar) { $r.restart = $true } }
    else { $r.code = [Runtime.InteropServices.Marshal]::GetLastWin32Error() }
  }
  $r.ok = $feitos -gt 0
  if (-not $r.ok) { $r.note = ${psQuote(t('system.drivers.windowsRecusouVolta', { codigo: '{0}' }))} -f $r.code }`;
const SO_O_QUE_MELHORA = String.raw`
  $null = & pnputil.exe /add-driver (Join-Path $work '*.inf') /subdirs /install
  $r.code = [int]$LASTEXITCODE
  $r.ok = @(0, 3010) -contains $r.code
  if ($r.code -eq 259) { $r.nothing = $true }
  elseif (-not $r.ok) { $r.note = "o Windows recusou a restauração (código $($r.code))" }`;
function driverRestoreBody({ dir, root, forcar: aForca = false } = {}) {
  if (!insideRoot(dir, root)) throw new Error(t('system.drivers.restauracaoForaPastaBackupsNexo'));
  return String.raw`
$r = @{ ok = $false; code = $null; nothing = $false; note = '' }
& {
$work = Join-Path (Join-Path $env:SystemRoot 'Temp') ('Nexo-restore-' + [guid]::NewGuid().ToString('N'))
try {${noReparse(chain(dir, root))}
  # Copia para uma pasta que só o sistema e os administradores mexem: ninguém troca um arquivo depois da conferência.
  $acl = New-Object System.Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($sidText in @('S-1-5-18', 'S-1-5-32-544')) {
    $sid = New-Object System.Security.Principal.SecurityIdentifier($sidText)
    $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
  }
  [System.IO.Directory]::CreateDirectory($work, $acl) | Out-Null
  $src = (Resolve-Path -LiteralPath ${psQuote(dir)}).ProviderPath
  foreach ($f in @(Get-ChildItem -LiteralPath $src -File -Recurse -Force | Where-Object { ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 })) {
    $to = Join-Path $work $f.FullName.Substring($src.Length).TrimStart('\')
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
    [System.IO.File]::Copy($f.FullName, $to, $false)
  }
  $cats = @(Get-ChildItem -LiteralPath $work -Filter '*.cat' -File -Recurse)
  if ($cats.Count -eq 0) { $r.note = ${psQuote(t('system.drivers.backupSemAssinados'))}; ${WRITE}; return }
  foreach ($cat in $cats) {
    if ((Get-AuthenticodeSignature -LiteralPath $cat.FullName).Status -ne 'Valid') { $r.note = ${psQuote(t('system.drivers.backupDriverSemAssinatura', { nome: '{0}' }))} -f $cat.Name; ${WRITE}; return }
  }
${aForca === true ? forcar('$work') : SO_O_QUE_MELHORA}
} catch { $r.note = $_.Exception.Message } finally { if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue } }
${WRITE}
}`;
}

/**
 * Os pacotes que as peças usam agora, guardados dentro da janela de administrador da instalação. Falhar aqui não segura nada.
 * `vigiar` (placa de vídeo): exporta para a pasta do administrador, que serve à volta automática, e de lá copia para Documentos.
 */
function guardarAnterior({ dest, root, infs, vigiar = false } = {}) {
  if (!insideRoot(dest, root) || !Array.isArray(infs) || !infs.every((inf) => /^oem\d{1,5}\.inf$/i.test(inf))) throw new Error(t('system.drivers.backupForaPastaBackupsNexo'));
  return String.raw`
  try {
    $trocadas = @(${chain(dest, root).map(psQuote).join(', ')}) | Where-Object { (Test-Path -LiteralPath $_) -and ((Get-Item -LiteralPath $_ -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) }
    if (-not $trocadas) {
      foreach ($i in @(${infs.map(psQuote).join(', ')})) {
        $destino = Join-Path ${vigiar === true ? "(Join-Path $work 'antes')" : psQuote(dest)} $i.Replace('.inf', '')
        New-Item -ItemType Directory -Force -Path $destino | Out-Null
        $null = & pnputil.exe /export-driver $i $destino
      }${vigiar === true ? `
      New-Item -ItemType Directory -Force -Path ${psQuote(dest)} | Out-Null
      Copy-Item -Path (Join-Path $work 'antes\\*') -Destination ${psQuote(dest)} -Recurse -Force` : ''}
    }
  } catch {}`;
}

function createDriverBackups({ fs, path, root, elevate, openPath = async () => '', now = () => Date.now() } = {}) {
  const base = () => root();
  async function freeName() {
    const stamp = stampName(new Date(now()));
    for (let n = 1; n < 50; n += 1) {
      const name = n === 1 ? stamp : `${stamp} (${n})`;
      try { await fs.stat(path.join(base(), name)); } catch { return name; }
    }
    throw new Error(t('system.drivers.muitosBackupsMesmoMinuto'));
  }
  async function create() {
    await fs.mkdir(base(), { recursive: true });
    const name = await freeName();
    const dest = path.join(base(), name);
    let answer;
    try { answer = await elevate('driver-backup', { dest, root: base() }); } catch (error) { return { ok: false, name: null, count: 0, note: String(error?.message || t('system.drivers.naoConseguiFazerBackup')).slice(0, 200) }; }
    if (answer?.declined) return { ok: false, name: null, count: 0, note: t('system.drivers.voceRecusouPermissaoAdministrador') };
    const r = answer?.result;
    if (!r?.ok) {
      await fs.rm(dest, { recursive: true, force: true }).catch(() => {});
      return { ok: false, name: null, count: 0, note: String(r?.note || t('system.drivers.backupNaoTerminou')).slice(0, 200) };
    }
    const count = Number.isInteger(r.count) ? r.count : 0;
    await fs.writeFile(path.join(dest, META), JSON.stringify({ at: now(), count })).catch(() => {});
    return { ok: true, name, count, note: r.partial ? t('system.drivers.windowsNaoDeixouCopiarAlguns') : '' };
  }
  async function list() {
    const names = (await fs.readdir(base()).catch(() => [])).filter(validName);
    const out = [];
    for (const name of names) {
      let meta = null;
      try { meta = JSON.parse(await fs.readFile(path.join(base(), name, META), 'utf8')); } catch { meta = null; }
      let at = Number(meta?.at);
      if (!Number.isFinite(at)) { try { at = (await fs.stat(path.join(base(), name))).mtimeMs; } catch { at = 0; } }
      out.push({ name, at, count: Number.isInteger(meta?.count) ? meta.count : null });
    }
    return out.toSorted((a, b) => b.at - a.at).slice(0, 20);
  }
  async function existing(name) {
    if (!validName(name)) throw new Error(t('system.drivers.esseBackupNaoExiste'));
    const dir = path.join(base(), name);
    try { if (!(await fs.stat(dir)).isDirectory()) throw new Error('x'); } catch { throw new Error(t('system.drivers.esseBackupNaoExiste')); }
    return dir;
  }
  async function restore(name) {
    const dir = await existing(name);
    let answer;
    try { answer = await elevate('driver-restore', { dir, root: base() }); } catch (error) { return { ok: false, restart: false, note: String(error?.message || t('system.drivers.naoConseguiRestaurar')).slice(0, 200) }; }
    if (answer?.declined) return { ok: false, restart: false, note: t('system.drivers.voceRecusouPermissaoAdministrador') };
    const r = answer?.result;
    if (r?.nothing) return { ok: false, restart: false, nothing: true, note: t('system.drivers.nadaMudouWindowsJaUsa') };
    if (!r?.ok) return { ok: false, restart: false, note: String(r?.note || t('system.drivers.restauracaoNaoTerminou')).slice(0, 200) };
    return { ok: true, restart: r.code === 3010, note: '' };
  }
  async function open(name) {
    const dir = await existing(name);
    await openPath(dir);
    return { ok: true };
  }
  return { create, list, restore, open };
}

module.exports = { createDriverBackups, COMPILAR, forcar, guardarAnterior, backupRootFor, driverBackupBody, driverRestoreBody, stampName, validName, insideRoot, META };
