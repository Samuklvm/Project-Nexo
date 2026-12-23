'use strict';
/*
 * 0.11.19, fatia 19.2c: o enxame de ponta a ponta. No processo principal (electron/ia/enxame.cjs), as perguntas saem ao
 * mesmo tempo para IAs grátis diferentes e nunca para a chave paga; no Cortex (ciclos/enxame.cjs), o resultado do voto
 * vira uma suspeita fraca no mapa e a conta do dia soma cada chamada.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createIa } = require('../electron/ia.cjs');
const Cortex = require('../src/cortex/cortex.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const daOpenAI = (url) => new URL(url).hostname === 'api.openai.com';

const MIN = 60000;
const HORA = 60 * MIN;
const T0 = Date.UTC(2026, 11, 23, 15);
const KEY = `sk-or-${'v1-0123456789abcdef'.repeat(2)}`;
const GROQ = `gsk_${'AbCd0123'.repeat(5)}`;
const PAGA = `sk-${'Ab12Cd34'.repeat(6)}`;
const user = [{ role: 'user', content: 'o que houve?' }];

/* ---------- processo principal ---------- */

const gratis = (id) => ({ id, name: id, created: T0 / 1000 - 86400 * 30, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools'] });
function app({ chat = () => ({ status: 200, texto: 'ok' }) } = {}) {
  const env = { agora: T0, chamadas: [], juntas: 0, maisJuntas: 0 };
  const files = new Map();
  const resp = ({ status = 200, json }) => ({ ok: status < 300, status, json: async () => json, headers: { get: () => null }, body: null });
  const fetch = async (url, init = {}) => {
    if (/\/(chat\/completions|responses|messages)$/.test(url)) {
      const corpo = JSON.parse(init.body);
      env.chamadas.push({ url, modelo: corpo.model });
      env.juntas += 1; env.maisJuntas = Math.max(env.maisJuntas, env.juntas);
      await new Promise((ok, erro) => { const h = setTimeout(ok, 5); init.signal?.addEventListener('abort', () => { clearTimeout(h); erro(Object.assign(new Error('abort'), { name: 'AbortError' })); }); });
      env.juntas -= 1;
      const r = chat(corpo.model, url);
      return resp({ status: r.status, json: r.status === 200 ? { choices: [{ message: { content: r.texto }, finish_reason: 'stop' }] } : { error: { message: 'erro' } } });
    }
    if (url.startsWith('http://127.0.0.1')) throw new Error('ECONNREFUSED');
    if (url.endsWith('/key')) return resp({ json: { data: { is_free_tier: true, free_model_daily_requests: null } } });
    if (url.includes('groq')) return resp({ json: { data: [{ id: 'openai/gpt-oss-120b', context_window: 131072 }, { id: 'qwen/qwen3-32b', context_window: 131072 }] } });
    if (daOpenAI(url)) return resp({ json: { data: [] } });
    return resp({ json: { data: [gratis('big/nemotron-120b-a12b:free'), gratis('mid/llama-70b:free'), gratis('mis/mistral-24b:free')], links: { next: null } } });
  };
  const disco = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  env.ia = createIa({ fs: disco, path, dir: '/d', fetch, now: () => env.agora, safeStorage: cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).slice(4) }) });
  return env;
}
const conectar = async (env) => { await env.ia.state(); await env.ia.setKey(KEY); await env.ia.setProviderKey('groq', GROQ); env.chamadas.length = 0; };

test('enxame: três famílias ao mesmo tempo, uma tentativa cada, e a que falha fica de fora', async () => {
  const env = app({ chat: (m) => (m.includes('qwen') ? { status: 500 } : { status: 200, texto: `de ${m}` }) });
  await conectar(env);
  const r = await env.ia.enxame(user, { n: 5 });
  assert.equal(r.pedidos, 5);
  assert.equal(env.chamadas.length, 5, 'sem repetir a que falhou');
  assert.ok(env.maisJuntas >= 4, `ao mesmo tempo: ${env.maisJuntas}`);
  assert.equal(r.respostas.length, 4);
  assert.equal(new Set(r.respostas.map((x) => x.familia)).size, 4);
  const tres = await env.ia.enxame(user, { n: 2, evitar: ['nemotron', 'llama', 'gpt-oss'] });
  assert.ok(tres.respostas.every((x) => !['nemotron', 'llama', 'gpt-oss'].includes(x.familia)));
});

test('enxame: a chave paga nunca entra, e cancelar corta todas', async () => {
  const env = app();
  await conectar(env);
  await env.ia.setProviderKey('openai', PAGA);
  await env.ia.setByok({ capUsd: 5 });
  env.chamadas.length = 0;
  await env.ia.enxame(user, { n: 5 });
  assert.ok(env.chamadas.length && env.chamadas.every((c) => !daOpenAI(c.url)));
  const controle = new AbortController();
  const p = env.ia.enxame(user, { n: 3, signal: controle.signal });
  controle.abort();
  await assert.rejects(p, (e) => e.kind === 'cancelado');
});

