'use strict';
/*
 * 0.11.19, fatia 19.1d: o cientista noturno relê 14 dias com o PC parado, compila as receitas provadas pelo
 * laboratório deste PC e deixa a síntese pronta para a Conversa.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Cientista = require('../src/cortex/cientista.cjs');
const Receitas = require('../src/cortex/receitas.cjs');
const Cortex = require('../src/cortex/cortex.cjs');
const Conversa = require('../src/ia/conversa.js');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const MIN = 60000;
const HORA = 60 * MIN;
const DAY = 24 * HORA;
const NOITE = new Date(2026, 11, 23, 2).getTime(); // 2h da manhã no fuso de quem roda o teste
const abertas = [];
test.after(() => { for (const { memo, dir } of abertas) { memo.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } });

/** Sorteio repetível (mulberry32) e ruído normal. */
function sorteio(semente) {
  let a = semente;
  const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, normal: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}

/* ---------- a hora certa ---------- */

test('cientista: trabalha à noite, parado, na tomada e uma vez só; quem desliga à noite não fica sem', () => {
  const ok = { agora: NOITE, ultimaEm: NOITE - DAY, idleSec: 3600, bateria: false, tempC: 50 };
  assert.equal(Cientista.impedimento(ok), null);
  assert.equal(Cientista.impedimento({ ...ok, bateria: true }), 'bateria');
  assert.equal(Cientista.impedimento({ ...ok, idleSec: 600 }), 'em-uso');
  assert.equal(Cientista.impedimento({ ...ok, idleSec: null }), 'em-uso', 'sem saber se está parado, não trabalha');
  assert.equal(Cientista.impedimento({ ...ok, tempC: 95 }), 'quente');
  assert.equal(Cientista.impedimento({ ...ok, ultimaEm: NOITE - 3 * HORA }), 'ja-fez');
  const tarde = NOITE + 13 * HORA;
  assert.equal(Cientista.impedimento({ ...ok, agora: tarde, ultimaEm: tarde - DAY }), 'de-dia');
  assert.equal(Cientista.impedimento({ ...ok, agora: tarde, ultimaEm: tarde - 37 * HORA }), null);
  assert.equal(Cientista.impedimento({ ...ok, ultimaEm: NOITE + DAY }), null, 'relógio que voltou não trava para sempre');
});

/* ---------- o que mudou ---------- */

/** 14 dias com 120 minutos cada; nivel(dia) é o uso da memória daquele dia. */
const quinzena = (nivel) => Array.from({ length: 14 }, (_, d) => {
  const m = nivel(d);
  return Array.from({ length: 120 }, (_x, i) => ({ t: NOITE - (14 - d) * DAY + 10 * HORA + i * MIN, mem: m + (i % 3) - 1, cpu: 20, gpu: null, cpuTemp: null }));
}).flat();

test('cientista: a permutação é exata', () => {
  assert.equal(Cientista.permutacao([1, 2, 3], [4, 5, 6]), 2 / 20);
  assert.equal(Cientista.permutacao([5, 5, 5], [5, 5, 5]), 1);
});

test('cientista: mudança de patamar aparece com o antes e o depois; um dia estranho só não basta', () => {
  const [m, ...resto] = Cientista.oQueMudou(quinzena((d) => (d < 7 ? 50 : 62) + (d % 3)), NOITE);
  assert.deepEqual(resto, []);
  assert.equal(m.id, 'memoria');
  assert.ok(Math.abs(m.agora - m.antes - 12) < 1, JSON.stringify(m));
  assert.equal(m.dias, 7);
  assert.deepEqual(Cientista.oQueMudou(quinzena((d) => (d === 13 ? 95 : 50 + (d % 3))), NOITE), [], 'um dia só');
  assert.deepEqual(Cientista.oQueMudou(quinzena((d) => (d < 7 ? 50 : 52) + (d % 2) / 10), NOITE), [], 'pequeno demais para importar');
  assert.deepEqual(Cientista.oQueMudou(quinzena((d) => (d < 7 ? 50 : 62)).filter((r) => r.t > NOITE - 11 * DAY), NOITE), [], 'faltam dias do lado de antes');
});

