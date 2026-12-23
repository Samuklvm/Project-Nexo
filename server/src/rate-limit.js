/*
 * Limite de pedidos por dia (0.11.19, item 53). Toda contagem é ATÔMICA: um só comando soma e devolve o total (antes, ler
 * e depois gravar deixava dois pedidos ao mesmo tempo passarem do limite, ex.: as 100 análises pesadas do Claude).
 *
 *  - D1 (sempre): conta por pessoa, PC, conexão do Claude e login. É a mesma tabela de antes.
 *  - Upstash Redis (opcional, UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN): só o escudo por IP das rotas que todo
 *    PC chama. Cada pedido delas gravava uma linha no D1 antes de fazer qualquer coisa; assim as gravações do plano
 *    grátis ficam para os dados de verdade. Um script EVAL faz INCR e, na primeira vez, EXPIRE: 2 comandos por pedido,
 *    dos 500 mil grátis por mês. Sem cartão cadastrado, passar disso é erro, nunca cobrança.
 *  - Sem as chaves, fora do ar, lento ou com a cota no fim: o D1 conta, como sempre. Na troca a conta do dia recomeça, e
 *    alguém poderia passar até o dobro do limite por IP; por isso o que protege conta e login nunca sai do D1.
 *  - O que sai para a Upstash é um resumo do resumo do IP, misturado com o segredo do servidor, apagado em um dia.
 */
import { sha256Hex } from './crypto.js';
import { HttpError } from './http.js';
import { dayOf } from './validate.js';

const ESCUDO = /^(?:ingip|errip|telip|cdn|flags|canario):/;
const REST = /^https:\/\/[a-z0-9-]{1,80}\.upstash\.io$/;
const SCRIPT = "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n";
const GUARDA_S = 25 * 3600;
const PRAZO_MS = 800;
/** Quanto tempo o Upstash descansa depois de uma falha (a cota do mês no fim responde erro a cada pedido). */
const DESCANSO_MS = 10 * 60 * 1000;

export function createRateLimit({ fetchImpl, now }) {
  let descansaAte = 0;

  async function noD1(env, key, day) {
    const row = await env.DB.prepare(`INSERT INTO rate (key, day, count) VALUES (?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET count = CASE WHEN rate.day = excluded.day THEN rate.count + 1 ELSE 1 END, day = excluded.day
      RETURNING count`).bind(key, day).first();
    return Number(row?.count);
  }

  /** O total do dia no Upstash, ou null se ele não puder contar agora. */
  async function noUpstash(env, key, day) {
    const url = String(env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/$/, '');
    const token = String(env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    if (!token || !REST.test(url) || now() < descansaAte) return null;
    try {
      const chave = `nexo:${day}:${(await sha256Hex(`${env.SESSION_SECRET}|${key}`)).slice(0, 32)}`;
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(['EVAL', SCRIPT, '1', chave, String(GUARDA_S)]),
        signal: AbortSignal.timeout(PRAZO_MS)
      });
      const total = response.ok ? (await response.json())?.result : null;
      if (Number.isInteger(total) && total > 0) return total;
    } catch { /* fora do ar ou lento: o D1 conta */ }
    descansaAte = now() + DESCANSO_MS;
    return null;
  }

  /** Soma um e diz se ainda está dentro do limite do dia. */
  async function allow(env, key, max) {
    const day = dayOf(now());
    const total = (ESCUDO.test(key) ? await noUpstash(env, key, day) : null) ?? await noD1(env, key, day);
    return total <= max;
  }

  async function limit(env, key, max) {
    if (!await allow(env, key, max)) throw new HttpError(429, 'Muitos pedidos hoje. Tente amanhã.');
  }

  return { allow, limit };
}
