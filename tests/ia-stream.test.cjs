'use strict';
// IA na nuvem, fatia 3: a resposta ao vivo (SSE do OpenRouter) e a retomada no meio da frase quando um modelo cai.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const S = require('../src/ia/stream.js');
const { createIa } = require('../electron/ia.cjs');

test('SSE: linha cortada entre pedaços, comentários de "manter vivo" e [DONE]', () => {
  const ev = [];
  const p = S.createSSEParser((e) => ev.push(e));
  p.feed(': OPENROUTER PROCESSING\n\ndata: {"choices":[{"delta":{"con');
  p.feed('tent":"Olá"}}]}\r\n\r\ndata: nada\n\n');
  p.feed('data: [DONE]\n\ndata: {"depois":1}\n\n');
  assert.deepEqual(ev, [{ json: { choices: [{ delta: { content: 'Olá' } }] } }, { bad: 'nada' }, { done: true }]);
  assert.equal(p.done, true);
  const last = [];
  const q = S.createSSEParser((e) => last.push(e));
  q.feed('data: {"a":1}'); q.end(); // sem a linha em branco no fim
  assert.deepEqual(last, [{ json: { a: 1 } }]);
});

test('raciocínio em <think> vai para o buffer invisível, mesmo com a tag cortada entre pedaços', () => {
  const f = S.createThinkFilter();
  const out = ['<th', 'ink>o usuário quer', ' saber</thi', 'nk>\n\nO disco <b>', ' está cheio. a < b'].map((x) => f.feed(x)).join('') + f.flush();
  assert.equal(out, 'O disco <b> está cheio. a < b');
  assert.equal(f.hidden, 'o usuário quer saber');
  const open = S.createThinkFilter();
  assert.equal(open.feed('<think>nunca fechou') + open.flush(), '');
});

test('só palavras inteiras chegam à tela', () => {
  const g = S.createWordGate();
  const parts = ['Pro', 'cessa', 'dor a 9', '5 °C', '\n\n- item'].map((x) => g.feed(x));
  assert.deepEqual(parts, ['', '', 'Processador a', ' 95', ' °C\n\n-']);
  assert.equal(g.flush(), ' item');
});

test('emenda: tira o que o novo modelo repetiu e acerta o espaço', () => {
  const p = 'O Windows travou porque o disco';
  assert.equal(S.joinResume(p, 'o disco estava cheio.'), ' estava cheio.');
  assert.equal(S.joinResume(p, 'Porque o disco estava cheio.'), ' estava cheio.');
  assert.equal(S.joinResume(p, p + ' estava cheio.'), ' estava cheio.');
  assert.equal(S.joinResume(p, 'disco estava cheio.'), ' estava cheio.');
  assert.equal(S.joinResume(p, 'estava cheio.'), ' estava cheio.');
  assert.equal(S.joinResume(p, ', que estava cheio.'), ', que estava cheio.');
  assert.equal(S.joinResume(p, '\n\n- Outro ponto'), '\n\n- Outro ponto');
  assert.equal(S.joinResume('Ele e', 'e ela.'), ' e ela.', 'palavra curta sozinha pode ser de verdade');
  assert.equal(S.joinResume('O disco', 'discord abriu.'), ' discord abriu.', 'pedaço de palavra não conta como repetição');
  assert.equal(S.joinResume('', 'Tudo'), 'Tudo');
  const msgs = S.resumeMessages([{ role: 'user', content: 'oi' }], 'Olá, tudo');
  assert.deepEqual(msgs.slice(0, 2), [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'Olá, tudo' }]);
  assert.equal(msgs[2].role, 'user'); assert.match(msgs[2].content, /sem repetir/);
});

// ---------- o ia.cjs com um OpenRouter falso que responde em SSE ----------

