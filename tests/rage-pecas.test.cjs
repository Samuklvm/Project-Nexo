/*
 * 0.11.18 · fatia 18.1a — peças do Motor RAGE: ObjectPool (6), AssetStream (7), LTTB (10), filtros early-out (14),
 * grafo grosseiro (15), telemetria interna (16) e as pistas da Caixa-Preta/Imunidade/CUSUM no motor (70).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPool, createBufferPool } = require('../src/runtime/object-pool.js');
const { createAssetStream, TETOS, MIB } = require('../src/runtime/asset-stream.js');
const Lttb = require('../src/ui/lttb.js');
const { criarCliente } = require('../src/ui/lttb-cliente.js');
const { criarBloom, criarBitmap, etag, mudou } = require('../src/runtime/early-out.js');
const { engrossar } = require('../src/cortex/coarse-graph.js');
const Relations = require('../src/cortex/relations.js');
const { createAppMetrics } = require('../electron/runtime/app-metrics.cjs');
const { createSinais, deriva } = require('../src/cortex/engine/sinais.cjs');

test('ObjectPool: reusa, limpa ao devolver, ignora devolução repetida e respeita o teto', () => {
  const pool = createPool({ create: () => ({ x: 0 }), reset: (o) => { o.x = 0; }, max: 2, prealloc: 1 });
  const a = pool.acquire();
  a.x = 5;
  assert.equal(pool.release(a), true);
  assert.equal(pool.release(a), false); // repetida
  const b = pool.acquire();
  assert.equal(b, a);
  assert.equal(b.x, 0);
  const objs = [pool.acquire(), pool.acquire(), pool.acquire()];
  objs.forEach((o) => pool.release(o));
  const s = pool.stats();
  assert.equal(s.livres, 2);
  assert.equal(s.largados, 1);
  assert.ok(s.reusados >= 1);
  pool.drain();
  assert.equal(pool.stats().livres, 0);
  const buf = createBufferPool(16, 4);
  const u = buf.acquire();
  u[0] = 9;
  buf.release(u);
  assert.equal(buf.acquire()[0], 0);
  assert.throws(() => createPool({}), /create/);
});

test('AssetStream: tetos por domínio independentes, LRU, carregamento dividido e descarte', async () => {
  assert.deepEqual(TETOS, { sprites: 50 * MIB, busca: 20 * MIB, sessao: 5 * MIB });
  const descartados = [];
  const s = createAssetStream({ tetos: { a: 100, b: 100 }, descartar: (v) => descartados.push(v) });
  let cargas = 0;
  const carregar = (v, bytes) => async () => { cargas += 1; return { valor: v, bytes }; };
  const [x1, x2] = await Promise.all([s.get('a', 'x', carregar('X', 40)), s.get('a', 'x', carregar('X', 40))]);
  assert.equal(x1, 'X'); assert.equal(x2, 'X'); assert.equal(cargas, 1);
  await s.get('a', 'y', carregar('Y', 40));
  s.peek('a', 'x'); // x vira o mais usado
  await s.get('a', 'z', carregar('Z', 40)); // estoura: sai y (o menos usado)
  assert.deepEqual(descartados, ['Y']);
  assert.equal(s.peek('a', 'y'), undefined);
  await s.get('b', 'w', carregar('W', 90)); // o domínio b não mexe no a
  assert.equal(s.stats().a.itens, 2);
  assert.equal(s.stats().b.bytes, 90);
  assert.equal(s.guardar('a', 'grande', 'G', 500), false); // maior que o domínio inteiro
  s.limpar();
  assert.equal(s.stats().a.bytes, 0);
  await assert.rejects(s.get('nada', 'k', carregar('K', 1)), /desconhecido/);
});

test('LTTB: guarda picos que a média apagava, mantém as pontas e os buracos', () => {
  const pontos = Array.from({ length: 1000 }, (_, i) => [i, i === 500 ? 100 : 10]);
  const r = Lttb.lttb(pontos, 50);
  assert.equal(r.length, 50);
  assert.deepEqual(r[0], [0, 10]);
  assert.deepEqual(r.at(-1), [999, 10]);
  assert.ok(r.some((p) => p[1] === 100), 'o pico de 100 sobreviveu');
  const comBuraco = pontos.map((p, i) => (i >= 400 && i < 420 ? [p[0], null] : p));
  const rb = Lttb.lttb(comBuraco, 60);
  assert.ok(rb.some((p) => p[1] === null), 'o buraco continua marcado');
  assert.ok(rb.length <= 62);
  const idx = Lttb.lttbIndices(new Float64Array([0, 1, 2, 3]), new Float64Array([1, 2, 3, 4]), 2);
  assert.deepEqual([...idx], [0, 3]);
  assert.equal(Lttb.precisaWorker(60000), true);
});

test('LTTB: o cliente manda séries enormes ao worker (transferidas) e cai na tela se o worker falhar', async () => {
  const enviados = [];
  const falso = {
    postMessage(msg, transfer) {
      enviados.push({ msg, transfer });
      const indices = Lttb.lttbIndices(msg.xs, msg.ys, msg.limite);
      setImmediate(() => this.onmessage({ data: { id: msg.id, indices } }));
    },
    terminate() {}
  };
  const cliente = criarCliente({ criarWorker: () => falso });
  const serie = Array.from({ length: 60001 }, (_, i) => [i, Math.sin(i / 100)]);
  const r = await cliente.reduzir(serie, 300);
  assert.equal(r.length, 300);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].transfer.length, 2);
  const pequena = await cliente.reduzir(serie.slice(0, 1000), 100); // abaixo do limiar: na hora
  assert.equal(pequena.length, 100);
  assert.equal(enviados.length, 1);
  const quebrado = criarCliente({ criarWorker: () => { throw new Error('sem worker'); } });
  assert.equal((await quebrado.reduzir(serie, 200)).length, 200);
});

test('Bloom: sem falso negativo e falso positivo perto do pedido; bitmap e ETag', () => {
  const bloom = criarBloom({ itens: 5000, erro: 0.01 });
  for (let i = 0; i < 5000; i += 1) bloom.add(`jogo-${i}.exe`);
  for (let i = 0; i < 5000; i += 1) assert.equal(bloom.talvezTenha(`jogo-${i}.exe`), true);
  let falsos = 0;
  for (let i = 0; i < 20000; i += 1) if (bloom.talvezTenha(`outro-${i}.exe`)) falsos += 1;
  assert.ok(falsos / 20000 < 0.03, `falso positivo ${falsos / 20000}`);
  const bm = criarBitmap(100);
  bm.set(3); bm.set(64); bm.set(99); bm.set(100); bm.clear(64);
  assert.equal(bm.count(), 2);
  assert.equal(bm.has(3), true);
  assert.equal(bm.has(100), false);
  const e1 = etag({ a: 1 });
  assert.match(e1, /^W\/"[0-9a-f]{16}-[0-9a-f]+"$/);
  assert.equal(mudou(e1, { a: 1 }).mudou, false);
  assert.equal(mudou(e1, { a: 2 }).mudou, true);
});

test('grafo grosseiro: cadeias lineares viram uma aresta e voltam por expandir', () => {
  const g = engrossar([
    { id: 'a>b', from: 'a', to: 'b', weight: 0.5 },
    { id: 'b>c', from: 'b', to: 'c', weight: 0.8 },
    { id: 'c>d', from: 'c', to: 'd', weight: 0.5 },
    { id: 'x>d', from: 'x', to: 'd', weight: 1 }
  ]);
  const grossa = g.arestas.find((e) => e.from === 'a');
  assert.equal(grossa.to, 'd');
  assert.deepEqual(grossa.via, ['b', 'c']);
  assert.equal(grossa.weight, 0.2);
  assert.deepEqual(g.expandir(grossa.id), ['a>b', 'b>c', 'c>d']);
  assert.deepEqual(g.escondidos.sort((p, q) => p.localeCompare(q)), ['b', 'c']);
  assert.equal(g.mapa.get('b>c'), grossa.id);
  // manter: o nó fixo não some
  assert.ok(engrossar([{ id: '1', from: 'a', to: 'b' }, { id: '2', from: 'b', to: 'c' }], { manter: ['b'] }).nos.includes('b'));
  // ciclo puro fica como está
  assert.equal(engrossar([{ id: '1', from: 'a', to: 'b' }, { id: '2', from: 'b', to: 'a' }]).arestas.length, 2);
  // o mapa de verdade encolhe e nenhuma aresta original se perde
  const real = Relations.createMap(Relations.seedEdges(), []).edges();
  const gr = engrossar(real);
  assert.ok(gr.arestas.length <= real.length);
  assert.equal(gr.arestas.flatMap((e) => e.originais).length, real.length);
});

test('telemetria interna: soma os processos, divide pelos núcleos e resume p50/p95 e heap', () => {
  let t = 0; let gasto = 0;
  const app = { getAppMetrics: () => [
    { pid: 1, creationTime: 10, type: 'Browser', cpu: { percentCPUUsage: 99, cumulativeCPUUsage: 100 + gasto * 2 }, memory: { workingSetSize: 200 * 1024 } },
    { pid: 2, creationTime: 11, type: 'Tab', cpu: { percentCPUUsage: 99, cumulativeCPUUsage: 50 + gasto }, memory: { workingSetSize: 300 * 1024 } }
  ] };
  const proc = { memoryUsage: () => ({ rss: 300 * 1024 * 1024, heapUsed: 50 * 1024 * 1024, heapTotal: 80 * 1024 * 1024 }) };
  const m = createAppMetrics({ app, proc, cores: () => 4, now: () => t });
  const passar = () => { t += 1000; gasto += 0.04; return m.amostra(); }; // 0,12 s de processador por segundo, em 4 núcleos
  assert.equal(m.amostra().cpu, null, 'a primeira amostra não tem com o que comparar');
  const a = passar();
  assert.equal(a.cpu, 3, 'só o tempo acumulado conta (percentCPUUsage muda com quem mais lê)');
  assert.equal(a.memMB, 500);
  assert.equal(a.processos, 2);
  assert.deepEqual(a.porTipo, { Browser: 200, Tab: 300 });
  assert.equal(a.principal.heapUsadoMB, 50);
  for (let i = 0; i < 200; i += 1) passar();
  const r = m.resumo();
  assert.equal(r.amostras, m.JANELA);
  assert.equal(r.cpu.p95, 3);
  const quebrado = createAppMetrics({ app: { getAppMetrics: () => { throw new Error('x'); } }, proc: { memoryUsage: () => { throw new Error('y'); } } });
  assert.equal(quebrado.amostra().processos, 0);
});

test('item 70: incidentes, driver novo e CUSUM de temperatura viram pistas do motor', () => {
  const H = 3600000;
  const agora = 30 * 24 * H;
  // 7 dias de horas: 4 dias a 60 °C e os últimos 2 dias a 80 °C (patamar novo)
  const baldes = [];
  for (let h = 7 * 24; h > 0; h -= 1) {
    const temp = h <= 48 ? 80 + (h % 3) : 60 + (h % 3);
    baldes.push({ t: agora - h * H, n: { cpuTemp: 60 }, s: { cpuTemp: temp * 60 } });
  }
  assert.ok(deriva(baldes), 'o CUSUM viu a subida');
  const memory = {
    events: ({ kind }) => (kind === 'incidente' ? [
      { data: { sinais: [{ id: 'vram' }, { id: 'audio' }] } },
      { data: { sinais: [{ id: 'vram' }] } }
    ] : []),
    minuteBuckets: () => baldes
  };
  const s = createSinais({ memory, now: () => agora, imunidade: () => ({ driverMudouEm: agora - 2 * 24 * H, aberturasDesde: 1 }) });
  const travadas = s.correlations({ symptom: 'travadas', at: agora });
  const porCausa = Object.fromEntries(travadas.map((e) => [e.from, e]));
  assert.equal(porCausa.vram_spill.weight, 0.6); // 2 incidentes com VRAM
  assert.equal(porCausa.vram_spill.to, 'travadas');
  assert.equal(porCausa.vram_spill.origem, 'caixa-preta');
  assert.equal(porCausa.dpc_latency.weight, 0.45);
  assert.equal(porCausa.driver_antigo.origem, 'imunidade');
  assert.equal(porCausa.temp_cpu.origem, 'cusum');
  const clock = s.correlations({ symptom: 'clock_queda', at: agora });
  assert.deepEqual(clock.map((e) => e.from), ['temp_cpu']);
  assert.deepEqual(s.correlations({ symptom: 'mem', at: agora }), []);
  // sem incidente com DPC, a Imunidade sozinha aponta o driver novo
  const so = createSinais({ memory: { events: () => [], minuteBuckets: () => [] }, now: () => agora, imunidade: () => ({ driverMudouEm: agora - H, aberturasDesde: 0 }) });
  assert.deepEqual(so.correlations({ symptom: 'quadros_ruins', at: agora }).map((e) => [e.from, e.origem]), [['driver_antigo', 'imunidade']]);
  // memória quebrada não derruba a investigação
  const ruim = createSinais({ memory: { events: () => { throw new Error('x'); }, minuteBuckets: () => { throw new Error('y'); } }, now: () => agora });
  assert.deepEqual(ruim.correlations({ symptom: 'travadas', at: agora }), []);
});
