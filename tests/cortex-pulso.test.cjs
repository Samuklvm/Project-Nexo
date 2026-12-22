'use strict';
/*
 * 0.11.19, fatia 19.1: o pulso do PC. Os anéis sem lixo de memória, a surpresa em bits, a rajada e o caminho inteiro até
 * o pensamento (memória e Cortex de verdade; só os sensores e a resposta da IA são de mentira).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PRINCIPAL, criarAnel, criarPrincipal, criarRajada } = require('../src/cortex/aneis.cjs');
const { CAMPOS, criarSurpresas } = require('../src/cortex/surpresas.cjs');
const { linhasDaSurpresa } = require('../src/cortex/curiosidades.cjs');
const { criarPulso } = require('../electron/runtime/pulso.cjs');
const Cortex = require('../src/cortex/cortex.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const textos = require('../locales/pt-BR/cortex.json');

const MIN = 60000;
const HORA = 60 * MIN;
const T0 = Date.UTC(2026, 11, 23);

/* ---------- os anéis ---------- */

test('anéis: o tamanho do plano, 450 KB reservados uma vez, e as leituras mais velhas saem', () => {
  assert.equal(criarPrincipal().bytes, 28 * 1800 * 8);
  assert.equal(criarRajada().bytes, 12 * 1200 * 4);
  const anel = criarAnel(['t', 'a', 'b'], 3);
  for (let i = 1; i <= 5; i += 1) {
    anel.linha[anel.onde.t] = i * 1000; anel.linha[anel.onde.a] = i / 3;
    anel.grava();
  }
  assert.deepEqual(anel.copia(), [{ t: 3000, a: 1 }, { t: 4000, a: 1.33 }, { t: 5000, a: 1.67 }], 'b nunca foi lido: fica de fora');
  assert.equal(anel.copia({ desde: 4500 }).length, 1);
  assert.deepEqual(anel.coluna('t'), [3000, 4000, 5000]);
  anel.limpar();
  assert.equal(anel.tamanho(), 0);
});

/* ---------- a surpresa ---------- */

/** Números repetíveis com ruído que se parece com o de um PC: cada minuto puxa o seguinte. */
function criarRuido(semente = 7) {
  let s = semente;
  const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s + 1) / 4294967297; };
  const g = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
  const lento = new Map();
  return {
    minuto: () => { for (const c of CAMPOS) lento.set(c, 0.9 * (lento.get(c) || 0) + 0.436 * g()); },
    valor: (c) => lento.get(c) + 0.3 * g()
  };
}
const NIVEL = { cpu: [18, 6], mem: [55, 5], gpu: [12, 5], vramShr: [200, 60], dpc: [0.4, 0.1], intr: [0.3, 0.1], temp: [48, 2], tempGpu: [45, 3], cpuTemp: [52, 3], clockRatio: [0.9, 0.04], dwmCpu: [1, 0.3], dwmGpu: [2, 0.5], nexoCpu: [1, 0.2], nexoMem: [480, 20] };

function pcSimulado(salvo = null) {
  const anel = criarPrincipal();
  const surpresas = criarSurpresas({ onde: anel.onde, salvo });
  const ruido = criarRuido();
  const pc = { t: T0, surpresas, contexto: 'uso', soma: {}, achadas: [] };
  /** Vive tantos minutos, com uma leitura a cada 5 s. */
  pc.viver = (minutos) => {
    for (let m = 0; m < minutos; m += 1) {
      ruido.minuto();
      for (let k = 0; k < 12; k += 1) {
        pc.t += 5000;
        for (const c of CAMPOS) anel.linha[anel.onde[c]] = NIVEL[c][0] + NIVEL[c][1] * ruido.valor(c) + (pc.soma[c] || 0);
        const s = surpresas.amostra(anel.linha, pc.contexto, pc.t);
        if (s) pc.achadas.push(s);
      }
    }
    return pc.achadas.splice(0);
  };
  return pc;
}

test('surpresa: 20 dias normais quase não têm novidade, e 10 °C a mais aparecem em minutos, uma vez só', () => {
  const pc = pcSimulado();
  const normais = pc.viver(20 * 8 * 60);
  assert.ok(normais.length <= 20, `${normais.length} surpresas em 20 dias de 8 h: no máximo uma por dia`);
  pc.soma.cpuTemp = 10;
  const inicio = pc.t;
  const [s] = pc.viver(15);
  assert.equal(s.contexto, 'uso');
  const m = s.medidas.find((x) => x.campo === 'cpuTemp');
  assert.ok(m.bits >= 1.5 && m.agora > m.raro && m.raro > m.antes, JSON.stringify(m));
  assert.ok(Math.abs(m.antes - 52) < 1.5, 'o costume é o de antes');
  assert.ok(s.at - inicio <= 12 * MIN, `${(s.at - inicio) / MIN} min`);
  assert.equal(pc.viver(5 * 60).filter((x) => x.medidas.some((y) => y.campo === 'cpuTemp')).length, 0, 'a mesma novidade não se repete');
});

