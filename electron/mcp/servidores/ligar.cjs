/*
 * Transforma a descrição de um servidor interno (v0.11.19, fatia 19.3) num servidor MCP de verdade, com o SDK oficial:
 *
 *   { nome, titulo, ferramentas: [{ nome, descricao, params, anotacoes, palavras, rodar(args, { bytes, sinal }) }],
 *     recursos: async () => [{ uri, nome, descricao }], lerRecurso(uri, { cursor, bytes }) -> { texto, proximo } }
 *
 * O que vale para todos: argumentos conferidos pelo schema, resposta de no máximo 5 MiB e o redator (electron/scrubber.cjs)
 * em tudo o que sai: pasta pessoal, nome de usuário, e-mail, IP, token e chave nunca passam daqui.
 */
'use strict';

const Schema = require('../../ia-tools/schema.cjs');

const TETO_BYTES = 5 * 1024 * 1024;
const PADRAO_BYTES = 256 * 1024;
const BYTES = 'nexo/bytes';
const CURSOR = 'nexo/cursor';
const INVALIDO = -32602;
const FUNDO_MAX = 8;
const CAMPO_SECRETO = /^(?:pass(?:word|wd)?|senha|secret|token|api[-_]?key|chave|authorization|cookie)$/i;

/** Uma cópia dos dados com todo texto passado pelo redator. Número, sim/não e null ficam como estão. */
function limparDados(valor, redigir, fundo = 0) {
  if (typeof valor === 'string') return redigir(valor);
  if (valor === null || typeof valor !== 'object') return typeof valor === 'function' ? undefined : valor;
  if (fundo >= FUNDO_MAX) return '…';
  if (Array.isArray(valor)) return valor.map((v) => limparDados(v, redigir, fundo + 1));
  return Object.fromEntries(Object.entries(valor).map(([k, v]) => [redigir(k), CAMPO_SECRETO.test(k) ? '<oculto>' : limparDados(v, redigir, fundo + 1)]));
}

/** Quantos bytes quem pediu aceita receber, sempre entre 512 e o teto. */
function bytesPedidos(meta) {
  const n = Number(meta?.[BYTES]);
  return Number.isFinite(n) && n > 0 ? Math.min(TETO_BYTES, Math.max(512, Math.floor(n))) : PADRAO_BYTES;
}

const schemaJson = (params) => ({ type: 'object', properties: params?.properties || {}, required: params?.required || [], additionalProperties: false });

/** Um servidor pronto para ligar a um transporte. sdk: as classes do pacote oficial. */
function criarServidor(definicao, { sdk, redigir, versao = '0' }) {
  const { ProtocolError, Server } = sdk;
  const servidor = new Server({ name: `nexo-${definicao.nome}`, version: versao }, { capabilities: { tools: {}, ...(definicao.recursos ? { resources: {} } : {}) } });
  const falha = (texto) => ({ content: [{ type: 'text', text: redigir(texto) }], isError: true });

  servidor.setRequestHandler('tools/list', async () => ({
    tools: definicao.ferramentas.map((f) => ({ name: f.nome, description: f.descricao, inputSchema: schemaJson(f.params), annotations: f.anotacoes, _meta: { palavras: f.palavras || '' } }))
  }));
  servidor.setRequestHandler('tools/call', async ({ params }, contexto) => {
    const ferramenta = definicao.ferramentas.find((f) => f.nome === params.name);
    if (!ferramenta) throw new ProtocolError(INVALIDO, `${definicao.nome} não tem ${params.name}.`);
    const conferido = Schema.validate(ferramenta.params || {}, params.arguments);
    if (!conferido.ok) throw new ProtocolError(INVALIDO, `Argumentos recusados: ${conferido.error}.`);
    let dados;
    try { dados = await ferramenta.rodar(conferido.value, { bytes: bytesPedidos(params._meta), sinal: contexto?.mcpReq?.signal }); } catch (e) { return falha(String(e?.message || e).slice(0, 300)); }
    if (dados?.erro) return falha(String(dados.erro));
    const limpos = limparDados(dados, redigir);
    if (Buffer.byteLength(JSON.stringify(limpos) || '') > TETO_BYTES) return falha('A resposta passou de 5 MiB. Peça uma página menor.');
    return { content: [], structuredContent: { dados: limpos } };
  });
  if (definicao.recursos) {
    servidor.setRequestHandler('resources/list', async () => ({ resources: (await definicao.recursos()).map((r) => ({ uri: r.uri, name: r.nome, description: r.descricao, mimeType: 'text/plain' })) }));
    servidor.setRequestHandler('resources/read', async ({ params }) => {
      let lido;
      try { lido = await definicao.lerRecurso(params.uri, { cursor: params._meta?.[CURSOR], bytes: bytesPedidos(params._meta) }); } catch (e) { throw new ProtocolError(INVALIDO, redigir(String(e?.message || e).slice(0, 300))); }
      return { contents: [{ uri: params.uri, mimeType: 'text/plain', text: redigir(lido.texto) }], _meta: { [CURSOR]: lido.proximo ?? null } };
    });
  }
  return servidor;
}

module.exports = { BYTES, CURSOR, INVALIDO, TETO_BYTES, bytesPedidos, criarServidor, limparDados, schemaJson };
