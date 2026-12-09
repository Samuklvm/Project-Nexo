/*
 * Cortex → o portão de interrupção (fase 2, fatia 4; ideia 1 do caderno). Puro: sem DOM, sem rede, sem timers.
 *
 * Antes de o Cortex chamar a atenção da pessoa por conta própria (a bolinha no menu, o cartão "O Cortex pede", a
 * vigília, a notificação do sistema), o aviso passa por aqui. É a conta de utilidade esperada da iniciativa mista de
 * Horvitz (CHI 1999), do jeito mais simples que dá para explicar:
 *
 *   falar agora vale a pena se   valor do aviso + custo de continuar calado   >   custo de atrapalhar agora
 *
 *  - valor: o quanto o aviso importa (VALOR, por tipo). "critico" = risco de perder dados ou estragar peça.
 *  - custo de continuar calado: cresce com a espera (um pedido parado há um dia pesa o dobro), até dobrar o valor.
 *  - custo de atrapalhar: depende do que a pessoa está fazendo (CUSTO). Olhando o próprio Cortex: zero. Jogo aberto:
 *    altíssimo. Acabou de sair de um jogo: alto por 3 minutos (ela pode estar entrando em outra partida). PC parado há
 *    1 minuto ou mais: quase nada (pausa natural).
 *  - "Sem interrupções" ligado: nada fala sozinho (nem o "critico"). Os avisos ficam guardados para um resumo, e um
 *    convite guardado nunca vale como "sim".
 *
 *  - surpresa (fase 3): um aviso pode trazer `surpresa` em bits (src/cortex/raciocinio.js, KL do posterior contra o
 *    prior do costume do PC). O valor é multiplicado por 0,5 (rotina, ~0 bit) até 2 (muito novo, >= 3 bits); um aviso
 *    "critico" nunca vale menos que o próprio valor. Sem surpresa informada, nada muda.
 *
 * decide(aviso, ctx, agora) -> { mostrar, guardar, motivo, ganho, custo }
 * resumo(avisos, agora) -> os avisos guardados, do mais importante para o menos, sem repetir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoPortao = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const DIA = 86400000;
  const VALOR = { critico: 10, pedido: 3, manutencao: 2.5, verificacao: 2, resultado: 1.5, info: 1 };
  const CUSTO = { olhando: 0, pausa: 0.5, nexo: 1.5, uso: 2.5, saiuDoJogo: 4, jogo: 12 };
  const POS_JOGO_MS = 180000; // 3 min depois de fechar um jogo ainda conta como "no meio da jogatina"
  const PAUSA_SEG = 60;

  const valorDe = (tipo) => VALOR[tipo] || VALOR.info;
  const SURPRESA_CHEIA = 3; // bits em que o aviso vale o dobro
  /** O peso da novidade: 0,5 (rotina) a 2 (novo); o crítico nunca cai abaixo de 1. Sem surpresa: 1. */
  function fatorSurpresa(aviso, tipo) {
    const s = Number(aviso && aviso.surpresa);
    if (!Number.isFinite(s) || s < 0) return 1;
    const f = Math.min(2, 0.5 + 1.5 * Math.min(1, s / SURPRESA_CHEIA));
    return tipo === 'critico' ? Math.max(1, f) : f;
  }

  /** Quanto custa atrapalhar agora, e por quê (o motivo vira texto na tela). */
  function custo(ctx = {}, agora = Date.now()) {
    if (ctx.olhando === true) return { custo: CUSTO.olhando, onde: 'olhando' };
    if (ctx.jogo === true) return { custo: CUSTO.jogo, onde: 'jogo' };
    if (Number.isFinite(ctx.jogoFim) && agora - ctx.jogoFim >= 0 && agora - ctx.jogoFim < POS_JOGO_MS) return { custo: CUSTO.saiuDoJogo, onde: 'saiu-do-jogo' };
    if (Number.isFinite(ctx.ociosoSeg) && ctx.ociosoSeg >= PAUSA_SEG) return { custo: CUSTO.pausa, onde: 'pausa' };
    if (ctx.nexoEmFoco === true) return { custo: CUSTO.nexo, onde: 'nexo' };
    return { custo: CUSTO.uso, onde: 'uso' };
  }

  /** O custo de continuar calado: cresce com a espera até dobrar o valor do aviso (em 1 dia). */
  function espera(aviso, agora = Date.now()) {
    const desde = Number(aviso && aviso.desde);
    if (!Number.isFinite(desde) || desde > agora) return 0;
    return valorDe(aviso.tipo) * Math.min(1, (agora - desde) / DIA);
  }

  const MOTIVO = {
    'sem-interrupcoes': 'guardado: você pediu sem interrupções',
    jogo: 'esperando: tem um jogo aberto',
    'saiu-do-jogo': 'esperando: você acabou de sair de um jogo e pode entrar em outro',
    uso: 'esperando: você está usando o PC em outra coisa',
    nexo: 'esperando: você está em outra parte do Nexo',
    pausa: 'agora é uma boa hora',
    olhando: 'você está olhando o Cortex'
  };

  function decide(aviso, ctx = {}, agora = Date.now()) {
    const tipo = aviso && VALOR[aviso.tipo] ? aviso.tipo : 'info';
    if (ctx.semInterrupcoes === true) {
      return { mostrar: false, guardar: true, motivo: MOTIVO['sem-interrupcoes'], ganho: 0, custo: Infinity };
    }
    const c = custo(ctx, agora);
    const ganho = valorDe(tipo) * fatorSurpresa(aviso, tipo) + espera({ ...aviso, tipo }, agora);
    const mostrar = ganho > c.custo;
    return { mostrar, guardar: !mostrar, motivo: mostrar ? (c.onde === 'olhando' || c.onde === 'pausa' ? MOTIVO[c.onde] : 'importante o bastante para falar agora') : MOTIVO[c.onde], ganho, custo: c.custo };
  }

  /** Os avisos guardados para o resumo: mais importantes primeiro, depois os mais antigos; um por id. */
  function resumo(avisos, agora = Date.now()) {
    const seen = new Set();
    return (Array.isArray(avisos) ? avisos : []).filter((a) => a && a.id != null && !seen.has(String(a.id)) && seen.add(String(a.id)))
      .map((a) => ({ ...a, tipo: VALOR[a.tipo] ? a.tipo : 'info', peso: valorDe(a.tipo) + espera(a, agora) }))
      .sort((a, b) => b.peso - a.peso || (Number(a.desde) || 0) - (Number(b.desde) || 0));
  }

  return { VALOR, CUSTO, POS_JOGO_MS, PAUSA_SEG, SURPRESA_CHEIA, custo, espera, fatorSurpresa, decide, resumo };
}));
