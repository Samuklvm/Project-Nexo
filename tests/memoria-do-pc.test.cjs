/*
 * Memória (0.11.20, item 65): quem só acumula é achado, quem sobe e desce não; a memória de espera só é solta com quase
 * nada livre e nunca com o jogo na frente. O Windows de verdade: sensor-host/testes/memoria-real.cjs e
 * privilege-host/testes/memoria-real.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PASSO_MS, createVazamentos } = require('../electron/memoria/vazamentos.cjs');
const { createLinux, doColetor } = require('../electron/memoria/leitura.cjs');
const { createEspera, precisaLimpar } = require('../electron/perf/memoria-de-espera.cjs');
const Deep = require('../src/deep-analysis.js');

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const HORAS = 6; // leituras em uma hora
/** Leituras a cada dez minutos; `programas(i)` diz quem apareceu na i-ésima. */
function observar(total, programas) {
  let em = 1e12;
  const v = createVazamentos({ agora: () => em });
  for (let i = 0; i < total; i += 1) { em = 1e12 + i * PASSO_MS; v.anotar({ memoria: {}, programas: programas(i) }); }
  return { v, passar: (ms) => { em += ms; } };
}
const um = (extra) => ({ pid: 10, inicio: '5', nome: 'launcher', itens: 900, propria: 300 * MB, desenho: 50, janelas: 50, maxItens: null, ...extra });

test('memória que só sobe: achada, com o começo, o agora e o tempo', () => {
  const { v } = observar(4 * HORAS + 1, (i) => [um({ propria: (1000 + i * 100 + (i % 3) * 30) * MB })]);
  const [a] = v.achados();
  assert.deepEqual([a.nome, a.tipo, a.horas, a.de, a.limite, a.restam], ['launcher', 'memoria', 4, 1000 * MB, null, null]);
  assert.equal(v.achados().length, 1);
});

test('navegador que sobe e desce, jogo que carrega e para, e programa recém-aberto não entram', () => {
  const serra = observar(6 * HORAS, (i) => [um({ propria: (1500 + (i % 8) * 400) * MB })]);
  assert.deepEqual(serra.v.achados(), []);
  const carregou = observar(4 * HORAS, (i) => [um({ propria: Math.min(8, 1 + i) * GB })]);
  assert.deepEqual(carregou.v.achados(), []);
  const novo = observar(8, (i) => [um({ propria: (1 + i) * GB })]);
  assert.deepEqual(novo.v.achados(), []);
  const pequeno = observar(4 * HORAS, (i) => [um({ propria: (100 + i * 10) * MB })]);
  assert.deepEqual(pequeno.v.achados(), [], 'subiu, mas ninguém sente 300 MB');
});

test('número de processo reaproveitado é outro programa', () => {
  const { v } = observar(4 * HORAS, (i) => [um({ inicio: String(i), propria: (1 + i) * GB })]);
  assert.deepEqual(v.achados(), []);
});

test('objetos de desenho: diz quando chega aos 10 mil do Windows', () => {
  const { v } = observar(3 * HORAS + 1, (i) => [um({ desenho: 1000 + i * 350, propria: null })]);
  const [a] = v.achados();
  assert.deepEqual([a.tipo, a.limite, a.agora], ['desenho', 10000, 7300]);
  assert.ok(a.restam > 1 && a.restam < 2, `restam ${a.restam}`);
});

test('no Linux o limite é o do próprio programa', () => {
  const { v } = observar(3 * HORAS + 1, (i) => [um({ itens: 300 + i * 30, maxItens: 1024 })]);
  assert.deepEqual([v.achados()[0].tipo, v.achados()[0].limite], ['itens', 1024]);
  const folga = observar(3 * HORAS + 1, (i) => [um({ itens: 300 + i * 30, maxItens: 524288 })]);
  assert.deepEqual(folga.v.achados(), []);
});

test('programa fechado some dos achados, e um buraco curto na leitura não', () => {
  const { v, passar } = observar(4 * HORAS, (i) => (i === 9 ? [] : [um({ propria: (1000 + i * 100) * MB })]));
  assert.equal(v.achados().length, 1);
  passar(3 * PASSO_MS);
  assert.deepEqual(v.achados(), []);
});

test('vários processos do mesmo programa viram um achado, o pior', () => {
  const { v } = observar(4 * HORAS, (i) => [um({ propria: (1000 + i * 60) * MB }), um({ pid: 11, propria: (1000 + i * 200) * MB }), um({ pid: 12, nome: 'quieto' })]);
  assert.deepEqual(v.achados().map((a) => [a.nome, a.agora]), [['launcher', (1000 + 23 * 200) * MB]]);
});

test('a linha do coletor é conferida, e o que ele não leu vira null', () => {
  const r = doColetor(JSON.stringify({ memoria: { total: 16 * GB, livre: null, espera: -1 }, programas: [{ pid: 7, nome: 'a\nb', inicio: '134', itens: 5, propria: 9 }, { pid: 'x', nome: 'ruim' }, null] }));
  assert.deepEqual(r.memoria, { total: 16 * GB, livre: null, espera: null, modificada: null, prometida: null, limite: null });
  assert.deepEqual(r.programas, [{ pid: 7, nome: 'a b', inicio: '134', itens: 5, propria: 9, desenho: null, janelas: null, maxItens: null }]);
  for (const ruim of ['', '{}', 'null', undefined]) assert.equal(doColetor(ruim), null);
});

