'use strict';
/*
 * 0.11.19, item 53: o limite do dia continua atômico no D1; com as chaves da Upstash, só o escudo por IP conta lá, e
 * qualquer falha dela cai no D1 na mesma hora. O IP nunca sai, nem em resumo que se repita. Os alertas do criador passam
 * pelo QStash quando há chave, e saem direto quando ele falha.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('./helpers/server-harness.cjs');

const REDIS = 'https://nexo-teste.upstash.io';
const IP = '203.0.113.7';
let h;
test.before(async () => { h = await createHarness(); });

/** Um Redis de mentira que entende só o script do limite. */
function redis({ erro = null } = {}) {
  const r = { contas: new Map(), pedidos: [], erro };
  r.fetchImpl = async (url, init) => {
    if (!String(url).startsWith(REDIS)) return new Response('{}', { status: 404 });
    const corpo = JSON.parse(init.body);
    r.pedidos.push({ url, corpo, headers: init.headers });
    if (r.erro === 'rede') throw new TypeError('sem rede');
    if (r.erro === 'cota') return new Response(JSON.stringify({ error: 'ERR max requests limit exceeded' }), { status: 400 });
    if (r.erro === 'torto') return new Response(JSON.stringify({ result: 'abc' }));
    const [comando, , , chave] = corpo;
    assert.equal(comando, 'EVAL');
    r.contas.set(chave, (r.contas.get(chave) || 0) + 1);
    return new Response(JSON.stringify({ result: r.contas.get(chave) }));
  };
  return r;
}
function servidor(r, ligado = true) {
  const s = h.setup({ fetchImpl: r.fetchImpl });
  if (ligado) Object.assign(s.env, { UPSTASH_REDIS_REST_URL: REDIS, UPSTASH_REDIS_REST_TOKEN: 'ficha' });
  s.listas = () => s.call('GET', '/v1/cdn/flags.json', { headers: { 'cf-connecting-ip': IP } }).then((x) => x.status);
  s.linhas = () => s.env.DB.raw.prepare("SELECT key, count FROM rate WHERE key LIKE 'cdn:%'").all();
  return s;
}

test('escudo por IP: conta na Upstash com um comando só, sem gravar no D1 e sem levar o IP', async () => {
  const r = redis();
  const s = servidor(r);
  for (let i = 0; i < 200; i += 1) assert.equal(await s.listas(), 200); // eslint-disable-line no-await-in-loop -- a ordem é o teste
  assert.equal(await s.listas(), 429, 'o 201º do dia não passa');
  assert.deepEqual(s.linhas(), []);
  const [{ corpo, headers }] = r.pedidos;
  assert.match(corpo[1], /INCR.+EXPIRE/);
  assert.deepEqual([corpo[2], corpo[4]], ['1', '90000'], 'uma chave, e ela some em 25 h');
  assert.match(corpo[3], /^nexo:\d{4}-\d\d-\d\d:[0-9a-f]{32}$/);
  assert.equal(headers.authorization, 'Bearer ficha');
  assert.doesNotMatch(JSON.stringify(r.pedidos), new RegExp(IP.replaceAll('.', '\\.')));
  h.tick(24 * 3600000);
  assert.equal(await s.listas(), 200, 'no dia seguinte a conta recomeça');
  assert.equal(new Set(r.pedidos.map((p) => p.corpo[3])).size, 2, 'e com outra chave: um dia não se liga ao outro');
});

test('Upstash fora do ar, com a cota no fim ou respondendo torto: o D1 conta, e ela descansa 10 min', async () => {
  for (const erro of ['rede', 'cota', 'torto']) {
    const r = redis({ erro });
    const s = servidor(r);
    /* eslint-disable no-await-in-loop -- a ordem é o teste */
    assert.equal(await s.listas(), 200, erro);
    assert.equal(await s.listas(), 200, erro);
    assert.deepEqual([r.pedidos.length, s.linhas()[0].count], [1, 2], `${erro}: só o primeiro pedido tentou`);
    r.erro = null; h.tick(11 * 60000);
    assert.equal(await s.listas(), 200);
    assert.deepEqual([r.pedidos.length, s.linhas()[0].count], [2, 2], `${erro}: voltou`);
    /* eslint-enable no-await-in-loop */
  }
});

