/*
 * As páginas do Catálogo do Microsoft Update, viradas em dados (v0.11.21, item 57). Quem pergunta é electron/ms-catalog.cjs.
 *   parseSearch(html)   → as linhas da busca: [{ id, title, products, classification, date, version, size }]
 *   parseDetalhes(html) → a página de um driver: { amd64, version, date, cls, ids } (ids = os códigos de TODAS as peças em que ele serve)
 *   parseDownload(texto) → o endereço do .cab, só nos servidores de download da Microsoft
 *   amostra(linhas, { build, desde }) → as linhas que valem para este Windows, na ordem em que vale a pena olhar
 */
'use strict';

const FILE_HOSTS = Object.freeze(['catalog.sf.dl.delivery.mp.microsoft.com', 'catalog.s.download.windowsupdate.com', 'download.windowsupdate.com']);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = 24 * 3600 * 1000;
const MAX_CODIGOS = 4000;
const MAX_LINHAS = 6;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Texto de um pedaço de HTML: sem tags, entidades decodificadas, espaços juntados. Uma passada só. */
function textOf(html) {
  let out = '';
  let inTag = false;
  for (let i = 0; i < html.length; i += 1) {
    const c = html[i];
    if (inTag) { if (c === '>') inTag = false; continue; }
    if (c === '<') { inTag = true; out += ' '; continue; }
    out += c;
  }
  out = out.replace(/&(#\d{1,6}|[a-z]{2,6});/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(Number(e.slice(1)) || 32) : ENTITIES[e.toLowerCase()] ?? m));
  return out.split(/\s+/).filter(Boolean).join(' ');
}
const usDate = (value) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(value || '').trim());
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};
/** As colunas de cada <td> de uma linha (texto). */
function cells(row) {
  const out = [];
  let at = 0;
  for (;;) {
    const open = row.indexOf('<td', at);
    if (open < 0) break;
    const start = row.indexOf('>', open);
    const close = row.indexOf('</td>', start);
    if (start < 0 || close < 0) break;
    out.push(textOf(row.slice(start + 1, close)));
    at = close + 5;
  }
  return out;
}
function parseSearch(html) {
  const text = String(html || '').slice(0, 3 * 1024 * 1024);
  const out = [];
  let at = 0;
  for (;;) {
    const open = text.indexOf('<tr', at);
    if (open < 0) break;
    const close = text.indexOf('</tr>', open);
    if (close < 0) break;
    const row = text.slice(open, close);
    at = close + 5;
    const head = row.slice(0, row.indexOf('>') + 1);
    const m = /id="([0-9a-f-]{36})_R\d+"/i.exec(head);
    if (!m || !GUID.test(m[1])) continue;
    const c = cells(row);
    if (c.length < 7) continue;
    out.push({ id: m[1].toLowerCase(), title: c[1].slice(0, 160), products: c[2].slice(0, 400), classification: c[3].slice(0, 60), date: usDate(c[4]), version: c[5].slice(0, 40), size: c[6].split(' ').slice(0, 2).join(' ') });
    if (out.length >= 100) break;
  }
  return out;
}

/** O texto de <span id="ScopedViewHandler_nome">. */
function campo(html, nome) {
  const at = html.indexOf(`id="ScopedViewHandler_${nome}"`);
  const fim = at < 0 ? -1 : html.indexOf('</span>', at);
  return fim < 0 ? '' : textOf(html.slice(html.indexOf('>', at) + 1, fim)).slice(0, 80);
}
/** Os códigos ficam um em cada <div>, dentro da caixa driverhwIDs; o primeiro </div> sem par fecha a caixa. */
function codigosDe(html) {
  const ids = [];
  let at = html.indexOf('id="driverhwIDs"');
  while (at >= 0 && ids.length < MAX_CODIGOS) {
    const abre = html.indexOf('<div', at);
    const fecha = html.indexOf('</div>', at);
    if (abre < 0 || fecha < abre) break;
    const fim = html.indexOf('</div>', abre);
    if (fim < 0) break;
    const id = textOf(html.slice(html.indexOf('>', abre) + 1, fim)).toUpperCase();
    if (id && id.length <= 200) ids.push(id);
    at = fim + 6;
  }
  return ids;
}
function parseDetalhes(pagina) {
  const html = String(pagina || '').slice(0, 3 * 1024 * 1024);
  const arch = html.indexOf('id="archDiv"');
  const ids = codigosDe(html);
  if (arch < 0 || !ids.length) return null;
  return { amd64: /\bAMD64\b/i.test(textOf(html.slice(arch, html.indexOf('</div>', arch)))), version: campo(html, 'version') || null, date: usDate(campo(html, 'versionDate')), cls: campo(html, 'driverClass'), ids };
}

