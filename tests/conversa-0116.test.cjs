'use strict';
// 0.11.16, chat da IA: pensamento visível (sem voltar para a IA), texto melhor, editar a última pergunta, provedor por
// conversa, fixar, exportar, atalhos das salas e o pacote com a Imunidade e o sismógrafo.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require('../src/ia/conversa.js');
const { createIa } = require('../electron/ia.cjs');
const { createConversa } = require('../electron/conversa.cjs');

const NOW = Date.UTC(2026, 11, 9, 18, 0, 0);
const KEY = `sk-or-v1-${'0123456789abcdef'.repeat(2)}`; // chave falsa montada em partes
const free = (id) => ({ id, name: id, created: NOW / 1000 - 30 * 86400, context_length: 131072, pricing: { prompt: '0', completion: '0', request: '0' },
  architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: ['tools'] });
const MODELS = [free('big/nemotron-120b-a12b:free'), free('mid/llama-70b:free')];
const sse = (obj) => `data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`;
const delta = (content, extra = {}) => sse({ choices: [{ index: 0, delta: { content, ...extra }, finish_reason: null }] });
const end = () => sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + sse('[DONE]');

function harness(chat) {
  const files = new Map();
  const fs = { readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } };
  const safeStorage = cofreFalso({ disponivel: () => true, cifrar: (s) => Buffer.from(`enc:${s}`), decifrar: (b) => String(b).replace(/^enc:/, '') });
  const json = (status, body) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body, body: null });
  const fetch = async (url, init = {}) => {
    const u = url.replace('https://openrouter.ai/api/v1', '');
    if (u === '/key') return json(200, { data: { is_free_tier: true, usage_monthly: 0 } });
    if (u === '/models') return json(200, { data: MODELS, links: { next: null } });
    const r = chat(JSON.parse(init.body).model);
    const stream = (async function* gen() { for (const e of r.events) { yield Buffer.from(e); await new Promise((res) => setImmediate(res)); } }());
    return { ok: true, status: 200, headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'text/event-stream' : null) }, body: stream, json: async () => { throw new Error('é SSE'); } };
  };
  let t = NOW;
  return createIa({ fs, path, dir: '/dados', fetch, safeStorage, now: () => (t += 250), home: 'C:\\Users\\x', user: 'x', idleMs: 80, log: () => {} });
}
const words = (text) => text.split(/(?=\s)/);

test('pensamento visível: o raciocínio (campo reasoning, reasoning_content e <think>) chega em onThought e volta em reasoning, nunca no texto', async () => {
  const ia = harness(() => ({ events: [
    delta('', { reasoning: 'Olho a memória. ' }),
    delta('', { reasoning_content: 'Duas investigações. ' }),
    delta('<think>Sugiro o Laboratório.</think>'),
    ...words('Tenho duas investigações abertas.').map((w) => delta(w)),
    end()
  ] }));
  await ia.setKey(KEY);
  const thought = [];
  const out = await ia.ask([{ role: 'user', content: 'oi' }], { onThought: (s) => thought.push(s) });
  assert.equal(out.text, 'Tenho duas investigações abertas.');
  assert.equal(thought.join(''), 'Olho a memória. Duas investigações. Sugiro o Laboratório.');
  assert.equal(out.reasoning, 'Olho a memória. Duas investigações. Sugiro o Laboratório.');
  assert.ok(out.thinkMs > 0, 'o tempo pensando não foi contado');
  assert.ok(!/memória/.test(out.text));
});

test('sem raciocínio: reasoning vazio e thinkMs 0 (a tela não mostra "Pensou por")', async () => {
  const ia = harness(() => ({ events: [...words('Tudo certo.').map((w) => delta(w)), end()] }));
  await ia.setKey(KEY);
  const out = await ia.ask([{ role: 'user', content: 'oi' }]);
  assert.equal(out.reasoning, '');
  assert.equal(out.thinkMs, 0);
});

function memFs() {
  const files = new Map();
  return {
    files,
    readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files.get(p); },
    writeFile: async (p, v) => { files.set(p, String(v)); },
    rename: async (a, b) => { files.set(b, files.get(a)); files.delete(a); }
  };
}

