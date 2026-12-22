'use strict';
/*
 * 0.11.19, fatia 19.1: o pensamento 24 horas. O ritmo, a agenda de perguntas, o orçamento das IAs grátis e o dia inteiro
 * simulado com o Cortex de verdade, a memória de verdade e a fila de IAs de verdade (só a rede é falsa).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createIa } = require('../electron/ia.cjs');
const { LIMITES, criarOrcamentoFundo, viraEm } = require('../electron/ia/orcamento-fundo.cjs');
const Agenda = require('../src/cortex/agenda.cjs');
const Ritmo = require('../src/cortex/pensamento24h.cjs');
const { curiosidades } = require('../src/cortex/curiosidades.cjs');
const Cortex = require('../src/cortex/cortex.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const MIN = 60000;
const HORA = 60 * MIN;
const T0 = Date.UTC(2026, 11, 23); // meia-noite UTC: a cota do dia acabou de renovar
const pausa = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const abertas = [];
test.after(() => { for (const { memo, dir } of abertas) { memo.memory.close(); fs.rmSync(dir, { recursive: true, force: true }); } });

/* ---------- o ritmo ---------- */

test('ritmo: 10 min parado, 20 min em uso, e o que impede', () => {
  const base = { iaConectada: true, idleSec: 900, jogo: false, bateria: false, testando: false, feitosHoje: 0, ultimoEm: T0 - 10 * MIN, agora: T0 };
  const motivo = (mais) => Ritmo.podePensar({ ...base, ...mais }).motivo;
  assert.equal(motivo({}), null);
  assert.equal(motivo({ idleSec: 5 }), 'intervalo', 'em uso, 10 min é cedo');
  assert.equal(motivo({ idleSec: 5, ultimoEm: T0 - 20 * MIN }), null);
  assert.equal(motivo({ jogo: true }), 'jogo');
  assert.equal(motivo({ jogo: null }), 'jogo', 'não dá para saber = pode ser jogo');
  assert.equal(motivo({ testando: true }), 'testando');
  assert.equal(motivo({ pausado: true }), 'pausado');
  assert.equal(motivo({ iaConectada: false }), 'sem-ia');
  assert.equal(motivo({ idleSec: null }), 'sem-leitura');
  assert.equal(motivo({ tempC: 80 }), 'quente');
  assert.equal(motivo({ feitosHoje: 144 }), 'limite-do-dia');
  assert.equal(motivo({ bateria: true, nivelBateria: 24, ultimoEm: 0 }), 'bateria');
  assert.equal(motivo({ bateria: true, ultimoEm: 0 }), 'bateria', 'sem saber a carga, não gasta');
  assert.equal(motivo({ bateria: true, nivelBateria: 60 }), 'intervalo');
  assert.equal(motivo({ bateria: true, nivelBateria: 60, ultimoEm: T0 - 30 * MIN }), null, 'na bateria, três vezes mais espaçado');
  assert.equal(motivo({ urgente: true, ultimoEm: T0 - 2 * MIN }), null, 'depois de um jogo não espera os 10 min');
  assert.equal(motivo({ ultimoEm: T0 + HORA }), null, 'relógio que voltou não trava');
});

test('ritmo: a cota que sobra é espalhada até renovar, e acabou é acabou', () => {
  const e = { idleSec: 900, agora: T0, ultimoEm: T0 - 20 * MIN, iaConectada: true, jogo: false };
  assert.equal(Ritmo.intervalo({ ...e, folga: { ciclos: 20, viraEm: T0 + 10 * HORA } }), 30 * MIN);
  assert.equal(Ritmo.intervalo({ ...e, folga: { ciclos: 1, viraEm: T0 + 23 * HORA } }), 3 * HORA, 'estica até 3 h');
  assert.equal(Ritmo.intervalo({ ...e, folga: { ciclos: 500, viraEm: T0 + HORA } }), 10 * MIN);
  assert.deepEqual(Ritmo.podePensar({ ...e, folga: { ciclos: 0, viraEm: T0 + HORA } }), { pode: false, motivo: 'cota', em: T0 + HORA });
});

/* ---------- a agenda ---------- */

