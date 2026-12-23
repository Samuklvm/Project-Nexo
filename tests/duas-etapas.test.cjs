'use strict';
/*
 * 0.11.20, fatia 20.3: a IA pensa em texto livre e só depois um segundo pedido passa o texto para o formato. O segundo
 * não pode acrescentar nada, e o formato estrito nunca vai junto com streaming ou ferramentas.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createIa } = require('../electron/ia.cjs');
const E2 = require('../electron/ia/two-stage.cjs');
const { RESPOSTA } = require('../src/cortex/coordenador.js');
const Metodo = require('../electron/forge/test-composer.cjs');

const T0 = Date.UTC(2026, 11, 23, 15);
const KEY = `sk-or-${'v1-0123456789abcdef'.repeat(2)}`;
const GROQ = `gsk_${'AbCd0123'.repeat(5)}`;
const PERGUNTA = [{ role: 'system', content: 's' }, { role: 'user', content: 'o que medir?' }];
const PENSOU = 'A investigação 7 está empatada entre calor e disco. Hipótese da 7: o disco desta máquina perde velocidade depois de esquentar. Medir na 7: medir:bench:disk, porque separa as duas.';
const CERTO = { hipoteses: [{ inv: 7, texto: 'O disco desta máquina perde velocidade depois de esquentar.' }], medir: { inv: 7, acao: 'medir:bench:disk', porque: 'separa as duas' }, encerrar: null };

const modelo = (id, extra = []) => ({ id, name: id, created: T0 / 1000 - 86400 * 30, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['max_tokens', ...extra] });
/** formatar(corpo) -> o que a etapa B responde; sem chave do Groq quando groq = false. */
async function app({ pensar = PENSOU, formatar = () => JSON.stringify(CERTO), groq = true, estruturado = ['structured_outputs'] } = {}) {
  const env = { corpos: [] };
  const files = new Map();
  const fetch = async (url, init = {}) => {
    if (url.startsWith('http://127.0.0.1')) throw new Error('ECONNREFUSED');
    if (url.endsWith('/key')) return Response.json({ data: { is_free_tier: true } });
    if (url.endsWith('/chat/completions')) {
      const corpo = JSON.parse(init.body);
      env.corpos.push({ url, ...corpo });
      const r = corpo.messages[0].content.startsWith('Você passa um texto para JSON') ? formatar(corpo, url) : pensar;
      return typeof r === 'number' ? Response.json({ error: { message: 'erro' } }, { status: r }) : Response.json({ choices: [{ message: { content: r }, finish_reason: 'stop' }] });
    }
    if (url.includes('groq')) return Response.json({ data: [{ id: 'openai/gpt-oss-120b', context_window: 131072 }, { id: 'openai/gpt-oss-20b', context_window: 131072 }] });
    return Response.json({ data: [modelo('mid/llama-70b:free', estruturado)] });
  };
  const disco = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  env.ia = createIa({ fs: disco, path, dir: '/d', fetch, now: () => T0, governo: { respiroMs: 0 }, safeStorage: cofreFalso() });
  await env.ia.setKey(KEY);
  if (groq) await env.ia.setProviderKey('groq', GROQ);
  await env.ia.refreshModels();
  env.corpos.length = 0;
  env.duas = (mais = {}) => env.ia.duasEtapas(PERGUNTA, { freeOnly: true, esquema: RESPOSTA, ...mais });
  return env;
}

test('estrito: todo campo é obrigatório, o opcional aceita null e os limites que o provedor recusa saem', () => {
  const s = E2.estrito({ type: 'object', required: ['a'], properties: { a: { type: 'string', maxLength: 9 }, b: { type: 'string', enum: ['x'] }, c: { type: 'array', maxItems: 2, items: { type: 'integer', minimum: 1 } } } });
  assert.deepEqual(s, { type: 'object', additionalProperties: false, required: ['a', 'b', 'c'], properties: {
    a: { type: 'string' }, b: { type: ['string', 'null'], enum: ['x', null] }, c: { type: ['array', 'null'], items: { type: 'integer' } }
  } });
});