test('conversa: guarda o pensamento, o custo e os tokens; o pensamento nunca volta no histórico mandado à IA', async () => {
  const asked = [];
  const ia = { ask: async (messages, opts) => { asked.push({ messages, opts }); opts.onThought?.('pensando'); return { text: 'Resposta.', model: 'm/x', via: 'pago', reasoning: 'RACIOCINIO-SECRETO', thinkMs: 4200, costUsd: 0.0012, tokens: { in: 900, out: 120 } }; } };
  const conv = createConversa({ fs: memFs(), path, dir: '/d', ia, context: async () => ({}) });
  const seen = [];
  const first = await conv.send(null, 'Primeira?', { onThought: (s) => seen.push(s) });
  assert.deepEqual(seen, ['pensando']);
  const r = first.reply;
  assert.equal(r.pensamento, 'RACIOCINIO-SECRETO');
  assert.equal(r.pensouMs, 4200);
  assert.equal(r.custoUsd, 0.0012);
  assert.deepEqual(r.tokens, { in: 900, out: 120 });
  await conv.send(first.conv.id, 'Segunda?');
  const sent = JSON.stringify(asked[1].messages);
  assert.ok(sent.includes('Resposta.'));
  assert.ok(!sent.includes('RACIOCINIO-SECRETO'), 'o raciocínio voltou para a IA');
});

test('editar a última pergunta: a antiga e a resposta dela saem; a nova entra no lugar', async () => {
  let n = 0;
  const ia = { ask: async (messages) => { n += 1; return { text: `R${n}`, model: 'm', via: 'gratis', messages }; } };
  const conv = createConversa({ fs: memFs(), path, dir: '/d', ia, context: async () => ({}) });
  const a = await conv.send(null, 'Pergunta 1');
  await conv.send(a.conv.id, 'Pergunta 2 com erro');
  const b = await conv.send(a.conv.id, 'Pergunta 2 certa', { refazer: true });
  assert.deepEqual(b.conv.msgs.map((m) => m.text), ['Pergunta 1', 'R1', 'Pergunta 2 certa', 'R3']);
});

