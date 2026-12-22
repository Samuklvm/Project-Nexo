'use strict';
/*
 * 0.11.19, fatia 19.1e: o Jornal do Guardião junta, na volta da pessoa, o que a memória ganhou enquanto ela esteve fora.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Jornal = require('../src/cortex/jornal.cjs');
const Cortex = require('../src/cortex/cortex.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const MIN = 60000;
const HORA = 60 * MIN;
const DAY = 24 * HORA;
const T0 = new Date(2026, 11, 22, 23).getTime(); // 23h no fuso de quem roda o teste
const abertas = [];
test.after(() => { for (const { memo, dir } of abertas) { memo.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } });

/* ---------- a conta pura ---------- */

test('jornal: só na volta depois de 4 horas, e uma vez por ausência', () => {
  assert.equal(Jornal.voltou({ antes: T0, agora: T0 + 3 * HORA }), null);
  assert.deepEqual(Jornal.voltou({ antes: T0, agora: T0 + 9 * HORA }), { desde: T0, ate: T0 + 9 * HORA });
  assert.equal(Jornal.voltou({ antes: null, agora: T0 }), null, 'primeira vez: não há ausência para contar');
  assert.equal(Jornal.voltou({ antes: T0, agora: T0 + 5 * HORA, ultimoEm: T0 - HORA }), null, 'acabou de sair um');
  assert.ok(Jornal.voltou({ antes: T0, agora: T0 + 9 * HORA, ultimoEm: T0 + 30 * DAY }), 'relógio que voltou não trava para sempre');
});

test('jornal: o que pesa mais vem primeiro, sem repetir e em no máximo quatro pontos', () => {
  const c = (tipo, peso, texto, at = T0) => ({ tipo, peso, texto, at });
  const { pontos, passo } = Jornal.montar([c('testes', 30, 'e'), c('incidente', 100, 'a'), c('causa', 90, 'b'), c('causa', 90, 'c', T0 + 1), c('causa', 90, 'b', T0 - 1), c('reflexao', 45, 'd')], { passo: 'seguir' });
  assert.deepEqual(pontos.map((p) => p.texto), ['a', 'c', 'b', 'd']);
  assert.equal(passo, 'seguir');
});

test('jornal: texto comprido é cortado no fim da frase ou da palavra', () => {
  const frase = `${'a'.repeat(120)}. ${'b '.repeat(80)}`;
  assert.equal(Jornal.cortar(frase), `${'a'.repeat(120)}.`);
  const corrido = Jornal.cortar('palavra '.repeat(60));
  assert.ok(corrido.length <= Jornal.TEXTO_MAX && corrido.endsWith('palavra…'), corrido);
  assert.equal(Jornal.cortar('x'.repeat(500)).length, Jornal.TEXTO_MAX);
});

test('jornal: noite calma só é dita por quem observou', () => {
  assert.equal(Jornal.montar([], { calma: 'tranquilo', observou: 10 }), null, 'PC desligado: não dá para afirmar nada');
  assert.deepEqual(Jornal.montar([], { calma: 'tranquilo', observou: 300 }).pontos, [{ tipo: 'calma', texto: 'tranquilo' }]);
});

/* ---------- dentro do Cortex ---------- */

function pc() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-jornal-'));
  const env = { t: T0, ocioso: 0, emitidos: [], logs: [] };
  const memo = createMemory({ dir, now: () => env.t });
  abertas.push({ memo, dir });
  const criar = () => Cortex.createCortex({
    memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => env.t, idleSec: () => env.ocioso, busy: () => true,
    gameInForeground: async () => false, onBattery: () => false, isGame: (n) => n === 'jogo.exe', emit: (_canal, p) => env.emitidos.push(p), log: (e) => env.logs.push(e)
  });
  /** A pessoa sai agora e volta horas depois; minutos: o programa mais pesado de cada minuto ligado. */
  const fora = async (cortex, horas, { culpado = null, ligado = true } = {}) => {
    env.ocioso = 0; await cortex.checkRhythm();
    const saiu = env.t;
    if (ligado) for (let i = 1; i < horas * 60; i += 1) { env.t = saiu + i * MIN; memo.memory.addMinute({ t: saiu + i * MIN, cpu: 5, mem: 40, disk: 40, gpu: null, temp: null, cpuTemp: 45, clock: 4, clockRatio: 1, culprit: culpado }); }
    env.t = saiu + horas * HORA; env.ocioso = horas * 3600; await cortex.checkRhythm();
    return { volta: async () => { env.t += MIN; env.ocioso = 2; await cortex.checkRhythm(); return cortex.jornal(); }, saiu };
  };
  return { env, criar, memory: memo.memory, fora };
}

