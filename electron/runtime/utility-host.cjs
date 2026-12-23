/*
 * O utilityProcess visto do processo principal (v0.11.18, itens 1 e 2 do Motor RAGE).
 *
 * createUtilityHost({ fork, MessageChannelMain, entrada, ligado, ... })
 *   iniciar()               sobe o processo auxiliar se a flag app.utilityWorker estiver ligada
 *   chamar(tarefa, dados)   roda a tarefa lá; com a flag desligada, o processo fora do ar ou depois de desistir,
 *                           roda aqui mesmo (o resultado é o mesmo: as tarefas são funções puras)
 *   abrirCanal(webContents) MessageChannelMain direto entre o processo auxiliar e a tela ('utility:canal'); volta a
 *                           abrir sozinho se o processo auxiliar for reiniciado
 *   ligarServico(tipo, { receber, aoEvento })  um serviço que mora lá (o Cortex): recebe as mensagens com esse `tipo` e
 *                           os eventos do processo ('subiu', 'caiu', 'desligado', 'saiu', 'desistiu')
 *   enviar(msg)             manda uma mensagem de serviço → true se o processo está no ar
 *   conferir()              a flag mudou com o app aberto: sobe ou desce o processo na hora
 *   sumiu(motivo)           o Electron avisou que o processo caiu (child-process-gone): se o 'exit' não vier, trata a queda
 *   reiniciar()             desce e sobe de novo, sem contar como queda
 *   parar()                 pede para sair e, se não sair em 2 s, encerra
 *   status()                { ligado, modo: 'utility' | 'local', pid, quedas, desistiu, pendentes, canais }
 *
 * Se o processo cair, o que estava pendente roda aqui (ninguém fica esperando para sempre) e ele sobe de novo com
 * espera crescente (1 s, 2 s, 4 s). Três quedas em um minuto: desiste até o app reiniciar e avisa por aoEvento.
 */
'use strict';

const Tarefas = require('./utility-tarefas.cjs');

const MAX_QUEDAS = 3;
const JANELA_QUEDAS_MS = 60000;

/** O processo ainda existe? (o sinal 0 só pergunta, não mata nada) */
function processoVivo(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (erro) { return erro?.code === 'EPERM'; }
}

