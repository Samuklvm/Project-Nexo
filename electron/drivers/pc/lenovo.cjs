/*
 * A lista oficial da Lenovo (a mesma do Lenovo System Update): um catálogo por tipo de máquina, com um descritor por pacote.
 * No descritor, só <DetectInstall> diz a versão que o pacote instala. <SeverityOverride> e <Dependencies> também têm <Version>,
 * mas com outro sentido ("0.1^" = qualquer versão).
 */
'use strict';
const { X, Oem, official, text, fileNameOf, isoDay, driverVersionOf, sha256Of, juntar } = require('./comum.cjs');

const DOMINIOS = Oem.DOMAINS['lenovo-catalog'];
/** "1.2.3^" (esta ou mais nova) e "1.2.3^9.0" (entre as duas) → "1.2.3". */
const versaoDe = (value) => driverVersionOf(String(value || '').split(/[\^~]/)[0]);

function lenovoCatalogUrl(base, type, win11) {
  const t = String(type || '').toUpperCase();
  return /^[0-9A-Z]{4}$/.test(t) ? official(`${base}${t}_${win11 ? 'Win11' : 'Win10'}.xml`, DOMINIOS) : null;
}
/** Os endereços a tentar: PC que já veio com o Windows 10 às vezes só tem a lista dele. */
const lenovoCatalogUrls = (base, type, win11) => (win11 ? [true, false] : [false]).map((w) => lenovoCatalogUrl(base, type, w)).filter(Boolean);

/** Os descritores de pacote do catálogo do tipo de máquina (no máximo 120). */
function parseLenovoCatalog(xml) {
  const root = X.parseXml(xml);
  const out = [];
  for (const pkg of X.walk(root, 'package')) {
    const url = official(X.textOf(pkg, 'location'), DOMINIOS);
    if (url && /\.xml$/i.test(new URL(url).pathname)) out.push({ url, category: text(X.textOf(pkg, 'category'), 40) });
    if (out.length >= 120) break;
  }
  return out;
}

/** [[código, versão], ...]: primeiro os da regra que confere a instalação, depois os outros. O que está em <Not> diz onde o pacote NÃO serve. */
function codigos(root) {
  const pares = [];
  const catar = (nodes, instala, versao = null) => {
    for (const node of nodes || []) {
      if (/^not$/i.test(node.name)) continue;
      if (/^(_pnpid|hardwareid)$/i.test(node.name)) pares.push([node.text, versao]);
      catar(node.children, instala, instala && /^_driver$/i.test(node.name) ? versaoDe(X.textOf(node, 'Version')) : versao);
    }
  };
  const regra = (node) => node.name === 'DetectInstall';
  catar((root.children || []).filter(regra), true);
  catar((root.children || []).filter((node) => !regra(node)), false);
  return pares;
}

/** Um descritor de pacote da Lenovo (o instalador fica na mesma pasta do descritor). */
function parseLenovoPackage(xml, descriptorUrl, category = '', { serve = null } = {}) {
  const where = official(descriptorUrl, DOMINIOS);
  if (!where) return null;
  const root = X.parseXml(xml);
  const type = String(X.kid(root, 'PackageType')?.attrs.type || '');
  if (type === '1') return null; // aplicativo, não driver
  const fileNode = X.kid(X.kid(X.kid(root, 'Files'), 'Installer'), 'File');
  const name = X.textOf(fileNode, 'Name');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/.test(name)) return null;
  const url = official(new URL(name, where).href, DOMINIOS);
  const file = url && fileNameOf(url);
  const id = String(root.attrs.id || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
  if (!file || !id) return null;
  const size = Number(X.textOf(fileNode, 'Size'));
  const sha256 = sha256Of(X.textOf(fileNode, 'CRC'));
  // Tipo 3 = BIOS; tipo 4 = firmware (Thunderbolt, SSD, dock...): firmware nunca vira o aviso de BIOS.
  const bios = type === '3' || /bios|uefi/i.test(category);
  const firmware = !bios && (type === '4' || /firmware/i.test(category));
  const pares = codigos(root);
  const { alheio, ...ids } = juntar(pares, bios || firmware ? null : serve);
  if (alheio) return null;
  const versoes = [...new Set(pares.map(([, v]) => v).filter(Boolean))];
  return {
    id: `lenovo-${id}`, source: 'lenovo', title: text((X.walk(root, 'Desc')[0] || {}).text, 120) || file.fileName, category: text(category, 40),
    // Uma versão só para todas as peças: é a do driver. Várias: a de cada peça fica em `versions`.
    version: text(root.attrs.version, 40), driverVersion: versoes.length === 1 ? versoes[0] : driverVersionOf(root.attrs.version),
    date: isoDay(X.textOf(root, 'ReleaseDate')), url, fileName: file.fileName, kind: file.kind, ...(Number.isFinite(size) && size > 0 ? { size } : {}),
    ...(sha256 ? { sha256 } : {}), ...ids, signers: Oem.signersFor('lenovo'), ...(bios ? { bios: true } : firmware ? { firmware: true } : {})
  };
}

module.exports = { lenovoCatalogUrl, lenovoCatalogUrls, parseLenovoCatalog, parseLenovoPackage };
