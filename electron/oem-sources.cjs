/*
 * Drivers do fabricante do PC/placa-mãe: a lista de fontes e o formato de cada catálogo oficial.
 *  - A lista (docs/drivers/fontes.json no GitHub, com cópia no app) só escolhe entre os tipos e domínios que o app já
 *    conhece (src/oem.js): uma lista adulterada não consegue apontar para outro site nem trocar assinantes.
 *  - Cada formato vira a mesma coisa: Package { id, source, title, category, version, driverVersion?, date, url,
 *    fileName, size?, md5?|sha256?, hardwareIds, versions?, kind, signers, bios? }. Cada leitor fica em electron/drivers/pc/.
 *  - Tudo o que vem da internet é dado não confiável: link só https e só do domínio do tipo; nome de arquivo limpo.
 */
'use strict';
const Oem = require('../src/oem.js');
const { fileNameOf, official, pecasDoPc } = require('./drivers/pc/comum.cjs');
const Dell = require('./drivers/pc/dell.cjs');
const Hp = require('./drivers/pc/hp.cjs');
const Lenovo = require('./drivers/pc/lenovo.cjs');
const Asus = require('./drivers/pc/asus.cjs');

const REMOTE_LIST = 'https://raw.githubusercontent.com/Samuklvm/Project-Nexo/main/docs/drivers/fontes.json';
// Fonte que o app conhece → o único tipo que ela pode ter (ou 'site-only', para desligar o download dela).
const KNOWN = Object.freeze({ dell: 'dell-catalog', hp: 'hpia-ref', lenovo: 'lenovo-catalog', asus: 'asus-api', msi: 'site-only', gigabyte: 'site-only', asrock: 'site-only', acer: 'site-only' });
const URL_FIELD = Object.freeze({ 'dell-catalog': 'index', 'hpia-ref': 'base', 'lenovo-catalog': 'base', 'asus-api': 'url' });

/** A lista de fontes validada (ou null se nada servir). */
function parseSourceList(raw) {
  let json = raw;
  if (typeof raw === 'string') { try { json = JSON.parse(raw); } catch { return null; } }
  if (!json || typeof json !== 'object' || !json.sources || typeof json.sources !== 'object' || Array.isArray(json.sources)) return null;
  const sources = {};
  for (const [id, entry] of Object.entries(json.sources)) {
    if (!Object.prototype.hasOwnProperty.call(KNOWN, id) || !entry || typeof entry !== 'object') continue;
    const type = String(entry.type || '');
    if (type === 'site-only') { sources[id] = { type }; continue; }
    if (type !== KNOWN[id]) continue;
    const field = URL_FIELD[type];
    const url = official(entry[field], Oem.DOMAINS[type]);
    if (url) sources[id] = { type, [field]: url };
  }
  const disabled = (Array.isArray(json.disabled) ? json.disabled : []).filter((id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(sources, id));
  const version = Number.isInteger(json.version) && json.version > 0 ? json.version : 1;
  return Object.keys(sources).length ? { version, sources, disabled } : null;
}

/* ---------------- Outras marcas: a página de suporte do modelo exato ---------------- */
function supportUrlFor(id, key, mobile = false) {
  const k = String(key || '').trim();
  if (!/^[A-Za-z0-9 ()+._-]{2,80}$/.test(k)) return null;
  if (id === 'msi' && !mobile) {
    // "MAG B550 TOMAHAWK (MS-7C91)" → "MAG-B550-TOMAHAWK" (sem regex com retrocesso: o SonarCloud acusa).
    const cut = k.toUpperCase().indexOf('(MS-');
    const parts = (cut >= 0 ? k.slice(0, cut) : k).split(/[^A-Za-z0-9]/).filter(Boolean);
    const slug = parts.join('-');
    return slug ? `https://www.msi.com/Motherboard/${slug}/support` : null;
  }
  return null;
}

module.exports = { REMOTE_LIST, KNOWN, parseSourceList, official, fileNameOf, pecasDoPc, supportUrlFor, ...Dell, ...Hp, ...Lenovo, ...Asus };
