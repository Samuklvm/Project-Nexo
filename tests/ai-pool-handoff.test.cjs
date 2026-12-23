'use strict';
// Testes de passagem de bastão no meio da resposta (0.11.19, item 51): o Gemini no limite (429), o modelo que não dá
// sinal, o que para de escrever, o 5xx e o erro dentro do fluxo (SSE). Em todos, outra IA assume e a pessoa lê uma
// resposta só, sem buraco, sem repetição e sem meio pedido de ferramenta.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createIa } = require('../electron/ia.cjs');
const { parseCalls } = require('../electron/ia-tools/dialetos.cjs');

const T0 = Date.UTC(2026, 11, 22, 15, 0, 0);
// Chaves de mentira, montadas em partes.
const KEYS = { groq: `gsk_${'AbCd0123'.repeat(5)}`, gemini: `AIza${'Sy0123456'.repeat(4).slice(0, 35)}` };
const MODELOS = { groq: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'], gemini: ['models/gemini-2.5-flash', 'models/gemini-2.5-pro'] };
const sse = (obj) => `data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`;
const fala = (content) => sse({ choices: [{ index: 0, delta: { content }, finish_reason: null }] });
const pensa = (reasoning) => sse({ choices: [{ index: 0, delta: { reasoning }, finish_reason: null }] });
const FIM = sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + sse('[DONE]');
const palavras = (t) => t.split(/(?=\s)/).map(fala);
const inteira = (t) => ({ eventos: [...palavras(t), FIM] });
const COTA_GEMINI = { status: 429, json: [{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }] } }] };

/** responder(quem, modelo, corpo, n) -> { status, json } | { eventos, trava? } | { mudo: true } */
async function montar(responder, { modelos = MODELOS, ...opts } = {}) {
  const chamadas = [];
  const ate = (signal) => new Promise((_ok, falhar) => { signal.addEventListener('abort', () => falhar(new Error('aborted')), { once: true }); });
  const fetch = async (url, init = {}) => {
    const quem = url.includes('generativelanguage') ? 'gemini' : 'groq';
    const corpoJson = (status, json) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => json, body: null });
    if (!url.endsWith('/chat/completions')) return corpoJson(200, { data: modelos[quem].map((id) => ({ id, context_window: 131072 })) });
    const body = JSON.parse(init.body);
    chamadas.push({ quem, modelo: body.model, messages: body.messages });
    const r = responder(quem, body.model, body, chamadas.length);
    if (r.mudo) await ate(init.signal);
    if (!r.eventos) return corpoJson(r.status, r.json);
    const fluxo = (async function* gerar() {
      for (const e of r.eventos) { yield Buffer.from(e); await new Promise((ok) => { setImmediate(ok); }); }
      if (r.trava) await ate(init.signal);
    }());
    return { ok: true, status: 200, headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'text/event-stream' : null) }, body: fluxo, json: async () => null };
  };
  const files = new Map();
  const fs = { readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const safeStorage = cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).slice(4) });
  const ia = createIa({ fs, path, dir: '/d', fetch, now: () => T0, safeStorage, timeoutMs: 60, idleMs: 60, ...opts });
  for (const [id, chave] of Object.entries(KEYS)) await ia.setProviderKey(id, chave);
  const visto = [];
  const perguntar = (mais = {}) => ia.ask([{ role: 'user', content: 'Por que meu PC está lento?' }], { prefer: 'gemini', onDelta: (d) => visto.push(d), ...mais });
  return { ia, chamadas, visto, perguntar };
}

test('Gemini no limite (429): outra IA responde, e o modelo no limite não é chamado de novo na pergunta seguinte', async () => {
  const h = await montar((quem) => (quem === 'gemini' ? COTA_GEMINI : inteira('O disco está cheio.')));
  const out = await h.perguntar();
  assert.equal(out.text, 'O disco está cheio.');
  assert.equal(out.via, 'groq');
  assert.ok(h.chamadas.some((c) => c.quem === 'gemini'));
  h.chamadas.length = 0;
  await h.perguntar();
  assert.deepEqual([...new Set(h.chamadas.map((c) => c.quem))], ['groq'], 'gastou pergunta num modelo que já tinha dito que está no limite');
});

test('cota no fim: só com todas as grátis perto do limite, ou na que a pessoa escolheu para a conversa', async () => {
  const h = await montar(() => inteira('Certo.'), { modelos: { ...MODELOS, gemini: MODELOS.gemini.slice(0, 1) } });
  assert.equal(h.ia.cotaBaixa(), false);
  for (let i = 0; i < 16; i += 1) await h.perguntar(); // eslint-disable-line no-await-in-loop -- 16 das 20 do dia
  assert.ok(h.chamadas.every((c) => c.quem === 'gemini'));
  assert.equal(h.ia.cotaBaixa(), false, 'a outra ainda tem folga');
  assert.equal(h.ia.cotaBaixa('gemini'), true);
  assert.equal(h.ia.cotaBaixa('groq'), false);
});

test('5xx antes de começar: troca na hora', async () => {
  const h = await montar((quem) => (quem === 'gemini' ? { status: 503, json: { error: { code: 503, message: 'overloaded' } } } : inteira('Tudo certo.')));
  const out = await h.perguntar();
  assert.equal(out.text, 'Tudo certo.');
  assert.deepEqual(out.resumed, []);
});

