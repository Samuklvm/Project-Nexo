/*
 * 0.11.20, itens 27, 30, 41, 42 e 46: o atalho que acha o quadro ruim, a Caixa-Preta sempre armada sem gravar no disco
 * durante o jogo, a linha do tempo de uma travada, o arquivo .nexotrace sem nada da pessoa e a busca nas travadas.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const CP = require('../src/cortex/caixapreta.js');
const Cortex = require('../src/cortex/cortex.cjs');
const Nexotrace = require('../src/cortex/nexotrace.js');
const { criarPrincipal } = require('../src/cortex/aneis.cjs');
const { criarPulso } = require('../electron/runtime/pulso.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const { makeRedactor } = require('../electron/scrubber.cjs');

const MIN = 60000;
const DIA = 24 * 60 * MIN;
const T0 = new Date(2026, 11, 23, 20, 0, 0).getTime();
/** `antes` fecha o que ficou aberto na pasta: o Windows não apaga um banco em uso. */
const nasPastas = (t, antes = () => {}) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-linha-')); t.after(() => { antes(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }); return dir; };

function pc(t) {
  let aberta = null;
  const dir = nasPastas(t, () => aberta?.close());
  const clock = { t: T0 };
  const now = () => clock.t;
  const opened = createMemory({ dir, now });
  const { memory } = opened;
  aberta = memory;
  const cortex = Cortex.createCortex({ memory: opened, platform: 'win32', rhythm: createRhythm(), now, idleSec: () => 0, gameInForeground: async () => false, onBattery: () => false });
  return { dir, clock, memory, cortex, fechar: () => { aberta = null; memory.close(); } };
}
/** Dois minutos a 1 Hz: a placa enche nos últimos 14 s e o FPS cai nos últimos 8. */
function doisMinutos(em, extra = () => ({})) {
  return Array.from({ length: 121 }, (_, i) => { const s = i - 120; return { t: em + s * 1000, jogo: true, cpu: 40 + (i % 3), gpu: 90 - (i % 2), vramDed: s >= -14 ? 7900 : 7000 + (i % 5), fps: s >= -8 ? 55 : 143 + (i % 3), worstMs: 8 + (i % 2), ...extra(s) }; });
}

/* ---------- 27: o atalho ---------- */

test('Travou agora!: ancora no pior quadro dos últimos 10 s; sem quadro ruim, fica no instante do atalho', () => {
  const clock = { t: T0 };
  const cx = CP.criarCaixaPreta({ now: () => clock.t });
  const segundo = (p) => { clock.t += 1000; cx.fps({ fps: 144, worstMs: 9, ...p }); };
  for (let i = 0; i < 40; i += 1) segundo({});
  assert.equal(cx.marcar().quadroMs, undefined, 'tudo liso: nada para apontar');
  segundo({ worstMs: 180, worstEm: clock.t + 400, quadro: { cpuMs: 170 } });
  const ruim = clock.t - 600;
  for (let i = 0; i < 4; i += 1) segundo({ worstMs: 60 });
  const inc = cx.marcar();
  assert.deepEqual([inc.motivo, inc.quadroMs, inc.quadroEm, inc.quadro], ['manual', 180, ruim, { cpuMs: 170 }]);
  for (let i = 0; i < 11; i += 1) segundo({});
  assert.equal(cx.marcar().quadroMs, undefined, 'passou de 10 s: já é outra história');
});

test('Travou agora!: num jogo travado em 30 fps um quadro de 45 ms é o normal dele, não a travada', () => {
  const clock = { t: T0 };
  const cx = CP.criarCaixaPreta({ now: () => clock.t });
  for (let i = 0; i < 40; i += 1) { clock.t += 1000; cx.fps({ fps: 30, worstMs: 45 }); }
  assert.equal(cx.marcar().quadroMs, undefined);
});

/* ---------- 41: sempre armada, sem disco ---------- */

test('sempre armada: sem sessão, o pulso enche o anel; congelar no jogo vira travada, pausa e sono não', () => {
  const clock = { t: T0 };
  const cx = CP.criarCaixaPreta({ now: () => clock.t });
  const anel = criarPrincipal();
  const ler = (ms, campos = {}, seguida = true) => {
    clock.t += ms;
    anel.linha.fill(Number.NaN);
    for (const [c, v] of Object.entries({ cpu: 30, jogo: 1, ...campos })) anel.linha[anel.onde[c]] = v;
    return cx.pulso(anel.linha, anel.onde, seguida);
  };
  for (let i = 0; i < 130; i += 1) assert.equal(ler(1000), null);
  assert.equal(ler(30000).motivo, 'congelou');
  assert.ok(cx.marcar().amostras.length > 85, 'os dois minutos estão lá, com o buraco do congelamento');
  clock.t += 2 * MIN;
  assert.equal(ler(30000, {}, false), null, 'o Cortex estava pausado');
  cx.pausar();
  assert.equal(ler(8 * 60 * MIN), null, 'o PC dormiu');
  assert.equal(ler(2 * MIN, { jogo: 0 }), null, 'sem jogo não é travada de jogo');
});

