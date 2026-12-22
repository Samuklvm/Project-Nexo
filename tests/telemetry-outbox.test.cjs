/*
 * O lado do app do envio único (0.11.18, itens 55 e 56): a fila telemetry_outbox, a pausa com jogo na frente, o
 * intervalo entre tentativas e as medidas do dia, conversando com o servidor de verdade em memória.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createHarness } = require('./helpers/server-harness.cjs');
const { createCloud } = require('../electron/cloud.cjs');
const { createOutbox, MAX_ITENS } = require('../electron/telemetria/outbox.cjs');
const { createMedidas } = require('../electron/telemetria/medidas.cjs');
const { createColetaRapida, fatiar } = require('../electron/telemetria/ingest-client.cjs');

const MIN = 60 * 1000;
const FILA = { cron: '*/2 * * * *' };
const ORIGIN = 'https://nexo-api.exemplo.workers.dev';
let H;
let cbor;
before(async () => { H = await createHarness(); cbor = await import('../server/src/cbor.js'); });

const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-fila-'));
const relato = (n = 0, extra = {}) => ({ signature: n.toString(16).padStart(16, '0'), source: 'interface', level: 'erro', message: `Falha ${n}`, stack: 'at a', context: '', count: 1, firstAt: Date.now(), lastAt: Date.now(), ...extra });

/** Um PC com a fila ligada: `responder` troca a resposta do servidor (null = o servidor de verdade). */
function pc({ dir = pasta(), relatos = [], email = null, ...extra } = {}) {
  const s = { ...H.setup(), clock: H.clock };
  const pedidos = [];
  const avisos = [];
  const estado = { jogo: false, responder: null, relatos, cursor: relatos.length };
  const outbox = createOutbox({ file: path.join(dir, 'envio.db') });
  assert.equal(outbox.ok, true, outbox.error);
  const fetchImpl = async (url, init = {}) => {
    const rota = new URL(url).pathname;
    let corpo = init.body;
    if (init.headers['content-encoding'] === 'gzip') corpo = zlib.gunzipSync(corpo);
    corpo = rota === '/v1/ingest' ? cbor.decodeCbor(new Uint8Array(corpo)) : JSON.parse(corpo || 'null');
    pedidos.push({ rota, corpo, headers: init.headers });
    const troca = estado.responder?.(rota, corpo);
    if (troca) return troca;
    return s.app.fetch(new Request(url, init), s.env, { waitUntil() {} });
  };
  const errorLog = {
    groupsSince: async ({ afterSeq }) => (afterSeq >= estado.cursor ? { groups: [], cursor: afterSeq, more: false } : { groups: estado.relatos, cursor: estado.cursor, more: false }),
    record: (entry) => avisos.push(entry)
  };
  const cloud = createCloud({ fs: fs.promises, path, dir, serverUrl: ORIGIN, fetchImpl, safeStorage: cofreFalso({ disponivel: () => true, cifrar: (v) => Buffer.from(v), decifrar: (b) => b.toString() }), version: '0.11.18', platform: 'win32', errorLog, accountEmail: async () => email, machineId: async () => 'id-do-pc', outbox, emJogo: async () => estado.jogo, now: () => s.clock.now, ...extra });
  const rows = (sql, ...args) => s.env.DB.raw.prepare(sql).all(...args).map((row) => ({ ...row }));
  return { ...s, dir, outbox, cloud, pedidos, avisos, estado, rows, fila: () => s.app.scheduled(FILA, s.env), rodar: () => cloud.ingest.rodar() };
}
const resposta = (status, corpo) => new Response(JSON.stringify(corpo), { status });

