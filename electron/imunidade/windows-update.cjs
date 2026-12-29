/*
 * Imunidade · a história do Windows Update (0.11.21, itens 41 e 46). Só leitura, sem administrador:
 *
 *  - o registro do sistema (WindowsUpdateClient: 19 instalou, 20 falhou, 43 começou a instalar, 44 começou a baixar) e o
 *    da manutenção automática (TaskScheduler/Maintenance: 808, uma tarefa pede para acordar o PC);
 *  - o fim do CBS.log, onde o Windows escreve o erro de verdade. Dele saem só a hora e o código, nunca o texto.
 *
 * E os dois scripts de adiar e voltar atrás, sempre a pedido da pessoa: o Nexo nunca desliga o Windows Update.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { ANTIVIRUS, DA_LOJA } = require('../system/drift-guardian.cjs');
const { list, num, text } = require('./base.cjs');

const CBS_FIM = 512 * 1024;
const MAX_EVENTOS = 600;

const HISTORICO_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Ms($d) { return ([DateTimeOffset]$d).ToUnixTimeMilliseconds() }
$since = (Get-Date).AddDays(-35)
$wu = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WindowsUpdateClient'; Id = 19, 20, 43, 44; StartTime = $since } -MaxEvents 500 | ForEach-Object {
  $h = @{}
  foreach ($d in @(([xml]$_.ToXml()).Event.EventData.Data)) { if ($d.Name) { $h[[string]$d.Name] = [string]$d.'#text' } }
  @{ id = [int]$_.Id; t = (Ms $_.TimeCreated); n = $h['updateTitle']; g = $h['updateGuid']; e = $h['errorCode'] }
})
$man = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-TaskScheduler/Maintenance'; Id = 808; StartTime = $since } -MaxEvents 200 | ForEach-Object { @{ t = (Ms $_.TimeCreated); n = [string]$_.Properties[0].Value } })
@{ wu = $wu; manutencao = $man } | ConvertTo-Json -Compress -Depth 4
`;

/** Adiar o Windows Update por NEXO_HOURS horas (1 a 8), guardando os valores de antes (JSON na saída). */
const PAUSE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$h = [int]$env:NEXO_HOURS
if ($h -lt 1 -or $h -gt 8) { throw 'horas' }
$k = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
$names = @('PauseUpdatesStartTime','PauseUpdatesExpiryTime','PauseFeatureUpdatesStartTime','PauseFeatureUpdatesEndTime','PauseQualityUpdatesStartTime','PauseQualityUpdatesEndTime')
$before = @{}
$p = Get-ItemProperty $k
foreach ($n in $names) { $v = $p.$n; if ($null -ne $v) { $before[$n] = [string]$v } }
$now = (Get-Date).ToUniversalTime()
$s = $now.ToString('yyyy-MM-ddTHH:mm:ssZ'); $e = $now.AddHours($h).ToString('yyyy-MM-ddTHH:mm:ssZ')
foreach ($n in $names) { Set-ItemProperty -Path $k -Name $n -Value ($(if ($n -match 'Start') { $s } else { $e })) -Type String }
@{ ok = $true; before = $before; until = $e } | ConvertTo-Json -Compress
`;
/** Desfaz: volta cada valor ao de antes (o que não existia é apagado). Os valores vêm por NEXO_BEFORE (JSON conferido). */
const UNPAUSE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$k = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
$names = @('PauseUpdatesStartTime','PauseUpdatesExpiryTime','PauseFeatureUpdatesStartTime','PauseFeatureUpdatesEndTime','PauseQualityUpdatesStartTime','PauseQualityUpdatesEndTime')
$b = $env:NEXO_BEFORE | ConvertFrom-Json
foreach ($n in $names) {
  $v = $b.$n
  if ($null -ne $v -and ([string]$v) -match '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$') { Set-ItemProperty -Path $k -Name $n -Value ([string]$v) -Type String }
  else { Remove-ItemProperty -Path $k -Name $n -ErrorAction SilentlyContinue }
}
@{ ok = $true } | ConvertTo-Json -Compress
`;


const TIPOS = { 19: 'instalou', 20: 'falhou', 43: 'comecou', 44: 'baixou' };
/** "0x80070643", "2147944003" ou "-2147023293" → "0x80070643"; o resto → null. */
function codigoDe(valor) {
  const cru = String(valor ?? '').trim();
  if (!/^(0x[0-9a-f]{1,8}|-?\d{1,10})$/i.test(cru)) return null;
  const n = Number(cru) >>> 0;
  return n ? `0x${n.toString(16).padStart(8, '0')}` : null;
}
function atualizacao(e) {
  const nome = text(e.n, 120);
  const tipo = TIPOS[e.id];
  if (!tipo || !nome || ANTIVIRUS.test(nome) || DA_LOJA.test(nome)) return null;
  const kb = /\bKB\d{6,8}\b/i.exec(nome)?.[0].toUpperCase();
  return { at: num(e.t, 0), tipo, chave: kb || text(e.g, 40) || nome, nome: kb || nome, ...(tipo === 'falhou' ? { codigo: codigoDe(e.e) } : {}) };
}
/** O que o script leu → { eventos, acordam }: definições do antivírus e apps da Loja ficam de fora. */
function interpretar(raw) {
  return {
    eventos: list(raw?.wu).slice(0, MAX_EVENTOS).map(atualizacao).filter((e) => e?.at),
    acordam: new Set(list(raw?.manutencao).slice(0, 200).map((e) => text(e.n, 160)).filter(Boolean)).size
  };
}

/** Uma linha de erro do CBS.log → { at, codigo }, ou null. A hora do arquivo é a do relógio do PC. */
function linhaDoCbs(linha) {
  const inicio = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d), Error\b/.exec(linha);
  const codigo = inicio && /\bHRESULT = (0x[0-9a-f]{8})\b/i.exec(linha.slice(0, 2000))?.[1].toLowerCase();
  if (!codigo) return null;
  const [ano, mes, dia, h, min, s] = inicio.slice(1).map(Number);
  return { at: new Date(ano, mes - 1, dia, h, min, s).getTime(), codigo };
}
async function lerCbs(arquivo) {
  let aberto = null;
  try {
    aberto = await fs.promises.open(arquivo, 'r');
    const { size } = await aberto.stat();
    const bloco = Buffer.alloc(Math.min(size, CBS_FIM));
    await aberto.read(bloco, 0, bloco.length, size - bloco.length);
    return bloco.toString('utf8').split('\n').map(linhaDoCbs).filter(Boolean).slice(-200);
  } catch { return []; } finally { await aberto?.close().catch(() => {}); } // sem permissão: fica só o código do Windows Update
}

/** ler() → { eventos, acordam, cbs }. rodar(script) → o JSON que ele escreveu, ou null. */
function createHistoricoDoUpdate({ rodar, windir }) {
  async function ler() {
    const { eventos, acordam } = interpretar(await rodar(HISTORICO_SCRIPT));
    const cbs = eventos.some((e) => e.tipo === 'falhou') ? await lerCbs(path.join(windir, 'Logs', 'CBS', 'CBS.log')) : [];
    return { eventos, acordam, cbs };
  }
  return { ler };
}

module.exports = { HISTORICO_SCRIPT, PAUSE_SCRIPT, UNPAUSE_SCRIPT, codigoDe, createHistoricoDoUpdate, interpretar, lerCbs, linhaDoCbs };
