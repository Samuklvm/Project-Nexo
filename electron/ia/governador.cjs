/*
 * O governador das perguntas (v0.11.19, fatia 19.3, item 35): quem vai primeiro quando o Cortex e a pessoa querem a IA ao
 * mesmo tempo, e o freio para um laço no fundo não gastar a cota do dia.
 *
 *  P0  a pessoa esperando uma resposta (Conversa, testar a conexão, imagem): nunca espera ninguém.
 *  P1  trabalho de apoio a um pedido dela (o leitor de registros longos): também não espera, só fica com menos cota.
 *  P2  o fundo: Cortex, enxame, desempate, descobertas, medição de modelos. Espera P0 e P1 acabarem e mais um respiro.
 *
 *  - O limite por minuto dos provedores é da conta inteira: um pensamento de fundo no meio da conversa tiraria a vez dela.
 *  - Se o fundo está usando a IA deste PC e a pessoa pergunta, ele é cortado na hora (a placa de vídeo é uma só).
 *  - Laço: a mesma pergunta mais de 3 vezes em 6 h, ou mais de 30 trabalhos de fundo em uma hora, é recusada antes de sair.
 * Quanto da cota fica guardada para a pessoa mora em orcamento-fundo.cjs.
 */
'use strict';

const { createHash } = require('node:crypto');

const MIN = 60000;
const RESPIRO_MS = 5000;
const ESPERA_MAX_MS = 2 * MIN;
const IGUAIS_MAX = 3;
const IGUAIS_MS = 6 * 60 * MIN;
const POR_HORA = 30;

/** A prioridade pelas opções do ask: fundo é P2; grátis a pedido da pessoa é P1; o resto é ela esperando. */
function prioridadeDe({ freeOnly = false, fundo = freeOnly, soPago = false } = {}) {
  if (fundo || soPago) return 2;
  return freeOnly ? 1 : 0;
}
/** A mesma pergunta dá a mesma chave. O texto não fica guardado, só o resumo dele. */
const chaveDe = (mensagens) => createHash('sha256').update(JSON.stringify((mensagens || []).map((m) => [m?.role, m?.content]))).digest('base64url').slice(0, 22);

function criarGovernador({ now = Date.now, falha, respiroMs = RESPIRO_MS, esperaMaxMs = ESPERA_MAX_MS }) {
  let naFrente = 0; // P0 e P1 andando
  let ultimaDela = -Infinity;
  const fundo = new Set(); // { controle, noLocal }
  const porSinal = new WeakMap();
  const vistas = new Map(); // chave -> [quando]
  let hora = [];
  const acordar = new Set(); // os que esperam a pessoa terminar

  const cancelado = () => falha('cancelado', null, 'cancelado');

  /** Conta o trabalho de fundo, ou recusa se virou laço. */
  function contarFundo(chave) {
    const t = now();
    hora = hora.filter((x) => t - x < 60 * MIN && x <= t);
    if (hora.length >= POR_HORA) throw falha('fundoDemais', null, 'ocupado');
    if (chave) {
      for (const [k, v] of vistas) if (t - v.at(-1) >= IGUAIS_MS) vistas.delete(k);
      const antes = (vistas.get(chave) || []).filter((x) => t - x < IGUAIS_MS && x <= t);
      if (antes.length >= IGUAIS_MAX) throw falha('fundoRepetido', null, 'repetida');
      vistas.set(chave, [...antes, t]);
    }
    hora.push(t);
  }

  /** Até a pessoa terminar, o respiro passar ou alguém cancelar. */
  function pausa(ms, signal) {
    return new Promise((resolve, reject) => {
      const fim = (f) => { clearTimeout(relogio); acordar.delete(acorda); signal?.removeEventListener('abort', corta); f(); };
      const acorda = () => fim(resolve);
      const corta = () => fim(() => reject(cancelado()));
      const relogio = setTimeout(acorda, ms);
      acordar.add(acorda);
      signal?.addEventListener('abort', corta, { once: true });
    });
  }
  async function esperarVez(signal) {
    const limite = Date.now() + esperaMaxMs;
    for (;;) {
      if (signal?.aborted) throw cancelado();
      const falta = naFrente ? esperaMaxMs : respiroMs - (Date.now() - ultimaDela);
      if (falta <= 0) return;
      const resta = limite - Date.now();
      if (resta <= 0) throw falha('fundoEsperou', null, 'ocupado');
      await pausa(Math.min(falta, resta), signal); // eslint-disable-line no-await-in-loop -- acorda quando a pessoa termina
    }
  }

  /** fn(signal) com a vez dela. chave: o resumo da pergunta (null não conta como repetida); conta: false não gasta o teto da hora. */
  async function governar(prioridade, { signal = null, chave = null, conta = true } = {}, fn) {
    if (prioridade < 2) {
      naFrente += 1;
      soltarLocal();
      try { return await fn(signal); } finally {
        naFrente -= 1;
        ultimaDela = Date.now();
        if (!naFrente) for (const acorda of [...acordar]) acorda();
      }
    }
    await esperarVez(signal);
    if (conta) contarFundo(chave);
    const op = { controle: new AbortController(), noLocal: 0 };
    const junto = signal ? AbortSignal.any([signal, op.controle.signal]) : op.controle.signal;
    porSinal.set(junto, op);
    fundo.add(op);
    try { return await fn(junto); } finally { fundo.delete(op); }
  }
  /** Um pedido de fundo à IA deste PC: enquanto ele dura, uma pergunta da pessoa pode cortá-lo. */
  async function noLocal(signal, fn) {
    const op = signal && porSinal.get(signal);
    if (!op) return fn();
    if (naFrente) op.controle.abort(); // a pessoa chegou entre a vez e o pedido
    op.noLocal += 1;
    try { return await fn(); } finally { op.noLocal -= 1; }
  }
  /** Um jogo abriu: o que o fundo pediu à IA deste PC para agora. A resposta que a pessoa espera segue. */
  const soltarLocal = () => { for (const x of fundo) if (x.noLocal) x.controle.abort(); };
  return { governar, noLocal, soltarLocal, estado: () => ({ naFrente, fundo: fundo.size, naHora: hora.length }) };
}

/** Parte de electron/ia.cjs, logo depois do cliente HTTP: ctx.governar() e o streamChat que sabe quem está na IA local. */
function instalar(ctx) {
  const { streamChat } = ctx;
  const g = criarGovernador({ now: ctx.now, falha: ctx.falha, ...ctx.opcoesDoGoverno });
  ctx.governar = g.governar;
  ctx.governo = g;
  ctx.streamChat = (pedido, opcoes) => (opcoes?.to?.local ? g.noLocal(opcoes.signal, () => streamChat(pedido, opcoes)) : streamChat(pedido, opcoes));
}
/** Logo depois do ask: toda pergunta passa pelo governador, de onde vier. */
function envolver(ctx) {
  const { ask } = ctx;
  ctx.ask = (mensagens, opcoes = {}) => {
    const prioridade = prioridadeDe(opcoes);
    return ctx.governar(prioridade, { signal: opcoes.signal, chave: prioridade === 2 ? chaveDe(mensagens) : null }, (signal) => ask(mensagens, { ...opcoes, signal }));
  };
}

module.exports = { ESPERA_MAX_MS, IGUAIS_MAX, POR_HORA, RESPIRO_MS, chaveDe, criarGovernador, envolver, instalar, prioridadeDe };
