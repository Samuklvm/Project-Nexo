'use strict';
// IA na nuvem, fatia 2: a sala Conversa do Cortex. O pacote do que o Cortex sabe (sem o nome do PC, com teto), as
// mensagens (identidade fora do modelo, histórico sem as linhas de erro), o HTML seguro da resposta, o histórico em
// disco, uma pergunta por vez, cancelar, o passo a passo do rodízio de modelos e a costura da tela.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/ia/conversa.js');
const Page = require('../src/cortex/page.js');
const { createConversa } = require('../electron/conversa.cjs');
const { createIa } = require('../electron/ia.cjs');
const I18n = require('../src/i18n.js');
const { joined } = require('./helpers/fontes.cjs');

const NOW = Date.UTC(2026, 11, 4, 18, 0, 0);
const KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef';
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const CTX = {
  pc: { os: 'Windows_NT 10.0.26100', cpu: 'AMD Ryzen 7 5800X3D', threads: 16, ramGb: 31.9, cpuUse: 12.4, memUse: 48, tempMax: 61.2 },
  hostname: 'PC-DO-SAMUEL',
  stats: { desde: NOW - 30 * 86400000, provadas: 1, abertas: 1, aguardando: 0, concluidas: 2, permission: 'pedir' },
  investigacoes: [
    { at: NOW - 86400000, sintoma: 'Processador ocupado', status: 'concluida', veredito: 'apoiada', vencedor: 'o ajuste Plano de energia', pensamento: 'Testei com o PC parado e a diferença apareceu.' },
    { at: NOW - 3600000, sintoma: 'Memória em uso', status: 'aberta', pensamento: 'Espero repetir.' },
    { at: NOW - 7200000, sintoma: 'Espaço usado no disco', status: 'concluida', veredito: 'correlacionada', vencedor: 'Programa pesado' }
  ],
  culpados: [{ name: 'chrome.exe', events: 4, minutes: 22 }],
  propostas: [{ title: 'Plano de energia de alto desempenho', status: 'provada' }, { title: 'Tirar 3 programas do início', status: 'proposta' }],
  analise: { at: NOW - 2 * 86400000, sinais: ['Driver antigo'] },
  aprendizado: { days: 28, episodes: 6 }
};

test('pacote: o que o Cortex sabe, com "provado" só no que um teste provou; nunca o nome do PC', () => {
  const p = C.packText(CTX);
  assert.match(p, /AMD Ryzen 7 5800X3D \(16 threads\)/);
  assert.match(p, /32 GB de RAM/);
  assert.match(p, /Processador ocupado: PROVADO por teste → causa: o ajuste Plano de energia/);
  assert.match(p, /Espaço usado no disco: só aparece junto \(não provado\)/);
  assert.match(p, /Memória em uso: investigando/);
  assert.match(p, /chrome\.exe \(4x, 22 min\)/);
  assert.match(p, /pista, não prova/);
  assert.match(p, /Plano de energia de alto desempenho: provada no laboratório/);
  assert.match(p, /modo escolhido: pedir antes de testar/);
  assert.ok(!p.includes('PC-DO-SAMUEL'), 'o nome do PC vazou para o pacote');
  assert.equal(C.packText({}), 'O Cortex ainda não tem memória deste PC (acabou de começar a observar).');
  assert.equal(C.packText(null), C.packText({}));
  const huge = { ...CTX, investigacoes: Array.from({ length: 50 }, () => ({ ...CTX.investigacoes[0], pensamento: 'x'.repeat(600) })), propostas: Array.from({ length: 50 }, (_, i) => ({ title: `p${i} ${'y'.repeat(200)}` })) };
  assert.ok(C.packText(huge).length <= C.LIMITS.packChars + 60, 'o pacote passou do teto');
});

