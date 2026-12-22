/*
 * O esquema comum das respostas em JSON (0.11.19, item 25): os provedores não concordam sobre response_format nem sobre
 * "tools", então o Nexo pede o JSON em texto, igual para todos, e confere AQUI, com o Zod, o que voltou.
 *
 * O contrato é um pedaço pequeno do JSON Schema (o mesmo das ferramentas em electron/ia-tools/schema.cjs), escrito uma vez:
 *   { type: 'object', properties: { inv: { type: 'integer' }, texto: { type: 'string', maxLength: 240 } }, required: [...] }
 * A coerção só acerta a FORMA que o modelo errou: "3" vira 3, "12,5" vira 12.5, "true" vira true, um item sozinho vira
 * lista, null num campo opcional some. O que não dá para entender sai (o item da lista) ou reprova (o campo
 * obrigatório): nunca é trocado por zero nem por um valor inventado.
 *
 * lerComEsquema(texto, esquema, { inteiro }) -> { ok: true, valor, cortado } | { ok: false, motivo }
 */
'use strict';

const Json = require('./json-tolerante.js');

let z = null; // o Zod só é carregado na primeira resposta (são ~60 ms que a abertura do app não paga)

const NUMERO = /^[-+]?\d{1,15}(?:[.,]\d{1,15})?$/;
const SIM = new Set(['true', 'sim', 'yes']);
const NAO = new Set(['false', 'não', 'nao', 'no']);

function paraNumero(v) {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  return NUMERO.test(s) ? Number(s.replace(',', '.')) : v;
}
function paraBooleano(v) {
  if (typeof v !== 'string') return v;
  const s = v.trim().toLowerCase();
  if (SIM.has(s)) return true;
  return NAO.has(s) ? false : v;
}

function numero(r) {
  let n = r.type === 'integer' ? z.number().int() : z.number();
  if (Number.isFinite(r.minimum)) n = n.min(r.minimum);
  if (Number.isFinite(r.maximum)) n = n.max(r.maximum);
  return z.preprocess(paraNumero, n);
}

function texto(r) {
  if (Array.isArray(r.enum)) return z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.enum(r.enum));
  const max = r.maxLength || 2000;
  return z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string().transform((s) => s.trim().slice(0, max)));
}

/** A lista fica com os itens que servem: um item torto não derruba os outros. */
function lista(r) {
  const item = compilar(r.items || { type: 'string' });
  const max = r.maxItems || 100;
  return z.preprocess((v) => (Array.isArray(v) || v === null || v === undefined ? v : [v]), z.array(z.unknown()).transform((vs) => {
    const bons = [];
    for (const v of vs) {
      if (bons.length >= max) break;
      const x = item.safeParse(v);
      if (x.success) bons.push(x.data);
    }
    return bons;
  }));
}

function objeto(r) {
  const obrigatorios = new Set(r.required || []);
  const campos = {};
  for (const [nome, regra] of Object.entries(r.properties || {})) {
    const c = compilar(regra);
    // Opcional: vazio, null ou torto é o mesmo que não ter vindo.
    campos[nome] = obrigatorios.has(nome) ? c : z.preprocess((v) => (v === null ? undefined : v), c.optional().catch(undefined));
  }
  return z.object(campos).transform((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)));
}

/** Uma regra do contrato -> o esquema do Zod, com a coerção. */
function compilar(r) {
  if (r.type === 'object') return objeto(r);
  if (r.type === 'array') return lista(r);
  if (r.type === 'string') return texto(r);
  if (r.type === 'number' || r.type === 'integer') return numero(r);
  if (r.type === 'boolean') return z.preprocess(paraBooleano, z.boolean());
  throw new Error(`tipo fora do contrato: ${r.type}`);
}

const prontos = new WeakMap(); // o mesmo contrato não é montado duas vezes
function esquemaDe(contrato) {
  z ??= require('zod').z;
  if (!prontos.has(contrato)) prontos.set(contrato, compilar(contrato));
  return prontos.get(contrato);
}

/** Confere um valor já lido. -> { ok, valor } | { ok: false, motivo } */
function conferir(valor, contrato) {
  const r = esquemaDe(contrato).safeParse(valor);
  if (r.success) return { ok: true, valor: r.data };
  const [erro] = r.error.issues;
  return { ok: false, motivo: `${erro.path.join('.') || 'resposta'}: ${erro.message}`.slice(0, 160) };
}

function lerComEsquema(resposta, contrato, { inteiro = false } = {}) {
  const lido = Json.procurar(resposta, { inteiro });
  if (!lido) return { ok: false, motivo: 'sem JSON' };
  const r = conferir(lido.valor, contrato);
  return r.ok ? { ...r, cortado: lido.cortado } : r;
}

module.exports = { conferir, lerComEsquema };
