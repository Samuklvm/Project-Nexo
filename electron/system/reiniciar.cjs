/*
 * O reinício do PC (0.11.19, item 59): sempre pedido pela pessoa e nunca forçando programa a fechar.
 *
 * Até a 0.11.18 o Nexo usava "shutdown /r /t 15". No Windows, um prazo maior que zero liga sozinho o /f, que fecha os
 * programas sem perguntar se é para salvar. Agora a contagem é do Nexo, e o comando só sai no fim, com prazo zero:
 *   /g  reinicia e abre de novo os programas que se registraram para voltar (o SHUTDOWN_RESTARTAPPS do Windows)
 *   /r  reinicia simples; é o do teste com reinício, que compara um boot com o outro e não pode mudar o jeito de ligar
 * Quem tem algo sem salvar faz o Windows parar na tela dele e perguntar.
 *
 * createReiniciar({ run, now, agendar, cancelar }) → { pedir({ segundos, modo, antes, falhou }), cancelarPedido(), quando() }
 */
'use strict';

const MODOS = { programas: '/g', simples: '/r' };
/** Outra conta aberta no PC (ERROR_SHUTDOWN_USERS_LOGGED_ON): sem forçar, o Windows recusa. */
const OUTRA_CONTA = 1191;

function createReiniciar({ run, now = Date.now, agendar = setTimeout, cancelar = clearTimeout }) {
  let pedido = null;

  function pedir({ segundos = 15, modo = 'programas', antes = () => {}, falhou = () => {} } = {}) {
    if (pedido) return { ok: true, at: pedido.at }; // dois cliques valem um
    const ms = Math.max(5, Math.min(600, Math.round(Number(segundos)) || 15)) * 1000;
    const atual = { at: now() + ms };
    pedido = atual;
    atual.relogio = agendar(async () => {
      if (pedido !== atual) return;
      pedido = null;
      await antes();
      const { code } = await run('shutdown', [MODOS[modo] || MODOS.programas, '/t', '0']);
      if (code !== 0) await falhou(code === OUTRA_CONTA ? 'outra-conta' : 'recusado');
    }, ms);
    return { ok: true, at: atual.at };
  }

  function cancelarPedido() {
    const havia = Boolean(pedido);
    if (pedido) cancelar(pedido.relogio);
    pedido = null;
    return havia;
  }

  return { pedir, cancelarPedido, quando: () => pedido?.at ?? null };
}

module.exports = { OUTRA_CONTA, createReiniciar };
