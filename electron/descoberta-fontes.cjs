/*
 * Descobertas na internet: a rede de cada fonte (0.11.19, fatia 19.3, item 44). O que perguntar e como ler a resposta
 * ficam em src/cortex/fontes-descoberta.js. Só os canais que cada site oferece para programas:
 *
 *  - Super User: a API aberta do Stack Exchange;
 *  - Microsoft Learn: o servidor MCP público dela (learn.microsoft.com/api/mcp), que pede um cliente MCP de verdade e
 *    que se confira a lista de ferramentas antes, porque elas podem mudar;
 *  - NVIDIA: o mesmo serviço de drivers da página Drivers, que já traz as notas da versão;
 *  - kernel.org: o texto-fonte de uma página da documentação por dia;
 *  - ArchWiki: a busca do MediaWiki.
 *
 * Uma fonte que falha ou demora não derruba as outras. Do PC só saem o nome do sistema e o do processador; a placa de
 * vídeo decide se a NVIDIA é consultada, e o pedido leva só a família dela (atual ou anterior), como na página Drivers.
 */
'use strict';

const D = require('../src/cortex/descoberta.js');
const F = require('../src/cortex/fontes-descoberta.js');
const { nvidiaLine, nvidiaUrl, parseNvidia } = require('./drivers.cjs');
const { t } = require('../src/i18n.js');

const DAY = 86400000;
const MICROSOFT_MCP = 'https://learn.microsoft.com/api/mcp?maxTokenBudget=2500';
const MICROSOFT_BUSCA = 'microsoft_docs_search';
const TEXTO_MAX = 300000;

/** -> [{ id, buscar(sinal) -> [achados] }], só as fontes que servem a este PC. */
function fontesDo(pc, { fetch, timeoutMs, versao = '0', now = Date.now, sdk = () => require('@modelcontextprotocol/client') }) {
  const dia = Math.floor(now() / DAY);
  const linux = D.osShort(pc.os) === 'Linux';
  const prazo = (sinal) => (sinal ? AbortSignal.any([sinal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs));
  async function pedir(url, sinal, tipo = 'application/json') {
    const r = await fetch(url, { headers: { Accept: tipo }, signal: prazo(sinal) });
    if (!r || !r.ok) throw new Error(t('descoberta.buscaRespondeu', { status: r?.status ?? '-' }));
    return r;
  }

  async function superuser(sinal) {
    const achados = [];
    let falha = null;
    for (const q of D.queries(pc, dia)) {
      const url = `${D.SOURCE.api}?${new URLSearchParams({ order: 'desc', sort: 'relevance', q, site: D.SOURCE.site, pagesize: '6' })}`;
      // eslint-disable-next-line no-await-in-loop -- poucas buscas, uma de cada vez (a API pede calma)
      try { achados.push(...D.parseResults(await (await pedir(url, sinal)).json())); } catch (e) { falha = e; }
    }
    if (falha && !achados.length) throw falha;
    return achados;
  }

  async function microsoft(sinal) {
    const { Client, StreamableHTTPClientTransport } = sdk();
    const cliente = new Client({ name: 'nexo', version: versao });
    const transporte = new StreamableHTTPClientTransport(new URL(MICROSOFT_MCP), { fetch: (url, init) => fetch(String(url), init) });
    const opcoes = { timeout: timeoutMs, signal: prazo(sinal) };
    try {
      await cliente.connect(transporte, opcoes);
      const { tools } = await cliente.listTools({}, opcoes);
      if (!tools.some((f) => f.name === MICROSOFT_BUSCA)) throw new Error(`a Microsoft não oferece mais ${MICROSOFT_BUSCA}`);
      const r = await cliente.callTool({ name: MICROSOFT_BUSCA, arguments: { query: F.buscaMicrosoft(D.osShort(pc.os) || 'Windows', dia) } }, opcoes);
      if (r.isError) throw new Error(F.limpo(r.content?.[0]?.text, 200));
      const texto = (r.content || []).find((c) => c.type === 'text')?.text;
      return F.lerMicrosoft(r.structuredContent || JSON.parse(texto || '[]'));
    } finally { await cliente.close().catch(() => {}); }
  }

  /** A linha da placa ("modern" ou "legacy"): as que a NVIDIA ainda atualiza. */
  const linha = (pc.gpus || []).map((nome) => nvidiaLine(nome)).find((l) => l === 'modern' || l === 'legacy');
  async function nvidia(sinal) {
    const json = await (await pedir(nvidiaUrl(linha, { win11: D.osShort(pc.os) !== 'Windows 10' }), sinal)).json();
    const driver = parseNvidia(json);
    if (!driver) return [];
    let notas = String(json.IDS[0].downloadInfo.ReleaseNotes || '');
    try { notas = decodeURIComponent(notas); } catch { /* já veio sem codificação */ }
    const item = F.achado(`${driver.name} ${driver.version}${driver.date ? ` (${driver.date})` : ''}`, notas, driver.details);
    return item ? [item] : [];
  }

  async function kernel(sinal) {
    const pagina = F.paginaDoKernel(pc.cpu, dia);
    const texto = await (await pedir(`https://www.kernel.org/doc/Documentation/${pagina}.rst`, sinal, 'text/plain')).text();
    return F.lerKernel(texto.slice(0, TEXTO_MAX), pagina);
  }
  async function archwiki(sinal) {
    const busca = new URLSearchParams({ action: 'query', list: 'search', srsearch: F.buscaArch(dia), srnamespace: '0', srlimit: '8', format: 'json', formatversion: '2' });
    return F.lerArch(await (await pedir(`https://wiki.archlinux.org/api.php?${busca}`, sinal)).json());
  }

  const daVez = linux ? { superuser, kernel, archwiki } : { superuser, microsoft, ...(linha ? { nvidia } : {}) };
  return Object.entries(daVez).map(([id, buscar]) => ({ id, buscar }));
}

module.exports = { MICROSOFT_MCP, fontesDo };