/** A primeira versão do Windows em que cada linha vale, como o Catálogo escreve. */
const RAMOS = { 1507: 10240, 1607: 14393, 1703: 15063, 1709: 16299, 1803: 17134, 1809: 17763, 1903: 18362, 1909: 18363, 2004: 19041, '20H2': 19042, '21H1': 19043, '24H2': 26100, '25H2': 26200 };
function comecaEm(products) {
  const texto = String(products || '');
  const onze = /windows 11/i.test(texto) && !/windows 10/i.test(texto);
  const achados = [...texto.matchAll(/version (\d\dH\d|\d{4})/gi)].map(([, v]) => {
    const ramo = v.toUpperCase();
    if (ramo === '21H2') return onze ? 22000 : 19044;
    if (ramo === '22H2') return onze ? 22621 : 19045;
    if (ramo === '23H2') return 22631;
    return RAMOS[ramo] ?? Infinity; // um Windows que ainda não existia quando isto foi escrito
  });
  if (/vibranium/i.test(texto)) achados.push(19041);
  if (achados.length) return Math.min(...achados);
  return onze ? 22000 : 10240;
}
/** Só driver para Windows 10/11 de PC x64, nunca firmware nem Windows Server; do mais novo para o mais velho. */
function candidatas(rows, { build } = {}) {
  const deste = Number.isInteger(build) && build > 0 ? build : Infinity;
  const ok = (Array.isArray(rows) ? rows : []).filter((r) => /^drivers\b/i.test(r.classification) && !/firmware/i.test(r.classification)
    && /windows (10|11)/i.test(r.products) && !/server/i.test(r.products) && r.date
    && !/\barm(64)?\b/i.test(`${r.title} ${r.products}`) && comecaEm(r.products) <= deste);
  // Na mesma data, primeiro a linha feita para a versão mais próxima da deste PC.
  return ok.sort((a, b) => b.date.localeCompare(a.date) || comecaEm(b.products) - comecaEm(a.products));
}
/**
 * Poucas linhas bastam: as três mais novas e uma de cada versão seguinte. O Catálogo repete a mesma versão dezenas de vezes, uma
 * para cada marca de PC. As mais velhas que o driver instalado (desde) ficam de fora.
 */
function amostra(rows, { build, desde = null } = {}) {
  const limite = Number.isFinite(Date.parse(desde)) ? Date.parse(desde) - DIA : -Infinity;
  const vistas = new Set();
  return candidatas(rows, { build }).filter((r) => Date.parse(r.date) >= limite).filter((r, i) => {
    const nova = !vistas.has(r.version);
    vistas.add(r.version);
    return i < 3 || nova;
  }).slice(0, MAX_LINHAS);
}

const official = (value, hosts) => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && hosts.includes(url.hostname.toLowerCase()) ? url.href : null;
  } catch { return null; }
};
/** O link do .cab na resposta do diálogo de download. */
function parseDownload(text) {
  const s = String(text || '');
  const k = s.indexOf('files[0].url');
  if (k < 0) return null;
  const q1 = s.indexOf("'", k);
  const q2 = q1 < 0 ? -1 : s.indexOf("'", q1 + 1);
  if (q2 < 0) return null;
  const url = official(s.slice(q1 + 1, q2), FILE_HOSTS);
  return url && /\.cab$/i.test(new URL(url).pathname) ? url : null;
}

module.exports = { FILE_HOSTS, GUID, amostra, candidatas, comecaEm, parseDetalhes, parseDownload, parseSearch };
