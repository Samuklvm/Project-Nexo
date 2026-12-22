/*
 * OpenRouter em 1 clique (A1, fatia 17.5): OAuth PKCE com servidor de loopback.
 *
 *  - code_verifier: 32 bytes de crypto.randomBytes em base64url. Vive só na memória desta chamada (nunca vai para disco,
 *    registro ou tela) e some quando a troca termina. code_challenge = base64url(SHA-256(verifier)), método S256.
 *  - Loopback: um servidor HTTP em 127.0.0.1, porta escolhida pelo sistema (listen 0), que só responde em
 *    /openrouter-callback e vive no máximo 5 minutos. Só um login por vez (hasOAuthCallbackPending).
 *  - O OpenRouter aceita callback em localhost em qualquer porta e devolve o state sem mudar: o state confere a resposta
 *    com o pedido (contra CSRF) e o código é de uso único (vence em 10 minutos do lado deles).
 *  - Troca: POST https://openrouter.ai/api/v1/auth/keys com { code, code_verifier, code_challenge_method }. A chave que
 *    volta precisa bater com ^sk-or-v1-[0-9a-f]{64}$; qualquer outra coisa é recusada.
 *  - Quem chama guarda a chave (safeStorage, e o Cofre E2EE leva junto); este módulo não grava nada.
 */
const crypto = require('node:crypto');

const AUTH_URL = 'https://openrouter.ai/auth';
const KEYS_URL = 'https://openrouter.ai/api/v1/auth/keys';
const CALLBACK_PATH = '/openrouter-callback';
const OAUTH_KEY_RE = /^sk-or-v1-[0-9a-f]{64}$/;
const TIMEOUT_MS = 5 * 60 * 1000;
const TROCA_MS = 30000;
const HOSTS_OK = new Set(['localhost', '127.0.0.1']);

const b64u = (buf) => Buffer.from(buf).toString('base64url');

function oauthError(message, kind) { return Object.assign(new Error(message), { kind }); }

/** O par PKCE: o verifier (32 bytes aleatórios) e o desafio S256 que vai na URL. */
function createPkce(randomBytes = crypto.randomBytes) {
  const verifier = b64u(randomBytes(32));
  const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge, method: 'S256' };
}

/** A URL de autorização do OpenRouter. */
function authUrl({ callbackUrl, challenge, state, label }) {
  return `${AUTH_URL}?${new URLSearchParams({ callback_url: callbackUrl, code_challenge: challenge, code_challenge_method: 'S256', state, key_label: label })}`;
}

/** Lê um pedido que chegou no loopback. -> { ignore } | { error } | { code } */
function lerRetorno(reqUrl, hostHeader, state) {
  let u;
  try { u = new URL(reqUrl, 'http://127.0.0.1'); } catch { return { ignore: true }; }
  if (u.pathname !== CALLBACK_PATH) return { ignore: true };
  // Contra DNS rebinding: só aceita quem chegou pelo próprio PC.
  const host = String(hostHeader || '').replace(/:\d+$/, '').toLowerCase();
  if (!HOSTS_OK.has(host)) return { ignore: true };
  const p = u.searchParams;
  if (p.get('error')) return { error: 'cancelado' };
  if (!p.get('code')) return { ignore: true };
  if (p.get('state') !== state) return { error: 'state' };
  return { code: p.get('code') };
}

const PAGINA = (ok, texto) => `<!doctype html><meta charset="utf-8"><title>Nexo</title><body style="font:16px system-ui;background:#0b0f14;color:#e6edf3;display:grid;place-items:center;height:100vh;margin:0"><p>${ok ? '✓' : '✕'} ${String(texto).replace(/[<>&]/g, '')}</p></body>`;

/**
 * createOpenRouterOAuth({ createServer, openExternal, fetch, randomBytes?, timeoutMs?, label?, textos? })
 *  -> { conectar(): Promise<chave>, hasOAuthCallbackPending(): boolean, cancelar() }
 * textos: { ok(), erro() } — o que a aba do navegador mostra no fim, pedido na hora (o idioma pode mudar).
 */
function createOpenRouterOAuth({ createServer, openExternal, fetch, randomBytes = crypto.randomBytes, timeoutMs = TIMEOUT_MS, label = 'Nexo Device Care', textos = {} }) {
  let pendente = null; // { cancelar } enquanto um login espera o navegador
  const txt = { ok: () => 'Conta conectada ao Nexo. Pode fechar esta aba.', erro: () => 'O login não deu certo. Volte ao Nexo e tente de novo.', ...textos };

  function esperarCodigo(pkce, state) {
    return new Promise((resolve, reject) => {
      let fim = false;
      const server = createServer((req, res) => {
        const r = lerRetorno(req.url, req.headers && req.headers.host, state);
        if (r.ignore) { res.writeHead(404); res.end(); return; }
        res.writeHead(r.error ? 400 : 200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(PAGINA(!r.error, r.error ? txt.erro() : txt.ok()));
        if (r.error) acabar(oauthError(r.error === 'cancelado' ? 'Login cancelado no navegador.' : 'A resposta do login não confere.', r.error));
        else acabar(null, r.code);
      });
      const timer = setTimeout(() => acabar(oauthError('O login demorou mais de 5 minutos e foi cancelado.', 'tempo')), timeoutMs);
      if (timer.unref) timer.unref();
      function acabar(error, code) {
        if (fim) return;
        fim = true;
        clearTimeout(timer);
        try { server.close(); } catch { /* já fechado */ }
        if (error) reject(error); else resolve(code);
      }
      pendente.cancelar = () => acabar(oauthError('Login cancelado.', 'cancelado'));
      server.on('error', (e) => acabar(e));
      server.listen(0, '127.0.0.1', () => {
        const callbackUrl = `http://localhost:${server.address().port}${CALLBACK_PATH}`;
        Promise.resolve(openExternal(authUrl({ callbackUrl, challenge: pkce.challenge, state, label }))).catch((e) => acabar(e));
      });
    });
  }

  async function trocar(code, verifier) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TROCA_MS);
    if (t.unref) t.unref();
    try {
      const r = await fetch(KEYS_URL, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' })
      });
      const json = await r.json().catch(() => null);
      const key = r.ok && json && typeof json.key === 'string' ? json.key.trim() : '';
      if (!OAUTH_KEY_RE.test(key)) throw oauthError('O OpenRouter não devolveu uma chave válida. Tente conectar de novo.', 'chave');
      return key;
    } catch (e) {
      if (e && e.kind) throw e;
      throw oauthError('Não consegui falar com o OpenRouter para terminar o login.', 'rede');
    } finally { clearTimeout(t); }
  }

  async function conectar() {
    if (pendente) throw oauthError('Já tem um login do OpenRouter esperando no navegador.', 'pendente');
    pendente = { cancelar: () => {} };
    try {
      let pkce = createPkce(randomBytes);
      const state = b64u(randomBytes(16));
      const code = await esperarCodigo(pkce, state);
      const verifier = pkce.verifier;
      pkce = null; // o verifier não fica em lugar nenhum depois da troca
      return await trocar(code, verifier);
    } finally { pendente = null; }
  }

  return {
    conectar,
    hasOAuthCallbackPending: () => Boolean(pendente),
    cancelar: () => { if (pendente) pendente.cancelar(); }
  };
}

module.exports = { createOpenRouterOAuth, createPkce, lerRetorno, authUrl, OAUTH_KEY_RE, CALLBACK_PATH, KEYS_URL, AUTH_URL };
