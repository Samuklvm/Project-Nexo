/*
 * POST /v1/ingest (0.11.18, fatia 18.4c): CBOR, X-Payload-BLAKE3, uma gravação por pedido, fila do cron, uma identidade
 * por envelope e os resumos que ficam (t-digest e HyperLogLog). O Worker de verdade, com D1 em SQLite.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHarness, ORIGIN } = require('./helpers/server-harness.cjs');
const { encodeCbor } = require('../electron/telemetria/cbor.cjs');
const { createDigest, POINTS } = require('../electron/telemetria/tdigest.cjs');
const { blake3Hex } = require('../electron/sync/payload.cjs');

const INSTALL = 'instalacao-de-teste-0001';
const PC = 'ab'.repeat(32);
const DAY = 24 * 3600 * 1000;
const FILA = { cron: '*/2 * * * *' };
const uuid = () => crypto.randomUUID();
const report = (over = {}) => ({ signature: '0123456789abcdef', source: 'interface', level: 'erro', message: 'Falhou em C:\\Users\\Fulano\\x', stack: 'at a', context: '', count: 2, ...over });

let H;
let cbor;
let sketch;
before(async () => {
  H = await createHarness();
  cbor = await import('../server/src/cbor.js');
  sketch = await import('../server/src/sketch.js');
});

/** Um servidor novo com atalhos para mandar um envelope e contar as gravações do pedido. */
function novo() {
  const s = H.setup();
  const send = async (envelope, { hash, gzip = false, headers = {}, body } = {}) => {
    const raw = body || encodeCbor({ v: 1, id: uuid(), version: '0.11.18', platform: 'win32', ...envelope });
    const response = await s.app.fetch(new Request(`${ORIGIN}/v1/ingest`, { method: 'POST', body: gzip ? zlib.gzipSync(raw) : raw, headers: { 'content-type': 'application/cbor', 'x-payload-blake3': hash ?? blake3Hex(raw), ...(gzip ? { 'content-encoding': 'gzip' } : {}), ...headers } }), s.env, {});
    return { status: response.status, data: await response.json() };
  };
  const rows = (sql, ...args) => s.env.DB.raw.prepare(sql).all(...args).map((row) => ({ ...row }));
  const fila = () => s.app.scheduled(FILA, s.env);
  return { ...s, send, rows, fila };
}

test('CBOR: o que o app escreve o servidor lê igual, e os exemplos do RFC 8949 batem', () => {
  const value = { a: 0, b: 23, c: 24, d: 65536, e: 4294967296, f: -1, g: -500, h: 1.5, i: 0.1, j: 'çãé 🎮', k: [true, false, null, []], l: { m: {} }, n: Number.MAX_SAFE_INTEGER };
  assert.deepEqual(JSON.parse(JSON.stringify(cbor.decodeCbor(encodeCbor(value)))), value);
  const read = (hex) => cbor.decodeCbor(Uint8Array.from(Buffer.from(hex, 'hex')));
  for (const [hex, expected] of [['1903e8', 1000], ['1b000000e8d4a51000', 1000000000000], ['3903e7', -1000], ['f93e00', 1.5], ['f90001', 5.960464477539063e-8], ['f9c400', -4], ['fa47c35000', 100000], ['fb3ff199999999999a', 1.1], ['62c3bc', 'ü'], ['f97c00', Infinity]]) assert.equal(read(hex), expected, hex);
});

test('CBOR: recusa o que foge do combinado, sem travar', () => {
  const read = (hex) => () => cbor.decodeCbor(Uint8Array.from(Buffer.from(hex, 'hex')));
  for (const [name, hex] of [['vazio', ''], ['cortado', '19'], ['lista gigante sem conteúdo', '9b001fffffffffffff'], ['número de 64 bits', '1bffffffffffffffff'], ['indefinido', '9f01ff'], ['etiqueta', 'c100'], ['bytes crus', '4101'], ['chave repetida', 'a2616101616102'], ['chave número', 'a10101'], ['UTF-8 ruim', '62ffff'], ['sobra', '0000'], ['fundo demais', '81'.repeat(20) + '00']]) {
    assert.throws(read(hex), (error) => error.code === 'cbor', name);
  }
  assert.throws(() => encodeCbor({ a: () => 1 }), TypeError);
  assert.throws(() => encodeCbor({ a: Number.NaN }), TypeError);
  assert.throws(() => encodeCbor(new Map()), TypeError);
});