test('erros e telemetria: vão pela rota única, cada tipo no seu envelope, e chegam às tabelas', async () => {
  const p = pc({ relatos: [relato(1), relato(2)], email: 'pessoa@exemplo.com' });
  await p.cloud.setOptions({ telemetry: true });
  assert.deepEqual(await p.cloud.sendErrors(), { sent: 2 });
  const hoje = new Date(p.clock.now).toISOString().slice(0, 10);
  assert.deepEqual(await p.cloud.sendTelemetry({ usage: { views: { home: 1 } } }, hoje, { partial: true }), { sent: true, partial: true });
  assert.equal(p.pedidos.length, 0, 'guardar não faz pedido nenhum');
  assert.equal(p.outbox.estado().total, 2);
  for (const nome of fs.readdirSync(p.dir)) assert.ok(!fs.readFileSync(path.join(p.dir, nome)).includes('pessoa@exemplo.com'), nome);
  await p.rodar();
  assert.deepEqual(p.pedidos.map(({ rota, corpo }) => [rota, corpo.items.map((item) => item.kind)]), [['/v1/ingest', ['errors']], ['/v1/ingest', ['telemetry']]]);
  assert.equal(p.pedidos[0].corpo.items[0].contactEmail, 'pessoa@exemplo.com');
  assert.ok(!JSON.stringify(p.pedidos[1].corpo).includes('pessoa@'), 'o e-mail nunca vai com a telemetria');
  assert.equal(p.outbox.estado().total, 0);
  await p.fila();
  assert.equal(p.rows('SELECT * FROM telemetry').length, 1);
  assert.equal(p.rows('SELECT DISTINCT signature FROM error_reports').length, 2);
  const status = await p.cloud.status();
  assert.equal(status.lastErrorsAt, p.clock.now);
  assert.equal(status.lastTelemetryAt, p.clock.now);
});

test('sinal de vida e "desligou": sozinhos no envelope, sem o código da instalação', async () => {
  const p = pc();
  assert.deepEqual(await p.cloud.sendPulse(), { sent: true });
  p.estado.responder = () => resposta(503, { error: 'fora' });
  await p.cloud.setOptions({ count: false });
  p.estado.responder = null;
  await p.cloud.sendPulse();
  const [pulso, primeira, segunda] = p.pedidos.map((pedido) => pedido.corpo);
  assert.equal(pulso.items.length, 1);
  assert.equal(pulso.items[0].kind, 'pulse');
  assert.ok(p.pedidos.every(({ corpo }) => corpo.installId === undefined));
  assert.equal(primeira.items[0].kind, 'optout');
  assert.equal(primeira.id, segunda.id, 'a nova tentativa repete o mesmo envio');
});

test('jogo na frente: nada sai; depois dele, espera de 5 a 45 s', async () => {
  const marcados = [];
  const outbox = createOutbox({ file: path.join(pasta(), 'envio.db') });
  const { createIngestClient } = require('../electron/telemetria/ingest-client.cjs');
  let jogo = true;
  let enviados = 0;
  for (const sorteio of [0, 1]) {
    jogo = true;
    const cliente = createIngestClient({ outbox, pedir: async () => { enviados += 1; return { ok: true }; }, emJogo: async () => jogo, sorteio: () => sorteio, contexto: async () => ({ installId: 'x', version: '0.11.18', platform: 'win32', ligado: () => true, email: async () => ({}) }), agendar: (fn, ms) => { marcados.push({ fn, ms }); return marcados.length; }, cancelar: () => {} });
    const passar = () => { marcados.at(-1).fn(); return cliente.rodar(); };
    cliente.guardar('errors', `a${sorteio}`, { reports: [relato()] });
    assert.ok(marcados.at(-1).ms < 10000, 'erro novo sai em menos de 10 s');
    const antes = enviados;
    // eslint-disable-next-line no-await-in-loop -- um cenário por vez
    await passar();
    assert.equal(enviados, antes);
    jogo = false;
    // eslint-disable-next-line no-await-in-loop -- idem
    await passar();
    assert.equal(enviados, antes, 'logo depois do jogo ainda não');
    assert.equal(marcados.at(-1).ms, sorteio ? 45000 : 5000);
    // eslint-disable-next-line no-await-in-loop -- idem
    await passar();
    assert.equal(enviados, antes + 1);
    cliente.parar();
  }
  outbox.close();
});

