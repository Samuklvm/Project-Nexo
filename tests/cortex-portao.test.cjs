'use strict';
// Fase 2, fatia 4 (ideia 1 do caderno): o portão de interrupção de Horvitz e a chave "Sem interrupções". A conta do
// portão (valor + espera > custo de atrapalhar), o resumo do que ficou guardado, a vigília com a chave ligada e a
// costura da tela (main, preload, view-cortex, view-sessions).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../src/cortex/portao.js');
const Page = require('../src/cortex/page.js');
const { joined } = require('./helpers/fontes.cjs');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const T = Date.UTC(2026, 11, 8, 20, 0, 0);
const MIN = 60000;
const pedido = { id: 'p1', tipo: 'pedido', desde: T };

test('portão: jogo aberto segura até o crítico; olhando o Cortex mostra tudo', () => {
  assert.equal(P.decide(pedido, { jogo: true }, T).mostrar, false);
  assert.equal(P.decide({ ...pedido, tipo: 'critico' }, { jogo: true }, T).mostrar, false, 'nem o crítico fura um jogo aberto');
  const d = P.decide(pedido, { jogo: true }, T);
  assert.equal(d.guardar, true);
  assert.match(d.motivo, /jogo aberto/);
  for (const tipo of Object.keys(P.VALOR)) assert.equal(P.decide({ id: tipo, tipo, desde: T }, { olhando: true }, T).mostrar, true, tipo);
});

test('portão: acabou um jogo e pode começar outro, a pergunta espera 3 minutos', () => {
  const fim = T - MIN;
  const d = P.decide(pedido, { jogoFim: fim }, T);
  assert.equal(d.mostrar, false);
  assert.match(d.motivo, /acabou de sair de um jogo/);
  // Começou outro jogo logo depois: continua esperando.
  assert.equal(P.decide(pedido, { jogo: true, jogoFim: fim }, T).mostrar, false);
  // Passados os 3 minutos sem outro jogo, com o PC parado: é uma boa hora.
  const depois = fim + P.POS_JOGO_MS + MIN;
  const ok = P.decide(pedido, { jogoFim: fim, ociosoSeg: 90 }, depois);
  assert.equal(ok.mostrar, true);
  assert.match(ok.motivo, /boa hora/);
  // O crítico vence o "acabou de sair" (custo 4 < valor 10).
  assert.equal(P.decide({ ...pedido, tipo: 'critico' }, { jogoFim: fim }, T).mostrar, true);
});

test('portão: usando o PC em outra coisa, só o importante fala; esperar um dia dobra o peso', () => {
  assert.equal(P.decide({ id: 'i', tipo: 'info', desde: T }, {}, T).mostrar, false);
  assert.equal(P.decide({ id: 'v', tipo: 'verificacao', desde: T }, {}, T).mostrar, false);
  assert.equal(P.decide(pedido, {}, T).mostrar, true);
  // Uma verificação parada há um dia pesa o dobro (2 + 2 = 4 > 2,5).
  const velha = P.decide({ id: 'v', tipo: 'verificacao', desde: T - 86400000 }, {}, T);
  assert.equal(velha.ganho, 4);
  assert.equal(velha.mostrar, true);
  assert.equal(P.espera({ tipo: 'pedido', desde: T - 10 * 86400000 }, T), 3, 'a espera para de crescer no dobro');
  assert.equal(P.espera({ tipo: 'pedido', desde: T + MIN }, T), 0, 'data no futuro não conta');
});

test('Sem interrupções: nada fala sozinho, nem o crítico; tudo fica guardado', () => {
  for (const ctx of [{ semInterrupcoes: true }, { semInterrupcoes: true, olhando: true }, { semInterrupcoes: true, ociosoSeg: 600 }]) {
    for (const tipo of Object.keys(P.VALOR)) {
      const d = P.decide({ id: tipo, tipo, desde: T - 86400000 }, ctx, T);
      assert.deepEqual([d.mostrar, d.guardar], [false, true], `${tipo} ${JSON.stringify(ctx)}`);
      assert.match(d.motivo, /sem interrupções/);
    }
  }
});

test('resumo: um por id, o mais importante primeiro, depois o mais antigo', () => {
  const list = P.resumo([
    { id: 'a', tipo: 'info', desde: T - 5 * MIN },
    { id: 'b', tipo: 'pedido', desde: T - MIN },
    { id: 'c', tipo: 'pedido', desde: T - 2 * MIN },
    { id: 'b', tipo: 'pedido', desde: T - MIN },
    { id: 'd', tipo: 'qualquer', desde: T },
    null,
    { tipo: 'pedido' }
  ], T);
  assert.deepEqual(list.map((a) => a.id), ['c', 'b', 'a', 'd']);
  assert.equal(list.at(-1).tipo, 'info', 'tipo desconhecido vira info');
  assert.deepEqual(P.resumo(null, T), []);
});

test('vigília com Sem interrupções: uma entrada discreta com o que ficou guardado, sem "Esperando você"', () => {
  const base = { stats: { ativo: true, investigacoes: { aguardando: 2, abertas: 1 } }, toolAsk: { action: { type: 'analise' }, text: 'Posso fazer a verificação?' } };
  const normal = Page.vigilia(base).map((e) => e.id);
  assert.ok(normal.includes('aguardando') && normal.includes('pedido'));
  assert.ok(!normal.includes('silencio'));
  const quiet = Page.vigilia({ ...base, settings: { semInterrupcoes: { on: true } } });
  const ids = quiet.map((e) => e.id);
  assert.ok(!ids.includes('aguardando') && !ids.includes('pedido'));
  assert.ok(ids.includes('investigando'), 'o trabalho autorizado continua aparecendo');
  const s = quiet.find((e) => e.id === 'silencio');
  assert.equal(s.estado, 'olho');
  assert.match(s.text, /3 pedidos ficaram guardados/);
  assert.match(s.text, /nada muda sem o seu "sim"/);
});

test('costura: chave no main/preload, notificação de jogo calada, toast guardado e o portão antes da tela', () => {
  const main = joined('main.cjs');
  assert.match(main, /semInterrupcoes: patch\.semInterrupcoes/);
  assert.match(main, /if \(!quiet && !(?:nx\.)?mainWindow\?\.isVisible\(\)/);
  const html = read('index.html');
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(scripts.indexOf('src/cortex/portao.js') > scripts.indexOf('src/cortex/page.js'));
  assert.ok(scripts.indexOf('src/cortex/portao.js') < scripts.indexOf('src/views/cortex/base.js'));
  const view = joined('src/view-cortex.js');
  assert.match(view, /Portao\.decide/);
  assert.match(view, /data-quiet/);
  assert.match(view, /Nexo\.cortexKeep/);
  assert.match(read('src/view-sessions.js'), /Nexo\.cortexKeep\?\.\(/);
  assert.match(read('src/features.js'), /quiet:/);
});