test('o que protege conta e login nunca sai do D1, e sem chave ou com endereço estranho nada é chamado', async () => {
  const { createRateLimit } = await import('../server/src/rate-limit.js');
  const r = redis();
  const s = servidor(r);
  const { allow } = createRateLimit({ fetchImpl: r.fetchImpl, now: () => h.clock.now });
  for (const key of ['ip:abc', 'mcp-scan:1', 'mcp:1', 'oauthtok:x', 'oauthreg:x', 'sync2:u', 'optout:x', 'steam:1']) assert.equal(await allow(s.env, key, 1), true, key); // eslint-disable-line no-await-in-loop -- idem
  assert.equal(await allow(s.env, 'mcp-scan:1', 1), false);
  assert.equal(r.pedidos.length, 0);
  const sem = servidor(r, false);
  assert.equal(await sem.listas(), 200);
  for (const url of ['http://nexo.upstash.io', 'https://nexo.upstash.io.mau.exemplo', 'https://upstash.io', '']) {
    s.env.UPSTASH_REDIS_REST_URL = url;
    assert.equal(await s.listas(), 200, url); // eslint-disable-line no-await-in-loop -- idem
  }
  assert.equal(r.pedidos.length, 0);
});

test('muitos pedidos ao mesmo tempo: passa exatamente o limite, no Upstash e no D1', async () => {
  const { createRateLimit } = await import('../server/src/rate-limit.js');
  for (const ligado of [true, false]) {
    const r = redis();
    const s = servidor(r, ligado);
    const { allow } = createRateLimit({ fetchImpl: r.fetchImpl, now: () => h.clock.now });
    const ok = await Promise.all(Array.from({ length: 50 }, () => allow(s.env, 'ingip:x', 20))); // eslint-disable-line no-await-in-loop -- um modo por vez
    assert.equal(ok.filter(Boolean).length, 20);
  }
});

test('alertas: com chave o QStash entrega e tenta de novo; sem ele, ou com ele falhando, vai direto', async () => {
  const { createAudit } = await import('../server/src/admin/audit.js');
  const gancho = `https://discord.com/api/webhooks/${'1'.repeat(18)}/${'falso-'.repeat(5)}`;
  const chamadas = [];
  let qstashOk = true;
  const audit = createAudit({ now: () => h.clock.now, fetchImpl: async (url, init) => {
    chamadas.push([url, init.headers]);
    return new Response('{}', { status: url.startsWith('https://qstash') && !qstashOk ? 500 : 200 });
  } });
  const mandar = async (extra) => { chamadas.length = 0; const n = await audit.alertar({ DISCORD_WEBHOOK_URL: gancho, ...extra }, 'Canário travado'); return [n, chamadas.map(([url]) => url)]; };
  assert.deepEqual(await mandar({}), [1, [gancho]]);
  assert.deepEqual(await mandar({ QSTASH_TOKEN: 'ficha' }), [1, [`https://qstash-eu-central-1.upstash.io/v2/publish/${gancho}`]]);
  assert.equal(chamadas[0][1]['upstash-retries'], '3');
  assert.deepEqual((await mandar({ QSTASH_TOKEN: 'ficha', QSTASH_URL: 'https://qstash-us-east-1.upstash.io' }))[1], [`https://qstash-us-east-1.upstash.io/v2/publish/${gancho}`]);
  assert.deepEqual((await mandar({ QSTASH_TOKEN: 'ficha', QSTASH_URL: 'https://mau.exemplo' }))[1], [gancho], 'só o endereço oficial recebe o webhook');
  qstashOk = false;
  assert.deepEqual(await mandar({ QSTASH_TOKEN: 'ficha' }), [1, [`https://qstash-eu-central-1.upstash.io/v2/publish/${gancho}`, gancho]]);
});
