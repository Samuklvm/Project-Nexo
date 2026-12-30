/*
 * O Catálogo do Microsoft Update (catalog.update.microsoft.com): o driver certo para o modelo exato da peça (v0.11.21, item 57).
 *  - Quem pede são as peças sem driver e, quando o Windows Update não responde, as outras também (electron/drivers/quem-falta.cjs).
 *  - Busca pelo código da peça, abre a página de cada candidato e só aceita o que lista esta peça, é x64 e venceria o driver
 *    instalado na conta do próprio Windows (electron/drivers/pnp-rank.cjs). O mesmo chip tem um pacote para cada marca de PC.
 *  - Nada é instalado por aqui: o .cab vai para o Baixar, e a instalação confere o .cat assinado.
 *  - Se a busca não responder ou mudar de cara, entram os códigos de pacote que já serviram na mesma peça em outros PCs (dicas, de
 *    electron/drivers/malha.cjs), e a página de cada um passa pela mesma conferência.
 *  - Em segundo plano, três peças por vez, com cache de 24 h por peça (falha: 1 h).
 */
'use strict';
const Rank = require('./drivers/pnp-rank.cjs');
const { FILE_HOSTS, GUID, amostra, parseDetalhes, parseDownload, parseSearch } = require('./drivers/catalogo-paginas.cjs');

const SITE = 'https://www.catalog.update.microsoft.com';
const SEARCH = `${SITE}/Search.aspx?q=`;
const DETALHES = `${SITE}/ScopedViewInline.aspx?updateid=`;
const DIALOG = `${SITE}/DownloadDialog.aspx`;
const SITE_HOSTS = Object.freeze(['www.catalog.update.microsoft.com']);
const TTL = 24 * 3600 * 1000;
const FAIL_TTL = 3600 * 1000;
const LIMIT_MS = 60 * 1000;
const MAX_DEVICES = 60;
const JUNTAS = 3;
/** Pacotes que completam um driver, sem ser o driver da peça. */
const COMPLEMENTO = /extension|component|firmware/i;

const maiusculas = (lista) => (Array.isArray(lista) ? lista : []).map((id) => String(id || '').toUpperCase());
/** O código da peça como o Catálogo procura: sem a revisão nem o tipo (REV, CC); "ACPI\VEN_ELAN&DEV_0001" lá é "ACPI\ELAN0001". */
function termoDe(id) {
  const slash = id.indexOf('\\');
  if (slash < 1) return null;
  const bus = id.slice(0, slash);
  const resto = id.slice(slash + 1);
  if (bus === 'ACPI' && /^[A-Z]{3,4}[0-9A-F]{4}$/.test(resto)) return id;
  const tokens = resto.split('&').filter((t) => !/^(REV|CC)_/.test(t));
  const ven = tokens.find((t) => /^(VEN|VID)_[0-9A-Z]{3,4}$/.test(t));
  const dev = tokens.find((t) => /^(DEV|PID|AID)_[0-9A-Z]{4}$/.test(t));
  if (!ven || !dev) return null;
  return bus === 'ACPI' ? `ACPI\\${ven.slice(4)}${dev.slice(4)}` : `${bus}\\${tokens.join('&')}`;
}
/** Primeiro o código completo (com SUBSYS, que acha o driver do modelo exato), depois o do chip. */
function searchTerms(hwids) {
  const termos = [...new Set(maiusculas(hwids).map(termoDe).filter(Boolean))];
  const exato = termos.find((t) => t.includes('&SUBSYS_'));
  const curto = exato ? exato.split('&').filter((t) => !t.startsWith('SUBSYS_')).join('&') : termos[0];
  return [exato, curto].filter(Boolean);
}
function dialogBody(id) {
  if (!GUID.test(String(id || ''))) throw new Error('id do catálogo inválido.');
  return `updateIDs=${encodeURIComponent(JSON.stringify([{ size: 0, languages: '', uidInfo: id, updateID: id }]))}`;
}
/** Os códigos da peça para comparar. Sem a lista de compatíveis (leitura antiga), vale o código do chip. */
function codigosDa(peca) {
  const hwids = maiusculas(peca.hwids);
  const compat = maiusculas(peca.compat);
  return { hwids, compat: compat.length ? compat : searchTerms(hwids).slice(-1) };
}

const estadoDe = (hit) => (hit.falhou ? 'falhou' : 'conferido');

