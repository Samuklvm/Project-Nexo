/*
 * Sync 2.0, Plano 1: login no Google Drive ou no OneDrive para a pasta privada do app (OAuth 2.0 com PKCE, no
 * navegador padrão, retorno em 127.0.0.1 — o mesmo loopback do login Google do Nexo, electron/account.cjs).
 *
 * Diferente do login do Nexo, aqui o acesso precisa durar (o sync roda sozinho): o "refresh token" fica cifrado pelo
 * cofre do sistema (safeStorage). Sem cofre, vale só enquanto o app está aberto. Escopos mínimos: só a pasta do app
 * (drive.appdata / Files.ReadWrite.AppFolder); o Nexo não vê nenhum outro arquivo da pessoa.
 */
'use strict';
const { loopbackAuthorize } = require('../account.cjs');

const PROVIDERS = {
  google: {
    label: 'Google Drive',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    extra: { access_type: 'offline', prompt: 'consent' }
  },
  microsoft: {
    label: 'OneDrive',
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    revokeUrl: null,
    scope: 'Files.ReadWrite.AppFolder offline_access',
    extra: { prompt: 'select_account', response_mode: 'query' }
  }
};

/**
 * Tokens de um provedor. store: { load() → { refresh }, save(data), clear() } (cifrado pelo chamador).
 * client: { clientId, clientSecret? }. fetch: o fetch do Electron (net.fetch) ou um falso nos testes.
 */
function createOAuth({ provider, client, store, fetch, createServer, openExternal, now = Date.now }) {
  const spec = PROVIDERS[provider];
  if (!spec) throw new Error(`Provedor desconhecido: ${provider}`);
  let access = null; // { token, until }

  async function exchange(params) {
    const body = new URLSearchParams({ client_id: client.clientId, ...params });
    if (client.clientSecret) body.set('client_secret', client.clientSecret);
    const response = await fetch(spec.tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    let data = {};
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok || !data.access_token) throw Object.assign(new Error(data.error_description || data.error || t('sincronia.recusouLogin', { label: spec.label })), { status: response.status, code: data.error || null });
    access = { token: data.access_token, until: now() + Math.max(60, Number(data.expires_in) || 3600) * 1000 - 60000 };
    if (data.refresh_token) await store.save({ refresh: data.refresh_token, at: now() });
    return access.token;
  }

  return {
    label: spec.label,
    async connected() { return Boolean((await store.load())?.refresh); },
    /** Abre o navegador e pede a permissão da pasta do app. */
    async signIn() {
      if (!client?.clientId) throw new Error(t('sincronia.aindaNaoFoiConfiguradoNesta', { label: spec.label }));
      const { code, redirectUri, verifier } = await loopbackAuthorize({
        createServer, openExternal,
        buildUrl: ({ redirectUri: uri, challenge, state }) => `${spec.authUrl}?${new URLSearchParams({ client_id: client.clientId, redirect_uri: uri, response_type: 'code', scope: spec.scope, code_challenge: challenge, code_challenge_method: 'S256', state, ...spec.extra })}`
      });
      await exchange({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, ...(provider === 'microsoft' ? { scope: spec.scope } : {}) });
      return { ok: true };
    },
    /** Token de acesso válido (renova pelo refresh token quando vence). */
    async token() {
      if (access && access.until > now()) return access.token;
      const saved = await store.load();
      if (!saved?.refresh) throw Object.assign(new Error(t('sincronia.conecteUsarSyncEle', { label: spec.label })), { code: 'sem-login', status: 401 });
      try { return await exchange({ grant_type: 'refresh_token', refresh_token: saved.refresh, ...(provider === 'microsoft' ? { scope: spec.scope } : {}) }); }
      catch (error) {
        if (error.code === 'invalid_grant') await store.clear(); // acesso revogado pela pessoa: pede login de novo
        throw error;
      }
    },
    /** Esquece o acesso (e revoga no Google). */
    async signOut() {
      const saved = await store.load();
      if (spec.revokeUrl && saved?.refresh) await fetch(spec.revokeUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: saved.refresh }).toString() }).catch(() => {});
      access = null;
      await store.clear();
    },
    invalidate() { access = null; }
  };
}

/** Pedido autenticado com uma nova tentativa quando o token venceu no meio (401). Devolve a Response. */
async function authorized(oauth, fetch, url, init = {}) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop -- segunda tentativa só depois de renovar o token
    const response = await fetch(url, { ...init, headers: { ...(init.headers || {}), authorization: `Bearer ${await oauth.token()}` } });
    if (response.status !== 401 || attempt) return response;
    oauth.invalidate();
  }
  return null;
}

/** Hora do servidor pelo cabeçalho Date (para a trava de relógio do Plano 1). */
const dateOf = (response) => { const t = Date.parse(response?.headers?.get?.('date') || ''); return Number.isFinite(t) ? t : null; };

module.exports = { PROVIDERS, createOAuth, authorized, dateOf };
