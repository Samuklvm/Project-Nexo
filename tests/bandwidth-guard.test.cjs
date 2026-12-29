'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { BODY, NV, chunks, engineWith, fs, os, path, plan, settle } = require('./driver-download.comum.cjs');
const { createModelo } = require('../electron/ia/embeddings/modelo.cjs');
const { createGuarda, lerMedidaDoLinux, lerMedidaDoWindows } = require('../electron/net/bandwidth-guard.cjs');
const D = require('../src/drivers.js');
const Tela = require('../src/views/ia/busca-sentido.js');

const sempre = async (pronto) => { for (let i = 0; i < 1500; i += 1) { if (pronto()) return; await new Promise((r) => { setTimeout(r, 2); }); } assert.fail('não aconteceu'); };
/** A internet e o jogo que o teste controla; sem guardar leitura e olhando a cada 5 ms. */
function mundo(estado = {}) {
  const guarda = createGuarda({ lerMedida: async () => estado.medida ?? null, jogoAberto: () => estado.jogo === true, olharMs: 5, valeMs: 0 });
  return { estado, guarda };
}
/** Um servidor que sabe continuar de onde parou; cada pedaço passa por `aoMandar`. */
const comRange = (aoMandar, tag = '"v1"') => ({ [NV]: ({ headers }) => {
  const desde = Number(/bytes=(\d+)-/.exec(headers.Range || '')?.[1] || 0);
  return { status: desde ? 206 : 200, chunks: chunks(BODY.subarray(desde), 200), gate: async () => { aoMandar(desde); await new Promise((r) => { setTimeout(r, 8); }); },
    headers: { 'content-length': String(BODY.length - desde), ...(tag && { etag: tag }), ...(desde && { 'content-range': `bytes ${desde}-${BODY.length - 1}/${BODY.length}` }) } };
} });
const pedacos = (dir) => fs.readdirSync(dir).filter((n) => n.endsWith('.part'));

test('Internet medida: o Windows e o Linux dizem de jeitos diferentes; sem resposta, não atrapalha', async () => {
  const windows = (custo) => lerMedidaDoWindows(async (args) => { assert.deepEqual(args, ['--net-cost']); return `${custo}\r\n`; });
  assert.deepEqual(await Promise.all([1, 2, 4, 0x10002, 0x40001, 0x20001, 0].map(windows)), [false, true, true, true, true, false, null]);
  const linux = (stdout) => lerMedidaDoLinux(async () => ({ code: 0, stdout }), () => '/usr/bin/busctl');
  assert.deepEqual(await Promise.all(['u 1\n', 'u 3\n', 'u 2\n', 'u 4\n', 'u 0\n', ''].map(linux)), [true, true, false, false, null, null]);
  assert.equal(await lerMedidaDoLinux(null, () => null), null);
  const quebrada = createGuarda({ lerMedida: async () => { throw new Error('sem coletor'); }, jogoAberto: () => false });
  assert.equal(await quebrada.porque('x'), '');
});

test('A leitura é feita uma vez para todos os downloads, e o "assim mesmo" vale só para aquele', async () => {
  let vezes = 0;
  const guarda = createGuarda({ lerMedida: async () => { vezes += 1; return true; }, jogoAberto: () => true, valeMs: 60000 });
  assert.deepEqual(await Promise.all(['a', 'b', 'c'].map((id) => guarda.porque(id))), ['medida', 'medida', 'medida']);
  assert.equal(vezes, 1);
  guarda.seguir('a');
  assert.deepEqual([await guarda.porque('a'), await guarda.porque('b')], ['', 'medida']);
  guarda.largar('a');
  assert.equal(await guarda.porque('a'), 'medida', 'o próximo download pergunta de novo');
});

test('Driver: um jogo abre no meio, o download para, guarda o pedaço e continua do mesmo ponto', async () => {
  const { estado, guarda } = mundo();
  const recomecos = new Set();
  let mandados = 0;
  const { engine, dir, events } = engineWith({ guarda, routes: comRange((desde) => { recomecos.add(desde); mandados += 1; if (mandados === 4) estado.jogo = true; }) });
  engine.start('video-nv', plan());
  await sempre(() => engine.list()[0].phase === 'waiting');
  assert.deepEqual([engine.list()[0].espera, pedacos(dir).length], ['jogo', 1]);
  assert.match(D.phaseText(engine.list()[0]), /jogo fechar/);
  estado.jogo = false;
  assert.equal((await settle(engine, 'video-nv')).phase, 'ready');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'nvidia-621.14.exe')), BODY, 'o arquivo emendado é igual ao original');
  assert.equal(recomecos.size, 2);
  assert.ok([...recomecos][1] >= 600, 'não baixou de novo o que já tinha');
  assert.ok(events.some((e) => e.phase === 'waiting' && e.espera === 'jogo'));
});