const NOW = Date.UTC(2026, 11, 8, 18, 0, 0);
const KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef';
const free = (id) => ({ id, name: id, created: NOW / 1000 - 30 * 86400, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' },
  architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools'] });
const MODELS = [free('big/nemotron-120b-a12b:free'), free('mid/llama-70b:free'), free('small/qwen-8b:free')];
const sse = (obj) => `data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`;
const delta = (content, extra = {}) => sse({ choices: [{ index: 0, delta: { content, ...extra }, finish_reason: null }] });
const end = (reason = 'stop') => sse({ choices: [{ index: 0, delta: {}, finish_reason: reason }] }) + sse('[DONE]');

/**
 * chat(model, body) -> { events: [texto SSE…], hang?: true (para de mandar sem fechar), throwAt?: n (a conexão cai) }
 * ou { status, json } para um erro comum antes de começar.
 */
function harness(chat, opts = {}) {
  const files = new Map();
  const fs = { readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const safeStorage = cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') });
  const calls = [];
  const json = (status, body, headers = {}) => ({ ok: status < 300, status, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, json: async () => body, body: null });
  const fetch = async (url, init = {}) => {
    const u = url.replace('https://openrouter.ai/api/v1', '');
    if (u === '/key') return json(200, { data: { is_free_tier: true, usage_monthly: 0 } });
    if (u === '/models') return json(200, { data: MODELS, links: { next: null } });
    const body = JSON.parse(init.body);
    calls.push(body);
    const r = chat(body.model, body);
    if (!r.events) return json(r.status, r.json, r.headers);
    const signal = init.signal;
    const stream = (async function* gen() {
      for (let i = 0; i < r.events.length; i += 1) {
        if (r.throwAt === i) throw new Error('socket hang up');
        // pedaços quebrados no meio, como na rede
        const bytes = Buffer.from(r.events[i]);
        const mid = Math.max(1, Math.floor(bytes.length / 2));
        yield bytes.subarray(0, mid); yield bytes.subarray(mid);
        await new Promise((res) => setImmediate(res));
        if (signal && signal.aborted) throw new Error('aborted');
      }
      if (r.hang) await new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
    }());
    return { ok: true, status: 200, headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'text/event-stream' : null) }, body: stream, json: async () => { throw new Error('é SSE'); } };
  };
  const ia = createIa({ fs, path, dir: '/dados', fetch, safeStorage, now: () => NOW, home: 'C:\\Users\\samuel', user: 'samuel', idleMs: 80, ...opts, log: () => {} });
  return { ia, calls };
}
const words = (text) => text.split(/(?=\s)/);

test('ao vivo: texto chega palavra por palavra; raciocínio e ferramentas ficam invisíveis; avisa que está pensando', async () => {
  const h = harness(() => ({ events: [
    delta('', { reasoning: 'Vou olhar a memória.' }),
    delta('<think>rascunho</think>'),
    ...words('O processador ficou em 95 °C na terça.').map((w) => delta(w)),
    delta('', { tool_calls: [{ id: 'x', function: { name: 'f', arguments: '{}' } }] }),
    end()
  ] }));
  await h.ia.setKey(KEY);
  const seen = []; const steps = [];
  const out = await h.ia.ask([{ role: 'user', content: 'oi' }], { onDelta: (d) => seen.push(d), onStep: (s) => steps.push(s.step) });
  assert.equal(out.text, 'O processador ficou em 95 °C na terça.');
  assert.equal(seen.join(''), out.text);
  assert.ok(seen.length > 3, 'veio tudo de uma vez');
  assert.ok(seen.every((d) => !/rascunho|memória/.test(d)), 'raciocínio apareceu na tela');
  assert.ok(out.thought > 0);
  assert.deepEqual(steps, ['perguntando', 'pensando']);
  assert.equal(h.calls[0].stream, true);
  assert.deepEqual(out.writers, ['big/nemotron-120b-a12b:free']); assert.deepEqual(out.resumed, []);
});

test('caiu no meio (erro dentro do fluxo): o próximo modelo continua da mesma frase, sem repetir e sem meia palavra', async () => {
  const first = 'O disco do sistema está quase cheio e isso deixa o Windows lento porque o arquivo de paginação';
  const h = harness((model, body) => {
    if (model.startsWith('big/')) return { events: [...words(first).map((w) => delta(w)), delta(' cres'), sse({ error: { code: 502, message: 'Provider disconnected' }, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] })] };
    // o segundo recebe o que já foi escrito e repete o fim antes de continuar
    const asst = body.messages[body.messages.length - 2];
    assert.equal(asst.role, 'assistant');
    assert.equal(asst.content, first, 'a parte enviada deveria terminar na última palavra inteira');
    return { events: [...words('arquivo de paginação não tem espaço para crescer. Libere uns 20 GB.').map((w) => delta(w)), end()] };
  });
  await h.ia.setKey(KEY);
  const seen = []; const steps = [];
  const out = await h.ia.ask([{ role: 'user', content: 'Por que está lento?' }], { onDelta: (d) => seen.push(d), onStep: (s) => steps.push(s.step) });
  assert.equal(out.text, `${first} não tem espaço para crescer. Libere uns 20 GB.`);
  assert.equal(seen.join(''), out.text, 'a tela perdeu ou duplicou um pedaço');
  assert.ok(!seen.join('').includes('cres '), 'meia palavra do modelo que caiu apareceu');
  assert.deepEqual(out.writers, ['big/nemotron-120b-a12b:free', 'mid/llama-70b:free']);
  assert.deepEqual(out.resumed, [{ from: 'big/nemotron-120b-a12b:free', to: 'mid/llama-70b:free', at: first.length }]);
  assert.deepEqual(steps, ['perguntando', 'retomando']);
});