test('cientista: num PC em que nada mudou, quase nunca diz que mudou', () => {
  const s = sorteio(7);
  let alarmes = 0;
  const NOITES = 400;
  for (let i = 0; i < NOITES; i += 1) if (Cientista.oQueMudou(quinzena(() => 50 + 8 * s.normal()), NOITE).length) alarmes += 1;
  assert.ok(alarmes / NOITES <= 0.02, `${alarmes} de ${NOITES}`);
});

test('cientista: jogar mais nesta semana não vira "o processador esquentou"', () => {
  // Leve a 50 °C e pesado a 80 °C nas duas semanas; o que muda é quanto tempo passa pesado.
  const linhas = Array.from({ length: 14 }, (_, d) => Array.from({ length: 240 }, (_x, i) => {
    const pesado = i < (d < 7 ? 70 : 170);
    return { t: NOITE - (14 - d) * DAY + 8 * HORA + i * MIN, cpu: pesado ? 85 : 10, cpuTemp: (pesado ? 80 : 50) + (d % 3) / 2, mem: 50, gpu: null };
  })).flat();
  assert.deepEqual(Cientista.oQueMudou(linhas, NOITE).filter((m) => m.id.startsWith('calor')), []);
});

test('cientista: o que se repete precisa de três dias diferentes', () => {
  const ev = (dia, kind, culprit) => ({ at: NOITE - dia * DAY, data: { kind, culprit } });
  const eventos = [ev(1, 'travadas', 'chrome.exe'), ev(2, 'travadas', 'chrome.exe'), ev(3, 'travadas', 'chrome.exe'), ev(3, 'travadas', 'chrome.exe'), ev(1, 'disco', null), ev(1, 'disco', null), ev(1, 'disco', null), { at: NOITE, data: null }];
  assert.deepEqual(Cientista.oQueRepete(eventos), [{ sintoma: 'travadas', programa: 'chrome.exe', vezes: 4, dias: 3 }]);
});

/* ---------- receitas ---------- */

const RODADA = (o = {}) => ({ status: 'completed', combination: { knobs: ['minstate=100', 'aspm=0'], verdict: 'melhorou', compositeDelta: 4.2, compositeLow: 1.1, replicates: 5, ...o } });

test('receitas: só a combinação que o laboratório conhece, com o que prova', () => {
  const r = Receitas.daRodada(RODADA());
  assert.equal(r.chave, 'aspm=0+minstate=100', 'a ordem dos ajustes não faz outra receita');
  assert.deepEqual([r.delta, r.baixo, r.pares], [4.2, 1.1, 5]);
  assert.equal(Receitas.daRodada({ ...RODADA(), status: 'cancelled' }), null);
  assert.equal(Receitas.daRodada(RODADA({ knobs: ['minstate=100', 'inventado=1'] })), null);
  assert.equal(Receitas.daRodada(RODADA({ knobs: ['minstate=77'] })), null);
  assert.equal(Receitas.daRodada({ status: 'completed', combination: null }), null);
});

test('receitas: provada com o pior caso acima de zero e cinco comparações; a medição nova manda', () => {
  const em = (at, o) => ({ at, combinacao: Receitas.daRodada(RODADA(o)) });
  assert.equal(Receitas.compilar([em(1)])[0].provada, true);
  for (const o of [{ compositeLow: 0 }, { compositeLow: null }, { replicates: 4 }, { verdict: 'neutro' }]) assert.equal(Receitas.compilar([em(1, o)])[0].provada, false, JSON.stringify(o));
  const gravada = { chave: 'aspm=0+minstate=100', em: 1, vale: true };
  assert.deepEqual(Receitas.novidades(Receitas.compilar([em(1)]), [gravada]), { novas: [], cairam: [] }, 'a mesma medição não conta duas vezes');
  const caiu = Receitas.novidades(Receitas.compilar([em(1), em(2, { verdict: 'piorou', compositeLow: -3 })]), [gravada]);
  assert.deepEqual([caiu.novas.length, caiu.cairam.length], [0, 1]);
});

/* ---------- a síntese ---------- */

test('síntese: linha com número que não está nos dados cai; sozinha, nem vale', () => {
  const m = Cientista.pedidoSintese('Processador a 52 °C num dia comum. Memória em 61%.', ['A memória subiu de 50 para 61.']);
  const r = Cientista.lerSintese(['Aqui está:', '- **A memória** anda em 61% num dia comum.', '- O processador chega a 97 °C.', '- O calor fica em 52 °C, normal.', '- curta'].join('\n'), m);
  assert.deepEqual(r, ['A memória anda em 61% num dia comum.', 'O calor fica em 52 °C, normal.']);
  assert.deepEqual(Cientista.lerSintese('- O calor fica em 52 °C, normal.', m), []);
  assert.deepEqual(Cientista.lerSintese(null, m), []);
});

