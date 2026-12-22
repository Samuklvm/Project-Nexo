/*
 * 0.11.16, fase 4 (itens 21 a 28): anel de telemetria pré-alocado, congelamento ao travar, "Travou agora!", VRAM
 * estourando para a RAM, compositor (DWM), áudio estalando (DPC), mouse USB 8 kHz e cache de shader depois de driver novo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const CP = require('../src/cortex/caixapreta.js');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');
const Probe = require('../electron/probe.cjs');
const Conversa = require('../src/ia/conversa.js');

const T0 = new Date(2026, 11, 9, 20, 0, 0).getTime();
const read = (f) => require('./helpers/fontes.cjs').joined(f); // antigos monólitos: as partes juntas
const jogo = { fg: { name: 'game', isGame: true } };

test('anel: pré-alocado, dá a volta sem crescer e copia do mais antigo ao mais novo', () => {
  const a = CP.criarAnel(16);
  assert.equal(a.capacidade, 16);
  for (let i = 0; i < 40; i += 1) a.push({ t: T0 + i * 1000, fps: 60 + i, jogo: i % 2 === 0 });
  assert.equal(a.size(), 16);
  const c = a.copia();
  assert.equal(c.length, 16);
  assert.equal(c[0].t, T0 + 24000, 'o mais antigo que sobrou');
  assert.equal(c[15].fps, 99);
  assert.equal(c[15].jogo, false);
  assert.equal(c[0].cpu, undefined, 'campo ausente não aparece');
  assert.equal(a.copia({ desde: T0 + 38000 }).length, 2);
  assert.equal(a.mediana('fps', 3000, T0 + 39000), 97.5, 'as 4 últimas: 96, 97, 98 e 99');
  assert.match(read('src/cortex/caixapreta.js'), /new Float64Array\(n\) : new Float32Array\(n\)/);
});

test('congelamento: FPS caindo à metade no jogo, quadro de 250 ms e o PC que parou de responder', () => {
  const clock = { t: T0 };
  const cx = CP.criarCaixaPreta({ now: () => clock.t });
  cx.sonda(jogo, { ocioso: 0 });
  for (let i = 0; i < 20; i += 1) { clock.t += 1000; assert.equal(cx.fps({ fps: 120, worstMs: 12 }), null); }
  clock.t += 1000;
  assert.equal(cx.fps({ fps: 50, worstMs: 30 }), null, 'uma queda só não basta');
  clock.t += 1000;
  const inc = cx.fps({ fps: 45, worstMs: 30 });
  assert.equal(inc.motivo, 'fps');
  assert.equal(inc.de, 120);
  assert.ok(inc.amostras.length >= 20);
  clock.t += 1000;
  assert.equal(cx.fps({ fps: 60, worstMs: 400 }), null, 'espera 1 min entre incidentes');
  clock.t += 61000;
  assert.equal(cx.fps({ fps: 60, worstMs: 400 }).motivo, 'travadinha');
  assert.equal(cx.marcar().motivo, 'manual', '"Travou agora!" sempre guarda');
  cx.pausar(); // a sessão só de FPS acabou; a sonda volta agora
  clock.t += 61000;
  assert.equal(cx.sonda(jogo), null);
  clock.t += 25000;
  const gelo = cx.sonda(jogo);
  assert.equal(gelo.motivo, 'congelou');
  assert.ok(gelo.silencioMs >= 25000);
  cx.pausar();
  clock.t += 120000;
  assert.equal(cx.sonda(jogo), null, 'depois de pausar (sessão parou, PC dormiu), o silêncio não conta');
});

test('fora do jogo, FPS baixo não é travada', () => {
  const clock = { t: T0 };
  const cx = CP.criarCaixaPreta({ now: () => clock.t });
  cx.sonda({ fg: { name: 'chrome', isGame: false } });
  for (let i = 0; i < 20; i += 1) { clock.t += 1000; cx.fps({ fps: 120 }); }
  for (let i = 0; i < 5; i += 1) { clock.t += 1000; assert.equal(cx.fps({ fps: 20, worstMs: 600 }), null); }
});

test('correlações: VRAM, DWM, áudio (DPC), mouse 8 kHz e cache de shader', () => {
  const am = (o, n = 6) => Array.from({ length: n }, (_, i) => ({ t: T0 + i * 4000, jogo: true, ...(typeof o === 'function' ? o(i) : o) }));
  assert.equal(CP.vram(am((i) => ({ vramDed: 7900, vramShr: 300 + i * 200 }))).id, 'vram');
  assert.equal(CP.vram(am((i) => ({ vramDed: 3000 + i * 600, vramShr: 300 + i * 200 }))), null, 'dedicada ainda subindo: não estourou');
  assert.equal(CP.vram(am({ vramDed: 7900, vramShr: 400 })), null);
  assert.equal(CP.dwm(am({ dwmCpu: 6, dwmGpu: 3 })).id, 'dwm');
  assert.equal(CP.dwm(am({ dwmCpu: 1, dwmGpu: 3 })), null);
  assert.equal(CP.audio(am((i) => ({ dpc: i > 2 ? 3.1 : 0.4, intr: 0.5 }))).valor, 3.1);
  assert.equal(CP.audio(am({ dpc: 0.5, intr: 0.4 })), null);
  const mouse = [...am({ intrSeg: 3000, ocioso: 60 }, 3), ...am({ intrSeg: 12000, ocioso: 0 }, 4)];
  assert.equal(CP.mouse8k(mouse).id, 'mouse8k');
  assert.equal(CP.mouse8k(am({ intrSeg: 5000, ocioso: 0 })), null);
  const inc = { at: T0, motivo: 'fps', jogo: true };
  assert.equal(CP.shader(inc, { driverMudouEm: T0 - 86400000, aberturasDesde: 2 }).id, 'shader');
  assert.equal(CP.shader(inc, { driverMudouEm: T0 - 86400000, aberturasDesde: 5 }), null, 'passou a carência');
  assert.equal(CP.shader({ ...inc, motivo: 'congelou' }, { driverMudouEm: T0 - 86400000, aberturasDesde: 1 }), null);
  assert.equal(CP.shader(inc, {}), null);
});

test('Cortex guarda o incidente (evento + câmera), o humor sente e a Conversa sabe', () => {
  const clock = { t: T0 };
  const opened = createMemory({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cp-')), now: () => clock.t });
  const emits = [];
  const cortex = Cortex.createCortex({ memory: opened, platform: 'win32', rhythm: createRhythm(), now: () => clock.t, idleSec: () => 0, gameInForeground: async () => false, onBattery: () => false, busy: () => false, emit: (c, p) => emits.push(p) });
  const amostras = Array.from({ length: 8 }, (_, i) => ({ t: T0 - (8 - i) * 4000, jogo: true, dpc: 3, intr: 1, vramDed: 7900, vramShr: 300 + i * 200 }));
  const out = cortex.observeIncidente({ at: T0, motivo: 'fps', jogo: true, amostras, de: 120, para: 45 }, { driverMudouEm: T0 - 3600000, aberturasDesde: 1 });
  assert.ok(out.id > 0);
  assert.deepEqual(out.sinais.map((s) => s.id).sort(), ['audio', 'shader', 'vram']);
  assert.equal(opened.memory.camera.get(`incidente:${out.id}`).length, 8);
  const lista = cortex.incidentes();
  assert.equal(lista[0].porque, 'o FPS caiu pela metade');
  assert.equal(cortex.tom().humor === 'tranquilo', false, 'a travada mexe no humor');
  assert.ok(emits.some((p) => p && p.incidente === out.id));
  assert.equal(cortex.observeIncidente({ at: T0, motivo: 'inventado' }), null);
  const pack = Conversa.packText({ incidentes: lista.map((i) => ({ at: i.at, porque: i.porque, jogo: i.jogo, sinais: i.sinais.map((x) => x.texto) })) });
  assert.match(pack, /Caixa-preta \(travadas guardadas/);
});

test('a sonda mede DPC, interrupções, a memória da placa e o DWM, e a fiação liga tudo', () => {
  const n = Probe.normalizeProbe({ t: 1, fg: null, cpu: [], gpu: [], sys: { dpc: 3.2, intr: '', intrSeg: 12000, vramDedMB: 7000, vramShrMB: 900 }, dwm: { cpu: 5.5, gpu: null } });
  assert.deepEqual(n.sys, { dpc: 3.2, intr: null, intrSeg: 12000, vramDedMB: 7000, vramShrMB: 900 });
  assert.deepEqual(n.dwm, { cpu: 5.5, gpu: null });
  assert.equal(Probe.normalizeProbe({ t: 1, cpu: [], gpu: [] }).sys, null);
  assert.match(Probe.PROBE_SCRIPT, /Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'"/);
  assert.match(Probe.PROBE_SCRIPT, /GPUAdapterMemory/);
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /globalShortcut\.register\(TRAVOU_ATALHO/);
  assert.match(main, /if \(channel === 'fps:update'\) \{ try \{ void guardarIncidente\(caixaPreta\.fps\(payload\)\)/);
  assert.match(main, /'session:probe-stop', async \(\) => \{ caixaPreta\.pausar\(\)/);
  assert.match(main, /globalShortcut\.unregisterAll\(\)/);
  assert.match(read('index.html'), /id="live-froze"/);
  assert.match(read('src/view-sessions.js'), /cortexTravouAgora/);
});
