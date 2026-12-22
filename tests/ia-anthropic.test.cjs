'use strict';
// Chave paga da Anthropic (Claude), pedido do Samuel de 09/12/2026: vai pelo SDK oficial (@anthropic-ai/sdk) e não
// pelo formato da OpenAI. O teste usa o SDK de verdade, com um fetch falso que responde como a API de Mensagens
// (fluxo SSE, lista de modelos, 401 e 429): confere o que vai no pedido, o texto que chega, o custo pelo uso que a
// Anthropic informa, o teto do mês e a leitura das falhas.
const test = require('node:test');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../src/ia/providers.js');
const { createIa } = require('../electron/ia.cjs');

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
// Montada em partes: chave de mentira, nada de padrão de chave real no código.
const KEY = 'sk-' + 'ant-' + 'api03-' + 'falsa'.repeat(8);
const GROQ = 'gsk_' + 'ABCDEFGHIJ'.repeat(4);
const ROOT = path.join(__dirname, '..');
const read = (f) => require('./helpers/fontes.cjs').joined(f); // as partes juntas, quando o arquivo foi dividido

const sseOf = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const answer = (text, { input = 100000, output = 20000, stop = 'end_turn', thinking = '' } = {}) => sseOf([
  { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: input, output_tokens: 1 } } },
  ...(thinking ? [
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking } },
    { type: 'content_block_stop', index: 0 }
  ] : []),
  { type: 'content_block_start', index: thinking ? 1 : 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: thinking ? 1 : 0, delta: { type: 'text_delta', text } },
  { type: 'content_block_stop', index: thinking ? 1 : 0 },
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: output } },
  { type: 'message_stop' }
]);

function setup(reply) {
  const calls = [];
  const files = new Map();
  const ia = createIa({
    fs: { readFile: async (p) => { if (!files.has(p)) throw new Error('x'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } },
    path, dir: '/d', now: () => NOW,
    safeStorage: cofreFalso({ disponivel: () => true, cifrar: (x) => Buffer.from(`enc:${x}`), decifrar: (b) => String(b).replace(/^enc:/, '') }),
    fetch: async (url, init = {}) => {
      const u = new URL(String(url));
      const headers = new Headers(init.headers || {});
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ host: u.hostname, path: u.pathname, body, apiKey: headers.get('x-api-key'), auth: headers.get('authorization'), version: headers.get('anthropic-version') });
      if (u.hostname === 'api.groq.com') {
        if (u.pathname.endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-120b', context_window: 131072 }] }), { status: 200, headers: { 'content-type': 'application/json' } });
        return new Response(JSON.stringify({ error: { message: 'down' } }), { status: 503, headers: { 'content-type': 'application/json' } });
      }
      return reply(u, body, headers);
    }
  });
  return { ia, calls, anthropic: () => calls.filter((c) => c.host === 'api.anthropic.com') };
}

