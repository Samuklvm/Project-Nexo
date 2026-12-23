'use strict';
/*
 * 0.11.19, item 52 e portão da 19.3: cada parte tem o seu teste (rlm, enxame, mcp-host, golden-replay, ia-local); aqui
 * elas trabalham juntas, no app inteiro, com a rede de mentira. Duas promessas que só o conjunto prova: nada que
 * identifique a pessoa sai do PC por caminho nenhum, e a queda Online → Local → Offline nunca vira erro na tela.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createIa } = require('../electron/ia.cjs');
const { createConversa } = require('../electron/conversa.cjs');
const { createExecutor } = require('../electron/ia-tools/executor.cjs');
const { criarSubagente } = require('../electron/ia-tools/subagente.cjs');
const { GB } = require('../electron/ia/local-quando.cjs');
const { RESPOSTA } = require('../src/cortex/descoberta.js');

const T0 = Date.UTC(2026, 11, 23, 15);
const KEY = `sk-or-${'v1-0123456789abcdef'.repeat(2)}`;
const PAGA = `sk-${'Ab12Cd34'.repeat(6)}`;
const LOCAL = 'http://127.0.0.1:8080';
const USUARIO = 'fulanodetal';
const SEGREDOS = { usuario: USUARIO, email: 'pessoa.real@exemplo.com', ip: '203.0.113.77', mac: '9C:5C:8E:12:34:56', chave: `gsk_${'AbCd0123'.repeat(5)}`, vizinho: 'Maria Souza' };
const SUJO = `C:\\Users\\${SEGREDOS.usuario}\\jogos, C:\\Users\\${SEGREDOS.vizinho}\\log.txt, ${SEGREDOS.email}, ${SEGREDOS.ip}, ${SEGREDOS.mac}, ${SEGREDOS.chave}`;
const PNG = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]).toString('base64')}`;

const gratis = (id) => ({ id, name: id, created: T0 / 1000 - 86400 * 30, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' }, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, supported_parameters: ['tools', 'response_format'] });

function app({ responder = () => 'ok' } = {}) {
  const env = { agora: T0, nuvem: true, local: true, saiu: [], logs: [] };
  const files = new Map();
  env.fs = {
    readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files.get(p); },
    writeFile: async (p, v) => { files.set(p, v); }, rename: async (a, b) => { files.set(b, files.get(a)); files.delete(a); }, rm: async (p) => { files.delete(p); }
  };
  const chat = (texto) => Response.json({ choices: [{ message: { content: texto }, finish_reason: 'stop' }] });
  env.fetch = async (url, init = {}) => {
    const daqui = new URL(url).hostname === '127.0.0.1';
    if (!(daqui ? env.local && url.startsWith(LOCAL) : env.nuvem)) throw new TypeError('fetch failed');
    if (init.body) env.saiu.push({ url, corpo: String(init.body) });
    if (url.endsWith('/key')) return Response.json({ data: { is_free_tier: true } });
    if (url.endsWith('/v1/models') && daqui) return Response.json({ data: [{ id: 'qwen3-4b' }] });
    if (url.endsWith('/models')) return Response.json({ data: url.includes('openrouter') ? [gratis('big/nemotron-120b-a12b:free'), gratis('mid/llama-70b:free')] : [] });
    if (/\/(chat\/completions|responses)$/.test(url)) return chat(daqui ? 'Respondi daqui mesmo.' : responder(JSON.parse(init.body), url));
    return Response.json({ error: 'não' }, { status: 404 });
  };
  env.ia = createIa({
    fs: env.fs, path, dir: '/d', fetch: env.fetch, now: () => env.agora, user: USUARIO, home: `C:\\Users\\${USUARIO}`, governo: { respiroMs: 0 },
    estadoPC: () => ({ jogo: false, ociosoS: 3600, bateria: false, livre: 32 * GB }), safeStorage: cofreFalso(), log: (...a) => env.logs.push(a.join(' '))
  });
  return env;
}

test('nada que identifique a pessoa sai do PC: pergunta, ferramenta, enxame, desempate, imagem e leitor de registros', async () => {
  let vez = 0;
  const env = app({ responder: () => { vez += 1; return vez === 1 ? 'Vou olhar.\n<nexo-tool name="ler_registro">{}</nexo-tool>' : '{"achados":[],"resumo":"nada"}'; } });
  await env.ia.setKey(KEY);
  await env.ia.setProviderKey('openai', PAGA);
  await env.ia.setByok({ capUsd: 5, desempate: true });
  const executor = createExecutor({ permission: () => 'observar', tools: [{
    name: 'ler_registro', classe: 'leitura', description: 'lê um registro', anotacoes: { readOnlyHint: true }, params: { properties: {} },
    run: async () => ({ ok: true, resumo: SUJO, dados: { linhas: [SUJO] } })
  }] });
  const conversa = createConversa({ fs: env.fs, path, dir: '/d', ia: env.ia, executor, permission: () => 'observar', context: async () => ({ maquina: { cpu: SUJO } }), now: () => (env.agora += 1000) });
  env.saiu.length = 0;
  const { reply } = await conversa.send(null, `Olha isso: ${SUJO}`, { imagem: PNG });
  assert.equal(reply.role, 'assistant');
  const conversou = env.saiu.length;
  assert.ok(conversou >= 3, `imagem, pergunta e resultado da ferramenta: ${conversou}`);
  const sujas = [{ role: 'system', content: SUJO }, { role: 'user', content: SUJO }];
  await env.ia.ask(sujas, { freeOnly: true, esquema: RESPOSTA });
  await env.ia.enxame(sujas, { n: 3 });
  await env.ia.desempatar(sujas);
  await criarSubagente({ pensar: async (m, { sinal, esquema }) => (await env.ia.ask(m, { signal: sinal, esquema, freeOnly: true })).text }).digerir({ texto: `${SUJO}\n`.repeat(50), pergunta: SUJO });
  assert.ok(env.saiu.length >= conversou + 5);
  assert.ok(env.saiu.some((p) => new URL(p.url).hostname === 'api.openai.com'), 'o desempate pago também passou por aqui');
  for (const { url, corpo } of env.saiu) {
    for (const [nome, valor] of Object.entries(SEGREDOS)) assert.ok(!corpo.toLowerCase().includes(valor.toLowerCase()), `${nome} saiu para ${url}: ${corpo.slice(0, 600)}`);
    assert.ok(!corpo.includes('%llguidance'), 'essa marca derruba um llama.cpp sem suporte');
  }
  assert.ok(!env.logs.join('\n').includes(SEGREDOS.email));
});

test('Online → Local → Offline: cada queda vira resposta na conversa, e a volta também', async () => {
  const env = app({ responder: () => 'Respondi da internet.' });
  await env.ia.setKey(KEY);
  await env.ia.setProviderKey('llamacpp', LOCAL);
  const conversa = createConversa({ fs: env.fs, path, dir: '/d', ia: env.ia, context: async () => ({}), now: () => (env.agora += 1000) });
  let id = null;
  const perguntar = async () => { const r = await conversa.send(id, 'por que o PC ficou lento?'); id = r.conv.id; env.agora += 30 * 60000; return r.reply; };
  assert.equal((await perguntar()).text, 'Respondi da internet.');
  env.nuvem = false;
  const local = await perguntar();
  assert.deepEqual([local.via, local.text], ['llamacpp', 'Respondi daqui mesmo.']);
  env.local = false;
  const offline = await perguntar();
  assert.equal(offline.via, 'offline');
  assert.ok(offline.text.length > 20);
  env.nuvem = true; env.local = true;
  assert.equal((await perguntar()).text, 'Respondi da internet.', 'a internet voltou: a fila volta sozinha');
  const { conv } = await conversa.get(id);
  assert.deepEqual(conv.msgs.map((m) => m.role), Array.from({ length: 4 }, () => ['user', 'assistant']).flat(), 'nenhuma linha de erro');
});