test('Driver: internet medida espera antes de começar; "baixar assim mesmo" segue até o fim', async () => {
  const { guarda } = mundo({ medida: true, jogo: true });
  const { engine, calls } = engineWith({ guarda, routes: comRange(() => {}) });
  engine.start('video-nv', plan());
  await sempre(() => engine.list()[0].phase === 'waiting');
  assert.deepEqual([engine.list()[0].espera, calls.length], ['medida', 0], 'nenhum byte pedido');
  assert.match(D.phaseText(engine.list()[0]), /limite de dados/);
  guarda.seguir('video-nv');
  assert.equal((await settle(engine, 'video-nv')).phase, 'ready');
  assert.equal(calls.length, 1);
});

test('Driver: cancelar enquanto espera cancela na hora e não deixa pedaço', async () => {
  const guarda = createGuarda({ lerMedida: async () => true, jogoAberto: () => false, olharMs: 60000 });
  const { engine, dir } = engineWith({ guarda, routes: comRange(() => {}) });
  engine.start('video-nv', plan());
  await sempre(() => engine.list()[0].phase === 'waiting');
  engine.cancel('video-nv');
  assert.equal((await settle(engine, 'video-nv')).phase, 'canceled');
  assert.deepEqual(pedacos(dir), []);
});

test('Driver que o servidor não deixa continuar: o jogo não faz recomeçar do zero', async () => {
  const { estado, guarda } = mundo();
  let mandados = 0;
  const { engine, calls } = engineWith({ guarda, routes: comRange(() => { mandados += 1; if (mandados === 4) estado.jogo = true; }, null) });
  engine.start('video-nv', plan());
  assert.equal((await settle(engine, 'video-nv')).phase, 'ready');
  assert.equal(calls.length, 1);
});

test('Download da página da AMD: o Electron pausa e continua, e para de olhar quando acaba', async () => {
  const { estado, guarda } = mundo({ jogo: true });
  const visto = [];
  let acabou = false;
  const fim = guarda.vigiar('amd', { parou: () => acabou, pausar: (motivo) => visto.push(motivo), continuar: () => visto.push('segue') });
  await sempre(() => visto.length === 1);
  estado.jogo = false;
  await sempre(() => visto.length === 2);
  estado.medida = true;
  await sempre(() => visto.length === 3);
  assert.deepEqual(visto, ['jogo', 'segue', 'medida']);
  acabou = true;
  guarda.largar('amd');
  await fim;
  assert.equal(visto.length, 3);
});

test('Modelo da busca: para, mostra por quê, e continua do pedaço que já tinha', async () => {
  const { estado, guarda } = mundo();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-banda-'));
  const pedidos = [];
  const catalogo = { id: 'm1', nome: 'm', arquivos: [{ papel: 'modelo', nome: 'a.onnx', url: 'https://exemplo.invalid/a.onnx', bytes: BODY.length, sha256: crypto.createHash('sha256').update(BODY).digest('hex') }] };
  const modelo = createModelo({ dir, catalogo, guarda, fetch: async (_url, init) => {
    const desde = Number(/bytes=(\d+)-/.exec(init.headers?.Range || '')?.[1] || 0);
    pedidos.push(desde);
    return { ok: true, status: desde ? 206 : 200, body: (async function* corpo() {
      for (const [i, pedaco] of chunks(BODY.subarray(desde), 200).entries()) { if (!desde && i === 3) estado.medida = true; await new Promise((r) => { setTimeout(r, 8); }); yield pedaco; }
    }()) };
  } });
  try {
    const fim = modelo.baixar();
    await sempre(() => modelo.estado().espera === 'medida');
    const parado = modelo.estado();
    assert.ok(parado.baixando && parado.pct > 0 && parado.pct < 100);
    const tela = Tela.render(parado, (chave) => chave, String);
    assert.ok(tela.includes('settings.sentido.esperaMedida') && tela.includes('data-sentido="seguir"'));
    guarda.seguir('ia:sentido');
    const chegou = await fim;
    assert.deepEqual([chegou.instalado, chegou.erro, chegou.espera], [true, null, '']);
    assert.equal(pedidos.length, 2);
    assert.ok(pedidos[1] >= 600);
    // Pausar enquanto espera responde na hora e não é erro.
    await modelo.remover();
    const outro = modelo.baixar();
    await sempre(() => modelo.estado().espera === 'medida');
    await modelo.cancelar();
    assert.equal((await outro).erro, null);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
