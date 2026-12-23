/*
 * O enxame (v0.11.19, fatia 19.2, item 15): a mesma pergunta para várias IAs grátis ao mesmo tempo, cada uma de uma
 * família e, quando dá, de um provedor diferente. Modelos parecidos erram parecido: quatro cópias do mesmo Llama não
 * são quatro opiniões. Quem confere e vota é src/cortex/bon-mav.cjs.
 *
 *  - Só trabalho de fundo: respeita o orçamento que deixa metade de cada limite grátis para a pessoa, e nunca usa chave
 *    paga. Provedor que treina com as perguntas só entra quando faltam os outros, com o redator duplo.
 *  - Cada IA responde uma vez, sem troca nem retomada: a que falhar fica de fora, e as outras bastam.
 *  - desempatar(): o conselheiro (item 18). Uma pergunta à chave paga da pessoa, só com a chave "Desempate" ligada e o
 *    teto do mês com folga.
 */
'use strict';

const { anelDe } = require('./router.cjs');
const { chaveDe } = require('./governador.cjs');

const MAX = 5;
const FAMILIAS = /(gpt-oss|gpt|llama|qwen|gemini|gemma|mistral|magistral|ministral|codestral|deepseek|nemotron|glm|kimi|minimax|phi|granite|command|hermes|olmo|hunyuan|ernie|seed|step|grok|claude|lfm)/i;
const DA_MESMA_CASA = Object.freeze({ gemma: 'gemini', magistral: 'mistral', ministral: 'mistral', codestral: 'mistral', gpt: 'gpt-oss' });

/** "meta-llama/llama-4-scout:free" -> "llama". Sem família conhecida, vale o nome antes da barra. */
function familiaDe(id) {
  const s = String(id || '').toLowerCase();
  const m = FAMILIAS.exec(s.split('/').at(-1)) || FAMILIAS.exec(s);
  if (!m) return s.split('/')[0] || 'outra';
  return DA_MESMA_CASA[m[1]] || m[1];
}

/**
 * Até n candidatos, os mais diferentes primeiro: família nova vale mais que provedor novo, e quem não treina com as
 * perguntas vem antes. candidatos: [{ provedor, modelo }] já na ordem do rodízio. sobra(c) -> pedidos que ainda cabem.
 */
function escolher(candidatos, n, { evitar = [], sobra = () => Infinity } = {}) {
  const fora = new Set(evitar);
  const livres = candidatos.map((c, i) => ({ c, i, familia: familiaDe(c.modelo.id) })).filter((x) => !fora.has(x.familia));
  const usos = new Map();
  const familias = new Map();
  const out = [];
  while (out.length < Math.min(n, MAX) && livres.length) {
    const nota = (x) => 100 * (familias.get(x.familia) || 0) + 20 * (usos.get(x.c.provedor.id) || 0) + (anelDe(x.c.provedor) === 'com-treino' ? 50 : 0) + x.i;
    livres.sort((a, b) => nota(a) - nota(b));
    const x = livres.shift();
    if (sobra(x.c) <= (usos.get(x.c.provedor.id) || 0)) continue;
    usos.set(x.c.provedor.id, (usos.get(x.c.provedor.id) || 0) + 1);
    familias.set(x.familia, (familias.get(x.familia) || 0) + 1);
    out.push({ ...x.c, familia: x.familia });
  }
  return out;
}