test('mensagens: identidade + pacote no sistema, últimas falas sem os erros, recomeça numa fala da pessoa, pergunta por último', () => {
  const history = [
    { role: 'assistant', text: 'sobrou de antes', at: 1 },
    ...Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `fala ${i}`, at: i + 2 })),
    { role: 'erro', text: 'A cota grátis de hoje acabou.', at: 99 }
  ];
  const m = C.buildMessages({ pack: 'PACOTE', history, question: '  Por que travou?  ' });
  assert.equal(m[0].role, 'system');
  assert.ok(m[0].content.startsWith(C.IDENTITY));
  assert.match(m[0].content, /O que o Cortex sabe deste PC agora:\nPACOTE$/);
  assert.deepEqual(m.at(-1), { role: 'user', content: 'Por que travou?' });
  const middle = m.slice(1, -1);
  assert.ok(middle.length <= C.LIMITS.historyMsgs);
  assert.equal(middle[0].role, 'user');
  assert.ok(!middle.some((x) => /cota/.test(x.content)), 'linha de erro foi para o modelo');
  assert.equal(middle.at(-1).content, 'fala 19');
  const long = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'z'.repeat(1500), at: i }));
  const total = C.buildMessages({ pack: '', history: long, question: 'q' }).slice(1, -1).reduce((n, x) => n + x.content.length, 0);
  assert.ok(total <= C.LIMITS.historyChars);
});

test('histórico do disco: só papéis conhecidos, textos cortados, as 200 falas mais novas', () => {
  const out = C.cleanHistory([{ role: 'system', text: 'x' }, { role: 'user', text: '' }, null, { role: 'user', text: 'a'.repeat(5000), at: 1 },
    { role: 'assistant', text: 'ok', model: 'm/x:free', via: 'hack', ms: 12.7, extra: 'fora' }, { role: 'erro', text: 'falhou', kind: 'cota-diaria' }]);
  assert.equal(out.length, 3);
  assert.equal(out[0].text.length, C.LIMITS.question);
  assert.deepEqual(out[1], { role: 'assistant', text: 'ok', at: 0, model: 'm/x:free', ms: 13 });
  assert.equal(out[2].kind, 'cota-diaria');
  assert.equal(C.cleanHistory(Array.from({ length: 300 }, (_, i) => ({ role: 'user', text: `t${i}` }))).length, 200);
  assert.deepEqual(C.cleanHistory('lixo'), []);
});

test('resposta em HTML seguro: tudo escapado antes; só negrito, código, listas e parágrafos', () => {
  const html = C.toHtml('Olá **mundo** e `código`\n<script>alert(1)</script>\n\n- um <img src=x onerror=alert(1)>\n- **dois**\n\n1. primeiro\n2) segundo\n### Título solto');
  assert.ok(!/<script|<img/i.test(html), 'marcação da IA virou HTML');
  assert.match(html, /<p>Olá <strong>mundo<\/strong> e <code>código<\/code><br>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/p>/);
  assert.match(html, /<ul><li>um &lt;img src=x onerror=alert\(1\)&gt;<\/li><li><strong>dois<\/strong><\/li><\/ul>/);
  assert.match(html, /<ol><li>primeiro<\/li><li>segundo<\/li><\/ol>/);
  assert.match(html, /<h5>Título solto<\/h5>/);
  assert.equal(C.toHtml('**<b>x</b>**'), '<p><strong>&lt;b&gt;x&lt;/b&gt;</strong></p>');
  assert.equal(C.toHtml(''), '');
});

