/*
 * Sanitizador universal (v0.11.18, item 27): um redator só para tudo o que pode sair do PC ou ficar em log. O registro
 * de erros, os pedidos às IAs e o roteador usam este arquivo; regra nova entra aqui e vale para todos.
 *
 *   makeRedactor({ home, user }) → (texto) => texto sem pasta pessoal, nome de usuário, e-mail, IP, MAC, token nem chave
 *   cleanContext(valor, redact)  → objeto com os campos de nome secreto ocultos e o resto redigido
 *
 * Os endereços do próprio PC (127.x e 0.0.0.0) ficam: não identificam ninguém e são o que explica um erro de loopback.
 */
'use strict';

const SECRET_KEY = /pass(word|wd)?|senha|secret|token|api[-_]?key|apikey|^key$|chave|authorization|cookie|session|sess(ao|ão)|credential|bearer|e-?mail|private/i;
const SECRET_NAMES = 'access_token|refresh_token|id_token|token|key|apikey|api_key|secret|client_secret|password|passwd|senha|authorization|cookie|session|sessionid|private_key';

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/* Chaves dos provedores pelo prefixo: Anthropic, OpenRouter, OpenAI (sk-proj-, sk-svcacct- e as antigas), Google, Groq,
 * NVIDIA e GitHub. As de prefixo longo saem mesmo cortadas no meio; o "sk-" solto pede mais texto para não pegar palavra. */
const CHAVES = [
  /\bsk-(?:ant|or|proj|svcacct|admin)-[A-Za-z0-9_-]{6,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bAIza[A-Za-z0-9_-]{20,}/g,
  /\bgsk_[A-Za-z0-9]{8,}/g,
  /\bnvapi-[A-Za-z0-9_-]{8,}/g,
  /\b(?:gh[oprsu]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,})/g
];

const IPV4 = /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w]|\.\d)/g;
/** IPv6 de verdade (global, local único ou de enlace): com "::" ou os 8 grupos. "std::string" e horas não entram. */
const IPV6 = /(?<![\w:])(?:[23][0-9a-f]{3}|f[cde][0-9a-f]{2}):[0-9a-f:]{2,38}/gi;
const ip4 = (ip) => (ip.startsWith('127.') || ip === '0.0.0.0' ? ip : '<ip>');
const ip6 = (ip) => (ip.includes('::') || ip.split(':').length === 8 ? '<ip>' : ip);

/** Esconde o que identifica a pessoa ou abre portas: pasta pessoal, nome de usuário, e-mails, IPs, tokens e chaves. */
function makeRedactor({ home = '', user = '' } = {}) {
  const rules = [];
  // A pasta pessoal em qualquer grafia de barra (C:\Users\x, C:/Users/x).
  if (home && home.length > 3) rules.push([new RegExp(String(home).split(/[\\/]+/).filter(Boolean).map(escapeRegex).join(String.raw`[\\/]+`), 'gi'), '~']);
  // Pasta de outro usuário: o nome pode ter espaços quando vem seguido de outra pasta.
  rules.push([/([a-z]:[\\/]+Users[\\/]+)[^\\/"'`:*?<>|\r\n]+(?=[\\/])/gi, '$1<usuário>']);
  rules.push([/([a-z]:[\\/]+Users[\\/]+)(?!<usuário>)[^\\/\s"'`:*?<>|]+/gi, '$1<usuário>']);
  rules.push([/(\/(?:home|Users)\/)[^/\s"'`]+/g, '$1<usuário>']);
  // E-mails (o e-mail de quem aceitou mandar vai em campo próprio, nunca no texto do erro). Antes do
  // nome de usuário: trocado primeiro, o nome partiria o e-mail e sobraria um pedaço dele.
  rules.push([/\b[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}\b/g, '<e-mail>']);
  if (user && user.length > 2) rules.push([new RegExp(String.raw`\b${escapeRegex(user)}\b`, 'gi'), '<usuário>']);
  // Segredos em URL/texto (nome=valor) e em JSON ("nome": "valor" ou "nome": 123).
  rules.push([new RegExp(String.raw`\b(${SECRET_NAMES})=([^&\s"']+)`, 'gi'), '$1=<oculto>']);
  rules.push([new RegExp(String.raw`(["'])(${SECRET_NAMES})\1(\s*:\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,}\]\s]+)`, 'gi'), '$1$2$1$3"<oculto>"']);
  // Cabeçalhos HTTP com credencial (até o fim da linha).
  rules.push([/\b(authorization|proxy-authorization|cookie|set-cookie|x-api-key)(\s*:\s*)(?:(Bearer|Basic|Digest|Token) )?[^\r\n]*/gi, (_m, name, sep, scheme) => `${name}${sep}${scheme ? `${scheme} ` : ''}<oculto>`]);
  rules.push([/([?&]code=)[^&\s"']+/gi, '$1<oculto>']);
  rules.push([/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, 'Bearer <oculto>']);
  rules.push([/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, '<jwt oculto>']);
  for (const chave of CHAVES) rules.push([chave, '<chave oculta>']);
  rules.push([/\b[0-9A-F]{32}\b/g, '<chave oculta>']);
  rules.push([/\b[0-9A-F]{2}(?:[:-][0-9A-F]{2}){5}\b/gi, '<mac>']);
  rules.push([IPV4, ip4]);
  rules.push([IPV6, ip6]);
  return (value) => {
    let text = String(value ?? '');
    for (const [pattern, replacement] of rules) text = text.replace(pattern, replacement);
    return text;
  };
}

/** Contexto estruturado: campos com nome de segredo saem antes de virar texto; o resto passa pelo redator. */
function cleanContext(value, redact, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redact(value).slice(0, 400);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth > 4) return '…';
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => cleanContext(item, redact, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value).slice(0, 30)) out[redact(key).slice(0, 40)] = SECRET_KEY.test(key) ? '<oculto>' : cleanContext(item, redact, depth + 1);
    return out;
  }
  return String(value).slice(0, 80);
}

module.exports = { cleanContext, makeRedactor };