test('desempate: desligado nem pergunta; ligado usa só a paga, e sem teto não gasta', async () => {
  const env = app({ chat: () => ({ status: 200, texto: '>>> 2' }) });
  await conectar(env);
  await env.ia.setProviderKey('openai', PAGA);
  await env.ia.setByok({ capUsd: 5 });
  env.chamadas.length = 0;
  assert.equal((await env.ia.state()).byok.desempate, false);
  assert.equal(await env.ia.desempatar(user), null);
  assert.equal(env.chamadas.length, 0);
  assert.equal((await env.ia.setByok({ desempate: true })).byok.desempate, true);
  assert.equal((await env.ia.desempatar(user)).texto, '>>> 2');
  assert.ok(env.chamadas.length === 1 && daOpenAI(env.chamadas[0].url));
  await env.ia.setByok({ capUsd: 0 });
  assert.equal(await env.ia.desempatar(user), null, 'sem teto a chave paga está desligada');
  assert.equal(env.chamadas.length, 1);
});

/* ---------- Cortex ---------- */

const abertas = [];
test.after(() => { for (const { memo, dir } of abertas) { memo.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } });
/** grupo(texto, opcoes, volta) -> as respostas de cada IA. */
function pc({ grupo, desempatar = null, folga = { ciclos: 1000, viraEm: T0 + HORA } }) {
  const env = { t: T0, grupos: [], desempates: 0, sozinhas: 0, logs: [], eventos: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-enx-'));
  const memo = createMemory({ dir, now: () => env.t });
  abertas.push({ memo, dir });
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => env.t, idleSec: () => 1200, busy: () => false,
    gameInForeground: async () => false, onBattery: () => false, iaConnected: () => true, iaFolga: () => folga, emit: () => {}, log: (e) => env.logs.push(e), viver: (e) => env.eventos.push(e),
    pensar: async () => { env.sozinhas += 1; return '[NADA]'; },
    pensarEmGrupo: async (m, o) => { env.grupos.push({ texto: m.at(-1).content, ...o }); const rs = grupo(m.at(-1).content, o, env.grupos.length); return { respostas: rs.map(([modelo, texto]) => ({ modelo, texto, provedor: 'p', familia: modelo })), pedidos: rs.length }; },
    ...(desempatar ? { desempatar: async (m) => { env.desempates += 1; return desempatar(m.at(-1).content); } } : {})
  });
  const pensa = async () => {
    const antes = env.grupos.length + env.sozinhas;
    env.t += 10 * MIN;
    await cortex.tick();
    for (let i = 0; i < 50 && env.grupos.length + env.sozinhas === antes; i += 1) await new Promise((r) => { setTimeout(r, 1); });
    await new Promise((r) => { setTimeout(r, 10); });
  };
  return { env, cortex, memory: memo.memory, pensa };
}
function semCausa(memory, symptom) {
  const inv = memory.record('investigacao', { data: { symptom, anomaly: { kind: 'lentidao', symptom, at: T0 - HORA, window: { from: T0 - 2 * HORA, to: T0 - HORA } } } });
  memory.record('hipotese', { inv, data: { key: `cpu>${symptom}`, cause: 'cpu', predictions: [] } });
  memory.record('experimento', { inv, data: { action: { type: 'lembrar', target: 'cpu' }, status: 'feito' } });
  memory.record('conclusao', { inv, data: { verdict: { status: 'nao-resolvido', winner: null, refuted: [`cpu>${symptom}`] } } });
  return inv;
}
const codigos = (env) => env.eventos.map((e) => e.codigo).filter(Boolean);

test('Cortex: a pergunta de causa vai a três IAs, a eleita entra fraca no mapa com os votos, e a conta soma as três', async () => {
  const x = pc({ grupo: () => [['a', '- gpu | 80% | a placa pode estar no limite'], ['b', '- gpu | 70% | placa ocupada'], ['c', '- temp | 40% | desligue o Defender']] });
  semCausa(x.memory, 'travadas');
  for (let i = 0; i < 4 && !x.env.grupos.length; i += 1) await x.pensa();
  assert.deepEqual([x.env.grupos.length, x.env.grupos[0].n], [1, 3]);
  const [rel] = x.memory.list('relacao', { limit: 9 });
  assert.equal(rel.data.edge.id, 'gpu>travadas');
  assert.deepEqual(rel.data.edge.votos, [{ m: 'a', p: 0.8 }, { m: 'b', p: 0.7 }]);
  assert.ok(rel.data.edge.weight <= 0.45, 'por mais que concordem, é só uma suspeita');
  assert.equal(x.memory.list('relacao', { limit: 9 }).length, 1);
  const conta = JSON.parse(x.memory.getMeta('cortex.enxame')).modelos;
  assert.deepEqual([conta.a.cortadas, conta.c.cortadas], [0, 1]);
  assert.equal(x.cortex.repouso().hoje - x.env.sozinhas, 3);
  assert.ok(codigos(x.env).includes('ia.hipotese') && codigos(x.env).includes('ia.grupo') && codigos(x.env).includes('ia.cortou'));
  assert.deepEqual(x.env.logs.filter((e) => e.level === 'erro'), []);
});

