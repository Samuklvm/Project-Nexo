// 0.11.19 (itens 63 e 64): o teste A/B que continua de onde parou e os 10 s de conferência antes de medir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Lab, CONSENT, fakeSystem } = require('./lab.comum.cjs');
const Ab = require('../src/cortex/sequential-ab.js');
const Salas = require('../src/cortex/salas.cjs');

/** Um PC em que o minstate=100 rende `ganho`, com ruído de `ruido` por medição. */
function pc({ ganho = 0, ruido = 0.02, semente = 11, carga = () => 5, env = 'drv-1', original = 5 } = {}) {
  let s = semente;
  const acaso = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const normal = () => Math.sqrt(-2 * Math.log(acaso() || 1e-9)) * Math.cos(2 * Math.PI * acaso());
  const ordem = [];
  const { system, state } = fakeSystem();
  const { apply, readConfig, preflight } = system;
  Object.assign(system, {
    readConfig: async () => ({ ...await readConfig(), minstate: original }),
    preflight: async () => ({ ...await preflight(), env }),
    apply: async (c) => { ordem.push('liga'); return apply(c); },
    bench: async () => { state.t += 1200; ordem.push('mede'); return 100 * (state.config.minstate === 100 ? 1 + ganho : 1) * (1 + normal() * ruido); },
    load: async () => { ordem.push('carga'); return carga(state.t); }
  });
  return { system, state, ordem };
}
const opcoes = (extra = {}) => ({ consent: CONSENT, onlyKnobs: ['minstate'], maxArms: 1, combos: 0, allowRisk: 'baixo', ...extra });
/** O que a memória eterna faz entre uma rodada e outra: só acréscimo, em JSON, conferido na volta. */
const guardarEler = (registros, antes, result) => {
  const delta = Salas.labDelta(antes, Lab.sanitizeMemory(result.evidence, result.tabu));
  if (delta) registros.push({ id: registros.length + 1, data: JSON.parse(JSON.stringify({ origem: 'cortex', ...delta })) });
  const f = Salas.labFold(registros);
  return Lab.sanitizeMemory(f.evidence, f.tabu);
};
/** Cancela depois de `n` pares medidos, como quando a pessoa volta ao PC. */
const cortarEm = (n) => { const signal = { cancelled: false }; let vistos = 0; return { signal, emit: (e) => { if (e.type === 'trial') { vistos += 1; if (vistos === n) signal.cancelled = true; } } }; };
const provaDe = (memoria) => Object.entries(memoria.evidence).map(([key, item]) => ({ key, item, p: item.ab?.geral })).find((x) => x.p);

test('a pessoa volta no meio: os pares ficam e a próxima janela continua o mesmo ajuste, multiplicando a prova', async () => {
  const registros = [];
  const um = await Lab.run(pc({ ganho: 0.02 }).system, opcoes({ ...cortarEm(3), limits: { screenPairs: 6, pairs: 6 } }));
  assert.equal(um.status, 'cancelled');
  assert.match(um.log.at(-2).message, /continua daqui/);
  let memoria = guardarEler(registros, { evidence: {}, tabu: [] }, um);
  const { key, item, p } = provaDe(memoria);
  assert.equal(item.n, 0, 'o teste não terminou: não conta como testado');
  assert.equal(p.cortado, true);
  assert.equal(p.st.s.n, 3, 'só o par do meio se perde');
  const antes = Ab.ler(p.st);

  const dois = await Lab.run(pc({ ganho: 0.02, semente: 99 }).system, opcoes({ evidence: memoria.evidence, tabu: memoria.tabu, ...cortarEm(4), limits: { screenPairs: 6, pairs: 6 } }));
  assert.ok(dois.log.some((l) => /Continuando de onde parou: .*3 comparações/.test(l.message)), dois.log.map((l) => l.message).join('\n'));
  memoria = guardarEler(registros, memoria, dois);
  const depois = memoria.evidence[key].ab.geral;
  assert.deepEqual([depois.st.fechadas.length, depois.st.s.n, Ab.ler(depois.st).n], [1, 4, 7]);
  const soDeAgora = Ab.criar(depois.st); Object.assign(soDeAgora.s, depois.st.s);
  assert.ok(Math.abs(Ab.ler(depois.st).e - antes.e * Ab.ler(soDeAgora).e) < 1e-9, 'o e-valor é o produto das duas janelas');
});

