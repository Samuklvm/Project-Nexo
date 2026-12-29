/*
 * A lista oficial da HP (a mesma do HP Image Assistant: linhas empresariais): um arquivo por placa-mãe e versão do Windows.
 * O servidor só responde ao nome todo em minúsculas ("81c5_64_11.0.24h2.cab"). Dentro, <Devices> diz, para cada peça, a versão
 * do driver e o número do pacote (UpdateInfo IdRef); os pacotes vêm depois, em <Solutions>.
 */
'use strict';
const { X, Oem, official, text, fileNameOf, isoDay, driverVersionOf, sha256Of, juntar } = require('./comum.cjs');

// Do mais novo para o mais antigo (o 26H1 só sai em PC novo e tem número maior que o do 26H2).
const HP_RELEASES = {
  11: [[28000, '26h1'], [26300, '26h2'], [26200, '25h2'], [26100, '24h2'], [22631, '23h2'], [22621, '22h2'], [22000, '21h2']],
  10: [[19045, '22h2'], [19044, '21h2'], [19043, '21h1'], [0, '2009']]
};
/** Os endereços a tentar: o Windows deste PC e todos os de baixo (a HP demora a publicar o mais novo e para nos PCs antigos). */
function hpRefCandidates(base, platform, { build } = {}) {
  const code = String(platform || '').toLowerCase();
  if (!/^[0-9a-f]{4}$/.test(code)) return [];
  const b = Number(build) || 0;
  const os = b >= 22000 ? 11 : 10;
  return HP_RELEASES[os].filter(([min]) => b >= min).map(([, release]) => official(`${base}${code}/${code}_64_${os}.0.${release}.cab`, Oem.DOMAINS['hpia-ref'])).filter(Boolean);
}

/** Número do pacote → [[código, versão do driver], ...]. */
function pecasPorPacote(root) {
  const mapa = new Map();
  for (const device of X.walk(root, 'Device')) {
    const id = X.textOf(device, 'DeviceId');
    if (!id) continue;
    for (const ref of X.walk(device, 'UpdateInfo')) {
      const pacote = String(ref.attrs.IdRef || '');
      if (!pacote) continue;
      if (!mapa.has(pacote)) mapa.set(pacote, []);
      mapa.get(pacote).push([id, X.textOf(device, 'DriverVersion')]);
    }
  }
  return mapa;
}

/** Os SoftPaqs de driver e de BIOS/firmware do arquivo de referência (software e o resto ficam de fora). */
function parseHpRef(xml, { serve = null } = {}) {
  const root = X.parseXml(xml);
  const pecas = pecasPorPacote(root);
  const out = [];
  for (const ui of X.walk(root, 'UpdateInfo')) {
    const category = X.textOf(ui, 'Category');
    const driver = /^driver/i.test(category);
    const bios = /^bios/i.test(category);
    const firmware = /^firmware/i.test(category);
    if (!driver && !bios && !firmware) continue;
    const raw = X.textOf(ui, 'Url');
    const url = official(/^https:\/\//i.test(raw) ? raw : `https://${raw}`, Oem.DOMAINS['hpia-ref']);
    const file = url && fileNameOf(url);
    const numero = X.textOf(ui, 'Id');
    const id = numero.replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
    if (!file || !id) continue;
    const { alheio, ...ids } = juntar(driver ? pecas.get(numero) || [] : [], serve);
    if (alheio) continue;
    const version = text(X.textOf(ui, 'Version'), 40);
    const size = Number(X.textOf(ui, 'Size'));
    const sha256 = sha256Of(X.textOf(ui, 'SHA256'));
    const dash = category.indexOf('-');
    out.push({
      id: `hp-${id}`, source: 'hp', title: text(X.textOf(ui, 'Name'), 120) || file.fileName, category: text(dash >= 0 ? category.slice(dash + 1) : category, 40),
      version, driverVersion: driverVersionOf(version.split(' ')[0]), date: isoDay(X.textOf(ui, 'DateReleased')), url, fileName: file.fileName, kind: file.kind,
      ...(Number.isFinite(size) && size > 0 ? { size } : {}), ...(sha256 ? { sha256 } : {}), ...ids,
      signers: Oem.signersFor('hp'), ...(bios ? { bios: true } : firmware ? { firmware: true } : {})
    });
  }
  return out;
}

module.exports = { hpRefCandidates, parseHpRef };