test('"continue testando mesmo comigo usando o PC": frases livres ligam; negação ou "espere o PC parado" desligam; pergunta sem pedido não liga', () => {
  for (const q of [
    'Comece a testar agora mesmo enquanto estou usando o PC.',
    'pode continuar testando mesmo eu usando o pc',
    'Cortex, quero que você teste mesmo enquanto eu estiver usando o computador',
    'testa mesmo comigo no pc kkkk',
    'Pode testar enquanto eu uso?',
    'Please start testing right now while I am using the PC.',
    'keep testing even when I am using the PC',
    'puedes seguir probando mientras estoy usando la pc'
  ]) assert.equal(C.commandOf(q), 'in-use', q);
  for (const q of [
    'não teste enquanto eu estiver usando o PC',
    'para de testar enquanto eu uso o pc',
    "don't test while I'm using the PC"
  ]) assert.equal(C.commandOf(q), 'idle-only', q);
  for (const q of ['O Cortex testa enquanto eu uso o PC?', 'Does it test while I am using the PC?', 'Meu PC fica lento quando eu uso o Chrome', 'testei o jogo ontem', 'tenho medo quando uso o pc', 'o pc trava quando eu mexer no mouse', 'tengo un problema mientras uso la pc']) {
    assert.equal(C.commandOf(q), null, q);
  }
});

test('comandos locais: Sem interrupções liga e desliga só com pedido claro (fatia 4)', () => {
  for (const q of ['não me interrompa', 'liga o sem interrupções', 'modo não perturbe', 'sem interrupções', "don't interrupt me", 'para de me avisar']) assert.equal(C.commandOf(q), 'quiet-on', q);
  for (const q of ['pode voltar a me avisar', 'desliga o modo sem interrupções']) assert.equal(C.commandOf(q), 'quiet-off', q);
  for (const q of ['o que é o sem interrupções?']) assert.equal(C.commandOf(q), null, q);
  assert.match(read('src/view-conversa.js'), /semInterrupcoes/);
});

test('nome do modelo para gente', () => {
  assert.equal(C.modelName('nvidia/nemotron-3-ultra-550b-a55b:free'), 'Nemotron 3 Ultra 550B A55B');
  assert.equal(C.modelName('google/gemma-4-31b-it:free'), 'Gemma 4 31B');
  assert.equal(C.modelName('meta-llama/llama-3.3-70b-instruct:free'), 'Llama 3.3 70B');
  assert.equal(C.modelName(''), 'o modelo');
});

test('comandos locais só reconhecem pedidos explícitos de teste imediato ou de espera até o PC ficar ocioso', () => {
  for (const q of [
    'Teste o próximo teste agora!',
    '测试',
    '지금 테스트해'
  ]) assert.equal(C.commandOf(q), 'test-now', q);
  for (const q of [
    'Volte a testar só quando o PC não estiver em uso.',
    'Wait until my PC is idle.',
    '等到电脑空闲再测试'
  ]) assert.equal(C.commandOf(q), 'idle-only', q);
  for (const q of ['Como o Cortex pode testar agora?', 'Acho que você deveria testar amanhã.', 'Can you explain the test?']) {
    assert.equal(C.commandOf(q), null, q);
  }
});

test('comandos locais reconhecem medições explícitas de CPU sem confundir perguntas', () => {
  for (const [q, expected] of [
    ['Meça a CPU single-core agora.', 'cpu-bench-single'],
    ['Medir processador multi', 'cpu-bench-multi'],
    ['benchmark CPU burst', 'cpu-bench-burst'],
    ['Please benchmark the CPU single-core now', 'cpu-bench-single'],
    ['CPU single-core benchmark', 'cpu-bench-single'],
    ['测量CPU单核', 'cpu-bench-single'],
    ['CPUを測定して', 'cpu-bench-multi'],
    ['プロセッサを測定して', 'cpu-bench-multi'],
    ['프로세서를 측정해줘', 'cpu-bench-multi'],
    ['измерь процессор многоядерный', 'cpu-bench-multi']
  ]) assert.equal(C.commandOf(q), expected, q);
  for (const q of ['A CPU está em 20%.', 'Como funciona o benchmark da CPU?', 'Can you explain single-core performance?']) {
    assert.equal(C.commandOf(q), null, q);
  }
});