test('Cortex: nenhuma IA respondeu, a pergunta volta para a fila em vez de contar como respondida', async () => {
  const x = pc({ grupo: (texto, o, volta) => (volta === 1 ? [] : [['a', '- gpu | 80% | placa'], ['b', '- gpu | 70% | placa']]) });
  semCausa(x.memory, 'travadas');
  for (let i = 0; i < 8 && !x.memory.list('relacao', { limit: 9 }).length; i += 1) await x.pensa();
  assert.ok(x.env.grupos.length >= 2);
  assert.equal(x.memory.list('relacao', { limit: 9 }).length, 1);
});

test('Cortex: sem cota sobrando a mesma pergunta vai a uma IA só', async () => {
  const x = pc({ grupo: () => [], folga: { ciclos: 12, viraEm: T0 + HORA } });
  semCausa(x.memory, 'travadas');
  await x.pensa();
  assert.deepEqual([x.env.grupos.length, x.env.sozinhas], [0, 1]);
});

function previsoesErradas(memory) { for (let i = 0; i < 20; i += 1) memory.record('previsao', { data: { p: 0.95, y: 0 } }); }

test('Cortex: errando muito, ele chama um conferente de outra família, e o que ele derruba não entra', async () => {
  const x = pc({ grupo: (texto, o) => (o.evitar ? [['z', '1 | X | nada medido aponta para isso']] : [['a', '- gpu | 80% | placa'], ['b', '- gpu | 70% | placa']]) });
  previsoesErradas(x.memory);
  semCausa(x.memory, 'travadas');
  for (let i = 0; i < 4 && !x.env.grupos.length; i += 1) await x.pensa();
  const [vozes, conferente] = x.env.grupos;
  assert.deepEqual([vozes.n, conferente.n], [5, 1]);
  assert.deepEqual([...conferente.evitar].sort(), ['a', 'b']);
  assert.doesNotMatch(conferente.texto, /80%|70%/, 'quem confere não vê a aposta de ninguém');
  assert.equal(x.memory.list('relacao', { limit: 9 }).length, 0);
  assert.ok(codigos(x.env).includes('ia.conferente'));
});

test('Cortex: a surpresa enorme com as IAs divididas ganha segunda rodada e, se a pessoa ligou, o desempate', async () => {
  const lados = ['O navegador aberto ocupou o processador inteiro.', 'Uma atualização pesada mexeu no disco agora.'];
  const falas = lados.map((l) => `${l} [ev:sensor:1]`);
  const x = pc({
    grupo: (texto, o) => (o.evitar ? [[`lente${o.evitar.length}`, `1 | ${o.evitar.length % 2 ? 'REFUTED' : 'UNABLE_TO_REFUTE'}`]] : [['a', falas[0]], ['b', falas[1]]]),
    desempatar: () => ({ texto: 'Fico com a segunda.\n>>> 2', modelo: 'paga' })
  });
  previsoesErradas(x.memory);
  x.memory.addEvent({ kind: 'surpresa', at: T0, data: { bits: 9, medidas: [{ campo: 'cpu', valor: 95, esperado: 20 }] } });
  for (let i = 0; i < 4 && !x.env.grupos.length; i += 1) await x.pensa();
  assert.deepEqual(x.env.grupos.map((g) => Boolean(g.evitar)), [false, false, true, true, true, true]);
  assert.deepEqual(x.env.grupos.slice(2).map((g) => g.evitar.length), [2, 3, 4, 5], 'cada lente numa família que ainda não falou');
  assert.equal(x.env.desempates, 1);
  const l = x.memory.list('lembranca', { limit: 9 }).find((y) => y.data.tipo === 'achado');
  assert.ok(l && lados.includes(l.data.texto), JSON.stringify(x.env.logs));
  assert.equal(l.data.provas[0].ev, 'ev:sensor:1');
  assert.ok(codigos(x.env).includes('ia.desempate') && codigos(x.env).includes('ia.disputa'), 'duas a duas: fica, e ele conta que houve disputa');
});
