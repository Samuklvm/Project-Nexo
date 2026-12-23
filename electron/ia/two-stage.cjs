/*
 * Pensar primeiro, formatar depois (v0.11.20, fatia 20.3). Obrigar uma IA a responder em JSON enquanto raciocina piora o
 * raciocínio. Então todo pedido com contrato (src/ia/esquema-json.cjs) vai em duas etapas:
 *
 *   A  a IA pensa e escreve em texto livre, sem formato nenhum
 *   B  o vinculador, um modelo pequeno, passa o texto para o formato e não pode acrescentar nada
 *
 * Na etapa B o formato é garantido por quem gera, quando dá: no Groq, json_schema com strict, sem streaming e sem
 * ferramentas (a documentação deles não aceita junto); no OpenRouter, só provedor que cumpre os parâmetros
 * (require_parameters). Sem nenhum dos dois, vale um modelo grátis comum. Em todos os casos o Nexo confere aqui: o formato,
 * com o Zod, e se cada número, link e frase estava mesmo no texto da etapa A. O que não estava é invenção, e o resultado
 * inteiro é recusado. Se a etapa A já veio no formato, a B não gasta cota.
 */
'use strict';

const Esquema = require('../../src/ia/esquema-json.cjs');
const { numerosConferem } = require('../../src/cortex/ancoras.cjs');

