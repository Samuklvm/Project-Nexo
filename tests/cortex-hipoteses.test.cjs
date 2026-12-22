'use strict';
/*
 * 0.11.19, fatia 19.1c: a IA sugere causas que o mapa não tem quando uma investigação termina sem resposta, e as
 * reflexões crescem em árvore (nível 1 → 2 → 3), sempre apontando para o que foi medido.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Arvore = require('../src/cortex/arvore.cjs');
const Mind = require('../src/cortex/mind.js');
const Relations = require('../src/cortex/relations.js');
const Cortex = require('../src/cortex/cortex.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const MIN = 60000;
const HORA = 60 * MIN;
const T0 = Date.UTC(2026, 11, 23, 15);
const abertas = [];
test.after(() => { for (const { memo, dir } of abertas) { memo.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } });

function pc(pensar) {
  const env = { t: T0, pedidos: [], logs: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-hip-'));
  const memo = createMemory({ dir, now: () => env.t });
  abertas.push({ memo, dir });
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32', rhythm: createRhythm(), now: () => env.t, idleSec: () => 1200, busy: () => false,
    gameInForeground: async () => false, onBattery: () => false, iaConnected: () => true, emit: () => {}, log: (e) => env.logs.push(e),
    pensar: async (m, o) => { env.pedidos.push(m[1].content); return pensar(m[1].content, o); }
  });
  const pensa = async () => {
    const antes = env.pedidos.length;
    env.t += 10 * MIN;
    await cortex.tick();
    for (let i = 0; i < 50 && env.pedidos.length === antes; i += 1) await new Promise((r) => { setTimeout(r, 1); });
    await new Promise((r) => { setTimeout(r, 5); });
  };
  return { env, cortex, memory: memo.memory, pensa };
}
/** Uma investigação que testou, não achou a causa e terminou. */
function semCausa(memory, symptom) {
  const inv = memory.record('investigacao', { data: { symptom, anomaly: { kind: 'lentidao', symptom, at: T0 - HORA, window: { from: T0 - 2 * HORA, to: T0 - HORA } } } });
  memory.record('hipotese', { inv, data: { key: `cpu>${symptom}`, cause: 'cpu', predictions: [] } });
  memory.record('experimento', { inv, data: { action: { type: 'lembrar', target: 'cpu' }, status: 'feito' } });
  memory.record('pensamento', { inv, data: { step: { type: 'resultado' }, text: 'O processador não estava ocupado nas travadas.' } });
  memory.record('conclusao', { inv, data: { verdict: { status: 'nao-resolvido', winner: null, refuted: [`cpu>${symptom}`] } } });
  return inv;
}

/* ---------- hipóteses ---------- */

const CASO = { sintoma: 'travadas', nome: 'Travadas', candidatas: [{ id: 'gpu', nome: 'Placa de vídeo ocupada' }, { id: 'ajuste:aspm', nome: 'ASPM' }, { id: 'temp', nome: 'Temperatura' }, { id: 'inicio_pesado', nome: 'Muitos programas' }], fatos: ['A placa chegou a 97%.'] };

test('hipóteses: só código da lista, sem repetir, no máximo três, e motivo com número inventado cai', () => {
  const m = Mind.pedidoHipoteses(CASO);
  const resposta = ['Vou sugerir:', '- **gpu** | a placa chegou a 97%', '- `ajuste:aspm` | 70% | economia do link, que dura 300 ms', '- driver_magico | não existe', '- gpu | de novo', '3. temp | pode ser calor', '- inicio_pesado | a quarta'].join('\n');
  assert.deepEqual(Mind.lerHipoteses(resposta, CASO, m), [
    { causa: 'gpu', nome: 'Placa de vídeo ocupada', motivo: 'a placa chegou a 97%', p: null },
    { causa: 'ajuste:aspm', nome: 'ASPM', motivo: null, p: 0.7 },
    { causa: 'temp', nome: 'Temperatura', motivo: 'pode ser calor', p: null }
  ]);
  assert.deepEqual(Mind.lerHipoteses('[NADA]', CASO, m), []);
  assert.deepEqual(Mind.lerHipoteses(null, CASO, m), []);
});

