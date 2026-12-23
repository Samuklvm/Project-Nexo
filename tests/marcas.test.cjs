/*
 * As marcas da Caixa-Preta (0.11.20, item 15): o que caiu na hora da travada vira sinal, o que aparece o tempo todo não,
 * e a hora do quadro ruim vem do próprio log do jogo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarMarcas, janela, sinais, TIPOS } = require('../src/cortex/marcas.cjs');
const { criarCaixaPreta } = require('../src/cortex/caixapreta.js');
const { CAUSA_DO_SINAL } = require('../src/cortex/engine/sinais.cjs');
const { createMangoRunner } = require('../electron/mangohud.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createCortex } = require('../src/cortex/cortex.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const T = 1_800_000_000_000;

test('a janela: 250 ms antes do quadro ruim até 30 ms depois; sem a hora exata, o tempo que o medidor leva', () => {
  assert.deepEqual(janela({ motivo: 'travadinha', at: T + 900, quadroEm: T, quadroMs: 300 }), { de: T - 550, ate: T + 30, exata: true });
  assert.deepEqual(janela({ motivo: 'travadinha', at: T, quadroMs: 300 }), { de: T - 2550, ate: T + 30, exata: false });
  assert.deepEqual(janela({ motivo: 'congelou', at: T, silencioMs: 30000 }), { de: T - 30250, ate: T + 30, exata: false });
});

test('só o que caiu na hora entra, com o pior de cada tipo', () => {
  const m = criarMarcas({ now: () => T });
  m.marcar({ tipo: 'psi-io', de: T - 400, at: T - 150, valor: 60 });
  m.marcar({ tipo: 'psi-io', de: T - 650, at: T - 400, valor: 90 });
  m.marcar({ tipo: 'psi-io', de: T - 3000, at: T - 2750, valor: 99 });
  m.marcar({ tipo: 'som', de: T + 100, at: T + 1100, valor: 4, quem: 'jogo' });
  m.marcar({ tipo: 'inventado', at: T, valor: 1 });
  assert.equal(m.tamanho(), 4, 'tipo desconhecido não entra');
  assert.deepEqual(m.perto({ motivo: 'travadinha', at: T, quadroEm: T, quadroMs: 300 }), [{ tipo: 'psi-io', vezes: 2, valor: 90, quem: null, antesMs: 400, comum: false, exata: true }]);
});

test('o que aparece o tempo todo é o normal deste PC, não a causa', () => {
  let agora = T - 60000;
  const m = criarMarcas({ now: () => agora });
  m.comecar();
  for (; agora < T; agora += 500) m.marcar({ tipo: 'psi-cpu', de: agora, at: agora + 200, valor: 70 });
  agora = T;
  m.marcar({ tipo: 'espera-disco', valor: 3, quem: 'Loader' });
  const perto = m.perto({ motivo: 'travadinha', at: T, quadroEm: T, quadroMs: 300 });
  assert.deepEqual(perto.map((p) => [p.tipo, p.comum]), [['espera-disco', false], ['psi-cpu', true]]);
  assert.deepEqual(sinais(perto).map((s) => s.id), ['espera-disco']);
  m.limpar();
  assert.deepEqual(m.perto({ motivo: 'manual', at: T }), []);
});

test('o anel não cresce: a marca mais velha dá o lugar', () => {
  const m = criarMarcas({ now: () => T, vagas: 4 });
  for (let i = 0; i < 20; i += 1) m.marcar({ tipo: 'som', at: T - 20 + i, valor: i, quem: 'a' });
  assert.equal(m.tamanho(), 4);
  assert.equal(m.perto({ motivo: 'manual', at: T })[0].vezes, 4);
});

test('os sinais: quem ficou parado vale no lugar da medida geral, e todo sinal tem texto', () => {
  const todos = Object.keys(TIPOS).map((tipo) => ({ tipo, vezes: 1, valor: 42.4, quem: 'Loader', comum: false }));
  const lidos = sinais(todos);
  assert.ok(!lidos.some((s) => s.id === 'psi-io' || s.id === 'psi-memory'));
  assert.deepEqual(sinais([{ tipo: 'psi-io', valor: 42.4 }]).map((s) => [s.id, s.valor]), [['psi-io', 42]]);
  for (const s of lidos) assert.ok(s.texto.length > 30 && !/cortex\.|[{}]/.test(s.texto), s.id);
  assert.match(lidos.find((s) => s.id === 'espera-disco').texto, /Loader/);
  assert.deepEqual(sinais(undefined), []);
  for (const id of ['espera-disco', 'psi-io', 'espera-memoria', 'psi-memory', 'espera-video', 'psi-cpu', 'som']) assert.ok(CAUSA_DO_SINAL[id], `${id} aponta uma causa do mapa`);
});

test('MangoHud: a hora do pior quadro sai do log, e a Caixa-Preta a leva para o incidente', async () => {
  let agora = T;
  const linhas = ['os,cpu', 'Linux,x', 'fps,frametime,cpu_load,elapsed'];
  let texto = '';
  let ns = 0;
  const quadro = (ms) => { ns += ms * 1e6; linhas.push(`${1000 / ms},${ms},50,${ns}`); };
  const disco = {
    mkdir: async () => {}, readdir: async () => ['jogo.csv'], stat: async () => ({ mtimeMs: T + 1 }),
    open: async () => ({ stat: async () => ({ size: Buffer.byteLength(texto) }), read: async (b, de, n, em) => { Buffer.from(texto).copy(b, de, em, em + n); }, close: async () => {} })
  };
  const vistos = [];
  const mango = createMangoRunner({ fs: disco, path: path.posix, dir: '/m', emit: (canal, p) => vistos.push(p), now: () => agora, interval: 1e9 });
  await mango.start();
  for (let i = 0; i < 100; i += 1) quadro(10); // 1 s de jogo; o log foi lido 5 ms depois da última linha
  texto = `${linhas.join('\n')}\n`;
  agora = T + 1005;
  await mango.poll();
  quadro(300);
  for (let i = 0; i < 60; i += 1) quadro(10);
  texto = `${linhas.join('\n')}\n`;
  agora = T + 2600; // esta leitura demorou 700 ms: não muda a hora em que o log começou
  await mango.poll();
  await mango.stop();
  assert.equal(vistos.at(-1).worstMs, 300);
  assert.equal(vistos.at(-1).worstEm, T + 1305);
  const caixa = criarCaixaPreta({ now: () => agora });
  caixa.sonda({ fg: { isGame: true }, cpu: [], gpu: [] });
  const inc = caixa.fps(vistos.at(-1));
  assert.deepEqual([inc.motivo, inc.quadroMs, inc.quadroEm], ['travadinha', 300, T + 1305]);
});

test('o incidente guardado leva as marcas e os sinais delas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-marcas-'));
  const memory = createMemory({ dir, now: () => T });
  const nao = () => false;
  const cortex = createCortex({ memory, platform: 'linux', rhythm: createRhythm(), now: () => T, idleSec: () => 0, gameInForeground: async () => false, onBattery: nao, busy: nao, emit() {} });
  const guardado = cortex.observeIncidente({ at: T, motivo: 'manual', jogo: true, amostras: [], marcas: [{ tipo: 'espera-disco', vezes: 1, valor: 2, quem: 'Loader', antesMs: 40, comum: false, exata: true }] }, {});
  assert.deepEqual(guardado.sinais.map((s) => s.id), ['espera-disco']);
  assert.equal(memory.memory.events({ kind: 'incidente' })[0].data.marcas[0].quem, 'Loader');
  memory.memory.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