test('jornal: junta o que a noite rendeu, avisa a tela sem notificar e some depois de lido', async () => {
  const { env, criar, memory, fora } = pc();
  const cortex = criar();
  memory.record('retificacao', { data: { texto: 'coisa antiga' } });
  env.t += HORA;
  const { volta, saiu } = await fora(cortex, 9);
  assert.equal(cortex.jornal(), null, 'com a pessoa ainda fora, nada');
  memory.addEvent({ kind: 'incidente', at: saiu + HORA, data: { motivo: 'fps', sinais: [{ id: 'vram', nivel: 'aviso', texto: 'A memória da placa de vídeo encheu.' }] } });
  memory.record('lembranca', { data: { tipo: 'consolidado', texto: 'Subiu nesta semana: uso da memória.' } });
  memory.record('lembranca', { data: { tipo: 'contexto', texto: 'síntese que é só da Conversa' } });
  const inv = memory.record('investigacao', { data: { symptom: 'temp_cpu', anomaly: { kind: 'curiosidade', symptom: 'temp_cpu' } } });
  memory.record('conclusao', { inv, data: { verdict: { status: 'apoiada', winner: 'x', refuted: [] }, reason: 'o plano de energia segura o clock no alto.' } });
  const perdida = memory.record('investigacao', { data: { symptom: 'lento_cpu', anomaly: { kind: 'curiosidade', symptom: 'lento_cpu' } } });
  memory.record('conclusao', { inv: perdida, data: { verdict: { status: 'nao-resolvido', winner: null, refuted: [] }, reason: 'não achei' } });
  const j = await volta();
  assert.deepEqual(j.pontos.map((p) => p.tipo), ['incidente', 'causa', 'consolidado'], JSON.stringify(j));
  assert.match(j.pontos[1].texto, /Achei a causa de “.+”: o plano de energia/);
  assert.ok(Math.abs(j.desde - saiu) < 5000 && j.lido === false);
  assert.ok(env.emitidos.some((p) => p.jornal === true));
  assert.equal(cortex.jornalLido(), true);
  assert.equal(cortex.jornal().lido, true);
  env.t += 25 * HORA;
  assert.equal(cortex.jornal(), null, 'depois de um dia já não é notícia');
});

test('jornal: noite calma, PC desligado, app reaberto e sem leitura de ociosidade', async () => {
  const calmo = pc();
  const { volta } = await calmo.fora(calmo.criar(), 8);
  assert.deepEqual((await volta()).pontos.map((p) => p.tipo), ['calma']);

  const desligado = pc();
  const d = await desligado.fora(desligado.criar(), 8, { ligado: false });
  assert.equal(await d.volta(), null, 'sem observar, não diz que foi tranquilo');

  const reaberto = pc();
  const r = await reaberto.fora(reaberto.criar(), 8);
  reaberto.memory.record('retificacao', { data: { texto: 'Mudei de ideia sobre um ajuste.' } });
  void r;
  const outro = reaberto.criar();
  reaberto.env.t += MIN; reaberto.env.ocioso = 1; await outro.checkRhythm();
  assert.deepEqual(outro.jornal().pontos.map((p) => p.texto), ['Mudei de ideia sobre um ajuste.'], 'a presença sobrevive a fechar o app');

  const cego = pc();
  const c = cego.criar();
  await c.checkRhythm();
  cego.env.t += 9 * HORA; cego.env.ocioso = Number.NaN; await c.checkRhythm();
  assert.equal(c.jornal(), null);
});

test('jornal: jogar com controle conta como estar no PC', async () => {
  const { criar, fora } = pc();
  const { volta } = await fora(criar(), 6, { culpado: 'jogo.exe' });
  assert.equal(await volta(), null);
});

test('jornal: o que ninguém leu entra no seguinte', async () => {
  const { env, criar, memory, fora } = pc();
  const cortex = criar();
  const um = await fora(cortex, 8);
  memory.record('retificacao', { data: { texto: 'da primeira noite' } });
  await um.volta();
  env.t += 10 * HORA;
  const dois = await fora(cortex, 8);
  memory.record('retificacao', { data: { texto: 'da segunda noite' } });
  const j = await dois.volta();
  assert.deepEqual(j.pontos.map((p) => p.texto), ['da segunda noite', 'da primeira noite']);
  assert.ok(Math.abs(j.desde - um.saiu) < 5000);
});

/* ---------- a tela ---------- */

test('jornal: a tela escapa os textos, tem ícone para cada tipo e o app instalado leva a folha', () => {
  const raiz = path.join(__dirname, '..');
  const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8').replace(/\r\n/g, '\n');
  const tela = ler('src/view-jornal.js');
  const pesos = Object.keys(require('../src/cortex/ciclos/jornal.cjs').PESO);
  const icones = new Map([...tela.match(/ICONE = \{([^}]+)\}/)[1].matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
  const html = ler('index.html');
  for (const tipo of [...pesos, 'calma']) assert.ok(html.includes(`<symbol id="i-${icones.get(tipo)}"`), `sem ícone: ${tipo}`);
  assert.match(tela, /escapeHtml\(p\.texto\)/);
  assert.match(tela, /escapeHtml\(t\('proximo'/);
  assert.ok(JSON.parse(ler('package.json')).build.files.includes('jornal.css'));
  assert.ok(html.indexOf('src/view-jornal.js') < html.indexOf('src/view-conversa.js'), 'a Conversa usa o NexoJornal');
});
