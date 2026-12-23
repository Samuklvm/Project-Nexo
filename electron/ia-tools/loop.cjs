/*
 * A volta das ferramentas na Conversa (0.11.17, itens 22 e 26): pergunta com o catálogo no pedido de sistema, segura os
 * pedidos de ferramenta (<nexo-tool> e os outros dialetos, ver dialetos.cjs) enquanto a resposta chega (a pessoa nunca vê o pedido cru), roda os pedidos pelo executor e, se
 * alguma ação deu resultado, pede à IA uma segunda rodada curta para concluir com o que foi MEDIDO (sem ferramentas:
 * a conclusão nunca pede outra ação sozinha). Só quando a IA foi olhar os detalhes de uma ferramenta (tools.discover) ou
 * errou os argumentos, a segunda rodada ainda pode pedir ações: é a tentativa de acertar, uma vez (0.11.18).
 *
 * askWithTools({ ask, messages, executor, permission, sessao, signal, onDelta, onStep, onThought, prefer, maxTokens })
 *   -> { out, acoes, receitas }   out é o mesmo formato do ia.ask, com o texto limpo (sem blocos) e custo/tokens somados.
 *   receitas: as habilidades abertas e se deram certo de primeira (ia/qualidade.cjs); só vem quando houve alguma.
 * Sem executor, é o ia.ask de sempre.
 */
'use strict';

const { t } = require('../../src/i18n.js');
const Schema = require('./schema.cjs');

const FOLLOW_TOKENS = 500;

/**
 * O catálogo entra no pedido de sistema (ou num novo, se a conversa não tiver um): logo depois da parte fixa, quando a
 * mensagem diz onde ela acaba (assim o cache do provedor pago cobre os dois), ou no fim.
 */
function withCatalog(messages, prompt) {
  const list = Array.isArray(messages) ? messages.slice() : [];
  const i = list.findIndex((m) => m && m.role === 'system');
  if (i < 0) return [{ role: 'system', content: prompt }, ...list];
  const { content, fixo } = list[i];
  const corte = fixo > 0 ? fixo : content.length;
  list[i] = { ...list[i], content: `${content.slice(0, corte)}\n\n${prompt}${content.slice(corte)}`, ...(fixo > 0 ? { fixo: corte + 2 + prompt.length } : {}) };
  return list;
}

function sumUsage(a, b) {
  const out = {};
  const cost = (Number(a.costUsd) || 0) + (Number(b.costUsd) || 0);
  if (cost > 0) out.costUsd = Math.round(cost * 1e6) / 1e6;
  if (a.tokens || b.tokens) out.tokens = { in: (a.tokens?.in || 0) + (b.tokens?.in || 0), out: (a.tokens?.out || 0) + (b.tokens?.out || 0) };
  return out;
}

/** Repassa os pedaços ao vivo sem os blocos de ferramenta. */
function filtered(onDelta, names = null) {
  if (typeof onDelta !== 'function') return { feed: null, flush: () => {} };
  const filter = Schema.createToolFilter({ names });
  return {
    feed: (piece) => { const shown = filter.feed(piece); if (shown) onDelta(shown); },
    flush: () => { const rest = filter.flush(); if (rest) onDelta(rest); }
  };
}

const step = (onStep, value) => { if (typeof onStep === 'function') try { onStep(value); } catch { /* a tela é opcional */ } };

const CONCLUA = 'Conclua a resposta à pessoa em poucas frases, com os números medidos. Não peça outra ferramenta nem invente resultado.';
const CORRIGIR = 'Se ainda falta fazer o que a pessoa pediu, escreva agora o pedido certo (é a última chance nesta resposta). Se não falta, conclua em poucas frases, com os números medidos, sem inventar resultado.';
// Olhar o catálogo, procurar uma ferramenta e abrir uma habilidade só preparam o pedido de verdade.
const PREPARA = new Set(['nexo_descobrir', 'mcp_discover', 'mcp_inspect_schema', 'nexo_habilidade']);
/** Uma ação que só preparou a próxima: olhou os detalhes de uma ferramenta ou foi recusada com a correção ao lado. */
const incompleta = (a) => PREPARA.has(a.tool) || Boolean(a.dica);
/** Os cartões que a pessoa vê: olhar o catálogo é assunto interno. */
const mostrar = (acoes) => acoes.filter((a) => !PREPARA.has(a.tool));
/**
 * Cada habilidade aberta deu certo de primeira? Sim quando a IA mediu algo depois de abrir e nenhum pedido foi recusado nem
 * falhou. Um pedido barrado pela permissão ou por um teste em andamento não é culpa da receita: não conta para nenhum lado.
 */
