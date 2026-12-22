/*
 * O disjuntor do gasto das chaves pagas (0.11.18, itens 36 e 37). O teto do mês (US$) e o teto do dia (tokens, opcional)
 * são da pessoa; aqui mora a conta:
 *
 *  1. pré-voo: antes de mandar, o pior caso do pedido (texto + limite de saída + 30%, src/ia/pricing-catalog.js) precisa
 *     caber no que sobra. Enquanto a resposta não chega, esse valor fica RESERVADO: duas perguntas ao mesmo tempo não
 *     passam juntas pela mesma folga;
 *  2. 80%: um aviso por mês;
 *  3. não coube: a chave paga não é usada (a fila segue nos grátis) e a pessoa é avisada, também uma vez por mês;
 *  4. reconciliação: a resposta diz os tokens de verdade e o gasto troca a reserva pelo valor real. Resposta cortada ou
 *     cancelada no meio também conta (o provedor cobra o que já tinha processado).
 */
'use strict';

const ALERTA = 0.8;
const redondo = (v) => Math.round(v * 1e6) / 1e6;

/** byok: lê (e zera na virada do mês) o registro { capUsd, spentUsd, tokensDia, dia, avisados }. avisar({ nivel, gasto, teto }). */
function criarTeto({ byok, now, avisar = () => {} }) {
  const reservas = new Set(); // { usd, tokens }
  const diaDe = (t) => new Date(t).toISOString().slice(0, 10);
  const soma = (campo) => { let n = 0; for (const r of reservas) n += r[campo]; return n; };

  function usadosHoje(b) {
    const dia = diaDe(now());
    if (!b.dia || b.dia.em !== dia) b.dia = { em: dia, tokens: 0 };
    return b.dia.tokens;
  }
  /** Uma vez por mês cada aviso; o do teto do dia, uma vez por dia. */
  function falar(b, nivel) {
    const chave = nivel === 'dia' ? `dia ${b.dia.em}` : nivel;
    if (b.avisados.includes(chave)) return;
    b.avisados.push(chave);
    try { avisar({ nivel, gasto: b.spentUsd, teto: b.capUsd }); } catch { /* o aviso é opcional */ }
  }

  /** O pior caso cabe? -> a reserva, ou null (a chave paga fica de fora desta pergunta). */
  function reservar({ usd, inTokens = 0, outTokens = 0 }) {
    const b = byok();
    if (!(b.capUsd > 0)) return null;
    const tokens = inTokens + outTokens;
    const hoje = usadosHoje(b);
    const cabeMes = b.spentUsd + soma('usd') + usd <= b.capUsd;
    const cabeDia = !(b.tokensDia > 0) || hoje + soma('tokens') + tokens <= b.tokensDia;
    if (!cabeMes || !cabeDia) { falar(b, cabeMes ? 'dia' : 'bloqueado'); return null; }
    const r = { usd, tokens };
    reservas.add(r);
    return r;
  }
  /** Não gastou nada (recusado antes de começar): a folga volta. */
  const soltar = (r) => { reservas.delete(r); };
  /** O gasto real no lugar da reserva. */
  function conciliar(r, usd, tokens = 0) {
    reservas.delete(r);
    const b = byok();
    b.spentUsd = redondo(b.spentUsd + Math.max(0, usd));
    b.dia.tokens = usadosHoje(b) + Math.max(0, Math.round(tokens));
    if (b.capUsd > 0 && b.spentUsd >= b.capUsd) falar(b, 'bloqueado');
    else if (b.capUsd > 0 && b.spentUsd >= b.capUsd * ALERTA) falar(b, 'alerta');
  }

  /** Para a tela. */
  function estado() {
    const b = byok();
    const fracao = b.capUsd > 0 ? Math.min(1, b.spentUsd / b.capUsd) : 0;
    let nivel = 'livre';
    if (!(b.capUsd > 0)) nivel = 'desligado';
    else if (fracao >= 1 || b.avisados.includes('bloqueado')) nivel = 'bloqueado';
    else if (b.tokensDia > 0 && usadosHoje(b) >= b.tokensDia) nivel = 'dia';
    else if (fracao >= ALERTA) nivel = 'alerta';
    return { nivel, fracao: Math.round(fracao * 1000) / 1000, tokensHoje: usadosHoje(b), tokensDia: b.tokensDia };
  }
  return { reservar, soltar, conciliar, estado };
}

/** O uso que veio do provedor, num formato só. -> { inTokens, outTokens, lidos, escritos } (undefined = não informou). */
function lerUso(u) {
  const n = (v) => (Number.isFinite(v) ? v : undefined);
  const uso = u || {};
  const d = uso.prompt_tokens_details || {};
  return { inTokens: n(uso.prompt_tokens), outTokens: n(uso.completion_tokens), lidos: n(d.cached_tokens) || 0, escritos: n(d.cache_write_tokens) || 0 };
}

module.exports = { criarTeto, lerUso, ALERTA };
