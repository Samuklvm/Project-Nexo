'use strict';
/*
 * 0.11.19, item 54: a lista de modelos é lida uma vez por todos (fluxo da CDN) e o PC só confere. Lista velha, torta ou
 * CDN lenta: o app vai direto ao OpenRouter, como antes, para nunca tratar como grátis um modelo que virou pago.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Catalogo = require('../electron/ia/catalogo.cjs');
const { createCdn } = require('../electron/runtime/cdn.cjs');
const { createIa } = require('../electron/ia.cjs');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');

const HORA = 3600000;
const T0 = Date.UTC(2026, 11, 23, 15);
const KEY = `sk-or-${'v1-0123456789abcdef'.repeat(2)}`;
const API = 'https://openrouter.ai/api/v1';
const modelo = (id, preco = '0') => ({ id, name: id, created: 1, context_length: 131072, description: 'x'.repeat(500), pricing: { prompt: preco, completion: preco, image: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['text'], tokenizer: 'x' }, supported_parameters: ['tools', 'top_p'] });
const muitos = (n) => Array.from({ length: n }, (_v, i) => modelo(`casa/m${String(n - i).padStart(3, '0')}-70b`, '0.000001'));

/* ---------- quem publica ---------- */

const LISTAS = { 'flags.json': '{"v":1,"flags":[]}', 'biblioteca.json': '{"v":1,"itens":[],"revogados":[]}', 'drivers.json': '{"v":1,"ruins":[],"catalogo":[]}' };
/** paginas: caminho -> modelos e próxima página; ausente = 503. */
const internet = (paginas) => async (url) => {
  const nome = Object.keys(LISTAS).find((n) => url === `https://api.exemplo/v1/cdn/${n}`);
  if (nome) return new Response(LISTAS[nome]);
  const p = paginas[url.slice(API.length)];
  return p ? Response.json({ data: p.data, links: { next: p.next || null } }) : new Response('{}', { status: 503 });
};

test('fluxo: junta as páginas, enxuga, põe em ordem e só muda a cada 6 h', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ias-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const { montar } = await import('../scripts/cdn-build.mjs');
  const duas = { '/models': { data: [...muitos(60), modelo('~apelido'), { ...modelo('a/outro'), alias_target: 'x' }], next: `${API}/models?offset=2` }, '/models?offset=2': { data: [modelo('aa/gratis-120b:free')] } };
  const publicar = (nome, extra) => montar({ servidor: 'https://api.exemplo', saida: path.join(pasta, nome), fetchImpl: internet(duas), agora: T0, ...extra });
  const texto = (await publicar('a'))['ai-catalog.json'];
  const doc = JSON.parse(texto);
  assert.ok(Catalogo.formato(doc) && Catalogo.vale(doc, T0));
  assert.deepEqual([doc.openrouter.length, doc.openrouter[0].id, doc.openrouter[1].id, doc.em], [61, 'aa/gratis-120b:free', 'casa/m001-70b', Date.UTC(2026, 11, 23, 12)]);
  assert.deepEqual([doc.openrouter[0].supported_parameters, doc.openrouter[0].description], [['tools'], undefined]);
  assert.equal((await publicar('b', { agora: T0 + 2 * HORA }))['ai-catalog.json'], texto, 'nada mudou: a ETag também não');
  assert.equal(fs.readFileSync(path.join(pasta, 'a', 'ai-catalog.json'), 'utf8'), texto);
});

test('fluxo: OpenRouter fora do ar, pela metade ou curto demais não segura as flags; fica o catálogo de antes', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ias-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const { montar } = await import('../scripts/cdn-build.mjs');
  const antes = JSON.stringify({ v: 1, em: 0, openrouter: [Catalogo.enxuto(modelo('a/b'))] });
  const anterior = path.join(pasta, 'antes');
  fs.mkdirSync(anterior);
  fs.writeFileSync(path.join(anterior, 'ai-catalog.json'), antes);
  const casos = { fora: {}, metade: { '/models': { data: muitos(60), next: '/models?offset=60' } }, curto: { '/models': { data: muitos(3) } } };
  for (const [nome, paginas] of Object.entries(casos)) {
    const opcoes = { servidor: 'https://api.exemplo', saida: path.join(pasta, nome), fetchImpl: internet(paginas), agora: T0 };
    /* eslint-disable no-await-in-loop -- um caso por vez */
    assert.equal((await montar({ ...opcoes, anterior }))['ai-catalog.json'], antes, nome);
    const primeira = await montar({ ...opcoes, anterior: path.join(pasta, 'nao-existe') });
    /* eslint-enable no-await-in-loop */
    assert.deepEqual(Object.keys(primeira), [...Object.keys(LISTAS), 'avisos-windows.json'], `${nome}: sem catálogo nenhum, as outras saem`);
  }
  fs.writeFileSync(path.join(anterior, 'ai-catalog.json'), '{"v":1}');
  assert.equal((await montar({ servidor: 'https://api.exemplo', saida: path.join(pasta, 'torto'), anterior, fetchImpl: internet({}) }))['ai-catalog.json'], undefined);
});

