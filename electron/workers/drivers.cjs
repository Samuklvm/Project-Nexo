/*
 * Thread das listas de drivers (v0.11.21, item 60): a lista pública de drivers perigosos tem uns 36 MB, e abrir isso no processo
 * principal travaria o app por quase meio segundo. Recebe os bytes em workerData e responde uma vez: { ok, valor } ou { ok, erro }.
 */
'use strict';

const { parentPort, workerData } = require('node:worker_threads');

const SHA256 = /^[0-9a-f]{64}$/i;
const NOME = 80;

/**
 * Fica só o que decide: cada impressão digital (a do arquivo e a que a assinatura cobre) → de qual driver ela é.
 * { drivers: [[nome, malicioso]], impressoes: { sha256: posição } }. As entradas que a lista marca como não conferidas ficam de fora.
 */
function resumirPerigosos(lista) {
  if (!Array.isArray(lista)) throw new Error('formato');
  const drivers = [];
  const impressoes = {};
  for (const entrada of lista) {
    if (String(entrada?.Verified).toUpperCase() !== 'TRUE') continue;
    const posicao = drivers.length;
    let achou = false;
    for (const amostra of Array.isArray(entrada.KnownVulnerableSamples) ? entrada.KnownVulnerableSamples : []) {
      for (const impressao of [amostra?.SHA256, amostra?.Authentihash?.SHA256]) {
        if (!SHA256.test(String(impressao ?? ''))) continue;
        impressoes[impressao.toLowerCase()] ??= posicao;
        achou = true;
      }
    }
    if (achou) drivers.push([String(entrada.Tags?.[0] ?? '').slice(0, NOME), entrada.Category === 'malicious']);
  }
  if (!drivers.length) throw new Error('vazia');
  return { drivers, impressoes };
}

if (parentPort && workerData?.perigosos) {
  try { parentPort.postMessage({ ok: true, valor: resumirPerigosos(JSON.parse(Buffer.from(workerData.perigosos).toString('utf8'))) }); } catch (erro) { parentPort.postMessage({ ok: false, erro: String(erro?.message || erro).slice(0, 80) }); }
}

module.exports = { resumirPerigosos };
