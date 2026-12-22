'use strict';
/*
 * 0.11.19, fatia 19.2 (item 26): o quadro de raciocínio. A investigação cortada no meio segue do mesmo ponto com outra
 * IA, o palpite de uma IA nunca vira fonte para a outra, e a Conversa conta à próxima IA o que já foi feito.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Conversa = require('../src/ia/conversa.js');
const { quadroDaConversa } = require('../src/ia/conversa/quadro.js');
const { investigar } = require('../src/cortex/rlm/investigador.cjs');
const { META, abrirQuadro } = require('../src/cortex/rlm/quadro.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');

const HORA = 3600000;
const T0 = new Date(2026, 11, 20, 21, 0, 0).getTime();
const abertas = [];
test.after(() => { for (const { memory, dir } of abertas) { memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } });
function memoria() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-quadro-'));
  const { memory } = createMemory({ dir, now: () => T0 });
  abertas.push({ memory, dir });
  for (let i = 1; i <= 120; i += 1) memory.addMinute({ t: T0 - i * 60000, cpu: 41, mem: 50, gpu: 10, disk: 5, temp: 50, cpuTemp: 63, clock: 4, clockRatio: 1, culprit: null });
  return memory;
}
const base = (memory) => ({ pergunta: 'O que veio antes?', manifesto: 'índice', memory, agora: () => T0, indice: () => 'índice' });
const abrir = (memory, chave = 'forense:1', agora = T0) => abrirQuadro({ memory, chave, agora: () => agora });

test('investigação cortada: outra IA segue do mesmo ponto e só gasta as chamadas que restam', async () => {
  const memory = memoria();
  let n = 0;
  const primeira = async () => { n += 1; if (n === 2) throw new Error('a pessoa voltou'); return 'O processador parece calmo.\nVER: compute_stats {"campo": "cpu"}'; };
  await assert.rejects(investigar({ ...base(memory), pensar: primeira, quadro: abrir(memory) }), (e) => e.chamadas === 1);
  const quadro = abrir(memory);
  assert.equal(quadro.retomado, true);
  assert.equal(quadro.chamadas, 1, 'a chamada cortada não conta');

  const vistas = [];
  const r = await investigar({ ...base(memory), quadro, pensar: async (m) => { vistas.push(m); return 'ACHADO: o processador ficou em 41 por cento o tempo todo.'; } });
  assert.match(r.texto, /41/);
  assert.equal(r.chamadas, 1, 'as de antes já entraram na conta');
  assert.match(vistas[0].find((m) => m.role === 'user').content, /compute_stats/, 'a segunda IA leu o que a primeira olhou');
  assert.equal(memory.getMeta(META), 'null', 'respondeu: o quadro fecha');
});

test('o palpite de uma IA não vira fonte de número para a próxima', async () => {
  const memory = memoria();
  const falas = ['Aposto que chegou a 987 graus.\nVER: compute_stats {"campo": "cpuTemp"}', 'ACHADO: o processador chegou a 987 graus.'];
  const vistas = [];
  const r = await investigar({ ...base(memory), quadro: abrir(memory), pensar: async (m) => { vistas.push(m); return falas.shift(); } });
  assert.equal(r.motivo, 'numero');
  const comPalpite = vistas[1].filter((m) => m.content.includes('987'));
  assert.deepEqual(comPalpite.map((m) => m.role), ['assistant']);
});

test('o quadro é de uma investigação só e vale 24 horas', () => {
  const memory = memoria();
  const q = abrir(memory);
  q.chamou(); q.anotar({ nome: 'grep_logs', args: {}, visto: '{}' });
  assert.equal(abrir(memory).retomado, true);
  assert.equal(abrir(memory, 'forense:2').retomado, false);
  // mexer nele depois não renova o prazo
  abrir(memory, 'forense:1', T0 + 23 * HORA).anotar({ nome: 'grep_logs', args: { dias: 2 }, visto: '{}' });
  assert.equal(abrir(memory, 'forense:1', T0 + 25 * HORA).retomado, false);
  memory.setMeta(META, '{quebrado');
  assert.equal(abrir(memory).retomado, false);
});

/* ---------- a Conversa ---------- */

const acao = (mais = {}) => ({ id: 'a1', tool: 'pc_energia', classe: 'reversivel', args: { plano: 'alto' }, estado: 'feito', resumo: 'Mudei o plano', at: 1, ...mais });

test('conversa: a próxima IA sabe o que foi feito, desfeito e medido', () => {
  const texto = quadroDaConversa([{ role: 'assistant', text: 'ok', acoes: [acao(), acao({ estado: 'desfeito' }), acao({ tool: 'medir_cpu', args: {}, medido: { valor: 812.5, unidade: 'Mops/s' } })] }]);
  assert.match(texto, /pc_energia {"plano":"alto"}: feito \(Mudei o plano\)/);
  assert.match(texto, /feito e depois desfeito/);
  assert.match(texto, /medido: 812.5 Mops\/s/);
  assert.equal(quadroDaConversa([{ role: 'user', text: 'oi' }]), '', 'sem ação e com tudo à vista, não gasta espaço');
});

test('conversa: o quadro entra no pedido, com teto, depois da parte fixa', () => {
  const muitas = Array.from({ length: 4 }, () => ({ role: 'assistant', text: 'feito', at: 2, acoes: Array.from({ length: 8 }, () => acao({ resumo: 'x'.repeat(300) })) }));
  const longa = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `fala ${i}`, at: i }));
  const [sistema] = Conversa.buildMessages({ pack: 'PACOTE', history: [...longa, ...muitas], question: 'e agora?' });
  const depois = sistema.content.slice(sistema.fixo);
  assert.match(depois, /Quadro desta conversa/);
  assert.match(depois, /começou com este pedido: "fala 0"/);
  assert.match(depois, /mais 24 ações/);
  assert.ok(depois.indexOf('Quadro') < depois.indexOf('PACOTE'));
  assert.ok(depois.length < 1800, `${depois.length}`);
  const [curta] = Conversa.buildMessages({ pack: 'PACOTE', history: [{ role: 'user', text: 'oi', at: 1 }], question: 'e agora?' });
  assert.ok(!curta.content.includes('Quadro desta conversa'));
});
