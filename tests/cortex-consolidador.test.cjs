'use strict';
// 0.11.19 (item 42): as contas da noite. O normal deste PC, o que mudou de patamar e o que anda junto, sem IA nenhuma.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../src/cortex/consolidador.cjs');
const Cortex = require('../src/cortex/cortex.cjs');
const Conversa = require('../src/ia/conversa.js');
const Offline = require('../src/ia/offline-blackboard.js');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const MIN = 60000;
const HORA = 60 * MIN;
const DAY = 24 * HORA;
const NOITE = new Date(2026, 11, 23, 2).getTime();
/** `n` minutos de um dia, `atras` dias antes da noite, começando às 10h. */
const dia = (atras, n, linha) => Array.from({ length: n }, (_, i) => ({ t: NOITE - atras * DAY + 8 * HORA + i * MIN, cpu: 20, mem: 50, gpu: null, cpuTemp: null, ...linha(i) }));
const chave = (t) => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const serie = (n, v) => Array.from({ length: n }, (_, i) => [chave(NOITE - (n - i) * DAY), v(n - i)]);

test('normais: p50, p95 e p99 por medida, com a temperatura separada por carga', () => {
  const linhas = [1, 2, 3].flatMap((d) => dia(d, 200, (i) => ({ mem: 40 + (i % 100) / 5, cpu: i % 2 ? 10 : 80, cpuTemp: i % 2 ? 45 : 75 })));
  const r = Object.fromEntries(C.normais(linhas).map((m) => [m.id, m]));
  assert.ok(Math.abs(r.memoria.p50 - 50) < 0.6 && Math.abs(r.memoria.p95 - 59) < 0.6, JSON.stringify(r.memoria));
  assert.deepEqual([r.calorLeve.p50, r.calorCarga.p99], [45, 75]);
  assert.equal(r.placa, undefined, 'sem leitura, fora');
  assert.deepEqual(C.normais(linhas.slice(0, 200)).filter((m) => m.id === 'calorLeve'), [], 'pouco uso não diz o normal');
});

test('dias: guarda a mediana de cada dia inteiro uma vez; hoje espera, e dia curto não entra', () => {
  const minutos = [...dia(2, 100, () => ({ mem: 60 })), ...dia(1, 20, () => ({ mem: 90 })), ...Array.from({ length: 90 }, (_, i) => ({ t: NOITE - i * MIN, mem: 99, cpu: 5 }))];
  const um = C.juntarDias(C.lerDias(null), minutos, NOITE);
  assert.deepEqual(um.memoria, [[chave(NOITE - 2 * DAY), 60]]);
  const dois = C.juntarDias(um, dia(2, 100, () => ({ mem: 10 })), NOITE);
  assert.deepEqual(dois.memoria, um.memoria, 'o que já foi guardado não muda');
  assert.deepEqual(C.lerDias('{estragado').memoria, []);
  assert.deepEqual(C.lerDias(JSON.stringify({ memoria: [[20261221, 5], ['x', 1], [20261220, 4], null] })).memoria, [[20261220, 4], [20261221, 5]]);
  assert.equal(C.juntarDias({ memoria: serie(C.DIAS_MAX + 30, () => 50) }, [], NOITE).memoria.length, C.DIAS_MAX);
});

test('releitura: da meia-noite, entre 14 e 30 dias, sem deixar buraco quando o PC ficou desligado', () => {
  const dias = (atras) => { const inicio = new Date(C.relerDesde({ memoria: atras ? [[chave(NOITE - atras * DAY), 50]] : [] }, NOITE)); assert.equal(inicio.getHours(), 0); return Math.round((NOITE - inicio.getTime()) / DAY); };
  assert.deepEqual([dias(0), dias(1), dias(20), dias(90)], [30, 14, 20, 30]);
});

test('viradas: acha o dia do degrau que ficou; pico que passou, mudança pequena e PC igual não contam', () => {
  const ruido = (d) => ((d * 7) % 5) - 2;
  const [v, ...resto] = C.viradas({ memoria: serie(90, (d) => 50 + ruido(d) + (d <= 20 ? 12 : 0)) }, NOITE);
  assert.deepEqual(resto, []);
  assert.equal(v.id, 'memoria');
  const atras = (NOITE - v.desde) / DAY;
  assert.ok(atras <= 20 && atras >= 14, `${atras} dias`);
  assert.ok(Math.abs(v.antes - 50) < 1.5 && Math.abs(v.depois - 62) < 1.5, JSON.stringify(v));
  assert.deepEqual(C.viradas({ memoria: serie(90, (d) => 50 + ruido(d) + (d <= 30 && d > 15 ? 12 : 0)) }, NOITE), [], 'subiu e voltou');
  assert.deepEqual(C.viradas({ memoria: serie(90, (d) => 50 + ruido(d) / 10 + (d <= 20 ? 3 : 0)) }, NOITE), [], 'abaixo do que importa');
  assert.deepEqual(C.viradas({ memoria: serie(300, (d) => 50 + ruido(d) + (d <= 200 ? 12 : 0)) }, NOITE), [], 'antiga: já é o normal');
  assert.deepEqual(C.viradas({ memoria: serie(20, (d) => (d <= 5 ? 90 : 50)) }, NOITE), [], 'sem base ainda');
});

