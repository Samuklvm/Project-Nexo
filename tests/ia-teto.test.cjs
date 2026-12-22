'use strict';
// 0.11.18, fatia 18.6 (itens 34 a 39 e 44): preços com virada, o que cada modelo recusa, o pré-voo de +30%, o disjuntor
// (reserva, 80%, 100%, tokens do dia), a conta com cache e o simulador. O caminho inteiro passa pelo createIa.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const Precos = require('../src/ia/pricing-catalog.js');
const Cap = require('../src/ia/capacidades.js');
const Sim = require('../src/ia/simulador-custo.js');
const P = require('../src/ia/providers.js');
const Conversa = require('../src/ia/conversa.js');
const { criarTeto } = require('../electron/ia/teto-gasto.cjs');
const { withCatalog } = require('../electron/ia-tools/loop.cjs');
const { createIa } = require('../electron/ia.cjs');

const DEZ = Date.UTC(2026, 11, 22, 12);
const VIRADA = Date.UTC(2027, 0, 1);

test('preços: o gemini-3.8-flash dobra em 01/01/2027, com aviso antes; entrada longa do Haiku custa mais', () => {
  assert.deepEqual(Precos.precoEm('gemini-3.8-flash', VIRADA - 1), { in: 0.75, out: 3.75, lido: 0.075, escrito: 0.9375 });
  assert.equal(Precos.precoEm('gemini-3.8-flash', VIRADA).in, 1.5);
  assert.equal(Precos.precoEm('gemini-3.8-flash', VIRADA).out, 7.5);
  const v = Precos.proximaVirada('gemini-3.8-flash', DEZ);
  assert.deepEqual([v.em, v.antes, v.depois, v.vezes], [VIRADA, { in: 0.75, out: 3.75 }, { in: 1.5, out: 7.5 }, 2]);
  assert.equal(Precos.proximaVirada('gemini-3.8-flash', VIRADA), null, 'já virou');
  assert.equal(Precos.proximaVirada('gemini-3.8-flash', VIRADA - 90 * 86400000), null, 'longe demais para avisar');
  assert.equal(Precos.precoEm('claude-haiku-5-5', DEZ, 100000).in, 0.1);
  assert.equal(Precos.precoEm('claude-haiku-5-5', DEZ, 100001).in, 0.5);
  assert.equal(Precos.precoEm('nao-existe', DEZ), null);
  assert.equal(P.costUsd(P.GOOGLE_PAID, 'gemini-3.8-flash', { inTokens: 1e6, outTokens: 0 }, VIRADA), 1.5, 'a conta usa o preço do dia');
  for (const p of P.PAID) for (const m of p.models) assert.ok(m.in > 0 && m.out > m.in, `${m.id} está no catálogo de preços`);
});

test('tokens: chinês, japonês e coreano contam por letra; os Claude 5 contam 30% a mais; o pré-voo soma 30%', () => {
  assert.equal(Precos.estimarTokens('a'.repeat(400)), 100);
  assert.equal(Precos.estimarTokens('漢'.repeat(100)), 100);
  assert.equal(Precos.estimarTokens('한'.repeat(10) + 'a'.repeat(40)), 20);
  assert.equal(Precos.estimarTokens('a'.repeat(400), 'claude-sonnet-5-5'), 130);
  const v = Precos.preVoo('gpt-6.2-sol', { texto: 'a'.repeat(4000), maxTokens: 500 }, DEZ);
  assert.deepEqual([v.inTokens, v.outTokens], [1300, 500]);
  assert.ok(Math.abs(v.usd - (1300 * 2.5 + 500 * 10) / 1e6) < 1e-12, 'a entrada conta como se fosse toda gravada no cache');
});