test('o teste cortado vem antes de qualquer ideia nova', () => {
  const baseline = { perfepp: 33, boostmode: 1, minstate: 5 };
  const st = Ab.criar(); Ab.somar(st, { d: 0.01 });
  const evidence = { 'minstate=50': { n: 0, mean: 0, ab: { geral: { st, de: 'minstate:5', env: 'drv-1', at: 1000, cortado: true } } } };
  const escolher = (extra) => Lab.chooseCandidates({ baseline, count: 1, evidence, envTag: 'drv-1', now: 2000, ...extra })[0];
  assert.equal(escolher().key, 'minstate=50');
  assert.equal(escolher().resumed, true);
  for (const [porque, extra] of [['driver novo', { envTag: 'drv-2' }], ['outro objetivo', { goal: 'jogos' }], ['o valor original mudou', { baseline: { ...baseline, minstate: 10 } }], ['velho demais', { now: 40 * 86400e3 }]]) assert.ok(!escolher(extra).resumed, porque);
});

test('com outro driver ou outro valor de partida, a prova recomeça do zero', async () => {
  const um = await Lab.run(pc().system, opcoes({ ...cortarEm(3), limits: { screenPairs: 6 , pairs: 6 } }));
  const key = Object.keys(um.evidence)[0];
  for (const muda of [{ env: 'drv-2' }, { original: 10 }]) {
    const dois = await Lab.run(pc(muda).system, opcoes({ evidence: um.evidence, ...cortarEm(2), limits: { screenPairs: 6, pairs: 6 } }));
    const p = dois.evidence[key]?.ab?.geral || Object.values(dois.evidence).find((e) => e.ab?.geral.de !== 'minstate:5')?.ab.geral;
    assert.equal(p.st.fechadas.length, 0, JSON.stringify(muda));
  }
});

test('um ganho que cada janela sozinha não prova aparece na soma delas', async () => {
  let memoria = { evidence: {}, tabu: [] };
  const registros = [];
  let achou = null;
  let sozinhas = 0;
  for (let i = 0; i < 12 && !achou; i += 1) {
    const r = await Lab.run(pc({ ganho: 0.05, ruido: 0.03, semente: 1000 + i * 77 }).system, opcoes({ evidence: memoria.evidence, tabu: memoria.tabu, ...cortarEm(3), limits: { screenPairs: 4, pairs: 4 } }));
    const p = Object.values(r.evidence).map((e) => e.ab?.geral).find(Boolean);
    const so = Ab.criar(p.st); Object.assign(so.s, p.st.s);
    if (Ab.ler(so).veredito === 'melhor') sozinhas += 1;
    if (Ab.ler(p.st).veredito === 'melhor') achou = { i, p };
    memoria = guardarEler(registros, memoria, r);
  }
  assert.ok(achou, 'a soma decide');
  assert.equal(sozinhas, 0);
  // Na janela seguinte, sem corte, o teste para no primeiro bloco e o resultado é da soma.
  const fim = await Lab.run(pc({ ganho: 0.05, ruido: 0.03, semente: 5 }).system, opcoes({ evidence: memoria.evidence, tabu: memoria.tabu, limits: { screenPairs: 4, pairs: 4 } }));
  assert.equal(fim.arms[0].verdict, 'melhorou');
  assert.equal(fim.arms[0].pairsDone, 2);
  assert.ok(!fim.evidence[fim.arms[0].key].ab?.geral?.st.fechadas.length, 'prova usada não vale duas vezes');
});