test('duas horas de jogo: a Caixa-Preta lê a cada segundo e nada vai para o disco até o jogo fechar', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: T0 });
  const escritas = [];
  const espiao = new Proxy(fs, { get: (alvo, nome) => (/^(write|append|rename|createWrite|open|mkdir)/.test(String(nome)) ? (...a) => { escritas.push(nome); return alvo[nome](...a); } : alvo[nome]) });
  const estado = { jogo: true };
  const cx = CP.criarCaixaPreta({ now: Date.now });
  let lidas = 0;
  const pulso = criarPulso({
    fs: espiao, arquivo: path.join(nasPastas(t), 'pulso.json'), now: Date.now, ligado: () => true, naBateria: () => false, ocioso: () => 1, jogo: async () => estado.jogo,
    os: { cpus: () => [{ times: { user: Date.now(), nice: 0, sys: 0, irq: 0, idle: Date.now() } }], freemem: () => 4, totalmem: () => 10 },
    anel: async () => ({ gpu: 90, dpc: 0.4, intr: 0.2, vramShrMB: 100, fgPid: 42, zonas: [] }), lerApp: () => ({}),
    aoLer: (linha, onde, seguida) => { lidas += 1; assert.equal(cx.pulso(linha, onde, seguida), null); }
  });
  t.after(() => pulso.parar());
  const passar = async (s) => { for (let i = 0; i < s; i += 1) { t.mock.timers.tick(1000); await new Promise((r) => { setImmediate(r); }); } };
  pulso.comecar();
  await passar(2 * 3600);
  assert.equal(lidas, 7200);
  assert.deepEqual(escritas, []);
  estado.jogo = false;
  await passar(35);
  assert.ok(escritas.length > 0, 'o que ficou devendo foi gravado depois do jogo');
});

/* ---------- 30: a linha do tempo ---------- */

