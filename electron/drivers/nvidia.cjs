/*
 * A NVIDIA publica a versão mais nova de cada linha no serviço oficial de busca de drivers. Tudo aqui é regra pura: o endereço
 * da pergunta, a leitura da resposta e qual linha serve para cada placa. Quem pede é electron/drivers.cjs.
 */
'use strict';
const { nvidiaLine } = require('../../src/drivers.js');

const text = (value, max = 120) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

/* ---------------- NVIDIA: o serviço oficial de busca de drivers ---------------- */
const NV_ENDPOINT = 'https://gfwsl.geforce.com/services_toolkit/services/com/nvidia/services/AjaxDriverService.php';
// Série/produto de referência de cada linha: o Game Ready é o mesmo para todas as GeForce da linha (desktop e notebook).
//  modern: RTX 20 em diante e GTX 16 (Turing+); legacy: GTX 900/10 (Maxwell/Pascal), que ficaram num ramo próprio.
//  pro (RTX A2000) e pro-legacy (Quadro P1000): as placas profissionais, com um pacote só para desktop e notebook.
const PRO = { pro: { psid: 122, pfid: 967 }, 'pro-legacy': { psid: 73, pfid: 842 } };
const NV_LINES = { modern: { psid: 131, pfid: 1092 }, legacy: { psid: 98, pfid: 778 }, ...PRO };
// Notebook: o pacote é outro (mesmo número de versão, instalador "-notebook-"). Séries do serviço oficial
// lookupValueSearch (TypeID=2/3): RTX 40 Series (Notebooks) 129 / RTX 4070 Laptop GPU 1006; GeForce 10 Series (Notebooks) 102 / GTX 1060 821.
const NV_LINES_NOTEBOOK = { modern: { psid: 129, pfid: 1006 }, legacy: { psid: 102, pfid: 821 }, ...PRO };
/** `studio`: o ramo para criação (upCRD=1). Só a linha nova tem os dois. */
function nvidiaUrl(line = 'modern', { win11 = true, notebook = false, studio = false } = {}) {
  const lines = notebook ? NV_LINES_NOTEBOOK : NV_LINES;
  const ref = lines[line] || lines.modern;
  const params = new URLSearchParams({ func: 'DriverManualLookup', psid: String(ref.psid), pfid: String(ref.pfid), osID: win11 ? '135' : '57', languageCode: '1033', isWHQL: '0', beta: '0', dltype: '-1', dch: '1', upCRD: studio && line === 'modern' ? '1' : '0', qnf: '0', sort1: '1', numberOfResults: '1' });
  return `${NV_ENDPOINT}?${params}`;
}
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const safeDecode = (value) => { try { return decodeURIComponent(String(value || '')); } catch { return String(value || ''); } };
const officialLink = (value, domains) => {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && domains.some((domain) => host === domain || host.endsWith(`.${domain}`)) ? url.href : null;
  } catch { return null; }
};
/*
 * Para quais jogos o driver é "Game Ready": a NVIDIA escreve no começo das notas ("<b>Game Ready for A & B</b>").
 * Só o trecho em destaque, sem as tags, no máximo 8 nomes.
 */
function gameReadyOf(raw) {
  const html = safeDecode(raw).slice(0, 4000);
  const key = 'game ready for ';
  const at = html.toLowerCase().indexOf(key);
  if (at < 0) return [];
  let rest = html.slice(at + key.length);
  const stops = ['</b>', '<br', '</p>', '. '].map((s) => rest.toLowerCase().indexOf(s)).filter((i) => i >= 0);
  if (stops.length) rest = rest.slice(0, Math.min(...stops));
  const clean = rest.replace(/<[^>]{0,200}>/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').slice(0, 400);
  // Separa por ", " e pelo último " & "/" and ", só quando os dois lados parecem nomes de jogo (começam com maiúscula ou
  // número e o da esquerda tem mais de uma palavra): "Ratchet & Clank" e "Indiana Jones and the Great Circle" ficam inteiros.
  const parts = clean.split(/,\s+/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    const amp = part.lastIndexOf(' & ');
    const and = part.lastIndexOf(' and ');
    const cut = last ? Math.max(amp, and) : -1;
    const left = cut > 0 ? part.slice(0, cut).trim() : '';
    const right = cut > 0 ? part.slice(cut + (cut === amp ? 3 : 5)).trim() : '';
    const looksLikeTitle = (t) => /^[A-Z0-9]/.test(t);
    if (left && right && looksLikeTitle(right) && (parts.length > 1 || left.includes(' '))) out.push(left, right);
    else out.push(part.replace(/^(?:and|&)\s+/, ''));
  });
  return out.map((name) => text(name, 60)).filter((name) => name.length > 1).slice(0, 8);
}
function parseNvidia(json) {
  const info = json?.IDS?.[0]?.downloadInfo;
  if (!info || String(json?.Success) !== '1') return null;
  const v = String(info.Version || '');
  if (!/^\d{3}\.\d{2}$/.test(v)) return null;
  const m = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(String(info.ReleaseDateTime || ''));
  const date = m && MONTHS[m[1]] ? `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
  return {
    version: v, date, name: text(safeDecode(info.Name), 60) || 'GeForce Game Ready Driver',
    details: officialLink(info.DetailsURL, ['nvidia.com']), download: officialLink(info.DownloadURL, ['nvidia.com']), size: text(String(info.DownloadURLFileSize || ''), 12) || null,
    gameReady: gameReadyOf(info.ReleaseNotes)
  };
}

module.exports = { NV_ENDPOINT, NV_LINES_NOTEBOOK, nvidiaLine, nvidiaUrl, officialLink, parseNvidia };
