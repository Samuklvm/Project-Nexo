/*
 * O que os leitores de lista dos fabricantes de PC (Dell, HP, Lenovo e ASUS, nesta pasta) usam em comum.
 * Tudo o que vem da internet é dado não confiável: link só https e só no servidor oficial do tipo; nome de arquivo limpo.
 */
'use strict';
const X = require('../../xml-lite.cjs');
const Oem = require('../../../src/oem.js');

function official(value, domains) {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    // Servidor exato: subdomínio de um servidor oficial não vale (um subdomínio esquecido não vira fonte de driver).
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && domains.includes(host) ? url.href : null;
  } catch { return null; }
}
const text = (value, max = 120) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

const KINDS = { exe: 'exe', msi: 'msi', zip: 'zip', cab: 'cab' };
/** Nome de arquivo seguro a partir do fim da URL (extensão em minúsculas, só letras, números, ponto, _ e -). */
function fileNameOf(url) {
  let base = '';
  try { base = decodeURIComponent(new URL(url).pathname.split('/').pop() || ''); } catch { base = ''; }
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  if (!KINDS[ext]) return null;
  const stem = base.slice(0, dot).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 100);
  return stem ? { fileName: `${stem}.${ext}`, kind: KINDS[ext] } : null;
}
const isoDay = (value) => {
  const v = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
};
const driverVersionOf = (value) => (/^\d{1,9}(\.\d{1,9}){1,3}$/.test(String(value || '').trim()) ? String(value).trim() : null);
const hex4 = (value) => (/^[0-9A-Fa-f]{4}$/.test(String(value || '')) ? String(value).toUpperCase() : null);
const sha256Of = (value) => (/^[0-9a-f]{64}$/i.test(String(value || '').trim()) ? String(value).trim().toLowerCase() : null);
const displayOf = (node) => text(X.textOf(X.kid(node, 'Name') || node, 'Display'), 120);

/* ---------------- Códigos de hardware ---------------- */
// Um pacote da ASUS chega a trazer 11 mil códigos: guarda só os das peças deste PC (e nenhum se perde por corte).
const MAX_IDS = 200;
/** A parte do código que mais separa uma peça da outra ("DEV_8125", "PID_0033", "INTC1055"). */
const chave = (id) => {
  const partes = id.slice(id.indexOf('\\') + 1).split('&');
  return partes.find((p) => /^(DEV|PID)_/.test(p)) || partes[0];
};
/** As peças deste PC, prontas para perguntar "este código é de alguma delas?". Sem peças, vale tudo. */
function pecasDoPc(devices) {
  if (!Array.isArray(devices)) return null;
  const porChave = new Map();
  const todos = [...new Set(devices.flatMap((d) => (Array.isArray(d?.hwids) ? d.hwids : [])).map((id) => Oem.normalizeHwid(id)).filter(Boolean))];
  for (const id of todos) { const k = chave(id); porChave.set(k, [...(porChave.get(k) || []), id]); }
  return (id) => ((id.endsWith('*') ? todos : porChave.get(chave(id))) || []).some((peca) => Oem.hwidRank(peca, id) > 0);
}
/**
 * pares: [[código, versão do driver daquela peça], ...], na ordem do fabricante. Devolve { hardwareIds, versions? }: um pacote com
 * vários drivers dentro (chipset, câmera, áudio) tem uma versão para cada peça. `alheio` = tem códigos, nenhum deste PC.
 */
function juntar(pares, serve = null) {
  const versions = new Map();
  let algum = false;
  for (const [bruto, versao] of pares) {
    const id = Oem.normalizeHwid(bruto);
    if (!id) continue;
    algum = true;
    if (versions.size >= MAX_IDS || (serve && !versions.has(id) && !serve(id))) continue;
    const v = driverVersionOf(versao);
    if (!versions.get(id)) versions.set(id, v);
  }
  const comVersao = [...versions].filter(([, v]) => v);
  return { hardwareIds: [...versions.keys()], ...(comVersao.length ? { versions: Object.fromEntries(comVersao) } : {}), alheio: algum && !versions.size };
}

module.exports = { X, Oem, official, text, fileNameOf, isoDay, driverVersionOf, hex4, sha256Of, displayOf, pecasDoPc, juntar };
