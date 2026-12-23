/*
 * Dev Drive (v0.11.21, item 5): um disco do Windows 11 feito para código e pacotes. Só leitura: diz quais existem, se o Windows
 * confia neles e se o antivírus está no modo rápido, que só vale com as duas coisas. Criar um pede espaço vazio, e um disco que já
 * tem arquivos não vira Dev Drive sem ser apagado: por isso o Nexo só orienta. learn.microsoft.com/windows/dev-drive
 *
 *   ver() → { drives: [{ letra, tamanho, confiavel }], defender: { rapido, antigo }, empresa, cabe } ou null se o Windows não respondeu
 *     rapido   true, false ou null (não disse);  antigo  o antivírus é anterior ao modo rápido
 *     empresa  o PC tem o Defender for Endpoint: quem decide os filtros é quem cuida dos PCs da empresa
 *     cabe     este Windows e a memória aceitam um Dev Drive
 */
'use strict';

const EH_DEV = 0x2000;
const EH_CONFIAVEL = 0x4000;
const TAMANHO_MIN = 50e9;
const RAM_MIN = 7.5 * 1073741824; // "8 GB": o Windows conta um pouco menos, porque parte fica com a placa de vídeo
const BUILD_MIN = 22621;
const ANTIVIRUS_MIN = [4, 18, 2303, 8];

/** Só valores, sem texto do Windows: vale em qualquer idioma. */
const DEFENDER = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$p = Get-MpPreference; $s = Get-MpComputerStatus',
  "[Console]::Out.Write((@{ modo = [string]$p.PerformanceModeStatus; versao = [string]$s.AMProductVersion; tempoReal = [bool]$s.RealTimeProtectionEnabled; empresa = ((Get-Service Sense).Status -eq 'Running') } | ConvertTo-Json -Compress))"
].join('; ');

const ler = (texto) => { try { return JSON.parse(String(texto).trim()); } catch { return null; } };

function anterior(versao) {
  const partes = String(versao || '').split('.').map(Number);
  if (partes.length < 4 || partes.some((n) => !Number.isInteger(n))) return null;
  const i = partes.findIndex((n, posicao) => n !== ANTIVIRUS_MIN[posicao]);
  return i >= 0 && i < 4 && partes[i] < ANTIVIRUS_MIN[i];
}

/** PerformanceModeStatus: 1 (ou "Enabled") ligado, 0 (ou "Disabled") desligado. */
function modoRapido(valor) {
  if (/^(1|enabled)$/i.test(valor)) return true;
  return /^(0|disabled)$/i.test(valor) ? false : null;
}

function doColetor(stdout) {
  const lista = ler(stdout);
  if (!Array.isArray(lista)) return null;
  return lista.filter((v) => /^[A-Z]$/i.test(v?.letra) && Number.isInteger(v.marcas) && v.marcas & EH_DEV)
    .map((v) => ({ letra: v.letra, tamanho: Number(v.tamanho) || 0, confiavel: Boolean(v.marcas & EH_CONFIAVEL) }));
}

function createDevDrive({ coletor, powershell, ram, build }) {
  async function ver() {
    const drives = doColetor(await coletor().catch(() => ''));
    if (!drives) return null;
    const lido = drives.length ? ler(await powershell(DEFENDER).catch(() => '')) : null; // sem Dev Drive, o antivírus não importa
    return {
      drives, empresa: lido?.empresa === true, cabe: build >= BUILD_MIN && ram >= RAM_MIN,
      defender: { rapido: lido?.tempoReal ? modoRapido(lido.modo) : null, antigo: anterior(lido?.versao) === true }
    };
  }
  return { ver };
}

module.exports = { createDevDrive, doColetor, DEFENDER, TAMANHO_MIN };