test('hipóteses: os minutos medidos dizem com que força a sugestão nasce, sempre fraca', () => {
  const onda = (i) => 50 + 20 * Math.sin(i / 3) + 8 * Math.sin(i * 1.7);
  const minutos = Array.from({ length: 600 }, (_, i) => ({ t: T0 + i * MIN, cpu: onda(i), temp: 40 + onda(i - 2) / 2, gpu: 50 + 20 * Math.cos(i * 2.399), mem: 60 }));
  const junto = Relations.correlacaoEntre(minutos, 'cpu', 'temp');
  assert.ok(junto.r > 0.95 && junto.lag === 2, JSON.stringify(junto));
  assert.equal(Mind.pesoDe(junto), 0.45);
  assert.equal(Mind.pesoDe(Relations.correlacaoEntre(minutos, 'mem', 'temp')), 0.15, 'o que não se mexe não explica o que se mexe');
  assert.equal(Relations.correlacaoEntre(minutos, 'travadas', 'temp'), null, 'sem coluna, não dá para medir');
  assert.equal(Relations.correlacaoEntre(minutos.slice(0, 100), 'cpu', 'temp'), null, 'pouco dado');
  assert.equal(Mind.pesoDe(null), 0.3);
  assert.deepEqual([Mind.pesoDe(null, 0.9), Mind.pesoDe(junto, 0.95), Mind.pesoDe(null, 0.25)], [0.372, 0.45, 0.255], 'a chance que as IAs deram mexe pouco, e nunca passa do teto');
});

test('Cortex: sem causa, pergunta à IA; a causa nova entra no mapa como semente e a investigação volta sozinha', async () => {
  const x = pc((texto) => (texto.includes('terminei sem achar a causa') ? '- ajuste:cooling | a ventoinha pode estar esperando\n- cpu | já vista' : '[NADA]'));
  const inv = semCausa(x.memory, 'clock_queda');
  for (let i = 0; i < 4 && !x.memory.list('relacao', { limit: 50 }).length; i += 1) await x.pensa();
  const [r] = x.memory.list('relacao', { limit: 50 });
  assert.equal(r.data.kind, 'sugestao');
  assert.deepEqual([r.data.edge.id, r.data.edge.origem, r.data.edge.weight, r.data.edge.inv], ['ajuste:cooling>clock_queda', 'ia', 0.3, inv]);
  assert.equal(x.memory.list('relacao', { limit: 50 }).length, 1, 'cpu já tinha sido considerada');
  const mapa = Relations.createMap([...Relations.seedEdges(), r.data.edge], [r.data]);
  assert.equal(mapa.state(r.data.edge.id), 'semente', 'sugestão não prova nada');
  const pergunta = x.env.pedidos.find((p) => p.includes('terminei sem achar a causa'));
  assert.match(pergunta, /O processador não estava ocupado nas travadas/);
  assert.doesNotMatch(pergunta.split('como código | nome:')[1], /^(cpu|clock_queda|rotina|bench:\w+) \|/m);
  const l = x.memory.list('lembranca', { limit: 9 }).find((y) => y.data.tipo === 'hipotese');
  assert.match(l.data.texto, /a ventoinha pode estar esperando/);
  assert.ok(x.cortex.repouso().itens.some((i) => i.tipo === 'hipotese'));
  await x.cortex.tick();
  const nova = x.memory.list('investigacao', { limit: 9 }).find((y) => y.id !== inv);
  assert.equal(nova.data.anomaly.data.origem, 'ia');
  assert.ok(x.memory.list('hipotese', { inv: nova.id, limit: 40 }).some((h) => h.data.cause === 'ajuste:cooling'), 'a causa nova vai a teste');
  assert.deepEqual(x.env.logs.filter((e) => e.level === 'erro'), []);
});

test('Cortex: sintoma que não vale curiosidade ganha a causa e espera acontecer de novo; investigação sem teste não pergunta', async () => {
  const x = pc((texto) => (texto.includes('terminei sem achar a causa') ? '- gpu | a placa pode estar no limite' : '[NADA]'));
  semCausa(x.memory, 'travadas');
  const seca = x.memory.record('investigacao', { data: { symptom: 'quadros_ruins', anomaly: { kind: 'sessao', symptom: 'quadros_ruins', at: T0 } } });
  x.memory.record('conclusao', { inv: seca, data: { verdict: { status: 'nao-resolvido', winner: null, refuted: [] } } });
  for (let i = 0; i < 5; i += 1) await x.pensa();
  assert.deepEqual(x.memory.list('relacao', { limit: 50 }).map((r) => r.data.edgeId), ['gpu>travadas']);
  assert.equal(x.memory.list('investigacao', { limit: 9 }).length, 2);
  assert.equal(x.env.pedidos.filter((p) => p.includes('terminei sem achar a causa')).length, 1, 'uma vez por investigação');
});

