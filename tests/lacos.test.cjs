/*
 * 0.11.20, itens 17 a 20: a travada da Caixa-Preta, a mudança que o pulso percebeu e a tela azul que a Imunidade leu
 * abrem investigação sozinhas, e os 14 sinais que só elas enxergam entram no mapa deste PC.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Grafo = require('../src/cortex/grafo-incidentes.cjs');
const Relations = require('../src/cortex/relations.js');
const Forge = require('../src/cortex/forge.js');
const Lembrancas = require('../src/cortex/lembrancas.js');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');

const MIN = 60000;
const DIA = 24 * 60 * MIN;
const T0 = new Date(2026, 11, 23, 20, 0, 0).getTime();
const NOVOS = ['vram_spill', 'dpc_latency', 'usb_8khz', 'wct_deadlock', 'pcie_replay', 'shader_novo', 'disco_espera', 'compositor', 'som_falhou', 'whea_erro', 'medidor_alheio', 'pausa_firmware', 'quadro_cpu', 'tela_azul'];

function abrir(t, { clock = { t: T0 }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-lacos-')), ...extra } = {}) {
  const opened = createMemory({ dir, now: () => clock.t });
  const avisos = [];
  const cortex = Cortex.createCortex({
    memory: opened, platform: 'win32', rhythm: createRhythm(), now: () => clock.t, idleSec: () => 0, gameInForeground: async () => false,
    onBattery: () => false, busy: () => false, emit: (_c, p) => avisos.push(p), ...extra
  });
  const fechar = () => { cortex.stop(); opened.memory.close(); };
  t.after(() => { try { fechar(); } catch { /* o teste já fechou */ } fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  return { clock, dir, cortex, memory: opened.memory, avisos, fechar };
}
const depois = () => new Promise((r) => { setTimeout(r, 30); });
const marca = (tipo, extra = {}) => ({ tipo, valor: 40, quem: null, vezes: 1, comum: false, antesMs: 20, ...extra });
const travada = (at, marcas, motivo = 'travadinha') => ({ at, motivo, jogo: true, amostras: [], quadroMs: 300, marcas });

test('item 20: os 14 nós têm nome e só entram no mapa do PC que os mostrou', () => {
  assert.equal(NOVOS.length, 14);
  for (const id of NOVOS) assert.ok(Relations.SIGNALS[id], id);
  const textos = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'pt-BR', 'cortex.json'), 'utf8'));
  for (const id of NOVOS) assert.ok(textos[`cortex.signal.${id}`]?.length <= 60, id);
  const usados = new Set([...Object.values(Grafo.NO_DO_SINAL), 'som_falhou', 'tela_azul']);
  for (const id of NOVOS) assert.ok(usados.has(id), `${id} tem um sinal que o traz`);
  for (const id of [...Object.values(Grafo.NO_DO_SINAL), ...Object.values(Grafo.RAIZES).flat().flatMap(([de, para]) => [de, para])]) assert.ok(Relations.SIGNALS[id] || id.startsWith('ajuste:'), id);
  const geral = Relations.createMap(Relations.seedEdges()).edges();
  assert.ok(!geral.some((e) => NOVOS.includes(e.from) || NOVOS.includes(e.to)), 'o mapa geral não acusa o que ninguém viu');
});

test('item 20: o que o incidente mostrou vira "visto"; a raiz dele, só semente', () => {
  const nos = Grafo.nosDe([{ id: 'irq' }, { id: 'audio' }, { id: 'usb-lento' }, { id: 'inventado' }, null]);
  assert.deepEqual(nos, ['dpc_latency', 'usb_8khz']);
  const novas = Grafo.relacoesDe(nos, 'travadas', { at: T0 });
  const de = (id) => novas.find((r) => r.edgeId === id);
  assert.equal(de('dpc_latency>travadas').kind, 'visto');
  assert.equal(de('driver_antigo>dpc_latency').kind, 'semente');
  assert.ok(de('dpc_latency>travadas').edge);
  const conhecidas = new Set(novas.map((r) => r.edgeId));
  const outra = Grafo.relacoesDe(nos, 'travadas', { at: T0 + 1, conhecidas });
  assert.deepEqual(outra.map((r) => [r.edgeId, r.kind, 'edge' in r]), [['dpc_latency>travadas', 'visto', false], ['usb_8khz>travadas', 'visto', false]]);
  assert.equal(Grafo.somCom([{ id: 'som' }, { id: 'irq' }], { at: T0 })[0].edgeId, 'dpc_latency>som_falhou');
  assert.deepEqual(Grafo.somCom([{ id: 'som' }], { at: T0 }), []);
});

