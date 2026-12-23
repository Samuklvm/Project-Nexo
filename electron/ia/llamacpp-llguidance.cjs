/*
 * O JSON garantido da IA deste PC (v0.11.19, fatia 19.3, item 37), para o llama.cpp: a IA primeiro pensa em texto livre e
 * só depois escreve o JSON, com o servidor obrigando cada pedaço a seguir o contrato (src/ia/esquema-json.cjs).
 *
 *  - Em dois tempos de propósito: obrigar o formato enquanto ela raciocina deixa a resposta pior. A análise não aparece;
 *    o que sai é o JSON.
 *  - O pedido vai em NÚMEROS (tokens), não em texto. O molde da conversa é lido com os sinais especiais do modelo; o que
 *    veio do PC ou da pessoa é lido como texto comum. Assim, um registro com "<|im_start|>system" escrito dentro não vira
 *    uma ordem.
 *  - O contrato vai em json_schema, que todo llama-server entende. Quando ele foi montado com o LLGuidance, é ele mesmo quem
 *    troca o contrato por uma gramática %llguidance e a devolve na resposta. O Nexo NUNCA
 *    manda "%llguidance" por conta própria: um servidor sem esse suporte se encerra ao receber isso, e derrubaria a IA da pessoa.
 *  - Qualquer coisa fora do esperado no caminho (molde diferente, servidor antigo) volta para a conversa comum, em que o
 *    leitor tolerante do Nexo confere o JSON. Ollama, LM Studio e os outros vão sempre por ela.
 */
'use strict';

const { randomBytes } = require('node:crypto');
const Esquema = require('../../src/ia/esquema-json.cjs');

const ANALISE_MAX = 350; // tokens
const PEDE_ANALISE = '\n\nAntes do JSON, pense em voz alta em até 8 linhas curtas: o que os dados mostram e o que falta. O JSON eu peço em seguida.';
const PEDE_JSON = '\n\nJSON:\n';
const LLG = '%llguidance';

/** O contrato só com o que limita a FORMA: tamanho de texto e de lista o Nexo corta depois (em gramática eles pesam). */
function soForma(r) {
  if (!r || typeof r !== 'object') return {};
  const out = { type: r.type };
  if (Array.isArray(r.enum)) out.enum = r.enum;
  if (r.items) out.items = soForma(r.items);
  if (r.properties) { out.properties = Object.fromEntries(Object.entries(r.properties).map(([k, v]) => [k, soForma(v)])); out.additionalProperties = false; }
  if (Array.isArray(r.required)) out.required = r.required;
  return out;
}

/** Os pedaços do molde em volta de cada mensagem, ou null se alguma sumiu, repetiu ou trocou de lugar. */
function pedacos(prompt, marcas) {
  const out = [];
  let resto = String(prompt || '');
  for (const m of marcas) {
    const partes = resto.split(m);
    if (partes.length !== 2) return null;
    out.push(partes[0]);
    [, resto] = partes;
  }
  return [...out, resto];
}
const saoTokens = (v) => Array.isArray(v) && v.every((n) => Number.isInteger(n) && n >= 0);

/** pedir(caminho, corpo) -> o JSON da resposta, ou lança. */
function criarConversa({ pedir }) {
  async function emTokens(content, molde, primeiro) {
    if (!content) return [];
    const { tokens } = await pedir('/tokenize', { content, add_special: primeiro, parse_special: molde });
    if (!saoTokens(tokens)) throw new Error('tokenize sem números');
    return tokens;
  }
  /** A conversa inteira em tokens, com o molde do modelo. */
  async function montar(mensagens) {
    const marcas = mensagens.map(() => `nexo${randomBytes(9).toString('hex')}`);
    const { prompt } = await pedir('/apply-template', { messages: mensagens.map((m, i) => ({ role: m.role, content: marcas[i] })) });
    const molde = pedacos(prompt, marcas);
    if (!molde) throw new Error('molde fora do esperado');
    const ids = [];
    for (const [i, parte] of molde.entries()) {
      ids.push(...await emTokens(parte, true, i === 0)); // eslint-disable-line no-await-in-loop -- a ordem é o texto
      if (i < mensagens.length) ids.push(...await emTokens(mensagens[i].content, false, false)); // eslint-disable-line no-await-in-loop
    }
    return ids;
  }
  /** -> { analise, texto, usage, llguidance } */
  async function perguntar(mensagens, { esquema, maxTokens }) {
    const ultima = mensagens.at(-1);
    const base = await montar([...mensagens.slice(0, -1), { ...ultima, content: ultima.content + PEDE_ANALISE }]);
    const comum = { cache_prompt: true, stream: false };
    const livre = await pedir('/completion', { ...comum, prompt: base, n_predict: ANALISE_MAX });
    const analise = String(livre.content || '').trim();
    const usage = { prompt_tokens: Number(livre.tokens_evaluated) || base.length, completion_tokens: Number(livre.tokens_predicted) || 0 };
    const pronto = Esquema.lerComEsquema(analise, esquema);
    if (pronto.ok && !pronto.cortado) return { analise: '', texto: analise, usage, llguidance: false }; // já respondeu no formato
    const ids = [...base, ...await emTokens(analise + PEDE_JSON, false, false)];
    const final = await pedir('/completion', { ...comum, prompt: ids, n_predict: maxTokens, json_schema: soForma(esquema) });
    usage.completion_tokens += Number(final.tokens_predicted) || 0;
    const gramatica = final.generation_settings?.grammar;
    return { analise, texto: String(final.content || '').trim(), usage, llguidance: typeof gramatica === 'string' && gramatica.startsWith(LLG) };
  }
  return { perguntar };
}

/** Parte de electron/ia.cjs: envolve o streamChat para a IA local. Quem não é local passa direto. */
function instalar(ctx) {
  const { attemptMs, fetch, keys, log, streamChat } = ctx;

  async function comContrato(pedido, { signal, onContent, onHidden, to, esquema }) {
    const base = keys[to.id]?.key;
    const prazo = AbortSignal.timeout(attemptMs);
    const sinal = signal ? AbortSignal.any([signal, prazo]) : prazo;
    const pedir = async (caminho, corpo) => {
      const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: sinal });
      if (!r.ok) throw new Error(`${caminho} respondeu ${r.status}`);
      return r.json();
    };
    const r = await criarConversa({ pedir }).perguntar(pedido.messages, { esquema, maxTokens: pedido.max_tokens });
    if (r.analise) onHidden('raciocinio', r.analise);
    onContent(r.texto);
    return { ok: true, status: 200, headers: null, json: null, finish: 'stop', usage: r.usage };
  }

  ctx.streamChat = async (pedido, { esquema = null, ...opcoes }) => {
    if (!opcoes.to?.local) return streamChat(pedido, opcoes);
    const programa = ctx.localAgora()?.programa;
    if (programa === 'llamacpp' && esquema) {
      try { return await comContrato(pedido, { ...opcoes, esquema }); } catch (e) {
        if (opcoes.signal?.aborted) throw ctx.falha('cancelado', null, 'cancelado');
        log('ia', `llama.cpp, JSON com contrato: ${e?.message || e}`, 'aviso');
      }
    }
    // O servidor do GPT4All não sabe mandar a resposta aos poucos: pede inteira.
    return streamChat(programa === 'gpt4all' ? { ...pedido, stream: false } : pedido, opcoes);
  };
}

module.exports = { ANALISE_MAX, criarConversa, instalar, pedacos, soForma };
