/*
 * Ferramentas da IA (0.11.17, itens 22 e 25): o contrato formal entre a Conversa e o Nexo.
 *
 * Cada ferramenta declara um JSON Schema (subconjunto: object com properties de string/number/integer/boolean/enum,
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
const MAX_ARGS = 2000; // caracteres do JSON de argumentos
const NAME_RE = /^[a-z][a-z0-9_]{2,40}$/;
const OPEN = '<nexo-tool';
const CLOSE = '</nexo-tool>';
const BLOCK_RE = /<nexo-tool\s+name="([a-z][a-z0-9_]{2,40})"\s*>([\s\S]*?)<\/nexo-tool>/g;

/** Decide o que fazer com uma ação: 'auto' (roda já) ou 'confirmar' (cartão com Confirmar/Recusar). */
function decide(classe, permission) {
  if (classe === 'leitura') return 'auto';
  if (classe === 'reversivel' && permission === 'sozinho') return 'auto';
  return 'confirmar';
}

const typeOk = (type, v) => (type === 'string' ? typeof v === 'string'
  : type === 'boolean' ? typeof v === 'boolean'
    : type === 'integer' ? Number.isInteger(v)
      : type === 'number' ? typeof v === 'number' && Number.isFinite(v) : false);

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
    const v = input[key];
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

/** O trecho do pedido de sistema que ensina o protocolo (português; a resposta sai no idioma da pessoa). */
function toolPrompt(tools, { permission = 'observar' } = {}) {
  return [
    'FERRAMENTAS DO NEXO (você controla o app e o PC por elas, nunca por texto solto):',
    catalog(tools),
    `Para usar uma, escreva sozinha numa linha: ${OPEN} name="NOME">{"arg": valor}${CLOSE} (JSON válido, só os argumentos do schema).`,
    `No máximo ${MAX_CALLS} por resposta. Use só quando a pessoa pedir uma ação ou um dado que a ferramenta traz; numa pergunta comum, só responda.`,
    'Classes: leitura roda já; reversivel roda já só no modo "Testar sozinho" (senão a pessoa confirma); destrutiva sempre espera a pessoa confirmar.',
    `Permissão atual do Cortex: ${permission}. A saúde e o desempenho do PC vêm primeiro: nunca proponha ação que atrapalhe um jogo ou um teste do Cortex em andamento.`,
    'Depois de pedir a ferramenta, pare: o Nexo roda, mostra o cartão com o resultado e o botão Desfazer, e te devolve o resultado para você concluir em poucas frases.'
  ].join('\n');
}

/** Os pedidos de ferramenta escritos no texto (na ordem). JSON quebrado vira um pedido com erro (nunca roda). */
function parseCalls(text) {
  const out = [];
  for (const m of String(text || '').matchAll(BLOCK_RE)) {
    const raw = m[2].trim();
    let args = null;
    let error = null;
    if (raw.length > MAX_ARGS) error = 'argumentos grandes demais';
    else if (raw) { try { args = JSON.parse(raw); } catch { error = 'JSON inválido'; } }
    else args = {};
    out.push({ name: m[1], args, ...(error ? { error } : {}) });
  }
  return out;
}

/** O texto sem os blocos de ferramenta (o que a pessoa lê). */
function stripCalls(text) {
  const linhas = String(text || '').replace(BLOCK_RE, '').split('\n').map((l) => l.trimEnd());
  // No máximo uma linha vazia seguida (sem regex com repetição, que pode ficar lenta em texto hostil).
  const out = linhas.filter((l, i) => l !== '' || i === 0 || linhas[i - 1] !== '');
  return out.join('\n').trim();
}

/**
 * Filtro ao vivo: recebe pedaços do texto e devolve só o que a pessoa pode ver (o que está dentro de um bloco de
 * ferramenta, ou que pode ser o começo de um, fica segurado). flush() solta o resto (bloco aberto e nunca fechado some).
 */
function createToolFilter() {
  let hold = '';
  let inside = false;
  function feed(chunk) {
    hold += String(chunk || '');
    let out = '';
    for (;;) {
      if (inside) {
        const end = hold.indexOf(CLOSE);
        if (end < 0) return out;
        hold = hold.slice(end + CLOSE.length);
        inside = false;
        continue;
      }
      const start = hold.indexOf(OPEN);
      if (start >= 0) { out += hold.slice(0, start); hold = hold.slice(start); inside = true; continue; }
      // Segura só o fim que ainda pode virar "<nexo-tool".
      let keep = 0;
      for (let n = Math.min(OPEN.length - 1, hold.length); n > 0; n--) if (OPEN.startsWith(hold.slice(-n))) { keep = n; break; }
      out += hold.slice(0, hold.length - keep);
      hold = hold.slice(hold.length - keep);
      return out;
    }
  }
  function flush() { const rest = inside ? '' : hold; hold = ''; inside = false; return rest; }
  return { feed, flush };
}

/** Confere uma definição de ferramenta (os testes passam todas por aqui). */
function checkTool(t) {
  return Boolean(t && NAME_RE.test(t.name) && CLASSES.includes(t.classe) && typeof t.description === 'string' && t.description.length >= 10
    && t.params && typeof t.params === 'object' && typeof t.run === 'function');
}

module.exports = { CLASSES, MAX_CALLS, checkTool, createToolFilter, decide, parseCalls, stripCalls, toolPrompt, validate };