test('cache: a parte lida custa menos, a gravada 25% a mais, e sem preço de cache conta cheio', () => {
  assert.equal(Precos.custo('claude-sonnet-5-5', { inTokens: 1e6, lidos: 1e6 }, DEZ), 0.1);
  assert.equal(Precos.custo('claude-sonnet-5-5', { inTokens: 1e6, escritos: 1e6 }, DEZ), 2.5);
  assert.equal(Precos.custo('gemini-3.5-flash', { inTokens: 1e6, lidos: 1e6 }, DEZ), 1.5);
});

test('supportsPrefill e supportsSampling: os Claude novos recusam; os antigos, o Gemini e os abertos aceitam', () => {
  for (const id of ['claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-4-6', 'claude-sonnet-4-6', 'anthropic/claude-opus-4.6', 'claude-opus-5-5', 'claude-sonnet-5', 'claude-mythos-5-1', 'claude-novissimo']) assert.equal(Cap.supportsPrefill(id), false, id);
  for (const id of ['claude-haiku-4-5', 'claude-haiku-4-5-20251001', 'claude-opus-4-20250514', 'claude-opus-4-5', 'anthropic/claude-3.5-sonnet', 'claude-3-5-sonnet-20241022', 'gemini-3.8-flash', 'openai/gpt-oss-120b', 'gpt-6-luna']) assert.equal(Cap.supportsPrefill(id), true, id);
  for (const id of ['claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-4-7', 'claude-sonnet-5', 'gpt-6.2-sol', 'openai/gpt-5-mini', 'o3-mini']) assert.equal(Cap.supportsSampling(id), false, id);
  for (const id of ['claude-opus-4-6', 'claude-sonnet-4-6', 'gpt-4.1', 'openai/gpt-oss-120b', 'gemini-3.8-flash', 'qwen/qwen3-235b']) assert.equal(Cap.supportsSampling(id), true, id);
  const pedido = { model: 'claude-haiku-5-5', temperature: 0.2, top_p: 1, top_k: 5, messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: '{' }] };
  const limpo = Cap.sanear(pedido);
  assert.deepEqual(Object.keys(limpo).sort(), ['messages', 'model']);
  assert.equal(limpo.messages.at(-1).role, 'user');
  assert.equal(pedido.messages.length, 2, 'não mexe no original');
  const aberto = { model: 'openai/gpt-oss-120b', temperature: 0.2, messages: pedido.messages };
  assert.equal(Cap.sanear(aberto), aberto);
});

function bancada(b = {}) {
  const reg = { capUsd: 1, spentUsd: 0, tokensDia: 0, dia: null, avisados: [], ...b };
  const avisos = [];
  const clock = { t: DEZ };
  return { reg, avisos, clock, teto: criarTeto({ byok: () => reg, now: () => clock.t, avisar: (a) => avisos.push(a) }) };
}

test('disjuntor: reserva enquanto responde, concilia com o gasto real, avisa em 80% e barra em 100%, uma vez cada', () => {
  const { reg, avisos, teto } = bancada();
  const a = teto.reservar({ usd: 0.6 });
  assert.ok(a);
  assert.equal(teto.reservar({ usd: 0.6 }), null, 'duas perguntas juntas não passam pela mesma folga');
  assert.deepEqual(avisos.map((x) => x.nivel), ['bloqueado']);
  reg.avisados = []; avisos.length = 0;
  teto.conciliar(a, 0.1, 50);
  assert.equal(reg.spentUsd, 0.1);
  assert.equal(teto.estado().nivel, 'livre');
  const c = teto.reservar({ usd: 0.75 });
  teto.conciliar(c, 0.7);
  assert.equal(teto.estado().nivel, 'alerta');
  assert.deepEqual(avisos, [{ nivel: 'alerta', gasto: 0.8, teto: 1 }]);
  teto.conciliar(teto.reservar({ usd: 0.01 }), 0.01);
  assert.equal(avisos.length, 1, 'um aviso de 80% por mês');
  assert.equal(teto.reservar({ usd: 0.5 }), null);
  assert.equal(teto.reservar({ usd: 0.5 }), null);
  assert.deepEqual(avisos.map((x) => x.nivel), ['alerta', 'bloqueado']);
  assert.equal(teto.estado().nivel, 'bloqueado');
  const solta = bancada();
  solta.teto.soltar(solta.teto.reservar({ usd: 1 }));
  assert.ok(solta.teto.reservar({ usd: 1 }), 'recusada antes de começar: a folga volta');
  assert.equal(bancada({ capUsd: 0 }).teto.reservar({ usd: 0 }), null, 'sem teto, chave paga não roda');
});