test('hash: sem o X-Payload-BLAKE3 ou com ele errado, 400 e nada é guardado', async () => {
  const s = novo();
  const envelope = { installId: INSTALL, items: [{ kind: 'errors', reports: [report()] }] };
  for (const hash of ['', 'x', '0'.repeat(64)]) {
    const answer = await s.send(envelope, { hash });
    assert.deepEqual([answer.status, answer.data.code], [400, 'hash']);
  }
  const lixo = Buffer.from('nada disso');
  assert.equal((await s.send(null, { body: lixo })).data.code, 'cbor');
  assert.equal(s.rows('SELECT * FROM ingest_raw').length, 0);
});

test('um envelope: uma gravação, 202, e a fila leva cada coisa para o lugar certo (com Gzip)', async () => {
  const s = novo();
  const envelope = { installId: INSTALL, items: [
    { kind: 'errors', reports: [report(), { signature: 'ruim' }] },
    { kind: 'telemetry', day: '2026-11-16', data: { app: { launches: 3 }, invasor: { email: 'a@b.com' } } },
    { kind: 'telemetry', day: '2026-11-17', partial: true, data: { app: { launches: 1 } } },
    { kind: 'telemetry', day: '2027-01-01', data: { app: { launches: 1 } } },
    { kind: 'outro' }
  ] };
  const answer = await s.send(envelope, { gzip: true });
  assert.equal(answer.status, 202);
  assert.deepEqual(answer.data, { ok: true, accepted: 3, refused: [{ index: 3, code: 'dia-futuro' }, { index: 4, code: 'tipo' }] });
  const [raw] = s.rows('SELECT * FROM ingest_raw');
  assert.ok(!raw.corpo.includes('Fulano') && !raw.corpo.includes('a@b.com'), 'só entra na fila o que já está limpo');
  assert.equal(s.rows('SELECT * FROM telemetry').length, 0, 'nada além da fila antes do cron');

  await s.fila();
  assert.deepEqual(s.rows('SELECT day, partial, version FROM telemetry ORDER BY day'), [{ day: '2026-11-16', partial: 0, version: '0.11.18' }, { day: '2026-11-17', partial: 1, version: '0.11.18' }]);
  assert.deepEqual(s.rows('SELECT signature, install_id, count, email FROM error_reports'), [{ signature: '0123456789abcdef', install_id: INSTALL, count: 2, email: null }]);
  assert.equal(s.rows('SELECT * FROM installs').length, 1);
  assert.deepEqual(s.rows('SELECT gravado, corpo, email FROM ingest_raw'), [{ gravado: 1, corpo: '', email: null }]);
});

test('repetir o mesmo envelope não conta duas vezes, antes ou depois da fila', async () => {
  const s = novo();
  const envelope = { id: uuid(), installId: INSTALL, items: [{ kind: 'errors', reports: [report()] }] };
  assert.equal((await s.send(envelope)).data.repeated, undefined);
  assert.equal((await s.send(envelope)).data.repeated, true);
  await s.fila();
  assert.equal((await s.send(envelope)).data.repeated, true);
  await s.fila();
  assert.equal(s.rows('SELECT count FROM error_reports')[0].count, 2);
});

test('uma identidade por envelope: contagem e instalação nunca viajam juntas, e a fila não guarda a hora do sinal', async () => {
  const s = novo();
  for (const envelope of [
    { installId: INSTALL, items: [{ kind: 'pulse', pc: PC }] },
    { items: [{ kind: 'pulse', pc: PC }, { kind: 'telemetry', data: { app: { launches: 1 } } }] },
    { installId: INSTALL, items: [{ kind: 'optout', origem: 'app' }] }
  ]) assert.deepEqual([(await s.send(envelope)).status, (await s.send(envelope)).data.code], [400, 'identidade']);
  assert.equal((await s.send({ items: [{ kind: 'telemetry', data: { app: { launches: 1 } } }] })).data.code, 'instalacao');
  assert.equal((await s.send({ items: [{ kind: 'pulse', pc: PC }] })).status, 202);
  assert.equal((await s.send({ items: [{ kind: 'optout', origem: 'app' }] })).status, 202);
  const rows = s.rows('SELECT origem, recebido, corpo FROM ingest_raw');
  assert.ok(rows.every((row) => row.recebido === Date.UTC(2026, 10, 17)), 'só o dia');
  assert.ok(rows.every((row) => !JSON.stringify(row).includes(PC)), 'o código do PC já chega embaralhado à fila');
  await s.fila();
  assert.equal(s.rows('SELECT * FROM pulses').length, 1);
  assert.equal(s.rows('SELECT days_active AS n FROM pcs')[0].n, 1);
  assert.equal(s.rows('SELECT n FROM optouts')[0].n, 1);
});