test('agenda: a mais importante com algo novo; a mesma pergunta com os mesmos números não volta', () => {
  const cur = { chave: 'curiosidade:jogos', tipo: 'curiosidade', marca: 'a' };
  const jogo = { chave: 'pos-jogo:9', tipo: 'pos-jogo', marca: '9' };
  assert.equal(Agenda.escolher([cur, jogo], {}, T0), jogo);
  let h = Agenda.anotar({}, jogo, T0);
  assert.equal(Agenda.escolher([cur, jogo], h, T0), cur, 'a sessão já pensada não volta');
  h = Agenda.anotar(h, cur, T0);
  assert.equal(Agenda.escolher([cur], h, T0 + 48 * HORA), null, 'sem dado novo');
  assert.equal(Agenda.escolher([{ ...cur, marca: 'b' }], h, T0 + HORA), null, 'dado novo, mas ainda no descanso');
  assert.equal(Agenda.escolher([{ ...cur, marca: 'b' }], h, T0 + 4 * HORA).marca, 'b');
});

test('agenda: quem espera há muito tempo passa na frente', () => {
  const inv = { chave: 'investigacao:1', tipo: 'investigacao', marca: 'x' };
  const cur = { chave: 'curiosidade:jogos', tipo: 'curiosidade', marca: 'y' };
  const h = { 'investigacao:1': { em: T0 - 3 * HORA, marca: '0' }, 'curiosidade:jogos': { em: T0 - 45 * HORA, marca: '0' } };
  assert.equal(Agenda.escolher([inv, cur], h, T0), cur);
});

test('achado: número que não estava nos dados derruba a resposta; [NADA] não guarda nada', () => {
  const m = Agenda.pedidoAchado('Está quente?', ['média 61,4 °C, máximo 78 °C']);
  assert.equal(Agenda.lerAchado('A média foi 61 °C e o pico, 78 °C.', m).texto, 'A média foi 61 °C e o pico, 78 °C.');
  assert.deepEqual(Agenda.lerAchado('O pico foi de 92 °C ontem à noite.', m), { motivo: 'numero' });
  assert.deepEqual(Agenda.lerAchado('[NADA]', m), { motivo: 'nada' });
  assert.deepEqual(Agenda.lerAchado('', m), { motivo: 'vazia' });
});

test('curiosidades: só viram pergunta com dado bastante, e a marca ignora o que muda a cada minuto', () => {
  assert.deepEqual(curiosidades({ agora: T0, minutos: [], sessoes: [], conclusoes: [], relacoes: [] }), []);
  const minutos = Array.from({ length: 14 * 1440 }, (_, i) => ({ t: T0 - i * MIN, cpu: 20, mem: 50 + (i < 7 * 1440 ? 8 : 0), cpuTemp: 55, clockRatio: 1, culprit: null }));
  const dados = { agora: T0, minutos, sessoes: [], conclusoes: [], relacoes: [] };
  const mem = curiosidades(dados).find((c) => c.id === 'memoriaNaSemana');
  assert.match(mem.dados[0], /últimos 7 dias: média 58/);
  assert.match(mem.dados[1], /7 dias anteriores: média 50/);
  const depois = curiosidades({ ...dados, minutos: minutos.slice(3) }).find((c) => c.id === 'memoriaNaSemana');
  assert.notDeepEqual(depois.dados, mem.dados);
  assert.equal(depois.marca, mem.marca);
});

/* ---------- o orçamento ---------- */

test('orçamento: a metade de cada limite é da pessoa, por minuto e por dia, em pedidos e em tokens', () => {
  const env = { t: T0 };
  const o = criarOrcamentoFundo({ now: () => env.t });
  assert.equal(o.pode('groq', 'a', 2000), true);
  assert.equal(o.pode('groq', 'a', 4001), false, 'não cabe na metade dos 8 mil tokens por minuto');
  for (let i = 0; i < 5; i += 1) o.registrar('groq', 'a', 100);
  assert.equal(o.pode('groq', 'a', 100), false, '5 no último minuto');
  assert.equal(o.pode('groq', 'b', 100), true, 'no Groq cada modelo tem o seu limite');
  env.t += MIN;
  assert.equal(o.pode('groq', 'a', 100), true);
  for (let i = 0; i < 44; i += 1) { env.t += MIN; o.registrar('groq', 'a', 1000); }
  env.t += MIN;
  assert.equal(o.sobra('groq', 'a'), 1);
  o.registrar('groq', 'a', 1000);
  env.t += MIN;
  assert.equal(o.pode('groq', 'a', 100), false, '50 no dia: o resto é da pessoa');
  env.t = T0 + 24 * HORA;
  assert.equal(o.pode('groq', 'a', 100), true, 'virou o dia');
});