test('ligações: só as descobertas neste PC, da mais forte à mais fraca', () => {
  const e = (from, weight, origem = 'correlacao') => ({ from, to: 'temp', weight, origem });
  assert.deepEqual(C.ligacoes([e('gpu', 0.75), e('cpu', 0.913), e('mem', 0.65), e('disk', 0.99, 'semente'), null]).map((l) => [l.de, l.r]), [['cpu', 0.91], ['gpu', 0.75]]);
});

test('noite: sem IA nenhuma o retrato fica pronto e responde na Conversa', async (t) => {
  const env = { t: NOITE, logs: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-retrato-'));
  const memo = createMemory({ dir, now: () => env.t });
  t.after(() => { memo.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => env.t, idleSec: () => 7200, busy: () => false,
    gameInForeground: async () => false, onBattery: () => false, iaConnected: () => false, emit: () => {}, log: (e) => env.logs.push(e),
    pacote: async () => '', pensar: async () => assert.fail('nada de IA aqui')
  });
  assert.equal(cortex.retrato(), null);
  for (let d = 10; d > 0; d -= 1) for (const r of dia(d, 90, (i) => ({ mem: 55 + (i % 10) }))) memo.memory.addMinute({ disk: 40, temp: null, clock: 4, clockRatio: 1, culprit: null, ...r });
  for (let i = 0; i < 6; i += 1) { env.t += 10 * MIN; await cortex.checkRhythm(); await cortex.tick(); } // eslint-disable-line no-await-in-loop
  const r = cortex.retrato();
  assert.ok(r, JSON.stringify(env.logs.slice(0, 3)));
  const mem = r.medidas.find((m) => m.id === 'memoria');
  assert.ok(Math.abs(mem.p50 - 59.5) < 1, JSON.stringify(mem));
  assert.equal(JSON.parse(memo.memory.getMeta('cortex.dias')).memoria.length, 10);
  assert.match(Conversa.packText({ retrato: r }), /O normal deste PC em 14 dias.*memória em uso 59/);
  assert.match(Offline.responder({ ctx: { retrato: r }, pergunta: 'minha memória ram está cheia?' }).text, /O normal deste PC .*uso da memória.*metade do tempo até 6?5?[\d,]+%/);
  env.t += 15 * DAY;
  assert.equal(cortex.retrato(), null, 'velho demais');
});

test('sem IA: a virada é contada como pista, o que anda junto não vira causa, e a nota das previsões aparece', () => {
  const retrato = {
    medidas: [{ id: 'calorCarga', un: '°C', p50: 70, p95: 82 }], viradas: [{ id: 'calorCarga', un: '°C', desde: NOITE - 9 * DAY, antes: 68.2, depois: 75.4 }],
    ligacoes: [{ de: 'uso da placa de vídeo', para: 'temperatura do processador', r: 0.9 }], acerto: { n: 12, taxa: 0.75, brier: 0.2 }
  };
  const calor = Offline.responder({ ctx: { retrato }, pergunta: 'está esquentando?' }).text;
  assert.match(calor, /^Mudou de patamar em 14\/12: temperatura do processador ocupado, de 68,2 °C para 75,4 °C/);
  assert.match(calor, /pista, não prova/);
  const sabe = Offline.quadro({ retrato }).map((x) => x.texto).join('\n');
  assert.match(sabe, /Uso da placa de vídeo e temperatura do processador sobem e descem juntos.*não prova/);
  assert.match(sabe, /12 previsões.*75%/);
  assert.doesNotMatch(Offline.quadro({ retrato, sismografo: { temp: { p50: 70, p99: 84 } } }).map((x) => x.texto).join('\n'), /O normal deste PC/, 'o sismógrafo já conta essa');
  assert.deepEqual(Offline.quadro({ retrato: { medidas: 'x', viradas: [null], ligacoes: [{}] } }), []);
});