test('fiel: número, link e frase que não estavam no texto são invenção', () => {
  assert.ok(E2.fiel(CERTO, PENSOU));
  assert.equal(E2.fiel({ inv: 8 }, PENSOU), false);
  assert.equal(E2.fiel({ texto: 'A placa de vídeo está com defeito de fábrica.' }, PENSOU), false);
  assert.equal(E2.fiel({ fonte: 'https://exemplo.com/outro' }, 'veja https://exemplo.com/certo'), false);
  assert.ok(E2.fiel({ fonte: 'https://exemplo.com/certo', x: null, y: true }, 'veja https://exemplo.com/certo'));
});

test('Groq: pensa livre, depois formata com strict, sem streaming e sem ferramentas, e sem ver a pergunta', async () => {
  const env = await app();
  const r = await env.duas();
  const [a, b] = env.corpos;
  assert.equal(env.corpos.length, 2);
  assert.equal(a.response_format, undefined, 'enquanto raciocina, nenhum formato');
  assert.ok(new URL(b.url).hostname === 'api.groq.com' && b.model === 'openai/gpt-oss-20b');
  assert.deepEqual([b.stream, b.tools, b.response_format.json_schema.strict], [false, undefined, true]);
  assert.doesNotMatch(JSON.stringify(b.messages), /o que medir/);
  assert.equal(JSON.parse(r.text).medir.acao, 'medir:bench:disk');
  assert.deepEqual([r.rascunho, r.vinculador], [PENSOU, 'openai/gpt-oss-20b']);
  const { pedido } = await env.ia.qualidade.resumo();
  assert.deepEqual([pedido[0].nome, pedido[0].acertos], ['coordenador', 1]);
});

test('OpenRouter: só provedor que cumpre o formato; sem nenhum, um modelo comum responde e o Nexo confere', async () => {
  const env = await app({ groq: false });
  assert.ok((await env.duas()).text);
  assert.deepEqual([env.corpos[1].provider?.require_parameters, env.corpos[1].response_format?.type], [true, 'json_schema']);
  const simples = await app({ groq: false, estruturado: [] });
  assert.ok((await simples.duas()).text);
  assert.equal(simples.corpos[1].response_format, undefined);
});

test('o vinculador que inventa é recusado, e o que falha passa a vez; sem nenhum, volta vazio com o rascunho', async () => {
  const inventa = await app({ formatar: () => JSON.stringify({ ...CERTO, medir: { inv: 9, acao: 'medir:bench:disk' } }) });
  const r = await inventa.duas();
  assert.deepEqual([r.text, r.rascunho], ['', PENSOU]);
  const cai = await app({ formatar: (_c, url) => (new URL(url).hostname === 'api.groq.com' ? 400 : JSON.stringify(CERTO)) });
  assert.equal(JSON.parse((await cai.duas()).text).hipoteses[0].inv, 7);
});

test('já veio no formato: uma chamada só; e o pensamento ao vivo não mostra quem só copia', async () => {
  const env = await app({ pensar: `Pronto: ${JSON.stringify(CERTO)}` });
  const r = await env.duas();
  assert.deepEqual([env.corpos.length, r.vinculador], [1, null]);
});

test('método de teste: o texto livre vira um protocolo, e um passo torto ainda recusa o método inteiro', async () => {
  const PASSOS = [{ op: 'bench', bench: 'disk', rodadas: 5, rotulo: 'A' }, { op: 'esperar', segundos: 60 }, { op: 'bench', bench: 'disk', rodadas: 5, rotulo: 'B' }, { op: 'comparar', a: 'A', b: 'B', espera: 'desce' }];
  const texto = 'Nome: disco depois de descansar. 1) bench disk, rodadas 5, rotulo A. 2) esperar, segundos 60. 3) bench disk, rodadas 5, rotulo B. 4) comparar A com B, espera desce.';
  const projetar = async (passos) => {
    const env = await app({ pensar: texto, formatar: () => JSON.stringify({ nome: 'disco depois de descansar', objetivo: null, sintoma: null, passos }) });
    const pensar = async (m, opcoes) => (await env.ia.duasEtapas(m, { freeOnly: true, ...opcoes })).text;
    return Metodo.createTestComposer({ pensar, benches: ['disk'] }).projetar({ sintoma: 'disco lento' });
  };
  const bom = await projetar(PASSOS);
  assert.ok(bom.ok, JSON.stringify(bom));
  assert.equal(bom.protocolo.passos.length, 4);
  assert.equal((await projetar([...PASSOS, { op: 'apagar', bench: 'disk' }])).ok, false);
});
