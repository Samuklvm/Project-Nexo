'use strict';
/*
 * 0.11.20, item 61: a conta de um modelo local na placa de vídeo, o Ollama aberto já no tamanho certo e a placa devolvida
 * quando um jogo abre. O Ollama aqui é de mentira, com HTTP de verdade e as respostas da documentação dele.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { cofreFalso } = require('./helpers/cofre-falso.cjs');
const { createIa } = require('../electron/ia.cjs');
const { criarMemoriaDaPlaca } = require('../electron/memoria-da-placa.cjs');
const { encerrarTravado, escolher } = require('../electron/ia/encerrar-travado.cjs');
const { emFluxo } = require('../electron/ia/ollama-nativo.cjs');
const { instalar } = require('../electron/ia/placa-local.cjs');
const { GB, conversaPara, lerFicha, planejar } = require('../electron/ia/vram-planner.cjs');
const { render } = require('../src/views/ia/raio-x.js');
const I18n = require('../src/i18n.js');

const llama = (camadas, largura, cabecas, kv, mais = {}) => ({ model_info: { 'general.architecture': 'llama', 'llama.block_count': camadas, 'llama.embedding_length': largura, 'llama.attention.head_count': cabecas, 'llama.attention.head_count_kv': kv, 'llama.context_length': 131072, 'llama.vocab_size': 128256, ...mais } });
const M8 = lerFicha(llama(32, 4096, 32, 8), 4.9 * GB);
const M14 = lerFicha(llama(48, 5120, 40, 8), 9 * GB);

test('ficha: a memória por token bate com a conta conhecida; sem os dados, não inventa', () => {
  assert.equal(M8.porToken, 32 * 8 * 256 * 2, 'Llama 8B: 128 KB por token em f16, 1 GB a cada 8 mil');
  assert.equal(lerFicha(llama(4, 512, 8, [2, 2, 0, 0]), GB).porToken, 4 * 128 * 2, 'cada camada com o seu número');
  assert.equal(lerFicha(llama(4, 512, 8, 2, { 'llama.attention.key_length': 256 }), GB).porToken, 4 * 2 * 512 * 2);
  for (const [show, tamanho] of [[null, GB], [{}, GB], [llama(0, 4096, 32, 8), GB], [llama(32, 4096, 32, 8), 0]]) assert.equal(lerFicha(show, tamanho), null);
  assert.deepEqual([conversaPara(10), conversaPara(5000), conversaPara(undefined)], [4096, 5120, 4096]);
});

test('conta: 8B e 14B são ajustados antes de faltar memória, cedendo na ordem certa', () => {
  const na = (ficha, total, livre, tokens = 3000) => planejar({ ficha, placa: { total: total * GB, livre: livre * GB }, tokens });
  assert.deepEqual(na(M8, 12, 11).opcoes, { num_ctx: 8192, num_batch: 512 });
  assert.deepEqual(na(M8, 8, 7.5).cedeu, [], 'numa placa de 8 GB livre, o 8B cabe');
  assert.deepEqual(na(M8, 8, 6.4).cedeu, ['lote'], 'faltou pouco: só a área de cálculo cede');
  const apertado = na(M8, 8, 6);
  assert.deepEqual([apertado.cedeu, apertado.opcoes.num_gpu], [['lote', 'conversa'], undefined]);
  assert.ok(apertado.opcoes.num_ctx >= 4096 && apertado.opcoes.num_ctx < 8192);
  const partido = na(M14, 8, 7);
  assert.deepEqual(partido.cedeu, ['lote', 'conversa', 'camadas']);
  assert.ok(partido.opcoes.num_gpu > 20 && partido.opcoes.num_gpu < 48);
  assert.equal(na(M8, 8, 0.2).opcoes.num_gpu, 0, 'placa cheia: tudo no processador');
  for (const [f, total, livre] of [[M8, 12, 11], [M8, 8, 6], [M14, 8, 7], [M14, 16, 15], [M14, 12, 9], [M8, 6, 5]]) {
    const p = na(f, total, livre);
    assert.ok(p.usa <= p.tem, `${total}/${livre}: ${p.usa} > ${p.tem}`);
    assert.ok(p.tem <= (total - 1.5) * GB, 'sobra 1,5 GB para o Windows');
  }
});

test('conta: a pergunta comprida nunca é cortada para caber; sem saber da placa, não opina', () => {
  const p = planejar({ ficha: M8, placa: { total: 8 * GB, livre: 6 * GB }, tokens: 20000 });
  assert.equal(p.opcoes.num_ctx, 20480);
  assert.ok(p.cedeu.includes('camadas'));
  assert.equal(planejar({ ficha: { ...M8, conversaMax: 4096 }, placa: { total: 24 * GB, livre: 24 * GB }, tokens: 9000 }).opcoes.num_ctx, 4096);
  assert.equal(planejar({ ficha: M8, placa: null, tokens: 100 }), null);
  assert.equal(planejar({ ficha: null, placa: { total: 8 * GB }, tokens: 100 }), null);
  const gemma = lerFicha(llama(48, 3840, 16, 8, { 'llama.attention.sliding_window': 1024 }), 8 * GB);
  assert.equal(planejar({ ficha: gemma, placa: { total: 8 * GB, livre: 7 * GB }, tokens: 100 }).opcoes.num_gpu, undefined, 'a conta passa do real: a divisão fica com o Ollama');
});

test('memória da placa: NVIDIA, AMD no Linux, sensores no Windows; vídeo integrado não conta', async () => {
  const nada = async () => null;
  const de = (o) => criarMemoriaDaPlaca({ platform: 'win32', nvidia: async () => [], linux: nada, sensores: nada, ...o })();
  assert.deepEqual(await de({ nvidia: async () => [{ memoryTotalMb: 4096, memoryUsedMb: 0 }, { memoryTotalMb: 8192, memoryUsedMb: 2048 }] }), { total: 8 * GB, livre: 6 * GB });
  assert.deepEqual(await de({ platform: 'linux', linux: async () => ({ vramTotalMB: 16384, vramDedMB: 1024 }) }), { total: 16 * GB, livre: 15 * GB });
  const s = (name, value, type = 'SmallData') => ({ name, value, type });
  assert.deepEqual(await de({ sensores: async () => ({ devices: [{ type: 'Cpu', sensors: [s('Memory Total', 1)] }, { type: 'GpuAmd', sensors: [s('D3D Shared Memory Total', 16000), s('GPU Memory Used', 1024), s('GPU Memory Total', 12288)] }] }) }), { total: 12 * GB, livre: 11 * GB });
  assert.equal(await de({ sensores: async () => ({ devices: [{ type: 'GpuIntel', sensors: [s('D3D Dedicated Memory Total', 128)] }] }) }), null);
  assert.equal(await de({ nvidia: async () => { throw new Error('sem driver'); } }), null);
});

/* ---------- O Ollama de mentira ---------- */
function falso(t, { modelos = { 'llama3.1:8b': 4.9 * GB }, abertos = [], preso = false } = {}) {
  const e = { pedidos: [], abertos: new Map(abertos.map((m) => [m.name, m])), responder: () => [{ message: { content: 'Está ' } }, { message: { content: 'tudo certo.' } }, { done: true, done_reason: 'stop', prompt_eval_count: 900, eval_count: 5 }] };
  const s = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const c of req) corpo += c;
    corpo = corpo ? JSON.parse(corpo) : null;
    if (corpo) e.pedidos.push([req.url, corpo]);
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/tags') json({ models: Object.entries(modelos).map(([name, size]) => ({ name, size, digest: name, details: { parameter_size: '8B' } })) });
    else if (req.url === '/api/ps') json({ models: [...e.abertos.values()] });
    else if (req.url === '/api/show') json(llama(32, 4096, 32, 8));
    else if (req.url === '/v1/models') json({ data: Object.keys(modelos).map((id) => ({ id })) });
    else if (req.url === '/api/generate') { if (!preso && corpo.keep_alive === 0) e.abertos.delete(corpo.model); json({ done: true, done_reason: 'unload' }); } else if (req.url === '/api/chat') {
      e.abertos.set(corpo.model, { name: corpo.model, size_vram: 5 * GB, context_length: corpo.options.num_ctx, expires_at: new Date(Date.now() + 300000).toISOString() });
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(`${e.responder(corpo).map((l) => JSON.stringify(l)).join('\n')}\n`);
    } else { res.writeHead(404); res.end('{}'); }
  });
  t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }));
  return new Promise((r) => { s.listen(0, '127.0.0.1', () => { e.url = `http://127.0.0.1:${s.address().port}`; r(e); }); });
}
function cerebro(e, mais = {}) {
  const arquivos = new Map();
  const fs = {
    readFile: async (p) => { if (!arquivos.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return arquivos.get(p); },
    writeFile: async (p, v) => { arquivos.set(p, v); }, rename: async (a, b) => { arquivos.set(b, arquivos.get(a)); arquivos.delete(a); }, rm: async (p) => { arquivos.delete(p); }
  };
  return createIa({
    fs, path, dir: '/d', fetch: (url, init) => (url.startsWith(e.url) ? fetch(url, init) : Promise.reject(new TypeError('fetch failed'))), safeStorage: cofreFalso(), governo: { respiroMs: 0 },
    estadoPC: () => ({ jogo: false, ociosoS: 3600, bateria: false, livre: 32 * GB }), memoriaDaPlaca: async () => ({ total: 8 * GB, livre: 6.4 * GB }), ...mais
  });
}
const ligado = async (e, mais) => { const ia = cerebro(e, mais); await ia.setProviderKey('llamacpp', e.url); return ia; };
const PERGUNTA = [{ role: 'user', content: 'Como está o PC?' }];

test('Ollama: abre o modelo já no tamanho que cabe, e o que está aberto não abre de novo', async (t) => {
  const e = await falso(t);
  const ia = await ligado(e);
  const r = await ia.ask(PERGUNTA, { maxTokens: 300 });
  assert.equal(r.text, 'Está tudo certo.');
  await ia.ask(PERGUNTA, { maxTokens: 300 });
  const chats = e.pedidos.filter(([u]) => u === '/api/chat').map(([, c]) => c);
  assert.equal(chats.length, 2);
  assert.deepEqual([chats[0].options.num_ctx, chats[0].options.num_batch, chats[0].stream], [8192, 256, true]);
  assert.deepEqual(chats[1].options, chats[0].options, 'as mesmas opções: o Ollama reaproveita o modelo');
  assert.ok(chats[0].options.num_predict >= 300);
  assert.equal('keep_alive' in chats[0], false, 'quanto tempo fica na memória é da pessoa');
  assert.ok(!e.pedidos.some(([u]) => u === '/v1/chat/completions'));
});

test('Ollama: modelo que outro programa abriu com espaço fica como está; sem saber da placa, só o tamanho da conversa', async (t) => {
  const aberto = await falso(t, { abertos: [{ name: 'llama3.1:8b', size_vram: 5 * GB, context_length: 32768 }] });
  await (await ligado(aberto)).ask(PERGUNTA);
  assert.equal(aberto.pedidos.find(([u]) => u === '/api/chat')[1].options.num_ctx, 32768);
  assert.ok(!aberto.pedidos.some(([u]) => u === '/api/show'));
  const semPlaca = await falso(t);
  await (await ligado(semPlaca, { memoriaDaPlaca: async () => null })).ask([{ role: 'user', content: 'a'.repeat(11000) }]);
  const { options } = semPlaca.pedidos.find(([u]) => u === '/api/chat')[1];
  assert.ok(options.num_ctx > 11000 / 3 && !('num_batch' in options) && !('num_gpu' in options));
});

test('Ollama: o raciocínio não entra na resposta, e um erro no meio do fluxo não vira texto', async (t) => {
  const e = await falso(t);
  e.responder = () => [{ message: { thinking: 'Deixa eu ver.' } }, { message: { content: 'Tudo certo.' } }, { done: true, done_reason: 'length' }];
  const ia = await ligado(e);
  const r = await ia.ask(PERGUNTA);
  assert.deepEqual([r.text, r.reasoning, r.truncated], ['Tudo certo.', 'Deixa eu ver.', true]);
  e.responder = () => [{ error: 'model runner has unexpectedly stopped' }];
  await assert.rejects(ia.ask(PERGUNTA), { kind: 'ocupado' });
  // Uma linha partida em qualquer lugar, e lixo no meio, dão o mesmo resultado.
  const texto = '{"message":{"content":"é isso"}}\nlixo\n{"done":true}';
  const inteiro = [];
  for await (const x of emFluxo([texto])) inteiro.push(x);
  const bytes = new TextEncoder().encode(texto);
  for (let i = 1; i < bytes.length; i += 1) {
    const partes = [];
    for await (const x of emFluxo([bytes.slice(0, i), bytes.slice(i)])) partes.push(x); // eslint-disable-line no-await-in-loop
    assert.equal(partes.join(''), inteiro.join(''));
  }
});

/** Só a parte da placa, com o relógio na mão. */
function parte(e, { auto = true, naFrente = 0, encerrar = async () => true } = {}) {
  const ctx = {
    QUEUE: [{ id: 'llamacpp', local: true }], keys: { llamacpp: { key: e.url, auto: true } }, pub: { localAuto: auto }, fetch, load: async () => {}, log: () => {}, agora: Date.now(),
    now: () => ctx.agora, esperar: async () => { ctx.esperas += 1; }, esperas: 0, soltou: 0, encerrou: 0, memoriaDaPlaca: async () => null, streamChat: async (_p, o) => o,
    encerrarTravado: () => { ctx.encerrou += 1; return encerrar(); }, localAgora: () => ({ programa: 'ollama' }),
    governo: { soltarLocal: () => { ctx.soltou += 1; }, estado: () => ({ naFrente }) }
  };
  instalar(ctx);
  return ctx;
}
const daqui = (ms) => new Date(Date.now() + ms).toISOString();
const saidas = (e) => e.pedidos.filter(([u]) => u === '/api/generate').map(([, c]) => c);

test('jogo abriu: a IA local devolve a placa na hora, uma vez só, e respeita quem a pessoa mandou ficar', async (t) => {
  const e = await falso(t, { abertos: [{ name: 'a:8b', size_vram: 5 * GB, expires_at: daqui(300000) }, { name: 'npc:4b', size_vram: 3 * GB, expires_at: daqui(1e12) }, { name: 'ram:1b', size_vram: 0, expires_at: daqui(300000) }] });
  const ctx = parte(e);
  const [r] = await Promise.all([ctx.jogoAbriu(), ctx.jogoAbriu()]);
  assert.deepEqual([r.bytes, r.modelos, ctx.soltou, ctx.esperas], [5 * GB, ['a:8b'], 1, 1]);
  assert.deepEqual(saidas(e), [{ model: 'a:8b', keep_alive: 0 }]);
  assert.deepEqual([...e.abertos.keys()], ['npc:4b', 'ram:1b']);
  e.abertos.set('a:8b', { name: 'a:8b', size_vram: GB, expires_at: daqui(300000) });
  await ctx.jogoAbriu();
  assert.equal(saidas(e).length, 1, 'voltou logo: alguém está usando');
  ctx.agora += 31 * 60000;
  await ctx.jogoAbriu();
  assert.equal(saidas(e).length, 2);
});

test('jogo abriu: quem desligou a IA local ou usa outro programa não tem nada mexido; sem Ollama, nada acontece', async (t) => {
  const e = await falso(t, { abertos: [{ name: 'a:8b', size_vram: GB, expires_at: daqui(300000) }] });
  await parte(e, { auto: false }).jogoAbriu();
  const outro = parte(e);
  outro.localAgora = () => ({ programa: 'lmstudio' });
  await outro.jogoAbriu();
  assert.equal(saidas(e).length, 0);
  assert.equal(await parte({ url: 'http://127.0.0.1:1' }).jogoAbriu(), null);
});

test('travado saindo: 8 s depois encerra só se foi o Nexo que abriu e ninguém espera resposta', async (t) => {
  const preso = () => falso(t, { preso: true, abertos: [{ name: 'llama3.1:8b', size_vram: 5 * GB, expires_at: daqui(300000) }] });
  const deOutro = parte(await preso());
  assert.equal(await deOutro.jogoAbriu(), null);
  assert.deepEqual([deOutro.esperas, deOutro.encerrou], [8, 0]);
  const abrir = (ctx) => ctx.streamChat({}, { to: { id: 'llamacpp', local: true } }).then((o) => o.enviar({ model: 'llama3.1:8b', messages: [], max_tokens: 9000 }));
  const meu = parte(await preso());
  await abrir(meu);
  assert.deepEqual((await meu.jogoAbriu()).modelos, ['llama3.1:8b']);
  assert.equal(meu.encerrou, 1);
  const ocupado = parte(await preso(), { naFrente: 1 });
  await abrir(ocupado);
  await ocupado.jogoAbriu();
  assert.equal(ocupado.encerrou, 0);
});

test('encerrar: só o filho que segura o modelo, nunca o Ollama; na dúvida, ninguém', async () => {
  const serve = { pid: 10, pai: 1, nome: 'ollama.exe', linha: 'ollama.exe serve' };
  const novo = { pid: 20, pai: 10, nome: 'llama-server.exe', linha: 'llama-server --model x' };
  const antigo = { pid: 21, pai: 10, nome: 'ollama.exe', linha: '"C:\\Ollama\\ollama.exe" runner --model x' };
  assert.equal(escolher([serve, novo]), 20);
  assert.equal(escolher([serve, antigo]), 21);
  assert.equal(escolher([serve, novo, antigo]), null, 'dois modelos: não dá para saber qual travou');
  assert.equal(escolher([serve, { ...novo, pai: 999 }]), null, 'o llama-server que a pessoa abriu');
  assert.equal(escolher([serve, { pid: 3, pai: 10, nome: 'outro.exe', linha: '' }]), null);
  const mortos = [];
  const ps = (processos) => async () => ({ code: 0, stdout: JSON.stringify(processos) });
  assert.equal(await encerrarTravado({ platform: 'win32', powershell: ps([serve, novo]), matar: (pid) => mortos.push(pid) }), true);
  assert.equal(await encerrarTravado({ platform: 'win32', powershell: ps(serve), matar: (pid) => mortos.push(pid) }), false);
  assert.equal(await encerrarTravado({ platform: 'win32', powershell: ps([serve, novo]), matar: () => { throw new Error('EPERM'); } }), false);
  const proc = { '/proc/10/status': 'Name:\tollama\nPPid:\t1\n', '/proc/10/cmdline': 'ollama\0serve\0', '/proc/21/status': 'Name:\tollama\nPPid:\t10\n', '/proc/21/cmdline': 'ollama\0runner\0--model\0x\0', '/proc/9/status': 'Name:\tbash\nPPid:\t1\n' };
  const fs = { readdir: async () => ['9', '10', '21', '77', 'self'], readFile: async (p) => { if (!(p in proc)) throw new Error('ENOENT'); return proc[p]; } };
  assert.equal(await encerrarTravado({ platform: 'linux', fs, matar: (pid) => mortos.push(pid) }), true);
  assert.deepEqual(mortos, [20, 21]);
});

test('Raio-X: conta como o modelo usa a placa e o que ela devolveu', () => {
  I18n.setLocale?.('pt-BR');
  const f = { bytes: (n) => `${(n / GB).toFixed(1)} GB`, numero: String, quando: () => '23/12, 10:00' };
  const tela = (placa, devolvida = null) => render({ local: { nome: 'Ollama', modelos: 1, carregados: [], placa, devolvida } }, I18n.t, I18n.tp, f);
  const p = (cedeu) => ({ modelo: 'x <8b>', usa: 5 * GB, tem: 6 * GB, conversa: 5120, naPlaca: 20, camadas: 32, cedeu });
  assert.match(tela(p(['lote'])), /x &lt;8b&gt; cabe inteiro, com cerca de 5\.0 GB dos 6\.0 GB/);
  assert.match(tela(p(['lote', 'conversa'])), /conversa de 5120 tokens/);
  assert.match(tela(p(['lote', 'conversa', 'camadas'])), /20 de 32 camadas/);
  assert.match(tela(null, { em: 1, bytes: 5 * GB, modelos: ['a:8b'] }), /devolveu 5\.0 GB da placa de vídeo: a:8b/);
});