/* ---------- a árvore das reflexões ---------- */

const reflexao = (id, data) => ({ id, at: T0 + id, kind: 'reflexao', data: { texto: `Reflexão ${id}`, refs: [1], ...data } });

test('árvore: a certeza é a da fonte mais fraca, e as folhas chegam ao evento medido', () => {
  const fontes = [
    { id: 10, kind: 'conclusao', data: { verdict: { status: 'apoiada' } } },
    { id: 11, kind: 'lembranca', data: { tipo: 'achado', texto: 'x', chave: 'surpresa:77' } }
  ];
  const n1 = Arvore.comFontes({ texto: 'a', refs: [10, 11, 11, 99] }, fontes);
  assert.deepEqual(n1, { texto: 'a', nivel: 1, refs: [10, 11], folhas: ['registro:10', 'registro:11', 'evento:77'], certeza: 0.6, importancia: 6 });
  assert.equal(Arvore.comFontes({ texto: 'b', refs: [] }, fontes).certeza, 0.3, 'sem dizer de onde tirou, quase não vale');
  const n2 = Arvore.comFontes({ texto: 'c', refs: [20, 21] }, [reflexao(20, n1), reflexao(21, { refs: [5], certeza: 0.95 })], 2);
  assert.deepEqual([n2.certeza, n2.importancia, n2.folhas], [0.6, 7, ['registro:10', 'registro:11', 'evento:77', 'registro:5']]);
});

test('árvore: cresce com quatro reflexões novas, depois com três padrões, e não relê as mesmas', () => {
  const n1 = [1, 2, 3, 4].map((id) => reflexao(id));
  assert.equal(Arvore.galho(n1.slice(0, 3)), null);
  assert.equal(Arvore.galho([...n1.slice(0, 3), reflexao(4, { refs: [] })]), null, 'sem fonte, não sustenta um padrão');
  assert.deepEqual(Arvore.galho(n1).filhas.map((r) => r.id), [1, 2, 3, 4]);
  const n2 = [5, 6, 7].map((id) => reflexao(id, { nivel: 2, ate: 4 }));
  assert.equal(Arvore.galho([...n1, n2[0]]), null, 'já lidas');
  assert.deepEqual([Arvore.galho([...n1, ...n2]).nivel, Arvore.galho([...n1, ...n2]).filhas.length], [3, 3]);
  assert.equal(Arvore.galho([...n1, ...n2, reflexao(8, { nivel: 3, ate: 7 })]), null);
});

test('árvore: a síntese cita duas ou mais reflexões e não traz número novo', () => {
  const g = Arvore.galho([1, 2, 3, 4].map((id) => reflexao(id, { texto: `O calor passa de 80 °C no caso ${id}` })));
  const ok = Arvore.lerSintese('- O calor acima de 80 °C volta sempre. (1, 3)\n- Só um caso conta aqui. (2)\n- Chega a 95 °C toda noite. (1, 2)', g);
  assert.deepEqual(ok.map((r) => [r.texto, r.refs, r.nivel, r.ate]), [['O calor acima de 80 °C volta sempre.', [1, 3], 2, 4]]);
  assert.deepEqual(Arvore.lerSintese('[NADA]', g), []);
});

test('Cortex: as reflexões viram um padrão no nível de cima, e a mesma pergunta não se repete', async () => {
  const x = pc((texto) => (texto.includes('têm em comum') && texto.includes('Reflexões que já fiz') ? '- O calor aparece junto com o Chrome em quase tudo. (1, 2)' : '[NADA]'));
  const fato = x.memory.record('conclusao', { inv: 900, data: { verdict: { status: 'apoiada', winner: 'a' }, reason: 'Causa provada' } });
  for (let i = 0; i < 4; i += 1) x.memory.record('reflexao', { data: { texto: `O calor voltou com o Chrome aberto, caso ${i}`, refs: [fato], folhas: [`registro:${fato}`], certeza: 0.95, nivel: 1, via: 'ia' } });
  for (let i = 0; i < 6; i += 1) await x.pensa();
  const n2 = x.memory.list('reflexao', { limit: 20 }).filter((r) => r.data.nivel === 2);
  assert.equal(n2.length, 1);
  assert.deepEqual([n2[0].data.certeza, n2[0].data.folhas, n2[0].data.via], [0.95, [`registro:${fato}`], 'ia']);
  assert.equal(x.env.pedidos.filter((p) => p.includes('Reflexões que já fiz')).length, 1);
});
