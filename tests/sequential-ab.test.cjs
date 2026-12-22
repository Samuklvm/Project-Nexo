/*
 * 0.11.18, A13: o A/B sequencial. O que importa provar: olhar a cada amostra não passa de 5% de falso positivo (também
 * com pausas), o CUPED encurta o teste, e a conta não depende da unidade nem do peso da covariável.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/cortex/sequential-ab.js');

/** Normal com semente: o teste dá sempre o mesmo resultado. */
function sorteio(semente) {
  let s = semente;
  const u = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}
/** Um experimento olhado a cada amostra. rho = quanto a covariável explica; sessao = pausa a cada tantas amostras. */
function rodar(normal, { mu = 0, rho = 0.7, cuped = true, sessao = 0, ...opcoes }) {
  const e = A.criar({ maxAmostras: 300, ...opcoes });
  let r = null;
  for (let i = 1; !r || r.veredito === 'medindo'; i += 1) {
    const x = normal();
    A.somar(e, { d: mu + rho * x + Math.sqrt(1 - rho * rho) * normal(), x: cuped ? x : 0 });
    r = A.ler(e);
    if (sessao && i % sessao === 0) A.novaSessao(e);
  }
  return r;
}
const varias = (n, opcoes, semente = 7) => { const normal = sorteio(semente); return Array.from({ length: n }, () => rodar(normal, opcoes)); };
const decidiu = (r) => r.veredito === 'melhor' || r.veredito === 'pior';
const media = (lista) => lista.reduce((t, r) => t + r.n, 0) / lista.length;

test('ajuste que não faz nada: no máximo 5% de falso positivo olhando a cada amostra, com ou sem pausas', () => {
  for (const caso of [{}, { cuped: false }, { sessao: 25 }, { rho: 0.95 }]) {
    const falsos = varias(1500, caso).filter(decidiu).length / 1500;
    assert.ok(falsos <= 0.05, `${JSON.stringify(caso)}: ${(falsos * 100).toFixed(1)}%`);
  }
});

test('ajuste que funciona: decide certo, e o CUPED precisa de bem menos amostras', () => {
  const sem = varias(300, { mu: 0.3, cuped: false });
  const com = varias(300, { mu: 0.3 });
  assert.ok(com.filter((r) => r.veredito === 'melhor').length >= 297);
  assert.ok(media(com) < media(sem) * 0.65, `${media(com).toFixed(0)} contra ${media(sem).toFixed(0)} amostras`);
  assert.ok(varias(100, { mu: -0.8 }).every((r) => r.veredito === 'pior'));
});

test('a unidade da medida e o peso da covariável não mudam a evidência', () => {
  const normal = sorteio(3);
  const [a, b] = [A.criar(), A.criar()];
  for (let i = 0; i < 40; i += 1) {
    const x = normal(); const d = 0.2 + normal();
    A.somar(a, { d, x }); A.somar(b, { d: 1000 * (d + 5 * x), x });
  }
  const [ra, rb] = [A.ler(a), A.ler(b)];
  assert.ok(Math.abs(ra.e / rb.e - 1) < 1e-6);
  assert.ok(Math.abs(ra.efeito * 1000 - rb.efeito) < 1e-6);
});

test('sem diferença que importe: diz "igual" quando a faixa inteira cabe no efeito mínimo', () => {
  const r = varias(60, { mu: 0, minEfeito: 0.5 });
  assert.ok(r.filter((x) => x.veredito === 'igual').length >= 55);
  for (const x of r.filter((y) => y.veredito === 'igual')) assert.ok(x.ic[0] > -0.5 && x.ic[1] < 0.5);
});

test('a faixa do efeito contém o valor de verdade em pelo menos 95% dos casos', () => {
  const normal = sorteio(11); let dentro = 0;
  for (let k = 0; k < 400; k += 1) {
    const e = A.criar({ maxAmostras: 1000 });
    for (let i = 0; i < 40; i += 1) { const x = normal(); A.somar(e, { d: 0.4 + x + normal(), x }); }
    const { ic } = A.ler(e);
    if (ic[0] <= 0.4 && ic[1] >= 0.4) dentro += 1;
  }
  assert.ok(dentro / 400 >= 0.95);
});

test('pausar e retomar: o estado vai e volta por JSON, e as sessões se multiplicam', () => {
  const normal = sorteio(5);
  const serie = Array.from({ length: 24 }, () => ({ d: 0.6 + normal(), x: normal() }));
  const [uma, outra] = [A.criar(), A.criar()];
  serie.slice(0, 12).forEach((p) => A.somar(uma, p));
  serie.slice(12).forEach((p) => A.somar(outra, p));
  let e = A.criar();
  serie.slice(0, 12).forEach((p) => A.somar(e, p));
  e = JSON.parse(JSON.stringify(A.novaSessao(e)));
  serie.slice(12).forEach((p) => A.somar(e, p));
  assert.ok(Math.abs(A.ler(e).e / (A.ler(uma).e * A.ler(outra).e) - 1) < 1e-9);
  assert.equal(A.ler(e).n, 24);
  assert.equal(A.ler(e).ic, null);
});

test('sessões que se contradizem não viram adoção', () => {
  const e = A.criar();
  for (const sinal of [1, -1]) { for (let i = 0; i < 30; i += 1) A.somar(e, { d: sinal * (5 + (i % 3)) }); A.novaSessao(e); }
  assert.equal(A.ler(e).veredito, 'inconclusivo');
});

test('casos de borda: leitura falha não conta, tudo igual não é evidência, opção errada é recusada', () => {
  const e = A.criar({ maxAmostras: 5 });
  assert.equal(A.somar(e, { d: NaN }), false);
  assert.equal(A.somar(e, { d: 1, x: Infinity }), false);
  assert.equal(A.somar(e), false);
  assert.deepEqual(A.ler(e), { veredito: 'medindo', e: 1, n: 0, efeito: null, ic: null });
  for (let i = 0; i < 5; i += 1) A.somar(e, { d: 0 });
  assert.deepEqual([A.ler(e).veredito, A.ler(e).e], ['inconclusivo', 1]);
  const preso = A.criar(); // x igual em todos os pares se confunde com o efeito
  for (let i = 0; i < 20; i += 1) A.somar(preso, { d: 3 + (i % 2), x: 1 });
  assert.equal(A.ler(preso).veredito, 'medindo');
  const certo = A.criar(); // sem ruído nenhum: a evidência não vira NaN nem Infinity
  for (let i = 0; i < 100; i += 1) A.somar(certo, { d: 2 });
  assert.equal(A.ler(certo).veredito, 'melhor');
  assert.ok(Number.isFinite(A.ler(certo).e));
  for (const ruim of [{ alfa: 0 }, { alfa: 1 }, { g: 0 }, { maxAmostras: 1 }, { minEfeito: -1 }]) assert.throws(() => A.criar(ruim), RangeError);
});