test('um ajuste que não faz nada quase nunca passa, mesmo com muitas janelas somadas', () => {
  let s = 4242;
  const acaso = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const normal = () => Math.sqrt(-2 * Math.log(acaso())) * Math.cos(2 * Math.PI * acaso());
  let falsos = 0;
  for (let rodada = 0; rodada < 1500; rodada += 1) {
    const st = Ab.criar({ g: 1, maxAmostras: 80 });
    for (let janela = 0; janela < 16; janela += 1) {
      const ruido = 0.01 + acaso() * 0.03; // cada janela tem o seu
      if (Ab.cabe(st)) Ab.novaSessao(st);
      for (let i = 0; i < 1 + Math.floor(acaso() * 6); i += 1) Ab.somar(st, { d: normal() * ruido, x: normal() * 0.02 });
      if (['melhor', 'pior'].includes(Ab.ler(st).veredito)) { falsos += 1; break; }
    }
  }
  assert.ok(falsos / 1500 <= 0.05, `${falsos} de 1500`);
});

test('a carga é lida antes de ligar cada lado e com o mesmo plano nos dois', async () => {
  const { system, ordem } = pc();
  await Lab.run(system, opcoes({ limits: { screenPairs: 2, pairs: 2 } }));
  const testes = ordem.slice(ordem.indexOf('mede') + 1).join(' ');
  assert.doesNotMatch(testes, /liga carga/, 'nunca entre ligar o ajuste e medir');
  assert.match(testes, /carga liga mede/);
});

test('10 s de conferência: parado e oscilando pouco passa; subindo ou com outro programa ligando e desligando, não', () => {
  assert.equal(Lab.estavel([3, 4, 3, 5, 4, 3, 4, 5, 3, 4]), true);
  assert.equal(Lab.estavel([3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9]), true, 'subida pequena demais para importar');
  assert.equal(Lab.estavel([2, 5, 8, 9, 12, 15, 16, 20, 22, 25]), false);
  assert.equal(Lab.estavel([30, 26, 24, 20, 18, 15, 11, 9, 6, 4]), false);
  assert.equal(Lab.estavel([3, 60, 4, 55, 3, 58, 2, 61, 5, 57]), false);
  assert.equal(Lab.estavel([null, null, null, 4, 4, 4, 4, 4, 4, 4]), null, 'sem leitura não há o que dizer');
});

test('PC mudando: o Cortex sozinho desiste antes de mexer em qualquer coisa; com a pessoa, segue e avisa', async () => {
  const mudando = () => pc({ carga: (t) => (Math.floor(t / 1000) % 2 ? 60 : 2) });
  const so = mudando();
  const r = await Lab.run(so.system, opcoes());
  assert.deepEqual([r.status, r.guard, r.baseline, so.state.begun, so.ordem.includes('mede')], ['aborted', 'ocupado', null, false, false]);
  const junto = mudando();
  const p = await Lab.run(junto.system, { consent: CONSENT, maxArms: 1, combos: 0, allowRisk: 'baixo' });
  assert.equal(p.status, 'completed');
  assert.ok(p.log.some((l) => /Sigo mesmo assim/.test(l.message)));
  const depois = pc({ carga: (t) => (t < 9000 ? 40 - t / 300 : 4) }); // sossega na segunda janela
  assert.equal((await Lab.run(depois.system, opcoes())).status, 'completed');
});

test('prova estragada no disco não entra; a boa volta igual', () => {
  const st = Ab.criar(); for (const d of [0.01, 0.02, 0.015]) Ab.somar(st, { d }); Ab.novaSessao(st);
  st.fechadas[0].meia = Infinity;
  const limpa = (ab) => Lab.sanitizeMemory({ 'minstate=100': { n: 0, mean: 0, ab } }, []).evidence['minstate=100'].ab;
  const boa = { st: JSON.parse(JSON.stringify(st)), de: 'minstate:5', env: null, at: 5, cortado: true };
  assert.deepEqual(limpa({ geral: boa, inventado: boa }), { geral: { ...boa, st } });
  for (const ruim of [null, 'x', { geral: { ...boa, st: { ...st, s: { n: 1 } } } }, { geral: { ...boa, st: { ...st, fechadas: [{ n: 3, log: 'muito', efeito: 1, zz: 1 }] } } }, { geral: { ...boa, st: { ...st, alfa: 2 } } }, { geral: { ...boa, at: null } }]) assert.equal(limpa(ruim), undefined);
});