test('sem rede: fica na fila, sobrevive a fechar o app e repete o mesmo envelope', async () => {
  const dir = pasta();
  const p = pc({ dir, relatos: [relato(1)] });
  p.estado.responder = () => { throw new Error('sem rede'); };
  await p.cloud.sendErrors();
  await p.rodar();
  assert.equal(p.outbox.estado().total, 1);
  assert.ok((await p.cloud.status()).errorsProblem);
  p.estado.responder = null;
  await p.rodar();
  assert.equal(p.pedidos.length, 1, 'antes da hora marcada não tenta de novo');
  p.cloud.ingest.parar();
  p.outbox.close();

  const depois = pc({ dir });
  depois.clock.now = p.clock.now + 5 * MIN;
  await depois.rodar();
  assert.equal(depois.pedidos.length, 1);
  assert.equal(depois.pedidos[0].corpo.id, p.pedidos[0].corpo.id);
  assert.equal(depois.outbox.estado().total, 0);
});

test('respostas: limite do dia espera o dia virar, recusa de vez sai da fila, e página de Wi-Fi não conta como entregue', async () => {
  const p = pc({ relatos: [relato(1)] });
  await p.cloud.sendErrors();
  p.estado.responder = () => new Response('<html>entre no wi-fi</html>', { status: 200 });
  await p.rodar();
  assert.equal(p.outbox.estado().total, 1);
  p.clock.now += 5 * MIN;
  p.estado.responder = () => resposta(429, { error: 'Muitos pedidos hoje.' });
  await p.rodar();
  const amanha = Date.parse(`${new Date(p.clock.now).toISOString().slice(0, 10)}T00:00:00Z`) + 24 * 60 * MIN;
  const { proximo } = p.outbox.estado();
  assert.ok(proximo >= amanha && proximo <= amanha + 60 * MIN);
  p.clock.now = proximo;
  p.estado.responder = () => resposta(400, { error: 'Envelope inválido.', code: 'envelope' });
  await p.rodar();
  assert.equal(p.outbox.estado().total, 0);
  assert.equal(p.avisos.length, 1);
  assert.equal(p.avisos[0].context.vigia, 'envio-recusado');
});

test('servidor sem a rota única: usa as antigas e não insiste nela', async () => {
  const p = pc({ relatos: [relato(1)] });
  p.estado.responder = (rota) => (rota === '/v1/ingest' ? resposta(404, { error: 'Rota não encontrada.' }) : null);
  await p.cloud.setOptions({ telemetry: true });
  await p.cloud.sendErrors();
  await p.cloud.sendTelemetry({ usage: { views: { home: 1 } } }, new Date(p.clock.now).toISOString().slice(0, 10), { partial: true });
  await p.rodar();
  await p.cloud.sendPulse();
  assert.deepEqual(p.pedidos.map(({ rota }) => rota), ['/v1/ingest', '/v1/errors', '/v1/telemetry', '/v1/pulse']);
  assert.equal(p.outbox.estado().total, 0);
  assert.equal(p.rows('SELECT * FROM telemetry').length, 1);
  assert.equal(p.rows('SELECT * FROM error_reports').length, 1);
});

test('desligar apaga o que esperava; o mesmo dia de telemetria é trocado; parcial de ontem não sai', async () => {
  const p = pc({ relatos: [relato(1)] });
  await p.cloud.setOptions({ telemetry: true });
  await p.cloud.sendErrors();
  const hoje = new Date(p.clock.now).toISOString().slice(0, 10);
  await p.cloud.sendTelemetry({ usage: { views: { home: 1 } } }, hoje, { partial: true });
  p.clock.now += 2 * 60 * MIN + 1;
  await p.cloud.sendTelemetry({ usage: { views: { home: 9 } } }, hoje, { partial: true });
  assert.equal(p.outbox.estado().total, 2);
  await p.cloud.setOptions({ errors: false });
  assert.equal(p.outbox.estado().total, 1);
  p.clock.now += 24 * 60 * MIN;
  await p.rodar();
  assert.equal(p.pedidos.length, 0);
  assert.equal(p.outbox.estado().total, 0);
});

test('trocar o conteúdo solta o item do envelope antigo', () => {
  const outbox = createOutbox({ file: path.join(pasta(), 'envio.db') });
  outbox.guardar({ chave: 'dia:1', tipo: 'telemetry', corpo: { n: 1 }, agora: 1000 });
  const velho = outbox.lote(1000);
  outbox.guardar({ chave: 'dia:1', tipo: 'telemetry', corpo: { n: 2 }, agora: 1001 });
  outbox.tirar(velho.envelope);
  const novo = outbox.lote(1001);
  assert.notEqual(novo.envelope, velho.envelope);
  assert.deepEqual(novo.itens, [{ chave: 'dia:1', corpo: { n: 2 } }]);
  outbox.close();
  assert.equal(outbox.lote(2000), null, 'fechada, não quebra ninguém');
});

