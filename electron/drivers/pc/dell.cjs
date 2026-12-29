/*
 * A lista oficial da Dell (a mesma do Dell Command Update): um índice com todos os modelos e um catálogo por modelo (SKU).
 * No catálogo, cada <Device> tem a versão do driver daquela peça e os códigos: PCIInfo (números) ou Generic/PnPInfo (o texto).
 */
'use strict';
const { X, Oem, official, text, fileNameOf, isoDay, driverVersionOf, hex4, sha256Of, displayOf, juntar } = require('./comum.cjs');

const DELL_BASE = 'https://downloads.dell.com/';
function dellUrl(pathValue) {
  const p = String(pathValue || '').trim();
  if (!p || p.startsWith('/') || p.includes(':') || p.includes('..') || p.includes('\\')) return null;
  return official(DELL_BASE + p.split('/').map((part) => encodeURIComponent(part)).join('/'), Oem.DOMAINS['dell-catalog']);
}

/** O link do catálogo do modelo (pelo SKU) dentro do índice do Dell Command Update. */
function parseDellIndex(xml, sku) {
  const want = String(sku || '').toUpperCase();
  const root = X.parseXml(xml);
  for (const group of X.walk(root, 'GroupManifest')) {
    if (!X.walk(group, 'Model').some((model) => String(model.attrs.systemID || '').toUpperCase() === want)) continue;
    return dellUrl(X.kid(group, 'ManifestInformation')?.attrs.path);
  }
  return null;
}

/** Os códigos de um PCIInfo. No áudio, a Dell escreve o codec como se fosse PCI, e no Windows ele é HDAUDIO (com o SUBSYS ao contrário). */
function doPci(pci, audio) {
  const ven = hex4(pci.attrs.vendorID);
  const dev = hex4(pci.attrs.deviceID);
  if (!ven || !dev) return [];
  const subDev = hex4(pci.attrs.subDeviceID);
  const subVen = hex4(pci.attrs.subVendorID);
  const placa = subDev && subVen && !(subDev === '0000' && subVen === '0000');
  const base = `VEN_${ven}&DEV_${dev}`;
  return [`PCI\\${base}${placa ? `&SUBSYS_${subDev}${subVen}` : ''}`, ...(audio ? [`HDAUDIO\\${base}${placa ? `&SUBSYS_${subVen}${subDev}` : ''}`] : [])];
}
function codigos(sc, audio) {
  const devices = X.walk(sc, 'Device');
  // O driver principal antes da extensão (ajuste da Dell por cima dele): a versão que o Windows mostra é a do principal.
  const ordem = [...devices.filter((d) => d.attrs.infType !== 'extension'), ...devices.filter((d) => d.attrs.infType === 'extension')];
  return ordem.flatMap((device) => [
    ...X.kids(device, 'PnPInfo').map((pnp) => pnp.attrs.pnpString), ...X.kids(device, 'Generic').map((g) => g.text),
    ...X.kids(device, 'PCIInfo').flatMap((pci) => doPci(pci, audio))
  ].map((id) => [id, device.attrs.version]));
}
function hashes(sc) {
  const achar = (alg) => X.walk(sc, 'Hash').find((h) => String(h.attrs.algorithm || '').toUpperCase() === alg)?.text;
  const sha256 = sha256Of(achar('SHA256'));
  const md5 = String(sc.attrs.hashMD5 || achar('MD5') || '').trim().toLowerCase();
  return sha256 ? { sha256 } : /^[0-9a-f]{32}$/.test(md5) ? { md5 } : {};
}

/** Os pacotes do catálogo de um modelo Dell (drivers e BIOS/firmware; apps e o resto ficam de fora). */
function parseDellCatalog(xml, { serve = null } = {}) {
  const root = X.parseXml(xml);
  const out = [];
  for (const sc of X.walk(root, 'SoftwareComponent')) {
    const type = String(X.kid(sc, 'ComponentType')?.attrs.value || '').toUpperCase();
    if (!['DRVR', 'BIOS', 'FRMW'].includes(type)) continue;
    // Só pacote que serve para Windows de 64 bits (x64): os de 32 bits e de ARM ficam de fora.
    const arches = X.walk(sc, 'OperatingSystem').map((os) => String(os.attrs.osArch || '').toLowerCase()).filter(Boolean);
    if (arches.length && !arches.includes('x64')) continue;
    const url = dellUrl(sc.attrs.path);
    const file = url && fileNameOf(url);
    const id = text(sc.attrs.packageID || sc.attrs.releaseID, 20).replace(/[^A-Za-z0-9]/g, '');
    if (!file || !id) continue;
    const category = text(X.textOf(X.kid(sc, 'Category') || sc, 'Display'), 40);
    const { alheio, ...ids } = juntar(type === 'DRVR' ? codigos(sc, /audio/i.test(category)) : [], serve);
    if (alheio) continue;
    const size = Number(sc.attrs.size);
    out.push({
      id: `dell-${id}`, source: 'dell', title: displayOf(sc) || file.fileName, category, version: text(sc.attrs.dellVersion, 20),
      driverVersion: driverVersionOf(sc.attrs.vendorVersion), date: isoDay(sc.attrs.dateTime || sc.attrs.releaseDate),
      url, fileName: file.fileName, kind: file.kind, ...(Number.isFinite(size) && size > 0 ? { size } : {}), ...hashes(sc),
      ...ids, signers: Oem.signersFor('dell'), ...(type === 'BIOS' ? { bios: true } : type === 'FRMW' ? { firmware: true } : {})
    });
  }
  return out;
}

module.exports = { parseDellIndex, parseDellCatalog };
