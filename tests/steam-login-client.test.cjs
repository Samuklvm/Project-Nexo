const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const SteamLogin = require('../electron/steam-login.cjs');

const SERVER_URL = 'https://nexo-api.example.workers.dev';
const STEAM_ID = '76561198000000001';
const makePass = (payload = { typ: 'steam', steam: STEAM_ID, exp: Date.now() + 60_000 }) => `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;

async function callback(startUrl, state, pass) {
  const start = new URL(startUrl);
  const query = new URLSearchParams({ state, pass });
  return new Promise((resolve, reject) => {
    const request = http.get(`http://127.0.0.1:${start.searchParams.get('port')}/steam?${query}`, { agent: false }, (response) => {
      response.resume();
      response.once('end', () => resolve({
        status: response.statusCode,
        headers: { get: (name) => response.headers[name.toLowerCase()] }
      }));
    });
    request.once('error', reject);
  });
}

test('Steam login opens the callback URL and accepts a valid pass', async () => {
  const pass = makePass();
  let browserResponse;
  let finishBrowser;
  const browserFinished = new Promise((resolve) => { finishBrowser = resolve; });
  const result = await SteamLogin.signIn({
    serverUrl: SERVER_URL,
    createServer: http.createServer,
    randomBytes: () => Buffer.alloc(24, 7),
    timeoutMs: 1000,
    openExternal: async (url) => {
      const start = new URL(url);
      assert.equal(`${start.origin}${start.pathname}`, `${SERVER_URL}/v1/steam/start`);
      browserResponse = await callback(url, start.searchParams.get('state'), pass);
      finishBrowser();
    }
  });
  await browserFinished;

  assert.equal(browserResponse.status, 200);
  assert.equal(browserResponse.headers.get('cache-control'), 'no-store');
  assert.equal(result.steamId, STEAM_ID);
  assert.equal(result.pass, pass);
});

test('Steam login ignores stale state but completes the matching callback', async () => {
  let staleResponse;
  const result = await SteamLogin.signIn({
    serverUrl: SERVER_URL,
    createServer: http.createServer,
    timeoutMs: 1000,
    openExternal: async (url) => {
      const state = new URL(url).searchParams.get('state');
      staleResponse = await callback(url, 'old-state', makePass());
      await callback(url, state, makePass());
    }
  });

  assert.equal(staleResponse.status, 400);
  assert.equal(result.steamId, STEAM_ID);
});

test('Steam login rejects malformed passes returned to the local callback', async () => {
  let browserResponse;
  let finishBrowser;
  const browserFinished = new Promise((resolve) => { finishBrowser = resolve; });
  await assert.rejects(SteamLogin.signIn({
    serverUrl: SERVER_URL,
    createServer: http.createServer,
    timeoutMs: 1000,
    openExternal: async (url) => {
      const state = new URL(url).searchParams.get('state');
      browserResponse = await callback(url, state, makePass({ typ: 'other', steam: STEAM_ID, exp: Date.now() + 60_000 }));
      finishBrowser();
    }
  }), /passe da Steam veio estranho/);
  await browserFinished;
  assert.equal(browserResponse.status, 400);
});

test('Steam login rejects a synchronous browser-launch error immediately', async () => {
  let closed = false;
  await assert.rejects(SteamLogin.signIn({
    serverUrl: SERVER_URL,
    createServer: (handler) => {
      const server = http.createServer(handler);
      const close = server.close.bind(server);
      server.close = (...args) => { closed = true; return close(...args); };
      return server;
    },
    timeoutMs: 1000,
    openExternal: () => { throw new Error('browser unavailable'); }
  }), /browser unavailable/);
  assert.equal(closed, true, 'the local callback server is closed');
});

test('Steam login times out when the browser never returns', async () => {
  await assert.rejects(SteamLogin.signIn({
    serverUrl: SERVER_URL,
    createServer: http.createServer,
    timeoutMs: 10,
    openExternal: () => undefined
  }), /demorou demais/);
});

test('Steam login validates server URLs before opening a local callback server', async () => {
  await assert.rejects(SteamLogin.signIn({
    serverUrl: 'http://nexo-api.example.workers.dev',
    createServer: http.createServer,
    openExternal: () => assert.fail('browser must not open')
  }), /não está configurado/);
});

test('Steam pass parsing rejects expired, malformed and non-Steam tokens', () => {
  assert.equal(SteamLogin.steamIdOfPass(makePass({ typ: 'steam', steam: STEAM_ID, exp: Date.now() - 1 })), null);
  assert.equal(SteamLogin.steamIdOfPass('not-a-pass'), null);
  assert.equal(SteamLogin.steamIdOfPass(makePass({ typ: 'google', steam: STEAM_ID, exp: Date.now() + 60_000 })), null);
});

test('Steam API client sends the pass and reports network and HTTP errors', async () => {
  let request;
  const data = await SteamLogin.api({
    serverUrl: SERVER_URL,
    pass: 'steam-pass',
    route: '/v1/steam/me',
    version: '0.11.12',
    fetchImpl: async (url, init) => {
      request = { url, init };
      return Response.json({ steamId: STEAM_ID });
    }
  });
  assert.deepEqual(data, { steamId: STEAM_ID });
  assert.equal(request.url, `${SERVER_URL}/v1/steam/me`);
  assert.equal(request.init.headers.authorization, 'Bearer steam-pass');
  assert.equal(request.init.headers['user-agent'], 'NexoDeviceCare/0.11.12');

  await assert.rejects(SteamLogin.api({
    serverUrl: SERVER_URL, pass: 'steam-pass', route: '/v1/steam/me',
    fetchImpl: async () => { throw new Error('network down'); }
  }), /Sem conexão com o servidor/);

  await assert.rejects(SteamLogin.api({
    serverUrl: SERVER_URL, pass: 'steam-pass', route: '/v1/steam/me',
    fetchImpl: async () => Response.json({ error: 'Passe expirado' }, { status: 401 })
  }), (error) => error.message === 'Passe expirado' && error.status === 401);
});