function julgar(todas) {
  const receitas = new Map();
  for (const [i, a] of todas.entries()) {
    if (a.tool !== 'nexo_habilidade' || a.estado !== 'feito' || a.args.anexo) continue;
    const depois = todas.slice(i + 1).filter((d) => !PREPARA.has(d.tool) || d.dica);
    const contam = depois.filter((d) => d.estado !== 'bloqueado');
    if (depois.length && !contam.length) continue;
    receitas.set(a.args.nome, { nome: a.args.nome, versao: a.dados?.versao, ok: contam.length > 0 && contam.every((d) => !d.dica && d.estado !== 'falhou') });
  }
  return receitas.size ? { receitas: [...receitas.values()] } : {};
}
const textoPendente = (acoes) => t(acoes.length === 1 ? 'system.ia.acao.preparei' : 'system.ia.acao.prepareiVarias');

async function askWithTools({ ask, messages, executor = null, permission = 'observar', sessao = undefined, signal, onDelta = null, onStep = null, onThought = null, prefer = null, maxTokens = 800 }) {
  const base = { signal, maxTokens, onStep, onThought, prefer };
  if (!executor) return { out: await ask(messages, { ...base, onDelta }), acoes: [] };

  // Os nomes das ferramentas: um JSON solto só conta como pedido se nomear uma delas (senão é só exemplo na resposta).
  const names = new Set(executor.nomes ? executor.nomes() : executor.list().map((t) => t.name));
  const live = filtered(onDelta, names);
  const comCatalogo = withCatalog(messages, executor.prompt ? executor.prompt({ permission }) : Schema.toolPrompt(executor.list(), { permission }));
  const first = await ask(comCatalogo, { ...base, onDelta: live.feed });
  live.flush();
  const calls = Schema.parseCalls(first.text, { names });
  const shown = Schema.stripCalls(first.text, { names });
  if (!calls.length) return { out: { ...first, text: shown || String(first.text || '').trim() }, acoes: [] };

  step(onStep, { step: 'ferramentas' });
  let acoes = await executor.handle(calls, { sessao });
  const todas = [...acoes]; // na ordem em que foram pedidas, para julgar as habilidades
  // Só as pendentes (esperando o Confirmar): o cartão já diz tudo, sem gastar outra rodada.
  if (!acoes.some((a) => a.estado !== 'pendente')) return { out: { ...first, text: shown || textoPendente(acoes) }, acoes };

  const corrigir = acoes.some(incompleta); // foi olhar os detalhes ou errou os argumentos: pode pedir de novo, uma vez
  step(onStep, { step: 'concluindo' });
  if (shown && typeof onDelta === 'function') onDelta('\n\n');
  const follow = (lista, base0, pedido) => [
    ...base0,
    { role: 'assistant', content: shown || '(pedi as ferramentas)' },
    { role: 'user', content: `Resultado das ações que o Nexo rodou agora:\n${executor.resultsText(lista)}\n\n${pedido}` }
  ];
  const tail = filtered(onDelta, names);
  // Outra etapa da mesma tarefa (17.5): concluir com os números medidos é um resumo; o roteador pode trocar de modelo.
  const rodada = async (msgs) => { const r = await ask(msgs, { ...base, maxTokens: FOLLOW_TOKENS, onDelta: tail.feed, onThought: null, intencao: 'resumo' }); tail.flush(); return r; };
  const falhou = (uso) => ({ out: { ...first, ...uso, text: shown || t('system.ia.acao.rodei') }, acoes: mostrar(acoes) });
  let uso = {};
  let ultima;
  try {
    ultima = await rodada(follow(acoes, corrigir ? comCatalogo : messages, corrigir ? CORRIGIR : CONCLUA));
    uso = sumUsage(first, ultima);
    const outros = corrigir ? Schema.parseCalls(ultima.text, { names }) : [];
    if (outros.length) {
      step(onStep, { step: 'ferramentas' });
      const novas = await executor.handle(outros, { sessao });
      todas.push(...novas);
      acoes = [...acoes.filter((a) => !incompleta(a)), ...novas];
      if (!acoes.some((a) => a.estado !== 'pendente')) return { out: { ...first, ...uso, text: shown || Schema.stripCalls(ultima.text, { names }) || textoPendente(acoes) }, acoes, ...julgar(todas) };
      step(onStep, { step: 'concluindo' });
      ultima = await rodada(follow(acoes, messages, CONCLUA));
      uso = sumUsage({ costUsd: uso.costUsd, tokens: uso.tokens }, ultima);
    }
  } catch (e) {
    if (signal && signal.aborted) throw e;
    // A conclusão falhou, mas as ações rodaram: a resposta fica com o texto da primeira rodada e os cartões.
    return falhou(uso);
  }
  const text = [shown, Schema.stripCalls(ultima.text, { names })].filter(Boolean).join('\n\n');
  return { out: { ...first, ...uso, text, incomplete: first.incomplete || ultima.incomplete, truncated: first.truncated || ultima.truncated }, acoes: mostrar(acoes), ...julgar(todas) };
}

module.exports = { askWithTools, withCatalog };