test('fila com teto: fica com os mais novos, e o que envelheceu sai', () => {
  const outbox = createOutbox({ file: path.join(pasta(), 'envio.db') });
  for (let i = 0; i < MAX_ITENS + 20; i += 1) outbox.guardar({ chave: `e${i}`, tipo: 'errors', corpo: { i }, agora: 1000 + i });
  assert.equal(outbox.estado().total, MAX_ITENS);
  assert.equal(outbox.lote(9999).itens[0].corpo.i, 20);
  outbox.guardar({ chave: 'novo', tipo: 'errors', corpo: {}, agora: 1000 + 15 * 24 * 60 * MIN });
  assert.equal(outbox.estado().total, 1);
  outbox.close();
});

test('relatórios grandes viram vários itens, e nenhum envelope passa do que o servidor lê', async () => {
  const grandes = Array.from({ length: 50 }, (_, i) => relato(i, { stack: 'x'.repeat(4000), context: 'y'.repeat(1500) }));
  assert.equal(fatiar(grandes).flat().length, 50);
  const p = pc({ relatos: grandes });
  await p.cloud.sendErrors();
  await p.rodar();
  assert.equal(p.outbox.estado().total, 0);
  assert.ok(p.pedidos.every(({ corpo }) => JSON.stringify(corpo).length < 40 * 1024));
  for (let i = 0; i < 5; i += 1) await p.fila(); // eslint-disable-line no-await-in-loop -- uma rodada do cron por vez
  assert.equal(p.rows('SELECT DISTINCT signature FROM error_reports').length, 50);
});

test('medidas do dia: só com a telemetria ligada, com 60 minutos ou mais, e continuam depois de reabrir', () => {
  const file = path.join(pasta(), 'envio.db');
  let outbox = createOutbox({ file });
  let medidas = createMedidas({ outbox });
  const t0 = Date.UTC(2026, 11, 22, 10);
  const minuto = (i) => ({ t: t0 + i * MIN, cpu: i, gpu: null });
  medidas.observar(minuto(0));
  medidas.ligar(true);
  for (let i = 0; i < 25; i += 1) medidas.observar(minuto(i));
  assert.equal(medidas.doDia('2026-12-22'), undefined);
  medidas.gravar();
  outbox.close();
  outbox = createOutbox({ file });
  medidas = createMedidas({ outbox });
  medidas.ligar(true);
  for (let i = 25; i < 60; i += 1) medidas.observar(minuto(i));
  const { cpu, ...resto } = medidas.doDia('2026-12-22');
  assert.deepEqual(resto, {});
  assert.equal(cpu.c.reduce((sum, [, peso]) => sum + peso, 0), 60);
  assert.deepEqual([cpu.min, cpu.max], [0, 59]);
  medidas.observar({ t: t0 + 24 * 60 * MIN, cpu: 1 });
  assert.ok(medidas.doDia('2026-12-22'), 'ontem continua guardado');
  medidas.ligar(false);
  assert.equal(medidas.doDia('2026-12-22'), undefined);
  assert.deepEqual(outbox.medidas('2026-12-22'), {});
  outbox.close();
});

test('coleta rápida: junta os erros de 3 s e depois espera 15 min; aviso não dispara', () => {
  const marcados = [];
  let agora = 0;
  let coletas = 0;
  const novo = createColetaRapida({ coletar: () => { coletas += 1; }, now: () => agora, agendar: (fn, ms) => marcados.push({ fn, ms }) });
  novo({ level: 'aviso' });
  assert.equal(marcados.length, 0);
  novo({ level: 'erro' });
  novo({ level: 'erro' });
  assert.deepEqual(marcados.map(({ ms }) => ms), [3000]);
  agora = 3000;
  marcados[0].fn();
  agora = 4000;
  novo({ level: 'erro' });
  assert.equal(marcados[1].ms, 15 * MIN - 1000);
  assert.equal(coletas, 1);
});