test('limite do dia por instalação: o INSERT decide sozinho e responde 429', async () => {
  const s = novo();
  s.env.DB.raw.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 120)
    INSERT INTO ingest_raw (origem, id, dia, recebido, corpo, gravado) SELECT '${INSTALL}', 'x' || i, '2026-11-17', 1, '', 1 FROM n`);
  const envelope = { installId: INSTALL, items: [{ kind: 'errors', reports: [report()] }] };
  const answer = await s.send(envelope);
  assert.deepEqual([answer.status, answer.data.code], [429, 'limite']);
  assert.equal((await s.send({ ...envelope, installId: 'outra-instalacao-0002' })).status, 202);
});

test('e-mail só com a escolha da pessoa, e some da fila quando ela desiste ou apaga a conta', async () => {
  const s = novo();
  const token = (await s.loginAs()).token;
  const items = [{ kind: 'errors', includeEmail: true, reports: [report()] }];
  await s.send({ installId: INSTALL, items }, { headers: { authorization: `Bearer ${token}` } });
  const email = () => s.rows('SELECT email FROM ingest_raw WHERE gravado = 0').map((row) => row.email);
  assert.deepEqual(email(), ['pessoa@exemplo.com']);
  await s.call('POST', '/v1/errors/forget-email', { body: { installId: INSTALL } });
  assert.deepEqual(email(), [null]);
  await s.send({ installId: INSTALL, items }, { headers: { authorization: `Bearer ${token}` } });
  await s.call('DELETE', '/v1/me', { token });
  assert.deepEqual(email(), [null, null]);
  await s.fila();
  assert.equal(s.rows('SELECT email FROM error_reports')[0].email, null);
});

test('fila: uma linha estragada não segura as outras, tem 5 tentativas e não perde as que valem', async () => {
  const s = novo();
  s.env.DB.raw.prepare("INSERT INTO ingest_raw (origem, id, dia, recebido, corpo) VALUES ('estragada-0000000', 'a', '2026-11-17', 1, '{')").run();
  await s.send({ installId: INSTALL, items: [{ kind: 'errors', reports: [report()] }] });
  const original = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args.join(' '));
  try {
    for (let i = 0; i < 8; i += 1) { await s.fila(); H.tick(11 * 60 * 1000); }
  } finally { console.error = original; H.tick(-88 * 60 * 1000); }
  assert.equal(errors.length, 5);
  assert.ok(errors.every((line) => line === 'nexo-fila SyntaxError'), 'o log não leva conteúdo');
  assert.equal(s.rows('SELECT count FROM error_reports')[0].count, 2);
});

test('telemetria velha que chega atrasada pela fila não passa por cima da mais nova', async () => {
  const s = novo();
  const telemetry = (launches) => ({ kind: 'telemetry', day: '2026-11-17', partial: true, data: { app: { launches } } });
  await s.send({ installId: INSTALL, items: [telemetry(1)] });
  H.tick(60000);
  try {
    await s.call('POST', '/v1/telemetry', { body: { installId: INSTALL, version: '0.11.18', platform: 'win32', ...telemetry(5) } });
    await s.fila();
    assert.equal(JSON.parse(s.rows('SELECT data FROM telemetry')[0].data).app.launches, 5);
  } finally { H.tick(-60000); }
});

test('t-digest: o do app cabe no esquema e, juntado, dá os percentis de todos', () => {
  const values = Array.from({ length: 20000 }, (_, i) => 40 + 50 * ((i * 7919) % 20000) / 20000);
  const parts = Array.from({ length: 20 }, (_, pc) => { const digest = createDigest(); values.filter((_v, i) => i % 20 === pc).forEach((v) => digest.add(v)); return digest.toJSON(); });
  for (const part of parts) assert.ok(part.c.length <= POINTS, `${part.c.length} pontos`);
  const merged = sketch.mergeDigests([...parts, { min: 1 }, null, { min: 5, max: 1, c: [[2, 1]] }]);
  assert.equal(Math.round(sketch.digestWeight(merged)), 20000);
  for (const [q, expected] of [[0.5, 65], [0.9, 85], [0.99, 89.5]]) assert.ok(Math.abs(sketch.quantile(merged, q) - expected) < 0.6, `p${q * 100}: ${sketch.quantile(merged, q)}`);
  const resumed = createDigest(JSON.parse(JSON.stringify(parts[0])));
  resumed.add(200);
  assert.equal(resumed.toJSON().max, 200);
  assert.equal(createDigest().toJSON(), null);
});

test('HyperLogLog: conta PCs diferentes com pouco erro e une dias sem contar de novo', () => {
  const fill = (from, to) => { const registers = sketch.createHll(); for (let i = from; i < to; i += 1) sketch.hllAdd(registers, `instalacao-${i}`); return registers; };
  assert.equal(sketch.hllCount(sketch.createHll()), 0);
  assert.equal(sketch.hllCount(fill(0, 5)), 5);
  const union = sketch.hllCount(sketch.hllMerge([fill(0, 3000), fill(2000, 5000)]));
  assert.ok(Math.abs(union - 5000) < 500, `${union}`);
  const text = sketch.hllToText(fill(0, 50));
  assert.equal(sketch.hllCount(sketch.hllFromText(text)), sketch.hllCount(fill(0, 50)));
  assert.equal(sketch.hllCount(sketch.hllFromText('estragado!')), 0);
});

test('longo prazo: o dia fechado é resumido uma vez e continua respondendo depois que a telemetria some', async () => {
  const s = novo();
  const digest = createDigest();
  for (let i = 0; i <= 100; i += 1) digest.add(i);
  for (const installId of [INSTALL, 'outra-instalacao-0002']) await s.send({ installId, items: [{ kind: 'telemetry', day: '2026-11-17', partial: true, data: { sketches: { cpu: digest.toJSON(), 'e-mail': digest.toJSON() } } }] });
  await s.fila();
  const live = (await import('../server/src/telemetria.js')).aggregateTelemetry(s.rows('SELECT * FROM telemetry'));
  assert.equal(live.distribuicoes.length, 1, 'chave fora do padrão não passa');
  assert.deepEqual([live.distribuicoes[0].key, live.distribuicoes[0].n], ['cpu', 202]);
  H.tick(8 * DAY);
  try {
    await s.fila();
    assert.equal(s.rows("SELECT nome FROM sketch_daily WHERE dia = '2026-11-17'").length, 3);
    s.env.DB.raw.exec('DELETE FROM telemetry');
    await s.fila();
    const { createLongoPrazo } = await import('../server/src/longo-prazo.js');
    const [month] = await createLongoPrazo({ now: () => H.clock.now }).porMes(s.env, 12);
    assert.deepEqual([month.mes, month.pcs, month.versoes], ['2026-11', 2, [{ versao: '0.11.18', pcs: 2 }]]);
    assert.ok(Math.abs(month.medidas[0].p50 - 50) < 2 && Math.abs(month.medidas[0].p99 - 99) < 2, JSON.stringify(month.medidas));
    await s.app.scheduled({ cron: '17 6 * * *' }, s.env);
    assert.equal(s.rows('SELECT * FROM ingest_raw').length, 0, 'a limpeza diária tira a fila de 2 dias atrás');
  } finally { H.tick(-8 * DAY); }
});

test('wrangler.toml agenda a fila com o mesmo horário que o código espera', async () => {
  const { FILA_CRON } = await import('../server/src/routes/ingest.js');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'server', 'wrangler.toml'), 'utf8'), new RegExp(`crons = \\["${FILA_CRON.replaceAll('*', '\\*')}", "17 6 \\* \\* \\*"\\]`));
});
