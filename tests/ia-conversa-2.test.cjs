// Parte 2 de 2 de ia-conversa.test.cjs (dividido pela guarda de tamanho).
'use strict';
// IA na nuvem, fatia 2: a sala Conversa do Cortex. O pacote do que o Cortex sabe (sem o nome do PC, com teto), as
// mensagens (identidade fora do modelo, histórico sem as linhas de erro), o HTML seguro da resposta, o histórico em
// disco, uma pergunta por vez, cancelar, o passo a passo do rodízio de modelos e a costura da tela.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const { fs, path, Page, createConversa, createIa, NOW, KEY, ROOT, read, CTX, memFs } = require('./ia-conversa.comum.cjs');

test('ia.ask conta cada modelo tentado (onStep): o recomendado, depois a troca quando ele está ocupado', async () => {
  const free = (id) => ({ id, name: id, created: NOW / 1000 - 30 * 86400, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools', 'response_format'] });
  const files = new Map();
  const mfs = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const resp = (status, json) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => json });
  const fetch = async (url, init = {}) => {
    const u = url.replace('https://openrouter.ai/api/v1', '');
    if (u === '/key') return resp(200, { data: { is_free_tier: true, free_model_daily_requests: { used: 1, limit: 50, remaining: 49 }, usage_monthly: 0, limit_remaining: null } });
    if (u === '/models') return resp(200, { data: [free('big/nemotron-120b-a12b:free'), free('mid/llama-70b:free')], links: { next: null } });
    const model = JSON.parse(init.body).model;
    return model.startsWith('big/') ? resp(429, { error: { code: 429, message: 'Rate limit exceeded', metadata: { provider_code: 'pool' } } }) : resp(200, { choices: [{ message: { content: 'oi' } }] });
  };
  const safeStorage = cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') });
  const ia = createIa({ fs: mfs, path, dir: '/dados', fetch, safeStorage, now: () => NOW, log: () => {} });
  await ia.setKey(KEY);
  const steps = [];
  const out = await ia.ask([{ role: 'user', content: 'oi' }], { onStep: (s) => steps.push(`${s.step}:${s.model}`) });
  assert.equal(out.text, 'oi');
  assert.deepEqual(steps, ['perguntando:big/nemotron-120b-a12b:free', 'trocando:mid/llama-70b:free']);
  // onStep que quebra não derruba a pergunta.
  assert.equal((await ia.ask([{ role: 'user', content: 'oi' }], { onStep: () => { throw new Error('tela'); } })).text, 'oi');
});

test('a câmara diz o que está acontecendo na Conversa', () => {
  assert.match(Page.agora('conversa', { stats: {}, conversa: { connected: false } }), /conecte a IA na nuvem/);
  assert.match(Page.agora('conversa', { stats: {}, conversa: { connected: true, busy: true, model: 'Nemotron 3' } }), /Pensando .*Nemotron 3/);
  assert.match(Page.agora('conversa', { stats: {}, conversa: null }), /Pergunte o que quiser/);
});

test('costura: aba, painel, scripts na ordem certa, canais no preload e no principal, privacidade honesta', () => {
  const html = read('index.html');
  assert.match(html, /id="cx-part-conversa" data-cx-part="conversa" aria-controls="cx-conversa"/);
  assert.match(html, /id="cx-conversa" role="tabpanel" aria-labelledby="cx-part-conversa">/); // 0.11.17: a sala que abre primeiro
  assert.match(html, /<symbol id="i-chat"/);
  const order = ['src/cortex/page.js', 'src/cortex/sonho.js', 'src/views/cortex/base.js', 'src/ia/conversa.js', 'src/view-conversa.js'].map((s) => html.indexOf(`<script src="${s}">`));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), 'scripts fora de ordem');
  assert.match(html, /a única exceção é a sala Conversa/i);
  assert.match(read('src/view-cortex.js'), /const PARTS = \['conversa', 'investigacoes',/);
  const preload = read('preload.cjs');
  const main = read('main.cjs');
  for (const ch of ['conversa:get', 'conversa:new', 'conversa:send', 'conversa:acao', 'conversa:cancel', 'conversa:delete', 'conversa:rename', 'conversa:preview', 'conversa:rate']) {
    assert.ok(preload.includes(`'${ch}'`), `preload sem ${ch}`);
    assert.ok(main.includes(`registerIpcHandler('${ch}'`), `principal sem ${ch}`);
  }
  assert.match(preload, /onConversaStep: subscribe\('conversa:step'\)/);
  // O pacote do principal não leva o nome do PC.
  const ctx = main.slice(main.indexOf('async function conversaContext'), main.indexOf('createConversa({'));
  assert.ok(ctx.length > 100 && !/hostname/.test(ctx), 'o contexto da conversa usa o nome do PC');
  // A resposta da IA só entra na tela pelo toHtml.
  const view = read('src/view-conversa.js');
  assert.match(view, /toHtml\(m\.text\)/);
  assert.ok(!/\$\{m\.text\}/.test(view), 'texto da IA entrou na tela sem escapar');
  assert.match(read('PRIVACIDADE.md'), /sala \*\*Conversa\*\* do Cortex/);
  assert.match(read('PRIVACY.md'), /\*\*Conversation\*\* room/);
});

