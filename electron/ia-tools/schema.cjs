/*
 * Ferramentas da IA (0.11.17, itens 22 e 25): o contrato formal entre a Conversa e o Nexo.
 *
 * Cada ferramenta declara um JSON Schema (subconjunto: object com properties de string/number/integer/boolean/object/enum,
 * required, minimum/maximum, maxLength, additionalProperties false). A IA recebe o catálogo no pedido de sistema e pede
 * uma ação escrevendo, numa linha só:
 *
 *   <nexo-tool name="cortex_modos">{"testarComUso": true}</nexo-tool>
 *
 * O formato em texto funciona com todos os modelos grátis (o parâmetro `tools` nativo derruba vários deles no
 * OpenRouter com 404 "sem endpoint com tool use"); os argumentos passam por este validador antes de qualquer coisa rodar,
 * e o que o modelo inventar fora do schema é recusado. Nenhuma regex de frase decide ação (o antigo commandOf saiu).
 *
 * Matriz de confirmação (item 25): cada ferramenta tem uma classe.
 *   leitura     ler, medir ou navegar: roda sempre (nada muda no PC).
 *   reversivel  mudança com volta guardada: roda sozinha só no "Testar sozinho"; senão a pessoa confirma no cartão.
 *   destrutiva  mexe em processo, sistema ou dado: sempre espera o "Confirmar" da pessoa.
 * Puro: sem disco, sem rede.
 */
'use strict';

const CLASSES = ['leitura', 'reversivel', 'destrutiva'];
const MAX_CALLS = 4; // por resposta: o resto vira aviso, nunca roda
const NAME_RE = /^[a-z][a-z0-9_]{2,40}$/;
const OPEN = '<nexo-tool';
const CLOSE = '</nexo-tool>';

/** Decide o que fazer com uma ação: 'auto' (roda já) ou 'confirmar' (cartão com Confirmar/Recusar). */
function decide(classe, permission) {
  if (classe === 'leitura') return 'auto';
  if (classe === 'reversivel' && permission === 'sozinho') return 'auto';
  return 'confirmar';
}

const OBJETO_MAX = 2000; // os argumentos de uma ferramenta de um servidor interno: quem confere o miolo é ele
const typeOk = (type, v) => (type === 'string' ? typeof v === 'string'
  : type === 'boolean' ? typeof v === 'boolean'
    : type === 'integer' ? Number.isInteger(v)
      : type === 'number' ? typeof v === 'number' && Number.isFinite(v)
        : type === 'object' ? Boolean(v) && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length <= OBJETO_MAX : false);

/** Valor que chegou como texto (o <parameter> do XML) no tipo do schema: "true" vira true, "12" vira 12. */
function coerce(type, v) {
  if (typeof v !== 'string') return type === 'string' && typeof v === 'number' && Number.isFinite(v) ? String(v) : v;
  const t = v.trim();
  if (type === 'object' && t.startsWith('{')) { try { return JSON.parse(t); } catch { return v; } }
  if (type === 'boolean' && (t === 'true' || t === 'false')) return t === 'true';
  if ((type === 'integer' || type === 'number') && /^-?\d{1,15}(\.\d{1,15})?$/.test(t)) return Number(t);
  return v;
}

/** Confere args contra o schema. -> { ok: true, value } | { ok: false, error } (value só com as chaves do schema). */
function validate(schema, args) {
  const props = (schema && schema.properties) || {};
  const input = args === undefined || args === null ? {} : args;
  if (typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'os argumentos precisam ser um objeto' };
  for (const key of Object.keys(input)) if (!Object.hasOwn(props, key)) return { ok: false, error: `argumento desconhecido: ${key}` };
  for (const key of schema.required || []) if (!Object.hasOwn(input, key)) return { ok: false, error: `falta o argumento ${key}` };
  const value = {};
  for (const [key, rule] of Object.entries(props)) {
    if (!Object.hasOwn(input, key)) continue;
    const v = coerce(rule.type, input[key]);
    if (!typeOk(rule.type, v)) return { ok: false, error: `${key} precisa ser ${rule.type}` };
    if (Array.isArray(rule.enum) && !rule.enum.includes(v)) return { ok: false, error: `${key} fora das opções` };
    if (typeof v === 'number' && ((rule.minimum !== undefined && v < rule.minimum) || (rule.maximum !== undefined && v > rule.maximum))) return { ok: false, error: `${key} fora do intervalo` };
    if (typeof v === 'string' && (v.length > (rule.maxLength || 200) || (rule.pattern && !new RegExp(rule.pattern, 'u').test(v)))) return { ok: false, error: `${key} inválido` };
    value[key] = v;
  }
  return { ok: true, value };
}

/** O catálogo como a IA lê: nome, classe, o que faz e o schema (JSON compacto). */
function catalog(tools) {
  return tools.map((t) => `- ${t.name} [${t.classe}]: ${t.description}\n  schema: ${JSON.stringify({ type: 'object', properties: t.params.properties || {}, required: t.params.required || [], additionalProperties: false })}`).join('\n');
}

/**
 * O trecho do pedido de sistema que ensina o protocolo (português; a resposta sai no idioma da pessoa). catalogo e
 * exemplo: os do barramento (electron/mcp/app-registry.cjs), no lugar da lista de ferramentas com schema.
 */
function toolPrompt(tools, { permission = 'observar', catalogo = null, exemplo = null } = {}) {
  return [
    'FERRAMENTAS DO NEXO (você controla o app e o PC por elas, nunca por texto solto):',
    catalogo || catalog(tools),
    ...(exemplo ? [`Cada ferramenta tem ações: diga qual em "fazer" e ponha os argumentos dela junto. Exemplo: ${exemplo}`, 'Em dúvida sobre uma ação, ou se ela não está na lista: tools.discover com ferramenta ou busca. O que é só pela tela, abra a área certa com app.navigate.'] : []),
    `Para usar uma, escreva sozinha numa linha: ${OPEN} name="NOME">{"arg": valor}${CLOSE} (JSON válido, só os argumentos do schema). Use só esse formato: nada de <function_calls>, <tool_call> nem JSON solto, e nunca mostre o pedido à pessoa como texto.`,
    `No máximo ${MAX_CALLS} por resposta. Use só quando a pessoa pedir uma ação ou um dado que a ferramenta traz; numa pergunta comum, só responda.`,
    'Classes: leitura (a que não tem marca) roda já; reversivel roda já só no modo "Testar sozinho" (senão a pessoa confirma); destrutiva sempre espera a pessoa confirmar.',
    `Permissão atual do Cortex: ${permission}. A saúde e o desempenho do PC vêm primeiro: nunca proponha ação que atrapalhe um jogo ou um teste do Cortex em andamento.`,
    'Depois de pedir a ferramenta, pare: o Nexo roda, mostra o cartão com o resultado e o botão Desfazer, e te devolve o resultado para você concluir em poucas frases.'
  ].join('\n');
}

// Ler, esconder e filtrar ao vivo os pedidos (todos os formatos que os modelos usam) mora em dialetos.cjs (0.11.18).
const { parseCalls, stripCalls, createToolFilter } = require('./dialetos.cjs');

/** Confere uma definição de ferramenta (os testes passam todas por aqui). */
function checkTool(t) {
  return Boolean(t && NAME_RE.test(t.name) && CLASSES.includes(t.classe) && typeof t.description === 'string' && t.description.length >= 10
    && t.params && typeof t.params === 'object' && typeof t.run === 'function');
}

module.exports = { CLASSES, CLOSE, MAX_CALLS, OPEN, checkTool, createToolFilter, decide, parseCalls, stripCalls, toolPrompt, validate };