test('erro dentro do fluxo (SSE): a outra IA continua da mesma palavra, sem repetir', async () => {
  const comeco = 'O computador ficou lento porque o disco do sistema';
  const h = await montar((quem, _m, body) => {
    if (quem === 'gemini') return { eventos: [...palavras(comeco), fala(' est'), sse({ error: { code: 503, message: 'overloaded' } })] };
    assert.equal(body.messages.at(-2).content, comeco);
    return inteira('o disco do sistema está com 2% livres.');
  });
  const out = await h.perguntar();
  assert.equal(out.text, `${comeco} está com 2% livres.`);
  assert.equal(h.visto.join(''), out.text);
  assert.equal(out.resumed.length, 1);
});

test('parou de escrever no meio: o vigia corta e a outra IA continua', async () => {
  const h = await montar((quem) => (quem === 'gemini' ? { eventos: palavras('A placa de vídeo está bem, mas a memória'), trava: true } : inteira('memória está no limite.')));
  const out = await h.perguntar();
  assert.equal(out.text, 'A placa de vídeo está bem, mas a memória está no limite.');
});

test('ninguém deu sinal a tempo: o primeiro ganha outra chance com calma, em vez de virar erro', async () => {
  let gemini = 0;
  const h = await montar((quem) => {
    if (quem !== 'gemini') return { status: 503, json: { error: { code: 503 } } };
    gemini += 1;
    return gemini <= MODELOS.gemini.length ? { mudo: true } : inteira('Cheguei, demorei para acordar.');
  });
  const out = await h.perguntar();
  assert.equal(out.text, 'Cheguei, demorei para acordar.');
  assert.equal(h.chamadas.at(-1).modelo, h.chamadas[0].modelo, 'a segunda chance é do primeiro que foi tentado');
});

test('no fundo (pensamento em repouso) não há segunda chance: a cota é pouca e ninguém está esperando', async () => {
  const h = await montar(() => ({ mudo: true }));
  await assert.rejects(h.perguntar({ freeOnly: true, prefer: null }), (e) => e.kind === 'ocupado');
  const vezes = new Map();
  for (const c of h.chamadas) vezes.set(c.modelo, (vezes.get(c.modelo) || 0) + 1);
  assert.ok([...vezes.values()].every((n) => n === 1), JSON.stringify([...vezes]));
});

test('caiu no meio de um pedido de ferramenta: o pedaço some, e a outra IA escreve o pedido inteiro, uma vez só', async () => {
  const h = await montar((quem, _m, body) => {
    if (quem === 'gemini') return { eventos: [...palavras('Vou abrir para você.'), fala('\n<nexo-tool name="pc_abrir_app">{"app": "Spo'), sse({ error: { code: 500 } })] };
    assert.equal(body.messages.at(-2).content, 'Vou abrir para você.', 'o próximo modelo recebeu meio pedido');
    return inteira('\n<nexo-tool name="pc_abrir_app">{"app": "Spotify"}</nexo-tool>');
  });
  const out = await h.perguntar();
  assert.deepEqual(parseCalls(out.text), [{ name: 'pc_abrir_app', args: { app: 'Spotify' } }]);
  assert.ok(!h.visto.join('').includes('"Spo\n'));
});

test('caiu no meio de um JSON: o próximo começa o JSON do zero, nunca emenda dois', async () => {
  const h = await montar((quem, _m, body) => {
    if (quem === 'gemini') return { eventos: [fala('{"hipoteses": [{"inv": 1, "texto": "disco'), sse({ error: { code: 500 } })] };
    assert.equal(body.messages.at(-1).content, 'Por que meu PC está lento?');
    return inteira('{"hipoteses": []}');
  });
  const out = await h.perguntar();
  assert.deepEqual(JSON.parse(out.text), { hipoteses: [] });
  assert.deepEqual(out.resumed, []);
});

test('caiu no meio de um bloco de código: continua na linha de baixo, com o recuo certo e um bloco só', async () => {
  const h = await montar((quem, _m, body) => {
    if (quem === 'gemini') return { eventos: [fala('Rode isto:\n```powershell\nGet-Process |\n  Sort-Object CPU |\n  Sel'), sse({ error: { code: 500 } })] };
    assert.match(body.messages.at(-1).content, /bloco de código \(powershell\)/);
    return { eventos: [fala('```powershell\n  Sort-Object CPU |\n'), fala('  Select-Object -Last 5\n```\n'), fala('É só leitura.'), FIM] };
  });
  const out = await h.perguntar();
  assert.equal(out.text, 'Rode isto:\n```powershell\nGet-Process |\n  Sort-Object CPU |\n  Select-Object -Last 5\n```\nÉ só leitura.');
  assert.equal(h.visto.join('').trim(), out.text);
});

test('quem está raciocinando tem mais prazo que quem parou de escrever', async () => {
  const h = await montar((quem) => (quem === 'gemini' ? { eventos: [pensa('hmm, deixa eu ver'), ...palavras('Pensei e achei.'), FIM] } : inteira('não era para chegar aqui')));
  const out = await h.perguntar();
  assert.equal(out.text, 'Pensei e achei.');
  assert.equal(h.chamadas.length, 1);
});
