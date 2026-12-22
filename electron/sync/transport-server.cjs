/*
 * Sync 2.0: transporte pelo servidor do Nexo (Cloudflare, /v2/sync). Usa a sessão do login Google que o cloud.cjs já
 * guarda. Corpo grande vai em Gzip com X-Payload-BLAKE3 (payload.cjs); a hora do servidor de cada resposta acerta o
 * relógio híbrido deste PC.
 *
 * Interface comum dos transportes (o Drive e o OneDrive têm a mesma): push(deltas), pull(cursor), pullBucket(b),
 * merkle(), vault(cursor); e, só aqui, os pedidos do cofre e da aprovação de PC.
 */
'use strict';
const Payload = require('./payload.cjs');
const { t } = require('../../src/i18n.js');

const TIMEOUT_MS = 30000;

function createServerTransport({ credentials, fetchImpl, onServerTime = null, timeoutMs = TIMEOUT_MS }) {
  const api = { onServerTime }; // o motor troca por um que acerta o relógio híbrido
  async function call(method, route, body) {
    const cred = await credentials();
    if (!cred?.base) throw Object.assign(new Error(t('conta.steam.servidorNexoNaoEstaConfigurado')), { code: 'sem-servidor' });
    if (!cred.token) throw Object.assign(new Error(t('servidor.entreContaGoogleLigueSincronizacao')), { code: 'sem-sessao', status: 401 });
    const headers = { accept: 'application/json', authorization: `Bearer ${cred.token}`, 'user-agent': `NexoDeviceCare/${cred.version || '0'}` };
    let payload;
    if (body !== undefined) { const packed = Payload.forRequest(body); Object.assign(headers, packed.headers); payload = packed.body; }
    const signal = AbortSignal.timeout(timeoutMs);
    let response;
    try { response = await fetchImpl(`${cred.base}${route}`, { method, headers, body: payload, signal }); }
    catch (error) { throw Object.assign(new Error(signal.aborted ? t('servidor.servidorNexoDemorouDemais') : t('conta.steam.semConexaoServidorNexoAgora')), { offline: true, cause: error }); }
    let data = {};
    try { data = await response.json(); } catch { data = {}; }
    if (Number.isFinite(data?.serverTime)) api.onServerTime?.(data.serverTime);
    if (!response.ok) throw Object.assign(new Error(data.error || t('conta.steam.servidorRespondeu', { status: response.status })), { status: response.status, permanent: response.status >= 400 && response.status < 500 && response.status !== 429 && response.status !== 408 });
    return data;
  }
  const pullAll = async (route, cursor) => {
    const data = await call('GET', `${route}?cursor=${encodeURIComponent(Number(cursor) || 0)}`);
    return { deltas: Array.isArray(data.deltas) ? data.deltas : [], cursor: data.cursor ?? cursor, more: data.more === true };
  };
  return Object.assign(api, {
    name: 'servidor',
    deviceId: async () => (await credentials())?.deviceId || null,
    push: (deltas) => call('POST', '/v2/sync/deltas', { deltas }),
    pull: (cursor) => pullAll('/v2/sync/deltas', cursor),
    vault: (cursor) => pullAll('/v2/sync/vault', cursor),
    pullBucket: async (bucket) => (await call('GET', `/v2/sync/deltas?bucket=${encodeURIComponent(bucket)}`)).deltas || [],
    merkle: () => call('GET', '/v2/sync/merkle'),
    reportCursor: (cursor) => call('POST', '/v2/sync/cursor', { cursor }),
    status: () => call('GET', '/v2/sync/status'),
    /* Cofre e PCs */
    initVault: (info) => call('POST', '/v2/sync/vault/init', info),
    register: (info) => call('POST', '/v2/sync/devices/register', info),
    devices: () => call('GET', '/v2/sync/devices'),
    me: () => call('GET', '/v2/sync/devices/me'),
    approve: (deviceId, wrapped, publicKey) => call('POST', '/v2/sync/devices/approve', { deviceId, wrapped, publicKey }),
    revoke: (deviceId) => call('POST', '/v2/sync/devices/revoke', { deviceId })
  });
}

module.exports = { createServerTransport };
