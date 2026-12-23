/*
 * Barramento MCP interno (0.11.18, fatia 18.5c): o Nexo inteiro atrás de 12 meta-ferramentas, com o SDK oficial do MCP
 * ligado por dentro do processo (InMemoryTransport.createLinkedPair: sem porta, sem rede). A Conversa é o cliente; o
 * servidor confere os argumentos, passa pelo executor (que consulta o policy-engine.cjs) e devolve a ação.
 *
 * Descoberta em 2 níveis: o pedido de sistema leva só as 12, com a assinatura curta de cada ação; schema completo e o que
 * só a pessoa faz pela tela saem do tools.discover.
 *
 * Erro de schema: JSON-RPC -32602 com a assinatura certa. Erro da ação: isError com o que fazer. A dica volta para a IA
 * corrigir o próprio pedido (loop.cjs deixa uma segunda tentativa).
 */
'use strict';

const { t, tp } = require('../../src/i18n.js');
const Schema = require('../ia-tools/schema.cjs');
const { ACOES, POR_FERRAMENTA, assinatura } = require('./acoes.cjs');
const { META, visiveis } = require('./catalogo-canais.cjs');
const { anotacoes, classeDe } = require('./policy-engine.cjs');

const INVALIDO = -32602;
const PRAZO_MS = 150000; // acima do teto de uma ação no executor (120 s): quem corta é ele, com a mensagem certa
const SESSAO = 'nexo/sessao';
const DESCOBRIR = 'nexo_descobrir';

/** As ações de uma meta-ferramenta que existem nesta montagem: [{ acao, tool }]. */
const acoesDe = (meta, porNome) => Object.entries(ACOES[meta] || {}).map(([acao, [nome]]) => ({ acao, tool: porNome(nome) })).filter((x) => x.tool);

const schemaJson = (params) => ({ type: 'object', properties: params?.properties || {}, required: params?.required || [], additionalProperties: false });

/** A ferramenta do segundo nível: o que cada meta-ferramenta faz, com schema, e o que só a pessoa faz na tela. */
function createDescobrir({ porNome }) {
  return {
    name: DESCOBRIR, classe: 'leitura',
    description: 'Mostra o schema completo das ações de uma ferramenta e o que só a pessoa faz pela tela.',
    params: { properties: { ferramenta: { type: 'string', enum: Object.keys(META) }, busca: { type: 'string', maxLength: 40 } } },
    async run({ ferramenta, busca } = {}) {
      const alvo = String(busca || '').toLowerCase();
      const metas = Object.keys(META).filter((m) => m !== 'tools.discover' && (!ferramenta || m === ferramenta));
      const achados = metas.map((meta) => {
        const acoes = acoesDe(meta, porNome).filter(({ acao, tool }) => !alvo || `${acao} ${tool.description}`.toLowerCase().includes(alvo));
        const canais = visiveis(meta).filter((c) => c.modo !== 'le' && c.modo !== 'pessoal' && (!alvo || c.canal.includes(alvo))).map((c) => c.canal);
        if (!ferramenta && !alvo) return { ferramenta: meta, faz: META[meta].titulo };
        if (!acoes.length && !canais.length) return null;
        // Uma ferramenta: o schema inteiro. Busca em todas: a assinatura basta e cabe.
        const detalhe = ({ acao, tool }) => (ferramenta ? { fazer: acao, classe: classeDe(tool), descricao: tool.description, schema: schemaJson(tool.params) } : assinatura(acao, tool.params));
        return { ferramenta: meta, acoes: acoes.map(detalhe), soPelaTela: canais.length ? { area: META[meta].area, canais: canais.slice(0, ferramenta ? 40 : 8) } : undefined };
      }).filter(Boolean);
      return { ok: true, resumo: tp('system.ia.leitura.itens', achados.length), dados: { achados } };
    }
  };
}

