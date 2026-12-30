/* Instalar sem atrapalhar (0.11.21, itens 64 e 73): nada instala com um jogo aberto, um aviso só de reinício e "Procurar de novo". */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { BODY, chunks, engineWith, NV, plan, settle, tick } = require('./driver-download.comum.cjs');
const { D, NOW, sample } = require('./drivers.comum.cjs');
const { createGuarda } = require('../electron/net/bandwidth-guard.cjs');
const { createProcurar, procurarBody } = require('../electron/drivers/procurar.cjs');
const { TASKS } = require('../electron/elevate/servicos-e-ajustes.cjs');

/** Um driver já baixado, com um jogo que abre e fecha quando o teste manda. */
async function pronto() {
  const pc = { jogo: null, instalou: [] };
  const guarda = createGuarda({ lerMedida: async () => false, jogoAberto: () => pc.jogo, olharMs: 5 });
  const mundo = engineWith({ routes: { [NV]: { headers: { 'content-length': String(BODY.length) }, chunks: chunks(BODY) } }, guarda, elevate: async (_task, args) => { pc.instalou.push(args.kind); return { result: { ok: true, code: 3010 } }; } });
  mundo.engine.start('video-a', plan());
  await settle(mundo.engine, 'video-a');
  return { ...mundo, pc, guarda, agora: () => mundo.engine.list()[0], fim: () => fs.rmSync(mundo.dir, { recursive: true, force: true, maxRetries: 5 }) };
}
const ate = async (cond) => { for (let i = 0; i < 400; i += 1) { if (cond()) return; await new Promise((r) => { setTimeout(r, 5); }); } assert.fail('não aconteceu a tempo'); };

test('jogo aberto: a instalação espera, diz por quê, e segue sozinha quando ele fecha', async () => {
  const { engine, pc, agora, fim } = await pronto();
  try {
    pc.jogo = { nome: 'Hades II' };
    const pedido = engine.install('video-a');
    await ate(() => agora().espera === 'jogo');
    assert.equal(agora().phase, 'install-queued');
    assert.match(D.phaseText(agora()), /jogo fechar para instalar/);
    assert.deepEqual(pc.instalou, []);
    pc.jogo = null;
    const r = await pedido;
    assert.deepEqual([r.ok, r.restart, agora().phase, agora().espera], [true, true, 'installed', undefined]);
    assert.deepEqual(pc.instalou, ['exe']);
  } finally { fim(); }
});

test('jogo aberto: "baixar mesmo assim" vale para o download, nunca para a instalação', async () => {
  const { engine, pc, guarda, agora, fim } = await pronto();
  try {
    pc.jogo = { nome: 'Hades II' };
    guarda.seguir('video-a');
    const pedido = engine.install('video-a');
    await ate(() => agora().espera === 'jogo');
    engine.cancel('video-a');
    assert.equal(agora().phase, 'ready', 'desistir devolve o arquivo pronto na hora');
    const r = await pedido;
    assert.deepEqual([r.ok, r.canceled, pc.instalou.length], [false, true, 0]);
  } finally { fim(); }
});

test('desistir e pedir de novo instala uma vez só', async () => {
  const { engine, pc, agora, fim } = await pronto();
  try {
    pc.jogo = { nome: 'Hades II' };
    const primeiro = engine.install('video-a');
    await ate(() => agora().espera === 'jogo');
    engine.cancel('video-a');
    const segundo = engine.install('video-a');
    pc.jogo = null;
    assert.deepEqual([(await primeiro).canceled, (await segundo).ok, pc.instalou.length], [true, true, 1]);
  } finally { fim(); }
});

test('o que já começou a instalar vai até o fim: cancelar ali não faz nada', async () => {
  const pc = { soltar: null };
  const { engine, dir } = engineWith({ routes: { [NV]: { chunks: chunks(BODY) } }, elevate: () => new Promise((r) => { pc.soltar = () => r({ result: { ok: true, code: 0 } }); }) });
  try {
    engine.start('a', plan());
    await settle(engine, 'a');
    const pedido = engine.install('a');
    await ate(() => pc.soltar);
    assert.equal(engine.cancel('a').phase, 'installing');
    pc.soltar();
    assert.equal((await pedido).ok, true);
  } finally { await tick(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

test('"Atualizar tudo" que a pessoa parou na fila não conta como falha', async () => {
  const cancelados = [];
  const fases = { a: 'ready', b: 'downloading' };
  const out = await D.runBulk({ ids: ['a', 'b'], phaseOf: (id) => fases[id], start: async () => {}, cancel: async (id) => { cancelados.push(id); }, install: async () => ({ ok: false, canceled: true }), sleep: async () => {} });
  assert.deepEqual([out.stopped, out.failed, out.done, cancelados], [true, [], [], ['b']]);
});

test('espera o reinício: o cartão diz isso, sai de "Atualizar tudo" e da bolinha, e não oferece instalar de novo', () => {
  const antes = D.build(sample(), NOW);
  const id = D.updatePlan(antes)[0];
  const depois = D.build({ ...sample(), esperando: [id, 'backup'] }, NOW);
  const cartao = depois.groups.flatMap((g) => g.items).find((item) => item.id === id);
  assert.deepEqual([cartao.reiniciar, cartao.download, D.estadoFinal(cartao)], [true, null, 'watching']);
  assert.match(cartao.note, /reiniciar o PC/);
  assert.ok(!D.updatePlan(depois).includes(id));
  assert.ok(!D.needsAttention(cartao));
  assert.deepEqual(depois.esperando, [id, 'backup'], 'o que não tem cartão também conta para o aviso');
  assert.deepEqual(antes.esperando, []);
});

test('peça com o código 14 do Windows só precisa do reinício: não é defeito nem pede driver', () => {
  const leitura = sample();
  leitura.runtimes.missing = [{ name: 'Controlador X', ids: '8086:1234', code: 14 }, { name: 'Controlador Y', ids: '8086:9999', code: 10 }];
  const modelo = D.build(leitura, NOW);
  const final = (nome) => D.estadoFinal(modelo.groups.flatMap((g) => g.items).find((item) => item.name === nome));
  assert.equal(final('Controlador X'), 'watching');
  assert.notEqual(final('Controlador Y'), 'watching');
  assert.equal(modelo.esperando.length, 1);
});

test('procurar de novo: pede ao Windows uma vez, e nunca com um jogo aberto', async () => {
  const procurar = (resposta, jogo = false) => { const feitos = []; return createProcurar({ jogo: () => jogo, elevate: async (task) => { feitos.push(task); return resposta; } }).procurar().then((r) => [r, feitos]); };
  assert.deepEqual(await procurar({ declined: false, result: { ok: true, code: 0 } }), [{ ok: true }, ['driver-scan']]);
  assert.deepEqual(await procurar({ declined: true, result: null }), [{ ok: false, motivo: 'recusou' }, ['driver-scan']]);
  assert.deepEqual(await procurar({ declined: false, result: { ok: false, code: 5 } }), [{ ok: false, motivo: 'falhou' }, ['driver-scan']]);
  assert.deepEqual(await procurar(null, true), [{ ok: false, motivo: 'jogo' }, []]);
  assert.equal(TASKS['driver-scan'](), procurarBody());
  assert.match(procurarBody(), /System32\\pnputil\.exe" -ArgumentList '\/scan-devices'/);
});