test('linha do tempo: medidas, marcas, quadro e o que o PC contou, na mesma régua de segundos', async (t) => {
  const { clock, memory, cortex } = pc(t);
  memory.addEvent({ at: T0 - 5 * MIN, kind: 'diario', data: { title: 'Plano de energia em alto desempenho' } });
  memory.addEvent({ at: T0 - 30 * MIN, kind: 'diario', data: { title: 'Fora da janela' } });
  clock.t = T0;
  const { id } = cortex.observeIncidente({
    at: T0, motivo: 'manual', jogo: true, nome: 'jogo.exe', quadroMs: 180, quadroEm: T0 - 1500, amostras: doisMinutos(T0),
    marcas: [{ tipo: 'driver-soma', valor: 6, quem: 'rede.sys', vezes: 3, antesMs: 20, comum: false, exata: true }]
  }, { placa: { at: T0 + 300, temperatureCelsius: 74, usagePercent: 61 } });
  const l = cortex.linhaDoTempo(id);
  assert.equal(l.nome, 'jogo.exe');
  assert.equal(l.linhas.at(-1).s, 0);
  assert.deepEqual(l.momentos.map((m) => m.s), [...l.momentos.map((m) => m.s)].sort((a, b) => a - b), 'em ordem');
  const de = (tipo) => l.momentos.filter((m) => m.tipo === tipo);
  assert.deepEqual([de('diario').length, de('diario')[0].s], [1, -300]);
  assert.match(de('diario')[0].texto, /Plano de energia/);
  assert.match(de('medida')[0].texto, /memória da placa de vídeo em uso: de 6,8 GB para 7,7 GB/);
  assert.match(de('medida')[1].texto, /quadros por segundo: de 14\d para 55/);
  assert.deepEqual([de('quadro')[0].s, de('travada')[0].s, de('placa')[0].s], [-1.5, 0, 0.3]);
  assert.match(de('placa')[0].texto, /74 °C, 61%/);
  assert.equal(de('marca')[0].s, -1.5, 'a marca é do instante do quadro, não do atalho');
  assert.match(de('marca')[0].texto, /rede\.sys/);
  assert.equal(l.momentos.some((m) => /cortex\.|\{|undefined|NaN/.test(m.texto)), false);
  assert.equal(cortex.linhaDoTempo(9999), null);
  assert.equal(cortex.linhaDoTempo('x'), null);
});

/* ---------- 42: o .nexotrace ---------- */

test('.nexotrace: leva as medidas e as peças; não leva data, pessoa, PC, pasta, MAC nem os outros programas', (t) => {
  const { cortex } = pc(t);
  const marca = (tipo, quem) => ({ tipo, valor: 6, quem, vezes: 1, antesMs: 100, comum: false, exata: false });
  const { id } = cortex.observeIncidente({
    at: T0, motivo: 'fps', jogo: true, nome: 'jogo.exe', amostras: doisMinutos(T0, (s) => (s > -5 ? { fps: undefined, worstMs: undefined } : {})),
    marcas: [marca('driver-soma', 'rede.sys'), marca('irq', 'enx001122aabbcc'), marca('quadro-cpu', 'jogo.exe'), marca('disco', 'BancoDaMaria.exe'), marca('antivirus', 'bancodamaria'), marca('memoria', 'dwm.exe')]
  }, {});
  const casa = path.join(path.sep, 'home', 'maria');
  const pcInfo = { sistema: 'Linux 6.18', processador: 'CPU em /home/maria', nucleos: 16, memoriaGb: 32, placas: ['10de:2684'] };
  const x = Nexotrace.montar({ linha: cortex.linhaDoTempo(id), pc: pcInfo, nexo: '0.11.20', leia: 'zero é a travada', redigir: makeRedactor({ home: casa, user: 'maria' }) });
  const texto = JSON.stringify(x);
  assert.equal(/maria|001122aabbcc/i.test(texto), false, texto.slice(0, 400));
  assert.equal(texto.includes(String(T0).slice(0, 7)), false, 'nenhum instante de verdade');
  assert.equal(texto.includes('2026'), false);
  assert.deepEqual([x.formato, x.versao, x.travada.jogo, x.travada.motivo, x.pc.placas[0]], ['nexotrace', 1, 'jogo.exe', 'fps', '10de:2684']);
  const quem = x.marcas.map((m) => m.quem);
  assert.equal(quem[0], 'rede.sys');
  assert.deepEqual(quem.slice(2), ['jogo', 'programa 1', 'programa 1', 'dwm.exe']);
  assert.ok(x.linhas.every((l) => l.length === x.colunas.length));
  assert.equal(x.linhas.at(-1)[x.colunas.indexOf('fps')], null, 'sem leitura é null, nunca zero');
  assert.deepEqual(JSON.parse(texto), x);
});

/* ---------- 46: a busca ---------- */

test('busca: acha a travada velha pelo driver; entra o que veio de antes; japonês conta por pares', (t) => {
  const a = pc(t);
  const guarda = (dias, nome, quem) => { a.clock.t = T0 - dias * DIA; return a.cortex.observeIncidente({ at: a.clock.t, motivo: 'fps', jogo: true, nome, amostras: doisMinutos(a.clock.t), marcas: [{ tipo: 'driver-soma', valor: 6, quem, vezes: 2, antesMs: 50, comum: false, exata: false }] }, {}).id; };
  const velha = guarda(100, 'corrida.exe', 'ndis.sys');
  const outra = guarda(2, 'ゲーム大戦', 'usbport.sys');
  a.clock.t = T0;
  const ids = (texto, limit = 5) => a.cortex.incidentes({ texto, limit }).map((x) => x.id);
  assert.deepEqual(ids(''), [outra], 'sem pergunta: só os últimos 30 dias');
  assert.equal(ids('já travou por causa do ndis?')[0], velha);
  assert.equal(ids('大戦で止まった')[0], outra);
  assert.ok(ids('ndis', 3).includes(outra), 'a mais nova sempre cabe');
  assert.deepEqual(ids('" OR * NEAR('), [outra], 'pontuação não vira comando de busca');
  a.fechar();
  const [arquivo] = fs.readdirSync(a.dir).filter((f) => f.endsWith('.db'));
  const db = new DatabaseSync(path.join(a.dir, arquivo));
  db.exec('DELETE FROM busca_incidentes');
  db.close();
  const denovo = createMemory({ dir: a.dir, now: () => T0 });
  assert.equal(denovo.memory.canonico.buscarIncidentes('ndis', 3)[0], velha, 'ao abrir, o índice se completa');
  denovo.memory.close();
});
