/*
 * O PC está esperando um reinício? (0.11.19, item 58). Só leitura, sem administrador.
 *
 * No Windows, cinco marcadores de verdade, cada um com o nome do que espera:
 *   componentes  peças do Windows instaladas pela metade (CBS RebootPending, PackagesPending, pending.xml)
 *   atualizacao  o Windows Update pediu (Auto Update\RebootRequired)
 *   nome         o nome do PC ou o domínio mudou e só vale depois
 *   instalador   um instalador MSI ou de atualização parou esperando o reinício
 *   arquivos     arquivos em uso que serão trocados na próxima vez que ligar (PendingFileRenameOperations)
 * O último é o que mais mente: o Edge deixa o próprio MicrosoftEdgeUpdate.log ali todo dia, e limpezas de pasta
 * temporária também. Isso não pede reinício e fica de fora.
 *
 * No Linux: /var/run/reboot-required (Debian e Ubuntu) ou o núcleo em uso já trocado no disco (Arch, Fedora).
 *
 * createPendingReboot({ platform, runPowerShell, fs, release }).ler() → { lido, pendente, motivos: [id], pacotes: [nome] }
 */
'use strict';

const SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$cv = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion'
$control = 'HKLM:\SYSTEM\CurrentControlSet\Control'
$o = @{}
$o.cbs = [bool]((Test-Path -LiteralPath "$cv\Component Based Servicing\RebootPending") -or (Test-Path -LiteralPath "$cv\Component Based Servicing\PackagesPending") -or (Test-Path -LiteralPath "$env:SystemRoot\WinSxS\pending.xml"))
$o.update = [bool](Test-Path -LiteralPath "$cv\WindowsUpdate\Auto Update\RebootRequired")
$o.nome = @([string](Get-ItemProperty -LiteralPath "$control\ComputerName\ActiveComputerName").ComputerName, [string](Get-ItemProperty -LiteralPath "$control\ComputerName\ComputerName").ComputerName)
$net = Get-Item -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Services\Netlogon'
$o.dominio = [bool]($net -and (@($net.GetValueNames()) -contains 'JoinDomain' -or @($net.GetValueNames()) -contains 'AvoidSpnSet'))
$o.msi = [bool](Test-Path -LiteralPath "$cv\Installer\InProgress")
$o.volatil = [int](Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Updates' -Name UpdateExeVolatile).UpdateExeVolatile
$o.trocas = @((Get-ItemProperty -LiteralPath "$control\Session Manager" -Name PendingFileRenameOperations).PendingFileRenameOperations | Select-Object -First 400 | ForEach-Object { [string]$_ })
[Console]::Out.Write(($o | ConvertTo-Json -Compress -Depth 4))`;

const EDGE = /\\MicrosoftEdgeUpdate\.log$/i;
const TEMPORARIO = /\\(?:temp|tmp)\\/i;

/** A lista vem em pares (de, para); "para" vazio é um arquivo a apagar. -> quantas trocas pedem mesmo o reinício. */
function trocasDeVerdade(lista) {
  const itens = Array.isArray(lista) ? lista.map((item) => String(item ?? '')) : [];
  let total = 0;
  for (let i = 0; i < itens.length; i += 2) {
    const [de, para = ''] = [itens[i], itens[i + 1]];
    if (!de || EDGE.test(de) || (!para && TEMPORARIO.test(de))) continue;
    total += 1;
  }
  return total;
}

function interpretar(bruto) {
  if (!bruto || typeof bruto !== 'object') return { lido: false, pendente: false, motivos: [], pacotes: [] };
  const [ativo, novo] = Array.isArray(bruto.nome) ? bruto.nome : [];
  const motivos = [
    ['componentes', bruto.cbs === true],
    ['atualizacao', bruto.update === true],
    ['nome', bruto.dominio === true || Boolean(ativo && novo && ativo.toLowerCase() !== novo.toLowerCase())],
    ['instalador', bruto.msi === true || Number(bruto.volatil) > 0],
    ['arquivos', trocasDeVerdade(bruto.trocas) > 0]
  ].filter(([, sim]) => sim).map(([id]) => id);
  return { lido: true, pendente: motivos.length > 0, motivos, pacotes: [] };
}

function createPendingReboot({ platform = process.platform, runPowerShell, fs = require('node:fs/promises'), release = () => require('node:os').release() } = {}) {
  const existe = (alvo) => fs.stat(alvo).then(() => true, () => false);

  async function noLinux() {
    const motivos = [];
    let pacotes = [];
    if (await existe('/var/run/reboot-required')) {
      motivos.push('atualizacao');
      const texto = await fs.readFile('/var/run/reboot-required.pkgs', 'utf8').catch(() => '');
      pacotes = [...new Set(texto.split('\n').map((linha) => linha.trim()).filter((nome) => /^[\w.+:-]{1,80}$/.test(nome)))].slice(0, 8);
    }
    // O núcleo em uso não tem mais a pasta de módulos, e há outro no lugar: ele foi trocado com o PC ligado.
    const nucleos = await fs.readdir('/usr/lib/modules').catch(() => []);
    if (nucleos.length && !nucleos.includes(release())) motivos.push('nucleo');
    return { lido: true, pendente: motivos.length > 0, motivos, pacotes };
  }

  async function ler() {
    if (platform === 'linux') return noLinux();
    if (platform !== 'win32') return interpretar(null);
    try { return interpretar(JSON.parse((await runPowerShell(SCRIPT, 20000)).stdout)); } catch { return interpretar(null); }
  }
  return { ler };
}

module.exports = { SCRIPT, createPendingReboot, interpretar, trocasDeVerdade };
