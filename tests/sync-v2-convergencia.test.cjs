/*
 * Portão de aceite da fatia 17.3: três PCs editando offline, com relógios 2 h adiantado e 2 h atrasado, convergem para
 * o mesmo estado sem perder nada e sem eco (depois de juntos, um ciclo a mais não manda nada).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSim } = require('./helpers/sync-sim.cjs');
const { decode } = require('../electron/sync/crdt.cjs');

const H2 = 2 * 3600 * 1000;
const sessao = (id, startedAt) => ({ id, startedAt, game: `Jogo ${id}`, fps: 120 });

async function cofreComTresPcs(sim) {
  const a = await sim.pc('pc-aaaaaaaa');
  const b = await sim.pc('pc-bbbbbbbb', { skewMs: H2 });
  const c = await sim.pc('pc-cccccccc', { skewMs: -H2 });
  const { words } = await a.engine.createVault();
  assert.equal(words.length, 24);
  await b.engine.joinWithPhrase(words.join(' '));
  const pedido = await c.engine.requestJoin();
  assert.equal(pedido.status, 'pendente');
  const lista = await a.engine.listDevices();
  const alvo = lista.devices.find((d) => d.deviceId === 'pc-cccccccc');
  assert.equal(alvo.code, pedido.code, 'o código mostrado no PC novo é o mesmo que aparece no PC que aprova');
  await a.engine.approveDevice(alvo.deviceId, alvo.publicKey);
  assert.equal((await c.engine.checkApproval()).status, 'aprovado');
  return { a, b, c };
}

test('3 PCs offline com relógio ±2 h convergem sem perda nem eco', async () => {
  const sim = await createSim();
  try {
    const { a, b, c } = await cofreComTresPcs(sim);
    // Reinício de todos (o relógio híbrido perde o acerto com o servidor) e todos offline.
    for (const pc of [a, b, c]) { pc.restart(); pc.net.online = false; }
    a.engine.capture({ preferencias: { accent: 'azul', effects: 'full' }, sessoes: [sessao('s-a', sim.clock.now - 1000)] });
    sim.tick(60000);
    b.engine.capture({ preferencias: { accent: 'verde' }, sessoes: [sessao('s-b', sim.clock.now)] });
    sim.tick(60000);
    c.engine.capture({ preferencias: { liveRate: 'eco' }, sessoes: [sessao('s-c', sim.clock.now)], perfil: 'jogos' });
    // Offline: nada sai, nada se perde (fica na fila).
    const offline = await a.engine.syncOnce();
    assert.equal(offline.ok, false);
    assert.equal(offline.offline, true);
    assert.ok(a.engine.status().queue.batches >= 1, 'o lote ficou na fila do sync.db');

    for (const pc of [a, b, c]) pc.net.online = true;
    for (let round = 0; round < 3; round += 1) {
      for (const pc of [c, b, a]) {
        sim.tick(20 * 60000); // passa da espera da fila
        // eslint-disable-next-line no-await-in-loop -- ordem importa na simulação
        const result = await pc.engine.syncOnce();
        assert.equal(result.ok, true, JSON.stringify(result));
      }
    }
    const juntos = [a, b, c].map((pc) => pc.engine.merged());
    assert.deepEqual(juntos[1], juntos[0]);
    assert.deepEqual(juntos[2], juntos[0]);
    // Nada se perdeu: as três sessões e as chaves de cada PC estão lá.
    assert.deepEqual(juntos[0].sessoes.map((s) => s.id).sort(), ['s-a', 's-b', 's-c']);
    assert.equal(juntos[0].preferencias.effects, 'full');
    assert.equal(juntos[0].preferencias.liveRate, 'eco');
    assert.equal(juntos[0].perfil, 'jogos');
    assert.ok(['azul', 'verde'].includes(juntos[0].preferencias.accent));

    // O relógio 2 h adiantado do B foi travado pelo servidor (hora + 5 s): ninguém ficou "no futuro".
    const { results } = await sim.server.env.DB.prepare('SELECT hlc, device_id FROM sync_deltas').all();
    for (const row of results) assert.ok(decode(row.hlc).wall <= sim.clock.now + 5000, `carimbo do ${row.device_id} no futuro`);
    // A cópia local também foi corrigida: o PC adiantado 2 h não fica com um carimbo que vence tudo para sempre.
    for (const pc of [a, b, c]) for (const record of pc.store.all()) assert.ok(decode(record.hlc).wall <= sim.clock.now + 5000, `${pc.deviceId}: ${record.id} no futuro`);

    // Sem eco: com tudo junto, mais um ciclo de cada PC não manda nada.
    for (const pc of [a, b, c]) {
      sim.tick(20 * 60000);
      // eslint-disable-next-line no-await-in-loop -- um por vez
      const result = await pc.engine.syncOnce();
      assert.equal(result.push.sent, 0, `${pc.deviceId} mandou eco`);
      assert.equal(result.pull.applied, 0, `${pc.deviceId} recebeu algo que já tinha`);
    }

    // Depois do relógio travado, uma mudança nova (mesmo do PC atrasado 2 h) ainda vence.
    sim.tick(60000);
    c.engine.capture({ preferencias: { accent: 'roxo' } });
    await c.engine.syncOnce();
    sim.tick(60000);
    await a.engine.syncOnce();
    assert.equal(a.engine.merged().preferencias.accent, 'roxo');
  } finally { sim.close(); }
});

test('integridade: árvore de Merkle igual nos dois lados; registro sumido no servidor volta pelo re-sync cirúrgico', async () => {
  const sim = await createSim();
  try {
    const { a, b } = await cofreComTresPcs(sim);
    a.engine.capture({ preferencias: { accent: 'azul', effects: 'lite' }, perfil: 'trabalho' });
    await a.engine.syncOnce();
    await b.engine.syncOnce();
    const ok = await b.engine.verify();
    assert.equal(ok.ok, true, JSON.stringify(ok));
    // Um registro some do servidor (estrago no banco): a conferência acha o balde e o A manda de novo.
    await sim.server.env.DB.prepare('DELETE FROM sync_deltas WHERE rowid = (SELECT MIN(rowid) FROM sync_deltas)').run();
    const report = await a.engine.verify();
    assert.equal(report.ok, false);
    assert.equal(report.divergentBuckets.length, 1);
    assert.equal(report.requeued, 1);
    sim.tick(60000);
    await a.engine.syncOnce();
    assert.equal((await a.engine.verify()).ok, true);
  } finally { sim.close(); }
});

test('PC sem aprovação não envia nem baixa; PC revogado para na hora', async () => {
  const sim = await createSim();
  try {
    const a = await sim.pc('pc-aaaaaaaa');
    await a.engine.createVault();
    const intruso = await sim.pc('pc-dddddddd');
    await intruso.engine.requestJoin();
    const r = await sim.server.call('GET', '/v2/sync/deltas', { token: intruso.session.token });
    assert.equal(r.status, 403);
    const errado = await sim.server.call('POST', '/v2/sync/devices/register', { token: intruso.session.token, body: { publicKey: 'A'.repeat(80), proof: 'x'.repeat(43) } });
    assert.equal(errado.status, 403, 'prova errada não entra');
    // Aprovado e depois revogado: o próximo envio é recusado e o lote espera na fila (nada se perde no PC).
    const lista = await a.engine.listDevices();
    const alvo = lista.devices.find((d) => d.deviceId === 'pc-dddddddd');
    await a.engine.approveDevice(alvo.deviceId, alvo.publicKey);
    assert.equal((await intruso.engine.checkApproval()).status, 'aprovado');
    assert.equal((await a.transport.revoke('pc-dddddddd')).ok, true);
    intruso.engine.capture({ perfil: 'jogos' });
    const depois = await intruso.engine.syncOnce();
    assert.equal(depois.push.failed, 1);
    assert.equal(intruso.engine.status().queue.batches, 1);
  } finally { sim.close(); }
});
