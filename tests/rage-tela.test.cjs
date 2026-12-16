/*
 * 0.11.18 · fatia 18.1b — a parte da tela do Motor RAGE: time-slicing e coalescência (11), degradação adaptativa de
 * 16,67 ms e 0 fps parado (12), janela de virtualização (9), cache em 3 níveis (13) e as ligações no app.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../src/runtime/frame-governor.js');
const { janela } = require('../src/ui/viewport-freeze.js');
const { createCache3N } = require('../src/runtime/cache-3n.js');
const Lttb = require('../src/ui/lttb.js');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

test('time-slicing: trabalho longo vira fatias de no máximo ~4 ms e devolve a vez entre elas', async () => {
  let cedidas = 0;
  let feitos = 0;
  const r = await G.fatiar(function* () {
    for (let i = 0; i < 400000; i += 1) { feitos += Math.sqrt(i) > -1 ? 1 : 0; yield; }
  }(), { ceder: async () => { cedidas += 1; } });
  assert.equal(feitos, 400000);
  assert.ok(r.fatias >= 1);
  assert.equal(cedidas, r.fatias - 1);
  assert.ok(r.maiorFatiaMs < 16.67, `maior fatia ${r.maiorFatiaMs} ms`);
  // função que diz se ainda tem trabalho; o orçamento nunca passa de 8 ms
  let k = 0;
  const f = await G.fatiar(() => { k += 1; return k < 10; }, { orcamentoMs: 50, ceder: async () => {} });
  assert.equal(k, 10);
  assert.ok(f.fatias >= 1);
  // cancelável
  const ctl = new AbortController();
  ctl.abort();
  assert.equal((await G.fatiar(() => true, { signal: ctl.signal })).fatias, 0);
});

test('orçamento p95/p99 < 16,67 ms com telemetria simulada a 100 Hz processada em fatias', async () => {
  const gov = G.criarGovernador();
  // 10 s de telemetria a 100 Hz (1.000 amostras), cada uma com um custo real de LTTB sobre a série acumulada.
  const serie = [];
  for (let s = 0; s < 1000; s += 1) {
    serie.push([s * 10, 50 + 40 * Math.sin(s / 15)]);
    const ini = performance.now();
    await G.fatiar([0].values(), { ceder: async () => {} });
    Lttb.lttb(serie, 300);
    gov.quadro(performance.now() - ini);
  }
  const st = gov.stats();
  assert.equal(st.quadros, 1000);
  assert.ok(st.p95 < G.ORCAMENTO_MS, `p95 ${st.p95}`);
  assert.ok(st.p99 < G.ORCAMENTO_MS, `p99 ${st.p99}`);
});

test('degradação: 3 quadros lentos seguidos reduzem (dpr 1,0); folga longa volta ao normal', () => {
  const mudancas = [];
  const gov = G.criarGovernador({ rapidos: 5, aoMudar: (n, antes) => mudancas.push(`${antes}>${n}`) });
  assert.equal(gov.dpr(), 1.25);
  gov.quadro(20); gov.quadro(20); gov.quadro(5); // lentos não seguidos
  assert.equal(gov.nivel(), 'normal');
  gov.quadro(20); gov.quadro(20); gov.quadro(20);
  assert.equal(gov.nivel(), 'reduzido');
  assert.equal(gov.dpr(), 1);
  for (let i = 0; i < 4; i += 1) gov.quadro(3);
  assert.equal(gov.nivel(), 'reduzido');
  gov.quadro(3);
  assert.equal(gov.nivel(), 'normal');
  assert.deepEqual(mudancas, ['normal>reduzido', 'reduzido>normal']);
  assert.equal(gov.quadro(Number.NaN), 'normal');
});

test('0 fps: minimizado ou jogo na frente param tudo até o último motivo sair', () => {
  const gov = G.criarGovernador();
  gov.pausar('oculto');
  gov.pausar('jogo');
  assert.equal(gov.parado(), true);
  assert.equal(gov.nivel(), 'parado');
  gov.retomar('oculto');
  assert.equal(gov.parado(), true);
  gov.retomar('jogo');
  assert.equal(gov.nivel(), 'normal');
  assert.deepEqual(gov.stats().motivos, []);
});

test('coalescência: várias chamadas no mesmo quadro viram uma, com os últimos argumentos', () => {
  const fila = [];
  const vistos = [];
  const c = G.coalescer((v) => vistos.push(v), (cb) => fila.push(cb));
  c(1); c(2); c(3);
  assert.equal(fila.length, 1);
  assert.equal(c.pendente(), true);
  fila.shift()();
  assert.deepEqual(vistos, [3]);
  c(4);
  fila.shift()();
  assert.deepEqual(vistos, [3, 4]);
});

test('virtualização: 10 mil linhas viram só as da janela (mais a sobra)', () => {
  const j = janela({ scrollTop: 32 * 5000, alturaVista: 640, alturaItem: 32, total: 10000, sobra: 5 });
  assert.equal(j.inicio, 4995);
  assert.equal(j.fim, 5025);
  assert.equal(j.antes, 4995 * 32);
  assert.equal(j.depois, (10000 - 5025) * 32);
  assert.deepEqual(janela({ total: 0 }), { inicio: 0, fim: 0, antes: 0, depois: 0 });
  const fimDaLista = janela({ scrollTop: 1e9, alturaVista: 600, alturaItem: 30, total: 100 });
  assert.equal(fimDaLista.fim, 100);
});

test('cache 3 níveis: RAM fresca, velha com revalidação, disco e origem única', async () => {
  let t = 0;
  let origem = 0;
  const gravados = [];
  const nivel2 = new Map([['b', { valor: 'B-disco', em: 0 }]]);
  const cache = createCache3N({
    now: () => t, frescoMs: 100, velhoMs: 1000,
    carregar: async (k) => { origem += 1; return `${k}-${origem}`; },
    nivel2: { get: async (k) => nivel2.get(k) || null, set: async (k, v, em) => { gravados.push([k, v, em]); } },
    nivel3: { get: async (k) => (k === 'c' ? { valor: 'C-hist', em: 0 } : null) }
  });
  const [a1, a2] = await Promise.all([cache.get('a'), cache.get('a')]);
  assert.equal(a1, 'a-1'); assert.equal(a2, 'a-1'); assert.equal(origem, 1);
  assert.deepEqual(gravados[0], ['a', 'a-1', 0]);
  t = 50;
  assert.equal(await cache.get('a'), 'a-1'); // fresco
  t = 500;
  assert.equal(await cache.get('a'), 'a-1'); // velho: serve na hora e revalida
  await new Promise((r) => setImmediate(r));
  assert.equal(origem, 2);
  assert.equal(await cache.get('a'), 'a-2');
  assert.equal(await cache.get('b'), 'B-disco'); // do nível 2
  assert.equal(await cache.get('c'), 'C-hist'); // do nível 3
  t = 5000;
  const s = cache.stats();
  assert.ok(s.nivel2 >= 1 && s.nivel3 >= 1 && s.velhos >= 1);
  // erro da origem na revalidação não apaga o que serve
  const erros = [];
  let falhar = false;
  const c2 = createCache3N({ now: () => t, frescoMs: 1, velhoMs: 1e6, carregar: async () => { if (falhar) throw new Error('caiu'); return 'ok'; }, aoErro: (e) => erros.push(e.message) });
  await c2.get('x');
  falhar = true;
  t += 10;
  assert.equal(await c2.get('x'), 'ok');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(erros, ['caiu']);
  assert.throws(() => createCache3N({}), /carregar/);
});

test('ligações no app: relógio, céu, gráficos, Ajustes, CSS e scripts', () => {
  const fx = ler('src/fx.js');
  assert.match(fx, /Nexo\.rage\.parado\(\)/);
  assert.match(fx, /Nexo\.rage\.quadro\(/);
  const sky = ler('src/sky.js');
  assert.match(sky, /new OffscreenCanvas\(size, size\)/);
  assert.match(sky, /NexoObjectPool\.createPool/);
  assert.match(sky, /Nexo\.rage\.dpr\(\)/);
  assert.match(ler('src/charts.js'), /NexoLttb\.lttb\(points, limit\)/);
  const html = ler('index.html');
  for (const src of ['src/runtime/object-pool.js', 'src/runtime/frame-governor.js', 'src/ui/viewport-freeze.js', 'src/runtime/frame-governor-app.js', 'src/ui/lttb.js']) {
    assert.ok(html.includes(`<script src="${src}"></script>`), src);
  }
  assert.ok(html.indexOf('src/runtime/frame-governor-app.js') < html.indexOf('src/fx.js'));
  // os cartões (.sheet, .cx-sec) congelam fora da tela sem precisar marcar cada um no HTML
  assert.ok(ler('src/runtime/frame-governor-app.js').includes("seletor: '[data-rage-congelar], .sheet, .cx-sec'"));
  assert.ok(html.includes('href="rage.css"'));
  assert.ok(require('../package.json').build.files.includes('rage.css'));
  assert.match(ler('rage.css'), /body\.rage-reduzido[\s\S]*backdrop-filter: none/);
  assert.match(html, /id="self-heap"/);
  const pt = require('../locales/pt-BR/settings.json');
  for (const k of ['settings.selfMeter.heap', 'settings.selfMeter.mode.normal', 'settings.selfMeter.mode.reduzido', 'settings.selfMeter.mode.parado']) assert.ok(pt[k], k);
});