test('surpresa: o que é comum num uso é estranho no outro, e a troca de uso não conta', () => {
  const pc = pcSimulado();
  pc.viver(600);
  Object.assign(pc, { contexto: 'jogo', soma: { cpuTemp: 25, cpu: 40 } });
  assert.deepEqual(pc.viver(600).filter((s) => s.medidas.some((m) => m.campo === 'cpuTemp')), [], 'com jogo é outro costume');
  Object.assign(pc, { contexto: 'uso', soma: {} });
  assert.deepEqual(pc.viver(30).filter((s) => s.medidas.some((m) => m.campo === 'cpuTemp')), []);
  pc.soma = { cpuTemp: 25 };
  assert.ok(pc.viver(15).some((s) => s.medidas[0].campo === 'cpuTemp'), 'o calor do jogo sem jogo é novidade');
});

test('surpresa: um pico solto não conta, o PC dormindo não conta e o próprio Nexo ficar mais leve não é assunto', () => {
  const pc = pcSimulado();
  pc.viver(600);
  pc.soma = { cpu: 70 }; const pico = pc.viver(1); pc.soma = {};
  assert.deepEqual([...pico, ...pc.viver(20)].filter((s) => s.medidas.some((m) => m.campo === 'cpu')), []);
  pc.t += 8 * HORA; pc.soma = { cpuTemp: -20 };
  assert.deepEqual(pc.viver(3), [], 'acabou de acordar: ainda frio');
  pc.soma = { nexoMem: -200 };
  assert.deepEqual(pc.viver(60).filter((s) => s.medidas.some((m) => m.campo === 'nexoMem')), []);
});

test('surpresa: o costume guardado volta na outra abertura', () => {
  const pc = pcSimulado();
  pc.viver(600);
  const salvo = JSON.parse(JSON.stringify(pc.surpresas.estado()));
  assert.ok(JSON.stringify(salvo).length < 64 * 1024);
  const depois = pcSimulado(salvo);
  depois.soma = { tempGpu: 14 };
  assert.ok(depois.viver(15).some((s) => s.medidas[0].campo === 'tempGpu'), 'não precisa aprender tudo de novo');
  assert.deepEqual(pcSimulado({ 'uso:cpu': 'estragado' }).viver(10), []);
});

/* ---------- o coletor ---------- */

function pulsoDeMentira(t, mais = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: T0 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-pulso-'));
  const pc = { cpuTemp: 50, ligado: true, bateria: false, jogo: false, idle: 5, surpresas: [], leituras: 0, janelas: [], falhas: [] };
  let nucleos = 0;
  const deps = {
    fs, arquivo: path.join(dir, 'pulso.json'), now: Date.now,
    os: { cpus: () => { nucleos += 100; return [0.2, 0.4].map((uso) => ({ times: { user: nucleos * uso, nice: 0, sys: 0, irq: 0, idle: nucleos * (1 - uso) } })); }, freemem: () => 4, totalmem: () => 10 },
    ligado: () => pc.ligado, naBateria: () => pc.bateria, ocioso: () => pc.idle, jogo: async (janela) => { pc.janelas.push(janela); return pc.jogo; },
    anel: async () => { pc.leituras += 1; return { gpu: 10, dpc: 0.4, intr: 0.2, vramShrMB: 100, fgPid: 42, zonas: [40, 45] }; },
    lerApp: (o) => (o === 'nexo' ? { cpu: 1, memMB: 400 } : { tempGpu: 45 }),
    aoSurpreender: (s) => pc.surpresas.push(s), registrar: (e) => pc.falhas.push(e), ...mais
  };
  const pulso = criarPulso(deps);
  t.after(() => { pulso.parar(); fs.rmSync(dir, { recursive: true, force: true }); });
  const passar = async (segundos) => {
    for (let i = 0; i < segundos; i += 1) {
      if (i % 60 === 0) pulso.minuto({ cpuTemp: pc.cpuTemp, clockRatio: 1, disk: 40, bateria: 90 });
      t.mock.timers.tick(1000);
      await new Promise((r) => { setImmediate(r); });
    }
  };
  return { pc, pulso, passar, deps };
}

test('pulso: uma leitura por segundo, a cada 5 s na bateria, nenhuma com o Cortex pausado', async (t) => {
  const { pc, pulso, passar } = pulsoDeMentira(t);
  pulso.comecar();
  await passar(60);
  assert.equal(pc.leituras, 60);
  const [a] = pulso.copia(Date.now() - 1000);
  assert.deepEqual([a.cpu, a.nucleo, a.mem, a.gpu, a.vramShr, a.temp, a.tempGpu, a.cpuTemp, a.jogo, a.bateria, a.nexoMem], [30, 40, 60, 10, 100, 45, 45, 50, 0, 90, 400]);
  assert.ok(Object.keys(a).every((c) => PRINCIPAL.includes(c)));
  assert.deepEqual([...new Set(pc.janelas)], [42], 'quem pergunta do jogo sabe qual janela está na frente');
  assert.equal(pc.janelas.length, 2, 'a pergunta que custa é a cada 30 s');
  pc.bateria = true;
  await passar(60);
  assert.equal(pc.leituras, 72);
  pc.ligado = false;
  await passar(60);
  assert.equal(pc.leituras, 72);
  assert.deepEqual(pc.falhas, []);
});