test('item 17: a travada guardada já é investigação em menos de 2 s, com o que ela mostrou entre as suspeitas', async (t) => {
  const c = abrir(t);
  await c.cortex.start({ timers: false });
  const inicio = performance.now();
  const inc = c.cortex.observeIncidente(travada(T0, [marca('irq', { quem: 'nvlddmkm.sys' }), marca('vram-saiu')]));
  assert.ok(inc.id > 0);
  let lista = [];
  while (!lista.length && performance.now() - inicio < 2000) { await depois(); lista = c.cortex.list({ limit: 5 }); }
  assert.equal(lista.length, 1, 'abriu sem esperar o próximo tique');
  assert.equal(lista[0].symptom, 'travadas');
  const causas = c.memory.list('hipotese', { inv: lista[0].inv, limit: 50 }).map((h) => h.data.cause);
  assert.ok(causas.includes('dpc_latency') && causas.includes('vram_spill'), causas.join());
  assert.ok(!causas.includes('wct_deadlock'), 'o que não apareceu não é suspeito');
  assert.ok(c.avisos.some((p) => p?.inv === lista[0].inv), 'a tela soube');
});

test('item 17: um jogo que trava sem parar não abre uma investigação por travada; sinal novo e o botão entram', async (t) => {
  const c = abrir(t);
  await c.cortex.start({ timers: false });
  const anomalias = () => c.memory.list('observacao', { limit: 100 }).length + c.memory.list('investigacao', { limit: 100 }).length;
  c.cortex.observeIncidente(travada(T0, [marca('irq')]));
  await depois();
  const uma = anomalias();
  for (let i = 1; i <= 5; i += 1) { c.clock.t = T0 + i * MIN; c.cortex.observeIncidente(travada(c.clock.t, [marca('irq')])); }
  await depois();
  assert.equal(anomalias(), uma, 'a mesma história entra uma vez');
  assert.equal(c.cortex.incidentes().length, 6, 'mas todas ficam guardadas');
  assert.equal(c.cortex.list({ limit: 9 }).length, 1);
  c.clock.t += MIN;
  c.cortex.observeIncidente(travada(c.clock.t, [marca('impasse', { quem: 'jogo.exe' })]));
  await depois();
  const mapa = c.memory.list('relacao', { limit: 200 }).map((r) => r.data.edgeId);
  assert.ok(mapa.includes('wct_deadlock>travadas'));
  const [inv] = c.cortex.list({ limit: 9 });
  assert.ok(c.memory.list('hipotese', { inv: inv.inv, limit: 50 }).some((h) => h.data.cause === 'wct_deadlock'), 'o sinal novo vira suspeita da investigação aberta');
  const crencas = Object.values(c.memory.latest('crenca', { inv: inv.inv }).data.beliefs);
  assert.ok(Math.abs(crencas.reduce((soma, v) => soma + v, 0) - 1) < 0.02, 'as certezas continuam somando 100%');
});

test('item 17: em pausa, a travada espera na fila e sobrevive a fechar o app', async (t) => {
  const c = abrir(t);
  await c.cortex.start({ timers: false });
  await c.cortex.setSettings({ pausa: true });
  c.cortex.observeIncidente(travada(T0, [marca('irq')]));
  await depois();
  assert.equal(c.cortex.list({ limit: 5 }).length, 0);
  c.fechar();
  const d = abrir(t, { dir: c.dir, clock: { t: T0 + 5 * MIN } });
  await d.cortex.start({ timers: false });
  await d.cortex.setSettings({ pausa: false });
  await d.cortex.tick();
  assert.equal(d.cortex.list({ limit: 5 })[0]?.symptom, 'travadas');
  d.fechar(); // o Windows não apaga a pasta com o banco aberto, e a limpeza de `c` roda antes da de `d`
  const e = abrir(t, { clock: { t: T0 + 2 * DIA } });
  await e.cortex.start({ timers: false });
  e.cortex.observeIncidente(travada(T0, [marca('irq')]));
  await depois();
  assert.equal(e.cortex.list({ limit: 5 }).length, 0, 'travada de anteontem já passou');
});

test('item 18: a tela azul entra uma vez só e vira investigação; as antigas só ficam na memória', async (t) => {
  const c = abrir(t);
  await c.cortex.start({ timers: false });
  const tela = (at) => ({ kind: 'tela-azul', at, data: { codigo: 0x116, nome: 'VIDEO_TDR_FAILURE', suspeito: 'nvlddmkm.sys', area: 'video', sinais: [{ id: 'driver' }] } });
  for (let i = 0; i < 3; i += 1) { c.cortex.observeEvent(tela(T0 - 40 * DIA)); c.cortex.observeEvent(tela(T0 - DIA)); }
  await depois();
  assert.equal(c.memory.events({ kind: 'tela-azul', from: 0, to: T0, limit: 10 }).length, 2);
  const lista = c.cortex.list({ limit: 5 });
  assert.deepEqual(lista.map((i) => i.symptom), ['tela_azul']);
  assert.ok(c.memory.list('hipotese', { inv: lista[0].inv, limit: 50 }).some((h) => h.data.cause === 'driver_antigo'));
});