function createUtilityHost({
  fork, MessageChannelMain = null, entrada, ligado = () => false, timeoutMs = 15000, now = Date.now,
  aoEvento = () => {}, agendar = setTimeout, vivo = processoVivo, rodarLocal = Tarefas.rodar
} = {}) {
  let proc = null;
  let desistiu = false;
  let serial = 0;
  let parando = false;
  let descendo = false;
  let motivoDaQueda = null;
  const pendentes = new Map(); // id → { tarefa, dados, resolve, reject, timer }
  const quedas = [];
  const telas = new Set(); // webContents com canal aberto (reabre depois de reiniciar)

  const servicos = new Map(); // tipo da mensagem → { receber, aoEvento }
  const evento = (tipo, info) => {
    try { aoEvento(tipo, info); } catch { /* aviso nunca derruba */ }
    for (const s of [...servicos.values()]) { try { s.aoEvento?.(tipo, info); } catch { /* idem */ } }
  };
  const flagLigada = () => { try { return Boolean(ligado()); } catch { return false; } };

  function local(tarefa, dados) {
    return new Promise((resolve) => resolve(rodarLocal(tarefa, dados)));
  }

  function aoSair(codigo) {
    const morto = proc;
    proc = null;
    const pedido = descendo;
    descendo = false;
    // o que estava pendente roda aqui: ninguém fica esperando um processo que não existe mais
    for (const [id, p] of pendentes) {
      clearTimeout(p.timer);
      pendentes.delete(id);
      if (p.soLa) p.reject(new Error('ESEMAUXILIAR')); else void local(p.tarefa, p.dados).then(p.resolve, p.reject);
    }
    if (!morto) return;
    if (parando) { evento('saiu'); return; }
    if (pedido) { evento('desligado'); iniciar(); return; } // desceu a pedido: não conta como queda (e volta se religaram)
    const t = now();
    quedas.push(t);
    while (quedas.length && t - quedas[0] > JANELA_QUEDAS_MS) quedas.shift();
    evento('caiu', { codigo, ...(motivoDaQueda ? { motivo: motivoDaQueda } : {}) });
    motivoDaQueda = null;
    if (quedas.length >= MAX_QUEDAS) { desistiu = true; evento('desistiu', { quedas: quedas.length }); return; }
    const espera = 1000 * 2 ** (quedas.length - 1);
    const timer = agendar(() => iniciar(), espera);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  /** O 'exit' costuma vir junto, mas pode faltar ou dar código 0: 1 s depois, se o processo não existe mais, é queda. */
  function sumiu(motivo) {
    const p = proc;
    if (!p) return;
    motivoDaQueda = motivo || null;
    const timer = agendar(() => { if (proc === p && !vivo(p.pid)) aoSair(null); }, 1000);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function aoMensagem(msg) {
    if (msg && servicos.has(msg.tipo)) { servicos.get(msg.tipo).receber(msg); return; }
    if (!msg || msg.tipo !== 'rpc') return;
    const p = pendentes.get(msg.id);
    if (!p) return;
    clearTimeout(p.timer);
    pendentes.delete(msg.id);
    if (msg.ok) p.resolve(msg.valor); else p.reject(new Error(String(msg.erro || 'falha no processo auxiliar')));
  }

  function iniciar() {
    if (proc || desistiu || parando || !flagLigada()) return Boolean(proc);
    try {
      proc = fork(entrada, [], { serviceName: 'Nexo Utility' });
    } catch (erro) {
      proc = null;
      desistiu = true;
      evento('desistiu', { erro: erro?.message || String(erro) });
      return false;
    }
    const meu = proc;
    meu.on('message', aoMensagem);
    meu.on('exit', (codigo) => { if (proc === meu) aoSair(codigo); });
    evento('subiu', { pid: meu.pid });
    for (const tela of telas) abrirCanal(tela);
    return true;
  }

  /** soLa: conta longa demais para o processo principal; sem o auxiliar, recusa em vez de rodar aqui. */
  function chamar(tarefa, dados, opcoes = {}) {
    if (!proc) iniciar();
    if (!proc) return opcoes.soLa ? Promise.reject(new Error('ESEMAUXILIAR')) : local(tarefa, dados);
    serial += 1;
    const id = serial;
    return new Promise((resolve, reject) => {
      const ms = opcoes.timeoutMs || timeoutMs;
      const timer = agendar(() => {
        if (!pendentes.delete(id)) return;
        reject(new Error(`tarefa ${tarefa} passou de ${ms} ms no processo auxiliar`));
      }, ms);
      if (timer && typeof timer.unref === 'function') timer.unref();
      pendentes.set(id, { tarefa, dados, resolve, reject, timer, soLa: opcoes.soLa === true });
      try { proc.postMessage({ tipo: 'rpc', id, tarefa, dados }); } catch {
        clearTimeout(timer);
        pendentes.delete(id);
        if (opcoes.soLa) { reject(new Error('ESEMAUXILIAR')); return; }
        local(tarefa, dados).then(resolve, reject);
      }
    });
  }

  function enviar(msg) {
    if (!proc) return false;
    proc.postMessage(msg); // o que não pode ser copiado lança aqui, e quem mandou trata
    return true;
  }
  const ligarServico = (tipo, servico) => { servicos.set(tipo, servico); };
  const desligarServico = (tipo) => { servicos.delete(tipo); };

  function abrirCanal(webContents) {
    if (!webContents || !MessageChannelMain) return false;
    const destruida = () => typeof webContents.isDestroyed === 'function' && webContents.isDestroyed();
    if (destruida()) { telas.delete(webContents); return false; }
    if (!telas.has(webContents)) {
      telas.add(webContents);
      if (typeof webContents.once === 'function') webContents.once('destroyed', () => telas.delete(webContents));
    }
    if (!proc) return false;
    try {
      const { port1, port2 } = new MessageChannelMain();
      proc.postMessage({ tipo: 'canal' }, [port1]);
      webContents.postMessage('utility:canal', null, [port2]);
      return true;
    } catch { return false; }
  }

  function reiniciar() {
    if (!proc || descendo) return;
    descendo = true;
    encerrar(proc);
  }

  function conferir() {
    if (!proc) { iniciar(); return; }
    if (!flagLigada()) reiniciar(); // sai a pedido; iniciar() não sobe de novo com a flag desligada
  }

  function parar() {
    parando = true;
    if (proc) encerrar(proc);
  }

  function encerrar(p) {
    try { p.postMessage({ tipo: 'fim' }); } catch { /* já saiu */ }
    const timer = agendar(() => { try { p.kill(); } catch { /* já saiu */ } }, 2000);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function status() {
    return {
      ligado: flagLigada(), modo: proc ? 'utility' : 'local', pid: proc?.pid ?? null, quedas: quedas.length, desistiu,
      pendentes: pendentes.size, canais: telas.size
    };
  }

  return { iniciar, chamar, abrirCanal, enviar, ligarServico, desligarServico, conferir, sumiu, reiniciar, parar, status };
}

module.exports = { MAX_QUEDAS, JANELA_QUEDAS_MS, createUtilityHost };