test('orçamento: o que o provedor informa vale mais; a conta do dia sobrevive a fechar o app', () => {
  const env = { t: T0 + HORA };
  const o = criarOrcamentoFundo({ now: () => env.t });
  o.informar('openrouter', '', { rpd: 1000, usados: 30 });
  assert.equal(o.sobra('openrouter', 'qualquer'), 470);
  assert.deepEqual(o.folga([{ provedor: 'openrouter', modelo: 'a' }, { provedor: 'openrouter', modelo: 'b' }]), { ciclos: 470, viraEm: T0 + 24 * HORA }, 'a conta é uma só');
  o.registrar('gemini', 'flash', 500);
  const volta = criarOrcamentoFundo({ now: () => env.t, estado: JSON.parse(JSON.stringify(o.snapshot())) });
  assert.equal(volta.usado('gemini', 'flash'), 1 / 20);
  assert.equal(viraEm('gemini', T0 + HORA), T0 + 8 * HORA, 'o dia do Google vira à meia-noite do Pacífico');
  assert.deepEqual(volta.rodizio([{ provedor: 'gemini', modelo: 'flash' }, { provedor: 'groq', modelo: 'a' }]).map((x) => x.provedor), ['groq', 'gemini']);
});

/* ---------- um dia inteiro ---------- */

const gratis = (id) => ({ id, name: id, created: T0 / 1000 - 86400 * 30, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools'] });
const GROQ = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile'];

/** A fila de IAs de verdade com OpenRouter e Groq conectados. Cada pergunta que sai fica em env.pedidos. */
async function iaDeMentira(env) {
  const json = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo, headers: { get: () => null }, body: null });
  const fetch = async (url, init = {}) => {
    if (url.endsWith('/chat/completions')) {
      const corpo = JSON.parse(init.body);
      env.pedidos.push({ t: env.t, modelo: corpo.model, provedor: url.includes('groq') ? 'groq' : 'openrouter', tokens: init.body.length / 4 + 60, jogo: env.jogo });
      if (env.segurar) await new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(new Error('abortado')), { once: true }); });
      return json(200, { choices: [{ message: { content: 'Os números ficaram no patamar de sempre, sem nada fora do lugar.' }, finish_reason: 'stop' }] });
    }
    if (url.endsWith('/key')) return json(200, { data: { is_free_tier: true } });
    if (url.includes('groq')) return json(200, { data: GROQ.map((id) => ({ id, context_window: 131072 })) });
    return json(200, { data: [gratis('big/nemotron-120b-a12b:free'), gratis('mid/llama-70b:free')], links: { next: null } });
  };
  const files = new Map();
  const disco = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const ia = createIa({ fs: disco, path, dir: '/d', fetch, now: () => env.t, safeStorage: cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(s), decifrar: String }) });
  await ia.setKey(`sk-or-${'v1-0123456789abcdef'.repeat(2)}`);
  await ia.setGroqKey(`gsk_${'AbCd0123'.repeat(5)}`);
  return ia;
}
async function pcDeMentira(mais = {}) {
  const env = { t: T0, idle: 0, jogo: false, bateria: false, pedidos: [], logs: [], segurar: false, controle: null };
  const ia = await iaDeMentira(env);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-24h-'));
  const memo = createMemory({ dir, now: () => env.t });
  abertas.push({ memo, dir });
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => env.t, idleSec: () => env.idle, busy: () => false,
    gameInForeground: async () => env.jogo, onBattery: () => env.bateria, iaConnected: () => ia.connectedNow(), iaFolga: () => ia.folga(),
    pensar: async (mensagens) => { env.controle = new AbortController(); return (await ia.ask(mensagens, { freeOnly: true, maxTokens: 500, origem: 'cortex', signal: env.controle.signal })).text; },
    cancelarPensar: () => env.controle?.abort(), vigiaMs: 5, emit: () => {}, log: (e) => env.logs.push(e), ...mais
  });
  const minuto = (extra = {}) => { const h = (env.t / HORA) % 24; cortex.observeMinute({ t: env.t, cpu: 15 + h, mem: 45 + (h * 7) % 30, gpu: h, disk: 40, cpuTemp: 50 + (h * 5) % 20, temp: 55, clock: 4, clockRatio: 1, culprit: null, ...extra }); };
  const assentar = async (feito) => { for (let i = 0; i < 200 && !feito(); i += 1) await pausa(1); };
  return { env, ia, cortex, memory: memo.memory, minuto, assentar };
}