/* ---------- a noite inteira ---------- */

function pc(pensar) {
  const env = { t: NOITE, ocioso: 7200, pedidos: [], logs: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-noite-'));
  const memo = createMemory({ dir, now: () => env.t });
  abertas.push({ memo, dir });
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => env.t, idleSec: () => env.ocioso, busy: () => false,
    gameInForeground: async () => false, onBattery: () => false, iaConnected: () => true, emit: () => {}, log: (e) => env.logs.push(e),
    pacote: async () => 'Memória em 61% num dia comum. Processador a 52 °C.',
    pensar: async (m, o) => { env.pedidos.push(m[1].content); return pensar(m[1].content, o); }
  });
  const passa = async (vezes, passo = 10 * MIN) => { for (let i = 0; i < vezes; i += 1) { env.t += passo; await cortex.checkRhythm(); await cortex.tick(); await new Promise((r) => { setTimeout(r, 5); }); } };
  return { env, cortex, memory: memo.memory, passa };
}

test('noite: grava a receita e a mudança uma vez, prepara a síntese, e a receita que cai sai da Conversa', async () => {
  const { env, cortex, memory, passa } = pc((p) => (p.includes('Quando a pessoa abrir a conversa') ? '- A memória anda em 61% num dia comum.\n- O processador fica em 52 °C, normal.' : '[NADA]'));
  for (const r of quinzena((d) => (d < 7 ? 50 : 61) + (d % 2))) memory.addMinute({ disk: 40, temp: null, clock: 4, clockRatio: 1, culprit: null, ...r });
  memory.addEvent({ kind: 'lab', at: NOITE - DAY, data: { origem: 'pessoa', combinacao: Receitas.daRodada(RODADA()) } });
  await passa(12);
  const receitas = () => memory.list('receita').map((r) => r.data);
  const tipo = (t) => memory.list('lembranca', { limit: 200 }).filter((r) => r.data.tipo === t);
  assert.deepEqual(receitas().map((r) => [r.chave, r.vale]), [['aspm=0+minstate=100', true]], JSON.stringify(env.logs.slice(0, 3)));
  assert.match(receitas()[0].texto, /4,2%.*1,1%/);
  assert.equal(tipo('consolidado').length, 1);
  assert.match(tipo('consolidado')[0].data.texto, /memória.*50.*61/);
  assert.equal(tipo('contexto').length, 1, 'uma síntese por noite');
  const pronta = cortex.sintesePronta();
  assert.equal(pronta.linhas.length, 2);
  assert.match(Conversa.packText({ sintese: pronta }), /Síntese que você preparou.*\n- A memória anda em 61%/);
  const lembra = () => cortex.lembrar('minstate').map((l) => l.kind);
  assert.ok(lembra().includes('receita'));
  // Na noite seguinte: nada repetido, e a medição nova desmente a receita.
  memory.addEvent({ kind: 'lab', at: env.t, data: { origem: 'pessoa', combinacao: Receitas.daRodada(RODADA({ verdict: 'piorou', compositeDelta: -2, compositeLow: -5 })) } });
  env.t += 22 * HORA;
  await passa(4);
  assert.deepEqual(receitas().map((r) => r.vale), [true, false]);
  assert.equal(tipo('consolidado').length, 1);
  assert.ok(!lembra().includes('receita'), 'a que caiu não volta como fato');
  env.t += 3 * DAY;
  assert.equal(cortex.sintesePronta(), null, 'síntese velha não vai para a Conversa');
});

test('noite: com a pessoa usando o PC, nada roda', async () => {
  const { env, memory, passa } = pc(() => '[NADA]');
  env.ocioso = 20;
  memory.addEvent({ kind: 'lab', at: NOITE - DAY, data: { origem: 'pessoa', combinacao: Receitas.daRodada(RODADA()) } });
  await passa(6);
  assert.equal(memory.list('receita').length, 0);
  assert.equal(memory.getMeta('cortex.cientista') || null, null);
});
