/*
 * O lado de dentro do utilityProcess (v0.11.18, itens 1 e 2 do Motor RAGE).
 *
 * instalar(porta, { pool }) escuta o processo principal (process.parentPort) e responde:
 *   { tipo: 'rpc', id, tarefa, dados }  → { tipo: 'rpc', id, ok, valor | erro }
 *   { tipo: 'canal' } + uma MessagePortMain → liga um canal direto com a tela (MessageChannelMain): a tela pede
 *                                            { id, tarefa, dados } e recebe { id, ok, valor | erro } sem passar pelo
 *                                            processo principal (ele nem vê a mensagem).
 *   { tipo: <serviço> }                 → vai para servicos[tipo].receber (o Cortex mora aqui: electron/cortex-remoto).
 *   { tipo: 'fim' }                     → fecha os serviços e o pool e sai do processo.
 * Tarefa pesada com entrada grande vai para o pool de workers; o resto roda aqui mesmo (já está fora da thread
 * principal do app).
 */
'use strict';

const Tarefas = require('./utility-tarefas.cjs');

function instalar(porta, { pool = null, servicos = {}, sair = () => process.exit(0) } = {}) {
  const canais = new Set();

  async function executar(tarefa, dados) {
    if (pool && Tarefas.pesada(tarefa, dados)) return pool.executar(tarefa, dados, { timeoutMs: Object.hasOwn(Tarefas.LONGAS, tarefa) ? Tarefas.LONGAS[tarefa] : undefined });
    return Tarefas.rodar(tarefa, dados);
  }

  async function responder(msg) {
    try { return { id: msg.id, ok: true, valor: await executar(msg.tarefa, msg.dados) }; } catch (erro) { return { id: msg.id, ok: false, erro: erro?.message || String(erro) }; }
  }

  function ligarCanal(p) {
    canais.add(p);
    p.on('message', async (evento) => {
      const msg = evento?.data;
      if (!msg || typeof msg.tarefa !== 'string') return;
      try { p.postMessage(await responder(msg)); } catch { /* a tela fechou no meio */ }
    });
    p.on('close', () => canais.delete(p));
    if (typeof p.start === 'function') p.start();
  }

  porta.on('message', async (evento) => {
    const msg = evento?.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.tipo === 'canal' && evento.ports && evento.ports[0]) { ligarCanal(evento.ports[0]); return; }
    if (msg.tipo === 'rpc') { porta.postMessage({ tipo: 'rpc', ...(await responder(msg)) }); return; }
    if (Object.prototype.hasOwnProperty.call(servicos, msg.tipo)) { servicos[msg.tipo].receber(msg); return; }
    if (msg.tipo === 'fim') {
      for (const s of Object.values(servicos)) { try { s.fechar(); } catch { /* sai do mesmo jeito */ } }
      for (const p of canais) { try { p.close(); } catch { /* já fechado */ } }
      if (pool) await pool.fechar().catch(() => {});
      sair();
    }
  });

  return { canais: () => canais.size, executar };
}

module.exports = { instalar };