test('pulso: a surpresa liga a rajada de 2 min e chega uma vez só, com o que mudou; o costume fica guardado', async (t) => {
  const { pc, pulso, passar, deps } = pulsoDeMentira(t);
  pulso.comecar();
  await passar(320 * 60);
  assert.deepEqual(pc.surpresas, []);
  pc.cpuTemp = 75;
  let s = 0;
  while (!pulso.estado().rajada && s < 15 * 60) { await passar(1); s += 1; }
  assert.ok(pulso.estado().rajada, 'ligou');
  await passar(121);
  assert.equal(pulso.estado().rajada, false);
  assert.equal(pc.surpresas.length, 1);
  const [x] = pc.surpresas;
  assert.equal(x.contexto, 'uso');
  assert.deepEqual(x.medidas.map((m) => m.campo), ['cpuTemp']);
  assert.equal(x.bits, x.medidas[0].bits);
  assert.ok(x.rajada.nucleoCheio === 0 && x.rajada.engasgos <= 1, 'o relógio de mentira anda de segundo em segundo');
  pulso.parar();
  const guardado = JSON.parse(fs.readFileSync(deps.arquivo, 'utf8'));
  assert.ok(guardado['uso:cpuTemp'].n >= 60);
  assert.deepEqual(pc.falhas, []);
});

test('pulso: um sensor que falha não derruba a leitura seguinte', async (t) => {
  let vez = 0;
  const { pc, pulso, passar } = pulsoDeMentira(t, { anel: async () => { vez += 1; if (vez === 1) throw new Error('sumiu'); return null; } });
  pulso.comecar();
  await passar(5);
  assert.equal(pc.falhas.length, 1);
  assert.equal(pulso.estado().leituras, 4);
});

/* ---------- da surpresa ao pensamento ---------- */

test('a surpresa vira a próxima pergunta, com os números dela, o programa de perto e o que mudou no PC', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-surpresa-'));
  const env = { t: T0, jogo: false };
  const memo = createMemory({ dir, now: () => env.t });
  t.after(() => { memo.memory.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const pedidos = [];
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => env.t, idleSec: () => 30, busy: () => false, gameInForeground: async () => env.jogo,
    onBattery: () => false, iaConnected: () => true, emit: () => {}, log: () => {},
    pensar: async (mensagens, { motivo }) => { pedidos.push({ motivo, texto: mensagens.at(-1).content }); return 'A temperatura do processador foi de 52 °C para 74,2 °C depois do ajuste.'; }
  });
  const surpresa = (bits, campo = 'cpuTemp') => cortex.observeEvent({ kind: 'surpresa', at: env.t, data: { contexto: 'uso', bits, medidas: [{ campo, antes: 52, agora: 74.21, raro: 60.4, bits }], rajada: { engasgos: 3, piorMs: 420, nucleoCheio: 0 } } });
  for (let i = 10; i >= 0; i -= 1) cortex.observeMinute({ t: env.t - i * MIN, cpu: 70, mem: 50, culprit: 'compilador.exe' });
  cortex.observeEvent({ kind: 'diario', at: env.t - HORA, data: { status: 'applied', title: 'Limite de energia mudado' } });
  surpresa(1.2, 'mem');
  surpresa(6);
  env.jogo = true;
  await cortex.tick(); await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(pedidos.length, 0, 'com um jogo aberto, fica para depois');
  env.jogo = false; env.t += 10 * MIN;
  await cortex.tick(); await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(pedidos[0].motivo, 'surpresa');
  for (const trecho of ['temperatura do processador: nesse uso costuma ficar em 52 °C, foi para 74.2 °C', 'engasgou 3 vezes, a pior de 420 ms', 'compilador.exe', 'Limite de energia mudado']) assert.ok(pedidos[0].texto.includes(trecho), `${trecho}\n${pedidos[0].texto}`);
  assert.match(memo.memory.list('lembranca', { limit: 5 }).at(-1).data.texto, /74,2 °C/);
  env.t += 3 * MIN;
  await cortex.tick(); await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(pedidos.filter((p) => p.motivo === 'surpresa').length, 1, 'a de 1,2 bit não vira pergunta, e a mesma não volta');
});

test('toda medida vigiada tem nome na tela e na pergunta', () => {
  for (const campo of CAMPOS) {
    assert.ok(textos[`cortex.medida.${campo}`], campo);
    assert.equal(linhasDaSurpresa({ at: T0, data: { contexto: 'jogo', medidas: [{ campo, antes: 1, agora: 2, raro: 1.5 }] } }, { nome: String }).length, 2, campo);
  }
});
