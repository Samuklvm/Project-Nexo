/*
 * Drivers com um clique: o motor de download e a fila de instalação.
 *  - O plano de cada download (URL, domínios, arquivo, assinante, hash) vem do processo principal, montado da própria
 *    leitura dele (src/drivers.js). A tela só manda o id do cartão.
 *  - Fila sem limite, no máximo 4 baixando ao mesmo tempo. Instalação uma de cada vez (dois instaladores juntos brigam).
 *  - Só HTTPS e só domínio oficial em CADA salto de redirecionamento (no máximo 5). Nunca passa de 1,5 GB nem do tamanho
 *    que o servidor anunciou.
 *  - Grava em <arquivo>.<id da URL>.part e só vira o arquivo final depois de conferir o hash (quando a fonte publica) e
 *    a assinatura digital do fabricante esperado. Falhou: apaga.
 *  - Pacote com um driver que está na lista pública de drivers perigosos (electron/drivers/portao.cjs): apaga e avisa.
 *  - Internet medida ou jogo aberto (electron/net/bandwidth-guard.cjs): espera e continua sozinho.
 *  - Internet caiu: guarda o pedaço e continua de onde parou (Range) na próxima vez, só se for o mesmo arquivo.
 */
'use strict';
const Sig = require('./driver-signature.cjs');

const MAX_BYTES = 1536 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const IDLE_MS = 60000; // sem nenhum pedaço em 60 s: a conexão travou (libera a vaga e guarda o pedaço)
const EMIT_EVERY = 100; // ms: no máximo 10 atualizações de progresso por segundo
const DAY = 24 * 3600 * 1000;
const KEEP_INSTALLED = 14 * DAY;
const KEEP_PART = 7 * DAY;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(exe|msi|zip|cab)$/;
const BUSY = new Set(['queued', 'waiting', 'downloading', 'verifying', 'install-queued', 'installing']);

class DownloadError extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}

function official(value, domains) {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && domains.some((d) => host === d || host.endsWith(`.${d}`)) ? url.href : null;
  } catch { return null; }
}

/** O hash mais forte que a fonte mandou (MD5 só vale no catálogo da Dell, que só traz ele). */
function hashOf(plan) {
  const hex = (value, len) => (new RegExp(`^[0-9a-f]{${len}}$`, 'i').test(String(value || '')) ? String(value).toLowerCase() : null);
  if (hex(plan.sha512, 128)) return Object.freeze({ alg: 'sha512', hex: hex(plan.sha512, 128) });
  if (hex(plan.sha256, 64)) return Object.freeze({ alg: 'sha256', hex: hex(plan.sha256, 64) });
  if (plan.source === 'dell' && hex(plan.md5, 32)) return Object.freeze({ alg: 'md5', hex: hex(plan.md5, 32) });
  if (plan.source === 'intel' && hex(plan.sha1, 40)) return Object.freeze({ alg: 'sha1', hex: hex(plan.sha1, 40) });
  return null;
}
const ARCHIVES = new Set(['zip', 'cab']);

// As partes de createDriverDownloads (electron/driver-download/), instaladas na ordem do código original.
const PARTES = [require('./driver-download/fila.cjs'), require('./driver-download/instalacao.cjs')];

function createDriverDownloads({ request, fs, path, crypto, dir, runPowerShell, elevate, emit = () => {}, now = () => Date.now(), max = 4, idleMs = IDLE_MS, guarda = null, anteriores = null, portao = null }) {
  const ctx = {}; // as partes (electron/driver-download/) leem e escrevem aqui
  Object.assign(ctx, {
    ARCHIVES, BUSY, DownloadError, EMIT_EVERY, KEEP_INSTALLED, KEEP_PART, MAX_BYTES, MAX_REDIRECTS, SAFE_NAME, Sig,
    anteriores, crypto, dir, elevate, emit, fs, guarda, hashOf, idleMs, max, now, official, path, portao, request, runPowerShell
  });
  PARTES.forEach((instalar) => instalar(ctx)); // fila, instalacao
  const { arrived, cancel, cleanup, esperando, external, failed, install, items, progress, setCancel, snapshot, start } = ctx;

  return {
    start, cancel, install, cleanup, external, setCancel, progress, arrived, failed, esperando,
    list: () => [...items.values()].map((item) => snapshot(item)),
    fileOf: (id) => { const item = items.get(id); return item && item.file ? item.file : null; }
  };
}

/** A pasta dos instaladores: AppData Local (arquivo de 1 GB não deve ir junto no perfil móvel); nunca pasta de rede. */
function downloadsDir(env, userData, p = require('node:path').win32) {
  const local = String(env?.LOCALAPPDATA || '');
  return /^[A-Za-z]:\\/.test(local) ? p.join(local, 'Nexo', 'driver-downloads') : p.join(userData, 'driver-downloads');
}

module.exports = { createDriverDownloads, downloadsDir, IDLE_MS, MAX_BYTES, MAX_REDIRECTS, official, SAFE_NAME };