test('comandos locais reconhecem medições explícitas de memória e disco sem confundir perguntas', () => {
  for (const [q, expected] of [
    ['Teste a memória agora.', 'memory-bench'],
    ['Measure RAM now', 'memory-bench'],
    ['测试一下内存', 'memory-bench'],
    ['измерь память', 'memory-bench'],
    ['Meça o disco agora.', 'disk-bench'],
    ['Benchmark the SSD now', 'disk-bench'],
    ['ディスクをテストして', 'disk-bench'],
    ['протестируй накопитель', 'disk-bench']
  ]) assert.equal(C.commandOf(q), expected, q);
  for (const q of ['A memória está em 40%.', 'Como testar o disco?', 'Explain memory latency']) assert.equal(C.commandOf(q), null, q);
});

test('idiomas disponíveis traduzem os controles localizados e mantêm fallback', () => {
  assert.deepEqual(I18n.LANGUAGES, ['en', 'pt-BR', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh-CN', 'ru']);
  const keys = Object.keys(I18n.MESSAGES[I18n.DEFAULT]);
  for (const locale of I18n.LANGUAGES) {
    assert.ok(I18n.MESSAGES[locale], locale);
    for (const key of keys) assert.equal(typeof I18n.MESSAGES[locale][key], 'string', `${locale}: ${key}`);
  }
  I18n.setLanguage('ja');
  assert.equal(I18n.t('nav.settings'), '設定');
  assert.equal(I18n.t('page.settings'), '設定');
  assert.equal(I18n.t('page.library'), 'ゲームライブラリ');
  assert.equal(I18n.t('unknown.key', 'fallback'), 'fallback');
  assert.throws(() => I18n.setLanguage('xx'), RangeError);
  I18n.setLanguage(I18n.DEFAULT);
});

test('idioma escolhido no instalador é o padrão inicial, mas uma escolha salva no app prevalece', () => {
  const modulePath = require.resolve('../src/i18n.js');
  delete require.cache[modulePath];
  const localized = require(modulePath);
  const previousStorage = global.localStorage;
  const values = new Map();
  global.localStorage = { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  const doc = { defaultView: { nexoDesktop: { installedUiLanguage: 'ja' } }, documentElement: {}, querySelectorAll: () => [], getElementById: () => null };
  try {
    localized.init(doc);
    assert.equal(localized.locale, 'ja');
    assert.equal(doc.documentElement.lang, 'ja');
    assert.equal(values.get('nexo.ui.language'), 'ja');
    values.set('nexo.ui.language', 'fr');
    localized.init(doc);
    assert.equal(localized.locale, 'fr');
  } finally {
    if (previousStorage === undefined) delete global.localStorage;
    else global.localStorage = previousStorage;
  }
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

test('conversa: grava, manda identidade + pacote de agora, título da 1ª pergunta, uma pergunta por vez, erro não volta ao modelo', async () => {
  const disk = memFs();
  const asked = [];
  let answer = (messages) => ({ text: ' Resposta do Cortex. ', model: 'big/nemotron-120b:free', via: 'gratis', messages });
  const ia = { ask: async (messages, opts) => { asked.push({ messages, opts }); opts.onStep?.({ step: 'perguntando', model: 'big/nemotron-120b:free' }); return answer(messages); } };
  let t = NOW;
  const conv = createConversa({ fs: disk, path, dir: '/dados', ia, context: async () => CTX, now: () => (t += 1000) });
  const steps = [];
  const out = await conv.send(null, '  O que você sabe?  ', { onStep: (s) => steps.push(s.step) });
  assert.equal(out.reply.role, 'assistant');
  assert.equal(out.reply.text, 'Resposta do Cortex.');
  assert.deepEqual(steps, ['juntando', 'perguntando']);
  assert.equal(out.convs.length, 1);
  assert.equal(out.conv.titulo, 'O que você sabe?');
  assert.equal(out.atual, out.conv.id);
  const id = out.conv.id;
  assert.match(asked[0].messages[0].content, /PROVADO por teste/);
  assert.deepEqual(asked[0].messages.at(-1), { role: 'user', content: 'O que você sabe?' });
  assert.equal(asked[0].opts.maxTokens, 800);
  assert.ok(asked[0].opts.signal instanceof AbortSignal);
  const saved = JSON.parse(disk.files.get(path.join('/dados', 'conversa.json')));
  assert.equal(saved.v, 2);
  assert.deepEqual(saved.convs[0].msgs.map((m) => m.role), ['user', 'assistant']);

  answer = () => { throw Object.assign(new Error('A cota grátis de hoje no OpenRouter acabou.'), { kind: 'cota-diaria' }); };
  const bad = await conv.send(id, 'E agora?');
  assert.equal(bad.reply.role, 'erro'); assert.equal(bad.reply.kind, 'cota-diaria');
  answer = (messages) => ({ text: 'voltei', model: 'm', via: 'gratis', messages });
  await conv.send(id, 'Tenta de novo');
  const third = asked.at(-1).messages;
  assert.ok(!third.some((m) => /cota grátis/.test(m.content)), 'a linha de erro foi para o modelo');
  assert.deepEqual(third.slice(1).map((m) => m.role), ['user', 'assistant', 'user', 'user']);

  // Outra conversa: começa limpa (o histórico da primeira não vai junto) e fica no topo da lista.
  await conv.nova();
  const other = await conv.send(null, 'Outra coisa: e a placa de vídeo, como está agora?');
  assert.equal(asked.at(-1).messages.length, 2, 'a conversa nova levou falas da outra');
  assert.equal(other.convs.length, 2);
  assert.equal(other.convs[0].id, other.conv.id);
  // Voltar para a primeira, renomear, votar, apagar.
  const back = await conv.get(id);
  assert.equal(back.conv.id, id);
  assert.equal(back.conv.msgs.length, 6);
  assert.equal((await conv.renomear(id, '  Travadas do PC  ')).conv.titulo, 'Travadas do PC');
  await assert.rejects(conv.renomear(id, '   '), /Escreva um nome/);
  const voted = await conv.rate(id, 1, 'bom');
  assert.equal(voted.conv.msgs[1].voto, 'bom');
  assert.equal((await conv.rate(id, 1, null)).conv.msgs[1].voto, undefined);
  await assert.rejects(conv.rate(id, 0, 'bom'), /não existe/);

  // Abre de novo (outra execução do app): as conversas voltam do disco, com a aberta.
  const again = createConversa({ fs: disk, path, dir: '/dados', ia, context: async () => CTX });
  const got = await again.get();
  assert.equal(got.convs.length, 2);
  assert.equal(got.atual, id);
  assert.equal(got.conv.titulo, 'Travadas do PC');
  const gone = await again.apagar(id);
  assert.equal(gone.convs.length, 1);
  assert.equal(gone.atual, null);
  assert.deepEqual(gone.conv.msgs, []);
  await assert.rejects(again.send(null, '   '), /Escreva uma pergunta/);
});

test('conversa: o histórico da versão de uma conversa só vira a primeira conversa', async () => {
  const disk = memFs();
  disk.files.set(path.join('/d', 'conversa.json'), JSON.stringify({ v: 1, msgs: [{ role: 'user', text: 'Pergunta antiga', at: 5 }, { role: 'assistant', text: 'resposta', at: 6 }] }));
  const conv = createConversa({ fs: disk, path, dir: '/d', ia: { ask: async () => ({ text: 'ok', model: 'm', via: 'gratis' }) } });
  const v = await conv.get();
  assert.equal(v.convs.length, 1);
  assert.equal(v.conv.titulo, 'Pergunta antiga');
  assert.deepEqual(v.conv.msgs.map((m) => m.text), ['Pergunta antiga', 'resposta']);
});

test('conversa: ações locais ficam registradas no histórico sem chamar o provedor de IA', async () => {
  const disk = memFs();
  let calls = 0;
  const conv = createConversa({ fs: disk, path, dir: '/dados', ia: { ask: async () => { calls += 1; return { text: 'remoto' }; } }, now: () => NOW });
  const out = await conv.local(null, 'Teste agora', 'O Cortex executou o pedido local.');
  assert.equal(calls, 0);
  assert.equal(out.reply.via, 'local');
  assert.equal(out.reply.model, 'Nexo');
  assert.deepEqual(out.conv.msgs.map((message) => message.role), ['user', 'assistant']);
  const saved = JSON.parse(disk.files.get(path.join('/dados', 'conversa.json')));
  assert.equal(saved.convs[0].msgs[1].via, 'local');
  const restored = createConversa({ fs: disk, path, dir: '/dados', ia: { ask: async () => ({ text: 'remoto' }) } });
  assert.equal((await restored.get()).conv.msgs[1].via, 'local');
});

test('conversa: segunda pergunta no meio é recusada; cancelar corta a que está no ar; contexto que falha não impede', async () => {
  let release;
  const ia = { ask: (_m, { signal }) => new Promise((resolve, reject) => {
    release = () => resolve({ text: 'ok', model: 'm', via: 'gratis' });
    signal.addEventListener('abort', () => reject(new Error('This operation was aborted')));
  }) };
  const conv = createConversa({ fs: memFs(), path, dir: '/d', ia, context: async () => { throw new Error('memória fechada'); }, log: () => {} });
  const first = conv.send(null, 'primeira');
  await new Promise((r) => setImmediate(r));
  const mid = await conv.get();
  assert.equal(mid.busy, mid.conv.id);
  await assert.rejects(conv.send(mid.conv.id, 'segunda'), /pergunta anterior/);
  assert.equal(conv.cancel(), true);
  const out = await first;
  assert.equal(out.reply.role, 'erro'); assert.equal(out.reply.kind, 'cancelada'); assert.equal(out.reply.text, 'Pergunta cancelada.');
  assert.equal(out.busy, null);
  assert.equal(conv.cancel(), false);
  const next = conv.send(out.conv.id, 'de novo');
  await new Promise((r) => setImmediate(r));
  release();
  assert.equal((await next).reply.text, 'ok');
  const pv = await conv.preview();
  assert.match(pv.pack, /ainda não tem memória/);
  assert.equal(pv.identity, C.IDENTITY);
});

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
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`enc:${s}`), decryptString: (b) => String(b).replace(/^enc:/, '') };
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
  assert.match(html, /id="cx-conversa" role="tabpanel" aria-labelledby="cx-part-conversa" hidden/);
  assert.match(html, /<symbol id="i-chat"/);
  const order = ['src/cortex/page.js', 'src/cortex/sonho.js', 'src/views/cortex/base.js', 'src/ia/conversa.js', 'src/view-conversa.js'].map((s) => html.indexOf(`<script src="${s}">`));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), 'scripts fora de ordem');
  assert.match(html, /a única exceção é a sala Conversa/i);
  assert.match(joined('src/view-cortex.js'), /const PARTS = \['investigacoes', 'conversa',/);
  const preload = read('preload.cjs');
  const main = read('main.cjs');
  for (const ch of ['conversa:get', 'conversa:new', 'conversa:send', 'conversa:control', 'conversa:cancel', 'conversa:delete', 'conversa:rename', 'conversa:preview', 'conversa:rate']) {
    assert.ok(preload.includes(`'${ch}'`), `preload sem ${ch}`);
    assert.ok(main.includes(`registerIpcHandler('${ch}'`), `principal sem ${ch}`);
  }
  assert.match(preload, /onConversaStep: subscribe\('conversa:step'\)/);
  // O pacote do principal não leva o nome do PC.
  const ctx = main.slice(main.indexOf('async function conversaContext'), main.indexOf('const { createConversa }'));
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
  assert.match(view, /toHtml\(live\)/, 'o texto ao vivo entrou na tela sem escapar');
});