function instalar(ctx) {
  const { Models, Providers, QUEUE, Stream, ask, falha, invalidOf, load, log, now, provPub, redact, savePublic, streamChat, OPENROUTER } = ctx;
  const ROTA = Object.freeze({ intencao: 'reflexao', confianca: 1, explicita: true });
  const limpar = (mensagens) => mensagens.map((m) => ({ role: m.role === 'system' || m.role === 'assistant' ? m.role : 'user', content: redact(String(m.content || '')).slice(0, 12000) }));

  /** As listas de modelos e a cota da chave, se ainda não vieram ou envelheceram (o mesmo que o ask faz antes de perguntar). */
  async function atualizarListas() {
    const quieto = (e) => log('ia', e);
    if (ctx.secret) await Promise.all([ctx.refreshKeyInfo(false).catch(() => null), ctx.refreshModels(false).catch(quieto)]);
    await Promise.all(QUEUE.filter((p) => ctx.serve(p, true)).map((p) => ctx.refreshProviderModels(p, false).catch(quieto)));
  }

  /** O limite que o provedor acabou de dizer vale para as próximas perguntas, como na fila de sempre. */
  function anotarFalha(to, modelo, f) {
    if (!to) return;
    const g = provPub(to.id);
    if (f.kind === 'limite-modelo') g.limited[modelo] = now() + Math.max(60000, f.waitMs || 0);
    if (f.kind === 'limite') g.pausedUntil = now() + Math.max(60000, f.waitMs || 0);
    if (f.kind === 'chave') invalidOf[to.id] = true;
  }

  /** Uma pergunta, uma IA, uma tentativa. -> { texto, provedor, modelo, familia } ou null; aoFalhar(motivo) conta por quê. */
  async function perguntarUma({ provedor, modelo, familia }, mensagens, { signal, maxTokens, rota = ROTA, quem = 'enxame', pessoa = false, aoFalhar = null, extra = {} }) {
    const to = provedor === OPENROUTER ? null : provedor;
    const think = Stream.createThinkFilter();
    let texto = '';
    const max = ctx.tokensPara(modelo.id, maxTokens);
    const t = { t0: now(), ttft: 0, tokens: 0, entrada: Math.ceil(mensagens.reduce((n, m) => n + m.content.length, 0) / 4), pago: false, pessoa };
    const r = await streamChat({ model: modelo.id, messages: ctx.paraAnel(to, mensagens), max_tokens: max, stream: true, ...Providers.extraBody(to, modelo.id, max), ...extra }, {
      signal, to, onContent: (x) => { if (!t.ttft) t.ttft = now(); texto += think.feed(x); }, onHidden: () => { if (!t.ttft) t.ttft = now(); }
    });
    texto = (texto + think.flush()).trim();
    t.tokens = Number(r.usage?.completion_tokens) || Math.ceil(texto.length / 4);
    if (r.ok && texto) {
      ctx.medir(to, modelo.id, rota, r, t);
      ctx.countUse(to);
      return { texto, provedor: provedor.id, modelo: modelo.id, familia };
    }
    const entrada = { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout };
    const bruto = to ? Providers.classify(to, entrada, now()) : Models.classifyFailure(entrada);
    const f = ctx.medir(to, modelo.id, rota, { ...r, ok: false }, t, bruto) || bruto;
    anotarFalha(to, modelo.id, f);
    if (aoFalhar) aoFalhar(f);
    log('ia', `${quem}, ${provedor.name} ${modelo.id}: ${f.kind} (${r.status})`, 'aviso');
    return null;
  }

  /**
   * -> { respostas: [{ texto, provedor, modelo, familia }], pedidos } na ordem em que foram escolhidas. evitar: famílias
   * que já falaram (quem confere não pode ser parente de quem respondeu). daPessoa: ela está esperando (a conferência da
   * Conversa), então não fica na fila do fundo; a cota continua sendo a do fundo.
   */
  const enxame = (mensagens, opcoes = {}) => ctx.governar(opcoes.daPessoa ? 1 : 2, { signal: opcoes.signal, chave: chaveDe(mensagens) }, (signal) => perguntarATodas(mensagens, { ...opcoes, signal }));
  async function perguntarATodas(mensagens, { n = 3, maxTokens = 500, signal = null, evitar = [] }) {
    await load();
    await atualizarListas();
    const limpas = limpar(mensagens);
    const tokens = Math.ceil(limpas.reduce((s, m) => s + m.content.length, 0) / 4) + maxTokens;
    const eleitas = escolher(ctx.candidatosDoFundo(tokens), n, { evitar, sobra: (c) => ctx.sobraDoFundo(c, tokens) });
    if (!eleitas.length) throw falha('ocupados', { names: '' }, 'ocupado');
    const saidas = await Promise.allSettled(eleitas.map((c) => perguntarUma(c, limpas, { signal, maxTokens })));
    await savePublic();
    const cortada = saidas.find((s) => s.status === 'rejected');
    if (cortada) throw cortada.reason; // só o cancelamento chega aqui: falha de provedor vira null
    return { respostas: saidas.map((s) => s.value).filter(Boolean), pedidos: eleitas.length };
  }

  /** A chave paga desempata. -> { texto, modelo } ou null (desligado, sem chave, sem teto ou sem resposta). */
  async function desempatar(mensagens, { maxTokens = 300, signal = null } = {}) {
    await load();
    if (!ctx.byok().desempate) return null;
    try {
      const r = await ask(mensagens, { signal, maxTokens, soPago: true, intencao: 'reflexao', origem: 'cortex' });
      return { texto: r.text, modelo: r.model };
    } catch (e) {
      if (e?.kind === 'cancelado') throw e;
      log('ia', `desempate: ${e?.message || e}`, 'aviso');
      return null;
    }
  }
  Object.assign(ctx, { desempatar, enxame, perguntarUma });
}

module.exports = { MAX, escolher, familiaDe, instalar };