test('conexão cortada ou parada sem mandar nada: conta como queda no meio e retoma', async () => {
  for (const broken of [{ throwAt: 4 }, { hang: true }, {}]) {
    const h = harness((model) => (model.startsWith('big/')
      ? { events: words('Tudo certo com a placa de vídeo, mas').map((w) => delta(w)), ...broken }
      : { events: [delta('a memória está no limite.'), end()] }));
    await h.ia.setKey(KEY);
    const out = await h.ia.ask([{ role: 'user', content: 'e a placa?' }]);
    assert.match(out.text, /^Tudo certo com .*a memória está no limite\.$/, JSON.stringify(broken));
    assert.ok(!/ {2}/.test(out.text), out.text);
    assert.equal(out.resumed.length, 1, JSON.stringify(broken));
  }
});

test('todos caem no meio: a parte escrita volta marcada como incompleta (nada some); sem texto nenhum continua erro', async () => {
  const h = harness(() => ({ events: words('Comecei a explicar o problema da rede').map((w) => delta(w)), throwAt: 3 }));
  await h.ia.setKey(KEY);
  const out = await h.ia.ask([{ role: 'user', content: 'rede?' }]);
  assert.equal(out.incomplete, true);
  assert.ok(out.text.startsWith('Comecei a'));
  const none = harness(() => ({ status: 503, json: { error: { code: 503 } } }));
  await none.ia.setKey(KEY);
  await assert.rejects(none.ia.ask([{ role: 'user', content: 'x' }]), /ocupados/);
});

test('parar no meio: erro "cancelado" com o que já tinha chegado; a retomada não sai do PC sem o redator', async () => {
  const controller = new AbortController();
  const h = harness(() => ({ events: words('Olha, o seu usuário samuel tem').map((w) => delta(w)), hang: true }), { idleMs: 5000 });
  await h.ia.setKey(KEY);
  const seen = [];
  const p = h.ia.ask([{ role: 'user', content: 'oi' }], { signal: controller.signal, onDelta: (d) => { seen.push(d); if (seen.join('').includes('usuário')) controller.abort(); } });
  const err = await p.catch((e) => e);
  assert.equal(err.kind, 'cancelado');
  assert.equal(typeof err.partial, 'string');
  assert.equal(err.partial, seen.join('').trim());
  // retomada: a parte escrita vai pelo redator (o nome de usuário some)
  const r = harness((model, body) => (model.startsWith('big/')
    ? { events: words('Achei C:\\Users\\samuel\\AppData cheio e').map((w) => delta(w)), throwAt: 3 }
    : (assert.ok(!/samuel/.test(body.messages.map((m) => m.content).join(' '))), { events: [delta('limpei.'), end()] })));
  await r.ia.setKey(KEY);
  await r.ia.ask([{ role: 'user', content: 'disco?' }]);
});

test('provedor que ignora o stream (JSON comum) continua funcionando', async () => {
  const h = harness(() => ({ status: 200, json: { choices: [{ message: { content: '<think>x</think>Resposta direta.' } }] } }));
  await h.ia.setKey(KEY);
  const seen = [];
  const out = await h.ia.ask([{ role: 'user', content: 'oi' }], { onDelta: (d) => seen.push(d) });
  assert.equal(out.text, 'Resposta direta.');
  assert.equal(seen.join(''), 'Resposta direta.');
});