test('disjuntor: o teto de tokens do dia barra hoje e volta amanhã', () => {
  const { avisos, clock, teto } = bancada({ capUsd: 100, tokensDia: 1000 });
  teto.conciliar(teto.reservar({ usd: 0.01, inTokens: 500, outTokens: 300 }), 0.01, 800);
  assert.equal(teto.reservar({ usd: 0.01, inTokens: 200, outTokens: 100 }), null);
  assert.deepEqual(avisos.map((x) => x.nivel), ['dia']);
  assert.equal(teto.estado().tokensHoje, 800);
  clock.t += 86400000;
  assert.ok(teto.reservar({ usd: 0.01, inTokens: 200, outTokens: 100 }));
});

test('cache: identidade e ferramentas viram o bloco fixo; o que muda no PC vem depois; os grátis não veem a marca', () => {
  const msgs = withCatalog(Conversa.buildMessages({ pack: 'RAM a 90%', history: [], question: 'oi' }), 'FERRAMENTAS');
  const b = P.anthropicBody('claude-haiku-5-5', msgs, 400);
  assert.equal(b.system.length, 2);
  assert.deepEqual(b.system[0].cache_control, { type: 'ephemeral' });
  assert.ok(b.system[0].text.endsWith('FERRAMENTAS'));
  assert.ok(!b.system[0].text.includes('RAM a 90%') && b.system[1].text.includes('RAM a 90%'));
  const outra = P.anthropicBody('claude-haiku-5-5', withCatalog(Conversa.buildMessages({ pack: 'RAM a 20%', history: [], question: 'e agora?' }), 'FERRAMENTAS'), 400);
  assert.equal(outra.system[0].text, b.system[0].text, 'byte a byte igual entre perguntas');
  assert.equal(typeof P.anthropicBody('claude-haiku-5-5', [{ role: 'system', content: 'curta', fixo: 5 }, { role: 'user', content: 'x' }], 400).system, 'string', 'curta demais para guardar');
});

test('simulador: dois perfis, o cache barateia, e os avisos de virada e de pensamento aparecem', () => {
  const haiku = P.ANTHROPIC.models[0];
  const jog = Sim.simular(haiku, 'jogador', DEZ);
  const ent = Sim.simular(haiku, 'entusiasta', DEZ);
  assert.equal(jog.perguntas, 80);
  assert.ok(jog.usd > 0 && ent.usd > jog.usd && ent.usd < ent.semCache, JSON.stringify({ jog, ent }));
  assert.deepEqual(Sim.simular(P.GOOGLE_PAID.models[0], 'jogador', DEZ).alertas, ['virada', 'pensa']);
  assert.ok(Sim.simular('gemini-3.8-flash', 'entusiasta', VIRADA).usd > Sim.simular('gemini-3.8-flash', 'entusiasta', DEZ).usd);
  assert.equal(Sim.simular('nao-existe', 'jogador', DEZ), null);
});

