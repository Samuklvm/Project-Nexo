/*
 * Guarda pré-voo do teste com reinício (Evolução Avançada, item 14; 0.11.15). Antes de qualquer teste com reinício:
 *  - lê o estado do BitLocker na unidade do Windows e do Secure Boot (só leitura);
 *  - o Nexo NUNCA grava no BCD (bcdedit): a Microsoft avisa que mexer nas entradas de boot com o BitLocker ou o Secure
 *    Boot ativos pode cair na tela de recuperação. A guarda confere que nenhum ajuste do teste toca no boot; se algum
 *    tocasse, o teste seria bloqueado. A recuperação fica no RunOnce, nos clones do plano e no Diário.
 */
const { t } = require('../src/i18n.js');

const SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$o = @{}
try { $o.secureBoot = [bool](Confirm-SecureBootUEFI -ErrorAction Stop) } catch {
  # Sem administrador, o Windows só mostra o estado do Secure Boot pelo registro.
  $sb = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State' -Name UEFISecureBootEnabled).UEFISecureBootEnabled
  $o.secureBoot = if ($null -eq $sb) { $null } else { [bool]$sb }
}
try { $v = Get-BitLockerVolume -MountPoint $env:SystemDrive -ErrorAction Stop; $o.protection = [string]$v.ProtectionStatus; $o.volume = [string]$v.VolumeStatus } catch { $o.protection = $null }
if (-not $o.protection) {
  # Sem administrador, o Explorador de Arquivos ainda sabe: é ele que desenha o cadeado no ícone da unidade.
  $cadeado = 0
  try { $cadeado = (New-Object -ComObject Shell.Application).NameSpace($env:SystemDrive).Self.ExtendedProperty('System.Volume.BitLockerProtection') } catch { $cadeado = 0 }
  switch ([int]$cadeado) {
    { @(1, 3, 6) -contains $_ } { $o.protection = 'On' }
    { @(5, 8) -contains $_ } { $o.protection = 'Off'; $o.volume = 'FullyEncrypted' }
    2 { $o.protection = 'Off'; $o.volume = 'FullyDecrypted' }
  }
}
[Console]::Out.Write(($o | ConvertTo-Json -Compress))`;
const BOOT_KEY = /\\BCD|BootStatusPolicy|bcdedit|BCD00000000/i;

/** Algum ajuste do teste toca no boot? (o catálogo do Raio-X não tem nenhum; a guarda confere mesmo assim) */
function touchesBoot(changes, tweaks) {
  const byId = new Map((tweaks || []).map((tweak) => [tweak.id, tweak]));
  return (Array.isArray(changes) ? changes : []).some((change) => {
    const tweak = byId.get(change?.id);
    if (!tweak) return true; // fora do catálogo: bloqueia
    return tweak.entries.some((entry) => BOOT_KEY.test(`${entry.key}\\${entry.name}`));
  });
}

function interpret(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const secureBoot = data.secureBoot === true ? 'ativo' : data.secureBoot === false ? 'desligado' : 'desconhecido';
  const protection = String(data.protection || '');
  const bitlocker = /^(On|1)$/i.test(protection) ? 'ativo' : /^(Off|0)$/i.test(protection) ? (/FullyDecrypted/i.test(String(data.volume || '')) || !data.volume ? 'desligado' : 'suspenso') : 'desconhecido';
  return { secureBoot, bitlocker };
}

/** -> { ok, secureBoot, bitlocker, bcd, motivo } */
async function check({ runPowerShell, changes = [], tweaks = [], platform = process.platform, bitlocker = async () => null }) {
  if (platform !== 'win32') return { ok: false, secureBoot: 'desconhecido', bitlocker: 'desconhecido', bcd: 'nunca-gravado', motivo: t('lab.reinicio.testeReinicioExisteSoWindows') };
  let raw = null;
  try { raw = JSON.parse(String((await runPowerShell(SCRIPT, 20000)).stdout || '{}').trim() || '{}'); } catch { raw = null; }
  // O BitLocker só aparece para administradores: sem isso, quem lê é o serviço de ajustes.
  if (raw && !raw.protection) Object.assign(raw, (await bitlocker()) || {});
  const state = interpret(raw);
  if (touchesBoot(changes, tweaks)) return { ok: false, ...state, bcd: 'nunca-gravado', motivo: t('lab.reinicio.ajusteDesteTesteMexeriaBoot') };
  const protegido = state.bitlocker === 'ativo' || state.secureBoot === 'ativo';
  return { ok: true, ...state, bcd: 'nunca-gravado', motivo: protegido ? t('lab.reinicio.bitlockerOuSecureBootAtivos') : t('lab.reinicio.nenhumAjusteTesteTocaBoot') };
}

module.exports = { check, interpret, touchesBoot, SCRIPT, BOOT_KEY };
