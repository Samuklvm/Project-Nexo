/*
 * Pool de workers defensivo (v0.11.18, item 3 do Motor RAGE).
 *
 * Teto de min(núcleos || 4, 8) threads: mais que isso só disputa processador com o jogo e com o próprio Nexo. Os
 * workers nascem sob demanda (nenhum fica parado ocupando memória sem trabalho), cada um faz uma tarefa por vez e o
 * resto espera numa fila. Worker que cai é trocado por outro; a tarefa dele falha com o erro (nunca fica pendurada).
 *
 *   tamanhoPool(nucleos)                         → 1..8
 *   createWorkerPool({ arquivo, tamanho, criar, timeoutMs })
 *     executar(tarefa, dados, { transfer, timeoutMs }) → Promise com o resultado do worker
 *     stats()  → { tamanho, vivos, ocupados, fila, feitas, falhas }
 *     fechar() → encerra os workers e recusa a fila
 *
 * Protocolo com o worker: ele recebe { id, tarefa, dados } e responde { id, ok, valor } ou { id, ok: false, erro }.
 */
'use strict';

const os = require('node:os');

const TETO = 8;

function tamanhoPool(nucleos) {
  const n = Number.isFinite(nucleos) && nucleos > 0 ? Math.floor(nucleos) : 4;
  return Math.max(1, Math.min(n, TETO));
}

function nucleosDaMaquina() {
  try { return typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length; } catch { return 4; }
}

function createWorkerPool({ arquivo, tamanho = tamanhoPool(nucleosDaMaquina()), criar = null, timeoutMs = 30000 } = {}) {
  const fabrica = criar || ((f) => new (require('node:worker_threads').Worker)(f));
  const teto = tamanhoPool(tamanho);
  const livres = [];
  const todos = new Set();
  const fila = [];
  const emCurso = new Map(); // worker → { id, resolve, reject, timer }
  let serial = 0;
  let fechado = false;
  let feitas = 0;
  let falhas = 0;

  function terminar(w, motivo) {
    const job = emCurso.get(w);
    emCurso.delete(w);
    todos.delete(w);
    const i = livres.indexOf(w);
    if (i >= 0) livres.splice(i, 1);
    if (job) { clearTimeout(job.timer); falhas += 1; job.reject(motivo); }
    try { w.terminate(); } catch { /* já saiu */ }
    despachar();
  }

  function novoWorker() {
    const w = fabrica(arquivo);
    todos.add(w);
    w.on('message', (msg) => {
      const job = emCurso.get(w);
      if (!job || !msg || msg.id !== job.id) return;
      clearTimeout(job.timer);
      emCurso.delete(w);
      if (msg.ok) { feitas += 1; job.resolve(msg.valor); } else { falhas += 1; job.reject(new Error(String(msg.erro || 'falha no worker'))); }
      if (!fechado) livres.push(w);
      despachar();
    });
    w.on('error', (erro) => terminar(w, erro instanceof Error ? erro : new Error(String(erro))));
    w.on('exit', (codigo) => { if (todos.has(w)) terminar(w, new Error(`worker saiu (código ${codigo})`)); });
    return w;
  }

  function despachar() {
    if (fechado) return;
    while (fila.length) {
      let w = livres.pop();
      if (!w) {
        if (todos.size >= teto) return;
        w = novoWorker();
      }
      const job = fila.shift();
      job.timer = setTimeout(() => terminar(w, new Error(`tarefa ${job.tarefa} passou de ${job.timeoutMs} ms`)), job.timeoutMs);
      if (typeof job.timer.unref === 'function') job.timer.unref();
      emCurso.set(w, job);
      w.postMessage({ id: job.id, tarefa: job.tarefa, dados: job.dados }, job.transfer || []);
    }
  }

  function executar(tarefa, dados, opcoes = {}) {
    if (fechado) return Promise.reject(new Error('pool fechado'));
    return new Promise((resolve, reject) => {
      serial += 1;
      fila.push({ id: serial, tarefa, dados, transfer: opcoes.transfer, timeoutMs: opcoes.timeoutMs || timeoutMs, resolve, reject });
      despachar();
    });
  }

  async function fechar() {
    fechado = true;
    const erro = new Error('pool fechado');
    for (const job of fila.splice(0)) job.reject(erro);
    const saidas = [];
    for (const w of [...todos]) {
      const job = emCurso.get(w);
      if (job) { clearTimeout(job.timer); job.reject(erro); }
      emCurso.delete(w);
      todos.delete(w);
      saidas.push(Promise.resolve().then(() => w.terminate()).catch(() => {}));
    }
    livres.length = 0;
    await Promise.all(saidas);
  }

  return {
    executar,
    fechar,
    stats: () => ({ tamanho: teto, vivos: todos.size, ocupados: emCurso.size, fila: fila.length, feitas, falhas })
  };
}

module.exports = { TETO, tamanhoPool, nucleosDaMaquina, createWorkerPool };