test('item 18: o aviso da Imunidade vira a pergunta que o Cortex deixa pronta', () => {
  assert.match(Lembrancas.perguntaProvavel({ imunidade: { avisos: ['O SSD está com 8% de vida'] } }), /SSD está com 8%/);
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'src', 'cortex', 'ciclos', 'pensamento.cjs'), 'utf8');
  assert.match(fonte, /perguntaProvavel\(\{[^;]*imunidade:/);
});

test('item 19: a medida que piorou de patamar abre investigação; a que melhorou, não', async (t) => {
  assert.equal(Grafo.sintomaDaSurpresa([{ campo: 'cpuTemp', antes: 80, agora: 60 }]), null);
  assert.equal(Grafo.sintomaDaSurpresa([{ campo: 'clockRatio', antes: 100, agora: 60 }]).symptom, 'clock_queda');
  const c = abrir(t);
  await c.cortex.start({ timers: false });
  c.cortex.observeEvent({ kind: 'surpresa', at: T0, data: { contexto: 'jogo', medidas: [{ campo: 'vramShr', antes: 100, agora: 1900 }] } });
  c.cortex.observeEvent({ kind: 'surpresa', at: T0, data: { contexto: 'ocioso', medidas: [{ campo: 'cpuTemp', antes: 80, agora: 60 }] } });
  await depois();
  assert.deepEqual(c.cortex.list({ limit: 5 }).map((i) => i.symptom), ['vram_spill']);
});

test('item 19: a mudança lenta de dias vira pergunta uma vez por virada', async (t) => {
  const cerebro = { patamarSubiu: () => true };
  const metas = new Map();
  const abertas = [];
  const investigadas = [];
  const { instalarLacos } = require('../src/cortex/ciclos/lacos.cjs');
  Object.assign(cerebro, {
    now: () => T0, enqueue: (an) => { abertas.push(an); investigadas.push({ at: T0, data: { symptom: an.symptom } }); }, safe: (_n, f, d) => { try { return f(); } catch { return d; } },
    log: () => {}, map: { edges: () => [] }, pending: [], changed: new Set(), queued: new Set(),
    memory: { getMeta: (k) => metas.get(k), setMeta: (k, v) => metas.set(k, v), list: () => investigadas }
  });
  instalarLacos(cerebro);
  assert.equal(cerebro.notarPatamar(), true);
  assert.equal(cerebro.notarPatamar(), false, 'no máximo uma vez por semana');
  const viradas = [{ id: 'memoria', desde: T0 - 5 * DIA, antes: 50, depois: 62 }, { id: 'processador', desde: T0 - 5 * DIA, antes: 30, depois: 12 }];
  assert.equal(cerebro.notarViradas(viradas), 1);
  assert.equal(cerebro.notarViradas(viradas), 0);
  assert.deepEqual(abertas.map((a) => a.symptom), ['temp_cpu', 'mem']);
});

test('a causa que o mapa já conhece fica com o peso maior quando um órgão também a viu', () => {
  const mapa = Relations.createMap([Relations.makeEdge('dpc_latency', 'travadas', 'causa', 0.2, 'semente'), Relations.makeEdge('cpu', 'travadas', 'causa', 0.5, 'semente')]);
  const lider = (correlations) => Forge.forge({ symptom: 'travadas', at: T0 }, mapa, { correlations }).filter((h) => h.cause !== 'rotina' && h.cause !== 'desconhecida');
  assert.equal(lider([])[0].cause, 'cpu');
  const vista = lider([{ id: 'dpc_latency>travadas', from: 'dpc_latency', to: 'travadas', weight: 0.9 }]);
  assert.equal(vista[0].cause, 'dpc_latency');
  assert.equal(vista.filter((h) => h.cause === 'dpc_latency').length, 1, 'sem repetir a suspeita');
  assert.equal(lider([{ id: 'cpu>travadas', from: 'cpu', to: 'travadas', weight: 0.01 }])[0].prior, lider([])[0].prior, 'ver pouco não tira peso do mapa');
});

test('lembrar dos incidentes: presente, ausente e o que veio antes do quadro ruim', async (t) => {
  const c = abrir(t);
  await c.cortex.start({ timers: false });
  for (const [i, m] of [[marca('irq', { antesMs: 40 })], [marca('irq', { antesMs: 12 })], [marca('vram-saiu')]].entries()) c.cortex.observeIncidente(travada(T0 - (i + 1) * 60 * MIN, m));
  await depois();
  const { instalarLacos } = require('../src/cortex/ciclos/lacos.cjs');
  const cerebro = { now: () => T0, memory: c.memory, map: { edges: () => [] }, pending: [], changed: new Set(), queued: new Set(), log: () => {}, safe: (_n, f) => f() };
  instalarLacos(cerebro);
  assert.deepEqual(cerebro.olharCasos('dpc_latency', 'travadas').map((x) => [x.present, x.before]), [[true, true], [true, true], [false, undefined]]);
  assert.equal(cerebro.lembraPorIncidente('cpu', 'travadas'), false);
  assert.equal(cerebro.janelasDosCasos('travadas').length, 3);
  assert.deepEqual(cerebro.janelasDosCasos('mem'), []);
});
