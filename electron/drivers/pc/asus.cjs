/*
 * A consulta oficial da ASUS (placas-mãe e notebooks, a mesma da página de suporte da ROG). O modelo vai com hífen no lugar do
 * espaço ("PRIME-B550M-A-(WI-FI)"); com espaço, ela responde "não achei". Notebook é só o código do modelo ("G614JV").
 * Notebook traz os códigos de cada peça; placa-mãe, não (aí o casamento é por categoria e fabricante, em src/oem.js).
 */
'use strict';
const { Oem, official, text, fileNameOf, isoDay, driverVersionOf, sha256Of, juntar } = require('./comum.cjs');

const WINDOWS_11 = '52';
const WINDOWS_10 = '45';
function asusUrl(base, model, { win11 = true } = {}) {
  const m = text(model, 80).replace(/\s+/g, '-');
  if (!m) return null;
  return official(`${base}?${new URLSearchParams({ website: 'global', model: m, cpu: '', osid: win11 ? WINDOWS_11 : WINDOWS_10 })}`, Oem.DOMAINS['asus-api']);
}
const tituloDe = (value) => text(String(value ?? '').split('<')[0], 120);

/** Os drivers da consulta da ASUS (BIOS/firmware fora; programa só entra quando traz o código de uma peça). */
function parseAsus(json, { serve = null } = {}) {
  const out = [];
  for (const group of Array.isArray(json?.Result?.Obj) ? json.Result.Obj : []) {
    const category = text(group?.Name, 40);
    if (!category || /bios|firmware|manual/i.test(category)) continue;
    for (const f of Array.isArray(group?.Files) ? group.Files : []) {
      const url = official(f?.DownloadUrl?.Global, Oem.DOMAINS['asus-api']);
      const file = url && fileNameOf(url);
      const lista = (Array.isArray(f?.HardwareInfoList) ? f.HardwareInfoList : []).map((h) => [h?.hardwareid || h?.HardwareId, null]);
      if (!file || (/utilit/i.test(category) && !lista.length)) continue;
      const { alheio, ...ids } = juntar(lista, serve);
      if (alheio) continue;
      // O Id da ASUS junta números iguais em todos ("56@158@0@2@52@67@") e o nome do arquivo: o que separa é o nome.
      const id = file.fileName.replace(/\.\w+$/, '').replace(/[^A-Za-z0-9]/g, '').slice(-60);
      const version = text(f?.Version, 40);
      const sha256 = sha256Of(f?.sha256 || f?.SHA256);
      out.push({
        id: `asus-${id}`, source: 'asus', title: tituloDe(f?.Title) || file.fileName, category, version, driverVersion: driverVersionOf(version.replace(/^v/i, '')),
        date: isoDay(String(f?.ReleaseDate || '').replace(/\//g, '-')), url, fileName: file.fileName, kind: file.kind, ...(sha256 ? { sha256 } : {}),
        ...ids, signers: Oem.signersFor('asus')
      });
    }
  }
  return out;
}

module.exports = { asusUrl, parseAsus };
