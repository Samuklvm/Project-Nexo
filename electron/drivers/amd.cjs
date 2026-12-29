/*
 * As páginas de drivers da AMD: a versão, a data e o tamanho do que ela publicou para cada linha. A AMD não tem um serviço de
 * busca aberto como o da NVIDIA; a página de suporte de cada placa já vem com a lista pronta no HTML. Uma página por linha basta:
 * o pacote é o mesmo para todas as placas dela, e o de chipset é um só para AM4 e AM5.
 *
 *   PAGINAS                      a página de cada linha: rdna (RX 5000 em diante), polaris (RX 400/500, Vega) e chipset
 *   daPagina(html, { win11 })    → { version, date, size } do pacote daquela linha para o Windows da pessoa, ou null
 */
'use strict';

const BASE = 'https://www.amd.com/en/support/downloads/drivers.html';
const HOSTS = Object.freeze(['www.amd.com']);
const PAGINAS = Object.freeze({
  rdna: `${BASE}/graphics/radeon-rx/radeon-rx-7000-series/amd-radeon-rx-7800-xt.html`,
  polaris: `${BASE}/graphics/radeon-600-500-400/radeon-rx-500-series/radeon-rx-580.html`,
  chipset: `${BASE}/chipsets/am5/b650.html`
});
const PACOTE = { rdna: /^AMD Software: Adrenalin/i, polaris: /^AMD Software: Adrenalin/i, chipset: /^AMD Chipset (?:Drivers|Software)/i };

/** O texto entre duas marcas, sem as etiquetas do HTML. */
function entre(html, de, ate, inicio = 0) {
  const a = html.indexOf(de, inicio);
  const b = a < 0 ? -1 : html.indexOf(ate, a + de.length);
  return b < 0 ? '' : html.slice(a + de.length, b).replaceAll(/<[^<>]*>/g, ' ').replaceAll(/\s+/g, ' ').trim();
}
/** A página repete a lista para cada Windows; só a do Windows da pessoa vale. */
function doWindows(html, win11) {
  const partes = html.split('class="accordion-item"').slice(1);
  const nome = win11 ? 'Windows 11' : 'Windows 10';
  return partes.find((p) => entre(p, '<button', '</button>').includes(nome)) || '';
}
function umArtigo(artigo) {
  const campo = (nome) => entre(artigo, '<p>', '</p>', artigo.indexOf(`<strong>${nome}</strong>`));
  const revisao = campo('Revision Number');
  const date = campo('Release Date');
  return {
    nome: entre(artigo, '<h4>', '</h4>'), recomendado: /recommended/i.test(revisao), version: /\d{1,3}(?:\.\d{1,5}){1,3}/.exec(revisao)?.[0] || null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null, size: /^\d[\d.]{0,7} [KMG]B$/.test(campo('File Size')) ? campo('File Size') : null
  };
}
function daPagina(html, linha, { win11 = true } = {}) {
  const artigos = doWindows(String(html), win11).split('<article').slice(1).map(umArtigo).filter((a) => a.version && PACOTE[linha].test(a.nome));
  const achado = artigos.find((a) => a.recomendado) || artigos[0];
  return achado ? { version: achado.version, date: achado.date, size: achado.size } : null;
}

module.exports = { HOSTS, PAGINAS, daPagina };
