/*
 * Worker de teste de desempenho que sempre termina. Antes, um worker que saía sem mandar resultado (falta de memória,
 * encerrado pelo sistema) deixava a promessa sem resposta e o teste em andamento preso para sempre: todo teste seguinte
 * falhava com "Já existe um teste em andamento" e o Cortex via o PC ocupado.
 *
 *   workerResult(worker, { state, watchdogMs })  resolve com a 1ª mensagem; rejeita no erro, na saída sem resultado
 *                                                (benchFailed) e no vigia de tempo (encerra o worker; benchFailed).
 *                                                Com state.cancelled, a saída vira "Teste cancelado." (não é falha).
 *   runWorkers(state, n, make, { watchdogMs })   n workers (cada um entra em state.workers para o cancelamento).
 *   latencyPair(startSleeper, startWaker)        o teste de latência (dois workers): se o waker falha, a rejeição do
 *                                                sleeper (encerrado depois, no finally) já tem tratamento e não vira
 *                                                erro solto no registro.
 */
const { t } = require('../src/i18n.js');

'use strict';

function failed(message) { const e = new Error(message); e.benchFailed = true; return e; }

function workerResult(worker, { state = {}, watchdogMs = 0 } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    let timer = null;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      fn(value);
    };
    worker.once('message', (value) => finish(resolve, value));
    worker.once('error', (error) => finish(reject, error));
    worker.once('exit', (code) => finish(reject, state.cancelled ? new Error(t('teste.testeCancelado')) : failed(t('teste.testeDesempenhoParouSemResultado', { code }))));
    if (watchdogMs > 0) {
      timer = setTimeout(() => {
        try { worker.terminate(); } catch { /* já saiu */ }
        finish(reject, state.cancelled ? new Error(t('teste.testeCancelado')) : failed(t('teste.testeDesempenhoNaoRespondeuTempo')));
      }, watchdogMs);
    }
  });
}

function runWorkers(state, count, make, { watchdogMs = 0 } = {}) {
  return Promise.all(Array.from({ length: count }, () => {
    const worker = make();
    state.workers.push(worker);
    return workerResult(worker, { state, watchdogMs });
  }));
}

async function latencyPair(startSleeper, startWaker) {
  const sleeper = startSleeper();
  sleeper.catch(() => {}); // tratada aqui; quem chama ainda vê a falha pelo await abaixo, se o waker der certo
  const waker = await startWaker();
  await sleeper;
  return waker;
}

module.exports = { workerResult, runWorkers, latencyPair };
