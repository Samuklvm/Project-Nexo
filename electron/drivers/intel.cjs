/*
 * A lista oficial da Intel (a que o assistente dela usa): quais versões existem para cada peça e cada Windows, com o arquivo e o
 * código de conferência. É um .zip pequeno; o Nexo lê só o JSON de dentro e não roda nada que vem nele.
 *
 *   doFeed(zip, build) → [{ id, title, release, date, url, fileName, kind, bytes, sha1, pecas: [{ codigos, version }] }]
 *   paraPecas(pacotes, aparelhos) → [{ id, hwid, title, version, date, url, ... }], o melhor pacote de cada aparelho.
 *
 * A Intel às vezes lista duas versões do mesmo pacote para a mesma peça e o mesmo Windows, sem dizer qual vale (placas de rede
 * a cabo). Aí vale a menor: melhor não avisar de uma atualização do que avisar para sempre de uma que o instalador não põe.
 */
'use strict';
const { lerDoZip } = require('./zip.cjs');
const { compareVersions } = require('../../src/oem.js');

const FEED = 'https://dsadata.intel.com/data/en';
const FEED_HOSTS = Object.freeze(['dsadata.intel.com', 'downloadmirror.intel.com']);
const ARQUIVOS = 'downloadmirror.intel.com';
const LISTA = 'software-configurations.json';
/** O primeiro build de cada Windows na conta da Intel, do mais novo para o mais velho. */
const WINDOWS = [[26201, '11-26h2'], [26200, '11-25h2'], [26100, '11-24h2'], [22631, '11-23h2'], [22621, '11-22h2'], [22000, '11-21h2'],
  [19045, '10-22h2'], [19044, '10-21h2'], [19043, '10-21h1'], [19042, '10-20h2'], [19041, '10-20h1'], [18363, '10-19h2'], [18362, '10-19h1'], [17763, '10-rs5']];
/** Vídeo, rede sem fio, rede a cabo, Bluetooth e NPU. O resto da lista são programas da Intel. */
const CLASSES = new Set(['Graphics', 'Wireless', 'LAN', 'Bluetooth', 'OtherDrivers']);
const TIPOS = /\.(exe|zip)$/i;

const lista = (v) => (Array.isArray(v) ? v : []);
const texto = (v, max) => (typeof v === 'string' ? v.replaceAll(/\p{Cc}+/gu, ' ').trim().slice(0, max) : '');
const windowsDe = (build) => { const achado = WINDOWS.find(([min]) => Number(build) >= min); return achado ? `windows-${achado[1]}-64` : null; };
const versao = (v) => (/^\d{1,6}(?:\.\d{1,6}){3}$/.test(String(v)) ? String(v) : null);

function arquivoPara(arquivos, windows) {
  for (const f of lista(arquivos)) {
    if (!lista(f?.OperatingSystems).includes(windows)) continue;
    let url;
    try { url = new URL(String(f.Url)); } catch { continue; }
    const nome = url.pathname.split('/').at(-1);
    if (url.protocol !== 'https:' || url.host !== ARQUIVOS || url.username || !TIPOS.test(nome) || !/^[A-Za-z0-9][\w.-]{0,100}$/.test(nome)) continue;
    if (!/^[0-9a-f]{40}$/i.test(String(f.Hash)) || !Number.isSafeInteger(f.Size) || f.Size <= 0) continue;
    return { url: url.href, fileName: `intel-${nome}`, kind: nome.slice(-3).toLowerCase(), bytes: f.Size, sha1: String(f.Hash).toLowerCase() };
  }
  return null;
}
/** Um componente serve para todos os Windows do pacote, a não ser que diga quais. */
function pecasDe(componentes, windows) {
  return lista(componentes).filter((c) => c?.DetectionType === 'Default' && CLASSES.has(c.Category) && versao(c.Version)
    && (!lista(c.OperatingSystemOverrides).length || c.OperatingSystemOverrides.includes(windows)))
    .map((c) => ({ version: c.Version, codigos: lista(c.DetectionValues).map((v) => String(v).toUpperCase()).filter((v) => /^(?:VEN|VID)_[0-9A-F]{4}&(?:DEV|PID)_[0-9A-F]{4}/.test(v)) }))
    .filter((c) => c.codigos.length);
}
function doFeed(zip, build) {
  const windows = windowsDe(build);
  if (!windows) return [];
  const json = JSON.parse(lerDoZip(zip, [LISTA]).get(LISTA).toString('utf8').replace(/^\uFEFF/, ''));
  if (!Array.isArray(json)) throw new Error('lista-estranha');
  return json.flatMap((p) => {
    if (!Number.isSafeInteger(p?.Id) || p.IsBeta || p.IntelSystemOnly) return [];
    const arquivo = arquivoPara(p.Files, windows);
    const pecas = arquivo ? pecasDe(p.Components, windows) : [];
    if (!pecas.length) return [];
    const date = String(p.DisplayReleaseDate).slice(0, 10);
    return [{ id: String(p.Id), title: texto(p.Name, 120), release: texto(p.Version, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null, ...arquivo, pecas }];
  });
}

/** "SUBSYS_*8086" casa qualquer peça daquele fabricante; sem "*", o pedaço precisa ser igual. */
function pedacoCasa(pedaco, partes) {
  const estrela = pedaco.indexOf('*');
  if (estrela < 0) return partes.includes(pedaco);
  const [antes, depois] = [pedaco.slice(0, estrela), pedaco.slice(estrela + 1)];
  return partes.some((p) => p.length >= antes.length + depois.length && p.startsWith(antes) && p.endsWith(depois));
}
function serve(codigos, hwid) {
  const partes = hwid.slice(hwid.indexOf('\\') + 1).split('&');
  return codigos.some((codigo) => codigo.split('&').every((pedaco) => pedacoCasa(pedaco, partes)));
}
function versaoNoPacote(pacote, hwid) {
  const versoes = pacote.pecas.filter((p) => serve(p.codigos, hwid)).map((p) => p.version);
  return versoes.sort(compareVersions)[0] || null;
}
function melhorPara(pacotes, hwid) {
  let melhor = null;
  for (const pacote of pacotes) {
    const version = versaoNoPacote(pacote, hwid);
    if (version && (!melhor || compareVersions(version, melhor.version) > 0)) melhor = { pacote, version };
  }
  return melhor;
}
function paraPecas(pacotes, aparelhos) {
  const out = new Map();
  for (const aparelho of lista(aparelhos)) {
    // O primeiro código é o mais completo: tem a peça, o fabricante do PC e a revisão.
    const hwid = String(aparelho?.hwids?.[0] || '');
    if (!hwid || out.has(hwid)) continue;
    const melhor = melhorPara(pacotes, hwid);
    if (!melhor) continue;
    const { pecas, ...pacote } = melhor.pacote;
    out.set(hwid, { ...pacote, hwid, version: melhor.version });
  }
  return [...out.values()];
}
const temIntel = (aparelhos) => lista(aparelhos).some((a) => /VEN_8086&|VID_8087&/.test(String(a?.hwids?.[0])));

module.exports = { FEED, FEED_HOSTS, doFeed, paraPecas, temIntel, windowsDe };
