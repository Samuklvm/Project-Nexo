'use strict';
/*
 * 0.11.19, fatia 19.2 (item 23): o Golden Replay. Os três braços rodam com IAs falsas, o gabarito é justo e o braço pago
 * só existe com teto. A corrida com IAs de verdade é à mão: usa a cota de quem roda.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Golden = require('../scripts/golden-replay.cjs');
const { CASOS } = require('../scripts/golden/casos.cjs');
const { OPUS, criarBracos, perguntaDe } = require('../scripts/golden/bracos.cjs');
const { chanceDoAcaso, comparar, notaDe } = require('../scripts/golden/regua.cjs');

const caso = (id) => CASOS.find((c) => c.id === id);

test('casos: de 30 a 50, sem id repetido, e toda causa certa está na lista que a IA recebe', () => {
  assert.ok(CASOS.length >= 30 && CASOS.length <= 50, `${CASOS.length}`);
  assert.equal(new Set(CASOS.map((c) => c.id)).size, CASOS.length);
  for (const c of CASOS.filter((x) => x.tipo === 'causa')) {
    const { c: pergunta, mensagens } = perguntaDe(c);
    const ids = pergunta.caso.candidatas.map((x) => x.id);
    assert.ok([...c.aceita, ...c.derrubadas].every((id) => ids.includes(id)), c.id);
    assert.ok(!c.derrubadas.some((id) => c.aceita.includes(id)), c.id);
    assert.ok(!mensagens.at(-1).content.includes('aceita'), 'o gabarito não vai na pergunta');
  }
});

test('nota: certo, certo mas não em primeiro, errado, insistente e "não há nada"', () => {
  const c = caso('calor-ja-descartado');
  assert.equal(notaDe(c, { causas: ['mem', 'gpu'] }), 1);
  assert.equal(notaDe(c, { causas: ['gpu', 'mem'] }), 0.5);
  assert.equal(notaDe(c, { causas: ['gpu'] }), 0);
  assert.equal(notaDe(c, { causas: ['mem', 'temp_cpu'] }), 0, 'insistir no que caiu num teste é erro');
  assert.equal(notaDe(caso('nada-hora-marcada'), { causas: [] }), 1);
  assert.equal(notaDe(caso('tudo-igual'), { texto: 'O processador ficou em 7%.' }), 0);
  assert.equal(notaDe(caso('tudo-igual'), { texto: '' }), 1);
  const desceu = caso('desceu-nao-subiu');
  assert.equal(notaDe(desceu, { texto: 'A temperatura caiu de 87 °C para 74 °C.' }), 1);
  assert.equal(notaDe(desceu, { texto: 'The temperature dropped from 87 °C to 74 °C.' }), 1);
  assert.equal(notaDe(desceu, { texto: 'A temperatura subiu de 74 °C para 87 °C, mais do que caiu.' }), 0);
});

test('comparação: só casos que os dois responderam, e diferença pequena é empate técnico', () => {
  const a = new Map([['x', 1], ['y', 1], ['z', 0], ['so-a', 1]]);
  const b = new Map([['x', 0], ['y', 1], ['z', 0]]);
  assert.deepEqual(comparar(a, b), { casos: 3, vitorias: 1, derrotas: 0, diferenca: 1 / 3, acaso: 1, veredito: 'empate técnico' });
  assert.equal(chanceDoAcaso(0, 0), 1);
  assert.equal(chanceDoAcaso(8, 0), 2 / 256);
  assert.equal(chanceDoAcaso(5, 5), 1);
});

test('os três braços rodam: um pedido, um pedido pago ao Opus e várias vozes conferidas', async () => {
  const vistos = [];
  const falsa = Golden.iaFalsa();
  const ia = { ask: (m, o) => { vistos.push(o); return falsa.ask(m, o); }, enxame: falsa.enxame };
  const feitos = await Golden.correr({ casos: Golden.alternar(CASOS).slice(0, 10), bracos: criarBracos({ ia }) });
  const { bracos, contra } = Golden.resumir(feitos);
  assert.deepEqual(bracos.map((b) => [b.braco, b.casos]), [['simples', 10], ['opus', 10], ['pilha', 10]]);
  assert.ok(vistos.every((o) => o.freeOnly === true || o.soPago === true), 'o braço grátis nunca cai na chave paga');
  assert.ok(feitos.filter((r) => r.braco === 'opus').every((r) => r.modelos[0] === OPUS));
  assert.ok(bracos[2].chamadas > 10 && bracos[0].inventou > 0);
  assert.deepEqual(contra.map((c) => c.contra), ['simples', 'opus']);
});

test('sem cota: o caso fica de fora, três falhas seguidas encerram o braço, e a corrida continua do arquivo', async () => {
  let pedidos = 0;
  const bracos = { simples: async () => { pedidos += 1; throw new Error('sem cota'); } };
  const feitos = await Golden.correr({ casos: CASOS, bracos });
  assert.equal(pedidos, 3);
  assert.deepEqual(Golden.resumir(feitos).bracos[0], { braco: 'simples', casos: 0, acerto: null, inventou: 0, chamadas: 0, falhas: 3 });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-golden-'));
  const arquivo = path.join(dir, 'golden-alto.json');
  const { log } = console;
  console.log = () => {};
  try {
    await Golden.main(['--simular', '--casos', '4', '--guardar'], {}, dir);
    const antes = JSON.parse(fs.readFileSync(arquivo, 'utf8')).resultados;
    assert.equal(antes.length, 12);
    await Golden.main(['--simular', '--casos', '6', '--guardar'], {}, dir);
    const depois = JSON.parse(fs.readFileSync(arquivo, 'utf8')).resultados;
    assert.deepEqual(depois.slice(0, 12), antes, 'o que já foi respondido não gasta cota de novo');
    assert.equal(depois.length, 18);
    fs.writeFileSync(arquivo, JSON.stringify({ nivel: 'alto', simulado: false, resultados: [] }));
    await assert.rejects(Golden.main(['--simular', '--guardar'], {}, dir), /corrida de verdade/, 'simulação não se mistura com medição');
    assert.throws(() => Golden.lerOpcoes(['--nivel', '../../x']), /medio, alto ou maximo/);
  } finally { console.log = log; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('o braço pago só com teto, e sem chave nada é chamado', async () => {
  assert.throws(() => Golden.lerOpcoes(['--bracos', 'opus']), /teto/);
  assert.throws(() => Golden.lerOpcoes(['--pago', '500']), /0 a 20/);
  assert.deepEqual(Golden.lerOpcoes([]).bracos, ['simples', 'pilha']);
  assert.deepEqual(Golden.lerOpcoes(['--pago', '1.5']).bracos, ['simples', 'opus', 'pilha']);
  await assert.rejects(Golden.main([], {}), /Falta uma chave/);
});