const ok = (u) => (u.pathname === '/v1/models'
  ? new Response(JSON.stringify({ data: [{ type: 'model', id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', created_at: '2026-11-01T00:00:00Z' }], has_more: false, first_id: 'claude-haiku-5-5', last_id: 'claude-haiku-5-5' }), { status: 200, headers: { 'content-type': 'application/json' } })
  : null);

test('Anthropic: chave no formato dela, modelos com preço e o pedido no formato da API de Mensagens', () => {
  assert.ok(P.ANTHROPIC.keyRe.test(KEY));
  assert.ok(!P.OPENAI.keyRe.test(KEY), 'a da Anthropic não é da OpenAI');
  assert.ok(!P.ANTHROPIC.keyRe.test('sk-' + 'ant-' + 'oat01-' + 'falsa'.repeat(8)), 'token de OAuth não é chave de API');
  assert.ok(P.PAID.includes(P.ANTHROPIC));
  assert.equal(P.ANTHROPIC.trains, false);
  assert.deepEqual(P.ANTHROPIC.models.map((m) => m.id), ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']);
  assert.equal(P.costUsd(P.ANTHROPIC, 'claude-sonnet-5-5', { inTokens: 1e6, outTokens: 1e5 }), 3);
  // system vira o campo system; mensagens do mesmo lado se juntam; começa pelo usuário.
  const b = P.anthropicBody('claude-haiku-5-5', [{ role: 'system', content: 'Você é o Cortex.' }, { role: 'assistant', content: 'Oi!' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }], 400);
  assert.equal(b.system, 'Você é o Cortex.');
  assert.deepEqual(b.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.equal(b.messages[2].content, 'a\n\nb');
  assert.deepEqual(b.thinking, { type: 'disabled' });
  assert.equal(b.max_tokens, 400);
  // Sonnet: sem pensar (between_tools sem ferramentas); Opus 5.5 sempre pensa: pouco, com folga no limite.
  assert.deepEqual(P.anthropicBody('claude-sonnet-5-5', [{ role: 'user', content: 'x' }], 400).thinking, { type: 'between_tools' });
  const opus = P.anthropicBody('claude-opus-5-5', [{ role: 'user', content: 'x' }], 400);
  assert.deepEqual(opus.output_config, { effort: 'low' });
  assert.equal(opus.thinking.type, 'adaptive');
  assert.equal(opus.max_tokens, 400 + 1536);
  assert.equal(P.anthropicFinish('max_tokens'), 'length');
  assert.equal(P.anthropicFinish('end_turn'), 'stop');
});

test('Anthropic: só depois dos grátis e com teto; texto pelo SDK, custo pelo uso informado, raciocínio fica escondido', async () => {
  const { ia, anthropic } = setup((u) => ok(u) || new Response(answer('Resposta do Claude.', { thinking: 'pensando baixinho' }), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  await ia.setProviderKey('groq', GROQ);
  await ia.setProviderKey('anthropic', KEY);
  const check = anthropic().find((c) => c.path === '/v1/models');
  // Quem monta a autenticação é o SDK (na 1.x, a chave vai como Bearer) e a versão da API vai junto.
  assert.ok([check.apiKey, check.auth].includes(KEY) || check.auth === `Bearer ${KEY}`, 'a chave vai para a Anthropic');
  assert.ok(check.version, 'o SDK manda a versão da API');
  // Sem teto: a chave paga nunca entra.
  await assert.rejects(ia.ask([{ role: 'user', content: 'oi' }]), /Groq/);
  assert.ok(!anthropic().some((c) => c.path === '/v1/messages'));
  await ia.setByok({ capUsd: 1 });
  const out = await ia.ask([{ role: 'system', content: 'Seja breve.' }, { role: 'user', content: 'oi' }]);
  assert.equal(out.text, 'Resposta do Claude.');
  assert.equal(out.via, 'pago');
  assert.equal(out.model, 'claude-haiku-5-5');
  assert.ok(out.thought > 0, 'o raciocínio foi para o buffer invisível');
  assert.ok(!out.text.includes('pensando'));
  const sent = anthropic().find((c) => c.path === '/v1/messages');
  assert.equal(sent.body.model, 'claude-haiku-5-5');
  assert.equal(sent.body.stream, true);
  assert.equal(sent.body.system, 'Seja breve.');
  assert.deepEqual(sent.body.messages, [{ role: 'user', content: 'oi' }]);
  assert.equal(sent.body.stream_options, undefined, 'nada do formato da OpenAI');
  const s = await ia.state();
  assert.equal(s.byok.spentUsd, 0.02); // 100 mil × US$ 0,10/M + 20 mil × US$ 0,50/M
  assert.ok(s.paidKeys.some((k) => k.id === 'anthropic' && k.connected));
  assert.ok(!ia._redact(`chave ${KEY}`).includes('falsa'), 'a chave da Anthropic vazou no redator');
});

test('Anthropic: chave recusada (401) não conecta; limite (429) pausa o provedor e a pessoa vê o motivo', async () => {
  const refused = setup((u) => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } }));
  await assert.rejects(refused.ia.setProviderKey('anthropic', KEY), /não aceitou essa chave/);
  assert.equal((await refused.ia.state()).paidKeys.find((k) => k.id === 'anthropic').connected, false);

  let limited = true;
  const busy = setup((u) => ok(u) || (limited
    ? new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '120' } })
    : new Response(answer('Agora foi.'), { status: 200, headers: { 'content-type': 'text/event-stream' } })));
  await busy.ia.setProviderKey('groq', GROQ);
  await busy.ia.setProviderKey('anthropic', KEY);
  await busy.ia.setByok({ capUsd: 1 });
  await assert.rejects(busy.ia.ask([{ role: 'user', content: 'oi' }]));
  assert.equal(busy.anthropic().filter((c) => c.path === '/v1/messages').length, 1, 'sem novas tentativas do SDK: a fila do Nexo decide');
  limited = false;
  await assert.rejects(busy.ia.ask([{ role: 'user', content: 'de novo' }]), 'pausada por 2 min, a Anthropic nem é chamada');
  assert.equal(busy.anthropic().filter((c) => c.path === '/v1/messages').length, 1);
});

test('Anthropic na tela e no app: card das chaves pagas, link da chave, SDK nas dependências e na privacidade', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.dependencies['@anthropic-ai/sdk'], 'o SDK vai no app (dependência, não de desenvolvimento)');
  const view = require('./helpers/fontes.cjs').comTextos('src/view-ia.js');
  assert.match(view, /anthropic: 'anthropickeys'/);
  assert.match(read('src/views/ia/pagas.js'), /anthropic: 'sk-ant-…'/);
  assert.equal(JSON.parse(read('locales/pt-BR/settings.json'))['settings.ia.openaiGoogleAnthropic'], 'OpenAI, Google e Anthropic');
  assert.match(require('./helpers/fontes.cjs').joined('main.cjs'), /anthropickeys: 'https:\/\/platform\.claude\.com\//);
  assert.match(read('dev/mock-bridge.js'), /id: 'anthropic', name: 'Anthropic \(Claude\)'/);
  assert.match(read('PRIVACIDADE.md'), /api\.anthropic\.com/);
  assert.match(read('PRIVACY.md'), /api\.anthropic\.com/);
  // O pacote só carrega quando alguém usa a chave (abrir o Nexo não fica mais lento).
  const ia = read('electron/ia.cjs');
  assert.ok(!/^const .*require\('@anthropic-ai\/sdk'\)/m.test(ia));
  assert.match(ia, /maxRetries: 0/);
});