test('O Campo do Sonho: sementes fixas, de trás para a frente, maiores perto; arte do Silksong na pasta da câmara', () => {
  const S = require('../src/cortex/sonho.js');
  const a = S.plan(); const b = S.plan();
  assert.deepEqual(a.far.slice(0, 5), b.far.slice(0, 5), 'o campo muda a cada abertura');
  for (const list of [a.far, a.near]) for (let i = 1; i < list.length; i += 1) assert.ok(list[i].y >= list[i - 1].y, 'fora da ordem de profundidade');
  const avg = (l) => l.reduce((n, x) => n + x.k, 0) / l.length;
  assert.ok(avg(a.near) > avg(a.far) * 2, 'perto não ficou maior que longe');
  assert.ok(a.stars.every((s) => s.y <= 640), 'estrela no campo');
  assert.ok(Math.abs(S.wind(1, 100)) <= 1.01);
  // Brilho das flores acesas: algumas só, cada uma no seu momento, apagado metade do ciclo e sem pulo na volta.
  const lit = [...a.far, ...a.near].filter((it) => it.lit !== undefined);
  assert.ok(lit.length >= 10 && lit.length < (a.far.length + a.near.length) * 0.15, `flores acesas: ${lit.length}`);
  assert.ok(new Set(lit.map((it) => it.lit.toFixed(2))).size > lit.length / 2, 'as flores acendem todas juntas');
  assert.equal(S.swell(S.CICLO * 0.75, 0), 0);
  assert.ok(Math.abs(S.swell(S.CICLO * 0.25, 0) - 1) < 1e-9);
  assert.ok(Math.abs(S.swell(0, 0.3) - S.swell(S.CICLO, 0.3)) < 1e-9, 'o ciclo não emenda');
  // Poeira em três profundidades: perto é maior e mais rápida que o meio, que é maior e mais rápido que longe.
  const mean = (l, k) => l.reduce((n, x) => n + x[k], 0) / l.length;
  assert.ok(mean(a.dust.perto, 'r') > mean(a.dust.meio, 'r') && mean(a.dust.meio, 'r') > mean(a.dust.longe, 'r'));
  assert.ok(mean(a.dust.perto, 'vx') > mean(a.dust.meio, 'vx') && mean(a.dust.meio, 'vx') > mean(a.dust.longe, 'vx'));
  assert.ok(Object.values(a.dust).flat().every((p) => p.vx > 0 && p.vy < 0), 'poeira fora do rumo (direita, subindo)');
  const dir = path.join(ROOT, 'assets', 'arte', 'cortex', 'cenario', 'conversa');
  const cena = JSON.parse(fs.readFileSync(path.join(dir, 'cena.json'), 'utf8'));
  assert.deepEqual(cena.camadas.map((l) => l.id), ['ceu', 'fundo', 'meio', 'luzes', 'perto', 'frente']);
  const need = [...Array.from({ length: 6 }, (_, i) => `flor-${i}`), ...Array.from({ length: 8 }, (_, i) => `capim-${i}`), 'rosa-a', 'rosa-b', 'rosa-c', 'rosa-d', 'luz'];
  for (const id of need) assert.ok(fs.existsSync(path.join(dir, `sprite-${id}.webp`)), `falta o sprite ${id}`);
  const recipe = JSON.parse(read('scripts/cenarios/conversa.json'));
  assert.ok(recipe.camadas.filter((l) => l.chao).length >= 3, 'o campo precisa de chão');
});

test('conversa ao vivo (fatia 3): repassa os pedaços; parar no meio guarda o que chegou; troca de modelo fica registrada', async () => {
  const disk = memFs();
  const ia = { ask: async (_m, { signal, onDelta }) => {
    onDelta?.('Primeira parte');
    onDelta?.(' da resposta');
    if (/pare/.test(_m[_m.length - 1].content)) {
      await new Promise((_r, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelado.'), { kind: 'cancelado', partial: 'Primeira parte da resposta' }))));
    }
    if (/metade/.test(_m[_m.length - 1].content)) return { text: 'Primeira parte da resposta', model: 'b:free', via: 'gratis', writers: ['a:free', 'b:free'], resumed: [{}], incomplete: true };
    return { text: 'Primeira parte da resposta.', model: 'b:free', via: 'gratis', writers: ['a:free', 'b:free'], resumed: [{ from: 'a:free', to: 'b:free', at: 14 }] };
  } };
  const conv = createConversa({ fs: disk, path, dir: '/d', ia, context: async () => CTX, log: () => {} });
  const seen = [];
  const ok = await conv.send(null, 'oi', { onDelta: (d) => seen.push(d) });
  assert.deepEqual(seen, ['Primeira parte', ' da resposta']);
  assert.deepEqual(ok.reply.writers, ['a:free', 'b:free']);
  assert.equal(ok.reply.resumed, 1);
  const half = await conv.send(ok.conv.id, 'metade');
  assert.equal(half.reply.incompleta, true);
  const p = conv.send(ok.conv.id, 'pare', { onDelta: () => {} });
  await new Promise((r) => setImmediate(r));
  conv.cancel();
  const stopped = await p;
  assert.equal(stopped.reply.role, 'assistant');
  assert.equal(stopped.reply.parada, true);
  assert.equal(stopped.reply.text, 'Primeira parte da resposta');
  // Sobrevive a fechar e abrir o app.
  const again = createConversa({ fs: disk, path, dir: '/d', ia, context: async () => CTX });
  const msgs = (await again.get(ok.conv.id)).conv.msgs;
  assert.deepEqual(msgs.filter((m) => m.role === 'assistant').map((m) => [Boolean(m.writers), Boolean(m.incompleta), Boolean(m.parada)]), [[true, false, false], [true, true, false], [false, false, true]]);
  const view = read('src/view-conversa.js');
  assert.match(read('preload.cjs'), /onConversaDelta: subscribe\('conversa:delta'\)/);
  assert.match(read('main.cjs'), /send\('conversa:delta'/);
  assert.match(view, /toHtml\((?:ctx\.)?live\)/, 'o texto ao vivo entrou na tela sem escapar');
});