function createMsCatalog({ fetchText, dicas = () => [], now = () => Date.now(), limitMs = LIMIT_MS } = {}) {
  const cache = new Map(); // peça → { at, ttl, falhou, value: info|null }
  const inflight = new Map();
  const fila = [];
  let rodando = 0;
  const abrir = (url) => fetchText(url, { hosts: SITE_HOSTS });
  const linkDe = async (id) => parseDownload(await fetchText(DIALOG, { method: 'POST', body: dialogBody(id), hosts: SITE_HOSTS }));

  async function candidato(row, peca) {
    const pagina = parseDetalhes(await abrir(`${DETALHES}${row.id}`));
    if (!pagina?.amd64 || (COMPLEMENTO.test(pagina.cls) && !peca.hwids[0]?.startsWith('SWC\\'))) return null;
    const posicao = Rank.posicao(pagina.ids, peca);
    return posicao === null ? null : { row, posicao, date: pagina.date || row.date, version: pagina.version || row.version };
  }
  async function melhorDe(rows, peca, instalado) {
    // Melhor que o código completo da peça não existe: achou, para de abrir páginas.
    const otimo = Math.max(0, peca.hwids.findIndex((id) => !id.includes('&REV_')));
    let melhor = null;
    for (const row of rows) {
      const c = await candidato(row, peca); // eslint-disable-line no-await-in-loop
      if (!c || !Rank.aceita(c, instalado) || (melhor && !Rank.vence(c, melhor))) continue;
      melhor = c;
      if (c.posicao <= otimo) break;
    }
    return melhor;
  }
  async function comArquivo(melhor) {
    const url = await linkDe(melhor.row.id);
    if (!url) throw new Error('sem-arquivo');
    return { id: melhor.row.id, title: melhor.row.title, version: melhor.version, date: melhor.date, size: melhor.row.size, url };
  }
  async function pelaBusca({ peca, instalado, termos, build }) {
    let linhas = 0;
    for (const termo of termos) {
      const todas = parseSearch(await abrir(`${SEARCH}${encodeURIComponent(termo)}`)); // eslint-disable-line no-await-in-loop
      linhas += todas.length;
      const melhor = await melhorDe(amostra(todas, { build, desde: instalado?.date }), peca, instalado); // eslint-disable-line no-await-in-loop
      if (melhor) return { melhor, linhas };
    }
    return { melhor: null, linhas };
  }
  async function find(pedido) {
    let erro = null;
    const busca = await pelaBusca(pedido).catch((e) => { erro = e; return { melhor: null, linhas: 0 }; });
    if (busca.melhor) return comArquivo(busca.melhor);
    if (busca.linhas) return null; // a busca respondeu: não há driver melhor
    const linhas = dicas(pedido.peca.hwids).map((id) => ({ id, title: pedido.termos[0], version: null, date: null, size: null }));
    const melhor = linhas.length ? await melhorDe(linhas, pedido.peca, pedido.instalado) : null;
    if (melhor) return comArquivo(melhor);
    if (erro) throw erro;
    return null;
  }
  async function executar(chave, pedido) {
    let timer = null;
    const limit = new Promise((done) => { timer = setTimeout(() => done({ falhou: true }), limitMs); });
    const r = await Promise.race([find(pedido).then((info) => ({ info }), () => ({ falhou: true })), limit]);
    clearTimeout(timer);
    cache.set(chave, { at: now(), ttl: r.falhou ? FAIL_TTL : TTL, falhou: r.falhou === true, value: r.info ?? null });
    inflight.delete(chave);
  }
  function andar() {
    while (rodando < JUNTAS && fila.length) {
      rodando += 1;
      const { chave, pedido, pronto } = fila.shift();
      void executar(chave, pedido).finally(() => { rodando -= 1; pronto(); andar(); });
    }
  }
  /**
   * peças: [{ key, hwids, compat, instalado: { nota, version, date } | null }] → { pending, items, estados }.
   *   items[key] = { id, title, version, date, size, url }: um driver que o Windows aceitaria no lugar do de agora.
   *   estados[key] = 'perguntando' | 'conferido' (com ou sem driver melhor) | 'falhou' | 'sem-codigo' (o Catálogo não tem como procurar)
   */
  function lookup(pecas, { build } = {}) {
    const items = {};
    const estados = {};
    for (const p of (Array.isArray(pecas) ? pecas : []).slice(0, MAX_DEVICES)) {
      if (!p?.key) continue;
      const termos = searchTerms(p.hwids);
      if (!termos.length) { if (p.hwids?.length) estados[p.key] = 'sem-codigo'; continue; }
      const chave = [termos[0], p.instalado?.version, p.instalado?.nota, build].join('|');
      const hit = cache.get(chave);
      if ((!hit || now() - hit.at >= hit.ttl) && !inflight.has(chave)) {
        inflight.set(chave, new Promise((pronto) => { fila.push({ chave, pronto, pedido: { peca: codigosDa(p), instalado: p.instalado ?? null, termos, build } }); }));
      }
      estados[p.key] = hit ? estadoDe(hit) : 'perguntando';
      if (hit?.value) items[p.key] = hit.value;
    }
    andar();
    return { pending: Object.values(estados).includes('perguntando'), items, estados };
  }
  /** Espera acabar o que está na fila (a tela pergunta de novo depois). */
  const settled = () => Promise.all([...inflight.values()]).then(() => undefined);
  return { linkDe, lookup, settled };
}

module.exports = { createMsCatalog, dialogBody, parseDownload, parseSearch, searchTerms, FILE_HOSTS, SITE_HOSTS };