/** A IA de verdade com Groq fora do ar e OpenAI respondendo o que o teste mandar. */
async function iaCom({ usage, corta = false, segura = null, cap = 1 }) {
  const avisos = [];
  const pagos = [];
  const files = new Map();
  const cab = (tipo) => ({ get: (n) => (n.toLowerCase() === 'content-type' ? tipo : null) });
  const ia = createIa({
    fs: { readFile: async (p) => { if (!files.has(p)) throw new Error('x'); return files.get(p); }, writeFile: async (p, v) => { files.set(p, v); }, rm: async (p) => { files.delete(p); } },
    path, dir: '/d', now: () => DEZ, aoTeto: (a) => avisos.push(a),
    safeStorage: cofreFalso({ disponivel: () => true, cifrar: (x) => Buffer.from(`enc:${x}`), decifrar: (x) => String(x).replace(/^enc:/, '') }),
    fetch: async (url, init = {}) => {
      const { hostname, pathname } = new URL(url);
      if (hostname !== 'api.openai.com') throw new Error('ECONNREFUSED');
      if (pathname.endsWith('/models')) return { ok: true, status: 200, headers: cab('application/json'), json: async () => ({ data: [{ id: 'gpt-6.2-sol' }] }) };
      pagos.push(JSON.parse(init.body));
      if (segura) await segura;
      const evs = [{ choices: [{ delta: { content: 'Resposta paga inteira aqui.' } }] }];
      if (!corta) evs.push({ choices: [{ delta: {}, finish_reason: 'stop' }] }, { choices: [], usage });
      const texto = evs.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + (corta ? '' : 'data: [DONE]\n\n');
      return { ok: true, status: 200, headers: cab('text/event-stream'), body: (async function* () { yield Buffer.from(texto); })(), json: async () => null };
    }
  });
  await ia.setProviderKey('openai', ['sk', 'proj', 'falsa'.repeat(8)].join('-'));
  await ia.setByok({ capUsd: cap });
  return { ia, avisos, pagos };
}
const pergunta = [{ role: 'system', content: 'fixa e o resto', fixo: 4 }, { role: 'user', content: 'oi' }];

test('na IA: o gasto usa os tokens do provedor (com o cache), passa de 80% e a próxima fica sem a chave paga', async () => {
  const { ia, avisos, pagos } = await iaCom({ usage: { prompt_tokens: 100000, completion_tokens: 80000, prompt_tokens_details: { cached_tokens: 100000 } } });
  const out = await ia.ask(pergunta);
  assert.equal(out.costUsd, 0.81); // 100 mil lidos × US$ 0,10/M + 80 mil × US$ 10/M
  assert.deepEqual(pagos[0].messages[0], { role: 'system', content: 'fixa e o resto' }, 'a marca do cache não sai do PC');
  let s = await ia.state();
  assert.deepEqual([s.byok.spentUsd, s.byok.nivel, s.byok.fracao, s.byok.tokensHoje], [0.81, 'alerta', 0.81, 180000]);
  assert.deepEqual(avisos.map((a) => a.nivel), ['alerta']);
  s = await ia.setByok({ capUsd: 0.82 });
  await assert.rejects(ia.ask(pergunta), 'não cabe mais: sem grátis para seguir, a pergunta falha em vez de gastar');
  assert.equal(pagos.length, 1);
  assert.ok(avisos.some((a) => a.nivel === 'bloqueado'));
  const modelo = s.paidKeys.find((k) => k.id === 'googlepago').models[0];
  assert.equal(modelo.virada.vezes, 2);
  assert.ok(modelo.mes.entusiasta.usd > modelo.mes.jogador.usd);
});

test('na IA: resposta cortada no meio também conta, e duas perguntas juntas não furam o teto', async () => {
  const cortada = await iaCom({ corta: true });
  const out = await cortada.ia.ask(pergunta);
  assert.equal(out.incomplete, true);
  assert.ok((await cortada.ia.state()).byok.spentUsd > 0, 'o provedor cobra o que já mandou');

  let abre;
  const segura = new Promise((r) => { abre = r; });
  const { ia, pagos } = await iaCom({ usage: { prompt_tokens: 10, completion_tokens: 5 }, segura, cap: 0.03 }); // só cabe um pior caso
  const uma = ia.ask(pergunta);
  const duas = ia.ask(pergunta);
  await assert.rejects(duas);
  abre();
  assert.equal((await uma).text, 'Resposta paga inteira aqui.');
  assert.equal(pagos.length, 1);
});