test('um dia inteiro: respeita o limite de cada modelo, reveza entre 3 ou mais e não pensa durante o jogo', async () => {
  const { env, cortex, memory, minuto } = await pcDeMentira();
  for (let i = 15 * 24 * 60; i > 0; i -= 5) memory.addMinute({ t: T0 - i * MIN, cpu: 20, mem: 50, gpu: 10, disk: 40, cpuTemp: 55, temp: 55, clock: 4, clockRatio: 1, culprit: null });
  const jogando = (m) => m >= 20 * 60 && m < 22 * 60; // das 20h às 22h
  const usando = (m) => m >= 9 * 60 && m < 20 * 60;
  for (let m = 0; m < 24 * 60; m += 1) {
    env.t = T0 + m * MIN;
    env.jogo = jogando(m);
    env.idle = usando(m) || env.jogo ? 5 : 1200;
    if (m === 22 * 60) cortex.observeSession({ id: 's1', summary: { game: 'Jogo Teste', findings: [], meta: { startedAt: T0 + 20 * HORA, endedAt: env.t } } });
    minuto();
    await cortex.tick();
    for (let i = 0; i < 4; i += 1) await pausa(); // o pensamento corre por fora do tique
  }
  const p = env.pedidos;
  assert.equal(p.filter((x) => x.jogo).length, 0, 'nenhum pensamento durante o jogo');
  assert.ok(p.length >= 50 && p.length <= 144, `${p.length} pensamentos no dia`);
  assert.ok(p.some((x) => x.t >= T0 + 22 * HORA && x.t <= T0 + 22 * HORA + 3 * MIN), 'pensa logo depois do jogo');
  const porChave = Map.groupBy(p, (x) => (x.provedor === 'groq' ? `groq|${x.modelo}` : 'openrouter'));
  assert.ok(new Set(p.map((x) => x.modelo)).size >= 3, [...porChave.keys()].join(', '));
  for (const [chave, xs] of porChave) {
    const l = LIMITES[chave.split('|')[0]];
    assert.ok(xs.length <= l.rpd / 2, `${chave}: ${xs.length} pedidos no dia`);
    if (l.tpd) assert.ok(xs.reduce((s, x) => s + x.tokens, 0) <= l.tpd / 2, `${chave}: tokens do dia`);
    for (const x of xs) {
      const janela = xs.filter((y) => y.t > x.t - MIN && y.t <= x.t);
      assert.ok(janela.length <= l.rpm / 2, `${chave}: pedidos por minuto`);
      if (l.tpm) assert.ok(janela.reduce((s, y) => s + y.tokens, 0) <= l.tpm / 2, `${chave}: tokens por minuto`);
    }
  }
  assert.deepEqual(env.logs.filter((e) => e.level === 'erro'), []);
});

for (const [nome, cortar] of [
  ['abrir um jogo', (x) => { x.env.jogo = true; }],
  ['a bateria chegar a 24%', (x) => { x.env.bateria = true; x.minuto({ bateria: 24 }); }],
  ['o processador esquentar', (x) => { x.minuto({ cpuTemp: 88 }); }],
  ['a pessoa pausar', (x) => { x.cortex.setSettings({ pausa: true }); }]
]) {
  test(`no meio de um pensamento, ${nome} corta a pergunta na hora`, async () => {
    const x = await pcDeMentira();
    Object.assign(x.env, { idle: 1200, segurar: true });
    await x.cortex.tick();
    await x.assentar(() => x.env.pedidos.length > 0);
    assert.equal(x.env.controle.signal.aborted, false);
    cortar(x);
    await x.assentar(() => x.env.controle.signal.aborted);
    assert.equal(x.env.controle.signal.aborted, true);
    await pausa(10);
    assert.equal(x.env.pedidos.length, 1, 'cortado, não tenta outro modelo');
    assert.equal(x.memory.list('lembranca', { limit: 5 }).length, 0);
    assert.deepEqual(x.env.logs.filter((e) => /pensamento/.test(JSON.stringify(e))), [], 'cortar de propósito não é erro');
  });
}
