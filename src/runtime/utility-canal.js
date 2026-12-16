/*
 * Canal direto da tela com o processo auxiliar (v0.11.18, item 2 do Motor RAGE).
 *
 * O preload recebe a MessagePort ('utility:canal') e a repassa por window.postMessage({ nexo: 'utility-canal' }).
 * Aqui ela vira Nexo.utility:
 *   chamar(tarefa, dados, { timeoutMs }) → Promise com o resultado, sem passar pelo processo principal
 *   pronto() → há canal aberto?
 *   status() → o modo do processo auxiliar (getUtilityStatus do preload)
 * Se o processo auxiliar reiniciar, chega uma porta nova e o que estava pendente é reenviado por ela. Sem canal (flag
 * app.utilityWorker desligada), chamar() recusa na hora: quem chama decide o caminho local.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoUtilityCanal = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function criarCliente({ alvo, timeoutMs = 15000, agendar = setTimeout } = {}) {
    let porta = null;
    let serial = 0;
    const pendentes = new Map(); // id → { msg, resolve, reject, timer }

    function aoResposta(evento) {
      const r = evento && evento.data;
      const p = r && pendentes.get(r.id);
      if (!p) return;
      clearTimeout(p.timer);
      pendentes.delete(r.id);
      if (r.ok) p.resolve(r.valor); else p.reject(new Error(String(r.erro || 'falha no processo auxiliar')));
    }

    function usar(nova) {
      if (porta) { try { porta.close(); } catch { /* já fechada */ } }
      porta = nova;
      porta.addEventListener('message', aoResposta); // a porta é privada: só o processo auxiliar escreve nela
      if (typeof porta.start === 'function') porta.start();
      for (const p of pendentes.values()) porta.postMessage(p.msg); // reenvia o que a porta antiga deixou no ar
    }

    const minhaOrigem = alvo && alvo.location ? alvo.location.origin : undefined;
    const ouvir = (evento) => {
      if (!evento || evento.source !== alvo) return;
      // só a própria página (o preload posta com destino '/'): em file:// a origem do evento chega como 'null'
      if (evento.origin !== minhaOrigem && evento.origin !== 'null') return;
      if (!evento.data || evento.data.nexo !== 'utility-canal') return;
      if (evento.ports && evento.ports[0]) usar(evento.ports[0]);
    };
    if (alvo && typeof alvo.addEventListener === 'function') alvo.addEventListener('message', ouvir);

    function chamar(tarefa, dados, opcoes = {}) {
      if (!porta) return Promise.reject(new Error('sem canal com o processo auxiliar'));
      serial += 1;
      const msg = { id: serial, tarefa, dados };
      return new Promise((resolve, reject) => {
        const ms = opcoes.timeoutMs || timeoutMs;
        const timer = agendar(() => { if (pendentes.delete(msg.id)) reject(new Error(`tarefa ${tarefa} passou de ${ms} ms`)); }, ms);
        pendentes.set(msg.id, { msg, resolve, reject, timer });
        porta.postMessage(msg);
      });
    }

    function fechar() {
      if (alvo && typeof alvo.removeEventListener === 'function') alvo.removeEventListener('message', ouvir);
      for (const p of pendentes.values()) { clearTimeout(p.timer); p.reject(new Error('canal fechado')); }
      pendentes.clear();
      if (porta) { try { porta.close(); } catch { /* já fechada */ } }
      porta = null;
    }

    return { chamar, fechar, pronto: () => Boolean(porta), pendentes: () => pendentes.size };
  }

  if (typeof window !== 'undefined' && window.Nexo && !window.Nexo.utility) {
    const cliente = criarCliente({ alvo: window });
    // modo do processo auxiliar ('utility' ou 'local'), quedas e flags, para o diagnóstico e o medidor de Ajustes
    cliente.status = () => (window.nexoDesktop && window.nexoDesktop.getUtilityStatus ? window.nexoDesktop.getUtilityStatus() : Promise.resolve(null));
    window.Nexo.utility = cliente;
  }
  return { criarCliente };
});
