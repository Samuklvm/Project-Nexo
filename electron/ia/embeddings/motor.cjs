/*
 * O motor da busca por sentido: a thread que roda o modelo (electron/workers/embeddings.cjs). Nasce no primeiro pedido e
 * sai depois de 2 min sem uso, para não segurar a memória do modelo. Um pedido por vez, na ordem em que chegaram.
 *
 *   createMotor({ criarWorker, arquivos }) → { gerar(textos) → [Int8Array(256)|null], parar(), vivo() }
 */
'use strict';

const { quantizar } = require('../../../src/cortex/memory/vetores.cjs');

const OCIOSO_MS = 2 * 60000;
const TIMEOUT_MS = 60000;

function createMotor({ criarWorker, arquivos, ociosoMs = OCIOSO_MS, timeoutMs = TIMEOUT_MS }) {
  let worker = null;
  let serial = 0;
  let sono = null;
  const esperando = new Map(); // id → { resolve, reject, relogio }

  function parar(motivo = 'o motor da busca por sentido parou') {
    const w = worker;
    worker = null;
    clearTimeout(sono);
    for (const p of esperando.values()) { clearTimeout(p.relogio); p.reject(new Error(motivo)); }
    esperando.clear();
    return w ? Promise.resolve(w.terminate()).catch(() => null) : Promise.resolve(null);
  }

  function dormirDepois() {
    clearTimeout(sono);
    if (worker && !esperando.size) { sono = setTimeout(() => { void parar(); }, ociosoMs); sono.unref?.(); }
  }

  function acordar() {
    if (worker) return worker;
    const w = criarWorker({ arquivos: arquivos() });
    worker = w;
    w.on('message', (msg) => {
      const p = esperando.get(msg?.id);
      if (!p) return;
      esperando.delete(msg.id);
      clearTimeout(p.relogio);
      if (msg.erro) p.reject(new Error(msg.erro)); else p.resolve(msg.vetores);
      dormirDepois();
    });
    const caiu = (e) => { if (worker === w) void parar(e?.message || `a thread saiu (${e})`); };
    w.on('error', caiu);
    w.on('exit', caiu);
    return w;
  }

  async function gerar(textos) {
    clearTimeout(sono);
    const w = acordar();
    serial += 1;
    const id = serial;
    const vetores = await new Promise((resolve, reject) => {
      const relogio = setTimeout(() => { void parar('o motor da busca por sentido não respondeu'); }, timeoutMs);
      esperando.set(id, { resolve, reject, relogio });
      w.postMessage({ id, textos });
    });
    return vetores.map((v) => quantizar(v));
  }

  return { gerar, parar, vivo: () => Boolean(worker) };
}

module.exports = { createMotor };
