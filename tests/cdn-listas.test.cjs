/*
 * 0.11.18, item 57 (Plano 2): o app lê as listas públicas da CDN com ETag. Sem mudança é 304; sem internet vale a cópia
 * guardada; a reserva atrasada não passa por cima de uma cópia recente. As contas feitas no PC (flags e placar) têm de
 * dar o mesmo que as do servidor.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FONTES, createCdn } = require('../electron/runtime/cdn.cjs');
const { codigoDoSorteio, decidir } = require('../electron/runtime/flags-remotas.cjs');
const { createFlagsLocais } = require('../electron/runtime/flags-locais.cjs');
const { createTestLibraryClient, ordenar } = require('../electron/forge/test-library.cjs');

const HORA = 3600000;
const pastas = [];
test.after(() => { for (const p of pastas) fs.rmSync(p, { recursive: true, force: true }); });
const FLAGS = (...flags) => ({ v: 1, flags });

function bancada() {
  const pasta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-listas-')), 'cdn');
  pastas.push(path.dirname(pasta));
  const b = { pasta, agora: 1e12, pedidos: [], doc: FLAGS(), etag: '"a"', fora: new Set(), corpo: null };
  const fetchImpl = async (url, init) => {
    const fonte = FONTES.findIndex((f) => url.startsWith(f));
    b.pedidos.push({ fonte, url, headers: init.headers });
    if (b.fora.has(fonte)) throw new TypeError('sem rede');
    if (init.headers['if-none-match'] === b.etag) return new Response(null, { status: 304 });
    return new Response(b.corpo ?? JSON.stringify(b.doc), { headers: { etag: b.etag } });
  };
  b.cdn = createCdn({ fs, pasta, fetchImpl, now: () => b.agora });
  return b;
}

test('CDN: baixa uma vez, depois só confere (304), e baixa de novo quando muda', async () => {
  const b = bancada();
  assert.equal(b.cdn.guardada('flags.json'), null);
  assert.deepEqual(await b.cdn.ler('flags.json'), FLAGS());
  assert.deepEqual(Object.keys(b.pedidos[0].headers), ['accept'], 'nada do PC vai no pedido');
  assert.equal(b.pedidos[0].url, `${FONTES[0]}/flags.json`);
  assert.deepEqual(await b.cdn.ler('flags.json'), FLAGS());
  assert.equal(b.pedidos[1].headers['if-none-match'], '"a"');
  b.etag = '"b"'; b.doc = FLAGS({ key: 'sync.lan', enabled: false, rollout: 100 });
  assert.deepEqual(await b.cdn.ler('flags.json'), b.doc);
  assert.deepEqual(b.cdn.guardada('flags.json'), b.doc);
  assert.equal(b.pedidos.length, 3);
});

test('CDN: sem a principal, a cópia recente vale; a reserva só entra depois de um dia', async () => {
  const b = bancada();
  b.fora.add(0);
  await b.cdn.ler('flags.json');
  assert.deepEqual(b.pedidos.map((p) => p.fonte), [0, 1], 'sem cópia nenhuma, vai à reserva');
  b.pedidos.length = 0; b.agora += 23 * HORA;
  assert.deepEqual(await b.cdn.ler('flags.json'), FLAGS());
  assert.deepEqual(b.pedidos.map((p) => p.fonte), [0]);
  b.pedidos.length = 0; b.agora += 2 * HORA;
  await b.cdn.ler('flags.json');
  assert.deepEqual(b.pedidos.map((p) => [p.fonte, p.headers['if-none-match']]), [[0, undefined], [1, '"a"']], 'a ETag só vai para a fonte que a deu');
  b.fora.add(1); b.agora += 100 * HORA;
  assert.deepEqual(await b.cdn.ler('flags.json'), FLAGS(), 'sem internet vale a guardada');
});

test('CDN: resposta estragada e arquivo estragado não derrubam nem apagam o que valia', async () => {
  const b = bancada();
  await b.cdn.ler('flags.json');
  b.etag = '"x"';
  for (const corpo of ['<html>', '{}', '{"v":2,"flags":[]}', 'x'.repeat(3 * 1024 * 1024)]) {
    b.corpo = corpo;
    // eslint-disable-next-line no-await-in-loop -- um por vez, na mesma cópia
    assert.deepEqual(await b.cdn.ler('flags.json'), FLAGS());
  }
  fs.writeFileSync(path.join(b.pasta, 'flags.json'), '{"doc":');
  assert.equal(b.cdn.guardada('flags.json'), null);
  b.corpo = null;
  assert.deepEqual(await b.cdn.ler('flags.json'), FLAGS());
});

test('flags do painel: a conta do app dá o mesmo que a do servidor', async () => {
  const servidor = await import('../server/src/routes/flags.js');
  const linhas = [];
  for (const rollout of [0, 1, 25, 50, 99, 100]) for (const enabled of [0, 1]) for (const [min, max] of [[null, null], ['0.11.18', null], ['0.11.9', '0.11.17'], [null, '0.12.0']]) for (const platforms of [null, 'win32', 'win32,linux']) linhas.push({ key: `k${linhas.length}`, enabled, rollout, min_version: min, max_version: max, platforms });
  const regras = linhas.map((l) => ({ key: l.key, enabled: l.enabled === 1, rollout: l.rollout, min: l.min_version, max: l.max_version, platforms: l.platforms }));
  for (const versao of ['0.11.17', '0.11.18', '0.12.1']) for (const plataforma of ['win32', 'linux']) for (const codigo of ['pc-um-0001', 'pc-dois-0002']) {
    // eslint-disable-next-line no-await-in-loop -- casos em sequência
    assert.deepEqual(decidir(regras, { versao, plataforma, codigo }), await servidor.decidir(linhas, { version: versao, platform: plataforma, install: codigo }));
  }
  assert.deepEqual(decidir([null, { key: 'x' }, { key: 'y', enabled: true, rollout: 'x' }], { versao: '1.0.0', plataforma: 'linux', codigo: 'c' }), { y: false }, 'regra torta nunca liga nada');
  assert.deepEqual(decidir(undefined, {}), {});
});

test('flags do painel: ficam abaixo da escolha da pessoa, e a regra que some devolve o padrão', () => {
  const mudou = [];
  const f = createFlagsLocais({ ajustes: 'a', lerArquivo: () => JSON.stringify({ flags: { 'sync.lan': true } }), argv: ['--nexo-flag=ia.ferramentas'], aoMudar: (c) => mudou.push(c) });
  f.remotas({ 'sync.lan': false, 'ia.ferramentas': false, 'sync.automatico': false, estranha: true });
  assert.deepEqual(f.todas(), { 'app.utilityWorker': false, 'ia.ferramentas': true, 'sync.automatico': false, 'sync.lan': true, 'telemetry.etwStutterRing': true, 'telemetry.canalBinario': true, 'drivers.malha': true });
  f.aplicar({ 'app.utilityWorker': true });
  f.remotas({ 'app.utilityWorker': false });
  assert.deepEqual(f.todas(), { 'app.utilityWorker': true, 'ia.ferramentas': true, 'sync.automatico': true, 'sync.lan': true, 'telemetry.etwStutterRing': true, 'telemetry.canalBinario': true, 'drivers.malha': true });
  assert.deepEqual(mudou, [['sync.automatico'], ['app.utilityWorker'], ['sync.automatico']]);
});

test('código do sorteio: nasce uma vez e fica no PC', () => {
  const arquivo = path.join(bancada().pasta, 'sorteio');
  const codigo = codigoDoSorteio({ fs, arquivo });
  assert.match(codigo, /^[0-9a-f-]{36}$/);
  assert.equal(codigoDoSorteio({ fs, arquivo }), codigo);
  assert.match(codigoDoSorteio({ fs: { readFileSync() { throw new Error('x'); }, mkdirSync() { throw new Error('x'); } }, arquivo }), /^[0-9a-f-]{36}$/);
});

test('biblioteca: o placar por classe feito no app dá o mesmo que o do servidor', async () => {
  const { bayesScore } = await import('../server/src/routes/test-library.js');
  const itens = [
    { hash: 'a', protocolo: 1, hw: { amd: [3, 2, 1], intel: [5, 1, 2] } }, { hash: 'b', protocolo: 2, hw: { amd: [20, 1, 1], intel: [20, 19, 1] } },
    { hash: 'c', protocolo: 3, hw: { outro: [2, 2, 1] } }, { hash: 'd', protocolo: 4 }
  ];
  const ponto = (classe, item) => { const v = Object.values(item.hw); const [r, d] = item.hw[classe] || [0, 0]; return Math.round(1000 * bayesScore({ runsAll: v.reduce((s, x) => s + x[0], 0), decisiveAll: v.reduce((s, x) => s + x[1], 0), runsHw: r, decisiveHw: d })) / 1000; };
  for (const classe of ['amd', 'intel', 'nenhuma']) {
    const lista = ordenar(itens, classe);
    assert.deepEqual(lista.map((i) => i.hash), itens.slice(0, 3).sort((x, y) => ponto(classe, y) - ponto(classe, x)).map((i) => i.hash), classe);
    for (const item of lista) assert.equal(item.score, ponto(classe, itens.find((i) => i.hash === item.hash)));
  }
});

test('biblioteca: com a CDN não chama o servidor, e a revogação vale; sem ela, chama', async () => {
  const pedidos = []; const removidos = [];
  const base = {
    cloud: { testLibrary: async (metodo, rota) => { pedidos.push(rota); return { itens: [], revogados: [] }; } }, composer: { validar: () => ({ ok: false }) }, hw: () => 'win32|amd|c16',
    cortex: { metodos: () => ({ itens: [{ hash: 'r' }], catalogo: [] }), ajustarMetodos: ({ remover }) => removidos.push(...remover), adotarMetodo: () => true }
  };
  const r = await createTestLibraryClient({ ...base, lista: async () => ({ v: 1, itens: [{ hash: 'n', protocolo: {}, hw: { 'win32|amd|c16': [1, 1, 1] } }], revogados: ['r'] }) }).sincronizar();
  assert.deepEqual([pedidos, removidos, r.recusados, r.revogados], [[], ['r'], 1, 1], 'o método continua sendo conferido aqui');
  await createTestLibraryClient({ ...base, lista: async () => null }).sincronizar();
  await createTestLibraryClient({ ...base, lista: async () => { throw new Error('x'); } }).sincronizar();
  assert.equal(pedidos.length, 2);
});
