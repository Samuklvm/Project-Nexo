/*
 * Dialetos de pedido de ferramenta (0.11.18, Jarvis de verdade): cada modelo grátis pede ferramenta do seu jeito, e na
 * 0.11.17 só o <nexo-tool> era entendido. O resto aparecia cru no chat e não rodava (o Samuel pediu "abre o Spotify" e
 * viu um <function_calls> na tela). Aqui o Nexo lê os formatos comuns, esconde da pessoa e manda para o executor:
 *
 *   <nexo-tool name="pc_abrir_app">{"app": "Spotify"}</nexo-tool>                       o do Nexo
 *   <function_calls><invoke name="pc_abrir_app"><parameter name="app">Spotify</parameter></invoke></function_calls>
 *   <tool_call>{"name": "pc_abrir_app", "arguments": {"app": "Spotify"}}</tool_call>   Qwen, Hermes
 *   {"command": "cortex_modos", "arguments": {"testarComUso": true}}                    JSON solto (ou num ```json)
 *
 * O JSON solto só conta como pedido se o nome for de uma ferramenta que existe (senão é só um exemplo na resposta).
 * Valor de <parameter> chega como texto: o validador do schema converte "true", "12" etc. pelo tipo declarado.
 * Puro: sem disco, sem rede.
 */
'use strict';

const MAX_ARGS = 2000; // caracteres dos argumentos de um pedido
const MAX_HOLD = 4000; // o filtro ao vivo nunca segura mais que isso esperando um JSON fechar
const NAME_RE = /^[a-z][a-z0-9_]{1,40}(?:\.[a-z0-9_]{2,40})?$/; // pc_abrir_app ou jarvis.pc (as meta-ferramentas do MCP)
const TAGS = [
  { open: '<nexo-tool', close: '</nexo-tool>' },
  { open: '<function_calls', close: '</function_calls>' },
  { open: '<tool_call', close: '</tool_call>' },
  { open: '<invoke', close: '</invoke>' }
];
const NEXO_RE = /<nexo-tool\s+name="([a-z][a-z0-9_.]{2,60})"\s*>([\s\S]*?)<\/nexo-tool>/g;
const INVOKE_RE = /<invoke\s+name="([^"]{1,60})"\s*>([\s\S]*?)<\/invoke>/g;
const PARAM_RE = /<parameter\s+name="([^"]{1,60})"\s*>([\s\S]*?)<\/parameter>/g;
const TOOL_CALL_RE = /<tool_call>([\s\S]*?)<\/tool_call>/g;
const WRAP_RE = /<\/?function_calls>/g;

/** Argumentos em texto JSON -> objeto, ou o erro que impede de rodar. */
function argsFrom(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { args: raw };
  const text = String(raw ?? '').trim();
  if (text.length > MAX_ARGS) return { error: 'argumentos grandes demais' };
  if (!text) return { args: {} };
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? { args: v } : { error: 'os argumentos precisam ser um objeto' }; } catch { return { error: 'JSON inválido' }; }
}

/** Um objeto JSON tem cara de pedido? { name|command|tool|function, arguments|parameters|args|input }. */
function callFromObject(obj, names) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const fn = obj.function && typeof obj.function === 'object' ? obj.function : obj; // {"type":"function","function":{...}}
  const name = [fn.name, fn.command, fn.tool, typeof obj.function === 'string' ? obj.function : null].find((v) => typeof v === 'string');
  if (!name || !NAME_RE.test(name)) return null;
  const chave = ['arguments', 'parameters', 'args', 'input'].find((k) => Object.hasOwn(fn, k));
  if (names ? !names.has(name) : !chave) return null; // sem a lista de ferramentas, só com argumentos explícitos
  const { args, error } = argsFrom(chave ? fn[chave] : {});
  return { name, args: args ?? null, ...(error ? { error } : {}) };
}

/** Fim de um objeto JSON que começa em text[start] === '{' (conta chaves fora de strings), ou -1. */
function jsonEnd(text, start) {
  let depth = 0;
  let str = false;
  for (let i = start; i < text.length && i - start <= MAX_HOLD; i++) {
    const c = text[i];
    if (str) { if (c === '\\') i += 1; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '{') depth += 1;
    else if (c === '}') { depth -= 1; if (depth === 0) return i + 1; }
  }
  return -1;
}

/** Blocos JSON candidatos: ```json … ``` ou { … } começando numa linha. -> [{ start, end, body }]. */
function jsonBlocks(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const lineStart = i === 0 || text[i - 1] === '\n';
    if (lineStart && text.startsWith('```', i)) {
      const close = text.indexOf('```', i + 3);
      if (close < 0) break;
      const nl = text.indexOf('\n', i);
      out.push({ start: i, end: close + 3, body: text.slice(nl < 0 || nl > close ? i + 3 : nl + 1, close) });
      i = close + 3;
      continue;
    }
    if (lineStart) {
      let j = i;
      while (text[j] === ' ' || text[j] === '\t') j += 1;
      if (text[j] === '{') { const end = jsonEnd(text, j); if (end > 0) { out.push({ start: i, end, body: text.slice(j, end) }); i = end; continue; } }
    }
    const nl = text.indexOf('\n', i);
    if (nl < 0) break;
    i = nl + 1;
  }
  return out;
}

function parseJsonBlock(body, names) {
  try { return callFromObject(JSON.parse(body.trim()), names); } catch { return null; }
}

