/*
 * O Ollama pela porta dele (v0.11.20, fatia 20.4, item 61). Pela porta comum (/v1) não dá para dizer o tamanho da
 * conversa: numa placa com menos de 24 GB ele abre o modelo com 4 mil tokens e corta calado o começo de uma pergunta
 * comprida. Pela /api/chat dá, e o Nexo abre o modelo já no tamanho que cabe na placa (vram-planner.cjs).
 *
 *  - Modelo já aberto com espaço para a pergunta fica como está: mudar uma opção faria o Ollama abrir tudo de novo.
 *  - A resposta volta no mesmo formato das outras IAs, então os prazos, o cancelar e a troca de modelo são os de sempre.
 *  - Quanto tempo ele fica na memória depois é decisão da pessoa (OLLAMA_KEEP_ALIVE): o Nexo não mexe nisso.
 */
'use strict';

const { conversaPara, lerFicha, planejar } = require('./vram-planner.cjs');

const PRAZO_MS = 1500;
const LETRAS_POR_TOKEN = 3; // de propósito baixo: errar para mais só gasta um pouco de memória
const SOBRA = 256;
const FIM = 'data: [DONE]\n\n';

const linha = (o) => `data: ${JSON.stringify(o)}\n\n`;

/** As linhas de JSON do Ollama viram o fluxo que o Nexo já sabe ler. */
async function* emFluxo(corpo) {
  const decoder = new TextDecoder();
  let resto = '';
  const traduzir = (texto) => {
    let j;
    try { j = JSON.parse(texto); } catch { return ''; }
    if (j.error) return linha({ error: { message: String(j.error).slice(0, 300), code: 502 } });
    const { content = '', thinking = '' } = j.message || {};
    const delta = { ...(content ? { content } : {}), ...(thinking ? { reasoning: thinking } : {}) };
    const fim = j.done === true;
    return linha({ choices: [{ delta, ...(fim ? { finish_reason: j.done_reason === 'length' ? 'length' : 'stop' } : {}) }], ...(fim ? { usage: { prompt_tokens: j.prompt_eval_count || 0, completion_tokens: j.eval_count || 0 } } : {}) })
      + (fim ? FIM : '');
  };
  for await (const pedaco of corpo) {
    const linhas = (resto + (typeof pedaco === 'string' ? pedaco : decoder.decode(pedaco, { stream: true }))).split('\n');
    resto = linhas.pop();
    yield linhas.map(traduzir).join('');
  }
  if (resto.trim()) yield traduzir(resto);
}

function criarOllama({ fetch, placa = async () => null }) {
  const abertos = new Map(); // modelo -> { base, opcoes, plano, digest }: o que o Nexo abriu e como
  const fichas = new Map(); // digest -> ficha
  const json = async (base, caminho, corpo, signal) => {
    const prazo = AbortSignal.timeout(PRAZO_MS);
    const r = await fetch(`${base}${caminho}`, { ...(corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {}), signal: signal ? AbortSignal.any([signal, prazo]) : prazo });
    if (!r.ok) throw new Error(`${caminho} respondeu ${r.status}`);
    return r.json();
  };
  const doModelo = (lista, id) => (lista?.models || []).find((m) => (m.name || m.model) === id);

  async function fichaDe(base, modelo, signal) {
    const m = doModelo(await json(base, '/api/tags', null, signal), modelo);
    if (!m) return null;
    if (!fichas.has(m.digest)) fichas.set(m.digest, lerFicha(await json(base, '/api/show', { model: modelo }, signal), m.size));
    return fichas.get(m.digest);
  }
  /** Com quais opções pedir: as do modelo já aberto, se servem, ou as que cabem na placa agora. */
  async function opcoesPara(base, modelo, tokens, signal) {
    const vivo = doModelo(await json(base, '/api/ps', null, signal).catch(() => null), modelo);
    const meu = abertos.get(modelo);
    const conversa = conversaPara(tokens);
    const fuiEu = Boolean(vivo && meu) && meu.base === base && meu.opcoes.num_ctx === vivo.context_length;
    if (vivo?.context_length >= conversa || (fuiEu && meu.noLimite)) return fuiEu ? meu.opcoes : { num_ctx: vivo.context_length };
    const [ficha, memoria] = await Promise.all([fichaDe(base, modelo, signal).catch(() => null), placa().catch(() => null)]);
    const plano = planejar({ ficha, tokens, placa: memoria && { total: memoria.total, livre: Number.isFinite(memoria.livre) ? memoria.livre + (vivo?.size_vram || 0) : undefined } });
    const opcoes = plano?.opcoes || { num_ctx: Math.min(conversa, ficha?.conversaMax || conversa) };
    abertos.set(modelo, { base, opcoes, plano, noLimite: opcoes.num_ctx < conversa });
    return opcoes;
  }
  /** No lugar do fetch de uma pergunta: recebe o corpo no formato comum e devolve a resposta no formato comum. */
  async function enviar(base, corpo, signal) {
    const letras = corpo.messages.reduce((n, m) => n + String(m.content || '').length, 0);
    const opcoes = await opcoesPara(base, corpo.model, Math.ceil(letras / LETRAS_POR_TOKEN) + corpo.max_tokens + SOBRA, signal);
    const mandar = (caminho, o) => fetch(`${base}${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify(o) });
    const r = await mandar('/api/chat', { model: corpo.model, messages: corpo.messages, stream: true, options: { ...opcoes, num_predict: corpo.max_tokens, ...(Number.isFinite(corpo.temperature) ? { temperature: corpo.temperature } : {}) } });
    if (r.status === 404) return mandar('/v1/chat/completions', corpo); // um programa que só imita a lista do Ollama
    if (!r.ok || !r.body) return r;
    return { ok: true, status: r.status, headers: new Headers({ 'content-type': 'text/event-stream' }), body: emFluxo(r.body) };
  }
  return { enviar, json, abriu: (modelo) => abertos.has(modelo), plano: (modelo) => abertos.get(modelo)?.plano || null, esquecer: (modelo) => abertos.delete(modelo) };
}

module.exports = { criarOllama, emFluxo };
