/*
 * A volta das ferramentas na Conversa (0.11.17, itens 22 e 26): pergunta com o catálogo no pedido de sistema, segura os
 * pedidos de ferramenta (<nexo-tool> e os outros dialetos, ver dialetos.cjs) enquanto a resposta chega (a pessoa nunca vê o pedido cru), roda os pedidos pelo executor e, se
 * alguma ação deu resultado, pede à IA uma segunda rodada curta para concluir com o que foi MEDIDO (sem ferramentas:
 * a conclusão nunca pede outra ação sozinha).
 *
 * askWithTools({ ask, messages, executor, permission, signal, onDelta, onStep, onThought, prefer, maxTokens })
 *   -> { out, acoes }   out é o mesmo formato do ia.ask, com o texto limpo (sem blocos) e custo/tokens somados.
 * Sem executor, é o ia.ask de sempre.
 */
'use strict';

const Schema = require('./schema.cjs');

const FOLLOW_TOKENS = 500;

/** O catálogo entra no fim do pedido de sistema (ou num pedido de sistema novo, se a conversa não tiver um). */
function withCatalog(messages, prompt) {
  const list = Array.isArray(messages) ? messages.slice() : [];
  const i = list.findIndex((m) => m && m.role === 'system');
  if (i < 0) return [{ role: 'system', content: prompt }, ...list];
  list[i] = { ...list[i], content: `${list[i].content}\n\n${prompt}` };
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

async function askWithTools({ ask, messages, executor = null, permission = 'observar', signal, onDelta = null, onStep = null, onThought = null, prefer = null, maxTokens = 800 }) {
  const base = { signal, maxTokens, onStep, onThought, prefer };
  if (!executor) return { out: await ask(messages, { ...base, onDelta }), acoes: [] };

  // Os nomes das ferramentas: um JSON solto só conta como pedido se nomear uma delas (senão é só exemplo na resposta).
  const names = new Set(executor.list().map((t) => t.name));
  const live = filtered(onDelta, names);
  const first = await ask(withCatalog(messages, Schema.toolPrompt(executor.list(), { permission })), { ...base, onDelta: live.feed });
  live.flush();
  const calls = Schema.parseCalls(first.text, { names });
  const shown = Schema.stripCalls(first.text, { names });
  if (!calls.length) return { out: { ...first, text: shown || String(first.text || '').trim() }, acoes: [] };

  step(onStep, { step: 'ferramentas' });
  const acoes = await executor.handle(calls);
  // Só as pendentes (esperando o Confirmar): o cartão já diz tudo, sem gastar outra rodada.
  if (!acoes.some((a) => a.estado !== 'pendente')) {
    const text = shown || (acoes.length === 1 ? 'Preparei a ação abaixo; ela só roda quando você confirmar.' : 'Preparei as ações abaixo; elas só rodam quando você confirmar.');
    return { out: { ...first, text }, acoes };
  }

  step(onStep, { step: 'concluindo' });
  if (shown && typeof onDelta === 'function') onDelta('\n\n');
  const follow = [
    ...messages,
    { role: 'assistant', content: shown || '(pedi as ferramentas)' },
    { role: 'user', content: `Resultado das ações que o Nexo rodou agora:\n${executor.resultsText(acoes)}\n\nConclua a resposta à pessoa em poucas frases, com os números medidos. Não peça outra ferramenta nem invente resultado.` }
  ];
  const tail = filtered(onDelta, names);
  let second;
  try {
    // Outra etapa da mesma tarefa (17.5): concluir com os números medidos é um resumo; o roteador pode trocar de modelo.
    second = await ask(follow, { ...base, maxTokens: FOLLOW_TOKENS, onDelta: tail.feed, onThought: null, intencao: 'resumo' });
    tail.flush();
  } catch (e) {
    if (signal && signal.aborted) throw e;
    // A conclusão falhou, mas as ações rodaram: a resposta fica com o texto da primeira rodada e os cartões.
    return { out: { ...first, text: shown || 'Rodei o que você pediu; o resultado está nos cartões abaixo.' }, acoes };
  }
  const text = [shown, Schema.stripCalls(second.text, { names })].filter(Boolean).join('\n\n');
  return { out: { ...first, ...sumUsage(first, second), text, incomplete: first.incomplete || second.incomplete, truncated: first.truncated || second.truncated }, acoes };
}

module.exports = { askWithTools, withCatalog };
