/*
 * pgStreamer (v0.11.18, item 5 do Motor RAGE): grava blocos grandes em disco sem travar o processo.
 *
 *  - Pedaços de no máximo 4 MiB, com uma volta ao laço de eventos entre um e outro (setImmediate): a sonda, o IPC e a
 *    tela continuam respondendo enquanto um arquivo de vários megabytes vai para o disco.
 *  - Cancelável (AbortController): quem pediu pode desistir no meio (o app fechando, um incidente mais novo).
 *  - Atômico: escreve num arquivo temporário ao lado e só renomeia no fim. Cancelado ou com erro, o temporário some e o
 *    arquivo antigo fica como estava; nunca sobra meio arquivo.
 *  - Sem cache de página sobrando: cada gravação termina com datasync no próprio arquivo, então o sistema pode largar
 *    as páginas sujas daquele arquivo logo, em vez de acumular megabytes de escrita pendente.
 *
 * createPgStreamer() guarda uma gravação por destino: uma nova para o mesmo arquivo cancela a anterior.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MIB = 1024 * 1024;
const PEDACO_MAX = 4 * MIB;

let serial = 0; // nome do temporário único mesmo com duas gravações no mesmo milissegundo
const proximoTique = () => new Promise((resolve) => { setImmediate(resolve); });

function abortado(signal) {
  const e = new Error('gravação cancelada');
  e.name = 'AbortError';
  if (signal && signal.reason !== undefined) e.cause = signal.reason;
  return e;
}

/** Uint8Array | Buffer | ArrayBuffer | lista/iterável deles → iterável de Uint8Array. */
function* partes(fonte) {
  if (fonte instanceof ArrayBuffer) { yield new Uint8Array(fonte); return; }
  if (ArrayBuffer.isView(fonte)) { yield new Uint8Array(fonte.buffer, fonte.byteOffset, fonte.byteLength); return; }
  if (typeof fonte === 'string') { yield Buffer.from(fonte, 'utf8'); return; }
  if (fonte && typeof fonte[Symbol.iterator] === 'function') {
    for (const p of fonte) yield* partes(p);
    return;
  }
  throw new TypeError('fonte do pgStreamer precisa ser bytes ou uma lista de bytes');
}

/** Corta cada parte em pedaços de até `max` bytes (sem copiar: subarray). */
function* fatias(fonte, max) {
  for (const p of partes(fonte)) {
    for (let i = 0; i < p.byteLength; i += max) yield p.subarray(i, Math.min(p.byteLength, i + max));
  }
}

/**
 * streamToFile(arquivo, fonte, { signal, pedacoMax }) → { bytes, pedacos }. Lança AbortError se cancelado (o arquivo
 * antigo continua intacto). pedacoMax acima de 4 MiB vira 4 MiB.
 */
async function streamToFile(arquivo, fonte, { signal = null, pedacoMax = PEDACO_MAX } = {}) {
  const max = Math.max(1, Math.min(PEDACO_MAX, Math.floor(Number(pedacoMax)) || PEDACO_MAX));
  if (signal && signal.aborted) throw abortado(signal);
  await fs.promises.mkdir(path.dirname(arquivo), { recursive: true });
  serial += 1;
  const tmp = `${arquivo}.${process.pid}.${Date.now().toString(36)}.${serial}.tmp`;
  const fh = await fs.promises.open(tmp, 'w');
  let bytes = 0;
  let pedacos = 0;
  let ok = false;
  try {
    for (const pedaco of fatias(fonte, max)) {
      if (signal && signal.aborted) throw abortado(signal);
      let escrito = 0;
      while (escrito < pedaco.byteLength) {
        const { bytesWritten } = await fh.write(pedaco, escrito, pedaco.byteLength - escrito);
        escrito += bytesWritten;
      }
      bytes += escrito;
      pedacos += 1;
      await proximoTique();
    }
    if (signal && signal.aborted) throw abortado(signal);
    await fh.datasync();
    ok = true;
  } finally {
    await fh.close().catch(() => {});
    if (ok) await fs.promises.rename(tmp, arquivo);
    else await fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
  return { bytes, pedacos };
}

/**
 * Um gravador por app: gravar(arquivo, fonte) cancela a gravação anterior do mesmo arquivo; cancelarTudo() é para o
 * app fechando. Erros de disco voltam como { ok: false, erro }, nunca derrubam quem chamou.
 */
function createPgStreamer({ pedacoMax = PEDACO_MAX } = {}) {
  const ativos = new Map();
  async function gravar(arquivo, fonte) {
    const anterior = ativos.get(arquivo);
    if (anterior) anterior.abort('substituída');
    const ctl = new AbortController();
    ativos.set(arquivo, ctl);
    try {
      const r = await streamToFile(arquivo, fonte, { signal: ctl.signal, pedacoMax });
      return { ok: true, ...r };
    } catch (e) {
      return { ok: false, cancelada: e && e.name === 'AbortError', erro: String((e && e.message) || e) };
    } finally {
      if (ativos.get(arquivo) === ctl) ativos.delete(arquivo);
    }
  }
  function cancelarTudo() {
    for (const ctl of ativos.values()) ctl.abort('app fechando');
    ativos.clear();
  }
  return { gravar, cancelarTudo, ativos: () => ativos.size };
}

module.exports = { PEDACO_MAX, streamToFile, createPgStreamer };