test('próxima página: só dentro da API do OpenRouter', async () => {
  const pedidos = [];
  const ler = (next) => Catalogo.lerOpenRouter(async (caminho) => { pedidos.push(caminho); return pedidos.length === 1 ? { data: [modelo('a/b')], links: { next } } : { data: [] }; });
  await ler('https://mau.exemplo/models');
  assert.deepEqual(pedidos, ['/models']);
  assert.equal((await Catalogo.lerOpenRouter(async () => ({ data: [modelo('a/b')], links: { next: '/models?x' } }), 3)).completo, false, 'nunca acaba: para no teto');
});

/* ---------- quem usa ---------- */

function app(catalogoCdn) {
  const env = { agora: T0, listas: 0, perguntas: [], some: null };
  const files = new Map();
  const disco = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  env.ia = createIa({
    fs: disco, path, dir: '/d', now: () => env.agora, catalogoCdn: () => catalogoCdn(env),
    safeStorage: cofreFalso(),
    fetch: async (url, init = {}) => {
      if (url === `${API}/models`) { env.listas += 1; return Response.json({ data: [modelo('direto/da-fonte-70b:free')] }); }
      if (url === `${API}/key`) return Response.json({ data: { is_free_tier: true } });
      if (url === `${API}/chat/completions`) {
        const { model } = JSON.parse(init.body);
        env.perguntas.push(model);
        return model === env.some ? Response.json({ error: { message: 'model not found' } }, { status: 404 }) : Response.json({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] });
      }
      throw new Error('sem rede');
    }
  });
  return env;
}
const lista = (em, ...ids) => ({ v: 1, em, openrouter: ids.map((id) => Catalogo.enxuto(modelo(id))) });
const recomendado = async (env) => { await env.ia.refreshModels(false); await env.ia.setKey(KEY); return (await env.ia.state()).recommended?.id; };

test('app: com a lista da CDN em dia, não pede a do OpenRouter', async () => {
  const env = app(() => lista(T0 - 5 * HORA, 'cdn/pronta-70b:free'));
  await env.ia.setKey(KEY);
  assert.equal((await env.ia.ask([{ role: 'user', content: 'oi' }])).model, 'cdn/pronta-70b:free');
  assert.equal(env.listas, 0);
});

test('app: lista velha, do futuro, torta, vazia, com erro ou que não veio: vai direto à fonte', async () => {
  const casos = [() => lista(T0 - 13 * HORA, 'cdn/velha:free'), () => lista(T0 + 13 * HORA, 'cdn/futuro:free'), () => ({ v: 1, em: T0, openrouter: [{}] }), () => lista(T0), () => null, () => { throw new Error('x'); }, async () => { throw new Error('x'); }];
  for (const [i, caso] of casos.entries()) {
    const env = app(caso);
    assert.equal(await recomendado(env), 'direto/da-fonte-70b:free', `caso ${i}`); // eslint-disable-line no-await-in-loop -- um por vez
  }
});

test('app: CDN que não responde não segura a pergunta', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = app(() => { setImmediate(() => t.mock.timers.tick(4000)); return new Promise(() => {}); });
  await env.ia.refreshModels(false);
  assert.equal(env.listas, 1);
});

test('app: o modelo sumiu, então a próxima lista vem da fonte e não da CDN, que ainda tem ele', async () => {
  const env = app(() => lista(T0, 'cdn/sumiu-120b:free', 'cdn/fica-70b:free'));
  await env.ia.setKey(KEY);
  env.some = 'cdn/sumiu-120b:free';
  assert.equal((await env.ia.ask([{ role: 'user', content: 'oi' }])).model, 'cdn/fica-70b:free');
  await env.ia.ask([{ role: 'user', content: 'e agora?' }]);
  assert.deepEqual([env.listas, env.perguntas.at(-1)], [1, 'direto/da-fonte-70b:free']);
});

test('CDN do app: aceita o catálogo e guarda; lista fora da forma não entra', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ias-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  let doc = lista(T0, 'a/b:free');
  const cdn = createCdn({ fs, pasta, now: () => T0, fetchImpl: async () => Response.json(doc) });
  assert.deepEqual(await cdn.ler('ai-catalog.json'), JSON.parse(JSON.stringify(doc)));
  doc = { v: 1, em: 'ontem', openrouter: [] };
  assert.equal((await cdn.ler('ai-catalog.json')).openrouter[0].id, 'a/b:free');
});