function createBarramento({ executor, sdk = () => ({ ...require('@modelcontextprotocol/client'), ...require('@modelcontextprotocol/server') }), versao = '0', log = () => {}, aoAgir = () => {}, habilidades = () => '' }) {
  const porNome = (nome) => executor.ferramenta(nome);
  const sessoes = new Map(); // pedido em andamento -> as marcas da conversa (contaminada, pessoal)
  let ligacao = null;
  let seq = 0;

  /** As 12, no formato do MCP. As anotações somam as das ações: uma só que mude algo já tira o "só leitura". */
  function metas() {
    return Object.keys(META).map((name) => {
      const acoes = acoesDe(name, porNome);
      const notas = acoes.map(({ tool }) => anotacoes(tool.anotacoes));
      return {
        name, description: `${META[name].titulo}. fazer: ${acoes.map(({ acao, tool }) => assinatura(acao, tool.params)).join(' · ') || 'nada por enquanto'}`,
        inputSchema: { type: 'object', properties: { fazer: { type: 'string', enum: acoes.map((a) => a.acao) } }, required: ['fazer'] },
        annotations: { readOnlyHint: notas.every((n) => n.readOnlyHint), destructiveHint: notas.some((n) => n.destructiveHint), openWorldHint: notas.some((n) => n.openWorldHint) }
      };
    });
  }

  /** Nível 1 das habilidades (skills-loader.cjs): só nome e quando usar. */
  function receitas() {
    const linhas = habilidades();
    return linhas ? `\nHABILIDADES (receitas de investigação; antes de seguir uma, abra com tools.discover, fazer: habilidade):\n${linhas}` : '';
  }

  function catalogo() {
    return Object.keys(META).map((meta) => {
      const acoes = acoesDe(meta, porNome).map(({ acao, tool }) => { const c = classeDe(tool); return assinatura(acao, tool.params) + (c === 'leitura' ? '' : ` [${c}]`); });
      return acoes.length ? `- ${meta}: ${META[meta].titulo}\n  ${acoes.join(' · ')}` : null;
    }).filter(Boolean).join('\n');
  }

  /** Nome que a IA escreveu -> { meta, acao, nome, args } ou { erro }. Aceita a meta-ferramenta e o nome antigo. */
  function resolver(call) {
    const args = call.args && typeof call.args === 'object' && !Array.isArray(call.args) ? { ...call.args } : {};
    const direta = POR_FERRAMENTA.get(call.name);
    if (direta) return { meta: direta.meta, acao: direta.acao, nome: call.name, args };
    const acoes = Object.hasOwn(ACOES, call.name) ? ACOES[call.name] : null;
    if (!acoes) return { erro: `Essa ferramenta não existe no Nexo. As que existem: ${Object.keys(ACOES).join(', ')}.` };
    const nomes = Object.keys(acoes);
    let acao = args.fazer;
    delete args.fazer;
    if (acao === undefined && nomes.includes(args.acao)) { acao = args.acao; delete args.acao; }
    if (acao === undefined && (nomes.length === 1 || call.name === 'tools.discover')) [acao] = nomes;
    if (!nomes.includes(acao)) return { erro: `Falta dizer o que fazer. ${call.name} aceita fazer: ${nomes.join(', ')}.` };
    return { meta: call.name, acao, nome: acoes[acao][0], args };
  }

  /** Servidor e cliente ligados por memória, na primeira ação da IA (o SDK só carrega aí). */
  async function ligar() {
    const { Client, InMemoryTransport, ProtocolError, Server } = sdk();
    const servidor = new Server({ name: 'nexo-device-care', version: versao }, { capabilities: { tools: {} } });
    servidor.setRequestHandler('tools/list', async () => ({ tools: metas() }));
    servidor.setRequestHandler('tools/call', async ({ params }) => {
      const alvo = resolver({ name: params.name, args: params.arguments });
      if (alvo.erro) throw new ProtocolError(INVALIDO, alvo.erro);
      const conferido = executor.conferir(alvo.nome, alvo.args);
      if (!conferido.ok) throw new ProtocolError(INVALIDO, `Argumentos recusados: ${conferido.error}. Certo: ${assinatura(alvo.acao, porNome(alvo.nome)?.params)}.`);
      const { sessao, permissao } = sessoes.get(params._meta?.[SESSAO]) || {};
      const acao = await executor.um(alvo.nome, conferido.value, { sessao, permissao });
      return { content: [{ type: 'text', text: acao.resumo }], structuredContent: { acao }, isError: acao.estado === 'falhou' };
    });
    const [ladoServidor, ladoCliente] = InMemoryTransport.createLinkedPair();
    const cliente = new Client({ name: 'nexo-conversa', version: versao }, { capabilities: {} });
    await servidor.connect(ladoServidor);
    await cliente.connect(ladoCliente);
    return cliente;
  }
  const cliente = () => { ligacao = ligacao || ligar().catch((e) => { ligacao = null; throw e; }); return ligacao; };

  /** Os pedidos de uma resposta da IA -> as ações, na ordem. `sessao`: as marcas da conversa (policy-engine.cjs). */
  async function handle(calls, { sessao } = {}) {
    const permissao = await executor.permissao();
    const id = `s${(seq += 1)}`;
    sessoes.set(id, { sessao, permissao });
    const out = [];
    try {
      // Sem o SDK (instalação estragada) o pedido vai direto ao executor: mesmo schema, mesma política, sem o MCP no meio.
      const mcp = await cliente().catch((e) => { log('mcp', `o barramento não abriu: ${String(e?.message || e).slice(0, 200)}`); return null; });
      for (const [i, call] of (Array.isArray(calls) ? calls : []).entries()) {
        const alvo = resolver(call || {});
        const guardar = (...acoes) => { out.push(...acoes); acoes.forEach((a) => aoAgir(a)); };
        const recusar = (resumo, dica) => guardar(executor.recusada(alvo.nome || call?.name, resumo, dica));
        if (i >= Schema.MAX_CALLS) { recusar(t('system.ia.acao.limite', { n: Schema.MAX_CALLS })); continue; }
        if (call?.error) { recusar(t('system.ia.acao.malEscrito'), `Pedido mal escrito (${call.error}). Escreva o pedido de novo com JSON válido.`); continue; }
        if (!alvo.erro) aoAgir({ tool: alvo.nome }); // começou: a Caixa de Vidro mostra enquanto roda
        if (!mcp && !alvo.erro) { guardar(...await executor.handle([{ name: alvo.nome, args: alvo.args }], { sessao })); continue; }
        if (!mcp) { recusar(t('system.ia.acao.naoExiste'), alvo.erro); continue; }
        try {
          // eslint-disable-next-line no-await-in-loop -- uma ação por vez, na ordem que a IA pediu
          const r = await mcp.callTool({ name: alvo.meta || String(call?.name || ''), arguments: { fazer: alvo.acao, ...alvo.args }, _meta: { [SESSAO]: id } }, { timeout: PRAZO_MS });
          guardar(r.structuredContent.acao);
        } catch (e) {
          if (e?.code !== INVALIDO) throw e;
          recusar(t(alvo.erro ? 'system.ia.acao.naoExiste' : 'system.ia.acao.argumentos'), e.message);
        }
      }
    } finally { sessoes.delete(id); }
    return out;
  }

  /**
   * Uma leitura para conferir a resposta da IA (electron/ia/verify-cove.cjs). Só roda o que tem readOnlyHint e não pede
   * argumento; o resultado não entra na conversa. -> { resumo, dados } ou null
   */
  async function ler(nome) {
    const tool = porNome(nome);
    if (!tool || classeDe(tool) !== 'leitura' || !executor.conferir(nome, {}).ok) return null;
    const acao = await executor.um(nome, {}, { permissao: 'observar' });
    return acao.estado === 'feito' ? { resumo: acao.resumo, dados: acao.dados } : null;
  }

  return {
    answer: executor.answer, handle, ler, list: executor.list, metas, resultsText: executor.resultsText, sessaoDe: executor.sessaoDe,
    nomes: () => [...Object.keys(ACOES), ...POR_FERRAMENTA.keys()],
    prompt: (opcoes) => `${Schema.toolPrompt([], { ...opcoes, catalogo: catalogo(), exemplo: `${Schema.OPEN} name="jarvis.pc">{"fazer": "abrir_app", "app": "Spotify"}${Schema.CLOSE}` })}${receitas()}`,
    fechar: async () => { const c = ligacao; ligacao = null; if (c) await (await c).close(); }
  };
}

module.exports = { DESCOBRIR, INVALIDO, createBarramento, createDescobrir };