/** Todos os pedidos do texto, em ordem, com onde estão (para tirar do que a pessoa lê). */
function scan(text, names = null) {
  const src = String(text || '');
  const found = [];
  for (const m of src.matchAll(NEXO_RE)) { const { args, error } = argsFrom(m[2]); found.push({ at: m.index, end: m.index + m[0].length, call: { name: m[1], args: args ?? null, ...(error ? { error } : {}) } }); }
  for (const m of src.matchAll(INVOKE_RE)) {
    const args = {};
    for (const p of m[2].matchAll(PARAM_RE)) args[p[1]] = p[2].trim();
    const name = m[1].trim();
    const call = NAME_RE.test(name) ? { name, args } : { name: name.slice(0, 40), args: null, error: 'nome de ferramenta inválido' };
    found.push({ at: m.index, end: m.index + m[0].length, call });
  }
  for (const m of src.matchAll(TOOL_CALL_RE)) {
    let call = null;
    try { call = callFromObject(JSON.parse(m[1].trim()), null) || callFromObject(JSON.parse(m[1].trim()), names); } catch { call = { name: 'desconhecida', args: null, error: 'JSON inválido' }; }
    found.push({ at: m.index, end: m.index + m[0].length, call: call || { name: 'desconhecida', args: null, error: 'pedido sem nome' } });
  }
  const dentroDeTag = (pos) => found.some((f) => pos >= f.at && pos < f.end);
  for (const b of jsonBlocks(src)) {
    if (dentroDeTag(b.start)) continue;
    const call = parseJsonBlock(b.body, names);
    if (call) found.push({ at: b.start, end: b.end, call });
  }
  return found.sort((a, b) => a.at - b.at);
}

/** Os pedidos escritos no texto (na ordem). Pedido quebrado vem com `error` e nunca roda. */
function parseCalls(text, { names = null } = {}) {
  return scan(text, names).map((f) => f.call);
}

/** O texto sem os pedidos (o que a pessoa lê), sem linhas vazias repetidas. */
function stripCalls(text, { names = null } = {}) {
  const src = String(text || '');
  let out = '';
  let pos = 0;
  for (const f of scan(src, names)) { if (f.at >= pos) { out += src.slice(pos, f.at); pos = f.end; } }
  out += src.slice(pos);
  const linhas = out.replace(WRAP_RE, '').split('\n').map((l) => l.trimEnd());
  return linhas.filter((l, i) => l !== '' || i === 0 || linhas[i - 1] !== '').join('\n').trim();
}

/**
 * Filtro ao vivo: recebe pedaços da resposta e devolve só o que a pessoa pode ver. Segura o que está dentro de uma tag
 * de pedido (ou pode ser o começo de uma) e todo JSON que começa numa linha até ele fechar: se for pedido, some; se
 * não for, sai inteiro. flush() solta o resto (tag aberta e nunca fechada some).
 */
function createToolFilter({ names = null } = {}) {
  let hold = '';
  let mode = null; // null | { tag } | 'json'
  let lineStart = true;
  const emit = (s) => { if (s) lineStart = s.endsWith('\n'); return s; };
  const possivelInicio = (s) => TAGS.some((t) => t.open.startsWith(s)) || (lineStart && s.length < 3 && '```'.startsWith(s));
  function inicioJson(text) {
    for (let i = 0; i < text.length; i++) {
      const comeco = i === 0 ? lineStart : text[i - 1] === '\n';
      if (!comeco) continue;
      let j = i;
      while (text[j] === ' ' || text[j] === '\t') j += 1;
      if (text[j] === '{' || text.startsWith('```', j)) return i;
    }
    return -1;
  }
  function feed(chunk) {
    hold += String(chunk || '');
    let out = '';
    for (;;) {
      if (mode && mode.tag) {
        const end = hold.indexOf(mode.tag.close);
        if (end < 0) return out;
        hold = hold.slice(end + mode.tag.close.length);
        mode = null;
        continue;
      }
      if (mode === 'json') {
        const blocos = jsonBlocks(hold);
        const b = blocos[0] && blocos[0].start === 0 ? blocos[0] : null;
        if (!b) {
          if (hold.length <= MAX_HOLD) return out;
          out += emit(hold); hold = ''; mode = null; return out; // grande demais para ser pedido: solta
        }
        if (!parseJsonBlock(b.body, names)) out += emit(hold.slice(0, b.end));
        else lineStart = true;
        hold = hold.slice(b.end);
        mode = null;
        continue;
      }
      const tags = TAGS.map((t) => ({ t, at: hold.indexOf(t.open) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
      const tagAt = tags.length ? tags[0].at : -1;
      const jsonAt = inicioJson(tagAt >= 0 ? hold.slice(0, tagAt) : hold);
      if (jsonAt >= 0) { out += emit(hold.slice(0, jsonAt)); hold = hold.slice(jsonAt); mode = 'json'; continue; }
      if (tagAt >= 0) { out += emit(hold.slice(0, tagAt)); hold = hold.slice(tagAt); mode = { tag: tags[0].t }; continue; }
      // Segura só o fim que ainda pode virar uma tag ou o começo de um bloco.
      let keep = 0;
      for (let n = Math.min(16, hold.length); n > 0; n--) if (possivelInicio(hold.slice(-n))) { keep = n; break; }
      const sai = hold.slice(0, hold.length - keep);
      out += emit(sai);
      hold = hold.slice(hold.length - keep);
      return out;
    }
  }
  function flush() {
    let rest = '';
    if (mode === 'json') rest = parseCalls(hold, { names }).length ? '' : hold;
    else if (!mode) rest = hold;
    hold = ''; mode = null; lineStart = true;
    return rest;
  }
  return { feed, flush };
}

module.exports = { TAGS, createToolFilter, parseCalls, stripCalls, jsonEnd };
