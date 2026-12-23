'use strict';
/*
 * 0.11.20, fatia 20.3: quem confere é outra IA, de outra família, que só vê as afirmações soltas e os dados crus. Uma
 * derrubada precisa apontar um dado que existe, e empate nunca é decidido por sorteio.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const March = require('../electron/ia/verify-march.cjs');
const Lentes = require('../electron/ia/verify-adversarial.cjs');
const Agenda = require('../src/cortex/agenda.cjs');

const mensagens = Agenda.pedidoAchado('Por que travou no Rascunho Secreto?', ['processador: 87%', 'disco: 12 ms']);
const ANCORAS = new Map([['ev:sensor:1', 'processador: 87%']]);

test('propor: uma frase com duas ideias vira duas afirmações, sem endereço e sem pergunta', () => {
  const p = March.propor('O processador subiu para 87% durante o jogo, mas o disco ficou livre o tempo todo [ev:sensor:1]. Será o driver? Foi rápido.');
  assert.deepEqual(p, [
    { frase: 0, texto: 'O processador subiu para 87% durante o jogo' }, { frase: 0, texto: 'o disco ficou livre o tempo todo.' }, { frase: 2, texto: 'Foi rápido.' }
  ]);
  assert.equal(March.propor('Subiu, e caiu.').length, 1, 'pedaço curto demais fica junto');
});

test('isolado: o conferente recebe os dados e as afirmações, nunca a pergunta nem quem respondeu', () => {
  const [, pedido] = March.pedido(['O disco demorou 12 ms. [ev:sensor:2]'], mensagens);
  assert.match(pedido.content, /\[ev:sensor:2\] disco: 12 ms/);
  assert.match(pedido.content, /1\. O disco demorou 12 ms\.\n/);
  assert.doesNotMatch(pedido.content, /Rascunho Secreto|modelo|outra IA/i);
  assert.match(March.pedido(['Fazia calor.'], [{ role: 'user', content: 'gpu 97%' }])[1].content, /gpu 97%/, 'pedido sem endereços vai inteiro');
});

test('parecer: lê X e REFUTED; derrubada com prova inventada não vale; empate não corta', () => {
  assert.deepEqual(March.lerParecer('Pensei.\n1 | OK\n**2 | X | 20 graus**\n9 | X', 2), [false, true]);
  assert.deepEqual(March.lerParecer(null, 2), [null, null]);
  assert.deepEqual(March.lerParecer('1 | UNABLE_TO_REFUTE\n2 | REFUTED | veja ev:sensor:1', 2, ANCORAS), [false, true]);
  assert.deepEqual(March.lerParecer('1 | X | veja ev:sensor:77', 1, ANCORAS), [null]);
  assert.deepEqual(March.derrubadasPor([[true, true], [false, true], [null, null]], 2), [1]);
});

test('quatro lentes: só três cortam; duas a duas fica, e a disputa aparece', () => {
  const t = true;
  const f = false;
  const r = Lentes.decidir([[t, t, f], [t, t, f], [t, f, f], [f, f, t]], 3);
  assert.deepEqual([[...r.fora], r.disputadas], [[0], [1]]);
  assert.deepEqual([...Lentes.decidir([[t], [t]], 1).fora], [], 'duas vozes só não cortam');
});

test('refutar: cada lente numa família nova; sem famílias novas, só quem respondeu fica de fora', async () => {
  const pedidos = [];
  const grupo = async (msgs, { evitar }) => {
    pedidos.push({ papel: msgs[0].content, evitar, texto: msgs[1].content });
    const livre = ['b', 'c'].find((x) => !evitar.includes(x));
    if (!livre) throw new Error('ocupados');
    return [{ texto: '1 | REFUTED | ev:sensor:1', familia: livre }];
  };
  const r = await Lentes.refutar(['O disco parou.'], mensagens, { grupo, evitar: ['a'], contexto: Lentes.situar(Date.UTC(2026, 11, 23, 15), Date.UTC(2026, 11, 22)) });
  assert.deepEqual([[...r.fora], r.ouvidas], [[0], 4]);
  assert.ok(pedidos.every((p) => p.evitar.includes('a')));
  assert.equal(new Set(pedidos.map((p) => p.papel)).size, 4);
  assert.match(pedidos[0].texto, /agora: 2026-12-23 15:00 \(UTC\)\n- o driver de vídeo mudou em 2026-12-22/);
  const erros = [];
  const nada = await Lentes.refutar(['x'], mensagens, { grupo: async () => { throw new Error('ocupados'); }, aoFalhar: (e) => erros.push(e.message) });
  assert.deepEqual([nada.fora.size, nada.ouvidas, erros], [0, 0, ['ocupados']]);
});