/** Modelos do Groq com strict (console.groq.com/docs/structured-outputs, lida em 23/12/2026), do menor para o maior. */
const GROQ_ESTRITO = Object.freeze(['openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'meta-models/muse-spark-open']);
const PAPEL = 'Você passa um texto para JSON. Copie o que o texto já diz: não conclua, não corrija, não resuma e não acrescente nada. Mantenha o idioma, os números, os códigos e os links iguais. O que o texto não diz fica null, ou a lista fica vazia.';
const RASCUNHO_MAX = 8000;
const PENSAR_MIN = 900; // tokens da etapa A: o raciocínio e a decisão no mesmo texto
const FRASE = 4; // palavras: abaixo disso é código ou rótulo, e quem confere é quem pediu
const PARECIDO = 0.6;

/** O contrato no formato que o modo estrito aceita: todo campo é obrigatório, e o que era opcional pode ser null. */
function estrito(regra, opcional = false) {
  const tipo = opcional ? [regra.type, 'null'] : regra.type;
  if (regra.type === 'object') {
    const nomes = Object.keys(regra.properties || {});
    const certos = new Set(regra.required || []);
    return { type: tipo, properties: Object.fromEntries(nomes.map((n) => [n, estrito(regra.properties[n], !certos.has(n))])), required: nomes, additionalProperties: false };
  }
  if (regra.type === 'array') return { type: tipo, items: estrito(regra.items || { type: 'string' }) };
  return { type: tipo, ...(regra.enum ? { enum: opcional ? [...regra.enum, null] : regra.enum } : {}) };
}
const formato = (esquema) => ({ type: 'json_schema', json_schema: { name: esquema.title || 'resposta', strict: true, schema: estrito(esquema) } });

const palavras = (s) => String(s).toLowerCase().match(/[\p{L}\d]{4,}/gu) || [];
/** Cada folha do JSON estava no rascunho? Frase longa pode mudar uma palavra ou outra; número e link, não. */
function fiel(valor, rascunho, tem = new Set(palavras(rascunho))) {
  if (Array.isArray(valor)) return valor.every((v) => fiel(v, rascunho, tem));
  if (valor && typeof valor === 'object') return Object.values(valor).every((v) => fiel(v, rascunho, tem));
  if (typeof valor === 'number') return numerosConferem(String(Math.abs(valor)), rascunho);
  if (typeof valor !== 'string') return true;
  if (valor.includes('://')) return rascunho.includes(valor.trim());
  if (!numerosConferem(valor, rascunho)) return false;
  const ps = palavras(valor);
  return ps.length < FRASE || ps.filter((p) => tem.has(p)).length >= PARECIDO * ps.length;
}

/** O rascunho já é o JSON pedido? (Cortado no meio só serve a quem aproveita pedaços.) */
function pronto(texto, esquema, inteiro) {
  const lido = Esquema.lerComEsquema(texto, esquema, { inteiro });
  return lido.ok && Object.keys(lido.valor).length > 0;
}

function pedidoDoVinculador(rascunho, esquema) {
  return [
    { role: 'system', content: `${PAPEL} Responda só com um JSON deste formato (JSON Schema):\n${JSON.stringify(estrito(esquema))}` },
    { role: 'user', content: `Texto:\n${rascunho}` }
  ];
}

/** Parte de electron/ia.cjs, depois do enxame: ctx.duasEtapas(mensagens, { esquema, ...o que o ask aceita }). */
function instalar(ctx) {
  const { log } = ctx;

  /** Quem garante o formato na geração, na ordem de preferência, só entre os grátis com folga para o fundo. */
  function vinculadores(tokens) {
    const aceita = new Set((ctx.pub.models?.list || []).filter((m) => (m.supported_parameters || []).includes('structured_outputs')).map((m) => m.id));
    const todos = ctx.candidatosDoFundo(tokens);
    const groq = todos.filter((c) => c.provedor.id === 'groq' && GROQ_ESTRITO.includes(c.modelo.id)).sort((a, b) => GROQ_ESTRITO.indexOf(a.modelo.id) - GROQ_ESTRITO.indexOf(b.modelo.id));
    const router = todos.filter((c) => c.provedor.id === 'openrouter' && aceita.has(c.modelo.id));
    return [...groq.slice(0, 1).map((c) => ({ ...c, extra: { stream: false } })), ...router.slice(0, 1).map((c) => ({ ...c, extra: { provider: { require_parameters: true } } }))];
  }

  /** O fundo não mostra o raciocínio de quem só copia: os avisos ao vivo ficam na etapa A. */
  async function vincular(rascunho, esquema, { signal, maxTokens, inteiro, freeOnly, fundo, origem }) {
    const msgs = pedidoDoVinculador(rascunho, esquema);
    const serve = (texto) => {
      const lido = Esquema.lerComEsquema(texto, esquema, { inteiro });
      if (!lido.ok) return null;
      if (fiel(lido.valor, rascunho)) return JSON.stringify(lido.valor);
      log('ia', `vinculador, ${esquema.title}: acrescentou algo que o texto não dizia`, 'aviso');
      return null;
    };
    const tokens = Math.ceil(msgs.reduce((n, m) => n + m.content.length, 0) / 4) + maxTokens;
    for (const c of vinculadores(tokens)) {
      // eslint-disable-next-line no-await-in-loop -- o segundo só se o primeiro não servir
      const r = await ctx.governar(2, { signal, conta: false }, (sinal) => ctx.perguntarUma(c, msgs, { signal: sinal, maxTokens, quem: 'vinculador', extra: { ...c.extra, response_format: formato(esquema) } }));
      const texto = r && serve(r.texto);
      if (r) void ctx.qualidade.anotar('pedido', esquema.title, Boolean(texto));
      if (texto) return { texto, modelo: r.modelo };
    }
    const r = await ctx.ask(msgs, { signal, maxTokens, freeOnly, origem, esquema, intencao: 'resumo', ...(fundo === undefined ? {} : { fundo }) }).catch((e) => {
      if (e?.kind === 'cancelado' || signal?.aborted) throw e;
      log('ia', `vinculador: ${e?.message || e}`, 'aviso');
      return null;
    });
    const texto = r && serve(r.text);
    return texto ? { texto, modelo: r.model } : null;
  }

  /** -> o mesmo do ask, com text no formato pedido ('' se não deu) e rascunho com o que a IA pensou. */
  ctx.duasEtapas = async (mensagens, { esquema, inteiro = false, maxTokens = 500, ...opcoes }) => {
    const a = await ctx.ask(mensagens, { ...opcoes, maxTokens: Math.max(maxTokens, PENSAR_MIN) });
    if (pronto(a.text, esquema, inteiro)) {
      void ctx.qualidade.anotar('pedido', esquema.title, true);
      return { ...a, rascunho: a.text, vinculador: null };
    }
    if (a.incomplete || !a.text) return { ...a, text: '', rascunho: a.text, vinculador: null }; // meio raciocínio não vira decisão
    const rascunho = ctx.redact(a.text).slice(0, RASCUNHO_MAX);
    const b = await vincular(rascunho, esquema, { ...opcoes, maxTokens, inteiro });
    await ctx.savePublic();
    return { ...a, text: b ? b.texto : '', rascunho, vinculador: b ? b.modelo : null };
  };
}

module.exports = { GROQ_ESTRITO, estrito, fiel, formato, instalar, pedidoDoVinculador };