test('fixar, provedor por conversa e exportar em Markdown', async () => {
  const prefs = [];
  const ia = { ask: async (_m, opts) => { prefs.push(opts.prefer); return { text: 'Ok, veja a **Saúde**.', model: 'big/nemotron-120b:free', via: 'gratis' }; } };
  let t = NOW;
  const conv = createConversa({ fs: memFs(), path, dir: '/d', ia, context: async () => ({}), now: () => (t += 1000) });
  // Escolhido antes da primeira pergunta: a conversa nasce com ele.
  await conv.escolher(null, 'groq');
  const a = await conv.send(null, 'Uma');
  assert.equal(a.conv.modelo, 'groq');
  const b = await conv.send(null, 'Outra');
  assert.equal(b.conv.modelo, null);
  assert.deepEqual(prefs, ['groq', null]);
  await conv.escolher(a.conv.id, 'auto');
  assert.equal((await conv.get(a.conv.id)).conv.modelo, null);
  await conv.escolher(a.conv.id, '../../x');
  assert.equal((await conv.get(a.conv.id)).conv.modelo, null, 'provedor inválido entrou');
  // A mais antiga fixada vai para o topo.
  const pinned = await conv.fixar(a.conv.id, true);
  assert.equal(pinned.convs[0].id, a.conv.id);
  assert.equal(pinned.convs[0].fixada, true);
  const unpinned = await conv.fixar(a.conv.id, false);
  assert.equal(unpinned.convs[0].id, b.conv.id);
  const md = await conv.exportar(a.conv.id);
  assert.match(md.markdown, /^# Uma\n/);
  assert.match(md.markdown, /\*\*Você\*\*/);
  assert.match(md.markdown, /\*\*Cortex \(Nemotron 120B\)\*\*/);
  assert.match(md.markdown, /Ok, veja a \*\*Saúde\*\*\./);
  await assert.rejects(conv.exportar('naoexiste'), /vazia/);
});

test('texto melhor: títulos, tabela, código com Copiar, links viram botão e nada da IA vira HTML', () => {
  const html = C.toHtml('## Resumo\n| Peça | Temp |\n|---|---:|\n| CPU | <b>80</b> |\n```powershell\nGet-Process | Sort CPU\n<script>x</script>\n```\nVeja [a doc](https://learn.microsoft.com/a?b=1&c=2) e https://exemplo.com/x.\n[ruim](javascript:alert(1)) e `https://em.codigo`');
  assert.match(html, /<h4>Resumo<\/h4>/);
  assert.match(html, /<table><thead><tr><th>Peça<\/th><th>Temp<\/th><\/tr><\/thead><tbody><tr><td>CPU<\/td><td>&lt;b&gt;80&lt;\/b&gt;<\/td><\/tr><\/tbody><\/table>/);
  assert.match(html, /<div class="cv-code"><div class="cv-code-bar"><span>powershell<\/span><button class="cv-code-copy" type="button" data-cv-code>Copiar<\/button><\/div><pre><code>Get-Process \| Sort CPU\n&lt;script&gt;x&lt;\/script&gt;<\/code><\/pre><\/div>/);
  assert.match(html, /<a class="cv-a" href="#" data-cv-link="https:\/\/learn\.microsoft\.com\/a\?b=1&amp;c=2"[^>]*>a doc<\/a>/);
  assert.match(html, /data-cv-link="https:\/\/exemplo\.com\/x"[^>]*>https:\/\/exemplo\.com\/x<\/a>\./, 'o ponto final entrou no link');
  assert.ok(!/javascript:/.test(html.replace(/\[ruim\]\(javascript:alert\(1\)\)/, '')) && !/href="javascript/.test(html), 'link javascript virou link');
  assert.match(html, /<code>https:\/\/em\.codigo<\/code>/, 'link dentro de código virou link');
  assert.ok(!/<script|<b>/i.test(html), 'tag crua passou sem escapar');
  // Bloco ainda aberto (a resposta chegando) já é código.
  assert.match(C.toHtml('```\nlinha'), /<pre><code>linha<\/code><\/pre>/);
});

test('atalhos das salas: só o nome com maiúscula, na ordem em que aparece, no máximo 3', () => {
  assert.deepEqual(C.placesIn('Abra o Laboratório; a Saúde mostra o SSD. Depois veja os Drivers e o Atlas.').map((p) => p.id), ['laboratorio', 'saude', 'drivers']);
  assert.deepEqual(C.placesIn('a análise do laboratório mostrou saúde boa'), [], 'palavra comum virou atalho');
  assert.deepEqual(C.placesIn('Sessões e Sessões'), [{ kind: 'sala', id: 'sessoes', label: 'Sessões' }]);
});

test('pacote mais rico: a Imunidade e o sismógrafo vão junto; a calibração (placar de acerto) continua', () => {
  const text = C.packText({
    stats: { calibracao: { n: 8, taxa: 0.75, brier: 0.18 } },
    imunidade: { at: NOW, ssd: ['Samsung 980 com 92% de vida'], telasAzuis: 2, avisos: ['2 das 2 telas azuis apontam o mesmo lugar: nvlddmkm.sys.'] },
    sismografo: { temp: { p50: 61.24, p99: 84, n: 900 }, regimes: [{ at: NOW, antes: 60, depois: 66.5, dir: 'sobe' }] }
  });
  assert.match(text, /Calibração do Cortex: acertou 75% de 8/);
  assert.match(text, /Imunidade \(lida em \d\d\/\d\d\): Samsung 980 com 92% de vida; 2 telas azuis nos últimos 30 dias\. Avisos: 2 das 2 telas azuis/);
  assert.match(text, /Sismógrafo da temperatura com carga: metade do tempo até 61,2 °C, 99% até 84 °C \(900 medições\)\. Mudança de patamar em \d\d\/\d\d: de 60 °C para 66,5 °C \(esquentando mais\)\./);
});

test('a tela: pensamento recolhido, Esc para, ↑ edita, links com confirmação e o sismógrafo vai junto', () => {
  const view = require('./helpers/fontes.cjs').comTextos('src/view-conversa.js');
  assert.match(view, /Pensou por \{tempo\}', \{ tempo: whole\(ms\) \}/);
  assert.match(view, /Pensando… <span class="cv-think-time">/);
  assert.match(view, /event\.key === 'ArrowUp' && !input\.value/);
  assert.match(view, /event\.key !== 'Escape' \|\| !(?:ctx\.)?busy/);
  assert.match(view, /Clique de novo para abrir/);
  assert.match(view, /sismografo\?\.\(\)/);
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  // 0.11.18: a conferência do endereço mora na lista fechada (electron/external-whitelist.cjs).
  assert.match(main, /registerIpcHandler\('conversa:open-link'[\s\S]{0,120}abrirExterno\(url, Externos\.REGRAS\.link\)/);
  const { REGRAS, conferir } = require('../electron/external-whitelist.cjs');
  assert.ok(conferir('https://exemplo.com/a', REGRAS.link));
  for (const ruim of ['http://exemplo.com', 'javascript:alert(1)', 'file:///etc/passwd']) assert.ok(!conferir(ruim, REGRAS.link), ruim);
  assert.match(main, /onThought: \(add\) =>/);
});
