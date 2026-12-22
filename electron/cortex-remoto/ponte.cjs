/*
 * A ponte entre o processo principal e o Cortex no processo auxiliar (v0.11.18, itens 1 e 17). Os dois lados usam a
 * mesma peça e os dois podem pedir: a tela pergunta ao Cortex, e o Cortex pede ao app um benchmark, o laboratório ou a
 * IA.
 *
 * criarPonte({ enviar, atender }) →
 *   pedir(nome, args)   espera a resposta do outro lado (sem prazo: um teste do laboratório leva o tempo que levar; se
 *                       o processo sair, encerrar() devolve o erro a todos)
 *   avisar(nome, args)  manda sem esperar resposta
 *   receber(msg)        as mensagens que chegam → true se era daqui
 *   encerrar(erro)      recusa o que estava esperando
 *
 * Toda mensagem é { tipo: 'cortex', op: 'pedido' | 'aviso' | 'resposta', ... }.
 */
'use strict';

const TIPO = 'cortex';
/** O que um erro leva para o outro lado: o Cortex decide por `motivo` e `semCusto` se um teste conta como feito. */
const CAMPOS = ['code', 'motivo', 'semCusto', 'offline', 'status'];

function embalarErro(erro) {
  const out = { message: String((erro && erro.message) || erro || 'falha sem detalhe').slice(0, 1000) };
  for (const campo of CAMPOS) if (erro && ['string', 'number', 'boolean'].includes(typeof erro[campo])) out[campo] = erro[campo];
  return out;
}
const abrirErro = (dados) => Object.assign(new Error(String((dados && dados.message) || 'falha no outro processo')), Object.fromEntries(CAMPOS.filter((c) => dados && dados[c] !== undefined).map((c) => [c, dados[c]])));

function criarPonte({ enviar, atender }) {
  const esperando = new Map(); // id → { resolve, reject }
  let serial = 0;

  function pedir(nome, args = []) {
    serial += 1;
    const id = serial;
    return new Promise((resolve, reject) => {
      esperando.set(id, { resolve, reject });
      try { enviar({ tipo: TIPO, op: 'pedido', id, nome, args }); } catch (erro) { esperando.delete(id); reject(erro); }
    });
  }

  function avisar(nome, args = []) {
    try { enviar({ tipo: TIPO, op: 'aviso', nome, args }); return true; } catch { return false; }
  }

  async function responder(msg) {
    let resposta;
    try { resposta = { tipo: TIPO, op: 'resposta', id: msg.id, ok: true, valor: await atender(msg.nome, msg.args || []) }; } catch (erro) { resposta = { tipo: TIPO, op: 'resposta', id: msg.id, ok: false, erro: embalarErro(erro) }; }
    try { enviar(resposta); } catch (erro) {
      // um valor que não atravessa processos (uma função no meio) vira erro, nunca uma espera sem fim
      try { enviar({ tipo: TIPO, op: 'resposta', id: msg.id, ok: false, erro: embalarErro(erro) }); } catch { /* o outro lado saiu */ }
    }
  }

  function receber(msg) {
    if (!msg || msg.tipo !== TIPO) return false;
    if (msg.op === 'resposta') {
      const p = esperando.get(msg.id);
      if (!p) return true;
      esperando.delete(msg.id);
      if (msg.ok) p.resolve(msg.valor); else p.reject(abrirErro(msg.erro));
    } else if (msg.op === 'pedido') void responder(msg);
    else if (msg.op === 'aviso') Promise.resolve().then(() => atender(msg.nome, msg.args || [])).catch(() => { /* aviso não tem quem ouça o erro */ });
    return true;
  }

  function encerrar(erro) {
    const todos = [...esperando.values()];
    esperando.clear();
    for (const p of todos) p.reject(erro);
  }

  return { pedir, avisar, receber, encerrar, esperando: () => esperando.size };
}

module.exports = { TIPO, criarPonte };