test('Linux: memória, itens abertos e o limite de cada programa, sem root', async () => {
  const arquivos = {
    '/proc/meminfo': 'MemTotal:       16000000 kB\nMemFree:         1000 kB\nCached:          5000 kB\nSReclaimable:    500 kB\nDirty:           8 kB\nCommitted_AS:    900 kB\nCommitLimit:     9000 kB\n',
    '/proc/20/status': 'Name:\tmeu app\nRssAnon:\t  300000 kB\nVmSwap:\t   1000 kB\n', '/proc/20/stat': `20 (meu app) x) S ${Array.from({ length: 18 }, (_, i) => i).join(' ')} 777 0`,
    '/proc/20/limits': 'Limit                     Soft Limit           Hard Limit           Units\nMax open files            1024                 524288               files\n',
    '/proc/30/status': 'Name:\tpequeno\nRssAnon:\t  30 kB\n', '/proc/30/stat': '30 (pequeno) S 1', '/proc/2/status': 'Name:\tkthreadd\n'
  };
  const pastas = { '/proc': ['2', '20', '30', 'meminfo'], '/proc/20/fd': ['0', '1', '2'] };
  const falha = async () => { throw new Error('ENOENT'); };
  const r = await createLinux({ fs: { readFile: async (f) => arquivos[f] ?? falha(), readdir: async (d) => pastas[d] ?? falha() } })();
  assert.deepEqual(r.memoria, { total: 16000000 * 1024, livre: 1000 * 1024, espera: 5500 * 1024, modificada: 8192, prometida: 900 * 1024, limite: 9000 * 1024 });
  assert.deepEqual(r.programas, [{ pid: 20, nome: 'meu app', inicio: '777', itens: 3, propria: 301000 * 1024, desenho: null, janelas: null, maxItens: 1024 }]);
});

test('a espera só é solta com quase nada livre e muita coisa guardada', () => {
  assert.equal(precisaLimpar({ total: 16 * GB, livre: 0.3 * GB, espera: 6 * GB }), true);
  assert.equal(precisaLimpar({ total: 16 * GB, livre: 2 * GB, espera: 9 * GB }), false, 'há folga');
  assert.equal(precisaLimpar({ total: 16 * GB, livre: 0.3 * GB, espera: 2 * GB }), false, 'a memória está em uso de verdade');
  assert.equal(precisaLimpar({ total: 64 * GB, livre: 2 * GB, espera: 40 * GB }), false, '2 GB livres bastam em qualquer PC');
  assert.equal(precisaLimpar({ total: 16 * GB, livre: null, espera: 6 * GB }), false, 'sem leitura, nada');
});

test('com o jogo na frente a espera nunca é solta, e há um intervalo entre duas vezes', async () => {
  const cheia = { total: 16 * GB, livre: 0.2 * GB, espera: 8 * GB };
  let em = 0; let pedidos = 0; let naFrente = null;
  const e = createEspera({ ligada: () => true, jogoNaFrente: () => naFrente, agora: () => em, limpar: async () => { pedidos += 1; return { limpou: true, antes: { livre: GB }, depois: { livre: 7 * GB } }; } });
  assert.equal(await e.cuidar({ memoria: cheia, frente: 50 }, 50), 0, 'o jogo é o programa da frente');
  assert.equal(await e.cuidar({ memoria: cheia, frente: null }, 50), 0, 'não deu para saber quem está na frente');
  naFrente = true;
  assert.equal(await e.cuidar({ memoria: cheia, frente: 51 }, 50), 0, 'outro processo do mesmo jogo');
  assert.equal(pedidos, 0);
  naFrente = false;
  assert.equal(await e.cuidar({ memoria: cheia, frente: 51 }, 50), 6 * GB);
  em = 9 * 60000;
  assert.equal(await e.cuidar({ memoria: cheia, frente: 51 }, 50), 0);
  em = 11 * 60000;
  assert.equal(await e.cuidar({ memoria: cheia, frente: 51 }, 50), 6 * GB);
  assert.equal(pedidos, 2);
  const semServico = createEspera({ ligada: () => true, limpar: async () => { throw new Error('ausente'); } });
  assert.equal(await semServico.cuidar({ memoria: cheia, frente: 51 }, 50), 0);
});

test('o achado vira frase na Análise profunda, e perto do limite pesa mais', () => {
  const profile = { cpu: {}, os: {}, board: {}, disks: [], memory: {}, gpus: [], network: [] };
  const achar = (inchando) => Deep.buildFindings({ profile, health: { events: {}, inchando }, now: Date.parse('2026-12-23') }).filter((f) => f.id.startsWith('incha-'));
  const [desenho, memoria] = achar([{ nome: 'launcher', tipo: 'memoria', de: GB, agora: 4 * GB, horas: 5.2, limite: null, restam: null }, { nome: 'painel', tipo: 'desenho', de: 1000, agora: 9000, horas: 3, limite: 10000, restam: 1.2 }]);
  assert.equal(memoria.title, 'launcher só aumenta o uso de memória');
  assert.deepEqual(memoria.evidence, ['Observado por 5 horas', 'Memória: de 1,0 GB para 4,0 GB']);
  assert.notEqual(memoria.level ?? memoria.severity, desenho.level ?? desenho.severity);
  assert.match(desenho.evidence.join(' | '), /9\.000.*10\.000.*cerca de 1 hora/);
  assert.deepEqual(achar(undefined), []);
});

test('o serviço confere a mesma conta do app', () => {
  const doApp = fs.readFileSync(path.join(__dirname, '..', 'electron', 'perf', 'memoria-de-espera.cjs'), 'utf8');
  const doServico = fs.readFileSync(path.join(__dirname, '..', 'privilege-host', 'ContaDeMemoria.cs'), 'utf8');
  assert.match(doApp, /total \/ 20, 1\.5 \* GB\) && espera >= total \* 0\.3/);
  assert.match(doServico, /total \/ 20, 1536L << 20\) && espera >= total \/ 10 \* 3/);
});
